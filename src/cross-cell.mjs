import { getDefaultWardenBitproof } from "./bitproof-model.mjs";
import { isValidCellUrl } from "./cell/proxy.mjs";
import { normalizeWorkspacePath, sanitizeRegistryBoxName, sha256Hex } from "./core/primitives.mjs";
import { sealCommitImprint } from "./imprint.mjs";
import { DEFAULT_RAIL_CONFIG, evaluateRailChecks } from "./rail-gate.mjs";
import { runTriadReleaseGate } from "./rail-triad.mjs";

const MAX_PROPOSAL_FILES = 64;
const MAX_PROPOSAL_BYTES = 512 * 1024;
const ENCODER = new TextEncoder();
const INTERNAL_ORIGIN = ["https:", "", "spore.internal"].join("/");
export const CROSS_CELL_GATE_RUNNERS = ["qjs", "node", "sh", "bash"];
export const CROSS_CELL_RERUN_TIMEOUT_MS = 15_000;

export function validateCrossCellGateCommand(command, files = {}) {
  const cmd = String(command || "").trim();
  if (!cmd) return { ok: false, error: "gateCommand is required" };
  if (cmd.length > 200) return { ok: false, error: "gateCommand exceeds 200 characters" };
  if (/[;&|><$`\\\n\r]/.test(cmd) || cmd.includes("$(")) {
    return { ok: false, error: "gateCommand must be a single command with no shell operators" };
  }
  const parts = cmd.split(/\s+/);
  const [runner, script, ...rest] = parts;
  if (!CROSS_CELL_GATE_RUNNERS.includes(runner)) {
    return { ok: false, error: `gateCommand runner must be one of: ${CROSS_CELL_GATE_RUNNERS.join(", ")}` };
  }
  if (!script || script.startsWith("-")) {
    return { ok: false, error: "gateCommand must name a script file from the proposal" };
  }
  const scriptPath = script.replace(/^\.\//, "").replace(/^\/workspace\//, "");
  if (!Object.hasOwn(files, scriptPath)) {
    return { ok: false, error: `gateCommand script ${script} is not in the proposal files` };
  }
  if (rest.some((arg) => !/^[A-Za-z0-9._/:=@-]+$/.test(arg))) {
    return { ok: false, error: "gateCommand arguments must be plain tokens" };
  }
  return { ok: true, command: cmd, runner, scriptPath };
}

function slugifyBranch(raw) {
  const clean = String(raw || "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9-]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, 28);
  return clean || "proposal";
}

export function crossCellCanonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(crossCellCanonical).join(",") + "]";
  const keys = Object.keys(value).sort((a, b) => a.localeCompare(b));
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + crossCellCanonical(value[k])).join(",") + "}";
}

export function crossCellSigningPayload(fields) {
  return crossCellCanonical({
    sourceCellUrl: fields.sourceCellUrl,
    sourceBox: fields.sourceBox,
    targetBox: fields.targetBox,
    branchSlug: fields.branchSlug,
    baseSha: fields.baseSha || "",
    digest: fields.digest,
    expiresAt: fields.expiresAt || "",
    nonce: fields.nonce || "",
    proofOutputHash: fields.proofOutputHash || "",
    gateCommand: fields.gateCommand || "",
  });
}

export async function computeCrossCellBoundHash(fields) {
  return sha256Hex(crossCellSigningPayload(fields));
}

function base64UrlToBytes(text) {
  const b64 = String(text || "").replaceAll("-", "+").replaceAll("_", "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export async function verifyCrossCellSignature(proposal) {
  if (!proposal.signature || !proposal.publicKeyJwk) {
    return { ok: false, detail: "missing signature or public key" };
  }
  try {
    const key = await crypto.subtle.importKey("jwk", proposal.publicKeyJwk, { name: "Ed25519" }, false, ["verify"]);
    const ok = await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      base64UrlToBytes(proposal.signature),
      ENCODER.encode(crossCellSigningPayload(proposal)),
    );
    return { ok, detail: ok ? "Ed25519 signature verified" : "Ed25519 signature invalid" };
  } catch (error) {
    return { ok: false, detail: `signature verify error: ${String(error?.message || error)}` };
  }
}

export async function validateCrossCellProposal(payload) {
  if (!payload || typeof payload !== "object") {
    return { ok: false, status: 400, code: "INVALID_PAYLOAD", error: "Proposal body must be a JSON object." };
  }
  const sourceCellUrl = String(payload.sourceCellUrl || "").trim();
  if (!isValidCellUrl(sourceCellUrl)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_SOURCE_CELL",
      error: "sourceCellUrl must be a public HTTPS Spore cell URL.",
    };
  }
  const sourceBox = sanitizeRegistryBoxName(payload.sourceBox);
  const targetBox = sanitizeRegistryBoxName(payload.targetBox);
  if (!sourceBox || !targetBox) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_BOX_NAME",
      error: "sourceBox and targetBox must be valid Spore box names.",
    };
  }
  const title = String(payload.title || "").trim().slice(0, 160);
  if (!title) {
    return { ok: false, status: 400, code: "MISSING_TITLE", error: "Proposal title is required." };
  }
  const rawFiles = payload.files;
  if (!rawFiles || typeof rawFiles !== "object" || Array.isArray(rawFiles)) {
    return { ok: false, status: 400, code: "MISSING_FILES", error: "Proposal files map is required." };
  }
  const entries = Object.entries(rawFiles);
  if (entries.length === 0 || entries.length > MAX_PROPOSAL_FILES) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_FILE_COUNT",
      error: `Proposal must include between 1 and ${MAX_PROPOSAL_FILES} files.`,
    };
  }
  const files = {};
  let totalBytes = 0;
  for (const [rawPath, rawContent] of entries) {
    let cleanPath;
    try {
      cleanPath = normalizeWorkspacePath(rawPath, {
        allowRoot: false,
        leadingSlash: false,
        rejectEncodedTraversal: true,
      });
    } catch {
      return {
        ok: false,
        status: 400,
        code: "INVALID_FILE_PATH",
        error: `Invalid workspace path: ${String(rawPath)}`,
      };
    }
    const content = typeof rawContent === "string" ? rawContent : String(rawContent ?? "");
    totalBytes += ENCODER.encode(content).byteLength;
    if (totalBytes > MAX_PROPOSAL_BYTES) {
      return {
        ok: false,
        status: 413,
        code: "PROPOSAL_TOO_LARGE",
        error: `Proposal exceeds ${MAX_PROPOSAL_BYTES} bytes.`,
      };
    }
    files[cleanPath] = content;
  }

  const branchSlug = slugifyBranch(payload.branch || title);
  const author = String(payload.author || "federated-peer").trim().slice(0, 80);
  const baseSha = String(payload.baseSha || "").trim().slice(0, 64);
  const canonicalKey = JSON.stringify({
    sourceCellUrl,
    sourceBox,
    targetBox,
    branchSlug,
    title,
    files: Object.keys(files).sort((a, b) => a.localeCompare(b)).map((k) => [k, files[k]]),
  });
  const digest = await sha256Hex(canonicalKey);
  const expiresAt = String(payload.expiresAt || "").trim().slice(0, 40);
  const nonce = String(payload.nonce || "").trim().slice(0, 80);
  const signature = String(payload.signature || "").trim().slice(0, 512);
  const proofOutputHash = String(payload.proofOutputHash || "").trim().toLowerCase().slice(0, 64);
  const gateCommand = String(payload.gateCommand || "").trim().slice(0, 200);
  if (Boolean(gateCommand) !== Boolean(proofOutputHash)) {
    return {
      ok: false,
      status: 400,
      code: "INCOMPLETE_PROOF_CLAIM",
      error: "gateCommand and proofOutputHash must be supplied together.",
    };
  }
  if (gateCommand) {
    const gateCheck = validateCrossCellGateCommand(gateCommand, files);
    if (!gateCheck.ok) {
      return { ok: false, status: 400, code: "INVALID_GATE_COMMAND", error: gateCheck.error };
    }
  }
  const publicKeyJwk = payload.publicKeyJwk && typeof payload.publicKeyJwk === "object" && !Array.isArray(payload.publicKeyJwk)
    ? payload.publicKeyJwk
    : null;
  const boundHash = await computeCrossCellBoundHash({
    sourceCellUrl,
    sourceBox,
    targetBox,
    branchSlug,
    baseSha,
    digest,
    expiresAt,
    nonce,
    proofOutputHash,
    gateCommand,
  });
  if (payload.boundHash && String(payload.boundHash).toLowerCase() !== boundHash) {
    return {
      ok: false,
      status: 400,
      code: "BOUND_HASH_MISMATCH",
      error: "boundHash does not match proposal content.",
    };
  }
  const proposalId = `fed-${digest.slice(0, 12)}`;
  const sourceHost = new URL(sourceCellUrl).host;

  return {
    ok: true,
    proposal: {
      proposalId,
      digest,
      sourceCellUrl,
      sourceHost,
      sourceBox,
      targetBox,
      branchSlug,
      title,
      author,
      baseSha,
      expiresAt,
      nonce,
      signature,
      publicKeyJwk,
      proofOutputHash,
      gateCommand,
      boundHash,
      files,
      fileCount: Object.keys(files).length,
      totalBytes,
    },
  };
}

export async function evaluateCrossCellProofGate({ proposal, env = null }) {
  const checks = [];
  const fileMap = proposal.files || {};
  const entries = Object.entries(fileMap);

  const containerViolation = entries.find(([, body]) =>
    /@cloudflare\/sandbox|\bcontainers\s*:\s*\[/i.test(body)
  );
  checks.push({
    name: "zero_containers",
    pass: !containerViolation,
    detail: containerViolation ? `Disallowed container reference in ${containerViolation[0]}` : "Zero-container invariant intact",
  });

  const secretPattern = new RegExp(
    String.raw`(AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{24,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)`
  );
  const secretViolation = entries.find(([, body]) => secretPattern.test(body));
  checks.push({
    name: "secret_hygiene",
    pass: !secretViolation,
    detail: secretViolation ? `Potential secret detected in ${secretViolation[0]}` : "No leaked credentials found",
  });

  const rail = await evaluateRailChecks({ fileMap, railConfig: DEFAULT_RAIL_CONFIG });
  const railChecks = Array.isArray(rail?.checks) ? rail.checks : [];
  for (const rc of railChecks) {
    checks.push({
      name: `rail:${rc.id || rc.name || "check"}`,
      pass: Boolean(rc.pass ?? rc.ok),
      detail: String(rc.detail || rc.message || ""),
    });
  }
  const triad = await runTriadReleaseGate({ fileMap, model: await getDefaultWardenBitproof() });
  const stageEntries = Object.entries(triad?.stages || {});
  for (const [stageName, stageVal] of stageEntries) {
    checks.push({
      name: `triad:${stageName}`,
      pass: Boolean(stageVal?.ok),
      detail: Array.isArray(stageVal?.blockedReasons) && stageVal.blockedReasons.length
        ? stageVal.blockedReasons.join("; ")
        : `${stageName} verified`,
    });
  }
  if (!triad?.ok && stageEntries.length === 0) {
    checks.push({
      name: "triad:gate",
      pass: false,
      detail: String(triad?.blockedReasons?.join("; ") || "Triad release gate rejected proposal"),
    });
  }

  const requireSignature = Boolean(env?.CROSS_CELL_REQUIRE_SIGNATURE);
  if (proposal.signature || requireSignature) {
    const verified = await verifyCrossCellSignature(proposal);
    checks.push({ name: "cell_signature", pass: verified.ok, detail: verified.detail });
  }
  if (proposal.expiresAt) {
    const expiry = Date.parse(proposal.expiresAt);
    const inWindow = Number.isFinite(expiry) && expiry > Date.now();
    const hasNonce = Boolean(proposal.nonce);
    const pass = inWindow && hasNonce;
    const detail = pass
      ? "envelope inside replay window"
      : inWindow
        ? "envelope missing nonce"
        : "envelope expired";
    checks.push({ name: "envelope_expiry", pass, detail });
  } else if (requireSignature) {
    checks.push({ name: "envelope_expiry", pass: false, detail: "signed envelope must carry expiresAt and nonce" });
  }
  const claimsProof = Boolean(proposal.gateCommand && proposal.proofOutputHash);
  if (claimsProof || requireSignature) {
    const envelopeFailed = checks.some(
      (c) => !c.pass && (c.name === "cell_signature" || c.name === "envelope_expiry" || c.name === "secret_hygiene" || c.name === "zero_containers"),
    );
    const gateCheck = claimsProof ? validateCrossCellGateCommand(proposal.gateCommand, fileMap) : null;
    if (!claimsProof) {
      checks.push({
        name: "target_gate_rerun",
        pass: false,
        detail: "signed proposal must carry gateCommand and proofOutputHash for target re-run",
      });
    } else if (!gateCheck.ok) {
      checks.push({ name: "target_gate_rerun", pass: false, detail: `gate command off allowlist: ${gateCheck.error}` });
    } else if (envelopeFailed) {
      checks.push({
        name: "target_gate_rerun",
        pass: false,
        detail: "not run: envelope failed verification before any code runs",
      });
    } else if (typeof env?.CROSS_CELL_RERUN !== "function") {
      checks.push({
        name: "target_gate_rerun",
        pass: false,
        detail: "target re-run executor unavailable: failing closed",
      });
    } else {
      let rerun = null;
      let rerunError = "";
      try {
        rerun = await env.CROSS_CELL_RERUN({ proposal });
      } catch (error) {
        rerunError = String(error?.message || error);
      }
      const outputHash = rerun?.output !== undefined && rerun?.output !== null ? await sha256Hex(String(rerun.output)) : "";
      const pass = rerun?.exitCode === 0 && outputHash === proposal.proofOutputHash;
      checks.push({
        name: "target_gate_rerun",
        pass,
        detail: pass
          ? "target re-run matched receipt"
          : rerunError
            ? `target re-run executor error: ${rerunError}`
            : `target re-run failed exit=${rerun?.exitCode} outputHashMatch=${outputHash === proposal.proofOutputHash}`,
      });
    }
  }

  const imprint = await sealCommitImprint({
    boxName: proposal.targetBox,
    commitOid: proposal.proposalId,
    fileMap,
    env,
  });
  checks.push({
    name: "imprint_seal",
    pass: Boolean(imprint.ok && imprint.sealHash),
    detail: `seal=${String(imprint.sealHash || "").slice(0, 16)} engine=${imprint.hashEngine}`,
  });

  const failedChecks = checks.filter((c) => !c.pass);
  return {
    pass: failedChecks.length === 0,
    verdict: failedChecks.length === 0 ? "PASS" : "BLOCKED",
    sealHash: imprint.sealHash,
    hashEngine: imprint.hashEngine,
    checks,
    failedChecks,
  };
}

export function createCrossCellRerunExecutor(env, branchBox, options = {}) {
  if (!env?.SPORE || typeof env.SPORE.idFromName !== "function") return null;
  const timeoutMs = Number(options.timeoutMs) > 0 ? Math.min(Number(options.timeoutMs), 30_000) : CROSS_CELL_RERUN_TIMEOUT_MS;
  const stub = env.SPORE.get(env.SPORE.idFromName(branchBox));
  const executor = async ({ proposal }) => {
    const gateCheck = validateCrossCellGateCommand(proposal.gateCommand, proposal.files || {});
    if (!gateCheck.ok) {
      return { exitCode: -1, output: "", error: gateCheck.error };
    }
    for (const [relPath, content] of Object.entries(proposal.files || {})) {
      const encodedPath = relPath.split("/").map(encodeURIComponent).join("/");
      const put = await stub.fetch(
        new Request(`${INTERNAL_ORIGIN}/files/${encodedPath}?box=${encodeURIComponent(branchBox)}`, {
          method: "PUT",
          headers: { "content-type": "text/plain; charset=utf-8", "x-spore-box": branchBox },
          body: content,
        })
      );
      if (!put.ok) {
        return { exitCode: -1, output: "", error: `materialize failed for ${relPath}: ${put.status}` };
      }
    }
    executor.materialized = true;
    const res = await stub.fetch(
      new Request(`${INTERNAL_ORIGIN}/exec?box=${encodeURIComponent(branchBox)}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-spore-box": branchBox },
        body: JSON.stringify({ cmd: gateCheck.command, cwd: "/workspace", timeoutMs }),
      })
    );
    const result = await res.json().catch(() => null);
    if (!result || typeof result !== "object") {
      return { exitCode: -1, output: "", error: `exec returned no result: ${res.status}` };
    }
    return {
      exitCode: Number(result.exitCode ?? (res.ok ? 0 : -1)),
      output: String(result.stdout || ""),
      stderr: String(result.stderr || ""),
      blocked: Boolean(result.blocked),
    };
  };
  executor.materialized = false;
  return executor;
}

export async function materializeCrossCellProposal({ env, payload }) {
  const validated = await validateCrossCellProposal(payload);
  if (!validated.ok) {
    return validated;
  }
  const proposal = validated.proposal;
  const branchBox = `${proposal.targetBox}--fed-${proposal.branchSlug}-${proposal.digest.slice(0, 6)}`.slice(0, 63);
  const rerunExecutor = typeof env?.CROSS_CELL_RERUN === "function"
    ? env.CROSS_CELL_RERUN
    : createCrossCellRerunExecutor(env, branchBox);
  const gateEnv = rerunExecutor ? { ...env, CROSS_CELL_RERUN: rerunExecutor } : env;
  const proof = await evaluateCrossCellProofGate({ proposal, env: gateEnv });
  if (!proof.pass) {
    if (rerunExecutor?.materialized && env?.SPORE && typeof env.SPORE.idFromName === "function") {
      const stub = env.SPORE.get(env.SPORE.idFromName(branchBox));
      await stub
        .fetch(new Request(`${INTERNAL_ORIGIN}/reset?box=${encodeURIComponent(branchBox)}&wipe=1`, { method: "POST" }))
        .catch(() => {});
    }
    return {
      ok: false,
      status: 422,
      code: "PROOF_GATE_FAILED",
      error: "Cross-cell proposal blocked by target proof gate.",
      proposalId: proposal.proposalId,
      proof,
    };
  }

  const receipt = {
    v: 1,
    kind: "cross-cell-branch-pr",
    proposalId: proposal.proposalId,
    parentBox: proposal.targetBox,
    branchBox,
    sourceCellUrl: proposal.sourceCellUrl,
    sourceBox: proposal.sourceBox,
    title: proposal.title,
    author: proposal.author,
    baseSha: proposal.baseSha,
    boundHash: proposal.boundHash,
    digest: proposal.digest,
    fileCount: proposal.fileCount,
    totalBytes: proposal.totalBytes,
    proof,
    materializedAt: new Date().toISOString(),
  };

  if (env?.SPORE && typeof env.SPORE.idFromName === "function") {
    const stub = env.SPORE.get(env.SPORE.idFromName(branchBox));
    const filesAlreadyMaterialized = Boolean(rerunExecutor?.materialized);
    for (const [relPath, content] of filesAlreadyMaterialized ? [] : Object.entries(proposal.files)) {
      const encodedPath = relPath.split("/").map(encodeURIComponent).join("/");
      await stub.fetch(
        new Request(`${INTERNAL_ORIGIN}/files/${encodedPath}?box=${encodeURIComponent(branchBox)}`, {
          method: "PUT",
          headers: { "content-type": "text/plain; charset=utf-8", "x-spore-box": branchBox },
          body: content,
        })
      );
    }
    await stub.fetch(
      new Request(`${INTERNAL_ORIGIN}/files/FEDERATION_PROPOSAL.json?box=${encodeURIComponent(branchBox)}`, {
        method: "PUT",
        headers: { "content-type": "application/json", "x-spore-box": branchBox },
        body: JSON.stringify(receipt, null, 2),
      })
    );
  }

  return {
    ok: true,
    status: 201,
    proposalId: proposal.proposalId,
    parentBox: proposal.targetBox,
    branchBox,
    tags: [`parent:${proposal.targetBox}`, `federation:${proposal.sourceHost}`, `proposal:${proposal.proposalId}`],
    proof,
    receipt,
    previewUrl: `/previews/${encodeURIComponent(proposal.targetOwner || "spore")}/${encodeURIComponent(proposal.targetBox)}/${encodeURIComponent(branchBox)}/`,
    workbenchUrl: `/${encodeURIComponent(proposal.targetOwner || "spore")}/${encodeURIComponent(proposal.targetBox)}/branches/${encodeURIComponent(branchBox)}`,
  };
}
