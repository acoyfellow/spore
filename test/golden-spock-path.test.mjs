import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseGitHubImportSpec } from "../src/github-sync.mjs";
import { detectPreviewEntrypoint, serveBoxLivePreview } from "../src/box-preview.mjs";

test("Golden Spock path: bare github.com/leostera/spock parses cleanly", () => {
  const spec = parseGitHubImportSpec("github.com/leostera/spock");
  assert.equal(spec.owner, "leostera");
  assert.equal(spec.repo, "spock");
  assert.equal(spec.slug, "leostera/spock");
});

test("Golden Spock path: non-web Rust repo renders README.md as Docs View in preview", async () => {
  const files = {
    "README.md": "# Spock\n\nFormal spec language for agentic development.\n\n```sh\nspock check specs/\n```\n\n- Zero containers\n- <script>alert(1)</script>\n",
    "Cargo.toml": '[package]\nname = "spock"\nversion = "0.1.0"\n',
    ".semguard/rules/ir.dl": "violation(X) :- bad(X).\n",
  };
  assert.deepEqual(detectPreviewEntrypoint(files), { mode: "directory", entryPath: null });
  const res = await serveBoxLivePreview({
    boxName: "spock",
    fileMap: files,
    request: new Request("https://spore.customer0.dev/preview/spock/"),
    subpath: "/",
  });
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<article class="md-card">/);
  assert.match(html, /Spock/);
  assert.equal(html.includes("spock check specs/"), true);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
});

test("Golden Spock path: spore.json custom view supports markdown docs and external docs URL", async () => {
  const mdViewFiles = {
    "spore.json": JSON.stringify({ name: "spock", view: "docs/guide.md" }),
    "README.md": "# Root README\n",
    "docs/guide.md": "# Spock Guide\n\nCustom docs view.\n",
  };
  assert.deepEqual(detectPreviewEntrypoint(mdViewFiles), {
    mode: "markdown-docs",
    entryPath: "docs/guide.md",
  });
  const mdRes = await serveBoxLivePreview({
    boxName: "spock",
    fileMap: mdViewFiles,
    request: new Request("https://spore.customer0.dev/preview/spock/"),
    subpath: "/",
  });
  assert.equal(mdRes.status, 200);
  assert.equal(mdRes.headers.get("x-spore-preview-mode"), "markdown-docs");
  const mdHtml = await mdRes.text();
  assert.match(mdHtml, /Spock Guide/);
  assert.match(mdHtml, /Custom docs view/);

  const extViewFiles = {
    "spore.json": JSON.stringify({ name: "spock", view: "https://spock.leostera.dev" }),
    "README.md": "# Root README\n",
  };
  assert.deepEqual(detectPreviewEntrypoint(extViewFiles), {
    mode: "external-view",
    entryPath: "https://spock.leostera.dev",
  });
  const extRes = await serveBoxLivePreview({
    boxName: "spock",
    fileMap: extViewFiles,
    request: new Request("https://spore.customer0.dev/preview/spock/"),
    subpath: "/",
  });
  assert.equal(extRes.status, 200);
  assert.equal(extRes.headers.get("x-spore-preview-mode"), "external-view");
  const extHtml = await extRes.text();
  assert.match(extHtml, /https:\/\/spock\.leostera\.dev/);
});

test("Golden Spock path: UI exposes custom /repo mount input and unified /new GitHub import", () => {
  const drawer = readFileSync("site/src/box-drawer.ts", "utf8");
  const commands = readFileSync("site/src/app/commands.ts", "utf8");
  const app = readFileSync("site/src/spore-app.ts", "utf8");
  assert.match(drawer, /drawer-mount-repo-input/);
  assert.match(commands, /ImportGitHubBoxCmd/);
  assert.match(commands, /drawer-mount-repo-input/);
  assert.match(app, /ImportGitHubBoxCmd\.make/);
});
