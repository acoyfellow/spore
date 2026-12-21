import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { ScoutWarmForkCache, computeWarmKey, handoffScoutWarmFork } from "../src/scout-warm-fork.mjs";
import {
  HEAD_A,
  HEAD_B,
  applyScoutEdits,
  buildFixtureRepo,
  readVfs,
  runScoutWarmForkBench,
  writeVfs,
} from "./helpers/scout-warm-fork-core.mjs";
import { createNodeTsrsBinding, createSporeNamespace, loadTypescript, seedBox } from "./helpers/scout-warm-fork-fixture.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
const ITERATIONS = Number(process.env.SCOUT_WARM_FORK_ITERS || 25);

function memSnapshot() {
  const m = process.memoryUsage();
  return { rss: m.rss, heapUsed: m.heapUsed, arrayBuffers: m.arrayBuffers };
}

function makeWorld() {
  const tsrs = createNodeTsrsBinding();
  const spore = createSporeNamespace();
  const env = { TSRS: tsrs, SPORE: spore };
  const baseFiles = buildFixtureRepo({ modules: 40 });
  const headFiles = applyScoutEdits(baseFiles, 2);
  seedBox(spore, "scout-src", headFiles);
  return { env, tsrs, spore, baseFiles, headFiles };
}

test("scout_warm_fork: warm key is SHA-256 over (repo_head_sha, overlay_sha) and the receipt-chain digest verifies", async () => {
  const { env, baseFiles, headFiles } = makeWorld();
  const cache = new ScoutWarmForkCache({ env });
  const ref = await cache.warm({ repoHeadSha: HEAD_A, baseFiles, files: headFiles, boxName: "scout-src" });
  assert.match(ref.key, /^[0-9a-f]{64}$/);
  assert.match(ref.overlaySha, /^[0-9a-f]{64}$/);
  assert.equal(ref.key, await computeWarmKey({ repoHeadSha: HEAD_A, overlaySha: ref.overlaySha }));
  assert.notEqual(ref.key, await computeWarmKey({ repoHeadSha: HEAD_B, overlaySha: ref.overlaySha }));
  assert.equal(ref.overlay.dirtyPages, 2);
  assert.equal(ref.typecheck.ok, true);
  assert.equal(ref.typecheck.engine, "tsrs-service-binding");
  assert.equal(ref.receipt.proofs.warmKey, ref.key);
  const verdict = await cache.verify(ref);
  assert.equal(verdict.ok, true);
  assert.equal(verdict.chain.verifiedCount, 1);
  assert.equal(verdict.recomputedEntryHash, ref.receipt.entryHash);
  const tampered = { ...ref.receipt, proofs: { ...ref.receipt.proofs, warmKey: "0".repeat(64) } };
  const forged = await cache.verify({ ...ref, receipt: tampered });
  assert.equal(forged.ok, false);
  assert.ok(Object.isFrozen(ref));
});

test("scout_warm_fork: frontier fork hits /mnt/typecheck with 0 recompute and invalidates on HEAD / overlay change", async () => {
  const { env, tsrs, baseFiles, headFiles } = makeWorld();
  const cache = new ScoutWarmForkCache({ env });
  const ref = await cache.warm({ repoHeadSha: HEAD_A, baseFiles, files: headFiles, boxName: "scout-src" });
  const callsAfterWarm = tsrs.calls;
  assert.equal(callsAfterWarm, 1);

  const handoff = await handoffScoutWarmFork({
    env,
    cache,
    sourceBox: "scout-src",
    repoHeadSha: HEAD_A,
    overlaySha: ref.overlaySha,
    targets: [{ box: "frontier-1", fresh: true }, { box: "frontier-2", fresh: true }],
  });
  assert.equal(handoff.ok, true);
  assert.equal(handoff.forks.length, 2);
  for (const lane of handoff.forks) {
    assert.equal(lane.readFile("src/mod0.ts"), headFiles["src/mod0.ts"]);
    assert.equal(lane.readFile("src/mod1.ts"), baseFiles["src/mod1.ts"]);
    await writeVfs(lane.typecheckFs, "run", "workspace");
    const diag = JSON.parse(await readVfs(lane.typecheckFs, "diagnostics.json"));
    assert.equal(diag.ok, true);
    assert.equal(diag.warm, true);
    assert.equal(lane.typecheckFs.recomputeCount, 0);
    assert.equal(lane.typecheckFs.warmHitCount, 1);
    assert.match(await readVfs(lane.typecheckFs, "summary"), /^PASS/);
  }
  assert.equal(tsrs.calls, callsAfterWarm);
  assert.equal(cache.stats.typecheckRecomputes, 0);
  assert.equal(cache.stats.typecheckWarmHits, 2);

  const dirtyLane = handoff.forks[0].typecheckFs;
  await writeVfs(dirtyLane, "check", "const n: number = 'x';\n");
  assert.equal(dirtyLane.recomputeCount, 1);
  assert.equal(tsrs.calls, callsAfterWarm + 1);
  assert.equal(JSON.parse(await readVfs(dirtyLane, "diagnostics.json")).ok, false);

  const missHead = await cache.fork({ repoHeadSha: HEAD_B, overlaySha: ref.overlaySha });
  assert.equal(missHead.hit, false);
  const editedFiles = applyScoutEdits(headFiles, 3);
  const editedRef = await new ScoutWarmForkCache({ env }).warm({ repoHeadSha: HEAD_A, baseFiles, files: editedFiles });
  assert.notEqual(editedRef.overlaySha, ref.overlaySha);
  const missOverlay = await cache.fork({ repoHeadSha: HEAD_A, overlaySha: editedRef.overlaySha });
  assert.equal(missOverlay.hit, false);
  assert.equal(cache.invalidate({ repoHeadSha: HEAD_B }), 1);
  const gone = await cache.fork({ repoHeadSha: HEAD_A, overlaySha: ref.overlaySha });
  assert.equal(gone.hit, false);
  const missHandoff = await handoffScoutWarmFork({ env, cache, sourceBox: "scout-src", repoHeadSha: HEAD_A, overlaySha: ref.overlaySha, targets: [{ box: "frontier-3" }] });
  assert.equal(missHandoff.ok, false);
  const callsBeforeRewarm = tsrs.calls;
  const rewarm = await cache.warm({ repoHeadSha: HEAD_B, baseFiles, files: headFiles });
  assert.equal(tsrs.calls, callsBeforeRewarm + 1);
  assert.notEqual(rewarm.key, ref.key);
  assert.equal(rewarm.receipt.index, 1);
  assert.equal(rewarm.receipt.prevHash, ref.receipt.entryHash);
  assert.equal((await cache.verify(rewarm)).ok, true);
});

test("scout_warm_fork bench: cold frontier setup vs warm CoW handoff (p50/p95 wall ms, memory, recompute counters)", { timeout: 600_000 }, async () => {
  const { env, tsrs, baseFiles, headFiles } = makeWorld();
  const receipts = await runScoutWarmForkBench({
    env,
    tsrs,
    baseFiles,
    headFiles,
    sourceBox: "scout-src",
    iterations: ITERATIONS,
    memSnapshot,
    runtime: `node ${process.version}`,
    typecheckBackend: `env.TSRS stub: typescript ${loadTypescript().version} createProgram, lib.es2022 SourceFiles cached`,
  });
  assert.equal(receipts.cold.tsrsCalls, ITERATIONS);
  assert.equal(receipts.warm.tsrsCalls, 0);
  assert.equal(receipts.warm.typecheckRecomputes, 0);
  assert.equal(receipts.warm.typecheckWarmHits, ITERATIONS);
  assert.equal(receipts.receipt.verified, true);
  assert.ok(receipts.warm.p50Ms < receipts.cold.p50Ms);
  fs.mkdirSync(path.join(REPO, ".cache"), { recursive: true });
  fs.writeFileSync(path.join(REPO, ".cache", "scout-warm-fork-bench.node.json"), JSON.stringify(receipts, null, 2));
  console.log(`SCOUT_WARM_FORK_RECEIPTS ${JSON.stringify(receipts)}`);
});
