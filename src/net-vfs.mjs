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

const ENC = new TextEncoder();
const DEC = new TextDecoder();

export class NetVfs {
  constructor({ room, getRoom = null, isEgressTainted = null } = {}) {
    this.roomRef = room || null;
    this.getRoom = typeof getRoom === "function" ? getRoom : () => this.roomRef;
    this.isEgressTainted = typeof isEgressTainted === "function" ? isEgressTainted : () => false;
    this.version = 1;
  }

  activeRoom() {
    const r = this.getRoom();
    if (!r) {throw fsErr("EIO", "SporeNetRoom unavailable");}
    return r;
  }

  readmeText() {
    return [
      "SporeNet Plan 9 /mnt/net multiplayer transport (UDP + TCP)",
      "Files:",
      "  /mnt/net/dgram   - write: broadcast unreliable UDP datagram; read: drain queued datagrams (NDJSON)",
      "  /mnt/net/stream  - write: broadcast reliable TCP stream msg; read: drain queued stream msgs (NDJSON)",
      "  /mnt/net/peers   - connected multiplayer peers JSON",
      "  /mnt/net/stats   - transport counters & active planes JSON",
      "  /mnt/net/room    - active room & transport capabilities JSON",
      "  /mnt/net/outbox  - recent guest-emitted datagrams & streams JSON",
      "",
    ].join("\n");
  }

  readTextFor(p) {
    const room = this.activeRoom();
    if (p === "/README") {return this.readmeText();}
    if (p === "/room") {
      return `${JSON.stringify({ room: room.roomName, transports: room.stats().transports }, null, 2)}\n`;
    }
    if (p === "/peers") {
      return `${JSON.stringify(room.listPeers(), null, 2)}\n`;
    }
    if (p === "/stats") {
      return `${JSON.stringify(room.stats(), null, 2)}\n`;
    }
    if (p === "/outbox") {
      return `${JSON.stringify({ dgrams: room.guestDgramOutbox, streams: room.guestStreamOutbox }, null, 2)}\n`;
    }
    if (p === "/dgram") {
      const items = room.guestDgramInbox;
      return items.map((it) => JSON.stringify(it)).join("\n") + (items.length ? "\n" : "");
    }
    if (p === "/stream") {
      const items = room.guestStreamInbox;
      return items.map((it) => JSON.stringify(it)).join("\n") + (items.length ? "\n" : "");
    }
    return null;
  }

  getattr(rawPath) {
    const p = normalizePath(rawPath);
    if (p === "/") {
      return { type: "dir", mode: 0o755, size: 0, mtimeMs: Date.now() };
    }
    if (p === "/dgram" || p === "/stream") {
      const txt = this.readTextFor(p) || "";
      return { type: "file", mode: 0o666, size: ENC.encode(txt).byteLength, mtimeMs: Date.now(), version: this.version };
    }
    const txt = this.readTextFor(p);
    if (txt !== null) {
      return { type: "file", mode: 0o444, size: ENC.encode(txt).byteLength, mtimeMs: Date.now(), version: this.version };
    }
    throw fsErr("ENOENT", p);
  }

  readdir(rawPath) {
    const p = normalizePath(rawPath);
    if (p !== "/") {throw fsErr("ENOTDIR", p);}
    return [
      { name: "README", type: "file" },
      { name: "room", type: "file" },
      { name: "peers", type: "file" },
      { name: "stats", type: "file" },
      { name: "outbox", type: "file" },
      { name: "dgram", type: "file" },
      { name: "stream", type: "file" },
    ];
  }

  open(rawPath, flags = {}) {
    const p = normalizePath(rawPath);
    if (p === "/") {throw fsErr("EISDIR", p);}

    if (p === "/dgram" || p === "/stream") {
      if (flags.write && this.isEgressTainted()) {
        throw fsErr("EPERM", `Sticky keyring taint blocks /mnt/net${p} egress (-EPERM)`);
      }
      const room = this.activeRoom();
      const drained = flags.write
        ? []
        : p === "/dgram"
          ? room.guestReadDatagrams()
          : room.guestReadStreams();
      const readSnapshot = ENC.encode(
        drained.length ? `${drained.map((it) => JSON.stringify(it)).join("\n")}\n` : ""
      );
      const writeBuf = { bytes: new Uint8Array(0), wrote: false };
      const self = this;

      return {
        read(offset, length) {
          if (offset >= readSnapshot.byteLength) {return new Uint8Array(0);}
          return readSnapshot.subarray(offset, Math.min(readSnapshot.byteLength, offset + length));
        },
        write(offset, data) {
          const chunk = data instanceof Uint8Array ? data : new Uint8Array(data);
          const end = offset + chunk.byteLength;
          if (end > writeBuf.bytes.byteLength) {
            const grown = new Uint8Array(end);
            grown.set(writeBuf.bytes, 0);
            writeBuf.bytes = grown;
          }
          writeBuf.bytes.set(chunk, offset);
          writeBuf.wrote = true;
          return chunk.byteLength;
        },
        getattr() {
          const sz = flags.write ? writeBuf.bytes.byteLength : readSnapshot.byteLength;
          return { type: "file", mode: 0o666, size: sz, mtimeMs: Date.now(), version: self.version };
        },
        setattr() {},
        close() {
          if (!writeBuf.wrote) {return;}
          const lines = DEC.decode(writeBuf.bytes)
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);
          for (const line of lines) {
            if (p === "/dgram") {room.guestSendDatagram(line);}
            else {room.guestSendStream(line);}
          }
          self.version += 1;
        },
      };
    }

    const txt = this.readTextFor(p);
    if (txt === null) {throw fsErr("ENOENT", p);}
    if (flags.write) {throw fsErr("EACCES", `read-only file ${p}`);}
    const bytes = ENC.encode(txt);
    const self = this;
    return {
      read(offset, length) {
        if (offset >= bytes.byteLength) {return new Uint8Array(0);}
        return bytes.subarray(offset, Math.min(bytes.byteLength, offset + length));
      },
      write() {
        throw fsErr("EACCES", `read-only file ${p}`);
      },
      getattr() {
        return { type: "file", mode: 0o444, size: bytes.byteLength, mtimeMs: Date.now(), version: self.version };
      },
      setattr() {},
      close() {},
    };
  }

  create(rawPath) {
    const p = normalizePath(rawPath);
    if (p === "/dgram" || p === "/stream") {
      return this.open(p, { write: true, create: true });
    }
    throw fsErr("EACCES", `cannot create ${p}`);
  }

  unlink() { throw fsErr("EACCES", "read-only namespace"); }
  mkdir() { throw fsErr("EACCES", "read-only namespace"); }
  rmdir() { throw fsErr("EACCES", "read-only namespace"); }
  rename() { throw fsErr("EACCES", "read-only namespace"); }
  symlink() { throw fsErr("EACCES", "read-only namespace"); }
  readlink() { throw fsErr("EINVAL", "not a symlink"); }
  chmod() {}
  utimes() {}
}
