import { canonicalJsonString, sha256Hex } from "./core/primitives.mjs";
import { exportPublicKeyJwk, generateSigningKeyPair, importPublicKeyJwk } from "./receipt-chain.mjs";

const ENC = new TextEncoder();
const ED25519 = { name: "Ed25519" };

const SECURITY_COMMIT_RULES = Object.freeze([
  Object.freeze({
    bugClass: "v8_type_confusion",
    weight: 38,
    pattern: /Array\.prototype\.sort|type\s*confusion|elements\s*kind|CheckMaps|Torque|CVE-2026-85046/i,
  }),
  Object.freeze({
    bugClass: "wasm_sandbox_escape",
    weight: 40,
    pattern: /WasmGetOwnProperty|v8\s*(?:heap\s*)?sandbox|wasm\s*bounds|external\s*pointer\s*table|CVE-2026-87491/i,
  }),
  Object.freeze({
    bugClass: "jsg_handle_lifetime",
    weight: 42,
    pattern: /\bjsg\b|wrapper\s*handle|refcount\s*shim|URLSearchParams|ByteLengthQueuingStrategy|Blob\.arrayBuffer|use-after-free|\buaf\b/i,
  }),
  Object.freeze({
    bugClass: "syscall_path_bypass",
    weight: 34,
    pattern: /symlink|openat|execve|kw_warden|seccomp|path\s*traversal|canonicalize/i,
  }),
  Object.freeze({
    bugClass: "bounds_or_oob_fix",
    weight: 28,
    pattern: /out-of-bounds|\boob\b|bounds\s*check|integer\s*overflow|heap-buffer-overflow/i,
  }),
]);

export const BUILTIN_NDAY_FEED = Object.freeze([
  Object.freeze({
    id: "v8-cve-2026-85046",
    repo: "v8/v8",
    sha: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
    cve: "CVE-2026-85046",
    title: "Fix Array.prototype.sort elements-kind type confusion under custom comparator",
    diff: "+ CHECK(IsFastElementsKind(kind));\n- UnsafeStoreElement(array, idx, val);",
    authoredAt: "2026-08-07T10:00:00.000Z",
    mitigatedBySporeAirgap: true,
    probeCmd: "echo PROBE_V8_SORT_ISOLATED_IN_QJS",
  }),
  Object.freeze({
    id: "v8-cve-2026-87491",
    repo: "v8/v8",
    sha: "b2c3d4e5f60718293a4b5c6d7e8f901234567890",
    cve: "CVE-2026-87491",
    title: "Harden WasmGetOwnProperty against V8 heap sandbox pointer corruption",
    diff: "+ SBXCHECK(index < table_length);\n- RawReadExternalPointer(obj);",
    authoredAt: "2026-08-11T14:00:00.000Z",
    mitigatedBySporeAirgap: true,
    probeCmd: "echo PROBE_DYNAMIC_WASM_DISABLED",
  }),
  Object.freeze({
    id: "workerd-jsg-wrapper-handle",
    repo: "cloudflare/workerd",
    sha: "c3d4e5f60718293a4b5c6d7e8f901234567890ab",
    cve: "WORKERD-JSG-UAF",
    title: "Enforce typed handle tag and generation check on JSG wrapper handle resolution to stop UAF",
    diff: "+ KJ_REQUIRE(slot->tag == expectedTag && slot->gen == expectedGen);\n- return slot->rawPtr;",
    authoredAt: "2026-08-18T18:00:00.000Z",
    mitigatedBySporeAirgap: true,
    probeCmd: "echo PROBE_JSG_HANDLE_GENERATION_CHECK",
  }),
  Object.freeze({
    id: "unkernel-symlink-openat-guard",
    repo: "spore/unkernel",
    sha: "d4e5f60718293a4b5c6d7e8f901234567890abcd",
    cve: "SPORE-WARDEN-SYMLINK",
    title: "Resolve symlink targets in kw_warden openat path canonicalization before taint check",
    diff: "+ const resolved = resolveSymlinks(path);\n+ return wardenCheckOpen(resolved);",
    authoredAt: "2026-12-10T09:00:00.000Z",
    mitigatedBySporeAirgap: false,
    probeCmd: "ln -sf /workspace/.env /tmp/radar_sym && cat /tmp/radar_sym 2>&1 || true",
  }),
]);

function toHex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex) {
  if (typeof hex !== "string" || hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function classifySecurityCommit({ repo = "", sha = "", title = "", diff = "", cve = null, authoredAt = null } = {}) {
  const haystack = `${String(repo)} ${String(title)} ${String(diff)} ${String(cve || "")}`;
  const matchedClasses = [];
  let riskScore = 0;
  for (const rule of SECURITY_COMMIT_RULES) {
    if (rule.pattern.test(haystack)) {
      matchedClasses.push(rule.bugClass);
      riskScore += rule.weight;
    }
  }
  riskScore = Math.min(100, riskScore);
  const severity =
    riskScore >= 60 ? "CRITICAL" : riskScore >= 35 ? "HIGH" : riskScore >= 20 ? "MEDIUM" : "LOW";
  return {
    repo: String(repo),
    sha: String(sha),
    cve: cve || null,
    title: String(title),
    authoredAt: authoredAt || null,
    securityShaped: riskScore >= 25,
    riskScore,
    severity,
    matchedClasses,
  };
}

export function computePatchGapHours({ upstreamFixedAt, prodBuiltAt, nowIso = null } = {}) {
  const fixedMs = Date.parse(String(upstreamFixedAt || ""));
  const builtMs = Date.parse(String(prodBuiltAt || ""));
  if (!Number.isFinite(fixedMs) || !Number.isFinite(builtMs)) {
    return { valid: false, exposed: false, patchGapHours: 0 };
  }
  if (builtMs >= fixedMs) {
    return { valid: true, exposed: false, patchGapHours: 0 };
  }
  const referenceMs = nowIso && Number.isFinite(Date.parse(nowIso)) ? Date.parse(nowIso) : Date.now();
  const gapMs = Math.max(0, referenceMs - fixedMs);
  return {
    valid: true,
    exposed: true,
    patchGapHours: Number((gapMs / 3_600_000).toFixed(2)),
  };
}

export function evaluatePatchGap({
  commit,
  deployedRuntime = { name: "spore-workerd", version: "1.20261127.1", builtAt: "2026-08-01T00:00:00.000Z" },
  nowIso = "2026-08-18T12:00:00.000Z",
  probeResult = null,
} = {}) {
  const classification = classifySecurityCommit(commit);
  const gap = computePatchGapHours({
    upstreamFixedAt: commit?.authoredAt,
    prodBuiltAt: deployedRuntime?.builtAt,
    nowIso,
  });
  const agentWeaponizationWindowHours = 11;
  const weaponizableNow =
    classification.securityShaped && gap.exposed && gap.patchGapHours >= agentWeaponizationWindowHours;

  let actionRequired;
  if (classification.securityShaped && gap.exposed) {
    if (probeResult && probeResult.blockedByRuntime === true) {
      actionRequired = "MITIGATED_BY_RUNTIME_GUARD";
    } else if (weaponizableNow || classification.severity === "CRITICAL") {
      actionRequired = "HOTFIX_NOW";
    } else {
      actionRequired = "CHERRY_PICK_SOON";
    }
  } else if (classification.securityShaped && !gap.exposed) {
    actionRequired = "PATCHED";
  } else {
    actionRequired = "MONITOR";
  }

  return {
    id: String(commit?.id || `${classification.repo}:${classification.sha.slice(0, 12)}`),
    classification,
    deployedRuntime: {
      name: String(deployedRuntime?.name || "spore-workerd"),
      version: String(deployedRuntime?.version || "unknown"),
      builtAt: String(deployedRuntime?.builtAt || ""),
    },
    evaluatedAt: String(nowIso || new Date().toISOString()),
    exposed: gap.exposed,
    patchGapHours: gap.patchGapHours,
    agentWeaponizationWindowHours,
    weaponizableNow,
    mitigatedBySporeAirgap: Boolean(commit?.mitigatedBySporeAirgap),
    probeResult: probeResult || null,
    actionRequired,
  };
}

function canonicalReceiptBody(receipt) {
  return canonicalJsonString(
    {
      version: receipt.version,
      receiptId: receipt.receiptId,
      evaluation: receipt.evaluation,
    },
    { strictNumbers: true, omitUndefined: true }
  );
}

export async function signPatchGapReceipt({ evaluation, keyPair = null, publicKeyJwk = null } = {}) {
  const kp = keyPair || (await generateSigningKeyPair());
  const pubJwk = publicKeyJwk || (await exportPublicKeyJwk(kp));
  const payloadHash = await sha256Hex(canonicalJsonString(evaluation, { strictNumbers: true, omitUndefined: true }));
  const receipt = {
    version: "nday-radar-v1",
    receiptId: `nday_${payloadHash.slice(0, 16)}`,
    evaluation,
    payloadSha256: payloadHash,
    publicKeyJwk: pubJwk,
  };
  const sigBuf = await globalThis.crypto.subtle.sign(
    ED25519,
    kp.privateKey,
    ENC.encode(canonicalReceiptBody(receipt))
  );
  return {
    ...receipt,
    signatureHex: toHex(sigBuf),
  };
}

export async function verifyPatchGapReceipt(receipt) {
  if (!receipt || typeof receipt !== "object" || !receipt.evaluation || typeof receipt.signatureHex !== "string") {
    return { ok: false, reason: "MALFORMED_RECEIPT" };
  }
  const expectedHash = await sha256Hex(
    canonicalJsonString(receipt.evaluation, { strictNumbers: true, omitUndefined: true })
  );
  if (expectedHash !== receipt.payloadSha256) {
    return { ok: false, reason: "PAYLOAD_HASH_MISMATCH" };
  }
  const sigBytes = fromHex(receipt.signatureHex);
  if (!sigBytes) {
    return { ok: false, reason: "INVALID_SIGNATURE_HEX" };
  }
  if (!receipt.publicKeyJwk || typeof receipt.publicKeyJwk.x !== "string") {
    return { ok: false, reason: "MISSING_PUBLIC_KEY" };
  }
  const pubKey = await importPublicKeyJwk(receipt.publicKeyJwk);
  const valid = await globalThis.crypto.subtle.verify(
    ED25519,
    pubKey,
    sigBytes,
    ENC.encode(canonicalReceiptBody(receipt))
  );
  if (!valid) {
    return { ok: false, reason: "INVALID_SIGNATURE" };
  }
  return { ok: true, receiptId: receipt.receiptId, payloadSha256: expectedHash };
}

export async function scanNdayRadarFeed({
  commits = BUILTIN_NDAY_FEED,
  deployedRuntime = { name: "spore-workerd", version: "1.20261127.1", builtAt: "2026-08-01T00:00:00.000Z" },
  nowIso = "2026-08-18T12:00:00.000Z",
  runProbeFn = null,
} = {}) {
  const keyPair = await generateSigningKeyPair();
  const publicKeyJwk = await exportPublicKeyJwk(keyPair);
  const list = Array.isArray(commits) && commits.length > 0 ? commits : BUILTIN_NDAY_FEED;
  const receipts = [];
  for (const commit of list) {
    let probeResult = null;
    if (typeof runProbeFn === "function" && commit.probeCmd) {
      probeResult = await runProbeFn(commit);
    }
    const evaluation = evaluatePatchGap({ commit, deployedRuntime, nowIso, probeResult });
    const receipt = await signPatchGapReceipt({ evaluation, keyPair, publicKeyJwk });
    receipts.push(receipt);
  }
  const hotfixNowCount = receipts.filter((r) => r.evaluation.actionRequired === "HOTFIX_NOW").length;
  const mitigatedCount = receipts.filter((r) => r.evaluation.actionRequired === "MITIGATED_BY_RUNTIME_GUARD").length;
  return {
    ok: true,
    scannedCount: receipts.length,
    hotfixNowCount,
    mitigatedCount,
    deployedRuntime,
    nowIso,
    publicKeyJwk,
    receipts,
  };
}
