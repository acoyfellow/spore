import test from "node:test";
import assert from "node:assert/strict";
import { BoxRegistryStore, serializeBoxForCaller } from "../src/box-registry.mjs";
import { parseCOSM, buildRepoCosm2Wire, MAX_COSM_CARD_BYTES } from "../site/src/spores/cosm2.ts";
import { verifyReceipt, canonicalReceiptPayload, sha256, bytesToHex } from "../site/src/spores/prove-verify.ts";

function toB64Url(bytes) {
  return Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

test("COSM/2 repo status wire stays <= 220 B and parses fail-closed", () => {
  const wire = buildRepoCosm2Wire({
    visibility: "public",
    branch: "main",
    headSha: "3686cd10041040ae",
    lastPush: "2m",
    verifyStatus: "PASS",
  });
  const bytes = new TextEncoder().encode(wire).length;
  assert.ok(bytes <= MAX_COSM_CARD_BYTES, `expected <= ${MAX_COSM_CARD_BYTES}, got ${bytes}`);
  const ast = parseCOSM(wire);
  assert.equal(ast.v, 1);
  assert.equal(ast.root.type, "row");
  assert.equal(ast.root.children.length, 4);
  assert.equal(ast.root.children[0].label, "vis");
  assert.equal(ast.root.children[0].value, "public");
  assert.equal(ast.root.children[1].value, "main@3686cd1");
  assert.equal(ast.root.children[3].value, "PASS");
  assert.throws(() => parseCOSM("bogus [ x ]"), SyntaxError);
});

test("prove.receipt.v1 offline Ed25519 verifier passes valid and rejects tampered/weak", async () => {
  const kp = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", kp.publicKey));
  const rawPubHex = bytesToHex(spki.slice(spki.length - 32));

  const base = {
    schema: "prove.receipt.v1",
    id: "rcpt_spore_test_1",
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    issuer: "prove.customer0.dev",
    subject: { kind: "repo", ref: "acoyfellow/verifiable-lobe-do@3686cd1" },
    verdict: "PASS",
    controls: { blinded: true, planted: 3, caught: 3 },
    limitations: ["Local test only."],
    cosmCard: "COSM/2|card|v:PASS|id:rcpt_spore_test_1|ctrl:3/3|lim:1",
  };

  const sign = async (obj) => {
    const digest = await sha256(canonicalReceiptPayload(obj));
    const sig = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, kp.privateKey, digest));
    return {
      ...obj,
      signature: {
        alg: "Ed25519",
        keyId: "test",
        payloadSha256: bytesToHex(digest),
        sig: toB64Url(sig),
      },
    };
  };

  const valid = await sign(base);
  const r1 = await verifyReceipt(valid, { publicKey: rawPubHex });
  assert.equal(r1.ok, true);
  assert.equal(r1.code, "PASS");
  assert.equal(r1.controls.caught, 3);

  const tampered = structuredClone(valid);
  tampered.id = "rcpt_spore_test_2";
  const r2 = await verifyReceipt(tampered, { publicKey: rawPubHex });
  assert.equal(r2.ok, false);
  assert.equal(r2.code, "BAD_SIG");

  const weak = await sign({ ...base, controls: { blinded: true, planted: 3, caught: 2 } });
  const r3 = await verifyReceipt(weak, { publicKey: rawPubHex });
  assert.equal(r3.ok, false);
  assert.equal(r3.code, "WEAK_CHECK");
});

test("BoxRegistryStore persists and serializes proveReceipt on updateBox", async () => {
  const store = new BoxRegistryStore(null);
  const identity = {
    authenticated: true,
    role: "user",
    user: { sub: "sub_1", email: "owner@example.com" },
  };
  const created = await store.createBox({
    name: "demo-box",
    visibility: "public",
    identity,
  });
  assert.equal(created.ok, true);

  const receiptAttachment = {
    receiptId: "rcpt_demo_1",
    receiptUrl: "https://prove.customer0.dev/r/rcpt_demo_1",
    attachedAt: "2026-12-24T20:00:00Z",
  };
  const updated = store.updateBox(created.record, { proveReceipt: receiptAttachment }, identity);
  assert.equal(updated.ok, true);
  assert.deepEqual(updated.record.proveReceipt, receiptAttachment);

  const serialized = serializeBoxForCaller(updated.record, identity);
  assert.deepEqual(serialized.proveReceipt, receiptAttachment);
});
