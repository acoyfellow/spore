import { canonicalJsonString, sha256Hex } from "./core/primitives.mjs";

const ENC = new TextEncoder();

export const CREW_TOKEN_PREFIX = "spk_";

export const CREW_ROLES = Object.freeze(["builder", "reviewer", "redteam", "scout", "seat"]);

export const VERDICT_DECISIONS = Object.freeze(["AGREE", "REJECT", "CONCERN", "EVIDENCE"]);

export const ROLE_DEFAULT_TOOLS = Object.freeze({
  builder: Object.freeze(["read", "exec", "write", "append_log", "record_verdict", "git_read", "git_push"]),
  reviewer: Object.freeze(["read", "append_log", "record_verdict", "git_read"]),
  redteam: Object.freeze(["read", "append_log", "git_read"]),
  scout: Object.freeze(["read", "append_log", "git_read"]),
  seat: Object.freeze(["read", "submit_evidence", "append_log", "git_read"]),
});

const MERGE_VOTING_ROLES = new Set(["builder", "reviewer"]);

function toBase64Url(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  for (let i = 0; i < arr.length; i += 1) {
    bin += String.fromCharCode(arr[i]);
  }
  return btoa(bin).split("+").join("-").split(String.fromCharCode(47)).join("_").replace(/=+$/, "");
}

function fromBase64Url(str) {
  const slash = String.fromCharCode(47);
  const clean = String(str || "").split("-").join("+").split("_").join(slash);
  const pad = clean.length % 4 === 0 ? "" : "=".repeat(4 - (clean.length % 4));
  const bin = atob(clean + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function randomBase64Url(byteLen = 24) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export function normalizeAgentHandle(raw) {
  const clean = String(raw || "")
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9._-]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, 32);
  if (clean.length < 2) {return "";}
  return clean;
}

export function normalizeRole(raw) {
  const role = String(raw || "").trim().toLowerCase();
  return CREW_ROLES.includes(role) ? role : "";
}

export function normalizeFullSha(raw) {
  const sha = String(raw || "").trim().toLowerCase();
  return /^[0-9a-f]{7,64}$/.test(sha) ? sha : "";
}

export function isCrewBearerToken(raw) {
  return String(raw || "").trim().startsWith(CREW_TOKEN_PREFIX);
}

export function normalizeBoxPatternList(raw) {
  if (!Array.isArray(raw)) {return [];}
  const out = [];
  for (const item of raw) {
    const clean = String(item || "").trim().toLowerCase();
    if (!clean) {continue;}
    if (clean === "*" || /^[a-z0-9._-]+(\*)?$/.test(clean)) {
      if (!out.includes(clean)) {out.push(clean);}
    }
  }
  return out;
}

export function normalizeToolList(raw, role) {
  const roleDefaults = ROLE_DEFAULT_TOOLS[role] || [];
  if (!Array.isArray(raw) || raw.length === 0) {
    return [...roleDefaults];
  }
  const allowedSet = new Set(roleDefaults);
  const out = [];
  for (const item of raw) {
    const t = String(item || "").trim().toLowerCase();
    if (t && allowedSet.has(t) && !out.includes(t)) {
      out.push(t);
    }
  }
  return out;
}

export function normalizeScopedPath(raw) {
  const value = String(raw || "").trim().replaceAll("\\", String.fromCharCode(47));
  if (!value || value.includes("\0")) {return "";}
  const trimmed = value.replace(/^(\.\/)+/, "").replace(/^\/+/, "").replace(/\/+$/, "").replace(/\/+/g, String.fromCharCode(47));
  if (!trimmed) {return "";}
  const parts = trimmed.split(String.fromCharCode(47));
  if (parts.some((seg) => seg === "..")) {return null;}
  return trimmed;
}

export function normalizePathPatternList(raw) {
  if (!Array.isArray(raw)) {return [];}
  const out = [];
  for (const item of raw) {
    const clean = normalizeScopedPath(item);
    if (clean && !out.includes(clean)) {out.push(clean);}
  }
  return out;
}

function globToRegExp(pattern) {
  const slash = String.fromCharCode(47);
  let out = "^";
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === "*" && pattern[i + 1] === "*") {
      if (pattern[i + 2] === slash) {
        out += "(?:.*" + slash + ")?";
        i += 2;
      } else {
        out += ".*";
        i += 1;
      }
    } else if (ch === "*") {
      out += "[^" + slash + "]*";
    } else if (ch === "?") {
      out += "[^" + slash + "]";
    } else if (/[.+^$()|[\]{}\\]/.test(ch)) {
      out += "\\" + ch;
    } else {
      out += ch;
    }
  }
  return new RegExp(out + "$");
}

export function matchPathGlob(pattern, rawPath) {
  const cleanPattern = normalizeScopedPath(pattern);
  const cleanPath = normalizeScopedPath(rawPath);
  if (!cleanPattern || !cleanPath) {return false;}
  return globToRegExp(cleanPattern).test(cleanPath);
}

export function evaluatePathScope({ path = "", paths = [], allowPaths = [], denyPaths = [] } = {}) {
  const list = [];
  if (typeof path === "string" && path.trim()) {list.push(path);}
  if (Array.isArray(paths)) {
    for (const item of paths) {
      if (typeof item === "string" && item.trim()) {list.push(item);}
    }
  }
  if (list.length === 0) {return { allow: true, status: 200, code: "OK" };}
  const allow = normalizePathPatternList(allowPaths);
  const deny = normalizePathPatternList(denyPaths);
  for (const raw of list) {
    const normalized = normalizeScopedPath(raw);
    if (normalized === null) {
      return {
        allow: false,
        status: 403,
        code: "FORBIDDEN_PATH_SCOPE",
        path: String(raw),
        error: `Path '${raw}' is outside allowed scope.`,
      };
    }
    if (!normalized) {continue;}
    if (deny.some((pattern) => matchPathGlob(pattern, normalized))) {
      return {
        allow: false,
        status: 403,
        code: "FORBIDDEN_PATH_SCOPE",
        path: normalized,
        error: `Path '${normalized}' is denied by passport scope.`,
      };
    }
    if (allow.length > 0 && !allow.some((pattern) => matchPathGlob(pattern, normalized))) {
      return {
        allow: false,
        status: 403,
        code: "FORBIDDEN_PATH_SCOPE",
        path: normalized,
        error: `Path '${normalized}' is outside passport allowPaths.`,
      };
    }
  }
  return { allow: true, status: 200, code: "OK" };
}

export function matchBoxPattern(pattern, boxName) {
  const p = String(pattern || "").trim().toLowerCase();
  const b = String(boxName || "").trim().toLowerCase();
  if (!p || !b) {return false;}
  if (p === "*") {return true;}
  if (p.endsWith("*")) {
    return b.startsWith(p.slice(0, -1));
  }
  return p === b;
}

export const PROTECTED_GIT_REFS = Object.freeze(["refs/heads/main", "refs/heads/master"]);

export function canAdministerCrew(identity) {
  return Boolean(
    identity?.authenticated &&
      identity?.authMode !== "crew-passport" &&
      identity?.user?.email &&
      identity?.user?.isAdmin === true
  );
}

export function evaluateCrewBoxOwnership({ agent, manageAllowed = false, isAnonScratch = false } = {}) {
  if (!agent) {
    return { allow: false, status: 401, code: "AUTH_REQUIRED", error: "Authentication required." };
  }
  if (manageAllowed || isAnonScratch) {
    return { allow: true, status: 200, code: "OK" };
  }
  return {
    allow: false,
    status: 403,
    code: "FORBIDDEN_DELEGATOR_NOT_OWNER",
    error: `${agent.displayName || agent.handle || "Agent"} was delegated by someone who cannot manage this box.`,
  };
}

export function evaluateCrewGitPush({ refUpdates = [], requireRefs = false } = {}) {
  if (requireRefs && refUpdates.length === 0) {
    return {
      allow: false,
      status: 400,
      code: "CREW_PUSH_REFS_REQUIRED",
      error: "Crew push must name at least one ref update.",
    };
  }
  const blocked = refUpdates.map((u) => String(u?.ref || "")).filter((ref) => PROTECTED_GIT_REFS.includes(ref));
  if (blocked.length > 0) {
    return {
      allow: false,
      status: 403,
      code: "FORBIDDEN_CREW_PUSH_TO_MAIN",
      error: `Crew passports cannot update ${blocked.join(", ")}; push a feature branch instead.`,
    };
  }
  return { allow: true, status: 200, code: "OK" };
}

export function buildVerdictSigningPayload({
  agentId,
  box,
  fullSha,
  decision,
  receiptHash,
  nonce,
}) {
  return canonicalJsonString({
    v: 1,
    kind: "spore.verdict",
    agentId: String(agentId || "").trim(),
    box: String(box || "").trim().toLowerCase(),
    fullSha: String(fullSha || "").trim().toLowerCase(),
    decision: String(decision || "").trim().toUpperCase(),
    receiptHash: String(receiptHash || "").trim(),
    nonce: String(nonce || "").trim(),
  });
}

export async function generateAgentEd25519KeyPair() {
  const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const publicKeyJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const privateKeyJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return {
    publicKey: pair.publicKey,
    privateKey: pair.privateKey,
    publicKeyJwk,
    privateKeyJwk,
    keyId: String(publicKeyJwk.x || "").slice(0, 16),
  };
}

export async function signAgentEd25519Payload(privateKeyOrJwk, payloadStr) {
  const key =
    privateKeyOrJwk && typeof privateKeyOrJwk === "object" && "kty" in privateKeyOrJwk
      ? await crypto.subtle.importKey("jwk", privateKeyOrJwk, { name: "Ed25519" }, false, ["sign"])
      : privateKeyOrJwk;
  const sig = await crypto.subtle.sign("Ed25519", key, ENC.encode(String(payloadStr || "")));
  return toBase64Url(new Uint8Array(sig));
}

export async function verifyAgentEd25519Signature(publicKeyJwk, payloadStr, signatureB64Url) {
  if (!publicKeyJwk || typeof publicKeyJwk !== "object" || publicKeyJwk.kty !== "OKP" || publicKeyJwk.crv !== "Ed25519") {
    return false;
  }
  const sigStr = String(signatureB64Url || "").trim();
  if (!sigStr) {return false;}
  try {
    const key = await crypto.subtle.importKey("jwk", publicKeyJwk, { name: "Ed25519" }, false, ["verify"]);
    const sigBytes = fromBase64Url(sigStr);
    if (sigBytes.byteLength !== 64) {return false;}
    return await crypto.subtle.verify("Ed25519", key, sigBytes, ENC.encode(String(payloadStr || "")));
  } catch {
    return false;
  }
}

export function buildServerStampedActor(agent, { box = "", runId = "" } = {}) {
  if (!agent) {return null;}
  return {
    agentId: String(agent.agentId || ""),
    handle: String(agent.handle || ""),
    displayName: `[${String(agent.handle || "agent")}]`,
    keyId: String(agent.keyId || ""),
    role: String(agent.role || ""),
    ownerEmail: String(agent.ownerEmail || ""),
    parentAgentId: String(agent.parentAgentId || ""),
    box: String(box || "").trim().toLowerCase(),
    runId: String(runId || agent.runId || ""),
    serverStamped: true,
  };
}

export function formatServerStampedLogEntry({ agent, box = "", runId = "", note = "", nowIso = new Date().toISOString() }) {
  const actor = buildServerStampedActor(agent, { box, runId });
  const cleanNote = String(note || "").replaceAll(/\r?\n/g, " ").trim().slice(0, 2000);
  const runPart = actor.runId ? ` run=${actor.runId}` : "";
  const parentPart = actor.parentAgentId ? ` parent=${actor.parentAgentId}` : "";
  return `- ${nowIso} ${actor.displayName} (id=${actor.agentId} role=${actor.role} key=${actor.keyId || "none"} delegated-by=${actor.ownerEmail}${parentPart}${runPart}): ${cleanNote}`;
}

export function buildGitAgentTrailers({ agent, cellHost = "customer0", runId = "" } = {}) {
  if (!agent) {return "";}
  const cleanHost = String(cellHost || "customer0")
    .replace(new RegExp(`^https?:${String.fromCharCode(47, 47)}`), "")
    .split(".")[0];
  const lines = [
    `Agent: ${agent.handle}@${cleanHost}`,
    `Agent-Id: ${agent.agentId}`,
    `Agent-Role: ${agent.role}`,
    `Delegated-By: ${agent.ownerEmail}`,
  ];
  if (agent.keyId) {lines.push(`Agent-Key-Id: ${agent.keyId}`);}
  const effectiveRun = String(runId || agent.runId || "").trim();
  if (effectiveRun) {lines.push(`Run-Id: ${effectiveRun}`);}
  if (agent.parentAgentId) {lines.push(`Parent-Agent-Id: ${agent.parentAgentId}`);}
  return lines.join("\n");
}

function parseJsonSafe(raw, fallback) {
  try {
    return JSON.parse(String(raw || ""));
  } catch {
    return fallback;
  }
}

function serializeAgentRow(row) {
  if (!row) {return null;}
  const scopes = typeof row.scopes_json === "string" ? parseJsonSafe(row.scopes_json, {}) : row.scopes || {};
  const publicKeyJwk =
    typeof row.public_key_jwk === "string"
      ? parseJsonSafe(row.public_key_jwk, null)
      : row.publicKeyJwk || null;
  return {
    agentId: String(row.agent_id ?? row.agentId ?? ""),
    handle: String(row.handle ?? ""),
    displayName: `[${String(row.handle ?? "")}]`,
    role: String(row.role ?? ""),
    ownerEmail: String(row.owner_email ?? row.ownerEmail ?? ""),
    parentAgentId: String(row.parent_agent_id ?? row.parentAgentId ?? ""),
    keyId: String(row.key_id ?? row.keyId ?? ""),
    publicKeyJwk,
    scopes: {
      boxes: Array.isArray(scopes.boxes) ? scopes.boxes : [],
      tools: Array.isArray(scopes.tools) ? scopes.tools : [],
      allowPaths: normalizePathPatternList(scopes.allowPaths || scopes.allow || []),
      denyPaths: normalizePathPatternList(scopes.denyPaths || scopes.deny || []),
      shellless: Boolean(scopes.shellless),
    },
    runId: String(row.run_id ?? row.runId ?? ""),
    expiresAt: Number(row.expires_at ?? row.expiresAt ?? 0),
    revokedAt: Number(row.revoked_at ?? row.revokedAt ?? 0),
    createdAt: String(row.created_at ?? row.createdAt ?? ""),
  };
}

function serializeVerdictRow(row) {
  if (!row) {return null;}
  return {
    id: String(row.id ?? ""),
    box: String(row.box ?? ""),
    fullSha: String(row.full_sha ?? row.fullSha ?? ""),
    agentId: String(row.agent_id ?? row.agentId ?? ""),
    handle: String(row.handle ?? ""),
    displayName: `[${String(row.handle ?? "")}]`,
    keyId: String(row.key_id ?? row.keyId ?? ""),
    role: String(row.role ?? ""),
    ownerEmail: String(row.owner_email ?? row.ownerEmail ?? ""),
    decision: String(row.decision ?? ""),
    receiptHash: String(row.receipt_hash ?? row.receiptHash ?? ""),
    note: String(row.note ?? ""),
    runId: String(row.run_id ?? row.runId ?? ""),
    nonce: String(row.nonce ?? ""),
    agentSignature: String(row.agent_signature ?? row.agentSignature ?? ""),
    serverReceiptHash: String(row.server_receipt_hash ?? row.serverReceiptHash ?? ""),
    createdAt: String(row.created_at ?? row.createdAt ?? ""),
  };
}

export class CrewPassportStore {
  constructor(sql = null) {
    this.sql = sql;
    this.agentsMem = new Map();
    this.tokenHashToIdMem = new Map();
    this.grantsMem = new Map();
    this.verdictsMem = [];
    this.noncesMem = new Set();
    this.auditMem = [];
    if (this.sql) {
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS crew_agents (
          agent_id TEXT PRIMARY KEY,
          handle TEXT NOT NULL UNIQUE,
          role TEXT NOT NULL,
          owner_email TEXT NOT NULL,
          parent_agent_id TEXT NOT NULL DEFAULT '',
          key_id TEXT NOT NULL DEFAULT '',
          public_key_jwk TEXT NOT NULL DEFAULT '',
          token_hash TEXT NOT NULL UNIQUE,
          scopes_json TEXT NOT NULL,
          run_id TEXT NOT NULL DEFAULT '',
          expires_at INTEGER NOT NULL DEFAULT 0,
          revoked_at INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS crew_grants (
          grant_id TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL,
          box TEXT NOT NULL,
          tools_json TEXT NOT NULL,
          path_rules_json TEXT NOT NULL DEFAULT '',
          owner_email TEXT NOT NULL,
          run_id TEXT NOT NULL DEFAULT '',
          expires_at INTEGER NOT NULL DEFAULT 0,
          revoked_at INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS crew_verdicts (
          id TEXT PRIMARY KEY,
          box TEXT NOT NULL,
          full_sha TEXT NOT NULL,
          agent_id TEXT NOT NULL,
          handle TEXT NOT NULL,
          key_id TEXT NOT NULL,
          role TEXT NOT NULL,
          owner_email TEXT NOT NULL,
          decision TEXT NOT NULL,
          receipt_hash TEXT NOT NULL,
          note TEXT NOT NULL DEFAULT '',
          run_id TEXT NOT NULL DEFAULT '',
          nonce TEXT NOT NULL UNIQUE,
          agent_signature TEXT NOT NULL,
          server_receipt_hash TEXT NOT NULL,
          created_at TEXT NOT NULL,
          UNIQUE(box, full_sha, agent_id, decision)
        );
        CREATE TABLE IF NOT EXISTS crew_verdict_nonces (
          nonce TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS crew_audit_log (
          id TEXT PRIMARY KEY,
          box TEXT NOT NULL,
          agent_id TEXT NOT NULL,
          handle TEXT NOT NULL,
          key_id TEXT NOT NULL,
          role TEXT NOT NULL,
          owner_email TEXT NOT NULL,
          action TEXT NOT NULL,
          tool TEXT NOT NULL DEFAULT '',
          run_id TEXT NOT NULL DEFAULT '',
          detail TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );
      `);
      try {
        this.sql.exec("ALTER TABLE crew_grants ADD COLUMN path_rules_json TEXT NOT NULL DEFAULT ''");
      } catch {}
    }
  }

  getAgentById(agentId) {
    const id = String(agentId || "").trim();
    if (!id) {return null;}
    if (this.sql) {
      const row = this.sql.exec("SELECT * FROM crew_agents WHERE agent_id = ?", id).toArray()[0];
      return row ? serializeAgentRow(row) : null;
    }
    const found = this.agentsMem.get(id);
    return found ? serializeAgentRow(found) : null;
  }

  getAgentByHandle(handle) {
    const clean = normalizeAgentHandle(handle);
    if (!clean) {return null;}
    if (this.sql) {
      const row = this.sql.exec("SELECT * FROM crew_agents WHERE handle = ?", clean).toArray()[0];
      return row ? serializeAgentRow(row) : null;
    }
    for (const entry of this.agentsMem.values()) {
      if (entry.handle === clean) {return serializeAgentRow(entry);}
    }
    return null;
  }

  listAgents({ ownerEmail = "", includeRevoked = true } = {}) {
    const owner = String(ownerEmail || "").trim().toLowerCase();
    let rows;
    if (this.sql) {
      rows = owner
        ? this.sql.exec("SELECT * FROM crew_agents WHERE owner_email = ? ORDER BY created_at DESC", owner).toArray()
        : this.sql.exec("SELECT * FROM crew_agents ORDER BY created_at DESC").toArray();
      rows = rows.map(serializeAgentRow);
    } else {
      rows = [...this.agentsMem.values()]
        .map(serializeAgentRow)
        .filter((a) => !owner || a.ownerEmail === owner)
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    }
    return includeRevoked ? rows : rows.filter((a) => !a.revokedAt);
  }

  async enrollAgent({
    handle,
    role,
    ownerEmail,
    publicKeyJwk = null,
    boxes = [],
    tools = [],
    allowPaths = [],
    allow = [],
    denyPaths = [],
    deny = [],
    shellless = false,
    parentAgentId = "",
    runId = "",
    expiresAt = 0,
    nowMs = Date.now(),
  } = {}) {
    const cleanHandle = normalizeAgentHandle(handle);
    if (!cleanHandle) {
      return { ok: false, status: 400, code: "INVALID_HANDLE", error: "Agent handle must be 2-32 alphanumeric chars." };
    }
    const cleanRole = normalizeRole(role);
    if (!cleanRole) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_ROLE",
        error: `Agent role must be one of: ${CREW_ROLES.join(", ")}.`,
      };
    }
    const cleanOwner = String(ownerEmail || "").trim().toLowerCase();
    if (!cleanOwner || !cleanOwner.includes("@")) {
      return { ok: false, status: 400, code: "INVALID_OWNER", error: "Owner email is required to enroll an agent." };
    }
    if (this.getAgentByHandle(cleanHandle)) {
      return { ok: false, status: 409, code: "HANDLE_TAKEN", error: `Agent handle '${cleanHandle}' is already enrolled.` };
    }
    if (cleanRole === "seat" && !String(parentAgentId || "").trim()) {
      return {
        ok: false,
        status: 400,
        code: "PARENT_AGENT_REQUIRED",
        error: "Assay seat sub-grants must link to a parentAgentId.",
      };
    }
    if (parentAgentId) {
      const parent = this.getAgentById(parentAgentId);
      if (!parent || parent.revokedAt) {
        return { ok: false, status: 400, code: "INVALID_PARENT_AGENT", error: "Parent agent does not exist or is revoked." };
      }
    }
    const validKey =
      publicKeyJwk &&
      typeof publicKeyJwk === "object" &&
      publicKeyJwk.kty === "OKP" &&
      publicKeyJwk.crv === "Ed25519" &&
      typeof publicKeyJwk.x === "string" &&
      publicKeyJwk.x.length >= 20;
    if ((cleanRole === "builder" || cleanRole === "reviewer") && !validKey) {
      return {
        ok: false,
        status: 400,
        code: "ED25519_PUBLIC_KEY_REQUIRED",
        error: "Builder and reviewer passports require an Ed25519 publicKeyJwk.",
      };
    }
    const keyId = validKey ? String(publicKeyJwk.x).slice(0, 16) : "";
    const agentId = `agt_${cleanHandle}_${randomBase64Url(6)}`;
    const rawToken = `${CREW_TOKEN_PREFIX}${randomBase64Url(24)}`;
    const tokenHash = await sha256Hex(rawToken);
    const isShellless = Boolean(shellless);
    const normalizedTools = normalizeToolList(tools, cleanRole);
    const scopes = {
      boxes: normalizeBoxPatternList(boxes),
      tools: isShellless ? normalizedTools.filter((t) => t !== "exec") : normalizedTools,
      allowPaths: normalizePathPatternList([...(Array.isArray(allowPaths) ? allowPaths : []), ...(Array.isArray(allow) ? allow : [])]),
      denyPaths: normalizePathPatternList([...(Array.isArray(denyPaths) ? denyPaths : []), ...(Array.isArray(deny) ? deny : [])]),
      shellless: isShellless,
    };
    const expNum = Number(expiresAt || 0);
    const effectiveExpiresAt =
      Number.isFinite(expNum) && expNum > 0
        ? Math.floor(expNum)
        : cleanRole === "seat"
          ? nowMs + 3_600_000
          : 0;
    const createdAt = new Date(nowMs).toISOString();
    const record = {
      agentId,
      handle: cleanHandle,
      role: cleanRole,
      ownerEmail: cleanOwner,
      parentAgentId: String(parentAgentId || "").trim(),
      keyId,
      publicKeyJwk: validKey ? publicKeyJwk : null,
      tokenHash,
      scopes,
      runId: String(runId || "").trim().slice(0, 80),
      expiresAt: effectiveExpiresAt,
      revokedAt: 0,
      createdAt,
    };
    if (this.sql) {
      this.sql.exec(
        `INSERT INTO crew_agents (
          agent_id, handle, role, owner_email, parent_agent_id, key_id,
          public_key_jwk, token_hash, scopes_json, run_id, expires_at, revoked_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        record.agentId,
        record.handle,
        record.role,
        record.ownerEmail,
        record.parentAgentId,
        record.keyId,
        record.publicKeyJwk ? JSON.stringify(record.publicKeyJwk) : "",
        record.tokenHash,
        JSON.stringify(record.scopes),
        record.runId,
        record.expiresAt,
        record.createdAt
      );
    } else {
      this.agentsMem.set(record.agentId, record);
      this.tokenHashToIdMem.set(record.tokenHash, record.agentId);
    }
    return {
      ok: true,
      status: 201,
      agent: serializeAgentRow(record),
      token: rawToken,
      tokenShownOnce: true,
    };
  }

  issueBoxGrant({ agentId, box, tools = [], allowPaths = [], allow = [], denyPaths = [], deny = [], shellless = false, ownerEmail, runId = "", ttlMs = 3_600_000, nowMs = Date.now() } = {}) {
    const agent = this.getAgentById(agentId);
    if (!agent) {
      return { ok: false, status: 404, code: "AGENT_NOT_FOUND", error: "Agent not found." };
    }
    if (agent.revokedAt) {
      return { ok: false, status: 409, code: "PASSPORT_REVOKED", error: "Cannot issue grant for revoked agent." };
    }
    const cleanBox = String(box || "").trim().toLowerCase();
    if (!cleanBox || !/^[a-z0-9._-]+(\*)?$/.test(cleanBox)) {
      return { ok: false, status: 400, code: "INVALID_BOX", error: "Valid box name is required for grant." };
    }
    const isShellless = Boolean(shellless || agent.scopes?.shellless);
    const rawGrantTools = normalizeToolList(tools, agent.role);
    const cleanTools = isShellless ? rawGrantTools.filter((t) => t !== "exec") : rawGrantTools;
    const cleanAllowPaths = normalizePathPatternList([...(Array.isArray(allowPaths) ? allowPaths : []), ...(Array.isArray(allow) ? allow : [])]);
    const cleanDenyPaths = normalizePathPatternList([...(Array.isArray(denyPaths) ? denyPaths : []), ...(Array.isArray(deny) ? deny : [])]);
    const grantId = `grt_${randomBase64Url(8)}`;
    const boundedTtl = Math.max(60_000, Math.min(30 * 86_400_000, Number(ttlMs) || 3_600_000));
    const expiresAt = nowMs + boundedTtl;
    const createdAt = new Date(nowMs).toISOString();
    const grant = {
      grantId,
      agentId: agent.agentId,
      box: cleanBox,
      tools: cleanTools,
      allowPaths: cleanAllowPaths,
      denyPaths: cleanDenyPaths,
      shellless: isShellless,
      ownerEmail: String(ownerEmail || agent.ownerEmail).trim().toLowerCase(),
      runId: String(runId || agent.runId || "").trim().slice(0, 80),
      expiresAt,
      revokedAt: 0,
      createdAt,
    };
    if (this.sql) {
      this.sql.exec(
        `INSERT INTO crew_grants (grant_id, agent_id, box, tools_json, path_rules_json, owner_email, run_id, expires_at, revoked_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        grant.grantId,
        grant.agentId,
        grant.box,
        JSON.stringify(grant.tools),
        JSON.stringify({ allowPaths: grant.allowPaths, denyPaths: grant.denyPaths, shellless: grant.shellless }),
        grant.ownerEmail,
        grant.runId,
        grant.expiresAt,
        grant.createdAt
      );
    } else {
      const existing = this.grantsMem.get(agent.agentId) || [];
      existing.push(grant);
      this.grantsMem.set(agent.agentId, existing);
    }
    return { ok: true, status: 201, grant };
  }

  listGrantsForAgent(agentId, nowMs = Date.now()) {
    const id = String(agentId || "").trim();
    if (!id) {return [];}
    let rows;
    if (this.sql) {
      rows = this.sql.exec("SELECT * FROM crew_grants WHERE agent_id = ? AND revoked_at = 0", id).toArray();
      rows = rows.map((r) => {
        const pr = parseJsonSafe(r.path_rules_json, {});
        return {
          grantId: String(r.grant_id),
          agentId: String(r.agent_id),
          box: String(r.box),
          tools: parseJsonSafe(r.tools_json, []),
          allowPaths: normalizePathPatternList(pr?.allowPaths || []),
          denyPaths: normalizePathPatternList(pr?.denyPaths || []),
          shellless: Boolean(pr?.shellless),
          ownerEmail: String(r.owner_email),
        runId: String(r.run_id || ""),
        expiresAt: Number(r.expires_at || 0),
        revokedAt: Number(r.revoked_at || 0),
          createdAt: String(r.created_at),
        };
      });
    } else {
      rows = (this.grantsMem.get(id) || []).filter((g) => !g.revokedAt);
    }
    return rows.filter((g) => !g.expiresAt || g.expiresAt > nowMs);
  }

  revokeAgent({ agentId = "", handle = "", nowMs = Date.now() } = {}) {
    const agent = agentId ? this.getAgentById(agentId) : this.getAgentByHandle(handle);
    if (!agent) {
      return { ok: false, status: 404, code: "AGENT_NOT_FOUND", error: "Agent not found." };
    }
    if (this.sql) {
      this.sql.exec("UPDATE crew_agents SET revoked_at = ? WHERE agent_id = ?", nowMs, agent.agentId);
      this.sql.exec("UPDATE crew_agents SET revoked_at = ? WHERE parent_agent_id = ? AND revoked_at = 0", nowMs, agent.agentId);
      this.sql.exec("UPDATE crew_grants SET revoked_at = ? WHERE agent_id = ? AND revoked_at = 0", nowMs, agent.agentId);
    } else {
      const rec = this.agentsMem.get(agent.agentId);
      if (rec) {rec.revokedAt = nowMs;}
      for (const child of this.agentsMem.values()) {
        if (child.parentAgentId === agent.agentId && !child.revokedAt) {child.revokedAt = nowMs;}
      }
      for (const grant of this.grantsMem.get(agent.agentId) || []) {
        if (!grant.revokedAt) {grant.revokedAt = nowMs;}
      }
    }
    return {
      ok: true,
      status: 200,
      agent: { ...agent, revokedAt: nowMs },
    };
  }

  async authenticateBearerToken(rawToken, nowMs = Date.now()) {
    const token = String(rawToken || "").trim();
    if (!isCrewBearerToken(token)) {
      return { ok: false, status: 401, code: "INVALID_PASSPORT_TOKEN", error: "Invalid crew passport token." };
    }
    const tokenHash = await sha256Hex(token);
    const agent = this.sql
      ? serializeAgentRow(this.sql.exec("SELECT * FROM crew_agents WHERE token_hash = ?", tokenHash).toArray()[0])
      : serializeAgentRow(this.agentsMem.get(this.tokenHashToIdMem.get(tokenHash)));
    if (!agent) {
      return { ok: false, status: 401, code: "PASSPORT_UNKNOWN", error: "Unknown crew passport." };
    }
    if (agent.revokedAt > 0) {
      return {
        ok: false,
        status: 401,
        code: "PASSPORT_REVOKED",
        error: `Passport for ${agent.displayName} has been revoked.`,
      };
    }
    if (agent.expiresAt > 0 && nowMs > agent.expiresAt) {
      return {
        ok: false,
        status: 401,
        code: "PASSPORT_EXPIRED",
        error: `Passport for ${agent.displayName} has expired.`,
      };
    }
    if (agent.parentAgentId) {
      const parent = this.getAgentById(agent.parentAgentId);
      if (!parent || parent.revokedAt > 0 || (parent.expiresAt > 0 && nowMs > parent.expiresAt)) {
        return {
          ok: false,
          status: 401,
          code: "PARENT_PASSPORT_REVOKED",
          error: `Parent passport for ${agent.displayName} is no longer active.`,
        };
      }
    }
    return { ok: true, status: 200, agent };
  }

  authorizeAction(agent, { box = "", action = "read", path = "", paths = [], nowMs = Date.now() } = {}) {
    if (!agent) {
      return { allow: false, status: 401, code: "AUTH_REQUIRED", error: "Authentication required." };
    }
    if (agent.revokedAt > 0) {
      return { allow: false, status: 401, code: "PASSPORT_REVOKED", error: `Passport ${agent.displayName} is revoked.` };
    }
    if (agent.expiresAt > 0 && nowMs > agent.expiresAt) {
      return { allow: false, status: 401, code: "PASSPORT_EXPIRED", error: `Passport ${agent.displayName} expired.` };
    }
    const cleanAction = String(action || "read").trim().toLowerCase();
    if (cleanAction === "merge") {
      return {
        allow: false,
        status: 403,
        code: "OWNER_AUTHORIZATION_REQUIRED",
        error: "Agents cannot authorize merges; a human owner must approve after double agreement.",
      };
    }
    const cleanBox = String(box || "").trim().toLowerCase();
    const roleAllowedTools = new Set(ROLE_DEFAULT_TOOLS[agent.role] || []);
    if (!roleAllowedTools.has(cleanAction)) {
      return {
        allow: false,
        status: 403,
        code: "FORBIDDEN_AGENT_ROLE",
        error: `Role '${agent.role}' (${agent.displayName}) is not permitted to perform '${cleanAction}'.`,
      };
    }
    if (cleanAction === "exec" && agent.scopes?.shellless) {
      return {
        allow: false,
        status: 403,
        code: "FORBIDDEN_SHELLLESS_PASSPORT",
        error: `${agent.displayName} is a shell-less passport and cannot run 'exec'.`,
      };
    }
    const agentAllowPaths = Array.isArray(agent.scopes?.allowPaths) ? agent.scopes.allowPaths : [];
    const agentDenyPaths = Array.isArray(agent.scopes?.denyPaths) ? agent.scopes.denyPaths : [];
    const activeGrants = this.listGrantsForAgent(agent.agentId, nowMs);
    const boxGrants = cleanBox
      ? activeGrants.filter((g) => matchBoxPattern(g.box, cleanBox) && g.tools.includes(cleanAction))
      : [];
    let lastGrantPathDenial = null;
    for (const grant of boxGrants) {
      if (cleanAction === "exec" && grant.shellless) {
        return {
          allow: false,
          status: 403,
          code: "FORBIDDEN_SHELLLESS_PASSPORT",
          error: `Grant ${grant.grantId} is shell-less and cannot run 'exec'.`,
        };
      }
      const grantPathCheck = evaluatePathScope({
        path,
        paths,
        allowPaths: Array.isArray(grant.allowPaths) && grant.allowPaths.length > 0 ? grant.allowPaths : agentAllowPaths,
        denyPaths: [...agentDenyPaths, ...(Array.isArray(grant.denyPaths) ? grant.denyPaths : [])],
      });
      if (grantPathCheck.allow) {
        return { allow: true, status: 200, code: "OK", grantId: grant.grantId };
      }
      lastGrantPathDenial = grantPathCheck;
    }
    const boxPatterns = Array.isArray(agent.scopes?.boxes) ? agent.scopes.boxes : [];
    const toolScopes = Array.isArray(agent.scopes?.tools) ? agent.scopes.tools : [];
    if (!toolScopes.includes(cleanAction)) {
      if (lastGrantPathDenial) {return lastGrantPathDenial;}
      return {
        allow: false,
        status: 403,
        code: "FORBIDDEN_AGENT_SCOPE",
        error: `${agent.displayName} lacks scope '${cleanAction}'.`,
      };
    }
    if (cleanBox && !boxPatterns.some((pattern) => matchBoxPattern(pattern, cleanBox))) {
      if (lastGrantPathDenial) {return lastGrantPathDenial;}
      return {
        allow: false,
        status: 403,
        code: "FORBIDDEN_BOX_SCOPE",
        error: `${agent.displayName} is not authorized for box '${cleanBox}'.`,
      };
    }
    const basePathCheck = evaluatePathScope({
      path,
      paths,
      allowPaths: agentAllowPaths,
      denyPaths: agentDenyPaths,
    });
    if (!basePathCheck.allow) {
      return basePathCheck;
    }
    return { allow: true, status: 200, code: "OK", grantId: "" };
  }

  async recordVerdict({
    agent,
    box,
    fullSha,
    decision,
    receiptHash,
    nonce,
    signature,
    note = "",
    runId = "",
    nowMs = Date.now(),
  } = {}) {
    const cleanBox = String(box || "").trim().toLowerCase();
    const cleanSha = normalizeFullSha(fullSha);
    const cleanDecision = String(decision || "").trim().toUpperCase();
    const cleanReceipt = String(receiptHash || "").trim();
    const cleanNonce = String(nonce || "").trim();
    if (!cleanBox) {
      return { ok: false, status: 400, code: "INVALID_BOX", error: "box is required." };
    }
    if (!cleanSha) {
      return { ok: false, status: 400, code: "INVALID_SHA", error: "full_sha must be a 7-64 hex commit SHA." };
    }
    if (!VERDICT_DECISIONS.includes(cleanDecision)) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_DECISION",
        error: `decision must be one of: ${VERDICT_DECISIONS.join(", ")}.`,
      };
    }
    if (!cleanReceipt || cleanReceipt.length < 8 || cleanReceipt.length > 128) {
      return { ok: false, status: 400, code: "INVALID_RECEIPT_HASH", error: "receipt_hash is required." };
    }
    if (!cleanNonce || cleanNonce.length < 8 || cleanNonce.length > 128) {
      return { ok: false, status: 400, code: "INVALID_NONCE", error: "Unique nonce (8-128 chars) is required." };
    }
    const requiredAction = cleanDecision === "EVIDENCE" ? "submit_evidence" : "record_verdict";
    const authz = this.authorizeAction(agent, { box: cleanBox, action: requiredAction, nowMs });
    if (!authz.allow) {
      return { ok: false, status: authz.status, code: authz.code, error: authz.error };
    }
    if (cleanDecision !== "EVIDENCE" && !MERGE_VOTING_ROLES.has(agent.role)) {
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN_VERDICT_ROLE",
        error: `Role '${agent.role}' cannot record agreement verdicts.`,
      };
    }
    if (this.hasNonce(cleanNonce)) {
      return { ok: false, status: 409, code: "VERDICT_REPLAY_DETECTED", error: "Verdict nonce has already been used." };
    }
    if (cleanDecision !== "EVIDENCE" || agent.publicKeyJwk) {
      const signingPayload = buildVerdictSigningPayload({
        agentId: agent.agentId,
        box: cleanBox,
        fullSha: cleanSha,
        decision: cleanDecision,
        receiptHash: cleanReceipt,
        nonce: cleanNonce,
      });
      const sigOk = await verifyAgentEd25519Signature(agent.publicKeyJwk, signingPayload, signature);
      if (!sigOk) {
        return {
          ok: false,
          status: 403,
          code: "INVALID_VERDICT_SIGNATURE",
          error: `Ed25519 signature did not verify against registered key for ${agent.displayName}.`,
        };
      }
    }
    const existingForSha = this.listVerdicts({ box: cleanBox, fullSha: cleanSha }).find(
      (v) => v.agentId === agent.agentId && v.decision === cleanDecision
    );
    if (existingForSha) {
      return {
        ok: false,
        status: 409,
        code: "DUPLICATE_VERDICT",
        error: `${agent.displayName} already recorded ${cleanDecision} for ${cleanSha}.`,
      };
    }
    const createdAt = new Date(nowMs).toISOString();
    const id = `vrd_${randomBase64Url(8)}`;
    const cleanNote = String(note || "").trim().slice(0, 1000);
    const effectiveRunId = String(runId || agent.runId || "").trim().slice(0, 80);
    const serverReceiptHash = await sha256Hex(
      canonicalJsonString({
        id,
        box: cleanBox,
        fullSha: cleanSha,
        agentId: agent.agentId,
        handle: agent.handle,
        keyId: agent.keyId,
        role: agent.role,
        ownerEmail: agent.ownerEmail,
        decision: cleanDecision,
        receiptHash: cleanReceipt,
        nonce: cleanNonce,
        agentSignature: String(signature || ""),
        createdAt,
      })
    );
    const verdict = {
      id,
      box: cleanBox,
      fullSha: cleanSha,
      agentId: agent.agentId,
      handle: agent.handle,
      keyId: agent.keyId,
      role: agent.role,
      ownerEmail: agent.ownerEmail,
      decision: cleanDecision,
      receiptHash: cleanReceipt,
      note: cleanNote,
      runId: effectiveRunId,
      nonce: cleanNonce,
      agentSignature: String(signature || ""),
      serverReceiptHash,
      createdAt,
    };
    if (this.sql) {
      this.sql.exec(
        "INSERT INTO crew_verdict_nonces (nonce, agent_id, created_at) VALUES (?, ?, ?)",
        cleanNonce,
        agent.agentId,
        createdAt
      );
      this.sql.exec(
        `INSERT INTO crew_verdicts (
          id, box, full_sha, agent_id, handle, key_id, role, owner_email,
          decision, receipt_hash, note, run_id, nonce, agent_signature, server_receipt_hash, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        verdict.id,
        verdict.box,
        verdict.fullSha,
        verdict.agentId,
        verdict.handle,
        verdict.keyId,
        verdict.role,
        verdict.ownerEmail,
        verdict.decision,
        verdict.receiptHash,
        verdict.note,
        verdict.runId,
        verdict.nonce,
        verdict.agentSignature,
        verdict.serverReceiptHash,
        verdict.createdAt
      );
    } else {
      this.noncesMem.add(cleanNonce);
      this.verdictsMem.push(verdict);
    }
    this.appendAudit({
      box: cleanBox,
      agent,
      action: "record_verdict",
      tool: requiredAction,
      runId: effectiveRunId,
      detail: `${cleanDecision} ${cleanSha.slice(0, 12)} receipt=${serverReceiptHash.slice(0, 12)}`,
      nowMs,
    });
    const gate = this.evaluateMergeGate({ box: cleanBox, fullSha: cleanSha });
    return {
      ok: true,
      status: 201,
      verdict: serializeVerdictRow(verdict),
      actor: buildServerStampedActor(agent, { box: cleanBox, runId: effectiveRunId }),
      mergeGate: gate,
    };
  }

  hasNonce(nonce) {
    const clean = String(nonce || "").trim();
    if (!clean) {return false;}
    if (this.sql) {
      return this.sql.exec("SELECT nonce FROM crew_verdict_nonces WHERE nonce = ?", clean).toArray().length > 0;
    }
    return this.noncesMem.has(clean);
  }

  listVerdicts({ box = "", fullSha = "" } = {}) {
    const cleanBox = String(box || "").trim().toLowerCase();
    const cleanSha = String(fullSha || "").trim().toLowerCase();
    if (this.sql) {
      const rows =
        cleanBox && cleanSha
          ? this.sql
              .exec("SELECT * FROM crew_verdicts WHERE box = ? AND full_sha = ? ORDER BY created_at ASC", cleanBox, cleanSha)
              .toArray()
          : cleanBox
            ? this.sql
                .exec("SELECT * FROM crew_verdicts WHERE box = ? ORDER BY created_at DESC LIMIT 100", cleanBox)
                .toArray()
            : this.sql.exec("SELECT * FROM crew_verdicts ORDER BY created_at DESC LIMIT 100").toArray();
      return rows.map(serializeVerdictRow);
    }
    return this.verdictsMem
      .filter((v) => (!cleanBox || v.box === cleanBox) && (!cleanSha || v.fullSha === cleanSha))
      .map(serializeVerdictRow);
  }

  evaluateMergeGate({ box, fullSha, ownerIdentity = null } = {}) {
    const cleanBox = String(box || "").trim().toLowerCase();
    const cleanSha = normalizeFullSha(fullSha);
    const verdicts = cleanSha ? this.listVerdicts({ box: cleanBox, fullSha: cleanSha }) : [];
    const agreeByAgent = new Map();
    const rejects = [];
    for (const v of verdicts) {
      if (!MERGE_VOTING_ROLES.has(v.role)) {continue;}
      if (v.decision === "AGREE" && !agreeByAgent.has(v.agentId)) {
        agreeByAgent.set(v.agentId, v);
      } else if (v.decision === "REJECT") {
        rejects.push(v);
      }
    }
    const agreeVerdicts = [...agreeByAgent.values()];
    const hasTwoDistinctAgents = agreeVerdicts.length >= 2 && rejects.length === 0;
    const ownerAuthorized = Boolean(
      ownerIdentity?.authenticated &&
        ownerIdentity?.authMode !== "crew-passport" &&
        ownerIdentity?.user?.email
    );
    const reasons = [];
    if (!cleanSha) {reasons.push("Missing full_sha for merge gate.");}
    if (rejects.length > 0) {
      reasons.push(`Blocked by REJECT verdict from ${rejects.map((r) => r.displayName).join(", ")}.`);
    }
    if (agreeVerdicts.length < 2) {
      reasons.push(`Requires 2 distinct authorized agent AGREE verdicts on ${cleanSha || "current SHA"} (have ${agreeVerdicts.length}).`);
    }
    if (!ownerAuthorized) {
      reasons.push("Requires separate human owner authorization to execute merge.");
    }
    return {
      box: cleanBox,
      fullSha: cleanSha,
      requiredAgents: 2,
      agreeCount: agreeVerdicts.length,
      agreeAgents: agreeVerdicts.map((v) => ({
        agentId: v.agentId,
        handle: v.handle,
        displayName: v.displayName,
        role: v.role,
        keyId: v.keyId,
        serverReceiptHash: v.serverReceiptHash,
      })),
      rejectCount: rejects.length,
      readyForOwner: hasTwoDistinctAgents,
      ownerAuthorized,
      allowMerge: hasTwoDistinctAgents && ownerAuthorized,
      reasons,
    };
  }

  appendAudit({ box = "", agent, action = "", tool = "", runId = "", detail = "", nowMs = Date.now() } = {}) {
    if (!agent) {return null;}
    const entry = {
      id: `aud_${randomBase64Url(8)}`,
      box: String(box || "").trim().toLowerCase(),
      agentId: String(agent.agentId || ""),
      handle: String(agent.handle || ""),
      keyId: String(agent.keyId || ""),
      role: String(agent.role || ""),
      ownerEmail: String(agent.ownerEmail || ""),
      action: String(action || "").slice(0, 64),
      tool: String(tool || "").slice(0, 64),
      runId: String(runId || agent.runId || "").slice(0, 80),
      detail: String(detail || "").slice(0, 400),
      createdAt: new Date(nowMs).toISOString(),
    };
    if (this.sql) {
      this.sql.exec(
        `INSERT INTO crew_audit_log (
          id, box, agent_id, handle, key_id, role, owner_email, action, tool, run_id, detail, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        entry.id,
        entry.box,
        entry.agentId,
        entry.handle,
        entry.keyId,
        entry.role,
        entry.ownerEmail,
        entry.action,
        entry.tool,
        entry.runId,
        entry.detail,
        entry.createdAt
      );
    } else {
      this.auditMem.unshift(entry);
      if (this.auditMem.length > 500) {this.auditMem.length = 500;}
    }
    return entry;
  }

  listAudit({ box = "", agentId = "", limit = 50 } = {}) {
    const cap = Math.max(1, Math.min(200, Number(limit) || 50));
    const cleanBox = String(box || "").trim().toLowerCase();
    const cleanAgent = String(agentId || "").trim();
    if (this.sql) {
      if (cleanBox && cleanAgent) {
        return this.sql
          .exec(
            "SELECT * FROM crew_audit_log WHERE box = ? AND agent_id = ? ORDER BY created_at DESC LIMIT ?",
            cleanBox,
            cleanAgent,
            cap
          )
          .toArray();
      }
      if (cleanBox) {
        return this.sql
          .exec("SELECT * FROM crew_audit_log WHERE box = ? ORDER BY created_at DESC LIMIT ?", cleanBox, cap)
          .toArray();
      }
      if (cleanAgent) {
        return this.sql
          .exec("SELECT * FROM crew_audit_log WHERE agent_id = ? ORDER BY created_at DESC LIMIT ?", cleanAgent, cap)
          .toArray();
      }
      return this.sql.exec("SELECT * FROM crew_audit_log ORDER BY created_at DESC LIMIT ?", cap).toArray();
    }
    return this.auditMem
      .filter((e) => (!cleanBox || e.box === cleanBox) && (!cleanAgent || e.agentId === cleanAgent))
      .slice(0, cap);
  }
}
