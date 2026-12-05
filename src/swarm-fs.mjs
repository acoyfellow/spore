function fsErr(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

function normalizePath(raw) {
  const parts = String(raw || "/")
    .replaceAll('\\', "/")
    .split("/")
    .filter((p) => p && p !== ".");
  for (const p of parts) {
    if (p === "..") {throw fsErr("EACCES", "path traversal blocked");}
  }
  return parts;
}

function cleanBoxName(raw) {
  return String(raw || "").replaceAll(/[^a-zA-Z0-9._-]/g, "").slice(0, 48);
}

export class SwarmFs {
  constructor({ namespace = null, selfBox = "default", initialPeers = [] } = {}) {
    this.namespace = namespace;
    this.selfBox = cleanBoxName(selfBox) || "default";
    this.peers = new Set();
    for (const p of initialPeers) {
      const clean = cleanBoxName(p);
      if (clean) {this.peers.add(clean);}
    }
    this.statsData = { peerReads: 0, peerWrites: 0, peerLists: 0 };
  }

  registerPeer(box) {
    const clean = cleanBoxName(box);
    if (clean) {this.peers.add(clean);}
  }

  stats() {
    return {
      selfBox: this.selfBox,
      peers: [...this.peers].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
      ...this.statsData,
    };
  }

  getStub(box) {
    if (!this.namespace || typeof this.namespace.idFromName !== "function") {
      throw fsErr("ENODEV", "swarm namespace unavailable");
    }
    this.peers.add(box);
    return this.namespace.get(this.namespace.idFromName(box));
  }

  async listPeerFiles(box) {
    const stub = this.getStub(box);
    this.statsData.peerLists += 1;
    const res = await stub.fetch(new Request(`https://spore.internal/files?box=${encodeURIComponent(box)}`));
    if (!res.ok) {return [];}
    const data = await res.json().catch(() => ({}));
    return Array.isArray(data?.files) ? data.files : [];
  }

  async readPeerFile(box, relPath) {
    const stub = this.getStub(box);
    this.statsData.peerReads += 1;
    const res = await stub.fetch(
      new Request(`https://spore.internal/files/${encodeURIComponent(relPath).replaceAll('%2F', "/")}?box=${encodeURIComponent(box)}`)
    );
    if (!res.ok) {throw fsErr("ENOENT", `${box}/${relPath}`);}
    return new Uint8Array(await res.arrayBuffer());
  }

  async writePeerFile(box, relPath, bytes) {
    const stub = this.getStub(box);
    this.statsData.peerWrites += 1;
    const res = await stub.fetch(
      new Request(`https://spore.internal/files/${encodeURIComponent(relPath).replaceAll('%2F', "/")}?box=${encodeURIComponent(box)}`, {
        method: "PUT",
        body: bytes,
      })
    );
    if (!res.ok) {throw fsErr("EIO", `failed to write ${box}/${relPath}`);}
  }

  async getattr(rawPath) {
    const parts = normalizePath(rawPath);
    if (parts.length === 0) {
      return { type: "dir", mode: 0o755, size: 0, mtimeMs: Date.now() };
    }
    const box = cleanBoxName(parts[0]);
    if (!box) {throw fsErr("ENOENT", rawPath);}
    if (parts.length === 1) {
      this.peers.add(box);
      return { type: "dir", mode: 0o755, size: 0, mtimeMs: Date.now() };
    }
    const rel = parts.slice(1).join("/");
    const files = await this.listPeerFiles(box);
    const exact = files.find((f) => String(f.path || "").replace(/^\/+/, "") === rel);
    if (exact) {
      return {
        type: "file",
        mode: 0o644,
        size: Number(exact.size || 0),
        mtimeMs: Date.now(),
        version: 0,
      };
    }
    const dirPrefix = `${rel}/`;
    if (files.some((f) => String(f.path || "").replace(/^\/+/, "").startsWith(dirPrefix))) {
      return { type: "dir", mode: 0o755, size: 0, mtimeMs: Date.now() };
    }
    throw fsErr("ENOENT", rawPath);
  }

  async readdir(rawPath) {
    const parts = normalizePath(rawPath);
    if (parts.length === 0) {
      return [...this.peers].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map((name) => ({ name, type: "dir" }));
    }
    const box = cleanBoxName(parts[0]);
    const files = await this.listPeerFiles(box);
    const prefix = parts.length > 1 ? `${parts.slice(1).join("/")}/` : "";
    const seen = new Map();
    for (const f of files) {
      const rel = String(f.path || "").replace(/^\/+/, "");
      if (!rel.startsWith(prefix)) {continue;}
      const rest = rel.slice(prefix.length);
      if (!rest) {continue;}
      const slash = rest.indexOf("/");
      if (slash === -1) {
        seen.set(rest, { name: rest, type: "file" });
      } else {
        const d = rest.slice(0, slash);
        if (!seen.has(d)) {seen.set(d, { name: d, type: "dir" });}
      }
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  async open(rawPath, flags = { read: true, write: false, truncate: false, append: false }) {
    const parts = normalizePath(rawPath);
    if (parts.length < 2) {throw fsErr("EISDIR", rawPath);}
    const box = cleanBoxName(parts[0]);
    const rel = parts.slice(1).join("/");
    const initial = flags.truncate ? new Uint8Array(0) : await this.readPeerFile(box, rel);
    return this.makeHandle(box, rel, initial);
  }

  async create(rawPath) {
    const parts = normalizePath(rawPath);
    if (parts.length < 2) {throw fsErr("EACCES", rawPath);}
    const box = cleanBoxName(parts[0]);
    const rel = parts.slice(1).join("/");
    const empty = new Uint8Array(0);
    await this.writePeerFile(box, rel, empty);
    return this.makeHandle(box, rel, empty);
  }

  makeHandle(box, rel, initial) {
    const state = { bytes: initial.slice() };
    const self = this;
    return {
      read(offset, length) {
        if (offset >= state.bytes.byteLength) {return new Uint8Array(0);}
        return state.bytes.slice(offset, Math.min(state.bytes.byteLength, offset + length));
      },
      async write(offset, data) {
        const chunk = data instanceof Uint8Array ? data : new Uint8Array(data);
        const end = offset + chunk.byteLength;
        if (end > state.bytes.byteLength) {
          const grown = new Uint8Array(end);
          grown.set(state.bytes, 0);
          state.bytes = grown;
        }
        state.bytes.set(chunk, offset);
        await self.writePeerFile(box, rel, state.bytes);
        return chunk.byteLength;
      },
      getattr() {
        return { type: "file", mode: 0o644, size: state.bytes.byteLength, mtimeMs: Date.now(), version: 0 };
      },
      async setattr(attr = {}) {
        if (typeof attr.size === "number") {
          const next = new Uint8Array(Math.max(0, attr.size));
          next.set(state.bytes.subarray(0, Math.min(state.bytes.byteLength, next.byteLength)), 0);
          state.bytes = next;
          await self.writePeerFile(box, rel, state.bytes);
        }
      },
      fsync() {},
      close() {},
    };
  }
}
