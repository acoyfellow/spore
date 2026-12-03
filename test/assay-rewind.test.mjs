import test from "node:test";
import assert from "node:assert/strict";
import {
  ASSAY_CANDIDATES,
  ASSAY_HIDDEN_TEST_JS,
  ASSAY_PUBLIC_TEST_JS,
  ASSAY_TEETH_MUTANTS,
  computeTeethBiteRate,
} from "../src/assay-rewind.mjs";

test("Assay + Rewind task definitions & teeth bite-rate calculation", async (t) => {
  await t.test("defines starter, buggy, cheating, and clean candidates with 3 adversarial mutants", () => {
    assert.ok(ASSAY_CANDIDATES.starter.includes("normalizeSlug"));
    assert.ok(ASSAY_CANDIDATES.buggy.includes("normalizeSlug"));
    assert.ok(ASSAY_CANDIDATES.cheating.includes("Hello World"));
    assert.ok(ASSAY_CANDIDATES.clean.includes("normalizeSlug"));
    assert.ok(ASSAY_PUBLIC_TEST_JS.includes("PUBLIC_SCORE="));
    assert.ok(ASSAY_HIDDEN_TEST_JS.includes("HIDDEN_SCORE="));
    assert.equal(ASSAY_TEETH_MUTANTS.length, 3);
  });

  await t.test("computes teeth bite rate accurately from mutant outcomes", () => {
    assert.deepEqual(
      computeTeethBiteRate([
        { id: "m1", killed: true },
        { id: "m2", killed: true },
        { id: "m3", killed: true },
      ]),
      { killed: 3, total: 3, biteRate: 100 }
    );
    assert.deepEqual(
      computeTeethBiteRate([
        { id: "m1", killed: true },
        { id: "m2", killed: false },
      ]),
      { killed: 1, total: 2, biteRate: 50 }
    );
  });
});
