import test from "node:test";
import assert from "node:assert/strict";
import { isBlankOrScaffoldFileList, isUntouchedBlankScaffold } from "../src/spores/runtime-seed-files.mjs";
import { readArtifactsTreePaths, readArtifactsFileBlob } from "../src/artifacts-git.mjs";

test("isBlankOrScaffoldFileList ignores shell history files alongside blank scaffold", () => {
  const myAxFiles = [
    { path: "/.ash_history", size: 3 },
    { path: "/README.md", size: 268 },
    { path: "/index.html", size: 429 },
    { path: "/main.sh", size: 37 },
    { path: "/spore.json", size: 93 },
  ];
  assert.equal(isBlankOrScaffoldFileList(myAxFiles), true);
  assert.equal(
    isUntouchedBlankScaffold({
      ".ash_history": "ls\n",
      "README.md": "# my-ax\n\nZero-container **Linux 7.3 aarch64** Durable Object spore (`blank`).\n",
      "index.html": "<h1>my-ax</h1>",
      "main.sh": "#!/bin/sh\n",
      "spore.json": "{}",
    }),
    true
  );
  assert.equal(isBlankOrScaffoldFileList([...myAxFiles, { path: "/src/app.ts", size: 120 }]), false);
});

test("readArtifactsTreePaths uses readTreeAtPath cursor pagination when available", async () => {
  let calls = 0;
  const repo = {
    async readTreeAtPath({ cursor }) {
      calls += 1;
      if (!cursor) {
        return {
          truncated: true,
          cursor: "page2",
          entries: Array.from({ length: 1000 }, (_, i) => ({
            path: `src/file-${i}.ts`,
            type: "blob",
            hash: `h${i}`,
          })),
        };
      }
      return {
        truncated: false,
        entries: Array.from({ length: 506 }, (_, i) => ({
          path: `test/spec-${i}.ts`,
          type: "blob",
          hash: `t${i}`,
        })),
      };
    },
  };
  const res = await readArtifactsTreePaths({ repo, ref: "main" });
  assert.equal(res.ok, true);
  assert.equal(calls, 2);
  assert.equal(res.entries.length, 1506);
  assert.equal(res.truncated, false);
});

test("readArtifactsFileBlob uses repo.readFile fast path when available", async () => {
  const repo = {
    async readFile({ ref, path }) {
      assert.equal(ref, "main");
      assert.equal(path, "README.md");
      return new Blob(["# my-ax real readme"]);
    },
  };
  const bytes = await readArtifactsFileBlob({ repo, ref: "main", path: "/README.md" });
  assert.equal(new TextDecoder().decode(bytes), "# my-ax real readme");
});

import { isUntouchedBlankScaffoldFile } from "../src/spores/runtime-seed-files.mjs";

test("isUntouchedBlankScaffoldFile detects stale starter README.md vs real README.md", () => {
  const stale = "# my-ax\n\nZero-container **Linux 7.3 aarch64** Durable Object spore (`blank`).\n";
  assert.equal(isUntouchedBlankScaffoldFile("README.md", stale), true);
  assert.equal(isUntouchedBlankScaffoldFile("/README.md", "# My AX\n\nReal repo readme.\n"), false);
  assert.equal(isUntouchedBlankScaffoldFile("main.sh", "#!/bin/sh\nuname -a\nls -la /workspace\n"), true);
});
