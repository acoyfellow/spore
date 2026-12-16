import test from "node:test";
import assert from "node:assert/strict";
import {
  computeGitHubWorkspaceDiff,
  importGitHubRepoToWorkspace,
  parseGitHubImportSpec,
  readOriginMetaFromWorkspace,
  scanWorkspaceForSecrets,
  syncWorkspaceToGitHub,
} from "../src/github-sync.mjs";
import { buildLabSeedFiles } from "../src/spores/lab-seed-files.mjs";
import { detectPreviewEntrypoint, serveBoxLivePreview } from "../src/box-preview.mjs";
import { hashGitObject } from "../src/git-smart-http.mjs";

const SLASHES = String.fromCharCode(47, 47);
const GH_HOST = "https:" + SLASHES + "github.com";

test("parseGitHubImportSpec handles bare github.com/owner/repo without scheme", () => {
  const bare = parseGitHubImportSpec("github.com/leostera/spock");
  assert.equal(bare.owner, "leostera");
  assert.equal(bare.repo, "spock");
  assert.equal(bare.slug, "leostera/spock");
});

test("parseGitHubImportSpec handles owner/repo, branch/subdir URLs, and PR URLs", () => {
  assert.deepEqual(parseGitHubImportSpec("cloudflare/mcp"), {
    owner: "cloudflare",
    repo: "mcp",
    slug: "cloudflare/mcp",
    ref: "",
    subdir: "",
    prNumber: null,
  });

  assert.deepEqual(
    parseGitHubImportSpec(`${GH_HOST}/cloudflare/mcp/tree/feat-oauth/apps/workers-bindings`),
    {
      owner: "cloudflare",
      repo: "mcp",
      slug: "cloudflare/mcp",
      ref: "feat-oauth",
      subdir: "apps/workers-bindings",
      prNumber: null,
    }
  );

  assert.deepEqual(parseGitHubImportSpec(`${GH_HOST}/cloudflare/mcp/pull/452`), {
    owner: "cloudflare",
    repo: "mcp",
    slug: "cloudflare/mcp",
    ref: "",
    subdir: "",
    prNumber: 452,
  });

  assert.throws(() => parseGitHubImportSpec("https:" + SLASHES + "evil.example/a/b"), /github\.com/);
  assert.throws(() => parseGitHubImportSpec("cloudflare/mcp", { subdir: "../etc" }), /traversal/);
});

test("importGitHubRepoToWorkspace strips monorepo subdir, detects .mjs Worker, and never persists host token", async () => {
  const workerSource = "export default { async fetch() { return new Response('ok'); } };\n";
  const readmeSource = "# workers-bindings\n";
  const workerSha = (await hashGitObject("blob", new TextEncoder().encode(workerSource))).hash;
  const readmeSha = (await hashGitObject("blob", new TextEncoder().encode(readmeSource))).hash;
  const seenAuth = [];

  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    seenAuth.push(init?.headers?.authorization || "");
    if (u.endsWith("/repos/cloudflare/mcp")) {
      return Response.json({ default_branch: "main", private: true });
    }
    if (u.endsWith("/git/ref/heads/main")) {
      return Response.json({ object: { sha: "basecommit111" } });
    }
    if (u.includes("/git/trees/basecommit111")) {
      return Response.json({
        sha: "basetree111",
        tree: [
          { path: "apps/workers-bindings/src/index.mjs", type: "blob", sha: workerSha, size: workerSource.length },
          { path: "apps/workers-bindings/README.md", type: "blob", sha: readmeSha, size: readmeSource.length },
          { path: "apps/workers-bindings/.dev.vars", type: "blob", sha: "secretsha", size: 20 },
          { path: "apps/workers-bindings/node_modules/pkg/index.js", type: "blob", sha: "nmsha", size: 20 },
          { path: "apps/other-app/index.js", type: "blob", sha: "othersha", size: 20 },
        ],
      });
    }
    if (u.endsWith(`/git/blobs/${workerSha}`)) {
      return Response.json({ encoding: "base64", content: Buffer.from(workerSource).toString("base64") });
    }
    if (u.endsWith(`/git/blobs/${readmeSha}`)) {
      return Response.json({ encoding: "base64", content: Buffer.from(readmeSource).toString("base64") });
    }
    return new Response("not found", { status: 404 });
  };

  const fakeToken = ["token", "host", "only", "999"].join("-");
  const imported = await importGitHubRepoToWorkspace({
    repo: `${GH_HOST}/cloudflare/mcp/tree/main/apps/workers-bindings`,
    token: fakeToken,
    fetchImpl: mockFetch,
  });

  assert.equal(imported.ok, true);
  assert.deepEqual(imported.files, ["README.md", "src/index.mjs"]);
  assert.equal(imported.preview.mode, "worker-js");
  assert.equal(imported.preview.entryPath, "src/index.mjs");
  assert.equal(imported.originMeta.private, true);
  assert.equal(imported.originMeta.subdir, "apps/workers-bindings");
  assert.ok(seenAuth.every((h) => h.endsWith(fakeToken)));

  for (const content of imported.fileMap.values()) {
    assert.equal(String(content).includes(fakeToken), false);
  }
  const meta = readOriginMetaFromWorkspace(imported.fileMap);
  assert.equal(meta?.slug, "cloudflare/mcp");

  const plainFileMap = Object.fromEntries(
    [...imported.fileMap.entries()].map(([k, v]) => [`/${k}`, new TextEncoder().encode(v)])
  );
  const metaFromPlain = readOriginMetaFromWorkspace(plainFileMap);
  assert.equal(metaFromPlain?.slug, "cloudflare/mcp");
  const plainDiff = await computeGitHubWorkspaceDiff(plainFileMap, metaFromPlain);
  assert.equal(plainDiff.totalChanges, 0);

  const emptyDiff = await computeGitHubWorkspaceDiff(imported.fileMap, meta);
  assert.equal(emptyDiff.totalChanges, 0);

  imported.fileMap.set("src/index.mjs", "export default { async fetch() { return new Response('v2'); } };\n");
  imported.fileMap.set("src/new.mjs", "export const v = 2;\n");
  const diff = await computeGitHubWorkspaceDiff(imported.fileMap, meta);
  assert.equal(diff.modified.length, 1);
  assert.equal(diff.modified[0].path, "src/index.mjs");
  assert.equal(diff.added.length, 1);
  assert.equal(diff.added[0].path, "src/new.mjs");
  assert.equal(diff.deleted.length, 0);
});

test("syncWorkspaceToGitHub enforces secret & container proof gates and executes Git Data API push", async () => {
  const baseText = "export default { async fetch() { return new Response('v1'); } };\n";
  const baseSha = (await hashGitObject("blob", new TextEncoder().encode(baseText))).hash;
  const originMeta = {
    provider: "github",
    owner: "cloudflare",
    repo: "mcp",
    slug: "cloudflare/mcp",
    branch: "main",
    baseSha: "commitbase001",
    treeSha: "treebase001",
    subdir: "apps/workers-bindings",
    baseBlobs: { "src/index.mjs": baseSha },
  };

  const leakedMap = new Map([
    [".spore/github-origin.json", JSON.stringify(originMeta)],
    ["src/index.mjs", `const k = "${"ghp" + "_" + "a".repeat(28)}";\n`],
  ]);
  assert.ok(scanWorkspaceForSecrets(leakedMap, ["src/index.mjs"]).length > 0);
  const blocked = await syncWorkspaceToGitHub({
    fileMap: leakedMap,
    dryRun: true,
    boxName: "mcp-fix",
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.status, 422);

  const cleanMap = new Map([
    [".spore/github-origin.json", JSON.stringify(originMeta)],
    ["src/index.mjs", "export default { async fetch() { return new Response('v2'); } };\n"],
  ]);
  const dry = await syncWorkspaceToGitHub({
    fileMap: cleanMap,
    targetBranch: "spore/mcp-oauth-fix",
    dryRun: true,
    boxName: "mcp-fix",
  });
  assert.equal(dry.ok, true);
  assert.equal(dry.dryRun, true);
  assert.equal(dry.proof.ok, true);
  assert.equal(dry.diff.modified.length, 1);

  const calls = [];
  const pushFetch = async (url, init = {}) => {
    const u = String(url);
    const method = init.method || "GET";
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, u, body });
    if (method === "GET" && u.endsWith("/git/commits/commitbase001")) {
      return Response.json({ tree: { sha: "treebase001" } });
    }
    if (method === "POST" && u.endsWith("/git/blobs")) {
      return Response.json({ sha: "newblob999" });
    }
    if (method === "POST" && u.endsWith("/git/trees")) {
      return Response.json({ sha: "newtree999" });
    }
    if (method === "POST" && u.endsWith("/git/commits")) {
      return Response.json({ sha: "newcommit999" });
    }
    if (method === "POST" && u.endsWith("/git/refs")) {
      return Response.json({ ref: "refs/heads/spore/mcp-oauth-fix" }, { status: 201 });
    }
    if (method === "POST" && u.endsWith("/pulls")) {
      return Response.json({ html_url: `${GH_HOST}/cloudflare/mcp/pull/777`, number: 777 }, { status: 201 });
    }
    return new Response("unexpected", { status: 500 });
  };

  const pushed = await syncWorkspaceToGitHub({
    fileMap: cleanMap,
    targetBranch: "spore/mcp-oauth-fix",
    openPr: true,
    dryRun: false,
    token: ["host", "push", "tok"].join("-"),
    boxName: "mcp-fix",
    origin: "https:" + SLASHES + "spore.customer0.dev",
    fetchImpl: pushFetch,
  });
  assert.equal(pushed.ok, true);
  assert.equal(pushed.commitSha, "newcommit999");
  assert.equal(pushed.prNumber, 777);
  const treeCall = calls.find((c) => c.u.endsWith("/git/trees"));
  assert.equal(treeCall.body.tree[0].path, "apps/workers-bindings/src/index.mjs");
});

test("every seeded example lab ships an interactive index.html preview with strict CSP and .mjs worker support", async () => {
  assert.deepEqual(detectPreviewEntrypoint({ "src/index.mjs": "export default {}" }), {
    mode: "worker-js",
    entryPath: "src/index.mjs",
  });

  for (const box of ["lab-mailfs", "lab-mariovm", "lab-circuit", "lab-heist-os"]) {
    const seed = buildLabSeedFiles(box);
    assert.ok(seed && typeof seed["index.html"] === "string", `${box} should include index.html`);
    assert.equal(detectPreviewEntrypoint(seed).mode, "static-html");
    const res = await serveBoxLivePreview({
      env: {},
      boxName: box,
      fileMap: seed,
      request: new Request("https:" + SLASHES + `spore.customer0.dev/preview/${box}/`),
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-spore-preview-mode"), "static-html");
    assert.ok((res.headers.get("content-security-policy") || "").includes("object-src 'none'"));
    assert.equal(res.headers.get("cache-control"), "public, max-age=0, must-revalidate");
    const html = await res.text();
    assert.ok(html.includes("Run Live"));
    assert.ok(html.includes("/api/exec?box="));
  }
});
