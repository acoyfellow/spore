import { getDefaultWardenBitproof } from "./bitproof-model.mjs";
import { computeWorkspaceDiff } from "./box-diff.mjs";
import { sha256Hex } from "./core/primitives.mjs";
import { runTriadReleaseGate } from "./rail-triad.mjs";
import {
  appendSignedReceipt,
  exportPublicKeyJwk,
  generateSigningKeyPair,
} from "./receipt-chain.mjs";
import { auditStaticHtmlDeterministic } from "./scout-engine.mjs";

export const BRANCH_STATES = Object.freeze(["building", "ready for human", "killed"]);

export function deriveBranchLifecycleState({ passed = false, killed = false } = {}) {
  if (killed) {return "killed";}
  return passed ? "ready for human" : "building";
}

const SLASH = String.fromCharCode(47);
const INTERNAL_ORIGIN = ["https:", "", "spore.internal"].join(SLASH);

function normalizeFileMap(input) {
  const out = new Map();
  if (!input) {return out;}
  const entries = input instanceof Map ? [...input.entries()] : Object.entries(input);
  for (const [k, v] of entries) {
    const clean = String(k || "").replace(/^\/+/, "");
    if (!clean || clean.startsWith(".spore/")) {continue;}
    const text =
      typeof v === "string"
        ? v
        : v instanceof Uint8Array
          ? new TextDecoder().decode(v)
          : v && typeof v === "object" && typeof v.content === "string"
            ? v.content
            : "";
    out.set(clean, text);
  }
  return out;
}

export async function computeWorkspaceTreeHash(fileMap) {
  const map = normalizeFileMap(fileMap);
  const paths = [...map.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const parts = [];
  for (const p of paths) {
    const digest = await sha256Hex(map.get(p) ?? "");
    parts.push(`${p}:${digest}`);
  }
  return sha256Hex(parts.join("\n"));
}

export async function computeBranchMergePlan({
  baseBox = "main",
  branchBox = "branch",
  baseFiles = {},
  headFiles = {},
  expectedBaseHash = "",
  requireExpectedBaseHash = false,
} = {}) {
  const baseMap = normalizeFileMap(baseFiles);
  const headMap = normalizeFileMap(headFiles);
  const [baseTreeHash, headTreeHash] = await Promise.all([
    computeWorkspaceTreeHash(baseMap),
    computeWorkspaceTreeHash(headMap),
  ]);

  const cleanExpected = String(expectedBaseHash || "").trim();
  if (requireExpectedBaseHash && !cleanExpected) {
    return {
      ok: false,
      status: 409,
      code: "MISSING_BASE_HASH",
      staleBase: true,
      error: "expectedBaseHash is required for CAS trunk merge.",
      baseBox: String(baseBox),
      branchBox: String(branchBox),
      expectedBaseHash: "",
      actualBaseHash: baseTreeHash,
      headTreeHash,
    };
  }

  if (cleanExpected && cleanExpected !== baseTreeHash) {
    return {
      ok: false,
      status: 409,
      code: "MERGE_CONFLICT",
      staleBase: true,
      error: "Base branch moved since this branch was checked. Rebase or re-check before merging.",
      baseBox: String(baseBox),
      branchBox: String(branchBox),
      expectedBaseHash: cleanExpected,
      actualBaseHash: baseTreeHash,
      headTreeHash,
    };
  }

  const diff = computeWorkspaceDiff({
    base: baseBox,
    head: branchBox,
    baseFiles: baseMap,
    headFiles: headMap,
  });

  const put = [];
  const del = [];
  for (const entry of diff.files) {
    if (entry.status === "deleted") {
      del.push(entry.path);
    } else if (headMap.has(entry.path)) {
      put.push({ path: entry.path, content: headMap.get(entry.path) ?? "" });
    }
  }

  return {
    ok: true,
    status: 200,
    baseBox: String(baseBox),
    branchBox: String(branchBox),
    baseTreeHash,
    headTreeHash,
    diff,
    operations: { put, del },
  };
}

export async function runBranchCheckGate({
  branchBox = "branch",
  baseBox = "main",
  fileMap = {},
  kwWardenStatus = null,
  signingKeyPair = null,
  typecheckResult = null,
} = {}) {
  const normalized = normalizeFileMap(fileMap);
  const headTreeHash = await computeWorkspaceTreeHash(normalized);
  const checks = [];

  const bitproofModel = await getDefaultWardenBitproof();
  const triad = await runTriadReleaseGate({ fileMap: normalized, model: bitproofModel });
  const triadOk = Boolean(triad && triad.ok !== false && triad.verdict !== "REJECT");
  checks.push({
    id: "triad-gate",
    label: "Triad release gate (zero-container, syntax, lockfile)",
    ok: triadOk,
    detail: triadOk
      ? `PASS (${normalized.size} files scanned)`
      : String(triad?.reason || triad?.verdict || "Triad gate rejected workspace"),
  });

  const wardenTainted = Boolean(
    kwWardenStatus &&
      (kwWardenStatus.tainted === true ||
        kwWardenStatus.exfilBlocked === true ||
        Number(kwWardenStatus.blockedCount || 0) > 0)
  );
  checks.push({
    id: "kw-warden",
    label: "kw_warden zero-exfil taint lattice",
    ok: !wardenTainted,
    detail: wardenTainted
      ? "FAIL (secret taint or exfil violation recorded)"
      : "PASS (clean taint label)",
  });

  const indexHtml = normalized.get("index.html") || normalized.get("public/index.html") || "";
  if (indexHtml) {
    const scout = auditStaticHtmlDeterministic({
      route: `/apps/spore/${encodeURIComponent(String(branchBox))}/`,
      html: indexHtml,
    });
    const criticalFindings = (scout.findings || []).filter(
      (f) => f.severity === "critical" || f.severity === "high"
    );
    const scoutOk = criticalFindings.length === 0;
    checks.push({
      id: "scout-preview",
      label: "Scout HTML & accessibility check",
      ok: scoutOk,
      detail: scoutOk
        ? `PASS (grade ${scout.grade || "A"}, ${scout.findings?.length || 0} low/med notes)`
        : `FAIL (${criticalFindings.length} high/critical findings)`,
    });
  } else {
    checks.push({
      id: "scout-preview",
      label: "Scout HTML & accessibility check",
      ok: true,
      detail: "PASS (headless workspace, no index.html)",
    });
  }

  if (typecheckResult) {
    const tsOk = Boolean(typecheckResult.ok);
    const diagCount = Array.isArray(typecheckResult.diagnostics) ? typecheckResult.diagnostics.length : 0;
    checks.push({
      id: "tsc-rs",
      label: `TypeScript check (${typecheckResult.engine || "tsc-rs"})`,
      ok: tsOk,
      detail: tsOk ? "PASS (0 type diagnostics)" : `FAIL (${diagCount} type diagnostics)`,
    });
  }

  const passed = checks.every((c) => c.ok);
  const lifecycleState = deriveBranchLifecycleState({ passed });
  const keyPair = signingKeyPair || (await generateSigningKeyPair());
  const publicKeyJwk = await exportPublicKeyJwk(keyPair);
  const checkedAt = new Date().toISOString();
  const receipt = await appendSignedReceipt(
    [],
    {
      beforeTreeHash: headTreeHash,
      cmd: `branch-check ${String(branchBox)} -> ${String(baseBox)}`,
      exitCode: passed ? 0 : 1,
      wardenVerdict: {
        verdict: passed ? "ALLOW" : "DENY",
        lifecycleState,
      },
      afterTreeHash: headTreeHash,
      proofs: {
        kind: "branch-check-gate",
        branchBox: String(branchBox),
        baseBox: String(baseBox),
        lifecycleState,
        checks: checks.map((c) => ({ id: c.id, ok: c.ok, detail: c.detail })),
        checkedAt,
      },
    },
    keyPair.privateKey
  );

  return {
    ok: true,
    passed,
    verdict: passed ? "CHECK_PASS" : "CHECK_FAIL",
    lifecycleState,
    branchBox: String(branchBox),
    baseBox: String(baseBox),
    headTreeHash,
    checkedAt,
    checks,
    receipt,
    publicKeyJwk,
  };
}

export async function applyMergeOperationsToDo({ env, baseBox, operations }) {
  const stub = env.SPORE.get(env.SPORE.idFromName(baseBox));
  const applied = { put: [], del: [] };
  for (const item of operations.put || []) {
    const encodedPath = String(item.path)
      .split(SLASH)
      .filter(Boolean)
      .map((seg) => encodeURIComponent(seg))
      .join(SLASH);
    const res = await stub.fetch(
      new Request(`${INTERNAL_ORIGIN}/files/${encodedPath}?box=${encodeURIComponent(baseBox)}`, {
        method: "PUT",
        headers: { "content-type": "text/plain; charset=utf-8", "x-spore-box": baseBox },
        body: item.content,
      })
    );
    if (!res.ok) {
      return { ok: false, status: res.status, error: `Failed to write ${item.path} into ${baseBox}` };
    }
    applied.put.push(item.path);
  }
  for (const delPath of operations.del || []) {
    const encodedPath = String(delPath)
      .split(SLASH)
      .filter(Boolean)
      .map((seg) => encodeURIComponent(seg))
      .join(SLASH);
    await stub
      .fetch(
        new Request(`${INTERNAL_ORIGIN}/files/${encodedPath}?box=${encodeURIComponent(baseBox)}`, {
          method: "DELETE",
          headers: { "x-spore-box": baseBox },
        })
      )
      .catch(() => null);
    applied.del.push(delPath);
  }
  return { ok: true, applied };
}

export async function computeThreeWayBranchMerge({
  baseBox = "main",
  branchBox = "branch",
  forkBaseFiles = {},
  currentBaseFiles = {},
  branchFiles = {},
} = {}) {
  const forkMap = normalizeFileMap(forkBaseFiles);
  const currentMap = normalizeFileMap(currentBaseFiles);
  const branchMap = normalizeFileMap(branchFiles);

  const allPaths = new Set([...forkMap.keys(), ...currentMap.keys(), ...branchMap.keys()]);
  const sortedPaths = [...allPaths].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const merged = new Map();
  const conflicts = [];

  for (const p of sortedPaths) {
    const inFork = forkMap.has(p);
    const inCurr = currentMap.has(p);
    const inBranch = branchMap.has(p);
    const vFork = inFork ? forkMap.get(p) : null;
    const vCurr = inCurr ? currentMap.get(p) : null;
    const vBranch = inBranch ? branchMap.get(p) : null;

    const trunkChanged = inCurr !== inFork || vCurr !== vFork;
    const branchChanged = inBranch !== inFork || vBranch !== vFork;

    if (!trunkChanged && !branchChanged) {
      if (inCurr) {merged.set(p, vCurr);}
    } else if (trunkChanged && !branchChanged) {
      if (inCurr) {merged.set(p, vCurr);}
    } else if (!trunkChanged && branchChanged) {
      if (inBranch) {merged.set(p, vBranch);}
    } else if (inCurr === inBranch && vCurr === vBranch) {
      if (inCurr) {merged.set(p, vCurr);}
    } else {
      conflicts.push({
        path: p,
        trunkStatus: !inCurr ? "deleted" : inFork ? "modified" : "added",
        branchStatus: !inBranch ? "deleted" : inFork ? "modified" : "added",
      });
    }
  }

  const [currentBaseHash, mergedTreeHash] = await Promise.all([
    computeWorkspaceTreeHash(currentMap),
    computeWorkspaceTreeHash(merged),
  ]);

  if (conflicts.length > 0) {
    return {
      ok: false,
      status: 409,
      code: "TRUE_MERGE_CONFLICT",
      error: `Conflicting edits on ${conflicts.length} file(s): ${conflicts.map((c) => c.path).join(", ")}`,
      baseBox: String(baseBox),
      branchBox: String(branchBox),
      currentBaseHash,
      conflicts,
    };
  }

  const plan = await computeBranchMergePlan({
    baseBox,
    branchBox,
    baseFiles: currentMap,
    headFiles: merged,
    expectedBaseHash: currentBaseHash,
    requireExpectedBaseHash: true,
  });

  return {
    ...plan,
    rebased: true,
    mergedFiles: merged,
    mergedTreeHash,
  };
}

export class TrunkMergeQueue {
  constructor() {
    this.tails = new Map();
    this.stats = new Map();
  }

  enqueue(trunkKey, task) {
    const key = String(trunkKey || "main").trim().toLowerCase();
    const prev = this.tails.get(key) || Promise.resolve();
    const next = prev
      .catch(() => {})
      .then(async () => {
        const entry = this.stats.get(key) || { completed: 0, rejected: 0 };
        try {
          const result = await task();
          if (result && result.ok === false) {
            entry.rejected += 1;
          } else {
            entry.completed += 1;
          }
          this.stats.set(key, entry);
          return result;
        } catch (err) {
          entry.rejected += 1;
          this.stats.set(key, entry);
          throw err;
        }
      });
    const settled = next.then(
      () => {},
      () => {}
    );
    this.tails.set(key, settled);
    return next;
  }

  getStats(trunkKey) {
    const key = String(trunkKey || "main").trim().toLowerCase();
    return { ...(this.stats.get(key) || { completed: 0, rejected: 0 }) };
  }
}

