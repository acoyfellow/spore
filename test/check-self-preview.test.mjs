import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { buildSelfPreview, verifySelfPreview } from "../scripts/check-self-preview.mjs";

const COMMIT = "a".repeat(40);
const GOOD = { "x-spore-preview-mode": "worker-js", "x-spore-workspace-sync": `current ${COMMIT.slice(0, 12)}` };

function createRepo(t, files) {
  const dir = mkdtempSync(path.join(tmpdir(), "spore-self-preview-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.test", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: dir, stdio: "ignore" });
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "c");
  return dir;
}

function createSite(replies) {
  let calls = 0;
  const fetchImpl = async (url) => {
    const { gitSha = COMMIT, status = 200, headers = GOOD } = replies[Math.min(calls, replies.length - 1)];
    if (url.endsWith("/health")) {return Response.json({ ok: true, gitSha });}
    calls += 1;
    return new Response("page", { status, headers });
  };
  return { check: (options) => verifySelfPreview({ origin: "https://spore.test", commit: COMMIT, attempts: 3, waitMs: 1, fetchImpl, ...options }) };
}

test("a commit whose preview cannot load a dependency is refused before deploy", async (t) => {
  const files = { "wrangler.jsonc": '{ "main": "src/index.mjs" }', "src/index.mjs": 'import { a } from "./a.mjs"; export default a;', "src/a.mjs": "export const a = 1;" };
  assert.deepEqual(await buildSelfPreview(createRepo(t, files)), { files: 3, modules: 2 });
  const lock = JSON.stringify({ packages: { "node_modules/tool": { resolved: "git+ssh://git@gitlab.com/a/tool.git#main" } } });
  const broken = createRepo(t, { ...files, "src/a.mjs": 'export { a } from "tool";', "package-lock.json": lock });
  await assert.rejects(buildSelfPreview(broken), /No such module "tool" imported by src\/a\.mjs/);
});

test("files that exist on disk but were not committed do not hide a broken preview", async (t) => {
  const dir = createRepo(t, { "wrangler.jsonc": '{ "main": "index.mjs" }', "index.mjs": 'import "./late.mjs";' });
  writeFileSync(path.join(dir, "late.mjs"), "export {};");
  await assert.rejects(buildSelfPreview(dir), /late\.mjs/);
});

test("a pinned file missing from disk must be stored with the right contents", async (t) => {
  const text = "export const n = 1;";
  const sha256 = createHash("sha256").update(text).digest("hex");
  const manifest = JSON.stringify({ files: { "node_modules/tool/index.mjs": { sha256, bytes: text.length }, "dist/app.js": { sha256: "0".repeat(64), bytes: 1 } } });
  const dir = createRepo(t, { "wrangler.jsonc": '{ "main": "index.mjs", "assets": { "directory": "./dist/" } }', "index.mjs": 'export { n } from "./node_modules/tool/index.mjs";', "preview-prebuilt.json": manifest });
  const asked = [];
  const readStored = async (_root, hash) => {asked.push(hash);return Buffer.from(text);};
  assert.equal((await buildSelfPreview(dir, { readStored })).modules, 2);
  assert.deepEqual(asked, [sha256]);
  await assert.rejects(buildSelfPreview(dir, { readStored: async () => Buffer.from("other") }), /does not match its sha256/);
  await assert.rejects(buildSelfPreview(dir, { readStored: async () => {throw new Error("404");} }), /could not be read from storage/);
});

test("the live check waits for the new commit, then passes", async () => {
  const old = { gitSha: "b".repeat(40) };
  const waiting = { headers: { ...GOOD, "x-spore-workspace-sync": "running" } };
  assert.equal((await createSite([old, waiting, {}]).check()).attempt, 3);
});

test("the live check fails on a fallback, an old commit, a stale workspace or an error page", async () => {
  const fallback = { ...GOOD, "x-spore-preview-mode": "markdown-docs", "x-spore-preview-fallback": "worker-module-unresolved", "x-spore-preview-reason": 'No such module "cap-os"' };
  await assert.rejects(createSite([{ headers: fallback }]).check(), /fell back \(worker-module-unresolved\): No such module "cap-os"/);
  await assert.rejects(createSite([{ gitSha: "b".repeat(40) }]).check(), /reports commit b+ instead of a+/);
  const blocked = { ...GOOD, "x-spore-workspace-sync": `local_modifications ${COMMIT.slice(0, 12)} README.md` };
  await assert.rejects(createSite([{ headers: blocked }]).check(), /not on commit a{12}: local_modifications/);
  assert.equal((await createSite([{ headers: blocked }]).check({ isMain: false })).attempt, 1);
  await assert.rejects(createSite([{ status: 500 }]).check(), /HTTP 500/);
});
