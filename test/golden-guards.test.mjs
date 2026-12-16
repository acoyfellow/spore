import assert from "node:assert/strict";
import test from "node:test";
import { inspectSourceForAdrGuards, runAdrGuards } from "../scripts/check-adr-guards.mjs";
import { verifyDriftLock } from "../scripts/check-drift-lock.mjs";
import { exploreSpec, runAllSpecs } from "../scripts/model-check.mjs";
import { selectAffectedPlan } from "../scripts/test-affected.mjs";

test("formal verification: every golden path spec passes validConfig and catches brokenConfig", async () => {
  const res = await runAllSpecs();
  assert.equal(res.ok, true, JSON.stringify(res.results, null, 2));
  assert.equal(res.results.length, 12);
  for (const item of res.results) {
    assert.equal(item.ok, true, `spec failed: ${item.id}`);
    assert.ok(item.validStates > 1, `spec ${item.id} explored too few states`);
    assert.equal(item.brokenCaught, true, `spec ${item.id} failed to catch brokenConfig`);
    assert.equal(item.brokenViolation, item.expectedBrokenInvariant);
  }
});

test("model checker catches injected invariant bug with exact counterexample trace", () => {
  const toySpec = {
    id: "toy",
    validConfig: { broken: false },
    init: () => ({ count: 0 }),
    actions: (s, cfg) => [
      { action: "step", next: { count: cfg.broken ? -1 : Math.min(2, s.count + 1) } },
    ],
    invariants: {
      NonNegative: (s) => s.count >= 0,
    },
  };
  const okRes = exploreSpec(toySpec, { broken: false });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.statesExplored, 3);

  const failRes = exploreSpec(toySpec, { broken: true });
  assert.equal(failRes.ok, false);
  assert.equal(failRes.violatedInvariant, "NonNegative");
  assert.equal(failRes.counterexample.length, 1);
});

test("ADR guards catch suppressions, skipped tests, bypass flags, duplicate primitives & containers", () => {
  const disableHit = inspectSourceForAdrGuards(
    "src/fake.mjs",
    `const x = 1; ${["oxlint", "disable"].join("-")}-next-line`
  );
  assert.equal(disableHit.length, 1);
  assert.match(disableHit[0], /^\[ADR-004\]/);

  const skipHit = inspectSourceForAdrGuards(
    "test/fake.test.mjs",
    'test.skip("muted", () => {});',
    { isTestFile: true }
  );
  assert.equal(skipHit.length, 1);
  assert.match(skipHit[0], /^\[ADR-004\]/);

  const bypassHit = inspectSourceForAdrGuards(
    "scripts/fake.sh",
    `git commit ${["--no", "verify"].join("-")} -m "oops"`,
    { isWorkflowOrScript: true }
  );
  assert.equal(bypassHit.length, 1);
  assert.match(bypassHit[0], /^\[ADR-004\]/);

  const dupHit = inspectSourceForAdrGuards(
    "src/auth.mjs",
    "async function sha256Hex(x) { return x; }",
    { isGoldenOwner: true }
  );
  assert.equal(dupHit.length, 1);
  assert.match(dupHit[0], /^\[ADR-002\]/);

  const containerHit = inspectSourceForAdrGuards(
    "src/fake.mjs",
    'import "@cloudflare/sandbox";'
  );
  assert.equal(containerHit.length, 1);
  assert.match(containerHit[0], /^\[ADR-001\]/);

  const uiHit = inspectSourceForAdrGuards(
    "site/src/fake.ts",
    'import React from "react";',
    { isSiteFile: true }
  );
  assert.equal(uiHit.length, 1);
  assert.match(uiHit[0], /^\[ADR-005\]/);

  const liveGuards = runAdrGuards();
  assert.equal(liveGuards.ok, true, liveGuards.failures.join("\n"));

  const drift = verifyDriftLock();
  assert.equal(drift.ok, true, drift.failures.join("\n"));
});

test("selective runner targets touched golden paths, runs full on core edits, and stays fast on non-golden edits", () => {
  const fastPlan = selectAffectedPlan(["README.md", "docs/SPIKES-LOG.md"]);
  assert.equal(fastPlan.mode, "fast");
  assert.deepEqual(fastPlan.paths, []);
  assert.deepEqual(fastPlan.testFiles, []);

  const authPlan = selectAffectedPlan(["src/auth.mjs"]);
  assert.equal(authPlan.mode, "targeted");
  assert.deepEqual(authPlan.paths, ["auth-session"]);
  assert.equal(new Set(authPlan.testFiles).has("test/golden-e2e/auth-session.e2e.test.mjs"), true);
  assert.equal(new Set(authPlan.testFiles).has("test/golden-fuzz/boundaries.fuzz.test.mjs"), true);
  assert.equal(new Set(authPlan.testFiles).has("test/golden-e2e/rail-deploy-gate.e2e.test.mjs"), false);

  const corePlan = selectAffectedPlan(["src/core/primitives.mjs"]);
  assert.equal(corePlan.mode, "full");
  assert.equal(corePlan.paths.length, 12);
});
