import test from "node:test";
import assert from "node:assert/strict";
import { buildRuntimeStarterFiles, isUntouchedBlankScaffold } from "../src/spores/runtime-seed-files.mjs";

test("isUntouchedBlankScaffold detects default 4-file blank starter", () => {
  const starter = buildRuntimeStarterFiles("soma-lobe-lab", "blank");
  assert.equal(isUntouchedBlankScaffold(starter), true);
  const enc = new TextEncoder();
  const asBytes = Object.fromEntries(
    Object.entries(starter).map(([k, v]) => [k, enc.encode(v)])
  );
  assert.equal(isUntouchedBlankScaffold(asBytes), true);
  const withLeadingSlash = Object.fromEntries(
    Object.entries(asBytes).map(([k, v]) => [`/${k}`, v])
  );
  assert.equal(isUntouchedBlankScaffold(withLeadingSlash), true);
});

test("isUntouchedBlankScaffold returns false for user-edited or non-blank workspaces", () => {
  assert.equal(isUntouchedBlankScaffold({}), false);
  const starter = buildRuntimeStarterFiles("soma-lobe-lab", "blank");
  assert.equal(
    isUntouchedBlankScaffold({ ...starter, "src/worker.mjs": "export default {};" }),
    false
  );
  assert.equal(
    isUntouchedBlankScaffold({ ...starter, "README.md": "# My real project\n" }),
    false
  );
});
