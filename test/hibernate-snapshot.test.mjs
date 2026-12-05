import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  HibernateSnapshotStore,
  PAGE_BYTES,
  PageEncoding,
  SnapshotIntegrityError,
  capturePageDelta,
  restoreMemoryFromDeltas,
  sha256Hex,
} from "../src/hibernate-snapshot.mjs";

function doSqlStorage() {
  const db = new DatabaseSync(":memory:");
  return {
    db,
    exec(query, ...bindings) {
      const statement = db.prepare(query);
      if (statement.columns().length === 0) {
        statement.run(...bindings);
        return [][Symbol.iterator]();
      }
      return statement.iterate(...bindings);
    },
  };
}

function memoryOf(pages) {
  return new Uint8Array(pages * PAGE_BYTES);
}

function fillPage(memory, index, seed) {
  const page = memory.subarray(index * PAGE_BYTES, (index + 1) * PAGE_BYTES);
  for (let i = 0; i < page.length; i++) {page[i] = (seed + i * 31) & 0xff;}
}

function randomPage(memory, index) {
  crypto.getRandomValues(memory.subarray(index * PAGE_BYTES, (index + 1) * PAGE_BYTES));
}

test("capturePageDelta skips zero pages entirely", async () => {
  const memory = memoryOf(64);
  fillPage(memory, 3, 7);
  fillPage(memory, 40, 9);
  const delta = await capturePageDelta(null, memory);
  assert.deepEqual(delta.pages.map((p) => p.index), [3, 40]);
  assert.equal(delta.stats.zeroPagesSkipped, 62);
  assert.equal(delta.pageHashes.size, 2);
});

test("all-zero memory produces an empty delta that restores to zeros", async () => {
  const memory = memoryOf(16);
  const delta = await capturePageDelta(null, memory);
  assert.equal(delta.pages.length, 0);
  const restored = await restoreMemoryFromDeltas([delta], memory.byteLength);
  assert.deepEqual(restored, memory);
});

test("compressible pages are deflated and random pages stay raw", async () => {
  const memory = memoryOf(4);
  memory.fill(0x41, 0, PAGE_BYTES);
  randomPage(memory, 1);
  const delta = await capturePageDelta(null, memory);
  const [text, noise] = delta.pages;
  assert.equal(text.encoding, PageEncoding.DEFLATE);
  assert.ok(text.payload.byteLength < 100);
  assert.equal(noise.encoding, PageEncoding.RAW);
  assert.equal(noise.payload.byteLength, PAGE_BYTES);
});

test("compression can be turned off", async () => {
  const memory = memoryOf(2);
  memory.fill(1, 0, PAGE_BYTES);
  const delta = await capturePageDelta(null, memory, { compress: false });
  assert.equal(delta.pages[0].encoding, PageEncoding.RAW);
});

test("multi-generation deltas carry only dirty pages and restore byte-exact", async () => {
  const memory = memoryOf(128);
  for (let i = 0; i < 128; i += 4) {randomPage(memory, i);}
  const g0 = await capturePageDelta(null, memory, { generation: 0 });
  assert.equal(g0.pages.length, 32);

  const after0 = memory.slice();
  fillPage(memory, 5, 1);
  randomPage(memory, 8);
  const g1 = await capturePageDelta(g0, memory, { generation: 1 });
  assert.deepEqual(g1.pages.map((p) => p.index), [5, 8]);

  const after1 = memory.slice();
  memory.fill(0, 12 * PAGE_BYTES, 13 * PAGE_BYTES);
  memory[100 * PAGE_BYTES + 17] ^= 0xff;
  const g2 = await capturePageDelta(g1, memory, { generation: 2 });
  assert.deepEqual(g2.pages.map((p) => [p.index, p.encoding]), [[12, PageEncoding.ZERO], [100, g2.pages[1].encoding]]);
  assert.notEqual(g2.pages[1].encoding, PageEncoding.ZERO);

  const g3 = await capturePageDelta(g2, memory, { generation: 3 });
  assert.equal(g3.pages.length, 0);

  assert.deepEqual(await restoreMemoryFromDeltas([g0], memory.byteLength), after0);
  assert.deepEqual(await restoreMemoryFromDeltas([g0, g1], memory.byteLength), after1);
  assert.deepEqual(await restoreMemoryFromDeltas([g2, g0, g3, g1], memory.byteLength), memory);
});

test("a page map of hashes works as prevPages", async () => {
  const memory = memoryOf(8);
  randomPage(memory, 2);
  const g0 = await capturePageDelta(null, memory);
  const g1 = await capturePageDelta(new Map(g0.pageHashes), memory, { generation: 1 });
  assert.equal(g1.pages.length, 0);
});

test("shrinking memory zeroes pages past the new end", async () => {
  const big = memoryOf(8);
  randomPage(big, 7);
  randomPage(big, 1);
  const g0 = await capturePageDelta(null, big);
  const small = big.slice(0, 4 * PAGE_BYTES);
  const g1 = await capturePageDelta(g0, small, { generation: 1 });
  assert.deepEqual(g1.pages.map((p) => [p.index, p.encoding]), [[7, PageEncoding.ZERO]]);
  assert.deepEqual(await restoreMemoryFromDeltas([g0, g1], small.byteLength), small);
});

test("rejects memory that is not page aligned", async () => {
  await assert.rejects(capturePageDelta(null, new Uint8Array(PAGE_BYTES + 1)), RangeError);
  await assert.rejects(restoreMemoryFromDeltas([], 100), RangeError);
});

test("a flipped payload byte fails page SHA-256", async () => {
  const memory = memoryOf(4);
  randomPage(memory, 1);
  const delta = await capturePageDelta(null, memory);
  delta.pages[0].payload[10] ^= 1;
  await assert.rejects(restoreMemoryFromDeltas([delta], memory.byteLength), (error) => {
    assert.ok(error instanceof SnapshotIntegrityError);
    assert.equal(error.details.index, 1);
    return true;
  });
});

test("a corrupted deflate payload is detected", async () => {
  const memory = memoryOf(2);
  memory.fill(7, 0, PAGE_BYTES);
  const delta = await capturePageDelta(null, memory);
  assert.equal(delta.pages[0].encoding, PageEncoding.DEFLATE);
  delta.pages[0].payload = delta.pages[0].payload.subarray(0, 2);
  await assert.rejects(restoreMemoryFromDeltas([delta], memory.byteLength));
});

test("a missing generation fails the whole-memory SHA-256", async () => {
  const memory = memoryOf(8);
  randomPage(memory, 0);
  const g0 = await capturePageDelta(null, memory);
  randomPage(memory, 3);
  const g1 = await capturePageDelta(g0, memory, { generation: 1 });
  randomPage(memory, 5);
  const g2 = await capturePageDelta(g1, memory, { generation: 2 });
  await assert.rejects(restoreMemoryFromDeltas([g0, g2], memory.byteLength), /restored memory failed SHA-256/);
});

test("DO SQLite store packs pages into chunks and restores every generation", async () => {
  const sql = doSqlStorage();
  const store = new HibernateSnapshotStore(sql, { chunkBytes: 16 * 1024, now: () => 42 });
  const memory = memoryOf(256);
  for (let i = 0; i < 256; i += 3) {randomPage(memory, i);}
  const history = [];

  const g0 = await store.captureNext(memory, { meta: { reason: "boot" } });
  history.push(memory.slice());
  assert.equal(g0.generation, 0);

  randomPage(memory, 10);
  memory.fill(0, 9 * PAGE_BYTES, 10 * PAGE_BYTES);
  const g1 = await store.captureNext(memory);
  history.push(memory.slice());
  assert.deepEqual(g1.pages.map((p) => p.index), [9, 10]);

  fillPage(memory, 200, 3);
  const g2 = await store.captureNext(memory);
  history.push(memory.slice());
  assert.deepEqual(g2.pages.map((p) => p.index), [200]);

  const gens = store.generations();
  assert.deepEqual(gens.map((g) => g.generation), [0, 1, 2]);
  assert.deepEqual(gens[0].meta, { reason: "boot" });
  assert.equal(gens[0].createdAt, 42);
  assert.ok(gens[0].chunkCount > 1);

  const chunkRows = [...sql.exec("SELECT LENGTH(data) AS n FROM hibernate_chunks")];
  for (const row of chunkRows) {assert.ok(row.n <= 16 * 1024);}
  assert.equal(store.storedBytes(), chunkRows.reduce((s, r) => s + r.n, 0));

  for (let g = 0; g < 3; g++) {
    const restored = await store.restore(g);
    assert.equal(restored.generation, g);
    assert.deepEqual(restored.memory, history[g]);
    assert.equal(await sha256Hex(restored.memory), await sha256Hex(history[g]));
  }

  const reopened = new HibernateSnapshotStore(sql);
  assert.deepEqual((await reopened.restore()).memory, memory);
  assert.deepEqual(await reopened.pageHashesAt(), g2.pageHashes);
});

test("DO SQLite store detects chunk corruption", async () => {
  const sql = doSqlStorage();
  const store = new HibernateSnapshotStore(sql);
  const memory = memoryOf(8);
  randomPage(memory, 4);
  await store.captureNext(memory);
  const [row] = [...sql.exec("SELECT data FROM hibernate_chunks WHERE generation = 0 AND chunk_no = 0")];
  const bad = new Uint8Array(row.data);
  bad[0] ^= 0x80;
  sql.exec("UPDATE hibernate_chunks SET data = ? WHERE generation = 0 AND chunk_no = 0", bad);
  await assert.rejects(store.restore(), (error) => {
    assert.ok(error instanceof SnapshotIntegrityError);
    assert.match(error.message, /chunk 0 of generation 0/);
    return true;
  });
});

test("DO SQLite store detects a deleted chunk", async () => {
  const sql = doSqlStorage();
  const store = new HibernateSnapshotStore(sql);
  const memory = memoryOf(4);
  randomPage(memory, 0);
  await store.captureNext(memory);
  sql.exec("DELETE FROM hibernate_chunks");
  await assert.rejects(store.restore(), /has 0 of 1 chunks/);
});

test("DO SQLite store rejects out-of-order generations and bad chunk sizes", async () => {
  const sql = doSqlStorage();
  const store = new HibernateSnapshotStore(sql);
  const memory = memoryOf(2);
  const delta = await capturePageDelta(null, memory, { generation: 5 });
  await store.put(delta);
  await assert.rejects(store.put({ ...delta, generation: 5 }), RangeError);
  assert.throws(() => new HibernateSnapshotStore(sql, { chunkBytes: 3 * 1024 * 1024 }), RangeError);
  assert.throws(() => new HibernateSnapshotStore({}), TypeError);
});

test("empty store restores to null and clear removes everything", async () => {
  const sql = doSqlStorage();
  const store = new HibernateSnapshotStore(sql);
  assert.equal(await store.restore(), null);
  const memory = memoryOf(4);
  randomPage(memory, 2);
  await store.captureNext(memory);
  store.clear();
  assert.equal(store.latestGeneration(), null);
  assert.equal(store.storedBytes(), 0);
});
