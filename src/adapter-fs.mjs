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
  for (const p of parts) {
    if (p === "..") {
      throw fsErr("EACCES", "path traversal blocked");
    }
  }
  return parts;
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const QR_V40_MAX_BYTES = 2953;

export function parseCartridge(rawBytes) {
  const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
  if (bytes.byteLength < 8) {
    throw fsErr("EINVAL", "cartridge_too_small");
  }
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (magic === "PTE1") {
    const swapCount = dv.getUint32(4, true);
    const expected = 8 + swapCount * 8;
    if (bytes.byteLength !== expected) {
      throw fsErr("EINVAL", `pte1_length_mismatch:${bytes.byteLength}:${expected}`);
    }
    const swaps = [];
    for (let i = 0; i < swapCount; i++) {
      swaps.push([dv.getUint32(8 + i * 8, true), dv.getUint32(12 + i * 8, true)]);
    }
    return {
      format: "PTE1",
      kind: "page-table",
      bytes: bytes.byteLength,
      fitsInQrV40: bytes.byteLength <= QR_V40_MAX_BYTES,
      swapCount,
      swaps,
    };
  }
  if (magic === "QRP1") {
    if (bytes.byteLength < 16) {
      throw fsErr("EINVAL", "qrp1_header_truncated");
    }
    const layerId = dv.getUint16(4, true);
    const dim = dv.getUint16(6, true);
    const alpha = dv.getFloat32(8, true);
    const scale = dv.getFloat32(12, true);
    const expected = 16 + dim;
    if (bytes.byteLength !== expected) {
      throw fsErr("EINVAL", `qrp1_length_mismatch:${bytes.byteLength}:${expected}`);
    }
    return {
      format: "QRP1",
      kind: "rank1-steering",
      bytes: bytes.byteLength,
      fitsInQrV40: bytes.byteLength <= QR_V40_MAX_BYTES,
      layerId,
      dim,
      alpha,
      scale,
    };
  }
  throw fsErr("EINVAL", `unknown_cartridge_magic:${magic}`);
}

const STATIC_FILES = ["README", "status", "list", "load", "revert"];
const README_BYTES = new TextEncoder().encode(
  "Plan 9 /mnt/adapter VFS for zero-diff hot-swap cartridges (PTE1 page-table & QRP1 rank-1 steering).\n" +
    "Write binary PTE1/QRP1 payload to /mnt/adapter/load, inspect /mnt/adapter/status and /mnt/adapter/list, or write to /mnt/adapter/revert for 0.0 diff unmount.\n"
);

export class AdapterFs {
  constructor() {
    this.active = null;
    this.history = [];
    this.swapCount = 0;
  }

  async loadCartridge(bytes) {
    const t0 = performance.now();
    const parsed = parseCartridge(bytes);
    const sha256 = await sha256Hex(bytes);
    const applyMs = Number((performance.now() - t0).toFixed(3));
    const entry = {
      ...parsed,
      sha256,
      applyMs,
      weightBytesModified: 0,
      loadedAt: new Date().toISOString(),
    };
    delete entry.swaps;
    this.active = entry;
    this.swapCount += 1;
    this.history = [entry, ...this.history.filter((h) => h.sha256 !== sha256)].slice(0, 16);
    return entry;
  }

  revert() {
    const prev = this.active;
    this.active = null;
    this.swapCount += 1;
    return { reverted: Boolean(prev), previousSha256: prev?.sha256 || null, revertDiff: 0 };
  }

  statusBytes() {
    return new TextEncoder().encode(
      JSON.stringify(
        {
          ready: true,
          active: this.active,
          weightBytesModified: 0,
          swapCount: this.swapCount,
          loadedCount: this.history.length,
        },
        null,
        2
      ) + "\n"
    );
  }

  listBytes() {
    return new TextEncoder().encode(JSON.stringify({ cartridges: this.history }, null, 2) + "\n");
  }

  readStatic(name) {
    if (name === "README") return README_BYTES;
    if (name === "status") return this.statusBytes();
    if (name === "list") return this.listBytes();
    if (name === "load" || name === "revert") return new Uint8Array(0);
    throw fsErr("ENOENT", name);
  }

  async getattr(rawPath) {
    const parts = normalizePath(rawPath);
    if (parts.length === 0) {
      return { type: "dir", mode: 0o755, size: 0, mtimeMs: Date.now() };
    }
    if (parts.length === 1 && STATIC_FILES.includes(parts[0])) {
      const name = parts[0];
      const writable = name === "load" || name === "revert";
      const bytes = this.readStatic(name);
      return {
        type: "file",
        mode: writable ? 0o666 : 0o444,
        size: bytes.byteLength,
        mtimeMs: Date.now(),
        version: this.swapCount,
      };
    }
    throw fsErr("ENOENT", rawPath);
  }

  async readdir(rawPath) {
    const parts = normalizePath(rawPath);
    if (parts.length !== 0) {
      throw fsErr("ENOTDIR", rawPath);
    }
    return STATIC_FILES.map((name) => ({ name, type: "file" }));
  }

  async open(rawPath) {
    const parts = normalizePath(rawPath);
    if (parts.length !== 1 || !STATIC_FILES.includes(parts[0])) {
      throw fsErr("ENOENT", rawPath);
    }
    return this.makeHandle(parts[0]);
  }

  async create(rawPath) {
    const parts = normalizePath(rawPath);
    if (parts.length !== 1 || (parts[0] !== "load" && parts[0] !== "revert")) {
      throw fsErr("EACCES", rawPath);
    }
    return this.makeHandle(parts[0]);
  }

  makeHandle(name) {
    const self = this;
    const writable = name === "load" || name === "revert";
    let writeBuf = new Uint8Array(0);
    let dirty = false;
    const readSnapshot = writable ? new Uint8Array(0) : self.readStatic(name);
    const commit = async () => {
      if (!writable || !dirty) {
        return;
      }
      dirty = false;
      if (name === "revert") {
        self.revert();
        return;
      }
      if (writeBuf.byteLength > 0) {
        await self.loadCartridge(writeBuf);
      }
    };
    return {
      read(offset, length) {
        const src = writable ? writeBuf : readSnapshot;
        if (offset >= src.byteLength) {
          return new Uint8Array(0);
        }
        return src.slice(offset, Math.min(src.byteLength, offset + length));
      },
      write(offset, data) {
        if (!writable) {
          throw fsErr("EACCES", `${name} is read-only`);
        }
        const chunk = data instanceof Uint8Array ? data : new Uint8Array(data);
        const end = offset + chunk.byteLength;
        if (end > writeBuf.byteLength) {
          const grown = new Uint8Array(end);
          grown.set(writeBuf, 0);
          writeBuf = grown;
        }
        writeBuf.set(chunk, offset);
        dirty = true;
        return chunk.byteLength;
      },
      getattr() {
        const src = writable ? writeBuf : readSnapshot;
        return {
          type: "file",
          mode: writable ? 0o666 : 0o444,
          size: src.byteLength,
          mtimeMs: Date.now(),
          version: self.swapCount,
        };
      },
      setattr(attr = {}) {
        if (writable && typeof attr.size === "number" && attr.size === 0) {
          writeBuf = new Uint8Array(0);
          dirty = false;
        }
      },
      async fsync() {
        await commit();
      },
      async close() {
        await commit();
      },
    };
  }
}
