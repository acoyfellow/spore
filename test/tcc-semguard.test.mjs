import test from "node:test";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { TCC_WRAPPER_SH } from "../src/tcc-wrapper.mjs";
import { DEFAULT_BIN_NAMES } from "../src/bin-lazy-fs.mjs";
import { parseSemguardJson, SEMGUARD_CHECK_CMD } from "../src/semguard.mjs";
import { rankCandidates } from "../src/fork-judge.mjs";

test("Spike A & B: tcc -run wrapper + semguard Datalog gate & fork judge", async (t) => {
  await t.test("TCC_WRAPPER_SH is valid POSIX sh that bootstraps, defaults -static and emulates -run", () => {
    const syntax = spawnSync("sh", ["-n"], { input: TCC_WRAPPER_SH, encoding: "utf8" });
    assert.equal(syntax.status, 0, syntax.stderr);
    const lines = TCC_WRAPPER_SH.split("\n");
    assert.equal(lines[0], "#!/bin/sh");
    assert.ok(lines.some((l) => l === "set -e"));
    assert.ok(lines.some((l) => /^ln -sfn \/tmp\/tcc \/opt\/tcc$/.test(l)));
    assert.ok(lines.some((l) => /^\s+-run\) RUN_MODE=1 ;;$/.test(l)));
    assert.match(TCC_WRAPPER_SH, /\[ ! -s \/tmp\/tcc\/lib\/libc\.a \]/);
    assert.match(TCC_WRAPPER_SH, /exec \/opt\/spore\/tcc -static "\$@"\n.*\nexec \/opt\/spore\/tcc "\$@"\n$/s);
  });

  await t.test("TCC_WRAPPER_SH behaves: passes args through and forwards -static by default", () => {
    const sandbox = spawnSync(
      "sh",
      [
        "-c",
        `d=$(mktemp -d); mkdir -p $d/tcc/lib $d/tcc/include; echo x > $d/tcc/lib/libc.a; touch $d/tcc/include/alloca.h; printf '%s' "$1" | sed "s#/tmp/tcc#$d/tcc#g; s#/opt/tcc#$d/opt-tcc#g; s#/opt/spore/tcc#echo#g" > $d/w.sh; sh $d/w.sh -c foo.c; sh $d/w.sh -static foo.c; rm -rf $d`,
        "sh",
        TCC_WRAPPER_SH,
      ],
      { encoding: "utf8" }
    );
    assert.equal(sandbox.status, 0, sandbox.stderr);
    assert.deepEqual(sandbox.stdout.trim().split("\n"), ["-c foo.c", "-static foo.c"]);
  });

  await t.test("registers semguard in DEFAULT_BIN_NAMES and parses semguard JSON cleanly", () => {
    assert.ok(DEFAULT_BIN_NAMES.includes("semguard"));
    const tokens = SEMGUARD_CHECK_CMD.split(" ");
    assert.equal(tokens[0], "RAYON_NUM_THREADS=1");
    assert.equal(tokens[tokens.indexOf("--format") + 1], "json");
    assert.equal(tokens[tokens.indexOf("--root") + 1], "/workspace");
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
    assert.deepEqual(ranked[1].reasons, ["semguard_violation"]);
  });

  await t.test("parseSemguardJson fails closed on corrupt payloads", () => {
    for (const bad of ["", "not json", "{", "null"]) {
      const out = parseSemguardJson(bad);
      assert.notEqual(out.ok && out.passed, true);
    }
  });

  await t.test("rankCandidates disqualifies nonzero exits even when semguard is clean", () => {
    const ranked = rankCandidates([
      { id: "crash", exitCode: 1, durationMs: 1, semguard: { passed: true, counts: { errors: 0 }, violations: [] } },
      { id: "ok", exitCode: 0, durationMs: 90, semguard: { passed: true, counts: { errors: 0 }, violations: [] } },
    ]);
    assert.deepEqual(ranked.map((r) => r.id), ["ok", "crash"]);
    assert.deepEqual(ranked[1].reasons, ["nonzero_exit"]);
  });
});
