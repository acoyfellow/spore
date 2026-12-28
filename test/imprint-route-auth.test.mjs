import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("POST /api/boxes/:box/imprint/(seal|ask) enforces resolveAuthorizedBoxTarget with requireWrite on seal", () => {
  const src = fs.readFileSync("src/index.mjs", "utf8");
  const start = src.indexOf(String.raw`const imprintMatch = url.pathname.match(/^\/api\/boxes\/([^/]+)\/imprint\/(seal|ask)$/);`);
  assert.ok(start > 0, "imprint route handler missing");
  const block = src.slice(start, start + 1400);
  assert.match(block, /resolveAuthorizedBoxTarget\s*\(\s*box,\s*request,\s*env,\s*\{[\s\S]*requireWrite:\s*op === "seal"/);
  assert.match(block, /if \(!target\.ok\)\s*\{\s*return Response\.json\(target,\s*\{\s*status:\s*target\.status \|\| 401\s*\}\);/);
  assert.ok(block.indexOf("resolveAuthorizedBoxTarget") < block.indexOf("persistImprintSeal"));
});
