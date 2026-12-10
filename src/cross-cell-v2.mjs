import { createHash, generateKeyPairSync, randomUUID, sign as cryptoSign, verify as cryptoVerify } from "node:crypto";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, resolve, sep } from "node:path";
import { spawn } from "node:child_process";

export const KIND = "spore.cross-cell.branch-proposal";
export const VERSION = 2;

export function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
}

export function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

export function createCellIdentity(cellUrl, handle) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    cellUrl,
    handle,
    publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}

function diffOf(files) {
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  const additions = sorted.reduce((n, f) => n + f.content.split("\n").length, 0);
  return {
    filesChanged: sorted.length,
    additions,
    deletions: 0,
    diffHash: sha256(canonical(sorted.map((f) => ({ path: f.path, contentHash: sha256(f.content) })))),
  };
}

function boundHashOf(core) {
  return sha256(canonical({
    repo: core.repo,
    branch: core.branch,
    baseCommit: core.baseCommit,
    headCommit: core.headCommit,
    diffHash: core.diff.diffHash,
    gate: core.gate,
  }));
}

export function buildSignedProposal(input, privateKeyPem) {
  const diff = diffOf(input.files);
  const core = {
    kind: KIND,
    version: VERSION,
    sourceCellUrl: input.sourceCellUrl,
    sourceHandle: input.sourceHandle,
    repo: input.repo,
    branch: input.branch,
    baseCommit: input.baseCommit,
    headCommit: input.headCommit,
    files: input.files,
    issuedAt: input.issuedAt ?? new Date().toISOString(),
    expiresAt: input.expiresAt ?? new Date(Date.now() + 3600_000).toISOString(),
    nonce: input.nonce ?? randomUUID(),
    diff,
    gate: input.gate,
  };
  const boundHash = boundHashOf(core);
  const proofReceipt = {
    id: "receipt-" + boundHash.slice(0, 16),
    gate: input.gate.name,
    passed: input.proofRun.passed === true,
    exitCode: input.proofRun.exitCode,
    outputHash: sha256(input.proofRun.output),
    boundHash,
  };
  const envelope = { ...core, proofReceipt };
  const signature = cryptoSign(null, Buffer.from(canonical(envelope)), privateKeyPem).toString("base64");
  return { ...envelope, signature };
}

export function verifyProposal(envelope, opts = {}) {
  const reasons = [];
  if (!envelope || typeof envelope !== "object") return { decision: "reject", reasons: ["envelope must be an object"] };
  if (envelope.kind !== KIND) reasons.push("kind mismatch");
  if (envelope.version !== VERSION) reasons.push("version mismatch");
  if (!Array.isArray(envelope.files) || envelope.files.length === 0) reasons.push("diff is empty");
  if (envelope.baseCommit === envelope.headCommit) reasons.push("head must differ from base");
  if (opts.expectedBaseCommit && envelope.baseCommit !== opts.expectedBaseCommit) {
    reasons.push(`base mismatch: proposal ${envelope.baseCommit}, target ${opts.expectedBaseCommit}`);
  }
  if (Array.isArray(envelope.files) && envelope.files.length > 0) {
    const diff = diffOf(envelope.files);
    if (diff.diffHash !== envelope.diff?.diffHash) reasons.push("diff hash mismatch: files do not match signed diff");
    if (diff.filesChanged !== envelope.diff?.filesChanged) reasons.push("filesChanged mismatch");
  }
  const boundHash = boundHashOf(envelope);
  if (envelope.proofReceipt?.boundHash !== boundHash) {
    reasons.push("receipt is not bound to this content: boundHash mismatch");
  }
  const now = opts.now ? new Date(opts.now) : new Date();
  if (!envelope.expiresAt || new Date(envelope.expiresAt) <= now) reasons.push("envelope expired or missing expiry: replay window closed");
  if (!envelope.nonce) reasons.push("missing nonce");
  if (envelope.proofReceipt?.passed !== true) reasons.push("proof receipt does not claim pass");
  if (envelope.proofReceipt?.gate !== envelope.gate?.name) reasons.push("receipt gate does not match envelope gate");
  if (!opts.publicKeyPem) {
    reasons.push("no source cell public key: failing closed");
  } else {
    const { signature, ...unsigned } = envelope;
    let ok = false;
    try {
      ok = cryptoVerify(null, Buffer.from(canonical(unsigned)), opts.publicKeyPem, Buffer.from(String(signature || ""), "base64"));
    } catch {
      ok = false;
    }
    if (!ok) reasons.push("signature invalid: source cell did not sign this exact envelope");
  }
  return { decision: reasons.length === 0 ? "accept" : "reject", reasons };
}

function safeJoin(root, rel) {
  const target = resolve(join(root, rel));
  if (target !== root && !target.startsWith(root + sep)) return null;
  return target;
}

export async function targetReRun(envelope, opts = {}) {
  const verified = verifyProposal(envelope, opts);
  if (verified.decision === "reject") return { ...verified, stage: "verify", rerun: null };
  if (Array.isArray(opts.allowedCommands) && opts.allowedCommands.length > 0) {
    const cmd = envelope.gate.command.join(" ");
    if (!opts.allowedCommands.includes(cmd)) {
      return { decision: "reject", reasons: [`gate command not on target allowlist: ${cmd}`], stage: "policy", rerun: null };
    }
  }
  const box = await mkdtemp(join(tmpdir(), "spore-target-box-"));
  try {
    for (const file of envelope.files) {
      const target = safeJoin(box, file.path);
      if (!target) return { decision: "reject", reasons: [`unsafe file path: ${file.path}`], stage: "materialize", rerun: null };
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, file.content);
    }
    const [cmd, ...args] = envelope.gate.command;
    const rerun = await new Promise((resolvePromise) => {
      const child = spawn(cmd, args, { cwd: box, timeout: opts.timeoutMs ?? 15000 });
      let out = "";
      let err = "";
      child.stdout.on("data", (d) => { out += d; });
      child.stderr.on("data", (d) => { err += d; });
      child.on("error", (e) => resolvePromise({ exitCode: -1, output: out + err + String(e) }));
      child.on("close", (code) => resolvePromise({ exitCode: code ?? -1, output: out }));
    });
    const reasons = [];
    if (rerun.exitCode !== 0) reasons.push(`target re-run failed: gate exit ${rerun.exitCode}, sender claimed pass`);
    if (sha256(rerun.output) !== envelope.proofReceipt.outputHash) {
      reasons.push("target re-run output hash does not match receipt output hash");
    }
    return {
      decision: reasons.length === 0 ? "accept" : "reject",
      reasons,
      stage: "rerun",
      rerun: { exitCode: rerun.exitCode, outputHash: sha256(rerun.output), boxMaterialized: true },
    };
  } finally {
    await rm(box, { recursive: true, force: true });
  }
}
