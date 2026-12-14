import { BoundedR2PageStore } from "./ai-vfs.mjs";
import { sanitizeBoxName, sha256Hex } from "./core/primitives.mjs";

export const LAZY_SDK_PAGE_BYTES = 4096;
export const LAZY_SDK_DEFAULT_TOTAL_BYTES = 16 * 1024 * 1024;
export const LAZY_SDK_DEFAULT_SYMBOL_COUNT = 256;

const ENC = new TextEncoder();
const DEC = new TextDecoder();

function createLocalMemoryR2Bucket(totalBytes, sdkName) {
  const totalPages = Math.ceil(totalBytes / LAZY_SDK_PAGE_BYTES);
  const generatedPages = new Map();

  function materializePage(pageIdx) {
    const cached = generatedPages.get(pageIdx);
    if (cached) {
      return cached;
    }
    const buf = new Uint8Array(LAZY_SDK_PAGE_BYTES);
    const header = ENC.encode(
      `SPORE-LAZY-SDK:${sdkName}:page=${pageIdx}:totalPages=${totalPages}\n`
    );
    buf.set(header.subarray(0, Math.min(header.length, buf.length)), 0);
    for (let i = header.length; i < LAZY_SDK_PAGE_BYTES; i++) {
      buf[i] = (pageIdx * 31 + i * 17) & 0xff;
    }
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
    this.mounted = false;
    this.mountMs = 0;
    this.loadedSymbols = new Set();
    this.symbolCalls = 0;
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
    if (bytes) {
      fromCache = true;
      this.cacheHits += 1;
      this.pageCache.delete(entry.pageIndex);
      this.pageCache.set(entry.pageIndex, bytes);
    } else {
      this.cacheMisses += 1;
      bytes = await this.pageStore.readRange(entry.offset, entry.length);
      this.pagesFetched += 1;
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
    const digest = await sha256Hex(bytes);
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
      savingsRatio,
    };
  }
}
