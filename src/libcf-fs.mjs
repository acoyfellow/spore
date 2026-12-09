import { isLibcfBound, libcfDigest, libcfSearchVectors, libcfTreeHash } from "./libcf-bridge.mjs";

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();

function fsErr(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

function normalizePath(raw) {
  const parts = String(raw || "/")
    .replaceAll("\\", "/")
    .split("/")
    .filter((p) => p && p !== ".");
  return "/" + parts.join("/");
}

export class LibcfFs {
  constructor({ env = null } = {}) {
    this.env = env;
    this.calls = 0;
    this.lastExecMs = 0;
    this.version = 1;
    this.digestOut = "";
    this.searchOut = "";
    this.treeHashOut = "";
    this.digestSeq = 0;
    this.searchSeq = 0;
    this.treeHashSeq = 0;
    this.pending = null;
  }

  stats() {
    return {
      mountPath: "/mnt/libcf",
      service: "spore-libcf",
      bound: isLibcfBound(this.env),
      engine: "leostera/libcf C++23 Wasm SIMD128",
      calls: this.calls,
      lastExecMs: this.lastExecMs,
      endpoints: ["/mnt/libcf/digest", "/mnt/libcf/search", "/mnt/libcf/tree-hash"],
    };
  }

  readmeText() {
    return [
      "Spore Plan 9 /mnt/libcf SIMD128 Coprocessor (leostera/libcf)",
      "Usage:",
      "  printf 'hello' > /mnt/libcf/digest && cat /mnt/libcf/digest.out",
      "  printf '{\"query\":[...],\"vectors\":[[...]],\"topK\":3}' > /mnt/libcf/search && cat /mnt/libcf/search.out",
      "  printf '{\"commitOid\":\"head\",\"entries\":[[\"a.txt\",\"hi\"]]}' > /mnt/libcf/tree-hash && cat /mnt/libcf/tree-hash.out",
      "  cat /mnt/libcf/status",
      "",
    ].join("\n");
  }

  roHandle(bytes) {
    const version = this.version;
    return {
      read(offset, length) {
        const start = Math.max(0, Number(offset) || 0);
        if (start >= bytes.byteLength) {return new Uint8Array(0);}
        const end = Math.min(bytes.byteLength, start + Math.max(0, Number(length) || bytes.byteLength));
        return bytes.slice(start, end);
      },
      write() {
        throw fsErr("EACCES", "read-only file");
      },
      getattr() {
        return { type: "file", mode: 0o444, size: bytes.byteLength, mtimeMs: Date.now(), version };
      },
      setattr() {},
      close() {},
    };
  }

  async getattr(rawPath) {
    if (this.pending) {await this.pending;}
    const p = normalizePath(rawPath);
    const now = Date.now();
    if (p === "/") {return { type: "dir", mode: 0o755, size: 0, mtimeMs: now };}
    if (p === "/README") {return { type: "file", mode: 0o444, size: ENCODER.encode(this.readmeText()).byteLength, mtimeMs: now, version: 0 };}
    if (p === "/status") {return { type: "file", mode: 0o444, size: ENCODER.encode(JSON.stringify(this.stats(), null, 2) + "\n").byteLength, mtimeMs: now, version: this.version };}
    if (p === "/digest" || p === "/search" || p === "/tree-hash") {
      return { type: "file", mode: 0o666, size: 0, mtimeMs: now, version: this.version };
    }
    if (p === "/digest.out" || /^\/digest\.\d+\.json$/.test(p)) {return { type: "file", mode: 0o444, size: ENCODER.encode(this.digestOut).byteLength, mtimeMs: now, version: this.version };}
    if (p === "/search.out" || /^\/search\.\d+\.json$/.test(p)) {return { type: "file", mode: 0o444, size: ENCODER.encode(this.searchOut).byteLength, mtimeMs: now, version: this.version };}
    if (p === "/tree-hash.out" || /^\/tree-hash\.\d+\.json$/.test(p)) {return { type: "file", mode: 0o444, size: ENCODER.encode(this.treeHashOut).byteLength, mtimeMs: now, version: this.version };}
    throw fsErr("ENOENT", p);
  }

  readdir(rawPath) {
    const p = normalizePath(rawPath);
    if (p !== "/") {throw fsErr("ENOTDIR", p);}
    return [
      { name: "README", type: "file" },
      { name: "status", type: "file" },
      { name: "digest", type: "file" },
      { name: "digest.out", type: "file" },
      { name: "search", type: "file" },
      { name: "search.out", type: "file" },
      { name: "tree-hash", type: "file" },
      { name: "tree-hash.out", type: "file" },
    ];
  }

  writeHandle(onFlush) {
    const buf = { bytes: new Uint8Array(0), wrote: false, flushed: false };
    const self = this;
    const commit = async () => {
      if (!buf.wrote || buf.flushed) {return;}
      buf.flushed = true;
      const run = Promise.resolve().then(() => onFlush(buf.bytes));
      self.pending = run;
      try {
        await run;
      } finally {
        if (self.pending === run) {self.pending = null;}
      }
    };
    return {
      read() {
        return new Uint8Array(0);
      },
      write(offset, data) {
        const chunk = data instanceof Uint8Array ? data : new Uint8Array(data);
        const end = offset + chunk.byteLength;
        if (end > buf.bytes.byteLength) {
          const grown = new Uint8Array(end);
          grown.set(buf.bytes, 0);
          buf.bytes = grown;
        }
        buf.bytes.set(chunk, offset);
        buf.wrote = true;
        buf.flushed = false;
        return chunk.byteLength;
      },
      getattr() {
        return { type: "file", mode: 0o666, size: buf.bytes.byteLength, mtimeMs: Date.now(), version: 0 };
      },
      setattr() {},
      flush: commit,
      close: commit,
    };
  }

  async open(rawPath) {
    if (this.pending) {await this.pending;}
    const p = normalizePath(rawPath);
    if (p === "/README") {return this.roHandle(ENCODER.encode(this.readmeText()));}
    if (p === "/status") {return this.roHandle(ENCODER.encode(JSON.stringify(this.stats(), null, 2) + "\n"));}
    if (p === "/digest.out" || /^\/digest\.\d+\.json$/.test(p)) {return this.roHandle(ENCODER.encode(this.digestOut));}
    if (p === "/search.out" || /^\/search\.\d+\.json$/.test(p)) {return this.roHandle(ENCODER.encode(this.searchOut));}
    if (p === "/tree-hash.out" || /^\/tree-hash\.\d+\.json$/.test(p)) {return this.roHandle(ENCODER.encode(this.treeHashOut));}

    if (p === "/digest") {
      return this.writeHandle(async (bytes) => {
        this.calls += 1;
        const res = await libcfDigest(this.env, bytes);
        this.lastExecMs = Number(res.execMs || 0);
        this.digestSeq += 1;
        this.digestOut = JSON.stringify(res) + "\n";
        this.version += 1;
      });
    }

    if (p === "/search") {
      return this.writeHandle(async (bytes) => {
        this.calls += 1;
        try {
          const req = JSON.parse(DECODER.decode(bytes));
          const res = await libcfSearchVectors(this.env, req);
          this.lastExecMs = Number(res.execMs || 0);
          this.searchSeq += 1;
          this.searchOut = JSON.stringify(res) + "\n";
        } catch (err) {
          this.searchOut = JSON.stringify({ ok: false, error: String(err?.message || err) }) + "\n";
        }
        this.version += 1;
      });
    }

    if (p === "/tree-hash") {
      return this.writeHandle(async (bytes) => {
        this.calls += 1;
        try {
          const req = JSON.parse(DECODER.decode(bytes));
          const res = await libcfTreeHash(this.env, req);
          this.lastExecMs = Number(res.execMs || 0);
          this.treeHashSeq += 1;
          this.treeHashOut = JSON.stringify(res) + "\n";
        } catch (err) {
          this.treeHashOut = JSON.stringify({ ok: false, error: String(err?.message || err) }) + "\n";
        }
        this.version += 1;
      });
    }

    throw fsErr("ENOENT", p);
  }

  truncate() {}
  chmod() {}
  utimens() {}
}
