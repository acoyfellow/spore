import test from "node:test";
import assert from "node:assert/strict";
import { buildDeterministicEnv } from "../src/spores/deterministic.mjs";
import { GroveLedger } from "../src/spores/grovefs.mjs";

test("buildDeterministicEnv is canonical and repeatable", () => {
  const env = buildDeterministicEnv({ seed: 7, frozenEpoch: 1_700_000_000 });
  assert.equal(env.TZ, "UTC");
  assert.equal(env.LC_ALL, "C");
  assert.equal(env.SOURCE_DATE_EPOCH, "1700000000");
  assert.equal(env.SPORE_FROZEN_TIME, "1700000000");
  assert.equal(env.SPORE_DET_SEED, "7");
  assert.equal(env.HOME, "/workspace");
  assert.deepEqual(env, buildDeterministicEnv({ seed: 7, frozenEpoch: 1_700_000_000 }));
  assert.equal(buildDeterministicEnv().SPORE_DET_SEED, "1337");
});

test("GroveLedger dedupes identical blobs", () => {
  const ledger = new GroveLedger();
  const a = ledger.putBlob("hello");
  const b = ledger.putBlob("hello");
  const c = ledger.putBlob("world");
  assert.equal(typeof a === "string" ? a : a.hash, typeof b === "string" ? b : b.hash);
  assert.notEqual(typeof a === "string" ? a : a.hash, typeof c === "string" ? c : c.hash);
});

test("GroveLedger fork, diff and graft", () => {
  const ledger = new GroveLedger();
  ledger.commitTree("main", { "a.txt": "one", "b.txt": "two", "c.txt": "three" });
  ledger.forkBranch("main", "branch-a");
  ledger.commitTree("branch-a", { "a.txt": "one", "b.txt": "TWO", "d.txt": "four" });
  const diff = ledger.diffBranches("main", "branch-a");
  for (const key of ["added", "modified", "removed"]) {assert.ok(key in diff);}
  assert.equal(diff.added.length, 1);
  assert.equal(diff.modified.length, 1);
  assert.equal(diff.removed.length, 1);
  const grafted = ledger.graftBranch("branch-a", "main");
  assert.ok(grafted);
  const after = ledger.diffBranches("main", "branch-a");
  assert.equal(after.added.length + after.modified.length + after.removed.length, 0);
});
