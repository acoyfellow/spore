export const MMU_PAGE_BYTES = 65536;
export const MMU_PAGE_SHIFT = 16;
export const MMU_DEFAULT_FRAME_COUNT = 1024;
export const MMU_DEFAULT_VIRTUAL_PAGES = 32768;
export const MMU_MAX_VIRTUAL_PAGES = 32768;

const FNV32_OFFSET = 0x811c9dc5;
const FNV32_PRIME = 0x01000193;
const FNV32_HI_SEED = 0x9e3779b9;
const MASK64 = 0xffffffffffffffffn;
const HASH_HEX = /^[0-9a-f]{16}$/i;
const WHITESPACE = /\s+/g;

const PAGES_SCHEMA =
  "CREATE TABLE IF NOT EXISTS mmu_pages (page_index INTEGER PRIMARY KEY, hash TEXT NOT NULL, byte_length INTEGER NOT NULL, data BLOB NOT NULL)";
const META_SCHEMA =
  "CREATE TABLE IF NOT EXISTS mmu_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)";
const PAGES_UPSERT =
  "INSERT OR REPLACE INTO mmu_pages (page_index, hash, byte_length, data) VALUES (?, ?, ?, ?)";
const META_UPSERT = "INSERT OR REPLACE INTO mmu_meta (key, value) VALUES (?, ?)";
const PAGES_SELECT =
  "SELECT hash, byte_length, data FROM mmu_pages WHERE page_index = ?";
const PAGES_DIRECTORY_SELECT =
  "SELECT page_index, hash, byte_length FROM mmu_pages";
const PAGES_DELETE = "DELETE FROM mmu_pages WHERE page_index = ?";

function fnv1a32(bytes, seed) {
  let hash = seed >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    hash = (hash ^ bytes[i]) >>> 0;
    hash = Math.imul(hash, FNV32_PRIME) >>> 0;
  }
  return hash >>> 0;
}

export function mmuPageHash(bytes) {
  const view = asBytes(bytes);
  const lo = fnv1a32(view, FNV32_OFFSET);
  const hi = fnv1a32(view, (FNV32_OFFSET ^ FNV32_HI_SEED ^ view.length) >>> 0);
  let hash = ((BigInt(hi) << 32n) | BigInt(lo)) & MASK64;
  hash = (hash ^ (hash >> 33n)) & MASK64;
  hash = (hash * 0xff51afd7ed558ccdn) & MASK64;
  hash = (hash ^ (hash >> 29n)) & MASK64;
  hash = (hash * 0xc4ceb9fe1a85ec53n) & MASK64;
  hash = (hash ^ (hash >> 32n)) & MASK64;
  return hash;
}

export function mmuHashHex(hash) {
  return BigInt(hash).toString(16).padStart(16, "0");
}

export function asBytes(value) {
  if (value instanceof Uint8Array) {return value;}
  if (value instanceof ArrayBuffer) {return new Uint8Array(value);}
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  if (Array.isArray(value)) {return Uint8Array.from(value);}
  throw new TypeError("mmu backing store returned a non-binary page blob");
}

export class MmuCorruptionError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "MmuCorruptionError";
    this.pageIndex = details.pageIndex ?? null;
    this.reason = details.reason ?? "hash-mismatch";
    this.expected = details.expected ?? null;
    this.actual = details.actual ?? null;
  }
}

function normalizeSql(query) {
  return String(query).replace(WHITESPACE, " ").trim();
}

function escapeSql(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

export class InMemorySqliteAdapter {
  constructor() {
    this.tables = new Set();
    this.pageRows = new Map();
    this.metaRows = new Map();
  }

  requireTable(name) {
    if (!this.tables.has(name)) {throw new Error(`no such table: ${name}`);}
  }

  exec(query, ...bindings) {
    const sql = normalizeSql(query);
    const create = /^create table if not exists ([a-z_][a-z0-9_]*) \(/i.exec(sql);
    if (create) {
      this.tables.add(create[1].toLowerCase());
      return [];
    }
    if (new RegExp(`^${escapeSql(PAGES_UPSERT)}$`, "i").test(sql)) {
      this.requireTable("mmu_pages");
      const [pageIndex, hash, byteLength, data] = bindings;
      const index = Number(pageIndex);
      this.pageRows.set(index, {
        page_index: index,
        hash: String(hash),
        byte_length: Number(byteLength),
        data: Uint8Array.from(asBytes(data)),
      });
      return [];
    }
    if (new RegExp(`^${escapeSql(META_UPSERT)}$`, "i").test(sql)) {
      this.requireTable("mmu_meta");
      const [key, value] = bindings;
      this.metaRows.set(String(key), String(value));
      return [];
    }
    if (new RegExp(`^${escapeSql(PAGES_SELECT)}$`, "i").test(sql)) {
      this.requireTable("mmu_pages");
      const row = this.pageRows.get(Number(bindings[0]));
      if (!row) {return [];}
      return [{ hash: row.hash, byte_length: row.byte_length, data: row.data.slice() }];
    }
    if (new RegExp(`^${escapeSql(PAGES_DIRECTORY_SELECT)}$`, "i").test(sql)) {
      this.requireTable("mmu_pages");
      return [...this.pageRows.values()]
        .sort((left, right) => left.page_index - right.page_index)
        .map((row) => ({
          page_index: row.page_index,
          hash: row.hash,
          byte_length: row.byte_length,
        }));
    }
    if (new RegExp(`^${escapeSql(PAGES_DELETE)}$`, "i").test(sql)) {
      this.requireTable("mmu_pages");
      this.pageRows.delete(Number(bindings[0]));
      return [];
    }
    const update = /^update mmu_pages set ([a-z_]+) = \? where page_index = \?$/i.exec(sql);
    if (update) {
      this.requireTable("mmu_pages");
      const column = update[1].toLowerCase();
      const row = this.pageRows.get(Number(bindings[1]));
      if (!row) {return [];}
      if (column === "data") {
        row.data = Uint8Array.from(asBytes(bindings[0]));
      } else if (column === "hash") {
        row.hash = String(bindings[0]);
      } else if (column === "byte_length") {
        row.byte_length = Number(bindings[0]);
      } else {
        throw new Error(`InMemorySqliteAdapter: unknown column ${column}`);
      }
      return [];
    }
    if (/^select value from mmu_meta where key = \?$/i.test(sql)) {
      this.requireTable("mmu_meta");
      const value = this.metaRows.get(String(bindings[0]));
      return value === undefined ? [] : [{ value }];
    }
    if (/^select count\(\*\) as page_count, coalesce\(sum\(byte_length\), 0\) as page_bytes from mmu_pages$/i.test(sql)) {
      this.requireTable("mmu_pages");
      let bytes = 0;
      for (const row of this.pageRows.values()) {bytes += row.byte_length;}
      return [{ page_count: this.pageRows.size, page_bytes: bytes }];
    }
    throw new Error(`InMemorySqliteAdapter: unsupported SQL statement: ${sql}`);
  }
}

export class SqliteMmuPager {
  constructor(sql, options = {}) {
    if (!sql || typeof sql.exec !== "function") {
      throw new TypeError(
        "SqliteMmuPager needs a sql.exec backing store (ctx.storage.sql or InMemorySqliteAdapter)",
      );
    }
    const frameCount = options.frameCount ?? MMU_DEFAULT_FRAME_COUNT;
    const virtualPages = options.virtualPages ?? MMU_DEFAULT_VIRTUAL_PAGES;
    if (!Number.isSafeInteger(frameCount) || frameCount < 1) {
      throw new RangeError("frameCount must be a positive integer");
    }
    if (
      !Number.isSafeInteger(virtualPages) ||
      virtualPages < 1 ||
      virtualPages > MMU_MAX_VIRTUAL_PAGES
    ) {
      throw new RangeError(
        `virtualPages must be between 1 and ${MMU_MAX_VIRTUAL_PAGES}`,
      );
    }
    if (frameCount > virtualPages) {
      throw new RangeError("frameCount cannot exceed virtualPages");
    }
    this.sql = sql;
    this.frameCount = frameCount;
    this.virtualPages = virtualPages;
    this.frames = Array.from({ length: frameCount }, () => ({
      pageIndex: -1,
      data: null,
      dirty: false,
      ref: false,
    }));
    this.frameOf = new Map();
    this.pageDirectory = new Map();
    this.hand = 0;
    this.resident = 0;
    this.counters = {
      faultsIn: 0,
      evictions: 0,
      hits: 0,
      bytesPagedIn: 0,
      bytesPagedOut: 0,
      corruptionTraps: 0,
    };
    this.sql.exec(PAGES_SCHEMA);
    this.sql.exec(META_SCHEMA);
    this.sql.exec(
      META_UPSERT,
      "geometry",
      JSON.stringify({
        pageBytes: MMU_PAGE_BYTES,
        frameCount,
        virtualPages,
      }),
    );
    if (options.hydrateDirectory) {this.loadPageDirectory();}
  }

  virtualBytes() {
    return this.virtualPages * MMU_PAGE_BYTES;
  }

  physicalBytes() {
    return this.frameCount * MMU_PAGE_BYTES;
  }

  assertPageIndex(pageIndex) {
    if (
      !Number.isSafeInteger(pageIndex) ||
      pageIndex < 0 ||
      pageIndex >= this.virtualPages
    ) {
      throw new RangeError(
        `virtual page ${String(pageIndex)} is outside the ${this.virtualPages}-page address space`,
      );
    }
  }

  assertRange(byteOffset, length) {
    const total = this.virtualBytes();
    if (
      !Number.isSafeInteger(byteOffset) ||
      byteOffset < 0 ||
      byteOffset > total
    ) {
      throw new RangeError(
        `virtual byte offset ${String(byteOffset)} is outside the ${total}-byte address space`,
      );
    }
    if (
      !Number.isSafeInteger(length) ||
      length < 0 ||
      byteOffset + length > total
    ) {
      throw new RangeError(
        `virtual byte range [${byteOffset}, ${byteOffset + length}) is outside the ${total}-byte address space`,
      );
    }
  }

  loadPageDirectory() {
    const rows = [...this.sql.exec(PAGES_DIRECTORY_SELECT)];
    for (const row of rows) {
      const pageIndex = Number(row.page_index);
      const hashHex = String(row.hash ?? "");
      if (!Number.isSafeInteger(pageIndex) || !HASH_HEX.test(hashHex)) {continue;}
      this.pageDirectory.set(pageIndex, {
        hash: BigInt(`0x${hashHex}`),
        byteLength: Number(row.byte_length),
      });
    }
    return this.pageDirectory.size;
  }

  persistPage(pageIndex, bytes) {
    const hash = mmuPageHash(bytes);
    this.pageDirectory.set(pageIndex, {
      hash,
      byteLength: bytes.length,
    });
    this.sql.exec(
      PAGES_UPSERT,
      pageIndex,
      mmuHashHex(hash),
      bytes.length,
      bytes,
    );
    this.counters.bytesPagedOut += bytes.length;
  }

  readBackingRow(pageIndex) {
    const rows = [...this.sql.exec(PAGES_SELECT, pageIndex)];
    if (rows.length === 0) {return null;}
    const row = rows[0];
    const bytes = asBytes(row.data);
    const storedHex = String(row.hash ?? "");
    const directory = this.pageDirectory.get(pageIndex);
    const actual = mmuPageHash(bytes);
    const expected = HASH_HEX.test(storedHex) ? BigInt(`0x${storedHex}`) : null;
    const fail = (reason, expectedHash) => {
      this.counters.corruptionTraps += 1;
      throw new MmuCorruptionError(
        `mmu page ${pageIndex} failed integrity verification (${reason})`,
        {
          pageIndex,
          reason,
          expected:
            expectedHash === null ? storedHex : mmuHashHex(expectedHash),
          actual: mmuHashHex(actual),
        },
      );
    };
    if (bytes.length !== MMU_PAGE_BYTES) {fail("page-size-mismatch", expected);}
    if (Number(row.byte_length) !== MMU_PAGE_BYTES) {
      fail("directory-size-mismatch", expected);
    }
    if (expected === null) {fail("malformed-directory-hash", null);}
    if (actual !== expected) {fail("hash-mismatch", expected);}
    if (directory && directory.hash !== actual) {
      fail("directory-hash-mismatch", directory.hash);
    }
    return bytes;
  }

  evictSlot(slot) {
    const frame = this.frames[slot];
    if (frame.dirty) {this.persistPage(frame.pageIndex, frame.data);}
    this.frameOf.delete(frame.pageIndex);
    frame.pageIndex = -1;
    frame.dirty = false;
    frame.ref = false;
    this.resident -= 1;
    this.counters.evictions += 1;
  }

  claimFrame() {
    const limit = this.frameCount * 2 + 1;
    let scanned = 0;
    while (scanned < limit) {
      const slot = this.hand;
      this.hand = (this.hand + 1) % this.frameCount;
      scanned += 1;
      const frame = this.frames[slot];
      if (frame.pageIndex === -1) {return slot;}
      if (frame.ref) {
        frame.ref = false;
        continue;
      }
      this.evictSlot(slot);
      return slot;
    }
    throw new Error("mmu frame pool exhausted");
  }

  faultIn(pageIndex) {
    const slot = this.claimFrame();
    const backing = this.readBackingRow(pageIndex);
    const frame = this.frames[slot];
    if (!frame.data) {frame.data = new Uint8Array(MMU_PAGE_BYTES);}
    if (backing) {
      frame.data.set(backing);
      this.counters.bytesPagedIn += MMU_PAGE_BYTES;
    } else {
      frame.data.fill(0);
    }
    frame.pageIndex = pageIndex;
    frame.dirty = false;
    frame.ref = true;
    this.frameOf.set(pageIndex, slot);
    this.resident += 1;
    this.counters.faultsIn += 1;
    return frame;
  }

  frameFor(pageIndex) {
    const slot = this.frameOf.get(pageIndex);
    if (slot !== undefined) {
      const frame = this.frames[slot];
      frame.ref = true;
      this.counters.hits += 1;
      return frame;
    }
    return this.faultIn(pageIndex);
  }

  readPage(pageIndex) {
    this.assertPageIndex(pageIndex);
    return this.frameFor(pageIndex).data.slice();
  }

  readInto(pageIndex, target) {
    this.assertPageIndex(pageIndex);
    if (!(target instanceof Uint8Array) || target.length !== MMU_PAGE_BYTES) {
      throw new RangeError(
        `readInto target must be a ${MMU_PAGE_BYTES}-byte Uint8Array`,
      );
    }
    const frame = this.frameFor(pageIndex);
    target.set(frame.data);
    return target;
  }

  writePage(pageIndex, bytes) {
    this.assertPageIndex(pageIndex);
    const source = asBytes(bytes);
    if (source.length !== MMU_PAGE_BYTES) {
      throw new RangeError(
        `page write must be exactly ${MMU_PAGE_BYTES} bytes, received ${source.length}`,
      );
    }
    const frame = this.frameFor(pageIndex);
    frame.data.set(source);
    frame.dirty = true;
    frame.ref = true;
    return MMU_PAGE_BYTES;
  }

  readRange(byteOffset, length) {
    this.assertRange(byteOffset, length);
    const out = new Uint8Array(length);
    let done = 0;
    let cursor = byteOffset;
    while (done < length) {
      const pageIndex = Math.floor(cursor / MMU_PAGE_BYTES);
      const inner = cursor - pageIndex * MMU_PAGE_BYTES;
      const take = Math.min(MMU_PAGE_BYTES - inner, length - done);
      const frame = this.frameFor(pageIndex);
      out.set(frame.data.subarray(inner, inner + take), done);
      done += take;
      cursor += take;
    }
    return out;
  }

  writeRange(byteOffset, bytes) {
    const source = asBytes(bytes);
    this.assertRange(byteOffset, source.length);
    let done = 0;
    let cursor = byteOffset;
    while (done < source.length) {
      const pageIndex = Math.floor(cursor / MMU_PAGE_BYTES);
      const inner = cursor - pageIndex * MMU_PAGE_BYTES;
      const take = Math.min(MMU_PAGE_BYTES - inner, source.length - done);
      const frame = this.frameFor(pageIndex);
      frame.data.set(source.subarray(done, done + take), inner);
      frame.dirty = true;
      frame.ref = true;
      done += take;
      cursor += take;
    }
    return source.length;
  }

  flush() {
    let flushed = 0;
    for (let slot = 0; slot < this.frameCount; slot++) {
      const frame = this.frames[slot];
      if (frame.pageIndex === -1 || !frame.dirty) {continue;}
      this.persistPage(frame.pageIndex, frame.data);
      frame.dirty = false;
      flushed += 1;
    }
    return flushed;
  }

  telemetry() {
    const virtualBytes = this.virtualBytes();
    const physicalBytes = this.physicalBytes();
    return {
      faultsIn: this.counters.faultsIn,
      evictions: this.counters.evictions,
      hits: this.counters.hits,
      bytesPagedIn: this.counters.bytesPagedIn,
      bytesPagedOut: this.counters.bytesPagedOut,
      corruptionTraps: this.counters.corruptionTraps,
      residentFrames: this.resident,
      maxFrames: this.frameCount,
      pageBytes: MMU_PAGE_BYTES,
      virtualPages: this.virtualPages,
      virtualBytes,
      physicalBytes,
      overcommitRatio: virtualBytes / physicalBytes,
    };
  }
}

export function createDurableObjectMmuPager(ctx, options = {}) {
  const sql = ctx?.storage?.sql;
  if (!sql || typeof sql.exec !== "function") {
    throw new TypeError("createDurableObjectMmuPager needs ctx.storage.sql");
  }
  return new SqliteMmuPager(sql, options);
}
