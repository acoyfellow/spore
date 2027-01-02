import assert from "node:assert/strict";
import test from "node:test";
import { createBusyPreviewResponse, readPreviewFiles } from "../src/preview-file-read.mjs";
import { readWorkspaceFiles } from "../src/workspace-bundle.mjs";

const files = new Map([["a.js", new Uint8Array(1)]]);

function reader(results) {
  const state = { reads: 0 };
  const read = async (problems) => {
    problems.push(...results[state.reads]);
    state.reads += 1;
    return files;
  };
  return { state, load: () => readPreviewFiles(read, { wait: async () => {} }) };
}

test("a complete read is used at once", async () => {
  const { state, load } = reader([[]]);
  assert.deepEqual(await load(), { fileMap: files, problems: [], unavailable: false });
  assert.equal(state.reads, 1);
});

test("a failed read is tried once more", async () => {
  const { state, load } = reader([[{ kind: "listing" }], []]);
  assert.deepEqual(await load(), { fileMap: files, problems: [], unavailable: false });
  assert.equal(state.reads, 2);
});

test("no listing means unavailable, but one unreadable file only marks the read incomplete", async () => {
  const listing = [{ kind: "listing" }];
  assert.equal((await reader([listing, listing]).load()).unavailable, true);
  const file = [{ kind: "file", path: "/big.bin" }];
  const partial = await reader([file, file]).load();
  assert.deepEqual([partial.unavailable, partial.problems, partial.fileMap], [false, file, files]);
});

test("files the workspace cannot return are reported", async () => {
  const stub = { fetch: async (request) => (request.url.includes("/files/good.js") ? new Response("ok") : new Response("", { status: 500 })) };
  const problems = [];
  const read = await readWorkspaceFiles({ stub, box: "b", files: [{ path: "/good.js", size: 2 }, { path: "/bad.js", size: 2 }], problems });
  assert.deepEqual([[...read.keys()], problems], [["good.js"], [{ kind: "file", path: "/bad.js" }]]);
});

test("a busy preview is an uncached 503 that asks the browser to retry", () => {
  const response = createBusyPreviewResponse();
  assert.deepEqual([response.status, response.headers.get("retry-after"), response.headers.get("cache-control")], [503, "2", "no-store"]);
});
