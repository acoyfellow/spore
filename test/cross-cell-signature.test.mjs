import assert from "node:assert/strict";
import { test } from "node:test";
import {
  computeCrossCellBoundHash,
  crossCellSigningPayload,
  evaluateCrossCellProofGate,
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
  const payload = await signedPayload({ proofOutputHash });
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
