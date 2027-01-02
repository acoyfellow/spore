import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { parseGitHubPackage } from "../src/preview-git-package.mjs";
import { buildPreviewModuleGraph } from "../src/preview-modules.mjs";

function createPackageRepo(t) {
  const dir = mkdtempSync(path.join(tmpdir(), "spore-git-package-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (args, input) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.test", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: dir, input, stdio: ["pipe", "pipe", "ignore"] });
  const commit = (files) => {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      writeFileSync(path.join(dir, name), text);
    }
    git(["add", "-A"]);
    git(["commit", "-qm", "c"]);
    return git(["rev-parse", "HEAD"]).toString().trim();
  };
  git(["init", "-q"]);
  git(["config", "uploadpack.allowAnySHA1InWant", "true"]);
  const calls = [];
  const serve = (body) => new Response(git(["upload-pack", "--stateless-rpc", dir], body));
  return { commit, calls, serve, fetchPackage: async (url, init) => {calls.push({ url, init });return serve(init.body);} };
}

const build = (resolved, fetchPackage, limits) => {
  const lock = { packages: { "node_modules/tool": { resolved, integrity: "sha512-other" } } };
  const files = { "index.js": 'import { n } from "tool/sub"; export default n;', "package-lock.json": JSON.stringify(lock) };
  return buildPreviewModuleGraph(new Map(Object.entries(files).map(([name, text]) => [name, new TextEncoder().encode(text)])), "index.js", { fetchPackage, limits });
};
const MANIFEST = JSON.stringify({ type: "module", exports: { "./sub": "./lib/sub.mjs" } });

test("a GitHub package pinned to a commit loads that commit's files", async (t) => {
  const repo = createPackageRepo(t);
  const pinned = repo.commit({ "package.json": MANIFEST, "lib/sub.mjs": 'export { n } from "./n.mjs";', "lib/n.mjs": 'export const n = "pinned";' });
  repo.commit({ "lib/n.mjs": 'export const n = "newer";' });
  const graph = await build(`git+ssh://git@github.com/owner/tool.git#${pinned}`, repo.fetchPackage);
  assert.match(JSON.stringify(graph.modules ?? graph), /pinned/);
  assert.doesNotMatch(JSON.stringify(graph.modules ?? graph), /newer/);
  const [{ url, init }] = repo.calls;
  assert.equal(url, "https://github.com/owner/tool.git/git-upload-pack");
  assert.equal(init.redirect, "manual");
  assert.ok(init.signal);
  assert.equal(init.headers.authorization, undefined);
});

test("a reply that is not the pinned commit, is unavailable or is too large is refused", async (t) => {
  const repo = createPackageRepo(t);
  const pinned = repo.commit({ "package.json": MANIFEST, "lib/sub.mjs": "export const n = 1;" });
  const other = repo.commit({ "lib/sub.mjs": "export const n = 2;" });
  const resolved = `git+https://github.com/owner/tool.git#${pinned}`;
  await assert.rejects(build(resolved, async (_url, init) => repo.serve(init.body.replace(pinned, other))), /Git commit is missing/);
  await assert.rejects(build(resolved, async () => new Response("", { status: 404 })), /GitHub returned HTTP 404/);
  const limits = { packages: 4, tarballBytes: 1_000_000, scannedBytes: 1_000_000, keptBytes: 200, timeoutMs: 5000 };
  await assert.rejects(build(resolved, repo.fetchPackage, { ...limits, keptBytes: 20 }), /too large/);
  await assert.rejects(build(resolved, repo.fetchPackage, { ...limits, tarballBytes: 40 }), /too large/);
});

test("only github.com repos with a full commit are accepted", () => {
  const oid = "a".repeat(40);
  assert.deepEqual(parseGitHubPackage(`git+ssh://git@github.com/a/b.js.git#${oid}`), { repo: "a/b.js", commit: oid });
  for (const bad of [
    `git+ssh://git@github.com/a/b.git#main`,
    `git+ssh://git@github.com/a/b.git#${oid.slice(1)}`,
    `git+https://github.com.evil.test/a/b.git#${oid}`,
    `git+https://user:pass@github.com/a/b.git#${oid}`,
    `git+https://github.com/a/../b.git#${oid}`,
    `git+https://github.com/a/..#${oid}`,
    `git+https://github.com/a/b?x=1#${oid}`,
    `git+http://github.com/a/b.git#${oid}`,
    `git+https://gitlab.com/a/b.git#${oid}`,
  ]) {assert.equal(parseGitHubPackage(bad), null, bad);}
});
