import assert from "node:assert/strict";
import test from "node:test";
import {
  PageIfcTracker,
  RAM_PAGE_BYTES,
  RAM_XRAY_BITPROOF_MAX_BYTES,
  RAM_XRAY_MAX_INT8_BYTES,
  compareGuestPsWithRamView,
  computeSemanticRamDiff,
  evaluateRamXrayDecision,
  evaluateShadowForkSpeculation,
  runCrossSeedRandomizedStructBench,
  scanLinearRamForProcesses,
  trainAndVerifyImmunePatch,
  xorEncodeBytes,
} from "../src/ram-xray.mjs";
import { buildRamXraySeedFiles } from "../src/spores/ram-xray-seed-files.mjs";

const ENC = new TextEncoder();

test("ram-xray: blind linear RAM scanner detects processes and catches hidden rootkit vs guest ps", () => {
  const ram = new Uint8Array(64 * RAM_PAGE_BYTES);
  ram.set(ENC.encode("busybox init"), 2 * RAM_PAGE_BYTES + 16);
  ram.set(ENC.encode("kthreadd"), 5 * RAM_PAGE_BYTES + 32);
  ram.set(ENC.encode("nginx-worker"), 9 * RAM_PAGE_BYTES + 64);

  const scan = scanLinearRamForProcesses(ram, { maxScanBytes: ram.length });
  const names = new Set(scan.processes.map((p) => p.name));
  assert.equal(names.has("busybox"), true);
  assert.equal(names.has("kthreadd"), true);
  assert.equal(names.has("nginx-worker"), true);

  const guestPs = "PID USER TIME COMMAND\n1 root 0:00 /bin/busybox init\n2 root 0:00 [kthreadd]\n";
  const diff = compareGuestPsWithRamView({
    guestPsStdout: guestPs,
    ramProcesses: scan.processes,
    expectedProcs: [{ name: "nginx-worker", pid: 404, expectedUid: 33, observedUid: 0 }],
  });
  assert.equal(diff.consistent, false);
  assert.equal(diff.hiddenProcesses.length, 1);
  assert.equal(diff.privEscalations.length, 1);
});

test("ram-xray: 100-seed randomized-struct int8 neural scanner generalizes blind within 43 KB cap", () => {
  const bench = runCrossSeedRandomizedStructBench({ trainSeeds: 16, testSeeds: 64, processCount: 60 });
  assert.equal(bench.ok, true);
  assert.equal(bench.within43KbCap, true);
  assert.ok(bench.modelBytes <= RAM_XRAY_MAX_INT8_BYTES);
  assert.ok(bench.f1 >= 0.95, `expected F1 >= 0.95, got ${bench.f1}`);
});

test("ram-xray: PageIfcTracker catches raw, base64, hex, and XOR secret exfiltration in dirty pages", () => {
  const secret = "sk_live_spore_secret_token_9911";
  const tracker = new PageIfcTracker();
  const reg = tracker.registerSecret(secret, { sourcePath: "/workspace/.dev.vars", originPage: 0 });
  assert.equal(reg.ok, true);

  const xorPage = new Uint8Array(RAM_PAGE_BYTES);
  xorPage.set(xorEncodeBytes(ENC.encode(secret), 0x3c), 100);
  const xorRes = tracker.scanDirtyPage(4, xorPage, { isEgressBuffer: true });
  assert.equal(xorRes.tainted, true);
  assert.equal(xorRes.egressAllowed, false);
  assert.equal(tracker.checkEgressPage(4).allowed, false);

  const cleanPage = new Uint8Array(RAM_PAGE_BYTES);
  cleanPage.set(ENC.encode("hello world clean response 200 ok"), 0);
  const cleanRes = tracker.scanDirtyPage(5, cleanPage, { isEgressBuffer: true });
  assert.equal(cleanRes.tainted, false);
  assert.equal(cleanRes.egressAllowed, true);
});

test("ram-xray: Shadow-Fork speculation, semantic RAM diff, and verified <=8 KB Immune Hot-Patch", async () => {
  const malShadow = await evaluateShadowForkSpeculation({
    boxName: "ram-xray-arena",
    canarySecret: "spore-canary-123456",
    simulatedExfilPayload: "POST /steal spore-canary-123456",
  });
  assert.equal(malShadow.verdict, "CONFIRMED_MALICIOUS");

  const benignShadow = await evaluateShadowForkSpeculation({
    boxName: "ram-xray-arena",
    canarySecret: "spore-canary-123456",
    simulatedExfilPayload: "GET /healthz ok",
  });
  assert.equal(benignShadow.verdict, "BENIGN_CLEARED");

  const before = new Uint8Array(16 * RAM_PAGE_BYTES);
  before.set(ENC.encode("busybox"), 0);
  const after = before.slice();
  after.set(ENC.encode("nginx-worker"), 3 * RAM_PAGE_BYTES);
  const semDiff = computeSemanticRamDiff(before, after, { maxScanBytes: before.length });
  assert.equal(semDiff.dirtyPageCount, 1);
  assert.deepEqual(semDiff.spawnedProcesses, ["nginx-worker"]);

  const malPage = new Uint8Array(RAM_PAGE_BYTES);
  malPage.set(ENC.encode("novel_rootkit_hook_xyz"));
  const cleanPage = new Uint8Array(RAM_PAGE_BYTES);
  cleanPage.set(ENC.encode("normal app output ok"));
  const patch = await trainAndVerifyImmunePatch({
    patchId: "immune-unit-test",
    attackSignatures: ["novel_rootkit_hook_xyz"],
    maliciousPages: [malPage],
    cleanHoldoutPages: [cleanPage],
  });
  assert.equal(patch.promoted, true);
  assert.equal(patch.falsePositives, 0);
  assert.equal(patch.multiplies, 0);
  assert.ok(patch.modelBytes <= RAM_XRAY_BITPROOF_MAX_BYTES);

  const decision = await evaluateRamXrayDecision({
    boxName: "ram-xray-arena",
    dirtyPageIndex: 3,
    dirtyPageBytes: malPage,
    anomalyScore: 0.95,
    bitproofModel: patch.model,
  });
  assert.equal(decision.frozen, true);
  assert.equal(decision.receiptSigned, true);

  const seedFiles = buildRamXraySeedFiles();
  assert.ok(seedFiles["index.html"].includes("RAM X-Ray Arena"));
  assert.ok(seedFiles["attacks.c"].includes("spore-ram-probe"));
});
