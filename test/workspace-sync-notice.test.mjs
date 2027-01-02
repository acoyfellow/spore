import assert from "node:assert/strict";
import test from "node:test";
import { explainWorkspaceSync, readSyncProblem, saveSyncProblem } from "../src/workspace-sync-notice.mjs";

const BLOCKED = "local_modifications 0123456789ab src/my file.js";

function createStorage() {
  const values = new Map();
  return { get: async (key) => values.get(key), put: async (key, value) => {values.set(key, value);}, delete: async (key) => values.delete(key) };
}

test("a blocked push names the commit, the file and how to take the pushed version", () => {
  const problem = explainWorkspaceSync(BLOCKED);
  assert.match(problem.title, /^Commit 0123456 /);
  assert.equal(problem.path, "src/my file.js");
  assert.match(problem.advice, /save a copy of src\/my file\.js somewhere else, delete it here, then try again/);
});

test("size limits are explained and other errors keep their details private", () => {
  assert.match(explainWorkspaceSync("failed: Git pack is too large").reason, /over 40 MB/);
  assert.doesNotMatch(JSON.stringify(explainWorkspaceSync("failed: engine secret-host (503)")), /secret-host|503/);
  for (const state of ["", undefined, "idle", "running", "current 0123456789ab", "synced 0123456789ab written=1", "branch_overlay"]) {assert.equal(explainWorkspaceSync(state), null);}
});

test("a saved problem stays until a sync succeeds", async () => {
  const storage = createStorage();
  assert.equal(await readSyncProblem(storage), null);
  await saveSyncProblem(storage, BLOCKED);
  for (const state of ["idle", "running", "no_engine_head", "branch_overlay"]) {await saveSyncProblem(storage, state);}
  assert.equal((await readSyncProblem(storage)).path, "src/my file.js");
  await saveSyncProblem(storage, "synced 0123456789ab written=1 deleted=0 kept=0 ms=5");
  assert.equal(await readSyncProblem(storage), null);
  await saveSyncProblem(storage, BLOCKED);
  await saveSyncProblem(storage, "current 0123456789ab");
  assert.equal(await readSyncProblem(storage), null);
});
