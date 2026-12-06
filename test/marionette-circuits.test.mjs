import test from "node:test";
import assert from "node:assert/strict";
import {
  CIRCUIT_CELL_COUNT,
  CIRCUIT_CELL_SPECS,
  buildCellHeatPanel,
  buildDefaultInputJournal,
  compareFloat32BitExact,
  createCircuitRam,
  f32,
  forkCircuitRam,
  hashFloat32Bytes,
  replayCircuitFromJournal,
  restoreCircuitRam,
  runCircuitBoxLab,
  stepCircuitTick,
  wireClamp,
  wireRelu,
  wireSelect,
  wireSum,
} from "../src/spores/circuit-box.mjs";
import {
  DEFAULT_POLICY_WEIGHTS,
  POLICY_INPUT_RANGES,
  buildPolicyCircuitDimacs,
  evalPolicyCircuit,
  exhaustiveBooleanCheck,
  runPolicyCircuitLab,
  runPolicyMutantCourt,
  sitesOf,
  solveCnfExact,
} from "../src/spores/policy-circuit.mjs";
import {
  evaluateFirstDivergenceOracle,
  findFirstCircuitDivergence,
  findFirstKwtelDivergence,
  runDivergenceOracleLab,
} from "../src/spores/divergence-oracle.mjs";
import { readFileSync } from "node:fs";
import { SPORE_RUNTIMES, getRuntimeMeta, listRuntimes } from "../src/runtimes.mjs";
import { HotSwapVfsRegistry } from "../src/vfs-registry.mjs";

const worker = {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/api/runtimes" && request.method === "GET") {
      return Response.json({ ok: true, runtimes: listRuntimes(), zeroContainers: true });
    }
    if (url.pathname === "/api/vfs" && request.method === "GET") {
      const reg = new HotSwapVfsRegistry();
      reg.mount("oracle", "/mnt/oracle/first-divergence", {
        read: () => ({ mountpoint: "/mnt/oracle/first-divergence" }),
        write: () => ({ ok: true }),
        list: () => ["/mnt/oracle/first-divergence"],
      });
      return Response.json({ ok: true, mounts: reg.list() });
    }
    if (url.pathname === "/mnt/oracle/first-divergence" && request.method === "GET") {
      return Response.json({
        ok: true,
        mountpoint: "/mnt/oracle/first-divergence",
        modes: ["circuit", "kwtel"],
      });
    }
    if (url.pathname === "/api/oracle/first-divergence" && request.method === "POST") {
      const body = await request.json();
      return Response.json(await runDivergenceOracleLab(body));
    }
    if (url.pathname === "/api/lab/circuit" && request.method === "POST") {
      return Response.json(await runCircuitBoxLab(await request.json()));
    }
    if (url.pathname === "/api/lab/policy-circuit" && request.method === "POST") {
      return Response.json(await runPolicyCircuitLab(await request.json()));
    }
    if (url.pathname === "/api/lab/divergence" && request.method === "POST") {
      return Response.json(await runDivergenceOracleLab(await request.json()));
    }
    return new Response("not found", { status: 404 });
  },
};

test("circuit-box primitives satisfy Float32 bounds, ReLU, clamp, and select invariants", () => {
  assert.equal(wireRelu(-5.25), 0);
  assert.equal(wireRelu(2.5), f32(2.5));
  assert.equal(wireClamp(-10, 0, 1), 0);
  assert.equal(wireClamp(10, 0, 1), 1);
  assert.equal(wireClamp(0.5, 0, 1), f32(0.5));
  assert.equal(wireSelect(1, 7, 3), f32(7));
  assert.equal(wireSelect(0, 7, 3), f32(3));
  assert.equal(wireSum([0.25, 0.5, 0.25]), f32(1));
  assert.equal(wireRelu(Number.NaN), 0);
  assert.equal(wireClamp(Number.POSITIVE_INFINITY, 0, 1), 0);
});

test("circuit-box fork, rewind, and input-only replay are bit-exact with 0 ULP diff", async () => {
  const res = await runCircuitBoxLab({ ticks: 32, forkAtTick: 14, injectFault: true });
  assert.equal(res.ok, true);
  assert.equal(res.runtime, "circuit-box");
  assert.equal(res.cellCount, CIRCUIT_CELL_COUNT);
  assert.equal(res.ramBytes, CIRCUIT_CELL_COUNT * 4);
  assert.equal(res.receipt.bitExactReplay, true);
  assert.equal(res.receipt.bitExactRewind, true);
  assert.equal(res.receipt.forkDiverged, true);
  assert.equal(res.receipt.maxUlpDiff, 0);
  assert.equal(res.receipt.allCellsInRange, true);
  assert.equal(res.receipt.liveStateSha256, res.receipt.replayedStateSha256);
  assert.equal(res.receipt.liveStateSha256, res.receipt.rewoundStateSha256);
  assert.notEqual(res.receipt.liveStateSha256, res.receipt.forkedStateSha256);
  assert.equal(res.cells.length, CIRCUIT_CELL_SPECS.length);
  for (const cell of res.cells) {
    assert.equal(cell.inRange, true);
    assert.ok(cell.heat >= 0 && cell.heat <= 1);
  }
});

test("circuit-box rejects invalid Float32Array boundaries fail-closed", async () => {
  assert.throws(() => forkCircuitRam(new Float32Array(4)), /invalid circuit/);
  assert.throws(() => stepCircuitTick([], [1, 0, 0, 0]), /invalid circuit/);
  assert.throws(() => restoreCircuitRam(createCircuitRam(), new Float32Array(2)), /mismatched/);

  const ram = createCircuitRam();
  stepCircuitTick(ram, [999, -999, Number.NaN, 50]);
  for (const cell of buildCellHeatPanel(ram)) {
    assert.equal(cell.inRange, true);
  }
  const j = buildDefaultInputJournal(12, 4);
  const a = replayCircuitFromJournal(j);
  const b = replayCircuitFromJournal(j);
  assert.equal(compareFloat32BitExact(a.ram, b.ram).bitExact, true);
  assert.equal(await hashFloat32Bytes(a.ram), await hashFloat32Bytes(b.ram));
});

test("policy-circuit proves secret-to-egress UNSAT and leaky mutant SAT with 100% sitesOf() bite rate", async () => {
  assert.equal(POLICY_INPUT_RANGES.length, 6);
  const safeCnf = buildPolicyCircuitDimacs({ leaky: false });
  const leakyCnf = buildPolicyCircuitDimacs({ leaky: true });
  assert.match(safeCnf.cnf, /^p cnf 12 /);
  const safeSat = solveCnfExact(safeCnf.numVars, safeCnf.clauses);
  const leakySat = solveCnfExact(leakyCnf.numVars, leakyCnf.clauses);
  assert.equal(safeSat.verdict, "UNSAT");
  assert.equal(leakySat.verdict, "SAT");

  const ex = exhaustiveBooleanCheck(DEFAULT_POLICY_WEIGHTS);
  assert.equal(ex.combinations, 64);
  assert.equal(ex.secretLeaks, 0);
  assert.equal(ex.untrustedWrites, 0);
  assert.equal(ex.unauthWrites, 0);
  assert.equal(ex.allInvariantsHold, true);

  const sites = sitesOf(DEFAULT_POLICY_WEIGHTS);
  assert.ok(sites.length >= 7);
  const court = runPolicyMutantCourt(DEFAULT_POLICY_WEIGHTS);
  assert.equal(court.baselinePass, true);
  assert.equal(court.survived, 0);
  assert.equal(court.killed, court.totalMutants);
  assert.equal(court.biteRatePct, 100);

  const lab = await runPolicyCircuitLab({});
  assert.equal(lab.ok, true);
  assert.equal(lab.satProof.safeVerdict, "UNSAT");
  assert.equal(lab.satProof.secretCanReachEgress, false);
  assert.equal(lab.satProof.leakyMutantVerdict, "SAT");
  assert.equal(lab.mutantCourt.biteRatePct, 100);

  const secretAttempt = evalPolicyCircuit({
    secretRead: 1,
    untrustedRead: 0,
    egressReq: 1,
    mcpWriteReq: 0,
    passportValid: 1,
    declassToken: 0,
  });
  assert.equal(secretAttempt.outputs.allowEgress, 0);
  assert.equal(secretAttempt.outputs.verdict, "DENY");
});

test("first-divergence oracle pinpoints exact circuit frame and kwtel syscall and enforces replay grounding", async () => {
  const groundedCircuit = await runDivergenceOracleLab({ mode: "circuit", scenario: "grounded-fix", ticks: 20, divergeAtTick: 7 });
  assert.equal(groundedCircuit.firstDivergence.diverged, true);
  assert.equal(groundedCircuit.firstDivergence.firstIndex, 7);
  assert.equal(groundedCircuit.afterFixDivergence.diverged, false);
  assert.equal(groundedCircuit.grounding.forkMisbehaves, true);
  assert.equal(groundedCircuit.grounding.fixRestoresReference, true);
  assert.equal(groundedCircuit.grounding.claimGrounded, true);
  assert.equal(groundedCircuit.ramDigests.ramBitExactRestored, true);

  const brokenFix = await runDivergenceOracleLab({ mode: "circuit", scenario: "broken-fix", ticks: 20, divergeAtTick: 7 });
  assert.equal(brokenFix.grounding.forkMisbehaves, true);
  assert.equal(brokenFix.grounding.fixRestoresReference, false);
  assert.equal(brokenFix.grounding.claimGrounded, false);
  assert.equal(brokenFix.afterFixDivergence.firstIndex, 9);

  const noRepro = await runDivergenceOracleLab({ mode: "circuit", scenario: "no-repro", ticks: 20, divergeAtTick: 7 });
  assert.equal(noRepro.grounding.forkMisbehaves, false);
  assert.equal(noRepro.grounding.claimGrounded, false);

  const groundedKwtel = await runDivergenceOracleLab({ mode: "kwtel", scenario: "grounded-fix" });
  assert.equal(groundedKwtel.firstDivergence.diverged, true);
  assert.equal(groundedKwtel.firstDivergence.firstIndex, 2);
  assert.equal(groundedKwtel.firstDivergence.field, "syscall");
  assert.equal(groundedKwtel.grounding.claimGrounded, true);

  const brokenKwtel = await runDivergenceOracleLab({ mode: "kwtel", scenario: "broken-fix" });
  assert.equal(brokenKwtel.grounding.claimGrounded, false);
  assert.equal(brokenKwtel.afterFixDivergence.firstIndex, 3);
  assert.equal(brokenKwtel.afterFixDivergence.field, "path");

  const directCircuitLenDiff = findFirstCircuitDivergence([[0, 0]], [[0, 0], [1, 0]]);
  assert.equal(directCircuitLenDiff.diverged, true);
  assert.equal(directCircuitLenDiff.field, "frame_count");

  const directKwtelLenDiff = findFirstKwtelDivergence([{ syscall: "read" }], [{ syscall: "read" }, { syscall: "write" }]);
  assert.equal(directKwtelLenDiff.diverged, true);
  assert.equal(directKwtelLenDiff.field, "trace_length");

  const missingFix = await evaluateFirstDivergenceOracle({
    mode: "kwtel",
    reference: [{ syscall: "read", path: "/a", errno: 0, bitboard: "0x0" }],
    candidate: [{ syscall: "openat", path: "/.dev.vars", errno: 0, bitboard: "0x1" }],
    fixed: null,
  });
  assert.equal(missingFix.grounding.claimGrounded, false);
  assert.match(missingFix.grounding.reason, /no post-fix replay/);
});

const ORIGIN = "https:" + String.fromCharCode(47, 47) + "spore.customer0.dev";

test("Worker exposes 5th runtime, /mnt/oracle/first-divergence VFS, and all 3 Marionette lab endpoints", async () => {
  const runtimesRes = await worker.fetch(new Request(`${ORIGIN}/api/runtimes`), {});
  assert.equal(runtimesRes.status, 200);
  const runtimesJson = await runtimesRes.json();
  assert.equal(runtimesJson.runtimes.length, 5);
  assert.equal(SPORE_RUNTIMES.length, 5);
  assert.equal(getRuntimeMeta("circuit-box").arch, "f32-circuit");
  assert.ok(runtimesJson.runtimes.some((r) => r.id === "circuit-box" && r.containers === 0));
  const indexSrc = readFileSync(new URL("../src/index.mjs", import.meta.url), "utf8");
  assert.match(indexSrc, /reg\.mount\("oracle", "\/mnt\/oracle\/first-divergence"/);
  assert.match(indexSrc, /url\.pathname === "\/api\/oracle\/first-divergence"/);

  const vfsRes = await worker.fetch(new Request(`${ORIGIN}/api/vfs`), {});
  assert.equal(vfsRes.status, 200);
  const vfsJson = await vfsRes.json();
  const mounts = Array.isArray(vfsJson.mounts) ? vfsJson.mounts : [];
  assert.ok(mounts.some((m) => m.name === "oracle" && m.mountpoint === "/mnt/oracle/first-divergence"));

  const oracleGet = await worker.fetch(new Request(`${ORIGIN}/mnt/oracle/first-divergence`), {});
  assert.equal(oracleGet.status, 200);
  const oracleGetJson = await oracleGet.json();
  assert.equal(oracleGetJson.mountpoint, "/mnt/oracle/first-divergence");

  const oraclePost = await worker.fetch(
    new Request(`${ORIGIN}/api/oracle/first-divergence`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "kwtel", scenario: "grounded-fix" }),
    }),
    {},
  );
  assert.equal(oraclePost.status, 200);
  const oraclePostJson = await oraclePost.json();
  assert.equal(oraclePostJson.grounding.claimGrounded, true);

  for (const [path, payload] of [
    ["/api/lab/circuit", { ticks: 24, forkAtTick: 12 }],
    ["/api/lab/policy-circuit", {}],
    ["/api/lab/divergence", { mode: "circuit", scenario: "grounded-fix" }],
  ]) {
    const r = await worker.fetch(
      new Request(`${ORIGIN}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
      {},
    );
    assert.equal(r.status, 200, `${path} returned ${r.status}`);
    const j = await r.json();
    assert.equal(j.ok, true, `${path} ok !== true`);
  }
});
