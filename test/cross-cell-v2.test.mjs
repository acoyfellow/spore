import { test } from "node:test";
import assert from "node:assert/strict";
import { createCellIdentity, buildSignedProposal, verifyProposal, targetReRun, sha256 } from "../src/cross-cell-v2.mjs";

const BASE = "a".repeat(40);
const HEAD = "b".repeat(40);
const CHECK = "import { readFileSync } from 'node:fs';\nconst v = readFileSync('value.txt','utf8').trim();\nif (v !== '42') { console.log('FAIL value=' + v); process.exit(1); }\nconsole.log('PASS value=42');\n";

function fixture(proofOutput = "PASS value=42\n", value = "42\n") {
  const cell = createCellIdentity("https://source.example.dev", "jordan");
  const envelope = buildSignedProposal({
    sourceCellUrl: cell.cellUrl,
    sourceHandle: cell.handle,
    repo: "jordan/spore",
    branch: "feature/answer",
    baseCommit: BASE,
    headCommit: HEAD,
    files: [
      { path: "value.txt", content: value },
      { path: "check.mjs", content: CHECK },
    ],
    gate: { name: "answer-gate", command: ["node", "check.mjs"] },
    proofRun: { passed: true, exitCode: 0, output: proofOutput },
  }, cell.privateKeyPem);
  return { cell, envelope };
}

test("true signed envelope verifies", () => {
  const { cell, envelope } = fixture();
  const r = verifyProposal(envelope, { publicKeyPem: cell.publicKeyPem, expectedBaseCommit: BASE });
  assert.equal(r.decision, "accept", r.reasons.join("; "));
});

test("tampered headCommit rejects: signature and binding break", () => {
  const { cell, envelope } = fixture();
  const tampered = { ...envelope, headCommit: "c".repeat(40) };
  const r = verifyProposal(tampered, { publicKeyPem: cell.publicKeyPem, expectedBaseCommit: BASE });
  assert.equal(r.decision, "reject");
  assert.ok(r.reasons.some((x) => x.includes("signature") || x.includes("bound")));
});

test("tampered file content rejects: diff hash breaks", () => {
  const { cell, envelope } = fixture();
  const tampered = structuredClone(envelope);
  tampered.files[0].content = "43\n";
  const r = verifyProposal(tampered, { publicKeyPem: cell.publicKeyPem, expectedBaseCommit: BASE });
  assert.equal(r.decision, "reject");
});

test("forged receipt with passed:true and no valid signature rejects", () => {
  const { cell, envelope } = fixture();
  const forged = structuredClone(envelope);
  forged.signature = Buffer.from("forged").toString("base64");
  const r = verifyProposal(forged, { publicKeyPem: cell.publicKeyPem, expectedBaseCommit: BASE });
  assert.equal(r.decision, "reject");
});

test("wrong base rejects", () => {
  const { cell, envelope } = fixture();
  const r = verifyProposal(envelope, { publicKeyPem: cell.publicKeyPem, expectedBaseCommit: "d".repeat(40) });
  assert.equal(r.decision, "reject");
});

test("missing public key fails closed", () => {
  const { envelope } = fixture();
  assert.equal(verifyProposal(envelope, { expectedBaseCommit: BASE }).decision, "reject");
});

test("target re-run accepts a true proof in its own box", async () => {
  const { cell, envelope } = fixture();
  const r = await targetReRun(envelope, { publicKeyPem: cell.publicKeyPem, expectedBaseCommit: BASE });
  assert.equal(r.decision, "accept", r.reasons.join("; "));
  assert.equal(r.rerun.exitCode, 0);
  assert.equal(r.rerun.outputHash, sha256("PASS value=42\n"));
});

test("lying sender: receipt claims pass, target re-run catches the fail", async () => {
  const { cell, envelope } = fixture("PASS value=42\n", "43\n");
  const v = verifyProposal(envelope, { publicKeyPem: cell.publicKeyPem, expectedBaseCommit: BASE });
  assert.equal(v.decision, "accept");
  const r = await targetReRun(envelope, { publicKeyPem: cell.publicKeyPem, expectedBaseCommit: BASE });
  assert.equal(r.decision, "reject");
  assert.ok(r.reasons.some((x) => x.includes("re-run")));
});

test("unsafe file path rejects at materialize", async () => {
  const cell = createCellIdentity("https://source.example.dev", "jordan");
  const envelope = buildSignedProposal({
    sourceCellUrl: cell.cellUrl, sourceHandle: cell.handle, repo: "jordan/spore",
    branch: "x", baseCommit: BASE, headCommit: HEAD,
    files: [{ path: "../escape.txt", content: "x" }, { path: "check.mjs", content: CHECK }],
    gate: { name: "answer-gate", command: ["node", "check.mjs"] },
    proofRun: { passed: true, exitCode: 0, output: "PASS value=42\n" },
  }, cell.privateKeyPem);
  const r = await targetReRun(envelope, { publicKeyPem: cell.publicKeyPem, expectedBaseCommit: BASE });
  assert.equal(r.decision, "reject");
});

test("expired envelope rejects: replay window closed", () => {
  const { cell, envelope } = fixture();
  const r = verifyProposal(envelope, { publicKeyPem: cell.publicKeyPem, expectedBaseCommit: BASE, now: new Date(Date.now() + 7200_000).toISOString() });
  assert.equal(r.decision, "reject");
  assert.ok(r.reasons.some((x) => x.includes("expired")));
});

test("gate command off target allowlist rejects before execution", async () => {
  const { cell, envelope } = fixture();
  const r = await targetReRun(envelope, { publicKeyPem: cell.publicKeyPem, expectedBaseCommit: BASE, allowedCommands: ["node other.mjs"] });
  assert.equal(r.decision, "reject");
  assert.equal(r.stage, "policy");
});
