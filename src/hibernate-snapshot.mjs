import { isLibcfBound, libcfPageDelta } from "./libcf-bridge.mjs";

export const PAGE_BYTES = 4096;
export const DEFAULT_CHUNK_BYTES = 1 << 20;
export const DO_SQLITE_MAX_VALUE_BYTES = 2 * 1024 * 1024;

export const PageEncoding = Object.freeze({
  RAW: 0,
  DEFLATE: 1,
  ZERO: 2,
});

export class SnapshotIntegrityError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "SnapshotIntegrityError";
    this.details = details;
  }
}

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));

function toHex(buffer) {
  const bytes = new Uint8Array(buffer);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {out += HEX[bytes[i]];}
  return out;
}

export async function sha256Hex(bytes) {
  return toHex(await crypto.subtle.digest("SHA-256", bytes));
}

function asBytes(value) {
  if (value instanceof Uint8Array) {return value;}
  if (value instanceof ArrayBuffer) {return new Uint8Array(value);}
  if (ArrayBuffer.isView(value)) {return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);}
  throw new TypeError("expected bytes");
}

function assertPageAligned(totalBytes) {
  if (!Number.isSafeInteger(totalBytes) || totalBytes < 0 || totalBytes % PAGE_BYTES !== 0) {
    throw new RangeError(`memory size must be a non-negative multiple of ${PAGE_BYTES} bytes`);
  }
}

export function isZeroPage(page) {
  const words = new Uint32Array(page.buffer, page.byteOffset, page.byteLength >>> 2);
  for (let i = 0; i < words.length; i++) {if (words[i] !== 0) return false;}
  return true;
}

function pageView(memory, index) {
  const start = index * PAGE_BYTES;
  const view = memory.subarray(start, start + PAGE_BYTES);
  if (view.byteOffset % 4 === 0) {return view;}
  return view.slice();
}

async function streamThrough(bytes, transform) {
  const stream = new Blob([bytes]).stream().pipeThrough(transform);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function deflatePage(bytes) {
  return streamThrough(bytes, new CompressionStream("deflate-raw"));
}

export function inflatePage(bytes) {
  return streamThrough(bytes, new DecompressionStream("deflate-raw"));
}

async function encodePage(page, compress) {
  if (!compress) {return { encoding: PageEncoding.RAW, payload: page.slice() };}
  const deflated = await deflatePage(page);
  if (deflated.byteLength < page.byteLength) {return { encoding: PageEncoding.DEFLATE, payload: deflated };}
  return { encoding: PageEncoding.RAW, payload: page.slice() };
}

async function decodePage(entry) {
  if (entry.encoding === PageEncoding.ZERO) {return new Uint8Array(PAGE_BYTES);}
  const payload = asBytes(entry.payload);
  const page = entry.encoding === PageEncoding.DEFLATE ? await inflatePage(payload) : payload;
  if (page.byteLength !== PAGE_BYTES) {
    throw new SnapshotIntegrityError(`page ${entry.index} decoded to ${page.byteLength} bytes`, { index: entry.index });
  }
  return page;
}

function previousHashOf(prevPages, index) {
  if (!prevPages) {return undefined;}
  if (prevPages instanceof Map) {return prevPages.get(index);}
  if (prevPages.pageHashes instanceof Map) {return prevPages.pageHashes.get(index);}
  throw new TypeError("prevPages must be a Map of page index to SHA-256 hex, a previous delta, or null");
}

function previousIndexes(prevPages) {
  if (!prevPages) {return [];}
  const map = prevPages instanceof Map ? prevPages : prevPages.pageHashes;
  return [...map.keys()];
}

export async function capturePageDelta(prevPages, nextMemoryBytes, options = {}) {
  const memory = asBytes(nextMemoryBytes);
  assertPageAligned(memory.byteLength);
  const compress = options.compress ?? true;
  const generation = options.generation ?? 0;
  const pageCount = memory.byteLength / PAGE_BYTES;
  const pageHashes = new Map();
  const pages = [];
  let zeroPagesSkipped = 0;

  for (let index = 0; index < pageCount; index++) {
    const page = pageView(memory, index);
    const before = previousHashOf(prevPages, index);
    if (isZeroPage(page)) {
      if (before !== undefined) {pages.push({ index, encoding: PageEncoding.ZERO, sha256: null, payload: null });}
      else {zeroPagesSkipped++;}
      continue;
    }
    const hash = await sha256Hex(page);
    pageHashes.set(index, hash);
    if (hash === before) {continue;}
    const { encoding, payload } = await encodePage(page, compress);
    pages.push({ index, encoding, sha256: hash, payload });
  }

  for (const index of previousIndexes(prevPages)) {
    if (index >= pageCount) {pages.push({ index, encoding: PageEncoding.ZERO, sha256: null, payload: null });}
  }

  pages.sort((a, b) => a.index - b.index);
  return {
    generation,
    totalBytes: memory.byteLength,
    memorySha256: await sha256Hex(memory),
    pages,
    pageHashes,
    stats: {
      pageCount,
      dirtyPages: pages.length,
      zeroPagesSkipped,
      payloadBytes: pages.reduce((sum, p) => sum + (p.payload ? p.payload.byteLength : 0), 0),
    },
  };
}

export async function restoreMemoryFromDeltas(snapshots, totalBytes) {
  assertPageAligned(totalBytes);
  const ordered = [...snapshots].sort((a, b) => a.generation - b.generation);
  const memory = new Uint8Array(totalBytes);
  const pageCount = totalBytes / PAGE_BYTES;

  for (const snapshot of ordered) {
    for (const entry of snapshot.pages) {
      if (entry.index >= pageCount) {
        if (entry.encoding === PageEncoding.ZERO || snapshot.totalBytes > totalBytes) {continue;}
        throw new SnapshotIntegrityError(`page ${entry.index} lies beyond ${totalBytes} bytes`, { index: entry.index });
      }
      const page = await decodePage(entry);
      if (entry.encoding !== PageEncoding.ZERO) {
        const actual = await sha256Hex(page);
        if (actual !== entry.sha256) {
          throw new SnapshotIntegrityError(`page ${entry.index} of generation ${snapshot.generation} failed SHA-256`, {
            index: entry.index,
            generation: snapshot.generation,
            expected: entry.sha256,
            actual,
          });
        }
      }
      memory.set(page, entry.index * PAGE_BYTES);
    }
  }

  const last = ordered.at(-1);
  if (last && last.totalBytes === totalBytes && last.memorySha256) {
    const actual = await sha256Hex(memory);
    if (actual !== last.memorySha256) {
      throw new SnapshotIntegrityError(`restored memory failed SHA-256 for generation ${last.generation}`, {
        generation: last.generation,
        expected: last.memorySha256,
        actual,
      });
    }
  }
  return memory;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS hibernate_generations (
    generation INTEGER PRIMARY KEY,
    total_bytes INTEGER NOT NULL,
    memory_sha256 TEXT NOT NULL,
    page_count INTEGER NOT NULL,
    chunk_count INTEGER NOT NULL,
    meta_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS hibernate_chunks (
    generation INTEGER NOT NULL,
    chunk_no INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    data BLOB NOT NULL,
    PRIMARY KEY (generation, chunk_no)
  )`,
  `CREATE TABLE IF NOT EXISTS hibernate_pages (
    generation INTEGER NOT NULL,
    page_index INTEGER NOT NULL,
    encoding INTEGER NOT NULL,
    sha256 TEXT,
    chunk_no INTEGER,
    byte_offset INTEGER,
    byte_length INTEGER,
    PRIMARY KEY (generation, page_index)
  )`,
];

function packChunks(pages, chunkBytes) {
  const chunks = [];
  const placements = [];
  let parts = [];
  let size = 0;
  const seal = () => {
    if (!parts.length) {return;}
    const data = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) {
      data.set(part, offset);
      offset += part.byteLength;
    }
    chunks.push(data);
    parts = [];
    size = 0;
  };
  for (const page of pages) {
    if (!page.payload) {
      placements.push({ page, chunkNo: null, offset: null, length: null });
      continue;
    }
    const payload = asBytes(page.payload);
    if (size + payload.byteLength > chunkBytes) {seal();}
    placements.push({ page, chunkNo: chunks.length, offset: size, length: payload.byteLength });
    parts.push(payload);
    size += payload.byteLength;
  }
  seal();
  return { chunks, placements };
}

export class HibernateSnapshotStore {
  constructor(sql, options = {}) {
    if (!sql || typeof sql.exec !== "function") {throw new TypeError("HibernateSnapshotStore needs ctx.storage.sql");}
    const chunkBytes = options.chunkBytes ?? DEFAULT_CHUNK_BYTES;
    if (chunkBytes < PAGE_BYTES + 64 || chunkBytes > DO_SQLITE_MAX_VALUE_BYTES) {
      throw new RangeError(`chunkBytes must be between ${PAGE_BYTES + 64} and ${DO_SQLITE_MAX_VALUE_BYTES}`);
    }
    this.sql = sql;
    this.chunkBytes = chunkBytes;
    this.now = options.now ?? (() => Date.now());
    this.transaction = options.transaction ?? ((fn) => fn());
    for (const statement of SCHEMA) {this.sql.exec(statement);}
  }

  rows(query, ...bindings) {
    return [...this.sql.exec(query, ...bindings)];
  }

  latestGeneration() {
    const [row] = this.rows("SELECT MAX(generation) AS generation FROM hibernate_generations");
    return row && row.generation !== null && row.generation !== undefined ? Number(row.generation) : null;
  }

  generations() {
    return this.rows("SELECT generation, total_bytes, memory_sha256, page_count, chunk_count, meta_json, created_at FROM hibernate_generations ORDER BY generation").map((row) => ({
      generation: Number(row.generation),
      totalBytes: Number(row.total_bytes),
      memorySha256: row.memory_sha256,
      pageCount: Number(row.page_count),
      chunkCount: Number(row.chunk_count),
      meta: JSON.parse(row.meta_json),
      createdAt: Number(row.created_at),
    }));
  }

  async put(delta, meta = {}) {
    const generation = delta.generation;
    if (!Number.isSafeInteger(generation) || generation < 0) {throw new RangeError("delta.generation must be a non-negative integer");}
    const latest = this.latestGeneration();
    if (latest !== null && generation <= latest) {throw new RangeError(`generation ${generation} is not after ${latest}`);}
    const { chunks, placements } = packChunks(delta.pages, this.chunkBytes);
    const chunkHashes = await Promise.all(chunks.map((chunk) => sha256Hex(chunk)));
    this.transaction(() => {
      this.sql.exec(
        "INSERT INTO hibernate_generations (generation, total_bytes, memory_sha256, page_count, chunk_count, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        generation, delta.totalBytes, delta.memorySha256, delta.pages.length, chunks.length, JSON.stringify(meta), this.now(),
      );
      chunks.forEach((chunk, chunkNo) => {
        this.sql.exec("INSERT INTO hibernate_chunks (generation, chunk_no, sha256, data) VALUES (?, ?, ?, ?)", generation, chunkNo, chunkHashes[chunkNo], chunk);
      });
      for (const { page, chunkNo, offset, length } of placements) {
        this.sql.exec(
          "INSERT INTO hibernate_pages (generation, page_index, encoding, sha256, chunk_no, byte_offset, byte_length) VALUES (?, ?, ?, ?, ?, ?, ?)",
          generation, page.index, page.encoding, page.sha256, chunkNo, offset, length,
        );
      }
    });
    return { generation, chunkCount: chunks.length, pageCount: delta.pages.length };
  }

  async loadChunks(generation) {
    const chunks = new Map();
    for (const row of this.rows("SELECT chunk_no, sha256, data FROM hibernate_chunks WHERE generation = ? ORDER BY chunk_no", generation)) {
      const data = asBytes(row.data);
      const actual = await sha256Hex(data);
      if (actual !== row.sha256) {
        throw new SnapshotIntegrityError(`chunk ${row.chunk_no} of generation ${generation} failed SHA-256`, {
          generation,
          chunkNo: Number(row.chunk_no),
          expected: row.sha256,
          actual,
        });
      }
      chunks.set(Number(row.chunk_no), data);
    }
    return chunks;
  }

  async get(generation) {
    const [head] = this.rows("SELECT generation, total_bytes, memory_sha256, page_count, chunk_count FROM hibernate_generations WHERE generation = ?", generation);
    if (!head) {return null;}
    const chunks = await this.loadChunks(generation);
    if (chunks.size !== Number(head.chunk_count)) {
      throw new SnapshotIntegrityError(`generation ${generation} has ${chunks.size} of ${head.chunk_count} chunks`, { generation });
    }
    const pages = this.rows("SELECT page_index, encoding, sha256, chunk_no, byte_offset, byte_length FROM hibernate_pages WHERE generation = ? ORDER BY page_index", generation).map((row) => {
      const encoding = Number(row.encoding);
      if (encoding === PageEncoding.ZERO) {return { index: Number(row.page_index), encoding, sha256: null, payload: null };}
      const chunk = chunks.get(Number(row.chunk_no));
      if (!chunk) {throw new SnapshotIntegrityError(`page ${row.page_index} points at missing chunk ${row.chunk_no}`, { generation });}
      const start = Number(row.byte_offset);
      const end = start + Number(row.byte_length);
      if (end > chunk.byteLength) {throw new SnapshotIntegrityError(`page ${row.page_index} overruns chunk ${row.chunk_no}`, { generation });}
      return { index: Number(row.page_index), encoding, sha256: row.sha256, payload: chunk.subarray(start, end) };
    });
    if (pages.length !== Number(head.page_count)) {
      throw new SnapshotIntegrityError(`generation ${generation} has ${pages.length} of ${head.page_count} pages`, { generation });
    }
    return {
      generation: Number(head.generation),
      totalBytes: Number(head.total_bytes),
      memorySha256: head.memory_sha256,
      pages,
    };
  }

  async loadAll(upToGeneration = this.latestGeneration()) {
    if (upToGeneration === null) {return [];}
    const snapshots = [];
    for (const { generation } of this.generations()) {
      if (generation > upToGeneration) {break;}
      snapshots.push(await this.get(generation));
    }
    return snapshots;
  }

  async restore(upToGeneration = this.latestGeneration()) {
    const snapshots = await this.loadAll(upToGeneration);
    if (!snapshots.length) {return null;}
    const totalBytes = snapshots.at(-1).totalBytes;
    return { generation: snapshots.at(-1).generation, memory: await restoreMemoryFromDeltas(snapshots, totalBytes) };
  }

  async pageHashesAt(upToGeneration = this.latestGeneration()) {
    const hashes = new Map();
    if (upToGeneration === null) {return hashes;}
    for (const row of this.rows("SELECT page_index, encoding, sha256 FROM hibernate_pages WHERE generation <= ? ORDER BY generation, page_index", upToGeneration)) {
      const index = Number(row.page_index);
      if (Number(row.encoding) === PageEncoding.ZERO) {hashes.delete(index);}
      else {hashes.set(index, row.sha256);}
    }
    return hashes;
  }

  async captureNext(memory, options = {}) {
    const latest = this.latestGeneration();
    const prev = await this.pageHashesAt(latest);
    const delta = await capturePageDelta(latest === null ? null : prev, memory, { ...options, generation: latest === null ? 0 : latest + 1 });
    await this.put(delta, options.meta);
    return delta;
  }

  storedBytes() {
    const [row] = this.rows("SELECT COALESCE(SUM(LENGTH(data)), 0) AS bytes FROM hibernate_chunks");
    return Number(row.bytes);
  }

  clear() {
    this.transaction(() => {
      this.sql.exec("DELETE FROM hibernate_pages");
      this.sql.exec("DELETE FROM hibernate_chunks");
      this.sql.exec("DELETE FROM hibernate_generations");
    });
  }
}

export async function capturePageDeltaAccelerated(env, prevMemory, nextMemory, options = {}) {
  const next = asBytes(nextMemory);
  const prev = prevMemory ? asBytes(prevMemory) : new Uint8Array(0);
  assertPageAligned(next.byteLength);
  if (prev.byteLength > 0) {assertPageAligned(prev.byteLength);}
  if (isLibcfBound(env) && 4 + prev.byteLength + next.byteLength <= 1024 * 1024) {
    const res = await libcfPageDelta(env, { prev, next, pageSize: PAGE_BYTES });
    if (res.ok && Array.isArray(res.changes) && res.memorySha256) {
      const compress = options.compress !== false;
      const pages = [];
      for (const ch of res.changes) {
        if (ch.kind === "zero") {
          pages.push({ index: ch.index, encoding: PageEncoding.ZERO, sha256: null, payload: null });
        } else {
          const page = pageView(next, ch.index);
          const encoded = await encodePage(page, compress);
          pages.push({ index: ch.index, encoding: encoded.encoding, sha256: ch.sha256, payload: encoded.payload });
        }
      }
      return {
        generation: Number(options.generation ?? 0),
        totalBytes: next.byteLength,
        memorySha256: res.memorySha256,
        pages,
        engine: "libcf-cpp23-simd128",
        execMs: res.execMs,
      };
    }
  }
  const prevHashes = new Map();
  const prevCount = prev.byteLength / PAGE_BYTES;
  for (let i = 0; i < prevCount; i++) {
    const p = pageView(prev, i);
    if (!isZeroPage(p)) {
      prevHashes.set(i, await sha256Hex(p));
    }
  }
  const delta = await capturePageDelta(prevCount > 0 ? prevHashes : null, next, options);
  return { ...delta, engine: "js-webcrypto" };
}
