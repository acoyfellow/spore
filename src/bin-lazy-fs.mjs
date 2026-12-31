import {ZERO,loadZero} from "./zerolang.mjs";
export const DEFAULT_SPORE_RELEASE_BASE =
  "https://github.com/acoyfellow/spore/releases/download/spore-bins-v1";

export const DEFAULT_BIN_NAMES = [
  "micropython",
  "lua",
  "janet",
  "hello-rs",
  "hello-go",
  "rg",
  "esbuild",
  "llrt",
  "tcc",
  "tcc-sysroot.tar.gz",
  "mlr",
  "valkey-server",
  "valkey-cli",
  "nats-server",
  "nats",
  "typst",
  "cadical",
  "opa",
  "semguard",
  "atomvm",
  "beam-demo.avm",
  "estdlib.avm",
  "spored",
  "bgrep",
  "bfd",
  "bdu",
  "ultra",
  "zero",
  "bjq",
  "bawk",
  "qjs",
  "jq",
  "sqlite3",
  "nano",
];

export const DEFAULT_GLIBC_LIB_NAMES = [
  "ld-linux-aarch64.so.1",
  "libc.so.6",
  "libm.so.6",
];

export const GLIBC_LIB_SET = new Set(DEFAULT_GLIBC_LIB_NAMES);

function fsErr(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

export class BinLazyFs {
  constructor({ entries = [], fetchBinary, maxCacheBytes = 12 * 1024 * 1024 }) {
    if (typeof fetchBinary !== "function") {
      throw new Error("BinLazyFs requires fetchBinary(name, meta)");
    }
    this.fetchBinary = fetchBinary;
    this.entries = new Map();
    this.cache = new Map();
    this.cacheBytes = 0;
    this.maxCacheBytes = Number(maxCacheBytes || 12 * 1024 * 1024);
    this.inFlight = new Map();
    this.statsData = { fetched: 0, bytesFetched: 0, cacheHits: 0, fetchedBins: [] };
    this.setEntries(entries);
  }

  setEntries(entries) {
    for (const item of entries) {
      if (!item || typeof item.name !== "string") {continue;}
      const name = item.name.replace(/^\/+/, "");
      if (!name) {continue;}
      this.entries.set(name, {
        name,
        size: name === "ultra" ? 5766208 : name === "qjs" ? 2546640 : name === "jq" ? 1797688 : name === "sqlite3" ? 1347712 : name === "nano" ? 457640 : name === "zero" ? ZERO.size : Number(item.size || 0),
        mode: Number(item.mode || (name.endsWith(".tar.gz") ? 0o644 : 0o755)),
        key: item.key || name,
        sha256: item.sha256 || (name === "nano" ? "62ce111b9175f445fce9f24daa6d311875ffebc1d964aa398cc79e2e51e50f31" : null),
      });
    }
  }

  getattr(rawPath) {
    const clean = String(rawPath || "/").replace(/^\/+/, "");
    if (!clean) {return { type: "dir", mode: 0o755, size: 0, mtimeMs: Date.now() };}
    const meta = this.entries.get(clean);
    if (!meta) {throw fsErr("ENOENT", clean);}
    const cached = this.cache.get(clean);
    return {
      type: "file",
      mode: meta.mode,
      size: cached ? cached.byteLength : meta.size,
      mtimeMs: Date.now(),
    };
  }

  readdir(rawPath) {
    const clean = String(rawPath || "/").replace(/^\/+/, "");
    if (clean) {throw fsErr("ENOTDIR", clean);}
    return [...this.entries.keys()]
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .map((name) => ({ name, type: "file" }));
  }

  async loadBytes(clean, meta) {
    const cached = this.cache.get(clean);
    if (cached) {
      this.statsData.cacheHits += 1;
      return cached;
    }
    let pending = this.inFlight.get(clean);
    if (!pending) {
      pending = Promise.resolve(this.fetchBinary(clean, meta))
        .then(async (raw) => {
          const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
          if (meta?.sha256) {
            const digest = await crypto.subtle.digest("SHA-256", bytes);
            const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
            if (hex !== String(meta.sha256).toLowerCase()) {
              throw new Error(`Binary SHA-256 mismatch for ${clean}: ${hex}`);
            }
          }
          if (bytes.byteLength <= this.maxCacheBytes) {
            const prev = this.cache.get(clean);
            if (prev) { this.cacheBytes -= prev.byteLength; this.cache.delete(clean); }
            while (this.cacheBytes + bytes.byteLength > this.maxCacheBytes && this.cache.size > 0) {
              const oldest = this.cache.keys().next().value;
              const oldVal = this.cache.get(oldest);
              this.cache.delete(oldest);
              this.cacheBytes -= oldVal ? oldVal.byteLength : 0;
            }
            this.cache.set(clean, bytes);
            this.cacheBytes += bytes.byteLength;
          }
          this.statsData.fetched += 1;
          this.statsData.bytesFetched += bytes.byteLength;
          this.statsData.fetchedBins.push({ name: clean, bytes: bytes.byteLength });
          return bytes;
        })
        .finally(() => {
          this.inFlight.delete(clean);
        });
      this.inFlight.set(clean, pending);
    }
    return pending;
  }

  async open(rawPath) {
    const clean = String(rawPath || "/").replace(/^\/+/, "");
    const meta = this.entries.get(clean);
    if (!meta) {throw fsErr("ENOENT", clean);}
    const bytes = await this.loadBytes(clean, meta);
    return {
      read: (offset, length) => {
        if (offset >= bytes.byteLength) {return new Uint8Array(0);}
        return bytes.slice(offset, Math.min(bytes.byteLength, offset + length));
      },
      getattr: () => ({ type: "file", mode: meta.mode, size: bytes.byteLength, mtimeMs: Date.now() }),
      close: () => {},
    };
  }

  async warm(names = []) {
    const t0 = Date.now();
    const target =
      Array.isArray(names) && names.length > 0
        ? names.map((n) => String(n || "").replace(/^\/+/, "")).filter((n) => this.entries.has(n))
        : [...this.entries.keys()];
    const warmed = [];
    const alreadyCached = [];
    let bytesLoaded = 0;
    for (const clean of target) {
      const meta = this.entries.get(clean);
      if (!meta) {continue;}
      const had = this.cache.has(clean);
      const bytes = await this.loadBytes(clean, meta);
      bytesLoaded += bytes.byteLength;
      if (had) {alreadyCached.push(clean);}
      else {warmed.push(clean);}
    }
    return {
      warmed: warmed.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
      alreadyCached: alreadyCached.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
      bytesLoaded,
      warmMs: Date.now() - t0,
      stats: this.stats(),
    };
  }

  stats() {
    return {
      totalBins: this.entries.size,
      available: [...this.entries.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
      fetched: this.statsData.fetched,
      bytesFetched: this.statsData.bytesFetched,
      cacheHits: this.statsData.cacheHits,
      fetchedBins: [...this.statsData.fetchedBins],
    };
  }
}

const recentManifests = new WeakMap();
const manifestTtlMs = 60_000;
let releaseManifest;
let sharedR2Manifest = null;
const SHARED_BIN_CACHE_MAX_BYTES = 8 * 1024 * 1024;
const SHARED_BIN_CACHE = new Map();
let sharedBinCacheBytes = 0;

function readSharedBinCache(key) {
  const hit = SHARED_BIN_CACHE.get(key);
  if (!hit) {return null;}
  SHARED_BIN_CACHE.delete(key);
  SHARED_BIN_CACHE.set(key, hit);
  return hit;
}

function writeSharedBinCache(key, bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > SHARED_BIN_CACHE_MAX_BYTES) {
    return;
  }
  const existing = SHARED_BIN_CACHE.get(key);
  if (existing) {
    sharedBinCacheBytes -= existing.byteLength;
    SHARED_BIN_CACHE.delete(key);
  }
  while (sharedBinCacheBytes + bytes.byteLength > SHARED_BIN_CACHE_MAX_BYTES && SHARED_BIN_CACHE.size > 0) {
    const oldestKey = SHARED_BIN_CACHE.keys().next().value;
    const oldest = SHARED_BIN_CACHE.get(oldestKey);
    SHARED_BIN_CACHE.delete(oldestKey);
    sharedBinCacheBytes -= oldest ? oldest.byteLength : 0;
  }
  SHARED_BIN_CACHE.set(key, bytes);
  sharedBinCacheBytes += bytes.byteLength;
}

export function createManifestLoader(bucket, load = loadManifestEntries, now = Date.now, options = {}) {
  let pending;
  const useSharedCache = Boolean(options?.sharedCache);
  return () => {
    if (useSharedCache && sharedR2Manifest && sharedR2Manifest.expiresAt > now()) {
      return Promise.resolve(sharedR2Manifest.value);
    }
    const cached = bucket && recentManifests.get(bucket);
    if (cached && cached.expiresAt > now()) {return Promise.resolve(cached.value);}
    if (!pending) {
      pending = load({ bucket }).then((value) => {
        if (bucket && value.source === "r2") {
          const entry = { value, expiresAt: now() + manifestTtlMs };
          recentManifests.set(bucket, entry);
          if (useSharedCache) {
            sharedR2Manifest = entry;
          }
        }
        return value;
      }).finally(() => {pending = null;});
    }
    return pending;
  };
}

export async function loadManifestEntries({ bucket = null, releaseBaseUrl = DEFAULT_SPORE_RELEASE_BASE, fetchImpl = fetch } = {}) {
  if (bucket && typeof bucket.get === "function") {
    try {
      const obj = await bucket.get("manifest.json");
      if (obj) {
        const parsed = await obj.json();
        if (Array.isArray(parsed?.entries) && parsed.entries.length > 0) {
          return { source: "r2", entries: parsed.entries };
        }
      }
    } catch {}
  }
  if (releaseBaseUrl && typeof fetchImpl === "function") {
    const sharedRelease = releaseBaseUrl === DEFAULT_SPORE_RELEASE_BASE && fetchImpl === fetch;
    if (sharedRelease && releaseManifest?.expiresAt > Date.now()) {return releaseManifest.value;}
    try {
      const res = await fetchImpl(`${releaseBaseUrl.replace(/\/+$/, "")}/manifest.json`, {
        headers: { "user-agent": "spore-bin-lazy-fs/1.0" },
      });
      if (res.ok) {
        const parsed = await res.json();
        if (Array.isArray(parsed?.entries) && parsed.entries.length > 0) {
          const value = { source: "release", entries: parsed.entries };
          if (sharedRelease) {releaseManifest = { value, expiresAt: Date.now() + manifestTtlMs };}
          return value;
        }
      }
    } catch {}
  }
  return {
    source: "default",
    entries: DEFAULT_BIN_NAMES.map((name) => ({ name, size: 0 })),
  };
}

export function createSporeBinsFs({
  bucket = null,
  releaseBaseUrl = DEFAULT_SPORE_RELEASE_BASE,
  entries = DEFAULT_BIN_NAMES.map((name) => ({ name, size: 0 })),
  fetchImpl = fetch,
  sharedCache = false,
} = {}) {
  return new BinLazyFs({
    entries,
    fetchBinary: async (name, meta) => {
      if (name === "qjs" || name === "jq" || name === "sqlite3") {
        const expected = name === "qjs"
          ? { size: 2546640, sha256: "2c005c7171424a598d31c53c8dc4a0ae2e4958eb6fbb37908c885a307c78187c" }
          : name === "jq"
            ? { size: 1797688, sha256: "8b85c817833814ddca00a144c33705546355afccf0cf39b188f3cdb48b852309" }
            : { size: 1347712, sha256: "5ead45cc16821d60b85c1ac1375a67b5ff1f87b10a45365f1417fb261ac2d87a" };
        const obj = await bucket?.get?.(name);
        if (!obj || obj.size !== expected.size) {throw fsErr("ENOENT", `Missing pinned ${name}`);}
        const bytes = new Uint8Array(await obj.arrayBuffer());
        const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
        if (Array.from(digest, b => b.toString(16).padStart(2, "0")).join("") !== expected.sha256) {throw fsErr("EIO", `${name} checksum mismatch`);}
        return bytes;
      }
      if (name === "ultra") {
        const obj = await bucket?.get?.("ultra");
        if (!obj || obj.size!==5766208) {throw fsErr("ENOENT","Missing pinned ARM64 Ultra");}
        const bytes = new Uint8Array(await obj.arrayBuffer());
        const digest = new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
        if (Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("")!=="f364063776237da0c5e9d72204661c5087e691be29fc1567155d8e1aec2ddd71") {throw fsErr("EIO","Ultra checksum mismatch");}
        return bytes;
      }
      if (name === "zero") {return loadZero({bucket,fetchImpl,allowRelease:releaseBaseUrl===DEFAULT_SPORE_RELEASE_BASE});}
      const key = meta?.key || name;
      if (sharedCache) {
        const hit = readSharedBinCache(key);
        if (hit) {return hit;}
      }
      if (bucket && typeof bucket.get === "function") {
        const obj = await bucket.get(key);
        if (obj) {
          const bytes = new Uint8Array(await obj.arrayBuffer());
          if (sharedCache) {writeSharedBinCache(key, bytes);}
          return bytes;
        }
      }
      if (releaseBaseUrl && typeof fetchImpl === "function") {
        const url = `${releaseBaseUrl.replace(/\/+$/, "")}/${encodeURIComponent(key)}`;
        const res = await fetchImpl(url, {
          headers: { "user-agent": "spore-bin-lazy-fs/1.0" },
        });
        if (!res.ok) {throw fsErr("ENOENT", `bin fetch failed (${res.status}): ${key}`);}
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (sharedCache) {writeSharedBinCache(key, bytes);}
        return bytes;
      }
      throw fsErr("ENOENT", `bin unavailable: ${key}`);
    },
  });
}

export function createGlibcLazyFs({
  bucket = null,
  releaseBaseUrl = DEFAULT_SPORE_RELEASE_BASE,
  entries = DEFAULT_GLIBC_LIB_NAMES.map((name) => ({ name, key: name, size: 0 })),
  fetchImpl = fetch,
  sharedCache = false,
} = {}) {
  const inner = createSporeBinsFs({
    bucket,
    releaseBaseUrl,
    entries: entries.filter((e) => e && GLIBC_LIB_SET.has(String(e.name || "").replace(/^\/+/, ""))),
    fetchImpl,
    sharedCache,
  });

  function mapLibPath(rawPath) {
    const clean = String(rawPath || "/").replace(/^\/+/, "").replace(/\/+$/, "");
    if (!clean) {return { kind: "root" };}
    if (clean === "aarch64-linux-gnu") {return { kind: "archdir" };}
    if (clean.startsWith("aarch64-linux-gnu/")) {
      const sub = clean.slice("aarch64-linux-gnu/".length);
      if (sub === "libc.so.6" || sub === "libm.so.6") {return { kind: "file", key: sub };}
      return { kind: "missing", name: clean };
    }
    if (GLIBC_LIB_SET.has(clean)) {return { kind: "file", key: clean };}
    return { kind: "missing", name: clean };
  }

  return {
    setEntries(allEntries) {
      const filtered = (allEntries || []).filter(
        (e) => e && GLIBC_LIB_SET.has(String(e.name || "").replace(/^\/+/, ""))
      );
      if (filtered.length > 0) {
        inner.setEntries(filtered);
      }
    },
    getattr(rawPath) {
      const target = mapLibPath(rawPath);
      if (target.kind === "root" || target.kind === "archdir") {
        return { type: "dir", mode: 0o755, size: 0, mtimeMs: Date.now() };
      }
      if (target.kind === "file") {
        return inner.getattr(`/${target.key}`);
      }
      throw fsErr("ENOENT", target.name);
    },
    readdir(rawPath) {
      const target = mapLibPath(rawPath);
      if (target.kind === "root") {
        return [
          { name: "aarch64-linux-gnu", type: "dir" },
          ...inner.readdir("/"),
        ];
      }
      if (target.kind === "archdir") {
        return [
          { name: "libc.so.6", type: "file" },
          { name: "libm.so.6", type: "file" },
        ];
      }
      throw fsErr("ENOTDIR", rawPath);
    },
    async open(rawPath) {
      const target = mapLibPath(rawPath);
      if (target.kind !== "file") {
        throw fsErr("ENOENT", rawPath);
      }
      return inner.open(`/${target.key}`);
    },
    warm: (names) => inner.warm(names),
    stats: () => inner.stats(),
  };
}
