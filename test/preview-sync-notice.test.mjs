import assert from "node:assert/strict";
import test from "node:test";
import { createSyncProblemResponse, explainSyncProblem } from "../src/preview-sync-notice.mjs";
import { buildRuntimeStarterFiles } from "../src/spores/runtime-seed-files.mjs";

const tooMany = "failed: This repo has more than 5,000 files, the most a workspace holds";
const respond = (options) => createSyncProblemResponse({ state: tooMany, fileMap: new Map(), subpath: "/", method: "GET", ...options });

test("each size limit is explained, and other failures stay private", () => {
  assert.match(explainSyncProblem(tooMany).reason, /^This repo has more than 5,000 files, the most a preview can load\.$/);
  assert.match(explainSyncProblem("failed: This repo has more than 24 MB of files, the most a workspace holds").reason, /24 MB of files/);
  assert.match(explainSyncProblem("failed: Git pack is too large").reason, /over 40 MB/);
  assert.match(explainSyncProblem("failed: Git pack has too many objects").advice, /history/);
  for (const state of ["", "idle", "running", "current 0123456789ab", "local_modifications 0123456789ab a.js", "failed: git engine upload-pack failed (503)", `${tooMany}<script>`]) {
    assert.equal(explainSyncProblem(state), null, state);
  }
});

test("only the front page of a workspace with nothing of its own shows the notice", async () => {
  const response = respond();
  assert.equal(response.status, 422);
  assert.match(await response.text(), /too big to preview[\s\S]*more than 5,000 files/);
  assert.equal(await respond({ method: "HEAD" }).text(), "");
  const starter = new Map(Object.entries(buildRuntimeStarterFiles("demo", "blank")));
  assert.equal(respond({ fileMap: starter }).status, 422);
  assert.equal(respond({ fileMap: new Map([["index.html", "<h1>Older version</h1>"]]) }), null);
  assert.equal(respond({ subpath: "/app.js" }), null);
  assert.equal(respond({ method: "POST" }), null);
  assert.equal(respond({ state: "idle" }), null);
});
