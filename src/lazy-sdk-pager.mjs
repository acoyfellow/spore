import { BoundedR2PageStore } from "./ai-vfs.mjs";
import { sanitizeBoxName, sha256Hex } from "./core/primitives.mjs";

export const LAZY_SDK_PAGE_BYTES = 4096;
export const LAZY_SDK_DEFAULT_TOTAL_BYTES = 16 * 1024 * 1024;
export const LAZY_SDK_DEFAULT_SYMBOL_COUNT = 256;

const ENC = new TextEncoder();
const DEC = new TextDecoder();

export function materializeLazySdkPageBytes(sdkName, pageIdx, totalPages) {
  const buf = new Uint8Array(LAZY_SDK_PAGE_BYTES);
  const header = ENC.encode(
    `SPORE-LAZY-SDK:${sdkName}:page=${pageIdx}:totalPages=${totalPages}\n`
  );
  buf.set(header.subarray(0, Math.min(header.length, buf.length)), 0);
  for (let i = header.length; i < LAZY_SDK_PAGE_BYTES; i++) {
    buf[i] = (pageIdx * 31 + i * 17) & 0xff;
  }
  return buf;
}

function deterministicManifestRootHex(sdkName, totalPages, symbolList) {
  const state = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const mix = (val) => {
    for (let i = 0; i < 8; i++) {
      let x = (state[i] ^ (val + ((i + 1) * 0x9e3779b9))) >>> 0;
      x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
      x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
      state[i] = (x ^ (x >>> 16) ^ state[(i + 1) & 7]) >>> 0;
    }
  };
  const nameBytes = ENC.encode(`${sdkName}:${totalPages}:${symbolList.length}`);
  for (let i = 0; i < nameBytes.length; i++) {
    mix(nameBytes[i]);
  }
  for (let i = 0; i < symbolList.length; i++) {
    mix(symbolList[i].pageIndex);
    mix(symbolList[i].length);
  }
  let hex = "";
  for (let i = 0; i < 8; i++) {
    hex += state[i].toString(16).padStart(8, "0");
  }
  return hex;
}

function createLocalMemoryR2Bucket(totalBytes, sdkName) {
  const totalPages = Math.ceil(totalBytes / LAZY_SDK_PAGE_BYTES);
  const generatedPages = new Map();

  function materializePage(pageIdx) {
    const cached = generatedPages.get(pageIdx);
    if (cached) {
      return cached;
    }
    const buf = materializeLazySdkPageBytes(sdkName, pageIdx, totalPages);
    generatedPages.set(pageIdx, buf);
    return buf;
  }

  return {
    async get(_key, options = {}) {
      const range = options && options.range ? options.range : { offset: 0, length: LAZY_SDK_PAGE_BYTES };
      const offset = Math.max(0, Math.floor(Number(range.offset || 0)));
      const length = Math.max(0, Math.min(totalBytes - offset, Math.floor(Number(range.length || LAZY_SDK_PAGE_BYTES))));
      const out = new Uint8Array(length);
      let written = 0;
      while (written < length) {
        const abs = offset + written;
        const pageIdx = Math.floor(abs / LAZY_SDK_PAGE_BYTES);
        const inPage = abs % LAZY_SDK_PAGE_BYTES;
        const take = Math.min(length - written, LAZY_SDK_PAGE_BYTES - inPage);
        const page = materializePage(pageIdx);
        out.set(page.subarray(inPage, inPage + take), written);
        written += take;
      }
      return {
        async arrayBuffer() {
          return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
        },
      };
    },
  };
}

export function buildSparseSdkManifest({
  sdkName = "spore-mobile-uikit-sysroot-v1",
  totalBytes = LAZY_SDK_DEFAULT_TOTAL_BYTES,
  symbolCount = LAZY_SDK_DEFAULT_SYMBOL_COUNT,
} = {}) {
  const safeName = sanitizeBoxName(sdkName);
  const safeTotal = Math.max(LAZY_SDK_PAGE_BYTES * 8, Math.floor(Number(totalBytes) || LAZY_SDK_DEFAULT_TOTAL_BYTES));
  const safeCount = Math.max(4, Math.min(4096, Math.floor(Number(symbolCount) || LAZY_SDK_DEFAULT_SYMBOL_COUNT)));
  const totalPages = Math.floor(safeTotal / LAZY_SDK_PAGE_BYTES);
  const pageStride = Math.max(1, Math.floor(totalPages / safeCount));

  const namespaces = ["UIKit", "SwiftUI", "Foundation", "CoreAnimation", "libc", "POSIX", "WebGPU", "Crypto"];
  const symbols = new Map();
  const symbolList = [];

  for (let i = 0; i < safeCount; i++) {
    const ns = namespaces[i % namespaces.length];
    const name = `${ns}.fn_${String(i).padStart(3, "0")}`;
    const pageIndex = Math.min(totalPages - 1, i * pageStride);
    const offset = pageIndex * LAZY_SDK_PAGE_BYTES;
    const length = LAZY_SDK_PAGE_BYTES;
    const entry = {
      name,
      namespace: ns,
      pageIndex,
      offset,
      length,
    };
    symbols.set(name, entry);
    symbolList.push(entry);
  }

  return {
    sdkName: safeName,
    totalBytes: totalPages * LAZY_SDK_PAGE_BYTES,
    pageBytes: LAZY_SDK_PAGE_BYTES,
    totalPages,
    symbolCount: symbolList.length,
    symbols,
    symbolList,
    manifestRootSha256: deterministicManifestRootHex(safeName, totalPages, symbolList),
    pageHashes: new Map(),
  };
}

export class LazySdkPager {
  constructor({
    manifest = null,
    bucket = null,
    r2Key = null,
    maxCachePages = 32,
  } = {}) {
    this.manifest = manifest || buildSparseSdkManifest();
    const useRemoteBucket = Boolean(bucket && typeof bucket.get === "function");
    this.backingMode = useRemoteBucket ? "r2-range" : "local-dev-pager";
    const resolvedBucket = useRemoteBucket
      ? bucket
      : createLocalMemoryR2Bucket(this.manifest.totalBytes, this.manifest.sdkName);
    this.pageStore = new BoundedR2PageStore({
      bucket: resolvedBucket,
      key: r2Key || `lazy-sdk/${this.manifest.sdkName}/pages.bin`,
      totalPages: this.manifest.totalPages,
      strict: false,
    });
    this.maxCachePages = Math.max(1, Math.floor(Number(maxCachePages) || 32));
    this.pageCache = new Map();
    this.cacheHits = 0;
    this.cacheMisses = 0;
    this.pagesFetched = 0;
    this.integrityRejections = 0;
    this.mounted = false;
    this.mountMs = 0;
    this.loadedSymbols = new Set();
    this.symbolCalls = 0;
  }

  async readPage(pageIndex) {
    if (!this.mounted) {
      this.mount();
    }
    const pfn = Math.floor(Number(pageIndex));
    if (!Number.isInteger(pfn) || pfn < 0 || pfn >= this.manifest.totalPages) {
      return {
        ok: false,
        pageIndex: pfn,
        error: `page_out_of_range:${pfn}`,
      };
    }
    const t0 = performance.now();
    let bytes = this.pageCache.get(pfn) || null;
    let fromCache = false;
    let digest;
    if (bytes) {
      fromCache = true;
      this.cacheHits += 1;
      this.pageCache.delete(pfn);
      this.pageCache.set(pfn, bytes);
      digest = await sha256Hex(bytes);
    } else {
      this.cacheMisses += 1;
      const fetched = await this.pageStore.readRange(pfn * LAZY_SDK_PAGE_BYTES, LAZY_SDK_PAGE_BYTES);
      this.pagesFetched += 1;
      if (!(fetched instanceof Uint8Array) || fetched.byteLength !== LAZY_SDK_PAGE_BYTES) {
        this.integrityRejections += 1;
        return {
          ok: false,
          pageIndex: pfn,
          error: `integrity_length_mismatch: expected ${LAZY_SDK_PAGE_BYTES}, got ${fetched ? fetched.byteLength : 0}`,
        };
      }
      digest = await sha256Hex(fetched);
      const pinnedHash = this.manifest.pageHashes instanceof Map ? this.manifest.pageHashes.get(pfn) : null;
      const expectedDigest =
        pinnedHash ||
        (await sha256Hex(materializeLazySdkPageBytes(this.manifest.sdkName, pfn, this.manifest.totalPages)));
      if (digest !== expectedDigest) {
        this.integrityRejections += 1;
        return {
          ok: false,
          pageIndex: pfn,
          error: `integrity_hash_mismatch: expected ${expectedDigest.slice(0, 16)}, got ${digest.slice(0, 16)}`,
        };
      }
      bytes = fetched;
      this.pageCache.set(pfn, bytes);
      while (this.pageCache.size > this.maxCachePages) {
        const oldest = this.pageCache.keys().next().value;
        if (oldest === undefined) {
          break;
        }
        this.pageCache.delete(oldest);
      }
    }
    return {
      ok: true,
      pageIndex: pfn,
      bytes,
      byteLength: bytes.byteLength,
      fromCache,
      sha256: digest,
      loadMs: Math.round((performance.now() - t0) * 1000) / 1000,
    };
  }

  mount() {
    const t0 = performance.now();
    this.mounted = true;
    this.mountMs = Math.round((performance.now() - t0) * 1000) / 1000;
    return {
      ok: true,
      sdkName: this.manifest.sdkName,
      totalSdkBytes: this.manifest.totalBytes,
      symbolCount: this.manifest.symbolCount,
      backingMode: this.backingMode,
      mountMs: this.mountMs,
      eagerBytesFetched: 0,
    };
  }

  async loadSymbol(symbolName) {
    if (!this.mounted) {
      this.mount();
    }
    const clean = String(symbolName || "").trim();
    const entry = this.manifest.symbols.get(clean);
    if (!entry) {
      return {
        ok: false,
        symbol: clean,
        error: `unknown symbol: ${clean}`,
      };
    }
    const t0 = performance.now();
    let bytes = this.pageCache.get(entry.pageIndex) || null;
    let fromCache = false;
    let digest;
    if (bytes) {
      fromCache = true;
      this.cacheHits += 1;
      this.pageCache.delete(entry.pageIndex);
      this.pageCache.set(entry.pageIndex, bytes);
      digest = await sha256Hex(bytes);
    } else {
      this.cacheMisses += 1;
      const fetched = await this.pageStore.readRange(entry.offset, entry.length);
      this.pagesFetched += 1;
      if (!(fetched instanceof Uint8Array) || fetched.byteLength !== entry.length) {
        return {
          ok: false,
          symbol: entry.name,
          pageIndex: entry.pageIndex,
          error: `integrity_length_mismatch: expected ${entry.length}, got ${fetched ? fetched.byteLength : 0}`,
        };
      }
      digest = await sha256Hex(fetched);
      const pinnedHash = this.manifest.pageHashes instanceof Map ? this.manifest.pageHashes.get(entry.pageIndex) : null;
      const expectedDigest =
        pinnedHash ||
        (await sha256Hex(materializeLazySdkPageBytes(this.manifest.sdkName, entry.pageIndex, this.manifest.totalPages)));
      if (digest !== expectedDigest) {
        return {
          ok: false,
          symbol: entry.name,
          pageIndex: entry.pageIndex,
          error: `integrity_hash_mismatch: expected ${expectedDigest.slice(0, 16)}, got ${digest.slice(0, 16)}`,
        };
      }
      bytes = fetched;
      this.pageCache.set(entry.pageIndex, bytes);
      while (this.pageCache.size > this.maxCachePages) {
        const oldest = this.pageCache.keys().next().value;
        if (oldest === undefined) {
          break;
        }
        this.pageCache.delete(oldest);
      }
    }
    const loadMs = Math.round((performance.now() - t0) * 1000) / 1000;
    this.loadedSymbols.add(entry.name);
    this.symbolCalls += 1;

    return {
      ok: true,
      symbol: entry.name,
      namespace: entry.namespace,
      pageIndex: entry.pageIndex,
      byteLength: bytes.byteLength,
      fromCache,
      headerPreview: DEC.decode(bytes.subarray(0, 64)).split("\n")[0],
      sha256: digest,
      loadMs,
    };
  }

  stats() {
    const bytesFetched = this.pagesFetched * LAZY_SDK_PAGE_BYTES;
    const totalSdkBytes = this.manifest.totalBytes;
    const savingsRatio = totalSdkBytes > 0 ? Math.round((1 - bytesFetched / totalSdkBytes) * 10000) / 10000 : 0;
    return {
      sdkName: this.manifest.sdkName,
      mounted: this.mounted,
      mountMs: this.mountMs,
      backingMode: this.backingMode,
      totalSdkBytes,
      totalPages: this.manifest.totalPages,
      symbolCount: this.manifest.symbolCount,
      loadedSymbols: this.loadedSymbols.size,
      symbolCalls: this.symbolCalls,
      pagesFetched: this.pagesFetched,
      bytesFetched,
      cacheHits: this.cacheHits,
      cacheMisses: this.cacheMisses,
      cachePages: this.pageCache.size,
      integrityRejections: this.integrityRejections,
      manifestRootSha256: this.manifest.manifestRootSha256,
      savingsRatio,
    };
  }
}

function vfsErr(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

function normalizeBlkPath(rawPath) {
  const clean = String(rawPath || "/").replace(/\/+/g, "/").replace(/\/+$/, "");
  return clean === "" ? "/" : clean.startsWith("/") ? clean : `/${clean}`;
}

export class MerkleBlockVfs {
  constructor(options = {}) {
    this.pager = options.pager instanceof LazySdkPager ? options.pager : new LazySdkPager(options);
    this.pager.mount();
    this.version = 1;
  }

  manifestBytes() {
    const m = this.pager.manifest;
    return ENC.encode(
      `${JSON.stringify(
        {
          sdkName: m.sdkName,
          manifestRootSha256: m.manifestRootSha256,
          totalBytes: m.totalBytes,
          pageBytes: m.pageBytes,
          totalPages: m.totalPages,
          symbolCount: m.symbolCount,
          sampleSymbols: m.symbolList.slice(0, 16).map((s) => s.name),
        },
        null,
        2
      )}\n`
    );
  }

  statsBytes() {
    return ENC.encode(`${JSON.stringify(this.pager.stats(), null, 2)}\n`);
  }

  getattr(rawPath) {
    const p = normalizeBlkPath(rawPath);
    const now = Date.now();
    if (p === "/" || p === "/symbols") {
      return { type: "dir", mode: 0o555, size: 0, mtimeMs: now };
    }
    if (p === "/manifest.json") {
      return { type: "file", mode: 0o444, size: this.manifestBytes().byteLength, mtimeMs: now };
    }
    if (p === "/stats.json") {
      return { type: "file", mode: 0o444, size: this.statsBytes().byteLength, mtimeMs: now };
    }
    if (p === "/image.bin") {
      return { type: "file", mode: 0o444, size: this.pager.manifest.totalBytes, mtimeMs: now };
    }
    if (p.startsWith("/symbols/") && p.endsWith(".bin")) {
      const symName = p.slice("/symbols/".length, -".bin".length);
      const entry = this.pager.manifest.symbols.get(symName);
      if (entry) {
        return { type: "file", mode: 0o444, size: entry.length, mtimeMs: now };
      }
    }
    throw vfsErr("ENOENT", p);
  }

  readdir(rawPath) {
    const p = normalizeBlkPath(rawPath);
    if (p === "/") {
      return [
        { name: "image.bin", type: "file" },
        { name: "manifest.json", type: "file" },
        { name: "stats.json", type: "file" },
        { name: "symbols", type: "dir" },
      ];
    }
    if (p === "/symbols") {
      return this.pager.manifest.symbolList.map((s) => ({
        name: `${s.name}.bin`,
        type: "file",
      }));
    }
    throw vfsErr("ENOTDIR", p);
  }

  async open(rawPath) {
    const p = normalizeBlkPath(rawPath);
    if (p === "/manifest.json") {
      const bytes = this.manifestBytes();
      return {
        read: (offset, length) => bytes.slice(offset, Math.min(bytes.byteLength, offset + length)),
        write: () => {
          throw vfsErr("EACCES", "read-only /mnt/blk");
        },
        getattr: () => ({ type: "file", mode: 0o444, size: bytes.byteLength, mtimeMs: Date.now() }),
        close: () => {},
      };
    }
    if (p === "/stats.json") {
      const bytes = this.statsBytes();
      return {
        read: (offset, length) => bytes.slice(offset, Math.min(bytes.byteLength, offset + length)),
        write: () => {
          throw vfsErr("EACCES", "read-only /mnt/blk");
        },
        getattr: () => ({ type: "file", mode: 0o444, size: bytes.byteLength, mtimeMs: Date.now() }),
        close: () => {},
      };
    }
    if (p === "/image.bin") {
      const pager = this.pager;
      const totalBytes = pager.manifest.totalBytes;
      return {
        async read(offset, length) {
          const start = Math.max(0, Math.floor(Number(offset || 0)));
          const want = Math.max(0, Math.min(totalBytes - start, Math.floor(Number(length || 0))));
          if (want === 0) {
            return new Uint8Array(0);
          }
          const out = new Uint8Array(want);
          let written = 0;
          while (written < want) {
            const abs = start + written;
            const pfn = Math.floor(abs / LAZY_SDK_PAGE_BYTES);
            const inPage = abs % LAZY_SDK_PAGE_BYTES;
            const take = Math.min(want - written, LAZY_SDK_PAGE_BYTES - inPage);
            const pageRes = await pager.readPage(pfn);
            if (!pageRes.ok) {
              throw vfsErr("EIO", pageRes.error || `integrity failure on page ${pfn}`);
            }
            out.set(pageRes.bytes.subarray(inPage, inPage + take), written);
            written += take;
          }
          return out;
        },
        write: () => {
          throw vfsErr("EACCES", "read-only /mnt/blk/image.bin");
        },
        getattr: () => ({ type: "file", mode: 0o444, size: totalBytes, mtimeMs: Date.now() }),
        close: () => {},
      };
    }
    if (p.startsWith("/symbols/") && p.endsWith(".bin")) {
      const symName = p.slice("/symbols/".length, -".bin".length);
      const entry = this.pager.manifest.symbols.get(symName);
      if (!entry) {
        throw vfsErr("ENOENT", p);
      }
      const pager = this.pager;
      return {
        async read(offset, length) {
          const start = Math.max(0, Math.floor(Number(offset || 0)));
          const want = Math.max(0, Math.min(entry.length - start, Math.floor(Number(length || 0))));
          if (want === 0) {
            return new Uint8Array(0);
          }
          const loaded = await pager.loadSymbol(symName);
          if (!loaded.ok) {
            throw vfsErr("EIO", loaded.error || `integrity failure on symbol ${symName}`);
          }
          const pageBytes = pager.pageCache.get(entry.pageIndex);
          if (!pageBytes) {
            throw vfsErr("EIO", `missing verified page ${entry.pageIndex}`);
          }
          return pageBytes.slice(start, start + want);
        },
        write: () => {
          throw vfsErr("EACCES", "read-only /mnt/blk/symbols");
        },
        getattr: () => ({ type: "file", mode: 0o444, size: entry.length, mtimeMs: Date.now() }),
        close: () => {},
      };
    }
    throw vfsErr("ENOENT", p);
  }
}
