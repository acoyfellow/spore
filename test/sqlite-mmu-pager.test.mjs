import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  InMemorySqliteAdapter,
  MMU_DEFAULT_FRAME_COUNT,
  MMU_DEFAULT_VIRTUAL_PAGES,
  MMU_MAX_VIRTUAL_PAGES,
  MMU_PAGE_BYTES,
  MmuCorruptionError,
  SqliteMmuPager,
  createDurableObjectMmuPager,
  mmuHashHex,
  mmuPageHash,
} from "../src/sqlite-mmu-pager.mjs";

function pagePattern(pageIndex, salt) {
  const buf = new Uint8Array(MMU_PAGE_BYTES);
  let state = (Math.imul(pageIndex + 1, 2654435761) ^ salt) >>> 0;
  for (let i = 0; i < MMU_PAGE_BYTES; i++) {
    state = (Math.imul(state ^ (state >>> 15), 2246822519) + i + 1) >>> 0;
    buf[i] = (state ^ (state >>> 13)) & 0xff;
  }
  return buf;
}

function makePrng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe("SqliteMmuPager", () => {
  it("exposes a 64 MiB default frame pool over a 2 GiB virtual address space", () => {
    assert.equal(MMU_PAGE_BYTES, 65536);
    assert.equal(MMU_DEFAULT_FRAME_COUNT, 1024);
    assert.equal(MMU_DEFAULT_VIRTUAL_PAGES, 32768);
    assert.equal(MMU_MAX_VIRTUAL_PAGES, 32768);
    const pager = new SqliteMmuPager(new InMemorySqliteAdapter());
    const telemetry = pager.telemetry();
    assert.equal(telemetry.pageBytes, 65536);
    assert.equal(telemetry.maxFrames, 1024);
    assert.equal(telemetry.physicalBytes, 64 * 1024 * 1024);
    assert.equal(telemetry.virtualPages, 32768);
    assert.equal(telemetry.virtualBytes, 2 * 1024 * 1024 * 1024);
    assert.equal(telemetry.overcommitRatio, 32);
    assert.equal(telemetry.residentFrames, 0);
    assert.equal(telemetry.faultsIn, 0);
    assert.equal(telemetry.evictions, 0);
    assert.equal(telemetry.corruptionTraps, 0);
    assert.equal(pager.frames.every((frame) => frame.data === null), true);
  });

  it("serves a 4 MiB virtual space from 512 KiB of physical frames with zero data loss", () => {
    const sql = new InMemorySqliteAdapter();
    const pager = new SqliteMmuPager(sql, { frameCount: 8, virtualPages: 64 });
    assert.equal(pager.telemetry().overcommitRatio, 8);
    const expected = [];
    for (let pageIndex = 0; pageIndex < 64; pageIndex++) {
      const page = pagePattern(pageIndex, 0x5eed);
      expected.push(page);
      pager.writePage(pageIndex, page);
      assert.ok(pager.telemetry().residentFrames <= 8);
    }
    const afterWrites = pager.telemetry();
    assert.equal(afterWrites.faultsIn, 64);
    assert.equal(afterWrites.hits, 0);
    assert.equal(afterWrites.evictions, 56);
    assert.equal(afterWrites.bytesPagedIn, 0);
    assert.equal(afterWrites.bytesPagedOut, 56 * MMU_PAGE_BYTES);
    assert.equal(afterWrites.residentFrames, 8);
    for (let pageIndex = 0; pageIndex < 64; pageIndex++) {
      const actual = pager.readPage(pageIndex);
      assert.equal(actual.length, MMU_PAGE_BYTES);
      assert.deepEqual(actual, expected[pageIndex]);
      assert.ok(pager.telemetry().residentFrames <= 8);
    }
    const afterReads = pager.telemetry();
    assert.equal(afterReads.faultsIn, 128);
    assert.equal(afterReads.hits, 0);
    assert.equal(afterReads.evictions, 120);
    assert.equal(afterReads.bytesPagedIn, 64 * MMU_PAGE_BYTES);
    assert.equal(afterReads.bytesPagedOut, 64 * MMU_PAGE_BYTES);
    assert.equal(afterReads.residentFrames, 8);
    assert.equal(afterReads.maxFrames, 8);
    assert.equal(afterReads.corruptionTraps, 0);
    const stored = sql.exec(
      "SELECT COUNT(*) AS page_count, COALESCE(SUM(byte_length), 0) AS page_bytes FROM mmu_pages",
    )[0];
    assert.equal(stored.page_count, 64);
    assert.equal(stored.page_bytes, 4 * 1024 * 1024);
  });

  it("never lets resident frames exceed the maxFrames cap while thrashing", () => {
    const pager = new SqliteMmuPager(new InMemorySqliteAdapter(), {
      frameCount: 3,
      virtualPages: 32,
    });
    let peak = 0;
    for (let round = 0; round < 4; round++) {
      for (let pageIndex = 0; pageIndex < 32; pageIndex++) {
        pager.writePage(pageIndex, pagePattern(pageIndex, round));
        const telemetry = pager.telemetry();
        peak = Math.max(peak, telemetry.residentFrames);
        assert.ok(telemetry.residentFrames <= telemetry.maxFrames);
        assert.ok(pager.frameOf.size <= 3);
      }
      for (let pageIndex = 31; pageIndex >= 0; pageIndex--) {
        pager.readPage(pageIndex);
        const telemetry = pager.telemetry();
        peak = Math.max(peak, telemetry.residentFrames);
        assert.ok(telemetry.residentFrames <= telemetry.maxFrames);
        assert.ok(pager.frameOf.size <= 3);
      }
    }
    assert.equal(peak, 3);
    const telemetry = pager.telemetry();
    assert.equal(telemetry.residentFrames, 3);
    assert.equal(telemetry.maxFrames, 3);
    assert.equal(pager.frames.filter((frame) => frame.pageIndex !== -1).length, 3);
    assert.ok(telemetry.evictions > 200);
    assert.ok(telemetry.hits > 0);
  });

  it("matches a byte-for-byte shadow model across randomized eviction and reload cycles", () => {
    const pager = new SqliteMmuPager(new InMemorySqliteAdapter(), {
      frameCount: 8,
      virtualPages: 64,
    });
    const shadow = new Uint8Array(64 * MMU_PAGE_BYTES);
    const rand = makePrng(0x1234abcd);
    let peak = 0;
    for (let step = 0; step < 400; step++) {
      const pageIndex = Math.floor(rand() * 64);
      if (rand() < 0.5) {
        const page = pagePattern(pageIndex, step);
        pager.writePage(pageIndex, page);
        shadow.set(page, pageIndex * MMU_PAGE_BYTES);
      } else {
        const actual = pager.readPage(pageIndex);
        assert.deepEqual(
          actual,
          shadow.slice(
            pageIndex * MMU_PAGE_BYTES,
            (pageIndex + 1) * MMU_PAGE_BYTES,
          ),
        );
      }
      peak = Math.max(peak, pager.telemetry().residentFrames);
      assert.ok(pager.telemetry().residentFrames <= 8);
    }
    for (let step = 0; step < 60; step++) {
      const length = 1 + Math.floor(rand() * 60000);
      const offset = Math.floor(rand() * (shadow.length - length));
      if (rand() < 0.5) {
        const chunk = pagePattern(step, offset & 0xffff).slice(0, length);
        pager.writeRange(offset, chunk);
        shadow.set(chunk, offset);
      } else {
        assert.deepEqual(
          pager.readRange(offset, length),
          shadow.slice(offset, offset + length),
        );
      }
      peak = Math.max(peak, pager.telemetry().residentFrames);
      assert.ok(pager.telemetry().residentFrames <= 8);
    }
    assert.deepEqual(pager.readRange(0, shadow.length), shadow);
    assert.equal(peak, 8);
    const telemetry = pager.telemetry();
    assert.equal(telemetry.residentFrames, 8);
    assert.ok(telemetry.faultsIn > 0);
    assert.ok(telemetry.hits > 0);
    assert.ok(telemetry.evictions > 0);
    assert.equal(telemetry.bytesPagedIn % MMU_PAGE_BYTES, 0);
    assert.equal(telemetry.bytesPagedOut % MMU_PAGE_BYTES, 0);
    assert.equal(telemetry.corruptionTraps, 0);
  });

  it("writes and reads unaligned byte ranges that span page boundaries", () => {
    const pager = new SqliteMmuPager(new InMemorySqliteAdapter(), {
      frameCount: 2,
      virtualPages: 4,
    });
    const offset = MMU_PAGE_BYTES - 100;
    const length = MMU_PAGE_BYTES + 200;
    const chunk = new Uint8Array(length);
    for (let i = 0; i < length; i++) {chunk[i] = (i * 7 + 13) & 0xff;}
    pager.writeRange(offset, chunk);
    assert.deepEqual(pager.readRange(offset, length), chunk);
    assert.deepEqual(
      pager.readPage(0).subarray(MMU_PAGE_BYTES - 100),
      chunk.subarray(0, 100),
    );
    assert.deepEqual(
      pager.readPage(2).subarray(0, 100),
      chunk.subarray(length - 100),
    );
    assert.equal(pager.telemetry().evictions > 0, true);
  });

  it("throws a fail-closed MmuCorruptionError when one bit of a backing page blob is flipped", () => {
    const sql = new InMemorySqliteAdapter();
    const pager = new SqliteMmuPager(sql, { frameCount: 4, virtualPages: 16 });
    const target = 5;
    const original = pagePattern(target, 0xc0ffee);
    pager.writePage(target, original);
    for (let pageIndex = 8; pageIndex < 16; pageIndex++) {
      pager.writePage(pageIndex, pagePattern(pageIndex, 0xbeef));
    }
    assert.deepEqual(pager.readPage(target), original);
    assert.equal(pager.telemetry().corruptionTraps, 0);
    for (let pageIndex = 8; pageIndex < 16; pageIndex++) {pager.readPage(pageIndex);}
    assert.equal(pager.frameOf.has(target), false);
    const row = sql.exec(
      "SELECT hash, byte_length, data FROM mmu_pages WHERE page_index = ?",
      target,
    )[0];
    assert.equal(row.hash, mmuHashHex(mmuPageHash(original)));
    const corrupted = Uint8Array.from(row.data);
    corrupted[32768] ^= 1;
    sql.exec(
      "UPDATE mmu_pages SET data = ? WHERE page_index = ?",
      corrupted,
      target,
    );
    const before = pager.telemetry();
    assert.throws(
      () => pager.readPage(target),
      (error) => {
        assert.ok(error instanceof MmuCorruptionError);
        assert.equal(error.name, "MmuCorruptionError");
        assert.equal(error.pageIndex, target);
        assert.equal(error.reason, "hash-mismatch");
        assert.equal(error.expected, row.hash);
        assert.notEqual(error.actual, row.hash);
        return true;
      },
    );
    const after = pager.telemetry();
    assert.equal(after.corruptionTraps, before.corruptionTraps + 1);
    assert.equal(after.corruptionTraps, 1);
    assert.equal(pager.frameOf.has(target), false);
    assert.equal(after.residentFrames <= after.maxFrames, true);
    assert.throws(() => pager.readPage(target), MmuCorruptionError);
    assert.equal(pager.telemetry().corruptionTraps, 2);
    assert.equal(pager.telemetry().residentFrames <= pager.telemetry().maxFrames, true);
  });

  it("traps on a tampered directory hash column and on a forged hash for a corrupted blob", () => {
    const sql = new InMemorySqliteAdapter();
    const pager = new SqliteMmuPager(sql, { frameCount: 2, virtualPages: 8 });
    const target = 1;
    const original = pagePattern(target, 0xfeed);
    pager.writePage(target, original);
    for (let pageIndex = 4; pageIndex < 8; pageIndex++) {
      pager.writePage(pageIndex, pagePattern(pageIndex, 0xaa));
    }
    assert.equal(pager.frameOf.has(target), false);
    sql.exec(
      "UPDATE mmu_pages SET hash = ? WHERE page_index = ?",
      "0000000000000000",
      target,
    );
    assert.throws(
      () => pager.readPage(target),
      (error) => {
        assert.ok(error instanceof MmuCorruptionError);
        assert.equal(error.reason, "hash-mismatch");
        assert.equal(error.expected, "0000000000000000");
        return true;
      },
    );
    const row = sql.exec(
      "SELECT hash, byte_length, data FROM mmu_pages WHERE page_index = ?",
      target,
    )[0];
    const corrupted = Uint8Array.from(row.data);
    corrupted[0] ^= 0x80;
    const forged = mmuHashHex(mmuPageHash(corrupted));
    sql.exec(
      "UPDATE mmu_pages SET hash = ? WHERE page_index = ?",
      forged,
      target,
    );
    sql.exec(
      "UPDATE mmu_pages SET data = ? WHERE page_index = ?",
      corrupted,
      target,
    );
    assert.throws(
      () => pager.readPage(target),
      (error) => {
        assert.ok(error instanceof MmuCorruptionError);
        assert.equal(error.reason, "directory-hash-mismatch");
        assert.equal(error.expected, mmuHashHex(mmuPageHash(original)));
        assert.equal(error.actual, forged);
        return true;
      },
    );
    assert.equal(pager.telemetry().corruptionTraps, 2);
    assert.equal(pager.frameOf.has(target), false);
  });

  it("throws RangeError for out-of-bounds virtual page and byte-range access", () => {
    const pager = new SqliteMmuPager(new InMemorySqliteAdapter(), {
      frameCount: 4,
      virtualPages: 16,
    });
    const page = new Uint8Array(MMU_PAGE_BYTES);
    assert.throws(() => pager.readPage(16), RangeError);
    assert.throws(() => pager.readPage(-1), RangeError);
    assert.throws(() => pager.readPage(1.5), RangeError);
    assert.throws(() => pager.readPage(Number.NaN), RangeError);
    assert.throws(() => pager.readPage("3"), RangeError);
    assert.throws(() => pager.readPage(undefined), RangeError);
    assert.throws(() => pager.writePage(16, page), RangeError);
    assert.throws(() => pager.writePage(Number.MAX_SAFE_INTEGER, page), RangeError);
    assert.throws(() => pager.readInto(16, page), RangeError);
    assert.throws(() => pager.readRange(16 * MMU_PAGE_BYTES, 1), RangeError);
    assert.throws(() => pager.readRange(0, 16 * MMU_PAGE_BYTES + 1), RangeError);
    assert.throws(() => pager.readRange(-1, 4), RangeError);
    assert.throws(() => pager.readRange(0, -1), RangeError);
    assert.throws(
      () => pager.writeRange(16 * MMU_PAGE_BYTES - 4, new Uint8Array(8)),
      RangeError,
    );
    assert.throws(
      () => pager.writePage(0, new Uint8Array(MMU_PAGE_BYTES - 1)),
      RangeError,
    );
    assert.throws(() => pager.readInto(0, new Uint8Array(8)), RangeError);
    const telemetry = pager.telemetry();
    assert.equal(telemetry.faultsIn, 0);
    assert.equal(telemetry.residentFrames, 0);
    assert.equal(telemetry.corruptionTraps, 0);
  });

  it("validates geometry options and requires a sql.exec backing store", () => {
    const sql = new InMemorySqliteAdapter();
    assert.throws(
      () => new SqliteMmuPager(sql, { virtualPages: MMU_MAX_VIRTUAL_PAGES + 1 }),
      RangeError,
    );
    assert.throws(() => new SqliteMmuPager(sql, { virtualPages: 0 }), RangeError);
    assert.throws(() => new SqliteMmuPager(sql, { frameCount: 0 }), RangeError);
    assert.throws(
      () => new SqliteMmuPager(sql, { frameCount: 32, virtualPages: 16 }),
      RangeError,
    );
    assert.throws(() => new SqliteMmuPager(null), TypeError);
    assert.throws(() => new SqliteMmuPager({}), TypeError);
    assert.throws(() => createDurableObjectMmuPager({}), TypeError);
    assert.throws(() => createDurableObjectMmuPager({ storage: {} }), TypeError);
    const pager = createDurableObjectMmuPager(
      { storage: { sql } },
      { frameCount: 4, virtualPages: 8 },
    );
    assert.ok(pager instanceof SqliteMmuPager);
    assert.equal(pager.telemetry().overcommitRatio, 2);
  });

  it("zero-fills never-written virtual pages without touching the backing store", () => {
    const pager = new SqliteMmuPager(new InMemorySqliteAdapter(), {
      frameCount: 2,
      virtualPages: 4,
    });
    const page = pager.readPage(3);
    assert.equal(page.length, MMU_PAGE_BYTES);
    assert.equal(page.every((byte) => byte === 0), true);
    const telemetry = pager.telemetry();
    assert.equal(telemetry.faultsIn, 1);
    assert.equal(telemetry.bytesPagedIn, 0);
    assert.equal(telemetry.bytesPagedOut, 0);
    assert.equal(telemetry.residentFrames, 1);
    assert.deepEqual(pager.readPage(3), page);
    assert.equal(pager.telemetry().hits, 1);
  });

  it("rehydrates a persisted address space in a fresh pager and flushes dirty frames", () => {
    const sql = new InMemorySqliteAdapter();
    const first = new SqliteMmuPager(sql, { frameCount: 4, virtualPages: 8 });
    const pages = [];
    for (let pageIndex = 0; pageIndex < 8; pageIndex++) {
      const page = pagePattern(pageIndex, 0x99);
      pages.push(page);
      first.writePage(pageIndex, page);
    }
    assert.equal(first.flush(), 4);
    assert.equal(first.flush(), 0);
    const second = new SqliteMmuPager(sql, {
      frameCount: 4,
      virtualPages: 8,
      hydrateDirectory: true,
    });
    assert.equal(second.pageDirectory.size, 8);
    for (let pageIndex = 0; pageIndex < 8; pageIndex++) {
      assert.deepEqual(second.readPage(pageIndex), pages[pageIndex]);
    }
    const telemetry = second.telemetry();
    assert.equal(telemetry.faultsIn, 8);
    assert.equal(telemetry.corruptionTraps, 0);
    assert.equal(telemetry.residentFrames, 4);
    assert.equal(second.pageDirectory.size, 8);
  });
});
