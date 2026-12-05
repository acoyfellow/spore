function fsErr(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

function normalizeRel(rawPath) {
  const parts = String(rawPath || "/")
    .split("/")
    .filter((p) => p && p !== ".");
  for (const p of parts) {
    if (p === "..") {throw fsErr("EACCES", "path traversal blocked");}
  }
  return parts.join("/");
}

export class R2WritableFs {
  constructor({ bucket = null, prefix = "boxes/default" } = {}) {
    this.bucket =
      bucket && typeof bucket.get === "function" && typeof bucket.put === "function" ? bucket : null;
    this.prefix = String(prefix || "boxes/default").replaceAll(/^\/+|\/+$/g, "");
    this.files = new Map();
    this.dirs = new Set([""]);
    this.synced = false;
    this.statsData = {
      reads: 0,
      writes: 0,
      deletes: 0,
      r2Hits: 0,
      r2Puts: 0,
      backend: this.bucket ? "r2" : "memory",
    };
  }

  r2Key(rel) {
    return `${this.prefix}/${rel}`;
  }

  ensureParents(rel) {
    const parts = rel.split("/");
    let cur = "";
    for (let i = 0; i < parts.length - 1; i++) {
      cur = cur ? `${cur}/${parts[i]}` : parts[i];
      this.dirs.add(cur);
    }
  }

  async syncFromR2() {
    if (!this.bucket || this.synced) {return;}
    this.synced = true;
    try {
      const listed = await this.bucket.list({ prefix: `${this.prefix}/`, limit: 256 });
      const objects = Array.isArray(listed?.objects) ? listed.objects : [];
      for (const obj of objects) {
        const key = String(obj.key || "");
        if (!key.startsWith(`${this.prefix}/`)) {continue;}
        const rel = key.slice(this.prefix.length + 1);
        if (!rel || rel.endsWith("/")) {continue;}
        this.ensureParents(rel);
        if (!this.files.has(rel)) {
          this.files.set(rel, {
            bytes: null,
            mode: 0o644,
            size: Number(obj.size || 0),
            mtimeMs: obj.uploaded ? new Date(obj.uploaded).getTime() : Date.now(),
          });
        }
      }
    } catch {}
  }

  async getattr(rawPath) {
    await this.syncFromR2();
    const rel = normalizeRel(rawPath);
    if (this.dirs.has(rel)) {
      return { type: "dir", mode: 0o755, size: 0, mtimeMs: Date.now() };
    }
    const entry = this.files.get(rel);
    if (!entry) {throw fsErr("ENOENT", rel);}
    return {
      type: "file",
      mode: entry.mode || 0o644,
      size: entry.bytes ? entry.bytes.byteLength : entry.size,
      mtimeMs: entry.mtimeMs,
    };
  }

  async readdir(rawPath) {
    await this.syncFromR2();
    const rel = normalizeRel(rawPath);
    if (!this.dirs.has(rel)) {throw fsErr("ENOENT", rel);}
    const seen = new Map();
    const prefix = rel ? `${rel}/` : "";
    for (const dir of this.dirs) {
      if (!dir || !dir.startsWith(prefix)) {continue;}
      const rest = dir.slice(prefix.length);
      if (!rest) {continue;}
      const child = rest.split("/")[0];
      if (!seen.has(child)) {seen.set(child, { name: child, type: "dir" });}
    }
    for (const file of this.files.keys()) {
      if (!file.startsWith(prefix)) {continue;}
      const rest = file.slice(prefix.length);
      const slash = rest.indexOf("/");
      if (slash === -1) {
        seen.set(rest, { name: rest, type: "file" });
      } else {
        const child = rest.slice(0, slash);
        if (!seen.has(child)) {seen.set(child, { name: child, type: "dir" });}
      }
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  async readFile(rel) {
    await this.syncFromR2();
    const entry = this.files.get(rel);
    if (!entry) {throw fsErr("ENOENT", rel);}
    if (!entry.bytes && this.bucket) {
      const obj = await this.bucket.get(this.r2Key(rel));
      if (!obj) {throw fsErr("ENOENT", rel);}
      entry.bytes = new Uint8Array(await obj.arrayBuffer());
      entry.size = entry.bytes.byteLength;
      this.statsData.r2Hits += 1;
    }
    this.statsData.reads += 1;
    return entry.bytes || new Uint8Array(0);
  }

  async persistFile(rel, bytes, mode = 0o644) {
    this.ensureParents(rel);
    const copy = new Uint8Array(bytes);
    this.files.set(rel, { bytes: copy, mode, size: copy.byteLength, mtimeMs: Date.now() });
    this.statsData.writes += 1;
    if (this.bucket) {
      await this.bucket.put(this.r2Key(rel), copy);
      this.statsData.r2Puts += 1;
    }
  }

  makeHandle(rel, initialBytes, mode) {
    const state = { bytes: initialBytes.slice(), mode: mode || 0o644, dirty: false };
    const flush = async () => {
      if (!state.dirty) {return;}
      state.dirty = false;
      await this.persistFile(rel, state.bytes, state.mode);
    };
    return {
      read: (offset, length) => {
        if (offset >= state.bytes.byteLength) {return new Uint8Array(0);}
        return state.bytes.slice(offset, Math.min(state.bytes.byteLength, offset + length));
      },
      write: async (offset, data) => {
        const chunk = data instanceof Uint8Array ? data : new Uint8Array(data);
        const end = offset + chunk.byteLength;
        if (end > state.bytes.byteLength) {
          const grown = new Uint8Array(end);
          grown.set(state.bytes, 0);
          state.bytes = grown;
        }
        state.bytes.set(chunk, offset);
        state.dirty = true;
        await flush();
        return chunk.byteLength;
      },
      getattr: () => ({
        type: "file",
        mode: state.mode,
        size: state.bytes.byteLength,
        mtimeMs: Date.now(),
      }),
      setattr: async (attr) => {
        if (attr.mode !== undefined) {state.mode = attr.mode;}
        if (attr.size !== undefined) {
          const next = new Uint8Array(attr.size);
          next.set(state.bytes.subarray(0, Math.min(attr.size, state.bytes.byteLength)), 0);
          state.bytes = next;
          state.dirty = true;
          await flush();
        }
      },
      fsync: () => flush(),
      close: () => flush(),
    };
  }

  async open(rawPath, flags = { read: true, write: false, truncate: false, append: false }) {
    await this.syncFromR2();
    const rel = normalizeRel(rawPath);
    if (this.dirs.has(rel)) {throw fsErr("EISDIR", rel);}
    const entry = this.files.get(rel);
    if (!entry) {throw fsErr("ENOENT", rel);}
    const bytes = flags.truncate ? new Uint8Array(0) : await this.readFile(rel);
    if (flags.truncate) {
      await this.persistFile(rel, bytes, entry.mode || 0o644);
    }
    return this.makeHandle(rel, bytes, entry.mode || 0o644);
  }

  async create(rawPath, mode = 0o644) {
    await this.syncFromR2();
    const rel = normalizeRel(rawPath);
    await this.persistFile(rel, new Uint8Array(0), mode);
    return this.makeHandle(rel, new Uint8Array(0), mode);
  }

  async mkdir(rawPath) {
    await this.syncFromR2();
    const rel = normalizeRel(rawPath);
    this.ensureParents(rel);
    this.dirs.add(rel);
  }

  async remove(rawPath, isDir) {
    await this.syncFromR2();
    const rel = normalizeRel(rawPath);
    if (!rel) {throw fsErr("EBUSY", rel);}
    if (isDir) {
      if (!this.dirs.has(rel)) {throw fsErr("ENOENT", rel);}
      const children = await this.readdir(rel);
      if (children.length > 0) {throw fsErr("ENOTEMPTY", rel);}
      this.dirs.delete(rel);
      return;
    }
    if (!this.files.delete(rel)) {throw fsErr("ENOENT", rel);}
    this.statsData.deletes += 1;
    if (this.bucket && typeof this.bucket.delete === "function") {
      await this.bucket.delete(this.r2Key(rel));
    }
  }

  async rename(rawFrom, rawTo) {
    const from = normalizeRel(rawFrom);
    const to = normalizeRel(rawTo);
    const entry = this.files.get(from);
    if (!entry) {throw fsErr("ENOENT", from);}
    const bytes = await this.readFile(from);
    await this.persistFile(to, bytes, entry.mode || 0o644);
    await this.remove(from, false);
  }

  async setattr(rawPath, attr) {
    await this.syncFromR2();
    const rel = normalizeRel(rawPath);
    const entry = this.files.get(rel);
    if (!entry) {throw fsErr("ENOENT", rel);}
    let nextBytes = await this.readFile(rel);
    if (attr.size !== undefined) {
      const resized = new Uint8Array(attr.size);
      resized.set(nextBytes.subarray(0, Math.min(attr.size, nextBytes.byteLength)), 0);
      nextBytes = resized;
    }
    await this.persistFile(rel, nextBytes, attr.mode ?? entry.mode ?? 0o644);
  }

  stats() {
    return {
      ...this.statsData,
      prefix: this.prefix,
      fileCount: this.files.size,
      files: [...this.files.entries()].map(([name, e]) => ({
        path: `/mnt/r2/${name}`,
        size: e.bytes ? e.bytes.byteLength : e.size,
      })),
    };
  }
}
