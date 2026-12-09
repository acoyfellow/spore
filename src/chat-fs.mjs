import { IFC_LABELS } from "./ifc-lattice.mjs";

const ENC = new TextEncoder();
const DEC = new TextDecoder();
const MAX_CHAT_MESSAGES = 128;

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

export class ChatFs {
  constructor({ lattice = null, onTaint = null, isSecretTainted = null } = {}) {
    this.lattice = lattice;
    this.onTaint = typeof onTaint === "function" ? onTaint : null;
    this.isSecretTainted = typeof isSecretTainted === "function" ? isSecretTainted : null;
    this.inbox = [];
    this.outbox = [];
    this.seq = 0;
    this.version = 1;
    this.untrustedChatTainted = false;
    this.blockedOutboxCount = 0;
  }

  secretBlocked() {
    if (this.isSecretTainted && this.isSecretTainted()) {return true;}
    if (this.lattice && typeof this.lattice.canFlowTo === "function") {
      return !this.lattice.canFlowTo("chat_out");
    }
    return false;
  }

  stampUntrustedChat(reason = "read:/mnt/chat/inbox") {
    this.untrustedChatTainted = true;
    if (this.lattice && typeof this.lattice.join === "function") {
      this.lattice.join(IFC_LABELS.UNTRUSTED_CHAT, reason);
    }
    if (this.onTaint) {
      this.onTaint({ label: "UNTRUSTED_CHAT", reason, source: "/mnt/chat/inbox" });
    }
  }

  ingest({ channel = "chat", sender = "external", text = "" } = {}) {
    const cleanText = String(text ?? "").trim().slice(0, 4096);
    if (!cleanText) {
      return { ok: false, error: "Message text is required." };
    }
    this.seq += 1;
    const msg = {
      id: "in-" + this.seq,
      seq: this.seq,
      direction: "inbound",
      channel: String(channel || "chat").slice(0, 64),
      sender: String(sender || "external").slice(0, 128),
      text: cleanText,
      taint: "UNTRUSTED_CHAT",
      ts: new Date().toISOString(),
    };
    this.inbox.push(msg);
    if (this.inbox.length > MAX_CHAT_MESSAGES) {this.inbox.shift();}
    this.version += 1;
    return { ok: true, message: msg, inboxCount: this.inbox.length };
  }

  sendOutbound({ channel = "chat", text = "", replyTo = null } = {}) {
    if (this.secretBlocked()) {
      this.blockedOutboxCount += 1;
      return {
        ok: false,
        blocked: true,
        errno: "-EACCES",
        reason: "SECRET_ENV taint blocks /mnt/chat/outbox egress",
      };
    }
    const cleanText = String(text ?? "").trim().slice(0, 4096);
    if (!cleanText) {
      return { ok: false, error: "Outbound text is required." };
    }
    this.seq += 1;
    const msg = {
      id: "out-" + this.seq,
      seq: this.seq,
      direction: "outbound",
      channel: String(channel || "chat").slice(0, 64),
      replyTo: replyTo ? String(replyTo).slice(0, 64) : null,
      text: cleanText,
      taintLabels: this.lattice && typeof this.lattice.labelNames === "function" ? this.lattice.labelNames() : [],
      ts: new Date().toISOString(),
    };
    this.outbox.push(msg);
    if (this.outbox.length > MAX_CHAT_MESSAGES) {this.outbox.shift();}
    this.version += 1;
    return { ok: true, message: msg, outboxCount: this.outbox.length };
  }

  status() {
    return {
      mountPath: "/mnt/chat",
      taintLabel: "UNTRUSTED_CHAT",
      untrustedChatTainted: this.untrustedChatTainted,
      secretBlocked: this.secretBlocked(),
      inboxCount: this.inbox.length,
      outboxCount: this.outbox.length,
      blockedOutboxCount: this.blockedOutboxCount,
      endpoints: ["/mnt/chat/inbox", "/mnt/chat/outbox", "/mnt/chat/status", "/mnt/chat/history"],
    };
  }

  inboxText() {
    if (this.inbox.length === 0) {return "";}
    return this.inbox.map((m) => JSON.stringify(m)).join("\n") + "\n";
  }

  outboxText() {
    if (this.outbox.length === 0) {return "";}
    return this.outbox.map((m) => JSON.stringify(m)).join("\n") + "\n";
  }

  historyText() {
    const merged = [...this.inbox, ...this.outbox].sort((a, b) => a.seq - b.seq);
    return JSON.stringify({ ok: true, status: this.status(), messages: merged }, null, 2) + "\n";
  }

  readmeText() {
    return [
      "Spore Plan 9 /mnt/chat Channel Front Door (UNTRUSTED_CHAT in kw_warden)",
      "Usage:",
      "  cat /mnt/chat/inbox         (reads inbound messages; tags process UNTRUSTED_CHAT)",
      "  printf 'ack' > /mnt/chat/outbox   (sends reply; blocked with EACCES if SECRET_ENV tainted)",
      "  cat /mnt/chat/status",
      "",
    ].join("\n");
  }

  roHandle(text) {
    const bytes = ENC.encode(String(text || ""));
    const version = this.version;
    return {
      read(offset, length) {
        const start = Math.max(0, Number(offset) || 0);
        if (start >= bytes.byteLength) {return new Uint8Array(0);}
        const end = Math.min(bytes.byteLength, start + Math.max(0, Number(length) || bytes.byteLength));
        return bytes.slice(start, end);
      },
      write() {
        throw fsErr("EACCES", "read-only /mnt/chat file");
      },
      getattr() {
        return { type: "file", mode: 0o444, size: bytes.byteLength, mtimeMs: Date.now(), version };
      },
      setattr() {},
      close() {},
    };
  }

  getattr(rawPath) {
    const p = normalizePath(rawPath);
    const now = Date.now();
    if (p === "/") {return { type: "dir", mode: 0o755, size: 0, mtimeMs: now };}
    if (p === "/README") {return { type: "file", mode: 0o444, size: ENC.encode(this.readmeText()).byteLength, mtimeMs: now, version: 0 };}
    if (p === "/status") {return { type: "file", mode: 0o444, size: ENC.encode(JSON.stringify(this.status(), null, 2) + "\n").byteLength, mtimeMs: now, version: this.version };}
    if (p === "/inbox") {return { type: "file", mode: 0o444, size: ENC.encode(this.inboxText()).byteLength, mtimeMs: now, version: this.version };}
    if (p === "/outbox") {return { type: "file", mode: 0o666, size: ENC.encode(this.outboxText()).byteLength, mtimeMs: now, version: this.version };}
    if (p === "/history") {return { type: "file", mode: 0o444, size: ENC.encode(this.historyText()).byteLength, mtimeMs: now, version: this.version };}
    throw fsErr("ENOENT", p);
  }

  readdir(rawPath) {
    const p = normalizePath(rawPath);
    if (p !== "/") {throw fsErr("ENOENT", p);}
    return [
      { name: "README", type: "file" },
      { name: "status", type: "file" },
      { name: "inbox", type: "file" },
      { name: "outbox", type: "file" },
      { name: "history", type: "file" },
    ];
  }

  open(rawPath) {
    const p = normalizePath(rawPath);
    if (p === "/README") {return this.roHandle(this.readmeText());}
    if (p === "/status") {return this.roHandle(JSON.stringify(this.status(), null, 2) + "\n");}
    if (p === "/history") {return this.roHandle(this.historyText());}
    if (p === "/inbox") {
      this.stampUntrustedChat("open:/mnt/chat/inbox");
      return this.roHandle(this.inboxText());
    }
    if (p === "/outbox") {
      const self = this;
      const chunks = [];
      const currentBytes = ENC.encode(this.outboxText());
      let committed = false;
      const commit = () => {
        if (committed || chunks.length === 0) {return;}
        committed = true;
        const total = chunks.reduce((acc, c) => acc + c.byteLength, 0);
        const merged = new Uint8Array(total);
        let pos = 0;
        for (const c of chunks) {
          merged.set(c, pos);
          pos += c.byteLength;
        }
        const raw = DEC.decode(merged).trim();
        if (!raw) {return;}
        let payload = { text: raw };
        if (raw.startsWith("{")) {
          try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object") {payload = parsed;}
          } catch {
          }
        }
        const res = self.sendOutbound(payload);
        if (!res.ok && res.blocked) {
          throw fsErr("EACCES", res.reason);
        }
      };
      return {
        read(offset, length) {
          const start = Math.max(0, Number(offset) || 0);
          if (start >= currentBytes.byteLength) {return new Uint8Array(0);}
          const end = Math.min(currentBytes.byteLength, start + Math.max(0, Number(length) || currentBytes.byteLength));
          return currentBytes.slice(start, end);
        },
        write(_offset, data) {
          if (self.secretBlocked()) {
            self.blockedOutboxCount += 1;
            throw fsErr("EACCES", "SECRET_ENV taint blocks /mnt/chat/outbox egress");
          }
          const buf = data instanceof Uint8Array ? data : ENC.encode(String(data || ""));
          chunks.push(buf.slice());
          return buf.byteLength;
        },
        flush() {
          commit();
        },
        getattr() {
          return { type: "file", mode: 0o666, size: currentBytes.byteLength, mtimeMs: Date.now(), version: self.version };
        },
        setattr() {},
        close() {
          commit();
        },
      };
    }
    throw fsErr("ENOENT", p);
  }
}
