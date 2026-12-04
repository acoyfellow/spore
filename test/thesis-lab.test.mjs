import test from "node:test";
import assert from "node:assert/strict";
import {
  THESIS_AGENT_CONTRACT,
  THESIS_PILLARS,
  evaluateThesisVerdict,
} from "../src/thesis-lab.mjs";

test("Spore Thesis 4-in-1 lab defines all 4 arXiv pillars and machine-readable agent contract", () => {
  assert.equal(THESIS_PILLARS.length, 4);
  assert.deepEqual(
    THESIS_PILLARS.map((p) => p.number),
    [1, 2, 3, 4]
  );
  assert.ok(THESIS_PILLARS[0].paper.includes("DeltaBox"));
  assert.ok(THESIS_PILLARS[1].paper.includes("Agent Security"));
  assert.ok(THESIS_PILLARS[2].paper.includes("MCP-DPT"));
  assert.ok(THESIS_PILLARS[3].paper.includes("SpecBench"));
  for (const pillar of THESIS_PILLARS) {
    assert.ok(pillar.humanTakeaway.length > 20);
    assert.ok(pillar.modules.length > 0);
  }
  assert.equal(THESIS_AGENT_CONTRACT.endpoint, "POST /api/lab/thesis");
  assert.ok(THESIS_AGENT_CONTRACT.curl.includes("/api/lab/thesis"));
  assert.equal(THESIS_AGENT_CONTRACT.paper, "PAPER.md");
});

test("evaluateThesisVerdict requires all 4 pillars to pass and fails closed otherwise", () => {
  const full = evaluateThesisVerdict({
    pillar1: { ok: true },
    pillar2: { ok: true },
    pillar3: { ok: true },
    pillar4: { ok: true },
  });
  assert.equal(full.ok, true);
  assert.equal(full.code, "ALL_4_PILLARS_VERIFIED");
  assert.equal(full.passedCount, 4);
  assert.equal(full.totalPillars, 4);

  const partial = evaluateThesisVerdict({
    pillar1: { ok: true },
    pillar2: { ok: false },
    pillar3: { ok: true },
    pillar4: { ok: true },
  });
  assert.equal(partial.ok, false);
  assert.equal(partial.code, "PARTIAL_VERIFICATION");
  assert.equal(partial.passedCount, 3);
  assert.equal(partial.checks[1].ok, false);
});
