import test from "node:test";
import assert from "node:assert/strict";
import {
  appendSignedReceipt,
  exportPublicKeyJwk,
  generateSigningKeyPair,
  summarizeProofBundle,
  verifyReceiptChain,
} from "../src/receipt-chain.mjs";
import { getOperationDefinitions } from "../src/core/service.mjs";

test("Spike 3 & 4: Unified Proof-Carrying Ed25519 Receipt + First-Class Tool Passports", async (t) => {
  await t.test("commits grounding + semguard + mcpFlight digests into Ed25519 signature and detects tampering", async () => {
    const kp = await generateSigningKeyPair();
    const pubJwk = await exportPublicKeyJwk(kp);
    const proofs = await summarizeProofBundle({
      grounding: { grounded: true, checkedCount: 4, contradictionCount: 0 },
      semguard: { passed: true, violations: [], symbols: 1232, facts: 29_718 },
      mcpFlight: [
        { ts: 1, server: "github", tool: "read_issue", decision: "ALLOW" },
        { ts: 2, server: "stripe", tool: "refund", decision: "DENY" },
        { ts: 3, server: "stripe", tool: "refund", decision: "ALLOW" },
      ],
    });
    assert.equal(proofs.grounding.grounded, true);
    assert.equal(proofs.semguard.facts, 29_718);
    assert.equal(proofs.mcpFlight.events, 3);
    assert.equal(proofs.mcpFlight.denied, 1);
    assert.equal(proofs.mcpFlight.digest.length, 64);

    const r0 = await appendSignedReceipt(
      [],
      {
        beforeEntries: [{ path: "/a.txt", bytes: "hello" }],
        afterEntries: [{ path: "/a.txt", bytes: "world" }],
        cmd: "echo world > /workspace/a.txt",
        exitCode: 0,
        wardenVerdict: "ALLOW",
        proofs,
      },
      kp.privateKey
    );

    const okCheck = await verifyReceiptChain([r0], pubJwk);
    assert.equal(okCheck.ok, true);
    assert.equal(okCheck.verifiedCount, 1);

    const tampered = structuredClone(r0);
    tampered.proofs.semguard.violations = 99;
    const badCheck = await verifyReceiptChain([tampered], pubJwk);
    assert.equal(badCheck.ok, false);
    assert.equal(badCheck.brokenAt, 0);
  });

  await t.test("exposes mcpfs_mint_passport and mcpfs_mount.trust in Effect v4 SporeBox core", () => {
    const defs = getOperationDefinitions();
    const mount = defs.find((d) => d.name === "mcpfs_mount");
    const passport = defs.find((d) => d.name === "mcpfs_mint_passport");
    assert.ok(mount);
    assert.ok(mount.inputSchema.properties.trust);
    assert.ok(passport);
    assert.ok(passport.inputSchema.properties.server);
    assert.ok(passport.inputSchema.properties.tool);
  });
});
