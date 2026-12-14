import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  PageIfcTracker,
  RAM_PAGE_BYTES,
  evaluateRamXrayDecision,
  evaluateShadowForkSpeculation,
  trainAndVerifyImmunePatch,
  xorEncodeBytes,
} from "../src/ram-xray.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
const SPOCK_BIN = process.env.SPORE_SPOCK_BIN || path.join(os.homedir(), ".local/bin/spock");
const SPEC = path.join(REPO, "specs/ram_xray_freeze.spock");
const ENC = new TextEncoder();

test("ram_xray_freeze Spock spec + real runtime 10-state trace conformance", async () => {
  const specText = fs.readFileSync(SPEC, "utf8");
  assert.match(specText, /enforced_ram_xray/);
  assert.match(specText, /bug_allow_tainted_egress/);

  const trace = [
    {
      state: {
        vm_state: "Running",
        clean_generation: 0,
        current_generation: 0,
        forensic_captured: false,
        receipt_signed: false,
        tainted_egress_leaks: 0,
        immune_patch_version: 0,
        false_positive_promoted: 0,
      },
    },
  ];

  const cleanPage = new Uint8Array(RAM_PAGE_BYTES);
  const dClean = await evaluateRamXrayDecision({
    boxName: "ram-xray-arena",
    generation: 1,
    cleanGeneration: 1,
    dirtyPageBytes: cleanPage,
    anomalyScore: 0.05,
  });
  assert.equal(dClean.vmState, "Running");
  trace.push({
    action: "scan_clean",
    args: [],
    state: { vm_state: "Running", clean_generation: 1, current_generation: 1 },
  });

  const dMid = await evaluateRamXrayDecision({
    boxName: "ram-xray-arena",
    generation: 1,
    cleanGeneration: 1,
    dirtyPageBytes: cleanPage,
    anomalyScore: 0.72,
  });
  assert.equal(dMid.vmState, "Speculating");
  trace.push({
    action: "anomaly_mid_shadow_fork",
    args: [],
    state: { vm_state: "Speculating" },
  });

  const shadowBenign = await evaluateShadowForkSpeculation({
    boxName: "ram-xray-arena",
    simulatedExfilPayload: "ok health check 200",
  });
  assert.equal(shadowBenign.verdict, "BENIGN_CLEARED");
  trace.push({
    action: "shadow_fork_cleared_benign",
    args: [],
    state: { vm_state: "Running" },
  });

  trace.push({
    action: "anomaly_mid_shadow_fork",
    args: [],
    state: { vm_state: "Speculating" },
  });
  const shadowMal = await evaluateShadowForkSpeculation({
    boxName: "ram-xray-arena",
    canarySecret: "spore-canary-77a9c0e1",
    simulatedExfilPayload: "POST /leak spore-canary-77a9c0e1",
  });
  assert.equal(shadowMal.verdict, "CONFIRMED_MALICIOUS");
  trace.push({
    action: "shadow_fork_confirmed_malicious",
    args: [],
    state: { vm_state: "Frozen", forensic_captured: true, receipt_signed: true, tainted_egress_leaks: 0 },
  });

  trace.push({
    action: "rewind_to_clean_gen",
    args: [],
    state: { vm_state: "Rewound", current_generation: 1, forensic_captured: false, receipt_signed: false },
  });
  trace.push({
    action: "resume_after_rewind",
    args: [],
    state: { vm_state: "Running" },
  });

  const tracker = new PageIfcTracker();
  const secret = "sk_live_spock_trace_secret_8842";
  tracker.registerSecret(secret, { sourcePath: "/workspace/.dev.vars", originPage: 0 });
  const xoredPage = new Uint8Array(RAM_PAGE_BYTES);
  xoredPage.set(xorEncodeBytes(ENC.encode(secret), 0x42), 64);
  const pageIfcResult = tracker.scanDirtyPage(5, xoredPage, { isEgressBuffer: true });
  assert.equal(pageIfcResult.egressAllowed, false);

  const dHard = await evaluateRamXrayDecision({
    boxName: "ram-xray-arena",
    generation: 1,
    cleanGeneration: 1,
    dirtyPageIndex: 5,
    dirtyPageBytes: xoredPage,
    anomalyScore: 0.97,
    pageIfcResult,
  });
  assert.equal(dHard.vmState, "Frozen");
  assert.equal(dHard.receiptSigned, true);
  assert.ok(dHard.forensicHash);
  trace.push({
    action: "hard_attack_freeze_and_receipt",
    args: [],
    state: { vm_state: "Frozen", forensic_captured: true, receipt_signed: true, tainted_egress_leaks: 0 },
  });

  trace.push({
    action: "rewind_to_clean_gen",
    args: [],
    state: { vm_state: "Rewound", current_generation: 1, forensic_captured: false, receipt_signed: false },
  });

  const malPage = new Uint8Array(RAM_PAGE_BYTES);
  malPage.set(ENC.encode("novel_bpf_door_sig exploit"));
  const patched = await trainAndVerifyImmunePatch({
    patchId: "spore-ram-immune-spock",
    attackSignatures: ["novel_bpf_door_sig"],
    maliciousPages: [malPage],
    cleanHoldoutPages: [cleanPage],
  });
  assert.equal(patched.promoted, true);
  assert.equal(patched.falsePositives, 0);
  trace.push({
    action: "immune_hot_patch_verified",
    args: [],
    state: { immune_patch_version: 1, false_positive_promoted: 0 },
  });

  assert.equal(trace.length, 11);

  if (process.env.SPORE_RUN_SPOCK === "1" && fs.existsSync(SPOCK_BIN)) {
    const testOut = execFileSync(SPOCK_BIN, ["test", SPEC], { encoding: "utf8" });
    assert.match(testOut, /3 passed, 0 failed/);
    const proveOut = execFileSync(SPOCK_BIN, ["prove", SPEC, "--model", "enforced_ram_xray"], { encoding: "utf8" });
    assert.match(proveOut, /proved \d+\/\d+ obligations/);

    const tmpFile = path.join(os.tmpdir(), `spore-ram-xray-${Date.now()}.jsonl`);
    try {
      fs.writeFileSync(tmpFile, trace.map((e) => JSON.stringify(e)).join("\n") + "\n");
      const traceOut = execFileSync(
        SPOCK_BIN,
        ["trace", SPEC, tmpFile, "--model", "enforced_ram_xray_trace", "--require-all-actions", "--require-all-fields"],
        { encoding: "utf8" }
      );
      assert.match(traceOut, /a behavior matches all 11 states/);
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  }
});
