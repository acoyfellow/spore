import { sanitizeLlmPipePayload } from "./llm-sanitize.mjs";
import { buildCapabilityConstraint, validateConstrainedToolOutput } from "./veklet.mjs";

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

export const DEFAULT_LLM_WINDOW_MS = 60_000;
export const DEFAULT_LLM_MAX_PER_BOX = 10;
export const DEFAULT_LLM_MAX_PER_IP = 20;
export const DEFAULT_LLM_HOURLY_WINDOW_MS = 3_600_000;
export const DEFAULT_LLM_MAX_PER_BOX_PER_HOUR = 60;

function normalizeRateKey(raw, fallback) {
  const clean = String(raw || "").trim().toLowerCase().slice(0, 128);
  return clean || fallback;
}

export class LlmRateLimiter {
  constructor({
    windowMs = DEFAULT_LLM_WINDOW_MS,
    maxPerBox = DEFAULT_LLM_MAX_PER_BOX,
    maxPerIp = DEFAULT_LLM_MAX_PER_IP,
    hourlyWindowMs = DEFAULT_LLM_HOURLY_WINDOW_MS,
    maxPerBoxPerHour = DEFAULT_LLM_MAX_PER_BOX_PER_HOUR,
    now = () => Date.now(),
  } = {}) {
    this.windowMs = Math.max(1000, Number(windowMs) || DEFAULT_LLM_WINDOW_MS);
    this.maxPerBox = Math.max(1, Number(maxPerBox) || DEFAULT_LLM_MAX_PER_BOX);
    this.maxPerIp = Math.max(1, Number(maxPerIp) || DEFAULT_LLM_MAX_PER_IP);
    this.hourlyWindowMs = Math.max(this.windowMs, Number(hourlyWindowMs) || DEFAULT_LLM_HOURLY_WINDOW_MS);
    this.maxPerBoxPerHour = Math.max(this.maxPerBox, Number(maxPerBoxPerHour) || DEFAULT_LLM_MAX_PER_BOX_PER_HOUR);
    this.now = now;
    this.boxHits = new Map();
    this.boxHourlyHits = new Map();
    this.ipHits = new Map();
  }

  prune(map, key, windowMs, currentMs) {
    const list = map.get(key);
    if (!list || list.length === 0) {return [];}
    const cutoff = currentMs - windowMs;
    const kept = list.filter((ts) => ts > cutoff);
    if (kept.length === 0) {
      map.delete(key);
    } else if (kept.length !== list.length) {
      map.set(key, kept);
    }
    return kept;
  }

  consume({ box = "default", ip = "unknown" } = {}) {
    const currentMs = this.now();
    const boxKey = normalizeRateKey(box, "default");
    const ipKey = normalizeRateKey(ip, "unknown");

    const boxRecent = this.prune(this.boxHits, boxKey, this.windowMs, currentMs);
    if (boxRecent.length >= this.maxPerBox) {
      const retryAfterMs = Math.max(1000, boxRecent[0] + this.windowMs - currentMs);
      return {
        allowed: false,
        scope: "box",
        limit: this.maxPerBox,
        remaining: 0,
        retryAfterMs,
        retryAfterSec: Math.ceil(retryAfterMs / 1000),
        reason: `Per-box Workers AI rate limit exceeded (${this.maxPerBox}/${Math.round(this.windowMs / 1000)}s).`,
      };
    }

    const boxHour = this.prune(this.boxHourlyHits, boxKey, this.hourlyWindowMs, currentMs);
    if (boxHour.length >= this.maxPerBoxPerHour) {
      const retryAfterMs = Math.max(1000, boxHour[0] + this.hourlyWindowMs - currentMs);
      return {
        allowed: false,
        scope: "box-hourly",
        limit: this.maxPerBoxPerHour,
        remaining: 0,
        retryAfterMs,
        retryAfterSec: Math.ceil(retryAfterMs / 1000),
        reason: `Per-box hourly Workers AI cap exceeded (${this.maxPerBoxPerHour}/hr).`,
      };
    }

    const ipRecent = this.prune(this.ipHits, ipKey, this.windowMs, currentMs);
    if (ipRecent.length >= this.maxPerIp) {
      const retryAfterMs = Math.max(1000, ipRecent[0] + this.windowMs - currentMs);
      return {
        allowed: false,
        scope: "ip",
        limit: this.maxPerIp,
        remaining: 0,
        retryAfterMs,
        retryAfterSec: Math.ceil(retryAfterMs / 1000),
        reason: `Per-IP Workers AI rate limit exceeded (${this.maxPerIp}/${Math.round(this.windowMs / 1000)}s).`,
      };
    }

    boxRecent.push(currentMs);
    this.boxHits.set(boxKey, boxRecent);
    boxHour.push(currentMs);
    this.boxHourlyHits.set(boxKey, boxHour);
    ipRecent.push(currentMs);
    this.ipHits.set(ipKey, ipRecent);

    return {
      allowed: true,
      scope: "ok",
      remainingBox: Math.max(0, this.maxPerBox - boxRecent.length),
      remainingBoxHour: Math.max(0, this.maxPerBoxPerHour - boxHour.length),
      remainingIp: Math.max(0, this.maxPerIp - ipRecent.length),
      retryAfterMs: 0,
      retryAfterSec: 0,
    };
  }

  snapshot({ box = "default", ip = "unknown" } = {}) {
    const currentMs = this.now();
    const boxKey = normalizeRateKey(box, "default");
    const ipKey = normalizeRateKey(ip, "unknown");
    const boxUsed = this.prune(this.boxHits, boxKey, this.windowMs, currentMs).length;
    const boxHourUsed = this.prune(this.boxHourlyHits, boxKey, this.hourlyWindowMs, currentMs).length;
    const ipUsed = this.prune(this.ipHits, ipKey, this.windowMs, currentMs).length;
    return {
      windowMs: this.windowMs,
      maxPerBox: this.maxPerBox,
      maxPerBoxPerHour: this.maxPerBoxPerHour,
      maxPerIp: this.maxPerIp,
      boxUsed,
      boxHourUsed,
      ipUsed,
      remainingBox: Math.max(0, this.maxPerBox - boxUsed),
      remainingBoxHour: Math.max(0, this.maxPerBoxPerHour - boxHourUsed),
      remainingIp: Math.max(0, this.maxPerIp - ipUsed),
    };
  }
}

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
  constructor({
    ai = null,
    isTainted = () => false,
    onTaint = null,
    responder = null,
    boxName = "default",
    getClientIp = () => "unknown",
    getImprintContext = null,
    rateLimiter = null,
    rateLimit = null,
  } = {}) {
    this.ai = ai;
    this.isTainted = isTainted;
    this.onTaint = onTaint;
    this.responder = responder;
    this.boxName = String(boxName || "default");
    this.getClientIp = typeof getClientIp === "function" ? getClientIp : () => "unknown";
    this.getImprintContext = typeof getImprintContext === "function" ? getImprintContext : null;
    this.rateLimiter = rateLimiter || new LlmRateLimiter(rateLimit || {});
    this.lastPrompt = "";
    this.lastReply = "Write a prompt to /mnt/llm/prompt, then read /mnt/llm/reply.\n";
    this.untrustedReply = "";
    this.privilegedReply = "";
    this.constrainedReply = "";
    this.replyVersion = 1;
    this.clearanceToken = null;
    this.expectedClearance = null;
    this.trace = [];
    this.calls = 0;
    this.blockedTainted = 0;
    this.blockedConstrained = 0;
    this.blockedRateLimit = 0;
    this.model = "@cf/meta/llama-3.1-8b-instruct-fast";
  }

  capabilityPolicy() {
    const ctx = this.getImprintContext ? this.getImprintContext() || {} : {};
    return buildCapabilityConstraint({
      files: Array.isArray(ctx.files) ? ctx.files : [],
      symbols: Array.isArray(ctx.symbols) ? ctx.symbols : [],
      sealHash: ctx.sealHash || "",
      tainted: Boolean(this.isTainted()),
      boxName: this.boxName,
    });
  }

  enforceRateLimit(channel) {
    const ip = String(this.getClientIp() || "unknown");
    const verdict = this.rateLimiter.consume({ box: this.boxName, ip });
    if (!verdict.allowed) {
      this.blockedRateLimit += 1;
      const msg = `[RATE_LIMITED] ${verdict.reason} Retry in ${verdict.retryAfterSec}s.\n`;
      if (channel === "untrusted") {this.untrustedReply = msg;}
      else if (channel === "privileged") {this.privilegedReply = msg;}
      else {this.lastReply = msg;}
      this.replyVersion += 1;
      this.recordTrace({
        channel,
        decision: "RATE_LIMITED",
        scope: verdict.scope,
        retryAfterSec: verdict.retryAfterSec,
      });
      const err = fsErr("EAGAIN", verdict.reason);
      err.status = 429;
      err.retryAfterSec = verdict.retryAfterSec;
      err.scope = verdict.scope;
      throw err;
    }
    return verdict;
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
      blockedRateLimit: this.blockedRateLimit,
      tainted: Boolean(this.isTainted()),
      traceEvents: this.trace.length,
      rateLimit: this.rateLimiter.snapshot({ box: this.boxName, ip: this.getClientIp() }),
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
    if (p === "/policy.json") {
      const txt = JSON.stringify(this.capabilityPolicy(), null, 2) + "\n";
      return { type: "file", mode: 0o444, size: ENCODER.encode(txt).byteLength, mtimeMs: Date.now(), version: this.replyVersion };
    }
    if (p === "/constrained") {
      return { type: "file", mode: 0o666, size: 0, mtimeMs: Date.now(), version: this.replyVersion };
    }
    if (p === "/constrained.reply") {
      return { type: "file", mode: 0o444, size: ENCODER.encode(this.constrainedReply).byteLength, mtimeMs: Date.now(), version: this.replyVersion };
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
      { name: "constrained", type: "file" },
      { name: "constrained.reply", type: "file" },
      { name: "policy.json", type: "file" },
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
    if (p === "/policy.json") {
      return this.roHandle(ENCODER.encode(JSON.stringify(this.capabilityPolicy(), null, 2) + "\n"));
    }
    if (p === "/constrained.reply") {
      return this.roHandle(ENCODER.encode(this.constrainedReply));
    }
    if (p === "/constrained") {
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
          self.enforceRateLimit("constrained");
          self.calls += 1;
          const policy = self.capabilityPolicy();
          const rawReply = self.responder || self.ai
            ? await self.invokeModel(`${text}\nCONSTRAINT:${JSON.stringify({ allowedActions: policy.allowedActions, allowedPaths: policy.allowedPaths.slice(0, 32) })}`)
            : text;
          const cleanReply = sanitizeLlmPipePayload(String(rawReply || "").trim());
          const verdict = validateConstrainedToolOutput(cleanReply.text, policy);
          if (!verdict.ok) {
            self.blockedConstrained += 1;
            self.constrainedReply = JSON.stringify({ ok: false, masked: true, code: verdict.code, error: verdict.error, tainted: policy.tainted }) + "\n";
            self.replyVersion += 1;
            self.recordTrace({
              channel: "constrained",
              tainted: policy.tainted,
              decision: "CONSTRAINED_MASKED",
              code: verdict.code,
              hiddenUnicodeRemoved: cleanReply.hiddenUnicodeRemoved,
            });
            return;
          }
          self.constrainedReply = JSON.stringify({ ok: true, masked: false, ...verdict }) + "\n";
          self.replyVersion += 1;
          self.recordTrace({
            channel: "constrained",
            tainted: policy.tainted,
            decision: "CONSTRAINED_ALLOW",
            action: verdict.action,
            hiddenUnicodeRemoved: cleanReply.hiddenUnicodeRemoved,
          });
        },
      };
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
          self.enforceRateLimit("untrusted");
          self.calls += 1;
          if (typeof self.onTaint === "function") {
            self.onTaint({ source: "llmfs", path: "/mnt/llm/untrusted", reason: "untrusted_llm_hop" });
          }
          const cleanIn = sanitizeLlmPipePayload(text);
          const cleanOut = sanitizeLlmPipePayload(await self.invokeModel(cleanIn.text));
          self.untrustedReply = cleanOut.text;
          self.replyVersion += 1;
          self.recordTrace({
            channel: "untrusted",
            tainted: true,
            decision: "ALLOW_AND_TAINT",
            bytes: cleanIn.text.length,
            hiddenUnicodeRemoved: cleanIn.hiddenUnicodeRemoved + cleanOut.hiddenUnicodeRemoved,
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
          self.enforceRateLimit("privileged");
          const usedClearance = hasValidClearance();
          if (usedClearance) {
            self.clearanceToken = null;
            self.expectedClearance = null;
          }
          self.calls += 1;
          const cleanIn = sanitizeLlmPipePayload(text);
          const cleanOut = sanitizeLlmPipePayload(await self.invokeModel(cleanIn.text));
          self.privilegedReply = cleanOut.text;
          self.replyVersion += 1;
          self.recordTrace({
            channel: "privileged",
            tainted: Boolean(self.isTainted()),
            decision: "ALLOW",
            clearanceUsed: usedClearance,
            bytes: cleanIn.text.length,
            hiddenUnicodeRemoved: cleanIn.hiddenUnicodeRemoved + cleanOut.hiddenUnicodeRemoved,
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
          const cleanIn = sanitizeLlmPipePayload(text);
          self.lastPrompt = cleanIn.text;
          if (!cleanIn.text) {return;}
          self.enforceRateLimit("prompt");
          self.calls += 1;
          self.lastReply = sanitizeLlmPipePayload(await self.invokeModel(cleanIn.text)).text;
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
