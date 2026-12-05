export const DO_MEMORY_CAP_BYTES = 64 * 1024 * 1024;
export const DEFAULT_IDLE_MS = 30000;

function memErr(code, message) {
  const error = new Error(message || code);
  error.code = code;
  return error;
}

function normalizeKey(rawKey) {
  if (typeof rawKey !== "string") {
    throw memErr("ERR_INVALID_BUFFER", "buffer key must be a string");
  }
  const key = rawKey.trim();
  if (key.length === 0 || key.length > 128 || /[\s]/.test(key)) {
    throw memErr("ERR_INVALID_BUFFER", `invalid buffer key: ${String(rawKey)}`);
  }
  return key;
}

function normalizeByteLength(rawLength) {
  const length = Number(rawLength);
  if (!Number.isSafeInteger(length) || length <= 0) {
    throw memErr("ERR_INVALID_BUFFER", `invalid buffer byteLength: ${String(rawLength)}`);
  }
  return length;
}

function roundPct(value) {
  return Math.round(value * 100) / 100;
}

export class OnDemandBufferArena {
  constructor({ maxBytes = DO_MEMORY_CAP_BYTES, clock = Date.now } = {}) {
    const cap = Number(maxBytes);
    if (!Number.isSafeInteger(cap) || cap <= 0) {
      throw memErr("ERR_INVALID_CAP", `invalid arena maxBytes: ${String(maxBytes)}`);
    }
    this.maxBytes = cap;
    this.clock = clock;
    this.buffers = new Map();
    this.allocatedBytes = 0;
    this.peakBytes = 0;
    this.evictions = 0;
    this.reclaims = 0;
    this.acquires = 0;
    this.releases = 0;
  }

  get count() {
    return this.buffers.size;
  }

  acquire(key, byteLength, factory = null) {
    const id = normalizeKey(key);
    const size = normalizeByteLength(byteLength);
    const existing = this.buffers.get(id);
    if (existing) {
      if (existing.byteLength === size) {
        existing.lastUsedAt = this.clock();
        existing.acquires += 1;
        this.acquires += 1;
        return existing.value;
      }
      this.release(id);
    }
    if (size > this.maxBytes) {
      throw memErr(
        "ERR_MEMORY_PRESSURE",
        `${id} needs ${size} bytes but arena cap is ${this.maxBytes}`,
      );
    }
    while (this.allocatedBytes + size > this.maxBytes) {
      if (!this.evictOldest()) {
        throw memErr(
          "ERR_MEMORY_PRESSURE",
          `arena full: ${this.allocatedBytes}/${this.maxBytes} bytes, ${id} needs ${size}`,
        );
      }
    }
    const value = typeof factory === "function" ? factory(size) : new Uint8Array(size);
    const at = this.clock();
    const entry = {
      key: id,
      byteLength: size,
      value,
      pinned: false,
      createdAt: at,
      lastUsedAt: at,
      acquires: 1,
    };
    this.buffers.set(id, entry);
    this.allocatedBytes += size;
    this.acquires += 1;
    if (this.allocatedBytes > this.peakBytes) {
      this.peakBytes = this.allocatedBytes;
    }
    return value;
  }

  touch(key) {
    const entry = this.buffers.get(String(key));
    if (!entry) {
      return false;
    }
    entry.lastUsedAt = this.clock();
    return true;
  }

  get(key) {
    const entry = this.buffers.get(String(key));
    if (!entry) {
      return null;
    }
    entry.lastUsedAt = this.clock();
    return entry.value;
  }

  pin(key) {
    const entry = this.buffers.get(String(key));
    if (!entry) {
      return false;
    }
    entry.pinned = true;
    return true;
  }

  unpin(key) {
    const entry = this.buffers.get(String(key));
    if (!entry) {
      return false;
    }
    entry.pinned = false;
    return true;
  }

  release(key) {
    const entry = this.buffers.get(String(key));
    if (!entry) {
      return false;
    }
    this.buffers.delete(entry.key);
    this.allocatedBytes = Math.max(0, this.allocatedBytes - entry.byteLength);
    this.releases += 1;
    entry.value = null;
    return true;
  }

  evictOldest() {
    let victim = null;
    for (const entry of this.buffers.values()) {
      if (entry.pinned) {
        continue;
      }
      if (
        !victim ||
        entry.lastUsedAt < victim.lastUsedAt ||
        (entry.lastUsedAt === victim.lastUsedAt &&
          (entry.createdAt < victim.createdAt ||
            (entry.createdAt === victim.createdAt && entry.key < victim.key)))
      ) {
        victim = entry;
      }
    }
    if (!victim) {
      return false;
    }
    this.release(victim.key);
    this.evictions += 1;
    return true;
  }

  reclaimIdle({ now = null, maxIdleMs = DEFAULT_IDLE_MS, force = false } = {}) {
    const at = Number.isFinite(now) ? Number(now) : this.clock();
    const idleLimit = Number.isFinite(maxIdleMs) && maxIdleMs >= 0 ? Number(maxIdleMs) : DEFAULT_IDLE_MS;
    let reclaimedCount = 0;
    let reclaimedBytes = 0;
    for (const entry of [...this.buffers.values()]) {
      if (entry.pinned && !force) {
        continue;
      }
      if (at - entry.lastUsedAt > idleLimit) {
        if (this.release(entry.key)) {
          reclaimedCount += 1;
          reclaimedBytes += entry.byteLength;
        }
      }
    }
    this.reclaims += reclaimedCount;
    return {
      reclaimedCount,
      reclaimedBytes,
      allocatedBytes: this.allocatedBytes,
    };
  }

  stats() {
    return {
      allocatedBytes: this.allocatedBytes,
      peakBytes: this.peakBytes,
      maxBytes: this.maxBytes,
      count: this.buffers.size,
      utilizationPct:
        this.maxBytes === 0 ? 0 : roundPct((this.allocatedBytes / this.maxBytes) * 100),
    };
  }

  snapshot() {
    return {
      ...this.stats(),
      evictions: this.evictions,
      reclaims: this.reclaims,
      acquires: this.acquires,
      releases: this.releases,
      keys: [...this.buffers.keys()].sort((a, b) => a.localeCompare(b)),
      pinnedKeys: [...this.buffers.values()]
        .filter((entry) => entry.pinned)
        .map((entry) => entry.key)
        .sort((a, b) => a.localeCompare(b)),
    };
  }
}
