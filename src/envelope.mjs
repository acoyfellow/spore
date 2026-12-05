export const ENVELOPE_VERSION = 1;

const SENSITIVE_PATH_RE = /(?:^|\/)(?:\.env(?:\.|$)|\.dev\.vars$|id_ed25519$|id_rsa$|passwd$|shadow$|default\.toml$|credentials)/i;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const DYNAMIC_SEGMENT_RE = /(?:[0-9a-f]{12,}|\d{6,}|^tmp[._-]?[A-Za-z0-9]{4,}$|^\.?[A-Za-z0-9]*[._-][A-Za-z0-9]{6,}\.tmp$)/i;
const EPHEMERAL_ROOTS = ["/tmp/", "/var/tmp/", "/run/user/"];

export function createEnvelope(name = "default") {
  return {
    version: ENVELOPE_VERSION,
    name: String(name),
    mode: "observe",
    sampleCount: 0,
    execs: [],
    files: [],
    network: [],
    fingerprint: null,
    lockedAt: null,
  };
}

export function isSensitivePath(path) {
  return SENSITIVE_PATH_RE.test(String(path || ""));
}

export function normalizeFilePath(path) {
  const raw = String(path || "");
  if (!raw) {return null;}
  if (isSensitivePath(raw)) {return raw;}
  for (const root of EPHEMERAL_ROOTS) {
    if (raw.startsWith(root) && raw.length > root.length) {return `${root}*`;}
  }
  const segments = raw.split("/").map((segment) =>
    UUID_RE.test(segment) || DYNAMIC_SEGMENT_RE.test(segment) ? "*" : segment,
  );
  return segments.join("/");
}

export function execIdentity(exec) {
  return String(exec?.path || exec?.comm || "");
}

export function networkIdentity(attempt) {
  if (attempt?.target) {return String(attempt.target);}
  return `${attempt?.family || "AF_UNKNOWN"}:*`;
}

function patternToRegExp(pattern) {
  const escaped = pattern.replaceAll(/[.+?^${}()|[\]\\]/g, String.raw`\$&`);
  if (EPHEMERAL_ROOTS.some((root) => pattern === `${root}*`)) {
    return new RegExp(`^${escaped.replace(/\*$/, ".+")}$`);
  }
  return new RegExp(`^${escaped.replaceAll('*', "[^/]+")}$`);
}

export function fileMatchesAllowlist(path, patterns) {
  const raw = String(path || "");
  if (isSensitivePath(raw)) {return patterns.includes(raw);}
  return patterns.some((pattern) => pattern === raw || (pattern.includes("*") && patternToRegExp(pattern).test(raw)));
}

function mergeSorted(existing, additions) {
  return [...new Set([...existing, ...additions.filter(Boolean)])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function receiptExecs(receipt) {
  return (receipt?.execs || []).map(execIdentity).filter(Boolean);
}

function receiptFiles(receipt) {
  return (receipt?.files || []).map((file) => String(file?.path || "")).filter(Boolean);
}

function receiptNetwork(receipt) {
  return (receipt?.networkAttempts || []).map(networkIdentity);
}

export function observeKernelReceipt(envelope, receipt) {
  const base = envelope || createEnvelope();
  if (base.mode === "enforced") {return { ...base };}
  return {
    ...base,
    sampleCount: base.sampleCount + 1,
    execs: mergeSorted(base.execs, receiptExecs(receipt)),
    files: mergeSorted(base.files, receiptFiles(receipt).map(normalizeFilePath)),
    network: mergeSorted(base.network, receiptNetwork(receipt)),
  };
}

function canonicalPolicy(envelope) {
  return JSON.stringify({
    version: envelope.version,
    name: envelope.name,
    execs: [...envelope.execs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    files: [...envelope.files].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    network: [...envelope.network].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
  });
}

async function sha256Hex(text) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function fingerprintEnvelope(envelope) {
  return sha256Hex(canonicalPolicy(envelope));
}

export async function lockEnvelope(envelope, options = {}) {
  const minSamples = Number(options.minSamples ?? 1);
  if (envelope.sampleCount < minSamples) {
    throw new Error(`envelope needs ${minSamples} samples before lock, has ${envelope.sampleCount}`);
  }
  const locked = {
    ...envelope,
    mode: "enforced",
    execs: mergeSorted(envelope.execs, options.extraExecs || []),
    files: mergeSorted(envelope.files, options.extraFiles || []),
    network: mergeSorted(envelope.network, options.extraNetwork || []),
    lockedAt: options.now ?? new Date().toISOString(),
  };
  locked.fingerprint = await fingerprintEnvelope(locked);
  return Object.freeze({
    ...locked,
    execs: Object.freeze(locked.execs),
    files: Object.freeze(locked.files),
    network: Object.freeze(locked.network),
  });
}

export function findViolations(envelope, receipt) {
  const violations = [];
  for (const exec of new Set(receiptExecs(receipt))) {
    if (!envelope.execs.includes(exec)) {
      violations.push({ kind: "exec", value: exec, reason: "exec_not_in_envelope" });
    }
  }
  for (const path of new Set(receiptFiles(receipt))) {
    if (!fileMatchesAllowlist(path, envelope.files)) {
      const reason = isSensitivePath(path) ? "sensitive_file_not_in_envelope" : "file_not_in_envelope";
      violations.push({ kind: "file", value: path, reason });
    }
  }
  for (const endpoint of new Set(receiptNetwork(receipt))) {
    if (!envelope.network.includes(endpoint)) {
      violations.push({ kind: "network", value: endpoint, reason: "network_not_in_envelope" });
    }
  }
  return violations;
}

export function enforceKernelReceipt(envelope, receipt) {
  if (envelope.mode !== "enforced") {
    return {
      allowed: true,
      mode: "observe",
      violations: [],
      envelope: observeKernelReceipt(envelope, receipt),
    };
  }
  const violations = findViolations(envelope, receipt);
  return { allowed: violations.length === 0, mode: "enforced", violations, envelope };
}

export function serializeEnvelope(envelope) {
  return JSON.stringify({
    version: envelope.version,
    name: envelope.name,
    mode: envelope.mode,
    sampleCount: envelope.sampleCount,
    execs: [...envelope.execs],
    files: [...envelope.files],
    network: [...envelope.network],
    fingerprint: envelope.fingerprint,
    lockedAt: envelope.lockedAt,
  });
}

export function deserializeEnvelope(text) {
  const data = typeof text === "string" ? JSON.parse(text) : text;
  if (!data || data.version !== ENVELOPE_VERSION) {
    throw new Error(`unsupported envelope version: ${data?.version}`);
  }
  if (data.mode !== "observe" && data.mode !== "enforced") {
    throw new Error(`invalid envelope mode: ${data.mode}`);
  }
  return {
    ...createEnvelope(data.name),
    mode: data.mode,
    sampleCount: Number(data.sampleCount) || 0,
    execs: [...(data.execs || [])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    files: [...(data.files || [])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    network: [...(data.network || [])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    fingerprint: data.fingerprint ?? null,
    lockedAt: data.lockedAt ?? null,
  };
}

export class EnvelopeStore {
  constructor(sql = null) {
    this.sql = sql;
    this.memory = new Map();
    if (this.sql) {
      this.sql.exec(
        "CREATE TABLE IF NOT EXISTS syscall_envelopes (name TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at TEXT NOT NULL)",
      );
    }
  }

  load(name) {
    if (!this.sql) {
      const body = this.memory.get(name);
      return body ? deserializeEnvelope(body) : createEnvelope(name);
    }
    const row = [...this.sql.exec("SELECT body FROM syscall_envelopes WHERE name = ?", name)][0];
    return row ? deserializeEnvelope(row.body) : createEnvelope(name);
  }

  save(name, envelope) {
    const body = serializeEnvelope({ ...envelope, name });
    if (!this.sql) {
      this.memory.set(name, body);
      return;
    }
    this.sql.exec(
      "INSERT INTO syscall_envelopes (name, body, updated_at) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at",
      name,
      body,
      new Date().toISOString(),
    );
  }

  list() {
    if (!this.sql) {return [...this.memory.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));}
    return [...this.sql.exec("SELECT name FROM syscall_envelopes ORDER BY name ASC")].map((row) => row.name);
  }

  reset(name) {
    if (!this.sql) {
      this.memory.delete(name);
      return;
    }
    this.sql.exec("DELETE FROM syscall_envelopes WHERE name = ?", name);
  }
}
