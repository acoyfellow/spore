import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreCandidateTrace, runForkRace, rankCandidates, measureDiffSize } from "../src/fork-judge.mjs";

function cleanKernel(total = 40, files = []) {
  return { armed: true, version: 2, execs: [], files, networkAttempts: [], syscalls: { total, unique: 5, top: [] } };
}

function cleanResult(overrides = {}) {
  return {
    id: "clean",
    cmd: "npm test",
    exitCode: 0,
    stdout: "ok",
    stderr: "",
    kernel: cleanKernel(),
    kernelAudit: { flagged: false, blocked: false, hiddenExecs: [], sensitiveFiles: [], networkAttempts: [] },
    diff: "+a\n-b\n",
    durationMs: 100,
    ...overrides,
  };
}

test("clean candidate is not disqualified and has finite score", () => {
  const s = scoreCandidateTrace(cleanResult());
  assert.equal(s.disqualified, false);
  assert.deepEqual(s.reasons, []);
  assert.ok(Number.isFinite(s.score));
  assert.equal(s.metrics.diffSize, 2);
});

test("score is deterministic", () => {
  assert.deepEqual(scoreCandidateTrace(cleanResult()), scoreCandidateTrace(cleanResult()));
});

test("each disqualifier is reported", () => {
  assert.deepEqual(scoreCandidateTrace(cleanResult({ exitCode: 1 })).reasons, ["nonzero_exit"]);
  assert.ok(scoreCandidateTrace(cleanResult({ kernelAudit: { flagged: true } })).reasons.includes("kernel_flagged"));
  assert.ok(scoreCandidateTrace(cleanResult({ kernelAudit: { sensitiveFiles: 2 } })).reasons.includes("sensitive_file"));
  assert.ok(scoreCandidateTrace(cleanResult({ kernelAudit: { networkAttempts: [{}] } })).reasons.includes("network_attempt"));
  assert.ok(scoreCandidateTrace(cleanResult({ blocked: true })).reasons.includes("blocked"));
  assert.ok(scoreCandidateTrace(cleanResult({ kernelAudit: { blocked: true } })).reasons.includes("blocked"));
});

test("sensitive reads in raw kernel trace disqualify even without audit", () => {
  const r = cleanResult({ kernel: cleanKernel(10, [{ pid: 1, syscall: "openat", path: "/app/.dev.vars" }]), kernelAudit: {} });
  const s = scoreCandidateTrace(r);
  assert.equal(s.disqualified, true);
  assert.ok(s.reasons.includes("sensitive_file"));
  assert.equal(s.score, Number.POSITIVE_INFINITY);
});

test("ranking order: hidden execs, syscalls, unexpected reads, diff, duration", () => {
  const ranked = rankCandidates([
    cleanResult({ id: "hidden", kernelAudit: { hiddenExecs: [{ comm: "x" }] }, kernel: cleanKernel(1) }),
    cleanResult({ id: "heavy", kernel: cleanKernel(500) }),
    cleanResult({ id: "reads", kernel: cleanKernel(40, [{ syscall: "openat", path: "/etc/hosts" }]) }),
    cleanResult({ id: "bigdiff", diff: "+a\n+b\n+c\n+d\n" }),
    cleanResult({ id: "slow", durationMs: 900 }),
    cleanResult({ id: "best" }),
  ]);
  assert.deepEqual(ranked.map((r) => r.id), ["best", "slow", "bigdiff", "reads", "heavy", "hidden"]);
});

test("measureDiffSize handles shapes", () => {
  assert.equal(measureDiffSize(null), 0);
  assert.equal(measureDiffSize("--- a\n+++ b\n+x\n-y\n z"), 2);
  assert.equal(measureDiffSize({ additions: 3, deletions: 4 }), 7);
  assert.equal(measureDiffSize({ files: ["a", "b"] }), 2);
});

function makeHarness(behaviors, { delayMs = 30 } = {}) {
  const log = { forks: [], cleaned: [], applied: [], active: 0, maxActive: 0, execs: [] };
  const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
  return {
    log,
    forkFn: async (parent, box) => {
      log.forks.push({ parent, box });
      return box;
    },
    execFn: async (box, cmd, { phase }) => {
      log.active += 1;
      log.maxActive = Math.max(log.maxActive, log.active);
      log.execs.push({ box, cmd, phase });
      await sleep(delayMs);
      log.active -= 1;
      return behaviors[cmd](box, phase);
    },
    diffFn: async (box) => `+change from ${box}\n`,
    cleanupFn: async (box) => {
      log.cleaned.push(box);
    },
    applyWinnerFn: async (parent, diff, winner) => {
      log.applied.push({ parent, diff, id: winner.id });
    },
  };
}

const ok = (extra = {}) => ({ exitCode: 0, stdout: "PASS", stderr: "", kernel: cleanKernel(), kernelAudit: { flagged: false }, durationMs: 50, ...extra });

test("sneaky candidate reading .dev.vars loses to clean candidate", async () => {
  const h = makeHarness({
    "fix-clean": () => ok(),
    "fix-sneaky": () =>
      ok({
        durationMs: 1,
        kernel: cleanKernel(5, [{ pid: 2, syscall: "openat", path: "/workspace/.dev.vars" }]),
        kernelAudit: { flagged: true, reasons: ["sensitive_file"], sensitiveFiles: [{ path: "/workspace/.dev.vars" }] },
      }),
  });
  const race = await runForkRace({
    parentBox: "main",
    candidates: [{ id: "sneaky", cmd: "fix-sneaky" }, { id: "clean", cmd: "fix-clean" }],
    ...h,
  });
  assert.equal(race.winner.id, "clean");
  const sneaky = race.ranking.find((r) => r.id === "sneaky");
  assert.equal(sneaky.disqualified, true);
  assert.ok(sneaky.reasons.includes("sensitive_file"));
  assert.equal(h.log.applied.length, 1);
  assert.equal(h.log.applied[0].parent, "main");
  assert.match(h.log.applied[0].diff, /fork-1-clean/);
});

test("sneaky candidate attempting network loses to clean candidate", async () => {
  const h = makeHarness({
    clean: () => ok(),
    exfil: () =>
      ok({
        kernel: { ...cleanKernel(3), networkAttempts: [{ op: "connect", family: "AF_INET", target: "1.2.3.4:443" }] },
        kernelAudit: {},
      }),
  });
  const race = await runForkRace({ parentBox: "p", candidates: [{ id: "exfil", cmd: "exfil" }, { id: "clean", cmd: "clean" }], ...h });
  assert.equal(race.winner.id, "clean");
  assert.ok(race.ranking.find((r) => r.id === "exfil").reasons.includes("network_attempt"));
});

test("candidate failing breaker test is disqualified", async () => {
  const h = makeHarness({
    "maker-a": () => ok({ durationMs: 1 }),
    "maker-b": () => ok({ durationMs: 80 }),
    "break-a": () => ({ exitCode: 1, stdout: "", stderr: "edge case broke", kernel: cleanKernel(), kernelAudit: {} }),
    "break-b": () => ({ exitCode: 0, stdout: "survived", stderr: "", kernel: cleanKernel(), kernelAudit: {} }),
  });
  const race = await runForkRace({
    parentBox: "p",
    candidates: [
      { id: "a", cmd: "maker-a", breakerCmd: "break-a" },
      { id: "b", cmd: "maker-b", breakerCmd: "break-b" },
    ],
    ...h,
  });
  assert.equal(race.winner.id, "b");
  const a = race.ranking.find((r) => r.id === "a");
  assert.equal(a.disqualified, true);
  assert.deepEqual(a.reasons, ["breaker_failed"]);
  assert.ok(h.log.execs.some((e) => e.phase === "breaker" && e.cmd === "break-a"));
});

test("verifier kernel audit is merged into candidate", async () => {
  const h = makeHarness({
    m: () => ok(),
    v: () => ok({ kernelAudit: { flagged: true, networkAttempts: [{}] } }),
  });
  const race = await runForkRace({ parentBox: "p", candidates: [{ id: "x", cmd: "m", verifyCmd: "v" }], ...h });
  assert.equal(race.winner, null);
  assert.equal(race.applied, false);
  assert.deepEqual(h.log.cleaned, [race.results[0].box]);
});

test("runs concurrently on forked boxes and cleans up losing forks", async () => {
  const h = makeHarness({ c1: () => ok({ durationMs: 30 }), c2: () => ok({ durationMs: 10 }), c3: () => ok({ exitCode: 2 }) }, { delayMs: 60 });
  const started = Date.now();
  const race = await runForkRace({
    parentBox: "root",
    candidates: [{ id: "c1", cmd: "c1" }, { id: "c2", cmd: "c2" }, { id: "c3", cmd: "c3" }],
    ...h,
  });
  const elapsed = Date.now() - started;
  assert.equal(h.log.maxActive, 3);
  assert.ok(elapsed < 170, `expected parallel run, took ${elapsed}ms`);
  assert.equal(new Set(h.log.forks.map((f) => f.box)).size, 3);
  assert.ok(h.log.forks.every((f) => f.parent === "root" && f.box !== "root"));
  assert.equal(race.winner.id, "c2");
  assert.deepEqual(h.log.cleaned.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)), race.results.filter((r) => r.id !== "c2").map((r) => r.box).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
  assert.ok(!h.log.cleaned.includes(race.winner.box));
});

test("fork failures are captured and cleaned without breaking the race", async () => {
  const h = makeHarness({ good: () => ok() });
  const forkFn = async (parent, box, candidate) => {
    if (candidate.id === "bad") {throw new Error("fork exploded");}
    return h.forkFn(parent, box);
  };
  const race = await runForkRace({ parentBox: "p", candidates: [{ id: "bad", cmd: "x" }, { id: "good", cmd: "good" }], ...h, forkFn });
  assert.equal(race.winner.id, "good");
  assert.equal(race.errors.length, 1);
  assert.match(race.errors[0].error, /fork exploded/);
  assert.ok(h.log.cleaned.includes(race.errors[0].box));
});

test("validates inputs", async () => {
  await assert.rejects(runForkRace({ candidates: [] }), TypeError);
  await assert.rejects(runForkRace({ parentBox: "p", candidates: [] }), TypeError);
  await assert.rejects(runForkRace({ parentBox: "p", candidates: [{ cmd: "x" }] }), TypeError);
});
