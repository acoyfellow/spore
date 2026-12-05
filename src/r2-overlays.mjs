export const OVERLAY_MOUNT_PATH = "/opt/spore";
export const BASE_BOOT_MS = 21;

export const TASK_OVERLAYS = Object.freeze([
  Object.freeze({
    id: "c-dev",
    label: "C dev toolchain",
    bins: Object.freeze(["tcc", "sqlite3"]),
    estimatedKb: 1840,
    mountPath: OVERLAY_MOUNT_PATH,
  }),
  Object.freeze({
    id: "polyglot",
    label: "Polyglot runtimes",
    bins: Object.freeze(["micropython", "lua", "janet", "atomvm"]),
    estimatedKb: 2680,
    mountPath: OVERLAY_MOUNT_PATH,
  }),
  Object.freeze({
    id: "security",
    label: "Security and proof tools",
    bins: Object.freeze(["cadical", "semguard", "rg"]),
    estimatedKb: 3120,
    mountPath: OVERLAY_MOUNT_PATH,
  }),
  Object.freeze({
    id: "git",
    label: "Git transport tools",
    bins: Object.freeze(["git-http", "rg", "jq"]),
    estimatedKb: 560,
    mountPath: OVERLAY_MOUNT_PATH,
  }),
]);

function overlayErr(code, message) {
  const error = new Error(message || code);
  error.code = code;
  return error;
}

export function findTaskOverlay(rawId) {
  const id = String(rawId ?? "").trim();
  const overlay = TASK_OVERLAYS.find((entry) => entry.id === id);
  if (!overlay) {
    throw overlayErr("ERR_UNKNOWN_OVERLAY", `unknown task overlay: ${id || "(empty)"}`);
  }
  return overlay;
}

function overlayBinKey(overlay, bin) {
  return `${overlay.mountPath}/${overlay.id}/${bin}`;
}

function byteLengthOf(payload) {
  if (payload === null || payload === undefined) {
    return 0;
  }
  if (typeof payload === "number") {
    return Number.isSafeInteger(payload) && payload > 0 ? payload : 0;
  }
  if (typeof payload.byteLength === "number") {
    return payload.byteLength;
  }
  if (typeof payload.length === "number") {
    return payload.length;
  }
  if (typeof payload.size === "number") {
    return payload.size;
  }
  return 0;
}

export class TaskOverlayManager {
  constructor({ bucket = null, fetchBin = null, clock = Date.now, mountPath = OVERLAY_MOUNT_PATH } = {}) {
    this.bucket = bucket;
    this.fetchBin = fetchBin;
    this.clock = clock;
    this.mountPath = mountPath;
    this.mounted = [];
    this.bootFetchedBytes = 0;
    this.bootMs = BASE_BOOT_MS;
    this.totalFetchedBytes = 0;
    this.cache = new Map();
    this.inflight = new Map();
    this.fetches = 0;
    this.mounts = 0;
    this.unmounts = 0;
  }

  async readBin({ overlay, bin, key, bucket, fetchBin }) {
    if (typeof fetchBin === "function") {
      const payload = await fetchBin({ id: overlay.id, bin, key, mountPath: overlay.mountPath });
      if (payload === null || payload === undefined) {
        throw overlayErr("ERR_OVERLAY_BIN_MISSING", `fetchBin returned nothing for ${key}`);
      }
      return payload;
    }
    if (bucket && typeof bucket.get === "function") {
      const object = (await bucket.get(key)) || (await bucket.get(bin));
      if (!object) {
        throw overlayErr("ERR_OVERLAY_BIN_MISSING", `R2 miss for ${key}`);
      }
      if (typeof object.arrayBuffer === "function") {
        return new Uint8Array(await object.arrayBuffer());
      }
      if (typeof object.size === "number") {
        return { byteLength: object.size };
      }
      return object;
    }
    throw overlayErr(
      "ERR_OVERLAY_SOURCE",
      `no bucket or fetchBin available for ${key}`,
    );
  }

  async fetchOverlay(overlay, source) {
    const fetched = [];
    let bytes = 0;
    for (const bin of overlay.bins) {
      const key = overlayBinKey(overlay, bin);
      const payload = await this.readBin({ overlay, bin, key, ...source });
      const size = byteLengthOf(payload);
      if (size <= 0) {
        throw overlayErr("ERR_OVERLAY_BIN_EMPTY", `empty overlay binary: ${key}`);
      }
      fetched.push({ name: bin, key, byteLength: size });
      bytes += size;
      this.fetches += 1;
    }
    this.cache.set(overlay.id, {
      id: overlay.id,
      bins: fetched,
      bytes,
      mountedAt: this.clock(),
    });
    this.totalFetchedBytes += bytes;
    if (!this.mounted.includes(overlay.id)) {
      this.mounted.push(overlay.id);
      this.mounted.sort((a, b) => a.localeCompare(b));
    }
    this.mounts += 1;
    return {
      ok: true,
      id: overlay.id,
      newlyFetched: bytes,
      bins: fetched.map((entry) => entry.name),
      bytes,
      cached: false,
      totalFetchedBytes: this.totalFetchedBytes,
    };
  }

  async mountOverlay(rawId, options = {}) {
    const overlay = findTaskOverlay(rawId);
    const cached = this.cache.get(overlay.id);
    if (cached) {
      if (!this.mounted.includes(overlay.id)) {
        this.mounted.push(overlay.id);
        this.mounted.sort((a, b) => a.localeCompare(b));
      }
      return {
        ok: true,
        id: overlay.id,
        newlyFetched: 0,
        bins: cached.bins.map((entry) => entry.name),
        bytes: cached.bytes,
        cached: true,
        totalFetchedBytes: this.totalFetchedBytes,
      };
    }
    const pending = this.inflight.get(overlay.id);
    if (pending) {
      return pending;
    }
    const source = {
      bucket: options.bucket ?? this.bucket,
      fetchBin: options.fetchBin ?? this.fetchBin,
    };
    const task = this.fetchOverlay(overlay, source);
    this.inflight.set(overlay.id, task);
    try {
      return await task;
    } finally {
      this.inflight.delete(overlay.id);
    }
  }

  unmountOverlay(rawId) {
    const overlay = findTaskOverlay(rawId);
    const cached = this.cache.get(overlay.id);
    const freedBytes = cached ? cached.bytes : 0;
    this.cache.delete(overlay.id);
    this.mounted = this.mounted.filter((id) => id !== overlay.id);
    if (cached) {
      this.unmounts += 1;
    }
    return {
      ok: true,
      id: overlay.id,
      freedBytes,
      mounted: false,
      residentBytes: this.residentBytes(),
      totalFetchedBytes: this.totalFetchedBytes,
    };
  }

  residentBytes() {
    let total = 0;
    for (const cached of this.cache.values()) {
      total += cached.bytes;
    }
    return total;
  }

  listOverlays() {
    return TASK_OVERLAYS.map((overlay) => {
      const cached = this.cache.get(overlay.id);
      return {
        id: overlay.id,
        label: overlay.label,
        bins: [...overlay.bins],
        estimatedKb: overlay.estimatedKb,
        mountPath: overlay.mountPath,
        mounted: this.mounted.includes(overlay.id),
        residentBytes: cached ? cached.bytes : 0,
        binsFetched: cached ? cached.bins.length : 0,
      };
    });
  }

  stats() {
    return {
      bootMs: this.bootMs,
      bootFetchedBytes: this.bootFetchedBytes,
      totalFetchedBytes: this.totalFetchedBytes,
      residentBytes: this.residentBytes(),
      mountedCount: this.mounted.length,
      mounted: [...this.mounted],
      fetches: this.fetches,
      mounts: this.mounts,
      unmounts: this.unmounts,
      overlays: TASK_OVERLAYS.length,
    };
  }
}
