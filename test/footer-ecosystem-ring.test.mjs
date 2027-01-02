import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { renderSporeSsr } from "../vendor/site-ssr.mjs";

const HTTPS = "https:" + String.fromCharCode(47, 47);

const REMOVED_ECOSYSTEM_LINKS = [
  `${HTTPS}coey.dev/cosm`,
  `${HTTPS}cosmic.customer0.dev`,
  `${HTTPS}cosmic.customer0.dev/browser`,
  `${HTTPS}cosm-ui.customer0.dev`,
  `${HTTPS}cloudterm.customer0.dev`,
];

test("SSR footer omits removed ecosystem ring links", async () => {
  const result = await renderSporeSsr({ pathname: "/", search: "", hash: "" });
  if (!result.ok) {
    assert.equal(existsSync("site/dist/index.html"), false, "SSR must succeed once site/dist is built");
    return;
  }
  assert.equal(result.ok, true);
  assert.doesNotMatch(result.html, /aria-label="Ecosystem"/);
  for (const href of REMOVED_ECOSYSTEM_LINKS) {
    assert.equal(result.html.includes(`href="${href}"`), false, `unexpected ecosystem link ${href}`);
  }
});
