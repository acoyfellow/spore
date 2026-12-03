import test from "node:test";
import assert from "node:assert/strict";
import { TCC_WRAPPER_SH } from "../src/tcc-wrapper.mjs";
import { DEFAULT_BIN_NAMES } from "../src/bin-lazy-fs.mjs";
import { parseSemguardJson, SEMGUARD_CHECK_CMD } from "../src/semguard.mjs";
import { rankCandidates } from "../src/fork-judge.mjs";

test("Spike A & B: tcc -run wrapper + semguard Datalog gate & fork judge", async (t) => {
  await t.test("TCC_WRAPPER_SH bootstraps /tmp/tcc -> /opt/tcc, defaults -static, and emulates -run", () => {
    assert.ok(TCC_WRAPPER_SH.includes("/tmp/tcc/lib/libc.a"));
    assert.ok(TCC_WRAPPER_SH.includes("ln -sfn /tmp/tcc /opt/tcc"));
    assert.ok(TCC_WRAPPER_SH.includes("-run"));
    assert.ok(TCC_WRAPPER_SH.includes("/opt/spore/tcc -static"));
  });

  await t.test("registers semguard in DEFAULT_BIN_NAMES and parses semguard JSON cleanly", () => {
    assert.ok(DEFAULT_BIN_NAMES.includes("semguard"));
    assert.ok(SEMGUARD_CHECK_CMD.includes("RAYON_NUM_THREADS=1"));
    const sample = JSON.stringify({
      passed: false,
      violations: [
        {
          rule: "env-chokepoint",
          severity: "error",
          summary: "Only config reads env vars.",
          file: "src/server.rs",
          line: 2,
          bindings: { From: "app::server::start" },
        },
      ],
      counts: { errors: 1, warnings: 0, baselined: 0 },
      symbols: 15,
      facts: 84,
      timings_ms: { total: 112.4 },
    });
    const parsed = parseSemguardJson(sample);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.passed, false);
    assert.equal(parsed.violations.length, 1);
    assert.equal(parsed.violations[0].rule, "env-chokepoint");
    assert.equal(parsed.symbols, 15);
  });

  await t.test("rankCandidates disqualifies speculative forks with semguard Datalog violations", () => {
    const ranked = rankCandidates([
      {
        id: "violator",
        exitCode: 0,
        durationMs: 20,
        semguard: { passed: false, counts: { errors: 2 }, violations: [{ rule: "layers" }, { rule: "env" }] },
      },
      {
        id: "clean",
        exitCode: 0,
        durationMs: 40,
        semguard: { passed: true, counts: { errors: 0 }, violations: [] },
      },
    ]);
    assert.equal(ranked[0].id, "clean");
    assert.equal(ranked[0].disqualified, false);
    assert.equal(ranked[1].id, "violator");
    assert.equal(ranked[1].disqualified, true);
    assert.ok(ranked[1].reasons.includes("semguard_violation"));
  });
});
