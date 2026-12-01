function fsErr(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

export class BinLazyFs {
  constructor({ entries = [], fetchBinary }) {
    if (typeof fetchBinary !== "function") {
      throw new Error("BinLazyFs requires fetchBinary(name, meta)");
    }
    this.fetchBinary = fetchBinary;
    this.entries = new Map();
    this.cache = new Map();
    this.statsData = { fetched: 0, bytesFetched: 0, cacheHits: 0 };
    for (const item of entries) {
      if (!item || typeof item.name !== "string") continue;
      const name = item.name.replace(/^\/+/, "");
      this.entries.set(name, {
        name,
        size: Number(item.size || 0),
        mode: Number(item.mode || 0o755),
        key: item.key || name,
        sha256: item.sha256 || null,
      });
    }
  }

  getattr(rawPath) {
    const clean = String(rawPath || "/").replace(/^\/+/, "");
    if (!clean) return { type: "dir", mode: 0o755, size: 0, mtimeMs: Date.now() };
    const meta = this.entries.get(clean);
    if (!meta) throw fsErr("ENOENT", clean);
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
    if (clean) throw fsErr("ENOTDIR", clean);
    return [...this.entries.keys()]
      .sort()
      .map((name) => ({ name, type: "file" }));
  }

  async open(rawPath) {
    const clean = String(rawPath || "/").replace(/^\/+/, "");
    const meta = this.entries.get(clean);
    if (!meta) throw fsErr("ENOENT", clean);
    let bytes = this.cache.get(clean);
    if (bytes) {
      this.statsData.cacheHits += 1;
    } else {
      const raw = await this.fetchBinary(clean, meta);
      bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
      this.cache.set(clean, bytes);
      this.statsData.fetched += 1;
      this.statsData.bytesFetched += bytes.byteLength;
    }
    return {
      read: (offset, length) => {
        if (offset >= bytes.byteLength) return new Uint8Array(0);
        return bytes.slice(offset, Math.min(bytes.byteLength, offset + length));
      },
      getattr: () => ({ type: "file", mode: meta.mode, size: bytes.byteLength, mtimeMs: Date.now() }),
      close: () => {},
    };
  }

  stats() {
    return {
      totalBins: this.entries.size,
      ...this.statsData,
    };
  }
}
