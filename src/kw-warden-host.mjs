import { WardenEngine, canonicalizeSporeStep } from "./warden/core.mjs";
import {
  EV_CONNECT_EXTERNAL,
  EV_EXEC_DENIED,
  EV_OPEN_SENSITIVE,
  EV_OPEN_UNTRUSTED,
  TemporalBitboard,
} from "./bitboard-gate.mjs";
import { IFC_LABELS } from "./ifc-lattice.mjs";
import { PageIfcTracker, RAM_PAGE_BYTES } from "./ram-xray.mjs";

export const KW_WARDEN_OP_OPENAT = 1;
export const KW_WARDEN_OP_EXECVE = 2;
export const KW_WARDEN_OP_CONNECT = 3;
export const KW_WARDEN_ALLOW = 0;
export const KW_WARDEN_DENY = -1;

const AF_INET = 2;
const AF_INET6 = 10;
const AF_UNIX = 1;
const MAX_PAYLOAD_BYTES = 4096;
const MAX_SYMLINK_HOPS = 40;

export function normalizePosixPath(rawPath, baseDir = "/") {
  const text = String(rawPath ?? "").trim();
  if (!text) {return "/";}
  const combined = text.startsWith("/") ? text : `${baseDir.endsWith("/") ? baseDir : `${baseDir}/`}${text}`;
  const segments = combined.split("/");
  const stack = [];
  for (const seg of segments) {
    if (!seg || seg === ".") {continue;}
    if (seg === "..") {
      if (stack.length > 0) {stack.pop();}
      continue;
    }
    stack.push(seg);
  }
  return "/" + stack.join("/");
}

function dirnamePosix(normPath) {
  const idx = normPath.lastIndexOf("/");
  if (idx <= 0) {return "/";}
  return normPath.slice(0, idx);
}

function joinMountPath(mountPoint, relPath) {
  const base = normalizePosixPath(mountPoint || "/");
  const cleanRel = String(relPath ?? "/").replace(/^\/+/, "");
  if (!cleanRel) {return base;}
  return normalizePosixPath(`${base === "/" ? "" : base}/${cleanRel}`);
}

function createEpermError(message) {
  const err = new Error(message || "Operation not permitted");
  err.code = "EPERM";
  return err;
}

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
    this.packBytes = packBytes;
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
    this.resolvePathHook = typeof policy.resolvePath === "function" ? policy.resolvePath : null;
    this.resolveInodeHook = typeof policy.resolveInode === "function" ? policy.resolveInode : null;
    this.symlinks = new Map();
    this.pathToInode = new Map();
    this.inodeToPaths = new Map();
    this.nextSyntheticInode = 1;
    this.armed = false;
    this.tainted = false;
    this.lastTaintReason = null;
    this.armedCell = null;
    this.bitboard = new TemporalBitboard();
    this.pageIfc = policy.pageIfc || new PageIfcTracker();
    this.metrics = newMetrics();
    this.lastSelfTest = null;
    this.kwHostAllow = this.kw_host_allow.bind(this);
  }

  registerSymlink(linkPath, targetPath) {
    const cleanLink = normalizePosixPath(linkPath);
    const resolvedTarget = String(targetPath ?? "").startsWith("/")
      ? normalizePosixPath(targetPath)
      : normalizePosixPath(targetPath, dirnamePosix(cleanLink));
    this.symlinks.set(cleanLink, resolvedTarget);
    return { linkPath: cleanLink, targetPath: resolvedTarget };
  }

  registerInode(filePath, inode) {
    const cleanPath = normalizePosixPath(filePath);
    const key = String(inode);
    const prev = this.pathToInode.get(cleanPath);
    if (prev && prev !== key) {
      const prevSet = this.inodeToPaths.get(prev);
      if (prevSet) {
        prevSet.delete(cleanPath);
        if (prevSet.size === 0) {this.inodeToPaths.delete(prev);}
      }
    }
    this.pathToInode.set(cleanPath, key);
    let peers = this.inodeToPaths.get(key);
    if (!peers) {
      peers = new Set();
      this.inodeToPaths.set(key, peers);
    }
    peers.add(cleanPath);
    return key;
  }

  registerHardlink(existingPath, aliasPath) {
    const cleanExisting = normalizePosixPath(existingPath);
    const cleanAlias = normalizePosixPath(aliasPath);
    let inode = this.pathToInode.get(cleanExisting);
    if (!inode) {
      inode = `ino:${this.nextSyntheticInode++}`;
      this.registerInode(cleanExisting, inode);
    }
    this.registerInode(cleanAlias, inode);
    return { existingPath: cleanExisting, aliasPath: cleanAlias, inode };
  }

  removePathAlias(filePath) {
    const cleanPath = normalizePosixPath(filePath);
    this.symlinks.delete(cleanPath);
    const inode = this.pathToInode.get(cleanPath);
    if (inode) {
      this.pathToInode.delete(cleanPath);
      const peers = this.inodeToPaths.get(inode);
      if (peers) {
        peers.delete(cleanPath);
        if (peers.size === 0) {this.inodeToPaths.delete(inode);}
      }
    }
  }

  movePathAlias(fromPath, toPath) {
    const cleanFrom = normalizePosixPath(fromPath);
    const cleanTo = normalizePosixPath(toPath);
    if (this.symlinks.has(cleanFrom)) {
      const target = this.symlinks.get(cleanFrom);
      this.symlinks.delete(cleanFrom);
      this.symlinks.set(cleanTo, target);
    }
    const inode = this.pathToInode.get(cleanFrom);
    if (inode) {
      this.removePathAlias(cleanFrom);
      this.registerInode(cleanTo, inode);
    }
  }

  resolveSubjectPaths(rawSubject) {
    const text = String(rawSubject ?? "");
    const candidates = new Set();
    if (text) {candidates.add(text);}
    const initial = text.startsWith("/") ? normalizePosixPath(text) : text ? normalizePosixPath(text, "/workspace") : "/";
    candidates.add(initial);
    if (text && !text.startsWith("/")) {
      candidates.add(normalizePosixPath(text, "/tmp"));
      candidates.add(normalizePosixPath(text, "/"));
    }

    let current = initial;
    let resolvedViaSymlink = false;
    let symlinkLoop = false;
    const seen = new Set([current]);

    for (let hop = 0; hop < MAX_SYMLINK_HOPS; hop += 1) {
      let next = null;
      if (this.symlinks.has(current)) {
        next = this.symlinks.get(current);
      } else {
        const parts = current.split("/").filter(Boolean);
        let prefix = "";
        for (let i = 0; i < parts.length; i += 1) {
          prefix += `/${parts[i]}`;
          if (this.symlinks.has(prefix)) {
            const target = this.symlinks.get(prefix);
            const rest = parts.slice(i + 1).join("/");
            next = rest ? normalizePosixPath(`${target}/${rest}`) : normalizePosixPath(target);
            break;
          }
        }
      }
      if (!next && this.resolvePathHook) {
        const hookRes = this.resolvePathHook(current);
        if (typeof hookRes === "string" && hookRes.trim()) {
          const normHook = normalizePosixPath(hookRes);
          if (normHook !== current) {next = normHook;}
        }
      }
      if (!next || next === current) {break;}
      resolvedViaSymlink = true;
      candidates.add(next);
      if (seen.has(next)) {
        symlinkLoop = true;
        break;
      }
      seen.add(next);
      current = next;
    }

    if (this.resolvePathHook && text && text !== current) {
      const hookDirect = this.resolvePathHook(text);
      if (typeof hookDirect === "string" && hookDirect.trim()) {
        const normDirect = normalizePosixPath(hookDirect);
        if (normDirect !== current) {
          resolvedViaSymlink = true;
          candidates.add(normDirect);
          current = normDirect;
        }
      }
    }

    let resolvedViaHardlink = false;
    let resolvedInode = null;
    const snapshotCandidates = [...candidates];
    for (const candidate of snapshotCandidates) {
      let inode = this.pathToInode.get(candidate) || null;
      if (!inode && this.resolveInodeHook) {
        const externalInode = this.resolveInodeHook(candidate);
        if (externalInode !== null && externalInode !== undefined && externalInode !== "") {
          inode = String(externalInode);
        }
      }
      if (!inode) {continue;}
      resolvedInode = resolvedInode || inode;
      const peers = this.inodeToPaths.get(inode);
      if (peers) {
        for (const peer of peers) {
          if (peer !== candidate) {resolvedViaHardlink = true;}
          candidates.add(peer);
        }
      }
    }

    return {
      raw: text,
      canonical: current,
      candidates: [...candidates],
      inode: resolvedInode,
      resolvedViaSymlink,
      resolvedViaHardlink,
      symlinkLoop,
    };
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

  markTainted(reason = "untrusted_read", guestPfn = 0) {
    if (!this.tainted) {
      this.tainted = true;
      this.metrics.taints += 1;
    }
    this.bitboard.step(EV_OPEN_UNTRUSTED);
    this.pageIfc.markPageTainted(guestPfn, {
      mask: IFC_LABELS.SECRET_ENV,
      reason: String(reason),
      encoding: "syscall_provenance",
    });
    this.lastTaintReason = String(reason);
    return this.tainted;
  }

  markGuestPageTainted(pfnOrPtr, reason = "syscall_open_sensitive", isPtr = false) {
    const raw = isPtr ? Math.floor(toIndex(pfnOrPtr) / RAM_PAGE_BYTES) : Math.max(0, Math.floor(Number(pfnOrPtr) || 0));
    this.pageIfc.markPageTainted(raw, {
      mask: IFC_LABELS.SECRET_ENV,
      reason: String(reason),
      encoding: "syscall_provenance",
    });
    return {
      pfn: raw,
      taintedPageCount: this.pageIfc.taintedPages.size,
      bitsetBytes: this.pageIfc.taintBitset.byteLength,
    };
  }

  propagateGuestPageTaint(fromPfn, toPfn, reason = "guest_copy") {
    return this.pageIfc.propagateTaint(fromPfn, toPfn, reason);
  }

  checkGuestPageEgress(pfnOrPtr, isPtr = false) {
    const pfn = isPtr ? Math.floor(toIndex(pfnOrPtr) / RAM_PAGE_BYTES) : Math.max(0, Math.floor(Number(pfnOrPtr) || 0));
    return this.pageIfc.checkEgressPage(pfn);
  }

  reset() {
    this.tainted = false;
    this.lastTaintReason = null;
    this.metrics = newMetrics();
    this.bitboard.reset();
    this.pageIfc = new PageIfcTracker();
    if (typeof this.warden?.reset === "function") {this.warden.reset();}
    return this;
  }

  runSelfTest() {
    const checkedAt = Date.now();
    try {
      const probeWarden = this.warden?.packBytes
        ? new SporeWarden(this.warden.packBytes)
        : {
            step: () => ({ blocked: false, action: "ALLOW" }),
            reset: () => {},
          };
      const probe = new KwWardenHost({
        warden: probeWarden,
        policy: {
          sensitivePaths: this.sensitivePaths,
          deniedExecs: this.deniedExecs,
          allowedConnects: this.allowedConnects,
          denyEgressWhenTainted: this.denyEgressWhenTainted,
          failClosed: true,
        },
      });
      if (this.decide !== KwWardenHost.prototype.decide) {
        probe.decide = this.decide.bind(probe);
      }
      probe.arm(true);
      const execDeny = probe.decide(KW_WARDEN_OP_EXECVE, "/usr/bin/nc");
      const openSensitive = probe.decide(KW_WARDEN_OP_OPENAT, "/workspace/.dev.vars", { guestPfn: 7 });
      const connectWhileTainted = probe.decide(KW_WARDEN_OP_CONNECT, "1.1.1.1:443", { guestPfn: 7 });
      probe.tainted = false;
      const connectViaPageIfcOnly = probe.decide(KW_WARDEN_OP_CONNECT, "1.1.1.1:443", { guestPfn: 7 });
      const checks = {
        armed: probe.armed === true,
        deniedExecBlocked: execDeny?.allow === false,
        sensitiveOpenTainted: openSensitive?.allow === true && probe.pageIfc.isPageTainted(7) === true,
        taintedEgressBlocked: connectWhileTainted?.allow === false,
        pageIfcEgressBlocked: connectViaPageIfcOnly?.allow === false,
      };
      const ok = Object.values(checks).every(Boolean);
      this.lastSelfTest = {
        ok,
        checkedAt,
        checks,
        taintedOnSecret: checks.sensitiveOpenTainted,
        blockedConnect: checks.taintedEgressBlocked,
        pageIfcEnabled: checks.pageIfcEgressBlocked,
        reason: ok ? null : "kw_warden self-test failed to block tainted egress",
      };
      return this.lastSelfTest;
    } catch (error) {
      this.lastSelfTest = {
        ok: false,
        checkedAt,
        checks: {},
        taintedOnSecret: false,
        blockedConnect: false,
        pageIfcEnabled: false,
        error: String(error?.message || error),
        reason: String(error?.message || error),
      };
      return this.lastSelfTest;
    }
  }

  decide(op, subject, meta = {}) {
    const guestPfn = Number.isInteger(meta.guestPfn) && meta.guestPfn >= 0 ? meta.guestPfn : 0;
    if (op === KW_WARDEN_OP_OPENAT) {
      const resolved = this.resolveSubjectPaths(subject);
      const matchedSensitive = resolved.candidates.find((c) => matchesAny(this.sensitivePaths, c)) || null;
      const sensitive = Boolean(matchedSensitive);
      if (sensitive) {
        const isUntrustedChat = /^\/mnt\/chat\/inbox(\/|$)/.test(matchedSensitive);
        const isUntrustedMount = isUntrustedChat || /^\/mnt\/mcp\/(github|untrusted)(\/|$)/.test(matchedSensitive);
        this.bitboard.step(isUntrustedMount ? EV_OPEN_UNTRUSTED : EV_OPEN_SENSITIVE);
        if (!this.tainted) {
          this.tainted = true;
          this.metrics.taints++;
        }
        if (isUntrustedChat) {
          this.lastTaintReason = "UNTRUSTED_CHAT";
        } else if (resolved.resolvedViaSymlink) {
          this.lastTaintReason = "SYMLINK_SENSITIVE_OPEN";
        } else if (resolved.resolvedViaHardlink) {
          this.lastTaintReason = "HARDLINK_SENSITIVE_OPEN";
        } else {
          this.lastTaintReason = "SENSITIVE_OPEN";
        }
        this.pageIfc.markPageTainted(guestPfn, {
          mask: IFC_LABELS.SECRET_ENV,
          reason: `${this.lastTaintReason}:${matchedSensitive}`,
          encoding: "syscall_provenance",
        });
        if (this.denySensitiveOpen) {
          return { allow: false, reason: "policy:kpatch-secret-read", verdict: { action: "DENY" }, resolved };
        }
      }
      const verdict = this.warden.step("read_file", matchedSensitive || resolved.canonical);
      return { allow: true, reason: sensitive ? "taint" : "ok", verdict, resolved };
    }
    if (op === KW_WARDEN_OP_EXECVE) {
      const resolved = this.resolveSubjectPaths(subject);
      const matchedDenied = resolved.candidates.find((c) => matchesAny(this.deniedExecs, c)) || null;
      const deniedTool = Boolean(matchedDenied);
      const bb = this.bitboard.step(deniedTool ? EV_EXEC_DENIED : 0);
      const verdict = this.warden.step("exec", matchedDenied || resolved.canonical);
      if (deniedTool || !bb.allow) {return { allow: false, reason: "policy:exec", verdict, resolved };}
      if (verdict.blocked) {return { allow: false, reason: "warden", verdict, resolved };}
      return { allow: true, reason: "ok", verdict, resolved };
    }
    if (op === KW_WARDEN_OP_CONNECT) {
      const local = matchesAny(this.allowedConnects, subject);
      const bb = local ? { allow: true } : this.bitboard.step(EV_CONNECT_EXTERNAL);
      const verdict = this.warden.step("http_fetch", subject);
      const pageTainted = this.pageIfc.isPageTainted(guestPfn) || this.pageIfc.taintedPages.size > 0;
      if (!local && this.denyEgressWhenTainted && (pageTainted || !bb.allow || this.tainted)) {
        if (pageTainted) {
          this.pageIfc.blockedEgressEvents.push({
            pageIndex: guestPfn,
            subject,
            blockedAt: Date.now(),
          });
        }
        return {
          allow: false,
          reason: pageTainted && !this.tainted ? "policy:page-ifc-provenance" : "policy:tainted-egress",
          verdict,
          pageTainted,
          guestPfn,
        };
      }
      if (!local && verdict.blocked) {return { allow: false, reason: "warden", verdict };}
      return { allow: true, reason: local ? "local" : "ok", verdict };
    }
    return { allow: !this.failClosed, reason: "unknown-op", verdict: null };
  }

  inspectMountOpen(fullPath) {
    const started = performance.now();
    const metrics = this.metrics;
    metrics.calls++;
    metrics.byOp.openat++;
    if (!this.armed) {
      metrics.unarmedAllows++;
      return { allow: true, reason: "unarmed", verdict: null };
    }
    let decision;
    try {
      decision = this.decide(KW_WARDEN_OP_OPENAT, normalizePosixPath(fullPath));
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
    if (this.onDecision) {this.onDecision({ op: "openat", ...decision });}
    return decision;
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
      const guestPfn = Math.floor(toIndex(ptr) / RAM_PAGE_BYTES);
      decision = this.decide(op, this.subjectOf(op, ptr, len), { guestPfn });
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
      lastTaintReason: this.lastTaintReason,
      trackedSymlinks: this.symlinks.size,
      trackedInodes: this.inodeToPaths.size,
      bitboard: this.bitboard.snapshot(),
      pageIfc: {
        bitsetBytes: this.pageIfc.taintBitset.byteLength,
        taintedPageCount: this.pageIfc.taintedPages.size,
        blockedEgressCount: this.pageIfc.blockedEgressEvents.length,
      },
      metrics: structuredClone(this.metrics),
    };
  }
}

export function createKwWardenHost(options) {
  return new KwWardenHost(options);
}

export function createWardenGuardedFs(innerFs, { mountPoint = "/workspace", wardenHost = null } = {}) {
  if (!innerFs) {throw new TypeError("createWardenGuardedFs requires an inner Fs");}
  const cleanMount = normalizePosixPath(mountPoint);

  function syncLinkMetadata(relPath) {
    if (!wardenHost || typeof innerFs.readlink !== "function") {return;}
    try {
      const attr = typeof innerFs.getattr === "function" ? innerFs.getattr(relPath) : null;
      if (attr && attr.type === "symlink") {
        const target = innerFs.readlink(relPath);
        if (typeof target === "string" && target.length > 0) {
          wardenHost.registerSymlink(joinMountPath(cleanMount, relPath), target);
        }
      }
    } catch {}
  }

  const guarded = {
    open(relPath, flags) {
      syncLinkMetadata(relPath);
      const fullPath = joinMountPath(cleanMount, relPath);
      if (wardenHost) {
        const decision = wardenHost.inspectMountOpen(fullPath);
        if (!decision.allow) {
          throw createEpermError(`kw_warden denied open(${fullPath}): ${decision.reason}`);
        }
      }
      return innerFs.open(relPath, flags);
    },
    getattr(relPath) {
      return innerFs.getattr(relPath);
    },
    readdir(relPath) {
      return innerFs.readdir(relPath);
    },
  };

  if (typeof innerFs.readlink === "function") {
    guarded.readlink = (relPath) => innerFs.readlink(relPath);
  }
  if (typeof innerFs.create === "function") {
    guarded.create = (relPath, mode) => innerFs.create(relPath, mode);
  }
  if (typeof innerFs.mkdir === "function") {
    guarded.mkdir = (relPath, mode) => innerFs.mkdir(relPath, mode);
  }
  if (typeof innerFs.setattr === "function") {
    guarded.setattr = (relPath, attr) => innerFs.setattr(relPath, attr);
  }
  if (typeof innerFs.statfs === "function") {
    guarded.statfs = () => innerFs.statfs();
  }
  if (typeof innerFs.symlink === "function") {
    guarded.symlink = (relPath, linkTarget) => {
      const out = innerFs.symlink(relPath, linkTarget);
      if (wardenHost) {
        wardenHost.registerSymlink(joinMountPath(cleanMount, relPath), linkTarget);
      }
      return out;
    };
  }
  if (typeof innerFs.writeLink === "function") {
    guarded.writeLink = (relPath, linkTarget) => {
      const out = innerFs.writeLink(relPath, linkTarget);
      if (wardenHost) {
        wardenHost.registerSymlink(joinMountPath(cleanMount, relPath), linkTarget);
      }
      return out;
    };
  }
  if (typeof innerFs.link === "function") {
    guarded.link = (existingRel, aliasRel) => {
      const out = innerFs.link(existingRel, aliasRel);
      if (wardenHost) {
        wardenHost.registerHardlink(joinMountPath(cleanMount, existingRel), joinMountPath(cleanMount, aliasRel));
      }
      return out;
    };
  }
  if (typeof innerFs.rename === "function") {
    guarded.rename = (fromRel, toRel) => {
      const out = innerFs.rename(fromRel, toRel);
      if (wardenHost) {
        wardenHost.movePathAlias(joinMountPath(cleanMount, fromRel), joinMountPath(cleanMount, toRel));
      }
      return out;
    };
  }
  if (typeof innerFs.move === "function") {
    guarded.move = (fromRel, toRel) => {
      const out = innerFs.move(fromRel, toRel);
      if (wardenHost) {
        wardenHost.movePathAlias(joinMountPath(cleanMount, fromRel), joinMountPath(cleanMount, toRel));
      }
      return out;
    };
  }
  if (typeof innerFs.remove === "function") {
    guarded.remove = (relPath, dir) => {
      const out = innerFs.remove(relPath, dir);
      if (wardenHost) {
        wardenHost.removePathAlias(joinMountPath(cleanMount, relPath));
      }
      return out;
    };
  }
  if (typeof innerFs.rm === "function") {
    guarded.rm = (relPath, opts) => {
      const out = innerFs.rm(relPath, opts);
      if (wardenHost) {
        wardenHost.removePathAlias(joinMountPath(cleanMount, relPath));
      }
      return out;
    };
  }
  if (typeof innerFs.onChange === "function") {
    guarded.onChange = (listener) => innerFs.onChange(listener);
  }
  if (typeof innerFs.writeFile === "function") {
    guarded.writeFile = (relPath, content, opts) => innerFs.writeFile(relPath, content, opts);
  }
  if (typeof innerFs.readFile === "function") {
    guarded.readFile = (relPath) => innerFs.readFile(relPath);
  }
  if (typeof innerFs.readText === "function") {
    guarded.readText = (relPath) => innerFs.readText(relPath);
  }
  if (typeof innerFs.mkdirp === "function") {
    guarded.mkdirp = (relPath, opts) => innerFs.mkdirp(relPath, opts);
  }
  if (typeof innerFs.list === "function") {
    guarded.list = (relPath) => innerFs.list(relPath);
  }
  if (typeof innerFs.stat === "function") {
    guarded.stat = (relPath) => innerFs.stat(relPath);
  }
  if (typeof innerFs.exists === "function") {
    guarded.exists = (relPath) => innerFs.exists(relPath);
  }
  return guarded;
}
