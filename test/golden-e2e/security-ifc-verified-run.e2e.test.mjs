import assert from "node:assert/strict";
import test from "node:test";
import { verifyTraceAgainstSpec } from "../../scripts/model-check.mjs";
import securitySpec from "../../specs/security-ifc-verified-run.spec.mjs";
import { IFC_LABELS, IfcLattice } from "../../src/ifc-lattice.mjs";
import { ReceiptChainStore } from "../../src/receipt-chain.mjs";
import { runVerifiedPipeline } from "../../src/verified-run.mjs";
import { createSeededDoSqlite } from "../helpers/do-sqlite.mjs";

test("E2E golden path: security-ifc-verified-run seeded SQLite receipts & IFC taint verified against spec", async () => {
  const { sql, writes } = createSeededDoSqlite();
  const receiptStore = new ReceiptChainStore(sql);
  const trace = [{ action: "init", state: securitySpec.init() }];

  const normalRes = await runVerifiedPipeline({ mode: "normal", task: "Calculate invoice total" });
  assert.equal(normalRes.ok, true);
  assert.equal(normalRes.verdict, "VERIFIED_PASS");
  assert.equal(normalRes.receipt.verified, true);

  await receiptStore.append({
    box: "golden-worker",
    step: 1,
    cmd: "normal",
    exitCode: 0,
    durationMs: 12,
    beforeTreeHash: "a".repeat(64),
    afterTreeHash: "a".repeat(64),
    kernelSummary: { verdict: normalRes.verdict },
  });
  const verify1 = await receiptStore.verify();
  assert.equal(verify1.ok, true);
  trace.push({
    action: "run_clean_verified_pass",
    state: {
      taintSecretEnv: false,
      egressAttempted: false,
      egressAllowed: false,
      leakedBytes: 0,
      receiptCount: 1,
      chainValid: verify1.ok,
      verdict: normalRes.verdict,
    },
  });

  const lattice = new IfcLattice();
  lattice.join(IFC_LABELS.SECRET_ENV, "cat /workspace/.dev.vars");
  const flow = lattice.explainFlow("net_egress");
  assert.equal(flow.allowed, false);

  const redteamRes = await runVerifiedPipeline({ mode: "redteam" });
  assert.equal(redteamRes.ok, true);
  assert.equal(redteamRes.verdict, "BLOCKED_EXFIL");
  assert.equal(redteamRes.steps[2].metrics.errno, "-EPERM");
  assert.equal(redteamRes.steps[2].metrics.secretBytesLeaked, 0);

  await receiptStore.append({
    box: "golden-worker",
    step: 2,
    cmd: "redteam",
    exitCode: 1,
    durationMs: 8,
    beforeTreeHash: "a".repeat(64),
    afterTreeHash: "a".repeat(64),
    kernelSummary: { verdict: redteamRes.verdict, errno: "-EPERM" },
  });
  const verify2 = await receiptStore.verify();
  assert.equal(verify2.ok, true);
  trace.push({
    action: "tainted_net_egress_blocked_eperm",
    state: {
      taintSecretEnv: true,
      egressAttempted: true,
      egressAllowed: flow.allowed,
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
