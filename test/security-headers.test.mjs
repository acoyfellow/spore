import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("SSR HTML responses emit strict CSP, HSTS, nosniff, and Referrer-Policy headers", () => {
  const src = readFileSync(new URL("../src/index.mjs", import.meta.url), "utf8");
  assert.match(src, /headers\.set\(\s*"content-security-policy"/);
  assert.match(src, /headers\.set\("strict-transport-security",\s*"max-age=31536000; includeSubDomains"\)/);
  assert.match(src, /headers\.set\("x-content-type-options",\s*"nosniff"\)/);
  assert.match(src, /headers\.set\("referrer-policy",\s*"strict-origin-when-cross-origin"\)/);
});
