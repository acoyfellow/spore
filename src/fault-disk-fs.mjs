function fsErr(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

function normalizePath(raw) {
  const s = String(raw || "/").replaceAll('\\', "/");
  const parts = s.split("/").filter((p) => p && p !== ".");
  const out = [];
  for (const p of parts) {
    if (p === "..") {out.pop();}
    else {out.push(p);}
  }
  return "/" + out.join("/");
}

function parentDir(p) {
  const idx = p.lastIndexOf("/");
  return idx <= 0 ? "/" : p.slice(0, idx);
}

function bytesToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {bin += String.fromCharCode(bytes[i]);}
  return btoa(bin);
}

function base64ToBytes(b64) {
  if (!b64) {return new Uint8Array(0);}
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {out[i] = bin.charCodeAt(i);}
  return out;
}

export class FaultDiskFs {
  constructor() {
    this.dirs = new Set(["/"]);
    this.files = new Map();
    this.journal = [];
    this.seq = 0;
    this.barrierId = 0;
  }

  reset() {
    this.dirs = new Set(["/"]);
    this.files = new Map();
    this.journal = [];
    this.seq = 0;
    this.barrierId = 0;
  }

  record(op, path, extra = {}) {
    this.seq += 1;
    this.journal.push({
      seq: this.seq,
      op,
      path,
      barrierId: this.barrierId,
      ts: Date.now(),
      ...extra,
    });
    if (this.journal.length > 2000) {
      this.journal.splice(0, this.journal.length - 2000);
    }
  }

  getJournal() {
    return this.journal.map((e) => ({ ...e }));
  }

  stats() {
    let totalBytes = 0;
    for (const v of this.files.values()) {totalBytes += v.byteLength;}
    return {
      files: this.files.size,
      totalBytes,
      journalOps: this.journal.length,
      barriers: this.barrierId,
    };
  }

  getattr(rawPath) {
    const p = normalizePath(rawPath);
    if (this.dirs.has(p)) {
      return { type: "dir", mode: 0o755, size: 0, mtimeMs: Date.now() };
    }
    const bytes = this.files.get(p);
    if (!bytes) {throw fsErr("ENOENT", p);}
    return { type: "file", mode: 0o644, size: bytes.byteLength, mtimeMs: Date.now() };
  }

  readdir(rawPath) {
    const p = normalizePath(rawPath);
    if (!this.dirs.has(p)) {throw fsErr("ENOTDIR", p);}
    const prefix = p === "/" ? "/" : `${p}/`;
    const seen = new Map();
    for (const d of this.dirs) {
      if (d === p || !d.startsWith(prefix)) {continue;}
      const rest = d.slice(prefix.length);
      const seg = rest.split("/")[0];
      if (seg && !seen.has(seg)) {seen.set(seg, { name: seg, type: "dir" });}
    }
    for (const f of this.files.keys()) {
      if (!f.startsWith(prefix)) {continue;}
      const rest = f.slice(prefix.length);
      const seg = rest.split("/")[0];
      if (seg && !seen.has(seg)) {
        seen.set(seg, { name: seg, type: rest.includes("/") ? "dir" : "file" });
      }
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  mkdir(rawPath) {
    const p = normalizePath(rawPath);
    this.dirs.add(p);
    this.record("mkdir", p);
  }

  create(rawPath) {
    const p = normalizePath(rawPath);
    this.dirs.add(parentDir(p));
    if (!this.files.has(p)) {
      this.files.set(p, new Uint8Array(0));
      this.record("create", p, { byteLen: 0 });
    }
    return this.open(p);
  }

  open(rawPath, flags = {}) {
    const p = normalizePath(rawPath);
    if (!this.files.has(p)) {throw fsErr("ENOENT", p);}
    if (flags && flags.truncate) {
      this.files.set(p, new Uint8Array(0));
      this.record("truncate", p, { byteLen: 0 });
    }
    const self = this;
    return {
      read(offset, length) {
        const cur = self.files.get(p) || new Uint8Array(0);
        if (offset >= cur.byteLength) {return new Uint8Array(0);}
        return cur.slice(offset, Math.min(cur.byteLength, offset + length));
      },
      write(offset, data) {
        const chunk = data instanceof Uint8Array ? data : new Uint8Array(data);
        const cur = self.files.get(p) || new Uint8Array(0);
        const end = offset + chunk.byteLength;
        const next = end > cur.byteLength ? new Uint8Array(end) : cur.slice();
        if (end > cur.byteLength) {next.set(cur, 0);}
        next.set(chunk, offset);
        self.files.set(p, next);
        self.record("write", p, {
          offset,
          byteLen: chunk.byteLength,
          dataB64: bytesToBase64(chunk),
        });
        return chunk.byteLength;
      },
      getattr() {
        const cur = self.files.get(p) || new Uint8Array(0);
        return { type: "file", mode: 0o644, size: cur.byteLength, mtimeMs: Date.now() };
      },
      setattr(attrs = {}) {
        if (typeof attrs.size === "number") {
          const cur = self.files.get(p) || new Uint8Array(0);
          const next = new Uint8Array(Math.max(0, attrs.size));
          next.set(cur.subarray(0, Math.min(cur.byteLength, next.byteLength)), 0);
          self.files.set(p, next);
          self.record("truncate", p, { byteLen: next.byteLength });
        }
      },
      fsync() {
        self.barrierId += 1;
        self.record("fsync", p, { byteLen: (self.files.get(p) || new Uint8Array(0)).byteLength });
      },
      flush() {
        self.barrierId += 1;
        self.record("fsync", p, { byteLen: (self.files.get(p) || new Uint8Array(0)).byteLength });
      },
      close() {},
    };
  }

  setattr(rawPath, attrs = {}) {
    const p = normalizePath(rawPath);
    if (typeof attrs.size === "number" && this.files.has(p)) {
      const cur = this.files.get(p);
      const next = new Uint8Array(Math.max(0, attrs.size));
      next.set(cur.subarray(0, Math.min(cur.byteLength, next.byteLength)), 0);
      this.files.set(p, next);
      this.record("truncate", p, { byteLen: next.byteLength });
    }
  }

  remove(rawPath, dir = false) {
    if (dir) {return this.rmdir(rawPath);}
    return this.unlink(rawPath);
  }

  unlink(rawPath) {
    const p = normalizePath(rawPath);
    if (!this.files.has(p)) {throw fsErr("ENOENT", p);}
    this.files.delete(p);
    this.record("unlink", p);
  }

  rmdir(rawPath) {
    const p = normalizePath(rawPath);
    this.dirs.delete(p);
    this.record("rmdir", p);
  }

  rename(oldRaw, newRaw) {
    const a = normalizePath(oldRaw);
    const b = normalizePath(newRaw);
    const bytes = this.files.get(a);
    if (!bytes) {throw fsErr("ENOENT", a);}
    this.files.delete(a);
    this.files.set(b, bytes);
    this.record("rename", b, { from: a, byteLen: bytes.byteLength });
  }
}

export function replayFaultJournal(journal, cutIndex, opts = {}) {
  const files = new Map();
  const limit = Math.max(0, Math.min(journal.length, Number(cutIndex || 0)));
  const tearLastWrite = Boolean(opts.tearLastWrite);

  for (let i = 0; i < limit; i++) {
    const entry = journal[i];
    if (!entry) {continue;}
    const isLast = i === limit - 1;
    if (entry.op === "create") {
      if (!files.has(entry.path)) {files.set(entry.path, new Uint8Array(0));}
    } else if (entry.op === "write") {
      const rawChunk = base64ToBytes(entry.dataB64 || "");
      const chunk =
        isLast && tearLastWrite && rawChunk.byteLength > 64
          ? rawChunk.subarray(0, Math.max(16, Math.floor(rawChunk.byteLength / 2)))
          : rawChunk;
      const cur = files.get(entry.path) || new Uint8Array(0);
      const offset = Number(entry.offset || 0);
      const end = offset + chunk.byteLength;
      const next = end > cur.byteLength ? new Uint8Array(end) : cur.slice();
      if (end > cur.byteLength) {next.set(cur, 0);}
      next.set(chunk, offset);
      files.set(entry.path, next);
    } else if (entry.op === "truncate") {
      const cur = files.get(entry.path) || new Uint8Array(0);
      const size = Math.max(0, Number(entry.byteLen || 0));
      const next = new Uint8Array(size);
      next.set(cur.subarray(0, Math.min(cur.byteLength, size)), 0);
      files.set(entry.path, next);
    } else if (entry.op === "unlink") {
      files.delete(entry.path);
    } else if (entry.op === "rename" && entry.from) {
      const cur = files.get(entry.from);
      if (cur) {
        files.delete(entry.from);
        files.set(entry.path, cur);
      }
    }
  }

  const out = {};
  for (const [k, v] of files.entries()) {
    out[k] = bytesToBase64(v);
  }
  return out;
}
