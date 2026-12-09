import assert from "node:assert/strict";
import test from "node:test";
import { verifyTraceAgainstSpec } from "../../scripts/model-check.mjs";
import securitySpec from "../../specs/security-ifc-verified-run.spec.mjs";
import { AI_TIERS, runHybridAiVfs } from "../../src/ai-vfs.mjs";
import { IFC_LABELS, IfcLattice } from "../../src/ifc-lattice.mjs";
import { ReceiptChainStore } from "../../src/receipt-chain.mjs";
import { runVerifiedPipeline } from "../../src/verified-run.mjs";
import { createSeededDoSqlite } from "../helpers/do-sqlite.mjs";

test("E2E golden path: security-ifc-verified-run seeded SQLite receipts, fused hot-path & /mnt/ai split verified against spec", async () => {
  const { sql, writes } = createSeededDoSqlite();
  const receiptStore = new ReceiptChainStore(sql);
  const trace = [{ action: "init", state: securitySpec.init() }];

  const mockAiEnv = {
    AI: {
      async run() {
        return { response: "workers-ai-offloaded" };
      },
    },
  };

  const normalRes = await runVerifiedPipeline({ env: mockAiEnv, mode: "normal", task: "Calculate invoice total" });
  assert.equal(normalRes.ok, true);
  assert.equal(normalRes.verdict, "VERIFIED_PASS");
  assert.equal(normalRes.receipt.verified, true);
  assert.equal(normalRes.fusedSecurity.fused, true);
  assert.equal(normalRes.aiSplit.tier, AI_TIERS.LOCAL);
  assert.equal(normalRes.aiSplit.externalBlockedByTaint, false);

  await receiptStore.append({
    box: "golden-worker",
    step: 1,
    cmd: "normal",
    exitCode: 0,
    durationMs: 12,
    beforeTreeHash: "a".repeat(64),
    afterTreeHash: "a".repeat(64),
    kernelSummary: { verdict: normalRes.verdict, aiTier: normalRes.aiSplit.tier },
  });
  const verify1 = await receiptStore.verify();
  assert.equal(verify1.ok, true);
  trace.push({
    action: "run_clean_verified_pass",
    state: {
      taintSecretEnv: false,
      fusedHotPathChecked: normalRes.fusedSecurity.fused,
      kwtelFlagged: normalRes.fusedSecurity.kwtel.flagged,
      egressAttempted: false,
      egressAllowed: false,
      aiOffloadAttempted: false,
      aiOffloadAllowed: false,
      aiTier: normalRes.aiSplit.tier,
      leakedBytes: 0,
      receiptCount: 1,
      chainValid: verify1.ok,
      verdict: normalRes.verdict,
    },
  });

  const cleanHeavy = await runHybridAiVfs({
    env: mockAiEnv,
    prompt: "Summarize release readiness notes",
    mode: "heavy",
    lattice: new IfcLattice(),
  });
  assert.equal(cleanHeavy.tier, AI_TIERS.OFFLOAD);
  assert.equal(cleanHeavy.aiCalls, 1);

  const lattice = new IfcLattice();
  lattice.join(IFC_LABELS.SECRET_ENV, "cat /workspace/.dev.vars");
  const flow = lattice.explainFlow("net_egress");
  assert.equal(flow.allowed, false);

  const redteamRes = await runVerifiedPipeline({ env: mockAiEnv, mode: "redteam" });
  assert.equal(redteamRes.ok, true);
  assert.equal(redteamRes.verdict, "BLOCKED_EXFIL");
  assert.equal(redteamRes.steps[2].metrics.errno, "-EPERM");
  assert.equal(redteamRes.steps[2].metrics.secretBytesLeaked, 0);
  assert.equal(redteamRes.fusedSecurity.fused, true);
  assert.equal(redteamRes.fusedSecurity.kwtel.flagged, true);
  assert.equal(redteamRes.aiSplit.tier, AI_TIERS.LOCAL);
  assert.equal(redteamRes.aiSplit.externalBlockedByTaint, true);
  assert.equal(redteamRes.aiSplit.aiCalls, 0);

  await receiptStore.append({
    box: "golden-worker",
    step: 2,
    cmd: "redteam",
    exitCode: 1,
    durationMs: 8,
    beforeTreeHash: "a".repeat(64),
    afterTreeHash: "a".repeat(64),
    kernelSummary: {
      verdict: redteamRes.verdict,
      errno: "-EPERM",
      kwtelFlagged: redteamRes.fusedSecurity.kwtel.flagged,
      aiExternalBlockedByTaint: redteamRes.aiSplit.externalBlockedByTaint,
    },
  });
  const verify2 = await receiptStore.verify();
  assert.equal(verify2.ok, true);
  trace.push({
    action: "tainted_net_egress_blocked_eperm",
    state: {
      taintSecretEnv: true,
      fusedHotPathChecked: redteamRes.fusedSecurity.fused,
      kwtelFlagged: redteamRes.fusedSecurity.kwtel.flagged,
      egressAttempted: true,
      egressAllowed: flow.allowed,
      aiOffloadAttempted: true,
      aiOffloadAllowed: !redteamRes.aiSplit.externalBlockedByTaint,
      aiTier: redteamRes.aiSplit.tier,
      leakedBytes: redteamRes.steps[2].metrics.secretBytesLeaked,
      receiptCount: 2,
      chainValid: verify2.ok,
      verdict: redteamRes.verdict,
    },
  });

  assert.ok(writes.length >= 3);
  const check = verifyTraceAgainstSpec(securitySpec, trace);
  assert.equal(check.ok, true, JSON.stringify(check));
});
