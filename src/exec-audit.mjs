export function normalizeExecCapabilities(raw) {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const net = raw.net === undefined ? true : Boolean(raw.net);
  const rawFs = typeof raw.fs === "string" ? raw.fs.trim().toLowerCase() : "rw";
  const fs = rawFs === "ro" || rawFs === "readonly" || rawFs === "read-only" ? "ro" : "rw";
  const maxTimeoutMs =
    typeof raw.maxTimeoutMs === "number" && Number.isFinite(raw.maxTimeoutMs) && raw.maxTimeoutMs > 0
      ? Math.min(30_000, Math.max(250, Math.round(raw.maxTimeoutMs)))
      : null;
  return { net, fs, maxTimeoutMs };
}

export function buildExecAuditReceipt({
  capabilities = null,
  strace = false,
  kernel = null,
  kwDenies = [],
  diff = null,
  shadow = false,
  execMs = 0,
  exitCode = 0,
} = {}) {
  const capSpec = normalizeExecCapabilities(capabilities);
  if (!capSpec && !strace) {
    return null;
  }
  const syscalls = kernel?.syscalls || { total: 0, unique: 0, top: [] };
  const execs = Array.isArray(kernel?.execs) ? kernel.execs : [];
  const files = Array.isArray(kernel?.files) ? kernel.files : [];
  const sockets = Array.isArray(kernel?.sockets) ? kernel.sockets : [];
  const networkAttempts = Array.isArray(kernel?.networkAttempts) ? kernel.networkAttempts : [];
  const denies = Array.isArray(kwDenies) ? kwDenies : [];

  const violations = [];
  if (capSpec && capSpec.net === false) {
    if (networkAttempts.length > 0 || sockets.length > 0) {
      violations.push({
        capability: "net",
        code: "CAP_NET_DENIED",
        detail: `Network activity detected under net=false (${networkAttempts.length} attempts, ${sockets.length} sockets)`,
      });
    }
  }
  const writeCount =
    (Array.isArray(diff?.added) ? diff.added.length : 0) +
    (Array.isArray(diff?.modified) ? diff.modified.length : 0) +
    (Array.isArray(diff?.deleted) ? diff.deleted.length : 0);
  if (capSpec && capSpec.fs === "ro" && writeCount > 0) {
    violations.push({
      capability: "fs",
      code: "CAP_FS_RO_VIOLATION",
      detail: `Workspace mutation attempted under fs=ro (${writeCount} path(s), rolled back)`,
    });
  }

  return {
    capabilities: capSpec
      ? {
          enforced: true,
          net: capSpec.net,
          fs: capSpec.fs,
          maxTimeoutMs: capSpec.maxTimeoutMs,
          shadowEnforced: capSpec.fs === "ro" ? true : Boolean(shadow),
          violations,
          blocked: violations.length > 0,
        }
      : {
          enforced: false,
          net: true,
          fs: shadow ? "ro" : "rw",
          maxTimeoutMs: null,
          shadowEnforced: Boolean(shadow),
          violations: [],
          blocked: false,
        },
    strace: {
      enabled: Boolean(strace || capSpec),
      source: "kwtel-v2",
      armed: Boolean(kernel?.armed),
      records: Number(kernel?.records || 0),
      syscallsTotal: Number(syscalls.total || 0),
      syscallsUnique: Number(syscalls.unique || 0),
      topSyscalls: Array.isArray(syscalls.top) ? syscalls.top.slice(0, 12) : [],
      execs: execs.slice(0, 24),
      files: files.slice(0, 32),
      sockets: sockets.slice(0, 16),
      networkAttempts: networkAttempts.slice(0, 16),
      kwDenies: denies.slice(0, 16),
      execMs: Number(execMs || 0),
      exitCode: Number(exitCode ?? 0),
    },
  };
}
