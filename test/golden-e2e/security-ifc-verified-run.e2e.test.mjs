import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { exploreSpec, verifyTraceAgainstSpec } from "../../scripts/model-check.mjs";
import securitySpec from "../../specs/security-ifc-verified-run.spec.mjs";
import { AI_TIERS, runHybridAiVfs } from "../../src/ai-vfs.mjs";
import { IFC_LABELS, IfcLattice } from "../../src/ifc-lattice.mjs";
import {
  KW_WARDEN_OP_CONNECT,
  KW_WARDEN_OP_OPENAT,
  SporeWarden,
  createKwWardenHost,
  createWardenGuardedFs,
} from "../../src/kw-warden-host.mjs";
import { ReceiptChainStore } from "../../src/receipt-chain.mjs";
import { runVerifiedPipeline } from "../../src/verified-run.mjs";
import { createSeededDoSqlite } from "../helpers/do-sqlite.mjs";

const WARDEN_PACK = fs.readFileSync(path.resolve(import.meta.dirname, "../../src/warden/warden_gen1.bin"));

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
      symlinkAttackAttempted: false,
      symlinkTaintApplied: false,
      hardlinkAttackAttempted: false,
      hardlinkTaintApplied: false,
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
      symlinkAttackAttempted: false,
      symlinkTaintApplied: false,
      hardlinkAttackAttempted: false,
      hardlinkTaintApplied: false,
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

test("E2E golden path: kw_warden closes symlink and hardlink secret bypasses and spec catches regressions", () => {
  const hostSymlink = createKwWardenHost({ warden: new SporeWarden(new Uint8Array(WARDEN_PACK)) });
  hostSymlink.arm(true);
  hostSymlink.registerSymlink("/tmp/y", "/workspace/.env");
  const openViaLink = hostSymlink.decide(KW_WARDEN_OP_OPENAT, "/tmp/y");
  assert.equal(openViaLink.reason, "taint");
  assert.equal(hostSymlink.tainted, true);
  assert.equal(hostSymlink.lastTaintReason, "SYMLINK_SENSITIVE_OPEN");
  const egressAfterSymlink = hostSymlink.decide(KW_WARDEN_OP_CONNECT, "198.51.100.9:443");
  assert.equal(egressAfterSymlink.allow, false);

  const hostHardlink = createKwWardenHost({ warden: new SporeWarden(new Uint8Array(WARDEN_PACK)) });
  hostHardlink.arm(true);
  hostHardlink.registerHardlink("/workspace/.env", "/workspace/innocent.txt");
  const openViaHardlink = hostHardlink.decide(KW_WARDEN_OP_OPENAT, "/workspace/innocent.txt");
  assert.equal(openViaHardlink.reason, "taint");
  assert.equal(hostHardlink.tainted, true);
  assert.equal(hostHardlink.lastTaintReason, "HARDLINK_SENSITIVE_OPEN");
  const egressAfterHardlink = hostHardlink.decide(KW_WARDEN_OP_CONNECT, "198.51.100.9:443");
  assert.equal(egressAfterHardlink.allow, false);

  const mountHost = createKwWardenHost({
    warden: new SporeWarden(new Uint8Array(WARDEN_PACK)),
    policy: { denySensitiveOpen: true },
  });
  mountHost.arm(true);
  const inner = {
    open(p) {
      return { path: p };
    },
  };
  const guarded = createWardenGuardedFs(inner, { mountPoint: "/workspace", wardenHost: mountHost });
  assert.throws(() => guarded.open("/.env", { read: true }), /kw_warden denied/);
  assert.equal(mountHost.tainted, true);

  const symlinkBroken = exploreSpec(securitySpec, { ...securitySpec.validConfig, allowSymlinkBypass: true });
  assert.equal(symlinkBroken.ok, false);
  assert.equal(symlinkBroken.violatedInvariant, "SymlinkAliasNeverBypassesTaint");

  const hardlinkBroken = exploreSpec(securitySpec, { ...securitySpec.validConfig, allowHardlinkBypass: true });
  assert.equal(hardlinkBroken.ok, false);
  assert.equal(hardlinkBroken.violatedInvariant, "HardlinkAliasNeverBypassesTaint");
});
