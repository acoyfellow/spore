import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { MemoryFs } from "../vendor/web.mjs";
import { syncArtifactsWorkspace } from "../src/artifacts-workspace-sync.mjs";
import { buildRuntimeStarterFiles } from "../src/spores/runtime-seed-files.mjs";
import { WorkspaceStore } from "../src/workspace-store.mjs";

const TYPES = { "040000": "tree", "100644": "blob", "100755": "exec", "120000": "symlink", "160000": "gitlink" };

function createSql() {
  const db = new DatabaseSync(":memory:");
  return {
    exec(query, ...args) {
      if (args.length === 0 && !/^\s*select/i.test(query)) {
        db.exec(query);
        return [];
      }
      const statement = db.prepare(query);
      return /^\s*select/i.test(query) ? statement.all(...args) : (statement.run(...args), []);
    },
  };
}

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "artifacts-sync-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.test", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: dir, maxBuffer: 1e8, stdio: ["pipe", "pipe", "ignore"] });
  git("init", "-q", "-b", "main");
  const reads = [];
  const repo = {
    log: async ({ ref, limit }) => git("log", `-${limit}`, "--format=%H %T", ref).toString().trim().split("\n").map((line) => ({ hash: line.split(" ")[0], treeHash: line.split(" ")[1] })),
    readTree: async (hash) => git("ls-tree", hash).toString().trim().split("\n").filter(Boolean).map((line) => {
      const [, mode, oid, name] = /^(\d+) \w+ (\w+)\t(.*)$/.exec(line);
      return { mode, type: TYPES[mode], hash: oid, name };
    }),
    readBlob: async (hash) => {
      reads.push(hash);
      return new Blob([git("cat-file", "blob", hash)]);
    },
  };
  const store = new WorkspaceStore(createSql(), new MemoryFs());
  const box = {
    repo, store, reads, dir,
    commit(files, removed = []) {
      for (const [name, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
        fs.writeFileSync(path.join(dir, name), text);
      }
      for (const name of removed) {fs.rmSync(path.join(dir, name));}
      git("add", "-A");
      git("commit", "-qm", "c");
      return git("rev-parse", "HEAD").toString().trim();
    },
    put: (name, text) => store.putFile(`/${name}`, new TextEncoder().encode(text)),
    text: (name) => {
      const bytes = store.readFile(`/${name}`);
      return bytes ? new TextDecoder().decode(bytes) : null;
    },
    sync: (options) => syncArtifactsWorkspace({ repo, branch: "main", boxName: "b", store, enqueue: (task) => task(), ...options }),
  };
  return box;
}

test("a push updates only what changed and keeps unsaved edits it does not touch", async (t) => {
  const box = setup(t);
  box.commit({ "a.js": "one", "b.js": "b", "lib/c.js": "c" });
  assert.equal((await box.sync()).written, 3);
  box.put("b.js", "b edited");
  box.put("draft.js", "draft");
  box.reads.length = 0;
  const head = box.commit({ "a.js": "two" }, ["lib/c.js"]);
  const out = await box.sync();
  assert.deepEqual([out.written, out.deleted, out.kept, out.headOid], [1, 1, 2, head]);
  assert.deepEqual(["a.js", "b.js", "lib/c.js", "draft.js"].map(box.text), ["two", "b edited", null, "draft"]);
  assert.equal(box.reads.length, 2);
  assert.equal(JSON.parse(box.text(".spore/imprint-seal.json")).commitOid, head);
});

test("an unsaved edit that a push also changes stops the sync and is never overwritten", async (t) => {
  const box = setup(t);
  box.commit({ "a.js": "one", "b.js": "b" });
  await box.sync();
  box.put("a.js", "mine");
  const headOid = box.commit({ "a.js": "theirs", "b.js": "b2" });
  assert.deepEqual(await box.sync(), { skipped: "local_modifications", path: "a.js", headOid });
  assert.deepEqual(["a.js", "b.js"].map(box.text), ["mine", "b"]);
  assert.deepEqual(await box.sync({ skipHead: headOid }), { skipped: "local_modifications" });
});

test("a workspace that was never synced catches up from history, but new local files stop it", async (t) => {
  const box = setup(t);
  box.commit({ "a.js": "one", "old.js": "old" });
  box.commit({ "a.js": "two" }, ["old.js"]);
  box.put("a.js", "one");
  box.put("old.js", "old");
  box.put("draft.js", "draft");
  assert.equal((await box.sync()).path, "draft.js");
  assert.equal(box.text("a.js"), "one");
  box.store.deletePath("/draft.js");
  await box.sync();
  assert.deepEqual(["a.js", "old.js"].map(box.text), ["two", null]);
});

test("the untouched starter is replaced, and large files and links are left out", async (t) => {
  const box = setup(t);
  for (const [name, text] of Object.entries(buildRuntimeStarterFiles("b", "blank"))) {box.put(name, text);}
  fs.symlinkSync("a.js", path.join(box.dir, "link"));
  box.commit({ "a.js": "one", "big.bin": "x".repeat(1_600_000) });
  const out = await box.sync();
  assert.deepEqual([out.written, out.oversized], [1, 1]);
  assert.deepEqual(["a.js", "big.bin", "link", "README.md"].map(box.text), ["one", null, null, null]);
  await assert.rejects(box.sync({ limits: { files: 1, fileBytes: 10, totalBytes: 10 } }), /more than 1 files/);
});

test("edits made while files download are noticed, and failed reads change nothing", async (t) => {
  const box = setup(t);
  box.commit({ "a.js": "one" });
  await box.sync();
  const headOid = box.commit({ "a.js": "two" });
  const { readBlob } = box.repo;
  box.repo.readBlob = async () => null;
  await assert.rejects(box.sync(), /missing/);
  assert.equal(box.text("a.js"), "one");
  box.repo.readBlob = async (hash) => {
    box.put("a.js", "typed during sync");
    return readBlob(hash);
  };
  assert.deepEqual(await box.sync(), { skipped: "local_modifications", path: "a.js", headOid });
  assert.equal(box.text("a.js"), "typed during sync");
});
