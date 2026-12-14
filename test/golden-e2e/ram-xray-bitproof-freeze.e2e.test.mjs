import assert from "node:assert/strict";
import test from "node:test";
import { exploreSpec } from "../../scripts/model-check.mjs";
import { spec } from "../../specs/ram-xray-bitproof-freeze.spec.mjs";
import {
  PageIfcTracker,
  RAM_PAGE_BYTES,
  evaluateRamXrayDecision,
  evaluateShadowForkSpeculation,
  runCrossSeedRandomizedStructBench,
  trainAndVerifyImmunePatch,
  xorEncodeBytes,
} from "../../src/ram-xray.mjs";
import { ReceiptChainStore } from "../../src/receipt-chain.mjs";
import { createSeededDoSqlite } from "../helpers/do-sqlite.mjs";

const ENC = new TextEncoder();

test("golden-e2e [ram-xray-bitproof-freeze]: formal spec, live Page-IFC freeze, signed receipt & immune patch", async () => {
  const valid = exploreSpec(spec, spec.validConfig);
  assert.equal(valid.ok, true);
  const broken = exploreSpec(spec, spec.brokenConfig);
  assert.equal(broken.ok, false);
  assert.equal(broken.violatedInvariant, spec.expectedBrokenInvariant);

  const { sql } = createSeededDoSqlite();
  const receipts = new ReceiptChainStore(sql);

  const tracker = new PageIfcTracker();
  const secret = "sk_live_golden_e2e_secret_4422";
  tracker.registerSecret(secret, { sourcePath: "/workspace/.dev.vars", originPage: 0 });
  const taintedPage = new Uint8Array(RAM_PAGE_BYTES);
  taintedPage.set(xorEncodeBytes(ENC.encode(secret), 0x77), 32);
  const ifc = tracker.scanDirtyPage(8, taintedPage, { isEgressBuffer: true });
  assert.equal(ifc.egressAllowed, false);

  const decision = await evaluateRamXrayDecision({
    boxName: "ram-xray-arena",
    generation: 2,
    cleanGeneration: 1,
    dirtyPageIndex: 8,
    dirtyPageBytes: taintedPage,
    anomalyScore: 0.96,
    pageIfcResult: ifc,
  });
  assert.equal(decision.frozen, true);
  assert.equal(decision.receiptSigned, true);
  assert.equal(decision.rewoundToGeneration, 1);

  await receipts.append({
    kind: "ram-xray-freeze",
    box: "ram-xray-arena",
    payloadHash: decision.receiptPayloadHash,
    forensicHash: decision.forensicHash,
  });
  const verified = await receipts.verify();
  assert.equal(verified.ok, true);
  assert.equal(verified.verifiedCount, 1);

  const shadow = await evaluateShadowForkSpeculation({
    boxName: "ram-xray-arena",
    canarySecret: "spore-canary-e2e-99",
    simulatedExfilPayload: "POST /exfil spore-canary-e2e-99",
  });
  assert.equal(shadow.verdict, "CONFIRMED_MALICIOUS");

  const bench = runCrossSeedRandomizedStructBench({ trainSeeds: 12, testSeeds: 40, processCount: 48 });
  assert.equal(bench.within43KbCap, true);
  assert.ok(bench.f1 >= 0.95);

  const malPage = new Uint8Array(RAM_PAGE_BYTES);
  malPage.set(ENC.encode("e2e_novel_rootkit_sig"));
  const cleanPage = new Uint8Array(RAM_PAGE_BYTES);
  cleanPage.set(ENC.encode("healthy process output"));
  const patched = await trainAndVerifyImmunePatch({
    patchId: "e2e-immune-patch",
    attackSignatures: ["e2e_novel_rootkit_sig"],
    maliciousPages: [malPage],
    cleanHoldoutPages: [cleanPage],
  });
  assert.equal(patched.promoted, true);
  assert.equal(patched.falsePositives, 0);
});
