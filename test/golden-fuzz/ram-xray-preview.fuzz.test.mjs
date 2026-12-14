import assert from "node:assert/strict";
import test from "node:test";
import { LazySdkPager, buildSparseSdkManifest } from "../../src/lazy-sdk-pager.mjs";
import { evaluatePreviewClaims } from "../../src/preview-claims.mjs";
import { PageIfcTracker, RAM_PAGE_BYTES, evaluateRamXrayDecision } from "../../src/ram-xray.mjs";

test("fuzz boundary: RAM X-Ray, Preview Claims, and Lazy SDK fail closed on hostile inputs", async () => {
  const tracker = new PageIfcTracker();
  assert.equal(tracker.registerSecret("tiny").ok, false);

  const hostilePage = new Uint8Array(RAM_PAGE_BYTES);
  hostilePage.set(new TextEncoder().encode("LD_PRELOAD=/tmp/evil.so uid=0:escalated"));
  const decision = await evaluateRamXrayDecision({
    boxName: "../../../etc/passwd",
    dirtyPageIndex: 1,
    dirtyPageBytes: hostilePage,
    anomalyScore: 0.99,
  });
  assert.equal(decision.frozen, true);
  assert.ok(!decision.box.includes(".."));

  const badClaims = await evaluatePreviewClaims(
    [null, { kind: "__proto__" }, { kind: "unknown_claim_inject" }],
    { animation: { settled: false }, ramClean: false, ramFrozen: true }
  );
  assert.equal(badClaims.ok, false);
  assert.equal(badClaims.gateState, "killed");

  const pager = new LazySdkPager({
    manifest: buildSparseSdkManifest({ totalBytes: 64 * 1024, symbolCount: 16 }),
  });
  const badSym = await pager.loadSymbol("../../secret/../../etc/shadow");
  assert.equal(badSym.ok, false);
});
