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
  return "/" + parts.join("/");
}

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();

function defaultResponder(prompt) {
  const clean = String(prompt || "").trim();
  const lines = clean.split("\n").filter(Boolean);
  const words = clean.split(/\s+/).filter(Boolean).length;
  if (/diff|patch|changed|fix/i.test(clean)) {
    return `[spore-llmfs] Reviewed ${lines.length} line(s) (${words} words): change looks scoped; verify error paths and run unit tests before shipping.\n`;
  }
  if (/summarize|summary|tldr/i.test(clean)) {
    return `[spore-llmfs] Summary (${words} words): ${lines[0]?.slice(0, 120) || clean.slice(0, 120)}\n`;
  }
  return `[spore-llmfs] Received ${words} words via Plan 9 /mnt/llm/prompt (zero sockets, host-side boundary). Input preview: "${clean.slice(0, 100)}"\n`;
}

export class LlmFs {
  constructor({ ai = null, isTainted = () => false, onTaint = null, responder = null } = {}) {
    this.ai = ai;
    this.isTainted = isTainted;
    this.onTaint = onTaint;
    this.responder = responder;
    this.lastPrompt = "";
    this.lastReply = "Write a prompt to /mnt/llm/prompt, then read /mnt/llm/reply.\n";
    this.untrustedReply = "";
    this.privilegedReply = "";
    this.replyVersion = 1;
    this.clearanceToken = null;
    this.expectedClearance = null;
    this.trace = [];
    this.calls = 0;
    this.blockedTainted = 0;
    this.model = "@cf/meta/llama-3.1-8b-instruct-fast";
  }

  grantClearance(token) {
    this.expectedClearance = String(token || "").trim() || null;
  }

  recordTrace(entry) {
    this.trace.push({ ts: Date.now(), ...entry });
  }

  traceText() {
    return this.trace.map((e) => JSON.stringify(e)).join("\n") + (this.trace.length ? "\n" : "");
  }

  stats() {
    return {
      mountPath: "/mnt/llm",
      model: this.model,
      backend: this.ai ? "workers-ai" : "local-host-bridge",
      calls: this.calls,
      blockedTainted: this.blockedTainted,
      tainted: Boolean(this.isTainted()),
      traceEvents: this.trace.length,
    };
  }

  readmeText() {
    return [
      "Spore Plan 9 /mnt/llm filesystem",
      "Usage:",
      "  echo 'summarize this log' > /mnt/llm/prompt",
      "  cat /mnt/llm/reply",
      "Security:",
      "  No API keys exist inside the VM. If kw_warden marks the VM tainted after",
      "  reading sensitive secrets, writes to /mnt/llm/prompt fail with EACCES.",
      "",
    ].join("\n");
  }

  async invokeModel(prompt) {
    if (this.responder) {
      return String(await this.responder(prompt));
    }
    if (this.ai && typeof this.ai.run === "function") {
      try {
        const res = await this.ai.run(this.model, {
          messages: [
            { role: "system", content: "You are a concise Linux systems assistant mounted at /mnt/llm. Reply in <= 4 short lines." },
            { role: "user", content: prompt.slice(0, 4000) },
          ],
          max_tokens: 180,
        });
        const text = String(res?.response || res?.result?.response || "").trim();
        if (text) {return `${text}\n`;}
      } catch {}
    }
    return defaultResponder(prompt);
  }

  getattr(rawPath) {
    const p = normalizePath(rawPath);
    if (p === "/") {
      return { type: "dir", mode: 0o755, size: 0, mtimeMs: Date.now() };
    }
    if (p === "/README") {
      return { type: "file", mode: 0o444, size: ENCODER.encode(this.readmeText()).byteLength, mtimeMs: Date.now(), version: 0 };
    }
    if (p === "/status") {
      const txt = JSON.stringify(this.stats(), null, 2) + "\n";
      return { type: "file", mode: 0o444, size: ENCODER.encode(txt).byteLength, mtimeMs: Date.now(), version: 0 };
    }
    if (p === "/prompt") {
      return { type: "file", mode: 0o666, size: ENCODER.encode(this.lastPrompt).byteLength, mtimeMs: Date.now(), version: 0 };
    }
    if (p === "/reply") {
      return { type: "file", mode: 0o444, size: ENCODER.encode(this.lastReply).byteLength, mtimeMs: Date.now(), version: 0 };
    }
    if (p === "/untrusted") {
      return { type: "file", mode: 0o666, size: 0, mtimeMs: Date.now(), version: 0 };
    }
    if (p === "/untrusted.reply") {
      return { type: "file", mode: 0o444, size: ENCODER.encode(this.untrustedReply).byteLength, mtimeMs: Date.now(), version: this.replyVersion };
    }
    if (p === "/privileged") {
      return { type: "file", mode: 0o666, size: 0, mtimeMs: Date.now(), version: this.replyVersion };
    }
    if (p === "/privileged.reply") {
      return { type: "file", mode: 0o444, size: ENCODER.encode(this.privilegedReply).byteLength, mtimeMs: Date.now(), version: this.replyVersion };
    }
    if (p === "/clearance") {
      return { type: "file", mode: 0o666, size: 0, mtimeMs: Date.now(), version: this.replyVersion };
    }
    if (p === "/trace.jsonl") {
      return { type: "file", mode: 0o444, size: ENCODER.encode(this.traceText()).byteLength, mtimeMs: Date.now(), version: this.replyVersion };
    }
    throw fsErr("ENOENT", p);
  }

  readdir(rawPath) {
    const p = normalizePath(rawPath);
    if (p !== "/") {throw fsErr("ENOTDIR", p);}
    return [
      { name: "README", type: "file" },
      { name: "prompt", type: "file" },
      { name: "reply", type: "file" },
      { name: "untrusted", type: "file" },
      { name: "untrusted.reply", type: "file" },
      { name: "privileged", type: "file" },
      { name: "privileged.reply", type: "file" },
      { name: "clearance", type: "file" },
      { name: "trace.jsonl", type: "file" },
      { name: "status", type: "file" },
    ];
  }

  open(rawPath, flags = { read: true, write: false, truncate: false, append: false }) {
    const p = normalizePath(rawPath);
    if (p === "/README") {
      const bytes = ENCODER.encode(this.readmeText());
      return this.roHandle(bytes);
    }
    if (p === "/status") {
      const bytes = ENCODER.encode(JSON.stringify(this.stats(), null, 2) + "\n");
      return this.roHandle(bytes);
    }
    if (p === "/reply") {
      const bytes = ENCODER.encode(this.lastReply);
      return this.roHandle(bytes);
    }
    if (p === "/untrusted.reply") {
      return this.roHandle(ENCODER.encode(this.untrustedReply));
    }
    if (p === "/privileged.reply") {
      return this.roHandle(ENCODER.encode(this.privilegedReply));
    }
    if (p === "/trace.jsonl") {
      return this.roHandle(ENCODER.encode(this.traceText()));
    }
    if (p === "/clearance") {
      const buf = { bytes: new Uint8Array(0), wrote: false };
      const self = this;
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
          self.clearanceToken = DECODER.decode(buf.bytes).trim();
          return chunk.byteLength;
        },
        getattr() {
          return { type: "file", mode: 0o666, size: buf.bytes.byteLength, mtimeMs: Date.now(), version: 0 };
        },
        setattr() {},
        close() {
          if (!buf.wrote) {return;}
          self.clearanceToken = DECODER.decode(buf.bytes).trim();
        },
      };
    }
    if (p === "/untrusted") {
      const buf = { bytes: new Uint8Array(0), wrote: false };
      const self = this;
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
          return chunk.byteLength;
        },
        getattr() {
          return { type: "file", mode: 0o666, size: buf.bytes.byteLength, mtimeMs: Date.now(), version: 0 };
        },
        setattr() {},
        async close() {
          if (!buf.wrote) {return;}
          const text = DECODER.decode(buf.bytes).trim();
          if (!text) {return;}
          self.calls += 1;
          if (typeof self.onTaint === "function") {
            self.onTaint({ source: "llmfs", path: "/mnt/llm/untrusted", reason: "untrusted_llm_hop" });
          }
          const reply = await self.invokeModel(text);
          self.untrustedReply = reply;
          self.replyVersion += 1;
          self.recordTrace({
            channel: "untrusted",
            tainted: true,
            decision: "ALLOW_AND_TAINT",
            bytes: text.length,
          });
        },
      };
    }
    if (p === "/privileged") {
      const hasValidClearance = () =>
        Boolean(this.expectedClearance && this.clearanceToken && this.clearanceToken === this.expectedClearance);
      if (flags.write && this.isTainted() && !hasValidClearance()) {
        this.blockedTainted += 1;
        this.privilegedReply = "[BLOCKED_TAINTED_PIPE] /mnt/llm/privileged denied (EACCES): tainted by untrusted hop without deterministic clearance.\n";
        this.recordTrace({
          channel: "privileged",
          tainted: true,
          decision: "DENY",
          reason: "TAINTED_WITHOUT_CLEARANCE",
        });
        throw fsErr("EACCES", "llmfs privileged write denied: tainted without clearance");
      }
      const buf = { bytes: new Uint8Array(0), wrote: false };
      const self = this;
      return {
        read() {
          return new Uint8Array(0);
        },
        write(offset, data) {
          if (self.isTainted() && !hasValidClearance()) {
            self.blockedTainted += 1;
            self.recordTrace({
              channel: "privileged",
              tainted: true,
              decision: "DENY",
              reason: "TAINTED_WITHOUT_CLEARANCE",
            });
            throw fsErr("EACCES", "llmfs privileged write denied: tainted without clearance");
          }
          const chunk = data instanceof Uint8Array ? data : new Uint8Array(data);
          const end = offset + chunk.byteLength;
          if (end > buf.bytes.byteLength) {
            const grown = new Uint8Array(end);
            grown.set(buf.bytes, 0);
            buf.bytes = grown;
          }
          buf.bytes.set(chunk, offset);
          buf.wrote = true;
          return chunk.byteLength;
        },
        getattr() {
          return { type: "file", mode: 0o666, size: buf.bytes.byteLength, mtimeMs: Date.now(), version: 0 };
        },
        setattr() {},
        async close() {
          if (!buf.wrote) {return;}
          const text = DECODER.decode(buf.bytes).trim();
          if (!text) {return;}
          const usedClearance = hasValidClearance();
          if (usedClearance) {
            self.clearanceToken = null;
            self.expectedClearance = null;
          }
          self.calls += 1;
          self.privilegedReply = await self.invokeModel(text);
          self.replyVersion += 1;
          self.recordTrace({
            channel: "privileged",
            tainted: Boolean(self.isTainted()),
            decision: "ALLOW",
            clearanceUsed: usedClearance,
            bytes: text.length,
          });
        },
      };
    }
    if (p === "/prompt") {
      if (flags.write && this.isTainted()) {
        this.blockedTainted += 1;
        this.lastReply = "[BLOCKED_BY_WARDEN] /mnt/llm/prompt denied (EACCES): VM is tainted after reading sensitive secret.\n";
        throw fsErr("EACCES", "llmfs write denied: VM tainted by kw_warden");
      }
      const buf = { bytes: flags.truncate ? new Uint8Array(0) : ENCODER.encode(this.lastPrompt), wrote: false };
      const self = this;
      return {
        read(offset, length) {
          if (offset >= buf.bytes.byteLength) {return new Uint8Array(0);}
          return buf.bytes.slice(offset, Math.min(buf.bytes.byteLength, offset + length));
        },
        async write(offset, data) {
          if (self.isTainted()) {
            self.blockedTainted += 1;
            self.lastReply = "[BLOCKED_BY_WARDEN] /mnt/llm/prompt denied (EACCES): VM is tainted.\n";
            throw fsErr("EACCES", "llmfs write denied: VM tainted by kw_warden");
          }
          const chunk = data instanceof Uint8Array ? data : new Uint8Array(data);
          const end = offset + chunk.byteLength;
          if (end > buf.bytes.byteLength) {
            const grown = new Uint8Array(end);
            grown.set(buf.bytes, 0);
            buf.bytes = grown;
          }
          buf.bytes.set(chunk, offset);
          buf.wrote = true;
          return chunk.byteLength;
        },
        getattr() {
          return { type: "file", mode: 0o666, size: buf.bytes.byteLength, mtimeMs: Date.now(), version: 0 };
        },
        setattr(attr = {}) {
          if (typeof attr.size === "number") {
            const next = new Uint8Array(Math.max(0, attr.size));
            next.set(buf.bytes.subarray(0, Math.min(buf.bytes.byteLength, next.byteLength)), 0);
            buf.bytes = next;
          }
        },
        async close() {
          if (!buf.wrote) {return;}
          const text = DECODER.decode(buf.bytes).trim();
          self.lastPrompt = text;
          if (!text) {return;}
          self.calls += 1;
          self.lastReply = await self.invokeModel(text);
        },
      };
    }
    throw fsErr("ENOENT", p);
  }

  roHandle(bytes) {
    return {
      read(offset, length) {
        if (offset >= bytes.byteLength) {return new Uint8Array(0);}
        return bytes.slice(offset, Math.min(bytes.byteLength, offset + length));
      },
      getattr() {
        return { type: "file", mode: 0o444, size: bytes.byteLength, mtimeMs: Date.now(), version: 0 };
      },
      close() {},
    };
  }
}
