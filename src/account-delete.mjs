import { ownerScopeHash, signTokenPayload, verifyTokenPayload } from "./auth.mjs";
import { deleteGitEngineRepo } from "./git-engine.mjs";

const SLASH = String.fromCharCode(47);
const INTERNAL_ORIGIN = ["https:", "", "spore.internal"].join(SLASH);

export const ACCOUNT_DELETE_CHALLENGE_TTL_MS = 10 * 60 * 1000;

const INTERACTIVE_DELETE_AUTH_MODES = new Set([
  "session",
  "c0-session",
  "token-session",
  "cloudflare-access",
  "cloudflare-access-header",
  "local-dev",
]);

function normalizeEmail(raw) {
  const clean = String(raw || "").trim().toLowerCase();
  return clean && clean.includes("@") ? clean : "";
}

function normalizeHandle(raw) {
  return String(raw || "").trim().toLowerCase();
}

function normalizeBoxNameList(list) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const clean = String(raw || "").trim().toLowerCase();
    if (!clean || seen.has(clean)) {continue;}
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

function timingSafeTextEqual(a, b) {
  const enc = new TextEncoder();
  const ab = enc.encode(String(a || ""));
  const bb = enc.encode(String(b || ""));
  if (ab.length !== bb.length) {return false;}
  let diff = 0;
  for (let i = 0; i < ab.length; i += 1) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

function randomNonceHex(byteLen = 16) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function buildDeleteConfirmationPhrase(handle) {
  const clean = normalizeHandle(handle);
  return clean ? `DELETE ALL ${clean}` : "";
}

export function isInteractiveAccountDeleteAllowed(identity) {
  if (!identity?.authenticated || !identity?.user?.email) {
    return {
      allow: false,
      status: 401,
      code: "AUTH_REQUIRED",
      error: "Sign in with an interactive account session to delete your account.",
    };
  }
  const mode = String(identity.authMode || "");
  if (mode === "crew-passport" || identity.user?.provider === "crew-passport") {
    return {
      allow: false,
      status: 403,
      code: "CREW_CANNOT_DELETE_ACCOUNT",
      error: "Crew agent passports cannot delete an owner account.",
    };
  }
  if (!INTERACTIVE_DELETE_AUTH_MODES.has(mode)) {
    return {
      allow: false,
      status: 403,
      code: "INTERACTIVE_SESSION_REQUIRED",
      error: "Account deletion requires an interactive user session.",
    };
  }
  return { allow: true, status: 200, code: "OK" };
}

export function verifyDeleteConfirmation({ handle, email, confirmPhrase, confirmEmail = "" } = {}) {
  const expectedPhrase = buildDeleteConfirmationPhrase(handle);
  if (!expectedPhrase) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_HANDLE",
      error: "Account handle could not be resolved.",
    };
  }
  const actualPhrase = String(confirmPhrase || "").trim();
  if (!timingSafeTextEqual(actualPhrase, expectedPhrase)) {
    return {
      ok: false,
      status: 400,
      code: "CONFIRMATION_MISMATCH",
      error: `Type "${expectedPhrase}" exactly to confirm permanent deletion.`,
      expectedPhrase,
    };
  }
  const cleanExpectedEmail = normalizeEmail(email);
  const cleanActualEmail = normalizeEmail(confirmEmail);
  if (cleanActualEmail && cleanExpectedEmail && !timingSafeTextEqual(cleanActualEmail, cleanExpectedEmail)) {
    return {
      ok: false,
      status: 400,
      code: "EMAIL_CONFIRMATION_MISMATCH",
      error: "Confirmation email does not match the signed-in account.",
    };
  }
  return { ok: true, status: 200, expectedPhrase };
}

export async function createAccountDeleteChallenge({
  email,
  handle,
  secret,
  nowMs = Date.now(),
  ttlMs = ACCOUNT_DELETE_CHALLENGE_TTL_MS,
} = {}) {
  const cleanEmail = normalizeEmail(email);
  const cleanHandle = normalizeHandle(handle);
  if (!cleanEmail || !cleanHandle || !secret) {
    return { ok: false, error: "Challenge parameters or secret missing." };
  }
  const expiresAt = nowMs + Math.max(30_000, Number(ttlMs) || ACCOUNT_DELETE_CHALLENGE_TTL_MS);
  const token = await signTokenPayload(
    {
      purpose: "account-delete",
      email: cleanEmail,
      handle: cleanHandle,
      nonce: randomNonceHex(16),
      iat: nowMs,
      exp: expiresAt,
    },
    secret
  );
  return { ok: true, token, expiresAt, requiredPhrase: buildDeleteConfirmationPhrase(cleanHandle) };
}

export async function verifyAccountDeleteChallenge({ token, email, handle, secret, nowMs = Date.now() } = {}) {
  const cleanEmail = normalizeEmail(email);
  const cleanHandle = normalizeHandle(handle);
  if (!token || !secret || !cleanEmail || !cleanHandle) {
    return {
      ok: false,
      status: 400,
      code: "CHALLENGE_REQUIRED",
      error: "A valid deletion challenge token is required. Refresh the deletion preview and try again.",
    };
  }
  const parsed = await verifyTokenPayload(String(token), secret, nowMs);
  if (
    !parsed ||
    parsed.purpose !== "account-delete" ||
    !timingSafeTextEqual(normalizeEmail(parsed.email), cleanEmail) ||
    !timingSafeTextEqual(normalizeHandle(parsed.handle), cleanHandle)
  ) {
    return {
      ok: false,
      status: 400,
      code: "CHALLENGE_INVALID",
      error: "Deletion challenge is invalid or expired. Refresh the preview and confirm again.",
    };
  }
  return { ok: true, status: 200, nonce: String(parsed.nonce || ""), issuedAt: Number(parsed.iat || 0) };
}

export function ensureRevokedAccountsSchema(sql) {
  if (!sql || typeof sql.exec !== "function") {return;}
  sql.exec(`
    CREATE TABLE IF NOT EXISTS revoked_accounts (
      email TEXT PRIMARY KEY,
      revoked_at_ms INTEGER NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
  `);
}

export function recordAccountRevocation(sql, { email, revokedAtMs = Date.now(), reason = "user_delete" } = {}) {
  const cleanEmail = normalizeEmail(email);
  if (!sql || !cleanEmail) {return { ok: false, revokedAtMs: 0 };}
  ensureRevokedAccountsSchema(sql);
  const ts = Math.max(1, Math.floor(Number(revokedAtMs) || Date.now()));
  const updatedAt = new Date(ts).toISOString();
  sql.exec(
    `INSERT INTO revoked_accounts (email, revoked_at_ms, reason, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET
       revoked_at_ms = CASE WHEN excluded.revoked_at_ms > revoked_accounts.revoked_at_ms THEN excluded.revoked_at_ms ELSE revoked_accounts.revoked_at_ms END,
       reason = excluded.reason,
       updated_at = excluded.updated_at`,
    cleanEmail,
    ts,
    String(reason || "user_delete").slice(0, 120),
    updatedAt
  );
  return { ok: true, email: cleanEmail, revokedAtMs: ts, updatedAt };
}

export function getAccountRevocationWatermark(sql, email) {
  const cleanEmail = normalizeEmail(email);
  if (!sql || !cleanEmail) {return 0;}
  ensureRevokedAccountsSchema(sql);
  const rows = sql.exec("SELECT revoked_at_ms FROM revoked_accounts WHERE email = ? LIMIT 1", cleanEmail).toArray();
  return Number(rows[0]?.revoked_at_ms || 0);
}

function ensureAllRegistryStoresInitialized(services) {
  if (!services) {return;}
  void services.boxRegistry;
  void services.communityStore;
  void services.cellRegistry;
  void services.crewPassports;
  void services.pushSubscriptions;
}

function sqlCount(sql, query, ...params) {
  if (!sql) {return 0;}
  const row = sql.exec(query, ...params).toArray()[0];
  return Number(row?.n ?? 0);
}

function listOwnedBoxRecords(services, cleanEmail) {
  return services.boxRegistry.listBoxesByOwnerEmail(cleanEmail);
}

function listSharedBoxIdsForEmail(services, cleanEmail) {
  const all = services.boxRegistry.listAllBoxes();
  const matched = [];
  for (const rec of all) {
    if (rec.ownerEmail === cleanEmail) {continue;}
    if (Array.isArray(rec.sharedWith) && rec.sharedWith.includes(cleanEmail)) {
      matched.push(rec);
    }
  }
  return matched;
}

export function buildAccountDeletionManifest({ services, email } = {}) {
  ensureAllRegistryStoresInitialized(services);
  const cleanEmail = normalizeEmail(email);
  const sql = services?.sql || null;
  const profile = cleanEmail ? services.communityStore.getProfileByEmail(cleanEmail) : null;
  const handle = profile?.handle || "";
  const ownedBoxes = cleanEmail ? listOwnedBoxRecords(services, cleanEmail) : [];
  const boxNames = normalizeBoxNameList(ownedBoxes.map((b) => b.name));
  const socialKeys=ownedBoxes.filter(b=>b.doName).map(b=>`do:${b.doName}`);
  const sharedBoxes = cleanEmail ? listSharedBoxIdsForEmail(services, cleanEmail) : [];
  const cell = cleanEmail ? services.cellRegistry.getCell(cleanEmail) : null;
  const crewAgents = cleanEmail ? services.crewPassports.listAgents({ ownerEmail: cleanEmail, includeRevoked: true }) : [];
  const pushSubsByOwner = cleanEmail
    ? services.pushSubscriptions.listSubscriptions({ ownerEmail: cleanEmail })
    : [];
  const pushSubIds = new Set(pushSubsByOwner.map((s) => s.id));
  for (const boxName of boxNames) {
    for (const sub of services.pushSubscriptions.listSubscriptions({ box: boxName })) {
      pushSubIds.add(sub.id);
    }
  }
  let starsByUser = 0;
  let starsOnOwnedBoxes = 0;
  let forksByActor = 0;
  let forksOnOwnedBoxes = 0;
  let crewGrants = 0;
  let crewVerdicts = 0;
  let crewAuditEntries = 0;
  if (sql && cleanEmail) {
    starsByUser = sqlCount(sql, "SELECT COUNT(*) AS n FROM stars WHERE user_email = ?", cleanEmail);
    for (const boxName of [...boxNames,...socialKeys]) {
      starsOnOwnedBoxes += sqlCount(sql, "SELECT COUNT(*) AS n FROM stars WHERE box_name = ?", boxName);
      forksOnOwnedBoxes += sqlCount(sql, "SELECT COUNT(*) AS n FROM forks WHERE target_box = ?", boxName);
    }
    if (handle) {
      forksByActor = sqlCount(sql, "SELECT COUNT(*) AS n FROM forks WHERE actor_handle = ?", handle);
    }
    crewGrants = sqlCount(sql, "SELECT COUNT(*) AS n FROM crew_grants WHERE owner_email = ?", cleanEmail);
    crewVerdicts = sqlCount(sql, "SELECT COUNT(*) AS n FROM crew_verdicts WHERE owner_email = ?", cleanEmail);
    crewAuditEntries = sqlCount(sql, "SELECT COUNT(*) AS n FROM crew_audit_log WHERE owner_email = ?", cleanEmail);
  }
  const branchCount = ownedBoxes.filter((b) => String(b.name || "").includes("--")).length;
  return {
    email: cleanEmail,
    handle,
    hasProfile: Boolean(profile),
    avatarUrl: profile?.avatarUrl || "",
    boxes: ownedBoxes.map((b) => ({
      id: b.id,
      name: b.name,
      doName: b.doName,
      visibility: b.visibility,
      isBranch: String(b.name || "").includes("--"),
    })),
    counts: {
      profiles: profile ? 1 : 0,
      boxes: ownedBoxes.length,
      branches: branchCount,
      repos: ownedBoxes.length - branchCount,
      sharedWithRefs: sharedBoxes.length,
      starsByUser,
      starsOnOwnedBoxes,
      forksByActor,
      forksOnOwnedBoxes,
      cells: cell ? 1 : 0,
      pushSubscriptions: pushSubIds.size,
      crewAgents: crewAgents.length,
      crewGrants,
      crewVerdicts,
      crewAuditEntries,
    },
  };
}

export function cleanupBoxReferencesInRegistry({ services, boxName, doName = "" } = {}) {
  ensureAllRegistryStoresInitialized(services);
  const sql = services?.sql || null;
  const targets = normalizeBoxNameList([boxName, doName]);
  const deleted = {
    stars: 0,
    forks: 0,
    pushSubscriptions: 0,
    pushDeliveries: 0,
    crewGrants: 0,
    crewVerdicts: 0,
    crewAuditEntries: 0,
  };
  if (!sql || targets.length === 0) {
    return { ok: true, targets, deleted };
  }
  if (doName) {
    const key=`do:${doName}`;
    deleted.stars+=sqlCount(sql,"SELECT COUNT(*) AS n FROM stars WHERE box_name = ?",key);
    sql.exec("DELETE FROM stars WHERE box_name = ?",key);
    deleted.forks+=sqlCount(sql,"SELECT COUNT(*) AS n FROM forks WHERE target_box = ?",key);
    sql.exec("DELETE FROM forks WHERE target_box = ?",key);
  }
  for (const name of targets) {
    deleted.stars += sqlCount(sql, "SELECT COUNT(*) AS n FROM stars WHERE box_name = ?", name);
    sql.exec("DELETE FROM stars WHERE box_name = ?", name);

    deleted.forks += sqlCount(sql, "SELECT COUNT(*) AS n FROM forks WHERE target_box = ?", name);
    sql.exec("DELETE FROM forks WHERE target_box = ?", name);

    deleted.pushSubscriptions += sqlCount(sql, "SELECT COUNT(*) AS n FROM push_subscriptions WHERE box = ?", name);
    sql.exec("DELETE FROM push_subscriptions WHERE box = ?", name);

    deleted.pushDeliveries += sqlCount(sql, "SELECT COUNT(*) AS n FROM push_deliveries WHERE box = ?", name);
    sql.exec("DELETE FROM push_deliveries WHERE box = ?", name);

    deleted.crewGrants += sqlCount(sql, "SELECT COUNT(*) AS n FROM crew_grants WHERE box = ?", name);
    sql.exec("DELETE FROM crew_grants WHERE box = ?", name);

    deleted.crewVerdicts += sqlCount(sql, "SELECT COUNT(*) AS n FROM crew_verdicts WHERE box = ?", name);
    sql.exec("DELETE FROM crew_verdicts WHERE box = ?", name);

    deleted.crewAuditEntries += sqlCount(sql, "SELECT COUNT(*) AS n FROM crew_audit_log WHERE box = ?", name);
    sql.exec("DELETE FROM crew_audit_log WHERE box = ?", name);
  }
  return { ok: true, targets, deleted };
}

export function verifyRegistryAccountClean({ services, email, handle = "", boxNames = [] } = {}) {
  ensureAllRegistryStoresInitialized(services);
  const cleanEmail = normalizeEmail(email);
  const cleanHandle = normalizeHandle(handle);
  const boxes = normalizeBoxNameList(boxNames);
  const sql = services?.sql || null;

  const profileByEmail = cleanEmail ? services.communityStore.getProfileByEmail(cleanEmail) : null;
  const profileByHandle = cleanHandle ? services.communityStore.getProfileByHandle(cleanHandle) : null;
  const remainingBoxes = cleanEmail ? listOwnedBoxRecords(services, cleanEmail).length : 0;
  const remainingSharedWith = cleanEmail ? listSharedBoxIdsForEmail(services, cleanEmail).length : 0;
  const remainingCell = cleanEmail && services.cellRegistry.getCell(cleanEmail) ? 1 : 0;
  const remainingCrewAgents = cleanEmail
    ? services.crewPassports.listAgents({ ownerEmail: cleanEmail, includeRevoked: true }).length
    : 0;
  const remainingPushByOwner = cleanEmail
    ? services.pushSubscriptions.listSubscriptions({ ownerEmail: cleanEmail }).length
    : 0;

  let remainingStars = 0;
  let remainingForks = 0;
  let remainingPushOnBoxes = 0;
  let remainingPushDeliveries = 0;
  let remainingCrewGrants = 0;
  let remainingCrewVerdicts = 0;
  let remainingCrewAudit = 0;

  if (sql) {
    if (cleanEmail) {
      remainingStars += sqlCount(sql, "SELECT COUNT(*) AS n FROM stars WHERE user_email = ?", cleanEmail);
      remainingCrewGrants += sqlCount(sql, "SELECT COUNT(*) AS n FROM crew_grants WHERE owner_email = ?", cleanEmail);
      remainingCrewVerdicts += sqlCount(sql, "SELECT COUNT(*) AS n FROM crew_verdicts WHERE owner_email = ?", cleanEmail);
      remainingCrewAudit += sqlCount(sql, "SELECT COUNT(*) AS n FROM crew_audit_log WHERE owner_email = ?", cleanEmail);
    }
    if (cleanHandle) {
      remainingForks += sqlCount(sql, "SELECT COUNT(*) AS n FROM forks WHERE actor_handle = ?", cleanHandle);
    }
    for (const box of boxes) {
      remainingStars += sqlCount(sql, "SELECT COUNT(*) AS n FROM stars WHERE box_name = ?", box);
      remainingForks += sqlCount(sql, "SELECT COUNT(*) AS n FROM forks WHERE target_box = ?", box);
      remainingPushOnBoxes += sqlCount(sql, "SELECT COUNT(*) AS n FROM push_subscriptions WHERE box = ?", box);
      remainingPushDeliveries += sqlCount(sql, "SELECT COUNT(*) AS n FROM push_deliveries WHERE box = ?", box);
    }
  }

  const remaining = {
    profiles: (profileByEmail ? 1 : 0) + (profileByHandle && profileByHandle.email === cleanEmail ? 1 : 0),
    boxes: remainingBoxes,
    sharedWithRefs: remainingSharedWith,
    stars: remainingStars,
    forks: remainingForks,
    cells: remainingCell,
    pushSubscriptions: remainingPushByOwner + remainingPushOnBoxes,
    pushDeliveries: remainingPushDeliveries,
    crewAgents: remainingCrewAgents,
    crewGrants: remainingCrewGrants,
    crewVerdicts: remainingCrewVerdicts,
    crewAuditEntries: remainingCrewAudit,
  };
  const verifiedClean = Object.values(remaining).every((v) => v === 0);
  return { verifiedClean, remaining };
}

export function purgeAccountInRegistry({ services, email, nowMs = Date.now(), reason = "user_delete" } = {}) {
  ensureAllRegistryStoresInitialized(services);
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) {
    return { ok: false, status: 400, code: "INVALID_EMAIL", error: "Valid account email is required." };
  }
  const sql = services?.sql || null;
  const manifest = buildAccountDeletionManifest({ services, email: cleanEmail });
  const ownedBoxNames = normalizeBoxNameList(manifest.boxes.flatMap((b) => [b.name, b.doName]));
  const handle = manifest.handle;

  const revocation = recordAccountRevocation(sql, { email: cleanEmail, revokedAtMs: nowMs, reason });

  if (sql) {
    const ownedAgents = sql
      .exec("SELECT agent_id FROM crew_agents WHERE owner_email = ?", cleanEmail)
      .toArray()
      .map((r) => String(r.agent_id));
    for (const agentId of ownedAgents) {
      sql.exec("DELETE FROM crew_verdict_nonces WHERE agent_id = ?", agentId);
      sql.exec("DELETE FROM crew_verdicts WHERE agent_id = ?", agentId);
      sql.exec("DELETE FROM crew_grants WHERE agent_id = ?", agentId);
      sql.exec("DELETE FROM crew_audit_log WHERE agent_id = ?", agentId);
    }
    sql.exec("DELETE FROM crew_verdicts WHERE owner_email = ?", cleanEmail);
    sql.exec("DELETE FROM crew_grants WHERE owner_email = ?", cleanEmail);
    sql.exec("DELETE FROM crew_audit_log WHERE owner_email = ?", cleanEmail);
    sql.exec("DELETE FROM crew_agents WHERE owner_email = ?", cleanEmail);

    const ownedEndpoints = sql
      .exec("SELECT DISTINCT endpoint FROM push_subscriptions WHERE owner_email = ?", cleanEmail)
      .toArray()
      .map((r) => String(r.endpoint));
    for (const endpoint of ownedEndpoints) {
      sql.exec("DELETE FROM push_deliveries WHERE endpoint = ?", endpoint);
    }
    sql.exec("DELETE FROM push_subscriptions WHERE owner_email = ?", cleanEmail);

    for (const {name:boxName,doName} of manifest.boxes) {
      cleanupBoxReferencesInRegistry({ services, boxName,doName });
    }

    services.cellRegistry.deleteCell(cleanEmail);
    sql.exec("DELETE FROM stars WHERE user_email = ?", cleanEmail);
    if (handle) {
      sql.exec("DELETE FROM forks WHERE actor_handle = ?", handle);
    }

    const sharedBoxes = listSharedBoxIdsForEmail(services, cleanEmail);
    const updatedIso = new Date(nowMs).toISOString();
    for (const rec of sharedBoxes) {
      const nextShared = rec.sharedWith.filter((e) => e !== cleanEmail);
      sql.exec(
        "UPDATE box_registry SET shared_with = ?, updated_at = ? WHERE id = ?",
        JSON.stringify(nextShared),
        updatedIso,
        rec.id
      );
    }

    sql.exec("DELETE FROM box_registry WHERE owner_email = ?", cleanEmail);
    sql.exec("DELETE FROM profiles WHERE email = ?", cleanEmail);
  }

  const verification = verifyRegistryAccountClean({
    services,
    email: cleanEmail,
    handle,
    boxNames: [...ownedBoxNames,...manifest.boxes.map(b=>`do:${b.doName}`)],
  });

  return {
    ok: verification.verifiedClean,
    status: verification.verifiedClean ? 200 : 500,
    email: cleanEmail,
    handle,
    avatarUrl: manifest.avatarUrl,
    revokedAtMs: revocation.revokedAtMs,
    deletedBoxes: manifest.boxes,
    deletedCounts: manifest.counts,
    registryVerification: verification,
  };
}

export function transferAndCleanAccountInRegistry({
  services,
  sourceEmail,
  targetEmail,
  targetSub = "",
  keepBoxNames = [],
  deleteBoxNames = [],
  keepAgentHandles = [],
  deleteAgentHandles = [],
  deleteSourceProfile = true,
  scope = "all",
  nowMs = Date.now(),
} = {}) {
  ensureAllRegistryStoresInitialized(services);
  const srcEmail = normalizeEmail(sourceEmail);
  const dstEmail = normalizeEmail(targetEmail);
  if (!srcEmail || !dstEmail || srcEmail === dstEmail) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_TRANSFER_EMAILS",
      error: "Distinct valid sourceEmail and targetEmail are required.",
    };
  }
  const sql = services?.sql || null;
  if (!sql) {
    return { ok: false, status: 500, code: "SQL_REQUIRED", error: "Registry SQL storage is required." };
  }
  const storeScope = scope === "primary" || scope === "crew" ? scope : "all";
  const sourceProfile = services.communityStore.getProfileByEmail(srcEmail);
  const targetProfile = services.communityStore.getProfileByEmail(dstEmail);
  if (storeScope !== "crew" && !targetProfile) {
    return {
      ok: false,
      status: 404,
      code: "TARGET_PROFILE_NOT_FOUND",
      error: `Target profile for ${dstEmail} was not found.`,
    };
  }
  const keepBoxesSet = new Set(normalizeBoxNameList(keepBoxNames));
  const deleteBoxesSet = new Set(normalizeBoxNameList(deleteBoxNames));
  const keepAgentsSet = new Set(normalizeBoxNameList(keepAgentHandles));
  const deleteAgentsSet = new Set(normalizeBoxNameList(deleteAgentHandles));

  const sourceBoxes = listOwnedBoxRecords(services, srcEmail);
  const resolvedTargetSub =
    String(targetSub || "").trim() ||
    listOwnedBoxRecords(services, dstEmail)[0]?.ownerSub ||
    dstEmail;
  const nowIso = new Date(nowMs).toISOString();

  const transferredBoxes = [];
  const deletedBoxes = [];
  for (const box of sourceBoxes) {
    const cleanName = String(box.name || "").toLowerCase();
    if (keepBoxesSet.has(cleanName)) {
      sql.exec(
        "UPDATE box_registry SET owner_email = ?, owner_sub = ?, updated_at = ? WHERE id = ?",
        dstEmail,
        resolvedTargetSub,
        nowIso,
        box.id
      );
      transferredBoxes.push({ id: box.id, name: box.name, doName: box.doName });
    } else if (deleteBoxesSet.size === 0 || deleteBoxesSet.has(cleanName)) {
      cleanupBoxReferencesInRegistry({ services, boxName: box.name, doName: box.doName });
      sql.exec("DELETE FROM box_registry WHERE id = ?", box.id);
      deletedBoxes.push({ id: box.id, name: box.name, doName: box.doName });
    }
  }

  const sourceAgents = services.crewPassports.listAgents({ ownerEmail: srcEmail, includeRevoked: true });
  const transferredAgents = [];
  const deletedAgents = [];
  for (const agent of sourceAgents) {
    const cleanHandle = String(agent.handle || "").toLowerCase();
    if (keepAgentsSet.has(cleanHandle)) {
      sql.exec("UPDATE crew_agents SET owner_email = ? WHERE agent_id = ?", dstEmail, agent.agentId);
      sql.exec("UPDATE crew_grants SET owner_email = ? WHERE agent_id = ?", dstEmail, agent.agentId);
      sql.exec("UPDATE crew_verdicts SET owner_email = ? WHERE agent_id = ?", dstEmail, agent.agentId);
      sql.exec("UPDATE crew_audit_log SET owner_email = ? WHERE agent_id = ?", dstEmail, agent.agentId);
      transferredAgents.push({ agentId: agent.agentId, handle: agent.handle, role: agent.role });
    } else if (deleteAgentsSet.size === 0 || deleteAgentsSet.has(cleanHandle)) {
      sql.exec("DELETE FROM crew_verdict_nonces WHERE agent_id = ?", agent.agentId);
      sql.exec("DELETE FROM crew_verdicts WHERE agent_id = ?", agent.agentId);
      sql.exec("DELETE FROM crew_grants WHERE agent_id = ?", agent.agentId);
      sql.exec("DELETE FROM crew_audit_log WHERE agent_id = ?", agent.agentId);
      sql.exec("DELETE FROM crew_agents WHERE agent_id = ?", agent.agentId);
      deletedAgents.push({ agentId: agent.agentId, handle: agent.handle, role: agent.role });
    }
  }

  sql.exec("DELETE FROM stars WHERE user_email = ?", srcEmail);
  sql.exec("DELETE FROM push_subscriptions WHERE owner_email = ?", srcEmail);
  services.cellRegistry.deleteCell(srcEmail);
  if (deleteSourceProfile) {
    sql.exec("DELETE FROM profiles WHERE email = ?", srcEmail);
  }

  const verification = verifyRegistryAccountClean({
    services,
    email: srcEmail,
    handle: sourceProfile?.handle || "",
    boxNames: deletedBoxes.flatMap((b) => [b.name, b.doName,`do:${b.doName}`]),
  });

  return {
    ok: verification.verifiedClean,
    status: verification.verifiedClean ? 200 : 500,
    sourceEmail: srcEmail,
    sourceHandle: sourceProfile?.handle || "",
    targetEmail: dstEmail,
    targetHandle: targetProfile?.handle || "",
    transferredBoxes,
    deletedBoxes,
    transferredAgents,
    deletedAgents,
    registryVerification: verification,
  };
}

async function deleteR2PrefixAll(bucket, prefix) {
  if (!bucket || typeof bucket.list !== "function" || typeof bucket.delete !== "function") {
    return { deletedCount: 0, remainingCount: 0, available: false };
  }
  const cleanPrefix = String(prefix || "").trim();
  if (!cleanPrefix) {
    return { deletedCount: 0, remainingCount: 0, available: true };
  }
  let deletedCount = 0;
  let cursor;
  for (let page = 0; page < 50; page += 1) {
    const listed = await bucket.list({ prefix: cleanPrefix, limit: 500, ...(cursor ? { cursor } : {}) });
    const objects = Array.isArray(listed?.objects) ? listed.objects : [];
    const keys = objects.map((obj) => String(obj.key || "")).filter(Boolean);
    if (keys.length > 0) {
      await bucket.delete(keys);
      deletedCount += keys.length;
    }
    if (!listed?.truncated || !listed?.cursor) {break;}
    cursor = listed.cursor;
  }
  const verifyList = await bucket.list({ prefix: cleanPrefix, limit: 5 }).catch(() => ({ objects: [] }));
  const remainingCount = Array.isArray(verifyList?.objects) ? verifyList.objects.length : 0;
  return { deletedCount, remainingCount, available: true };
}

export async function purgeExternalBoxData({ env, boxName, doName, ownerHandle = "", scoped = false } = {}) {
  const cleanBox = String(scoped ? doName || "" : boxName || "").trim();
  if (scoped && !cleanBox) {return {ok:false,error:"Missing scoped box"};}
  const cleanDo = String(doName || cleanBox).trim();
  const cleanHandle = normalizeHandle(ownerHandle);

  let doPurged = true;
  let doVerifiedClean = true;
  if (env?.SPORE && cleanDo) {
    try {
      const stub = env.SPORE.get(env.SPORE.idFromName(cleanDo));
      const res = await stub.fetch(
        new Request(`${INTERNAL_ORIGIN}/reset?box=${encodeURIComponent(cleanDo)}&wipe=1&purge=1`, {
          method: "POST",
        })
      );
      const data = await res.json().catch(() => ({}));
      doPurged = Boolean(res.ok && data?.ok);
      doVerifiedClean = Boolean(data?.purged === true && data?.verifiedClean !== false);
    } catch {
      doPurged = false;
      doVerifiedClean = false;
    }
  }

  const gitTargets = normalizeBoxNameList([cleanDo, cleanBox]);
  const gitResults = [];
  for (const target of gitTargets) {
    gitResults.push(await deleteGitEngineRepo(env, target));
  }
  const gitVerifiedClean = gitResults.every((r) => r.ok && r.verifiedClean !== false);

  const r2Prefixes = new Set();
  if (cleanDo) {
    r2Prefixes.add(`boxes/${cleanDo}/`);
    r2Prefixes.add(`branch-swarm/${cleanDo}/`);
    if (!scoped) {r2Prefixes.add(`og/${cleanDo}`);}
  }
  if (cleanBox && cleanBox !== cleanDo) {
    r2Prefixes.add(`boxes/${cleanBox}/`);
    r2Prefixes.add(`branch-swarm/${cleanBox}/`);
    r2Prefixes.add(`og/${cleanBox}`);
  }
  if (cleanHandle && cleanBox) {
    r2Prefixes.add(`boards/${cleanHandle}/${cleanBox}.json`);
  }

  let r2Deleted = 0;
  let r2Remaining = 0;
  for (const prefix of r2Prefixes) {
    const res = await deleteR2PrefixAll(env?.SPORE_BINS, prefix);
    r2Deleted += res.deletedCount;
    r2Remaining += res.remainingCount;
  }

  return {
    ok: doPurged && doVerifiedClean && gitVerifiedClean && r2Remaining === 0,
    boxName: cleanBox,
    doName: cleanDo,
    doPurged,
    doVerifiedClean,
    gitVerifiedClean,
    gitResults,
    r2Deleted,
    r2Remaining,
  };
}

export async function purgeUserR2Artifacts({ env, email, handle = "", avatarUrl = "" } = {}) {
  const bucket = env?.SPORE_BINS;
  if (!bucket || typeof bucket.delete !== "function") {
    return { ok: true, available: false, deletedCount: 0, remainingCount: 0 };
  }
  let deletedCount = 0;
  let remainingCount = 0;
  const cleanAvatar = String(avatarUrl || "").trim();
  const avatarMatch = cleanAvatar.match(/^\/api\/avatars\/([a-zA-Z0-9._-]{4,120})$/);
  if (avatarMatch) {
    await bucket.delete(`avatars/${avatarMatch[1]}`).catch(() => {});
    deletedCount += 1;
  }
  const cleanEmail = normalizeEmail(email);
  if (cleanEmail) {
    const scope = await ownerScopeHash(cleanEmail);
    const scopeRes = await deleteR2PrefixAll(bucket, `avatars/${scope}-`);
    deletedCount += scopeRes.deletedCount;
    remainingCount += scopeRes.remainingCount;
  }
  const cleanHandle = normalizeHandle(handle);
  if (cleanHandle) {
    const boardRes = await deleteR2PrefixAll(bucket, `boards/${cleanHandle}/`);
    deletedCount += boardRes.deletedCount;
    remainingCount += boardRes.remainingCount;
  }
  return {
    ok: remainingCount === 0,
    available: true,
    deletedCount,
    remainingCount,
  };
}

export async function handleRegistryAccountRoute({ pathname, request, url, services }) {
  const method = String(request.method || "GET").toUpperCase();

  if (pathname === "/_registry/account/revoked" && method === "GET") {
    const email = url.searchParams.get("email") || "";
    const revokedAtMs = getAccountRevocationWatermark(services.sql, email);
    return Response.json({ ok: true, email: normalizeEmail(email), revokedAtMs });
  }

  if (pathname === "/_registry/account/manifest" && method === "GET") {
    const email = url.searchParams.get("email") || "";
    const manifest = buildAccountDeletionManifest({ services, email });
    return Response.json({ ok: true, manifest });
  }

  if (pathname === "/_registry/account/delete" && method === "POST") {
    const body = await request.json().catch(() => ({}));
    const result = purgeAccountInRegistry({
      services,
      email: body.email,
      nowMs: Number(body.nowMs || Date.now()),
      reason: body.reason || "user_delete",
    });
    return Response.json(result, { status: result.status || (result.ok ? 200 : 500) });
  }

  if (pathname === "/_registry/account/transfer-and-clean" && method === "POST") {
    const body = await request.json().catch(() => ({}));
    const result = transferAndCleanAccountInRegistry({
      services,
      sourceEmail: body.sourceEmail,
      targetEmail: body.targetEmail,
      targetSub: body.targetSub,
      keepBoxNames: body.keepBoxNames,
      deleteBoxNames: body.deleteBoxNames,
      keepAgentHandles: body.keepAgentHandles,
      deleteAgentHandles: body.deleteAgentHandles,
      deleteSourceProfile: body.deleteSourceProfile !== false,
      scope: body.scope || "all",
      nowMs: Number(body.nowMs || Date.now()),
    });
    return Response.json(result, { status: result.status || (result.ok ? 200 : 500) });
  }

  if (pathname === "/_registry/account/box-cleanup" && method === "POST") {
    const body = await request.json().catch(() => ({}));
    const result = cleanupBoxReferencesInRegistry({
      services,
      boxName: body.boxName,
      doName: body.doName,
    });
    return Response.json(result, { status: 200 });
  }

  return null;
}
