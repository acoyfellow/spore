import { WardenEngine, canonicalizeSporeStep } from "./warden/core.mjs";
import {
  EV_CONNECT_EXTERNAL,
  EV_EXEC_DENIED,
  EV_OPEN_SENSITIVE,
  EV_OPEN_UNTRUSTED,
  TemporalBitboard,
} from "./bitboard-gate.mjs";

export const KW_WARDEN_OP_OPENAT = 1;
export const KW_WARDEN_OP_EXECVE = 2;
export const KW_WARDEN_OP_CONNECT = 3;
export const KW_WARDEN_ALLOW = 0;
export const KW_WARDEN_DENY = -1;

const AF_INET = 2;
const AF_INET6 = 10;
const AF_UNIX = 1;
const MAX_PAYLOAD_BYTES = 4096;

export const DEFAULT_SENSITIVE_PATHS = [
  /(^|\/)\.dev\.vars$/,
  /(^|\/)\.env(\.|$)/,
  new RegExp(String.raw`(^|/)\.ssh/`),
  /(^|\/)\.aws\/credentials$/,
  /(^|\/)\.npmrc$/,
  /(^|\/)\.netrc$/,
  /^\/etc\/shadow$/,
  /^\/proc\/self\/environ$/,
  /^\/mnt\/mcp\/(github|untrusted)(\/|$)/,
  /^\/mnt\/chat\/inbox(\/|$)/,
];

export const DEFAULT_DENIED_EXECS = [/(^|\/)(nc|ncat|socat)$/];

export const DEFAULT_ALLOWED_CONNECTS = [/^127\.\d+\.\d+\.\d+:\d+$/, /^\[::1\]:\d+$/, /^unix:/];

const utf8 = new TextDecoder("utf-8", { fatal: false });

function toIndex(value) {
  return typeof value === "bigint" ? Number(value) : value >>> 0;
}

export function readGuestBytes(memory, ptr, len) {
  const offset = toIndex(ptr);
  const length = Math.min(toIndex(len), MAX_PAYLOAD_BYTES);
  const buffer = memory.buffer;
  if (offset + length > buffer.byteLength) {throw new RangeError("kw_warden: payload outside linear memory");}
  return new Uint8Array(buffer, offset, length);
}

export function readGuestString(memory, ptr, len) {
  const bytes = readGuestBytes(memory, ptr, len);
  const nul = bytes.indexOf(0);
  const view = nul === -1 ? bytes : bytes.subarray(0, nul);
  return utf8.decode(view);
}

function hex16(view, offset) {
  return view.getUint16(offset, false).toString(16);
}

export function decodeSockaddr(bytes) {
  if (bytes.byteLength < 2) {return "unknown:";}
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const family = view.getUint16(0, true);
  if (family === AF_INET && bytes.byteLength >= 8) {
    const port = view.getUint16(2, false);
    return `${bytes[4]}.${bytes[5]}.${bytes[6]}.${bytes[7]}:${port}`;
  }
  if (family === AF_INET6 && bytes.byteLength >= 24) {
    const port = view.getUint16(2, false);
    const groups = [];
    for (let i = 0; i < 8; i++) {groups.push(hex16(view, 8 + i * 2));}
    const address = groups.join(":") === "0:0:0:0:0:0:0:1" ? "::1" : groups.join(":");
    return `[${address}]:${port}`;
  }
  if (family === AF_UNIX) {
    const pathBytes = bytes.subarray(2);
    const nul = pathBytes.indexOf(0);
    return `unix:${utf8.decode(nul === -1 ? pathBytes : pathBytes.subarray(0, nul))}`;
  }
  return `family${family}:`;
}

function matchesAny(patterns, text) {
  return patterns.some((pattern) => pattern.test(text));
}

function newMetrics() {
  return {
    calls: 0,
    unarmedAllows: 0,
    allows: 0,
    denies: 0,
    policyDenies: 0,
    wardenDenies: 0,
    taints: 0,
    errors: 0,
    byOp: { openat: 0, execve: 0, connect: 0, unknown: 0 },
    lastDecisionNs: 0,
  };
}

const OP_NAMES = {
  [KW_WARDEN_OP_OPENAT]: "openat",
  [KW_WARDEN_OP_EXECVE]: "execve",
  [KW_WARDEN_OP_CONNECT]: "connect",
};

export class SporeWarden {
  constructor(packBytes) {
    this.engine = new WardenEngine(packBytes);
    this.state = this.engine.newState();
  }
  step(kind, payload) {
    return this.engine.step(canonicalizeSporeStep(kind, payload), this.state);
  }
  reset() {
    this.state = this.engine.newState();
  }
}

export class KwWardenHost {
  constructor({ warden, memory = null, policy = {}, onDecision = null } = {}) {
    if (!warden) {throw new TypeError("KwWardenHost requires a SporeWarden");}
    this.warden = warden;
    this.memory = memory;
    this.onDecision = onDecision;
    this.sensitivePaths = policy.sensitivePaths ?? DEFAULT_SENSITIVE_PATHS;
    this.deniedExecs = policy.deniedExecs ?? DEFAULT_DENIED_EXECS;
    this.allowedConnects = policy.allowedConnects ?? DEFAULT_ALLOWED_CONNECTS;
    this.denyEgressWhenTainted = policy.denyEgressWhenTainted ?? true;
    this.denySensitiveOpen = Boolean(policy.denySensitiveOpen ?? false);
    this.failClosed = policy.failClosed ?? true;
    this.armed = false;
    this.tainted = false;
    this.armedCell = null;
    this.bitboard = new TemporalBitboard();
    this.metrics = newMetrics();
    this.kwHostAllow = this.kw_host_allow.bind(this);
  }

  attach(instance) {
    this.memory = instance.exports.memory ?? this.memory;
    const armedGlobal = instance.exports.kw_warden_armed;
    if (armedGlobal) {
      const address = toIndex(armedGlobal.value);
      this.armedCell = new DataView(this.memory.buffer, address, 4);
      this.armedCell.setUint32(0, this.armed ? 1 : 0, true);
    }
    return this;
  }

  imports() {
    return { kw_host_allow: this.kwHostAllow };
  }

  arm(on = true) {
    this.armed = Boolean(on);
    if (this.armedCell) {this.armedCell.setUint32(0, this.armed ? 1 : 0, true);}
    return this.armed;
  }

  markTainted(reason = "untrusted_read") {
    if (!this.tainted) {
      this.tainted = true;
      this.metrics.taints += 1;
    }
    this.bitboard.step(EV_OPEN_UNTRUSTED);
    this.lastTaintReason = String(reason);
    return this.tainted;
  }

  reset() {
    this.tainted = false;
    this.lastTaintReason = null;
    this.metrics = newMetrics();
    this.bitboard.reset();
    if (typeof this.warden?.reset === "function") {this.warden.reset();}
    return this;
  }

  decide(op, subject) {
    if (op === KW_WARDEN_OP_OPENAT) {
      const sensitive = matchesAny(this.sensitivePaths, subject);
      if (sensitive) {
        const isUntrustedChat = /^\/mnt\/chat\/inbox(\/|$)/.test(subject);
        const isUntrustedMount = isUntrustedChat || /^\/mnt\/mcp\/(github|untrusted)(\/|$)/.test(subject);
        this.bitboard.step(isUntrustedMount ? EV_OPEN_UNTRUSTED : EV_OPEN_SENSITIVE);
        if (!this.tainted) {
          this.tainted = true;
          this.metrics.taints++;
        }
        if (isUntrustedChat) {
          this.lastTaintReason = "UNTRUSTED_CHAT";
        }
        if (this.denySensitiveOpen) {
          return { allow: false, reason: "policy:kpatch-secret-read", verdict: { action: "DENY" } };
        }
      }
      const verdict = this.warden.step("read_file", subject);
      return { allow: true, reason: sensitive ? "taint" : "ok", verdict };
    }
    if (op === KW_WARDEN_OP_EXECVE) {
      const deniedTool = matchesAny(this.deniedExecs, subject);
      const bb = this.bitboard.step(deniedTool ? EV_EXEC_DENIED : 0);
      const verdict = this.warden.step("exec", subject);
      if (deniedTool || !bb.allow) {return { allow: false, reason: "policy:exec", verdict };}
      if (verdict.blocked) {return { allow: false, reason: "warden", verdict };}
      return { allow: true, reason: "ok", verdict };
    }
    if (op === KW_WARDEN_OP_CONNECT) {
      const local = matchesAny(this.allowedConnects, subject);
      const bb = local ? { allow: true } : this.bitboard.step(EV_CONNECT_EXTERNAL);
      const verdict = this.warden.step("http_fetch", subject);
      if (!local && ((!bb.allow || this.tainted) && this.denyEgressWhenTainted)) {
        return { allow: false, reason: "policy:tainted-egress", verdict };
      }
      if (!local && verdict.blocked) {return { allow: false, reason: "warden", verdict };}
      return { allow: true, reason: local ? "local" : "ok", verdict };
    }
    return { allow: !this.failClosed, reason: "unknown-op", verdict: null };
  }

  subjectOf(op, ptr, len) {
    if (op === KW_WARDEN_OP_CONNECT) {return decodeSockaddr(readGuestBytes(this.memory, ptr, len));}
    return readGuestString(this.memory, ptr, len);
  }

  kw_host_allow(op, ptr, len) {
    const started = performance.now();
    const metrics = this.metrics;
    metrics.calls++;
    metrics.byOp[OP_NAMES[op] ?? "unknown"]++;
    if (!this.armed) {
      metrics.unarmedAllows++;
      return KW_WARDEN_ALLOW;
    }
    let decision;
    try {
      decision = this.decide(op, this.subjectOf(op, ptr, len));
    } catch (error) {
      metrics.errors++;
      decision = { allow: !this.failClosed, reason: `error:${error.message}`, verdict: null };
    }
    if (decision.allow) {metrics.allows++;}
    else {
      metrics.denies++;
      if (decision.reason.startsWith("policy")) {metrics.policyDenies++;}
      if (decision.reason === "warden") {metrics.wardenDenies++;}
    }
    metrics.lastDecisionNs = Math.round((performance.now() - started) * 1e6);
    if (this.onDecision) {this.onDecision({ op: OP_NAMES[op] ?? "unknown", ...decision });}
    return decision.allow ? KW_WARDEN_ALLOW : KW_WARDEN_DENY;
  }

  snapshot() {
    return {
      armed: this.armed,
      tainted: this.tainted,
      bitboard: this.bitboard.snapshot(),
      metrics: structuredClone(this.metrics),
    };
  }
}

export function createKwWardenHost(options) {
  return new KwWardenHost(options);
}
