import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildLlmsTxt, buildManifest, buildRobotsTxt, buildSitemapXml, renderHeadMeta } from "../src/seo.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("PWA and OpenGraph image assets exist", () => {
  assert.equal(existsSync(join(root, "src", "assets", "og.png")), true);
  assert.equal(existsSync(join(root, "src", "assets", "icon-192.png")), true);
  assert.equal(existsSync(join(root, "src", "assets", "icon-512.png")), true);
});

test("SEO, OpenGraph, Twitter Card, PWA manifest, robots, sitemap, and llms.txt output valid metadata", () => {
  const head = renderHeadMeta("https://spore.customer0.dev");
  assert.match(head, /property="og:image" content="https:\/\/spore\.customer0\.dev\/og\.png"/);
  assert.match(head, /name="twitter:card" content="summary_large_image"/);
  assert.match(head, /rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(head, /rel="canonical" href="https:\/\/spore\.customer0\.dev\/"/);
  const manifest = buildManifest();
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.icons.length, 3);
  assert.match(buildRobotsTxt("https://spore.customer0.dev"), /Sitemap: https:\/\/spore\.customer0\.dev\/sitemap\.xml/);
  assert.match(buildSitemapXml("https://spore.customer0.dev"), /<loc>https:\/\/spore\.customer0\.dev\/<\/loc>/);
  assert.match(buildLlmsTxt("https://spore.customer0.dev"), /POST https:\/\/spore\.customer0\.dev\/api\/js/);
});
