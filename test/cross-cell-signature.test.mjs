import assert from "node:assert/strict";
import { test } from "node:test";
import {
  computeCrossCellBoundHash,
  crossCellSigningPayload,
  evaluateCrossCellProofGate,
  materializeCrossCellProposal,
  validateCrossCellGateCommand,
  validateCrossCellProposal,
} from "../src/cross-cell.mjs";

const BASE = {
  sourceCellUrl: "https://peer.example.dev",
  sourceBox: "peer-box",
  targetBox: "main-box",
  title: "Add answer",
  branch: "answer",
  author: "peer",
  baseSha: "a".repeat(40),
  files: { "value.txt": "42\n" },
};

function bytesToBase64Url(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

async function signedPayload(overrides = {}) {
  const keys = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const publicKeyJwk = await crypto.subtle.exportKey("jwk", keys.publicKey);
  const draft = {
    ...BASE,
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    nonce: "nonce-1",
    ...overrides,
  };
  const validated = await validateCrossCellProposal(draft);
  assert.equal(validated.ok, true, validated.error);
  const proposal = validated.proposal;
  const signature = bytesToBase64Url(new Uint8Array(await crypto.subtle.sign(
    { name: "Ed25519" },
    keys.privateKey,
    new TextEncoder().encode(crossCellSigningPayload(proposal)),
  )));
  return { ...draft, signature, publicKeyJwk, boundHash: proposal.boundHash };
}

test("signed cross-cell proposal passes signature and expiry checks", async () => {
  const payload = await signedPayload();
  const validated = await validateCrossCellProposal(payload);
  assert.equal(validated.ok, true, validated.error);
  const gate = await evaluateCrossCellProofGate({ proposal: validated.proposal, env: { CROSS_CELL_REQUIRE_SIGNATURE: true } });
  const sig = gate.checks.find((c) => c.name === "cell_signature");
  const exp = gate.checks.find((c) => c.name === "envelope_expiry");
  assert.equal(sig.pass, true, sig.detail);
  assert.equal(exp.pass, true, exp.detail);
});

test("tampered file after signing fails signature check", async () => {
  const payload = await signedPayload();
  const tampered = { ...payload, files: { "value.txt": "43\n" }, boundHash: undefined };
  const validated = await validateCrossCellProposal(tampered);
  assert.equal(validated.ok, true, validated.error);
  const gate = await evaluateCrossCellProofGate({ proposal: validated.proposal, env: { CROSS_CELL_REQUIRE_SIGNATURE: true } });
  assert.equal(gate.checks.find((c) => c.name === "cell_signature").pass, false);
  assert.equal(gate.pass, false);
});

test("boundHash mismatch is rejected at validate", async () => {
  const payload = await signedPayload();
  const validated = await validateCrossCellProposal({ ...payload, boundHash: "0".repeat(64) });
  assert.equal(validated.ok, false);
  assert.equal(validated.code, "BOUND_HASH_MISMATCH");
});

test("unsigned proposal fails when target requires signature", async () => {
  const validated = await validateCrossCellProposal(BASE);
  assert.equal(validated.ok, true);
  const gate = await evaluateCrossCellProofGate({ proposal: validated.proposal, env: { CROSS_CELL_REQUIRE_SIGNATURE: true } });
  assert.equal(gate.pass, false);
});

test("expired envelope and missing nonce are both rejected with clear details", async () => {
  const expiredPayload = await signedPayload({ expiresAt: new Date(Date.now() - 60_000).toISOString() });
  const expiredVal = await validateCrossCellProposal(expiredPayload);
  const expiredGate = await evaluateCrossCellProofGate({ proposal: expiredVal.proposal, env: { CROSS_CELL_REQUIRE_SIGNATURE: true } });
  const expCheck = expiredGate.checks.find((c) => c.name === "envelope_expiry");
  assert.equal(expCheck.pass, false);
  assert.equal(expCheck.detail, "envelope expired");

  const noNoncePayload = await signedPayload({ nonce: "" });
  const noNonceVal = await validateCrossCellProposal(noNoncePayload);
  const noNonceGate = await evaluateCrossCellProofGate({ proposal: noNonceVal.proposal, env: { CROSS_CELL_REQUIRE_SIGNATURE: true } });
  const nonceCheck = noNonceGate.checks.find((c) => c.name === "envelope_expiry");
  assert.equal(nonceCheck.pass, false);
  assert.equal(nonceCheck.detail, "envelope missing nonce");
});

test("target gate re-run catches a lying sender", async () => {
  const { createHash } = await import("node:crypto");
  const proofOutputHash = createHash("sha256").update("PASS\n").digest("hex");
  const payload = await signedPayload({
    proofOutputHash,
    gateCommand: "node check.mjs",
    files: { "value.txt": "42\n", "check.mjs": "console.log('PASS');" },
  });
  const validated = await validateCrossCellProposal(payload);
  assert.equal(validated.ok, true, validated.error);
  const gate = await evaluateCrossCellProofGate({
    proposal: validated.proposal,
    env: {
      CROSS_CELL_REQUIRE_SIGNATURE: true,
      CROSS_CELL_RERUN: async () => ({ exitCode: 1, output: "FAIL\n" }),
    },
  });
  assert.equal(gate.checks.find((c) => c.name === "target_gate_rerun").pass, false);
  assert.equal(gate.pass, false);
});

test("bound hash changes when base changes", async () => {
  const a = await computeCrossCellBoundHash({
    sourceCellUrl: "https://x.dev",
    sourceBox: "a",
    targetBox: "b",
    branchSlug: "c",
    baseSha: "a".repeat(40),
    digest: "d",
    expiresAt: "",
    nonce: "",
    proofOutputHash: "",
  });
  const b = await computeCrossCellBoundHash({
    sourceCellUrl: "https://x.dev",
    sourceBox: "a",
    targetBox: "b",
    branchSlug: "c",
    baseSha: "b".repeat(40),
    digest: "d",
    expiresAt: "",
    nonce: "",
    proofOutputHash: "",
  });
  assert.notEqual(a, b);
});

const CHECK_MJS = "import { readFileSync } from 'node:fs';\nconst v = readFileSync('value.txt', 'utf8').trim();\nif (v !== '42') { console.log('FAIL'); process.exit(1); }\nconsole.log('PASS');\n";

async function proofPayload(value) {
  const { createHash } = await import("node:crypto");
  return signedPayload({
    gateCommand: "node check.mjs",
    proofOutputHash: createHash("sha256").update("PASS\n").digest("hex"),
    files: { "value.txt": value, "check.mjs": CHECK_MJS },
  });
}

function boxEnv() {
  const state = { files: new Map(), execCalls: 0, wiped: false };
  const env = {
    CROSS_CELL_REQUIRE_SIGNATURE: true,
    SPORE: {
      idFromName(name) { return name; },
      get() {
        return {
          async fetch(req) {
            const u = new URL(req.url);
            if (u.pathname.startsWith("/files/")) {
              state.files.set(decodeURIComponent(u.pathname.slice("/files/".length)), await req.text());
              return Response.json({ ok: true });
            }
            if (u.pathname === "/reset") {
              state.wiped = true;
              state.files.clear();
              return Response.json({ ok: true });
            }
            if (u.pathname === "/exec") {
              state.execCalls += 1;
              const body = await req.json();
              const { mkdtempSync, writeFileSync } = await import("node:fs");
              const { tmpdir } = await import("node:os");
              const pathMod = await import("node:path");
              const { spawnSync } = await import("node:child_process");
              const dir = mkdtempSync(pathMod.join(tmpdir(), "spore-rerun-test-"));
              for (const [path, content] of state.files) writeFileSync(pathMod.join(dir, path), content);
              const [cmd, ...args] = String(body.cmd || "").split(/\s+/);
              const run = spawnSync(cmd, args, { cwd: dir, encoding: "utf8", timeout: Number(body.timeoutMs) || 15000 });
              return Response.json({ ok: run.status === 0, exitCode: run.status ?? -1, stdout: run.stdout || "", stderr: run.stderr || "" });
            }
            return Response.json({ ok: false }, { status: 404 });
          },
        };
      },
    },
  };
  return { env, state };
}

test("materialize re-runs gate in branch box and accepts a true proof", async () => {
  const { env, state } = boxEnv();
  const result = await materializeCrossCellProposal({ env, payload: await proofPayload("42\n") });
  assert.equal(result.ok, true, JSON.stringify(result.proof?.failedChecks));
  assert.equal(state.execCalls, 1);
  assert.equal(result.proof.checks.find((c) => c.name === "target_gate_rerun").pass, true);
  assert.ok(state.files.has("FEDERATION_PROPOSAL.json"));
});

test("materialize catches a lying sender by re-run and wipes the branch box", async () => {
  const { env, state } = boxEnv();
  const result = await materializeCrossCellProposal({ env, payload: await proofPayload("43\n") });
  assert.equal(result.ok, false);
  assert.equal(result.code, "PROOF_GATE_FAILED");
  assert.equal(state.execCalls, 1);
  assert.equal(result.proof.checks.find((c) => c.name === "target_gate_rerun").pass, false);
  assert.equal(state.wiped, true);
});

test("tampered envelope rejects before any code runs", async () => {
  const { env, state } = boxEnv();
  const payload = await proofPayload("42\n");
  const tampered = { ...payload, files: { ...payload.files, "value.txt": "43\n" }, boundHash: undefined };
  const result = await materializeCrossCellProposal({ env, payload: tampered });
  assert.equal(result.ok, false);
  assert.equal(state.execCalls, 0);
  assert.equal(result.proof.checks.find((c) => c.name === "target_gate_rerun").detail.includes("not run"), true);
});

test("gate command off allowlist is rejected and never executes", async () => {
  assert.equal(validateCrossCellGateCommand("node check.mjs; rm -rf /", { "check.mjs": "" }).ok, false);
  assert.equal(validateCrossCellGateCommand("curl https://example.dev", {}).ok, false);
  assert.equal(validateCrossCellGateCommand("node missing.mjs", { "check.mjs": "" }).ok, false);
  const payload = await proofPayload("42\n");
  const rejected = await validateCrossCellProposal({ ...payload, gateCommand: "sh check.mjs && cat /etc/passwd" });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.code, "INVALID_GATE_COMMAND");
});

test("proof claim with no executor fails closed", async () => {
  const payload = await proofPayload("42\n");
  const validated = await validateCrossCellProposal(payload);
  assert.equal(validated.ok, true, validated.error);
  const gate = await evaluateCrossCellProofGate({
    proposal: validated.proposal,
    env: { CROSS_CELL_REQUIRE_SIGNATURE: true },
  });
  const rerun = gate.checks.find((c) => c.name === "target_gate_rerun");
  assert.equal(rerun.pass, false);
  assert.equal(rerun.detail.includes("failing closed"), true);
  assert.equal(gate.pass, false);
});
