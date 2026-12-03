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
  for (const pubAsset of [
    "favicon.ico",
    "favicon.svg",
    "favicon-16x16.png",
    "favicon-32x32.png",
    "apple-touch-icon.png",
    "icon-192.png",
    "icon-512.png",
    "icon-maskable-192.png",
    "icon-maskable-512.png",
    "og.png",
    "sw.js",
  ]) {
    assert.equal(existsSync(join(root, "site", "public", pubAsset)), true, `missing site/public/${pubAsset}`);
  }
});

test("SEO, OpenGraph, Twitter Card, PWA manifest, robots, sitemap, and llms.txt output valid metadata", () => {
  const head = renderHeadMeta("https://spore.customer0.dev");
  assert.match(head, /property="og:image" content="https:\/\/spore\.customer0\.dev\/og\.png"/);
  assert.match(head, /name="twitter:card" content="summary_large_image"/);
  assert.match(head, /rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(head, /rel="apple-touch-icon" sizes="180x180" href="\/apple-touch-icon\.png"/);
  assert.match(head, /rel="canonical" href="https:\/\/spore\.customer0\.dev\/"/);
  const manifest = buildManifest();
  assert.equal(manifest.id, "/");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.background_color, "#070b08");
  assert.equal(manifest.theme_color, "#070b08");
  assert.equal(manifest.icons.length, 5);
  assert.equal(manifest.icons.some((i) => i.purpose === "maskable" && i.sizes === "512x512"), true);
  assert.equal(manifest.shortcuts.length >= 2, true);
  assert.match(buildRobotsTxt("https://spore.customer0.dev"), /Sitemap: https:\/\/spore\.customer0\.dev\/sitemap\.xml/);
  assert.match(buildSitemapXml("https://spore.customer0.dev"), /<loc>https:\/\/spore\.customer0\.dev\/<\/loc>/);
  assert.match(buildLlmsTxt("https://spore.customer0.dev"), /POST https:\/\/spore\.customer0\.dev\/api\/js/);
});
