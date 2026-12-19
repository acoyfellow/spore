import test from "node:test";
import assert from "node:assert/strict";
import { executeSporeGraph } from "../src/core/graph.mjs";

test("executeSporeGraph runs write_files -> fast_wasm -> read_file in 1 call", async () => {
  const mem = new Map();
  const res = await executeSporeGraph(
    [
      { op: "write_files", files: [{ path: "/in.txt", content: "hello" }] },
      { op: "fast_wasm", path: "/leaf.wasm.hex" },
      { op: "read_file", path: "/in.txt" },
    ],
    {
      writeFiles: async (files) => {
        for (const f of files) mem.set(f.path, f.content);
        return { ok: true, count: files.length };
      },
      languageExec: async () => ({ ok: true, target: "fast-wasm", bootMs: 0, stdout: "59" }),
      readFile: async (path) => ({ ok: mem.has(path), path, content: mem.get(path) }),
      exec: async () => ({ ok: true }),
    }
  );
  assert.equal(res.ok, true);
  assert.equal(res.completedSteps, 3);
  assert.equal(res.results[1].output.stdout, "59");
  assert.equal(res.results[2].output.content, "hello");
});
