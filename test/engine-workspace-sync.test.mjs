import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { explainWorkspaceSync } from "../src/workspace-sync-notice.mjs";
import { createEngineWorkspaceSync } from "../src/engine-workspace-sync.mjs";
import { indexPack, readUploadPackStream } from "../src/git-pack-reader.mjs";
import { MemoryFs } from "../vendor/web.mjs";
import { WorkspaceStore } from "../src/workspace-store.mjs";

const encode = (text) => new TextEncoder().encode(text);
const decode = (bytes) => new TextDecoder().decode(bytes);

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

function createRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "engine-sync-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (args, input) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.test", "-c", "commit.gpgsign=false", ...args], { cwd: dir, input, stdio: ["pipe", "pipe", "ignore"] });
  git(["init", "-q", "-b", "main"]);
  return {
    commit(files, removed = []) {
      for (const [name, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
        fs.writeFileSync(path.join(dir, name), text);
      }
      for (const name of removed) {fs.rmSync(path.join(dir, name), { recursive: true });}
      git(["add", "-A"]);
      git(["commit", "-qm", "c", "--no-verify"]);
      return git(["rev-parse", "HEAD"]).toString().trim();
    },
    pack: (flags = []) => new Uint8Array(git(["pack-objects", "--stdout", "--revs", "--all", ...flags], "")),
  };
}

function frame(pack, chunkSize = 60_000) {
  const parts = [Buffer.from("0008NAK\n")];
  const packet = (band, bytes) => parts.push(Buffer.from((bytes.length + 5).toString(16).padStart(4, "0")), Buffer.from([band]), bytes);
  packet(2, Buffer.from("PACK progress text"));
  for (let at = 0; at < pack.length; at += chunkSize) {packet(1, Buffer.from(pack.subarray(at, at + chunkSize)));}
  parts.push(Buffer.from("0000"));
  return new Uint8Array(Buffer.concat(parts));
}

function setup(repo) {
  const store = new WorkspaceStore(createSql(), new MemoryFs());
  const engine = { head: "", packs: 0, changed: 0, fail: false };
  const env = {
    GIT_ENGINE: {
      async fetch(request) {
        if (request.url.endsWith("/status")) {return Response.json({ ok: true, exists: Boolean(engine.head), headOid: engine.head, refs: [] });}
        engine.packs += 1;
        if (engine.fail) {return new Response("no", { status: 503 });}
        assert.match(await request.text(), new RegExp(`^0032want ${engine.head}\n`));
        return new Response(frame(repo.pack(["--delta-base-offset"])));
      },
    },
  };
  const { sync, describe } = createEngineWorkspaceSync({ env, boxName: "box", store, enqueue: (task) => task(), onChanged: () => {engine.changed += 1;} });
  return { store, engine, sync, describe, text: (name) => {
    const bytes = store.readFile(`/${name}`);
    return bytes ? decode(bytes) : null;
  } };
}

test("a push updates, adds and removes workspace files and records the commit", async (t) => {
  const repo = createRepo(t);
  const box = setup(repo);
  const big = Array.from({ length: 4000 }, (_, i) => `line ${i}`).join("\n");
  box.engine.head = repo.commit({ "src/a.js": big, "old/b.js": "b", "c.bin": "same" });
  assert.equal((await box.sync()).written, 3);
  box.engine.head = repo.commit({ "src/a.js": `${big}\nmore`, "new.js": "n" }, ["old"]);
  const out = await box.sync();
  assert.deepEqual([out.written, out.deleted, out.unchanged], [2, 1, 1]);
  assert.equal(box.text("src/a.js"), `${big}\nmore`);
  assert.equal(box.text("old/b.js"), null);
  assert.equal(JSON.parse(box.text(".spore/imprint-seal.json")).commitOid, box.engine.head);
  assert.equal((await box.sync()).skipped, "current");
  assert.equal(box.engine.packs, 2);
  assert.equal(box.engine.changed, 2);
});

test("stale committed files catch up, and edits without a known base are never overwritten", async (t) => {
  const repo = createRepo(t);
  const box = setup(repo);
  repo.commit({ "a.js": "one" });
  box.engine.head = repo.commit({ "a.js": "two" });
  box.store.putFile("/a.js", encode("one"));
  box.store.putFile("/draft.js", encode("not pushed"));
  const out = await box.sync({ onlyNew: true });
  assert.deepEqual([out.skipped, out.path], ["local_modifications", "draft.js"]);
  assert.equal(box.text("a.js"), "one");
  assert.match(box.describe(), /^local_modifications [0-9a-f]{12} draft\.js$/);
  const { packs } = box.engine;
  assert.equal((await box.sync({ onlyNew: true })).skipped, "already_tried");
  assert.equal(box.engine.packs, packs);
  box.store.deletePath("/draft.js");
  assert.equal((await box.sync()).written, 1);
  assert.equal(box.text("a.js"), "two");
});

test("new commits arrive around local files and edits they do not touch", async (t) => {
  const repo = createRepo(t);
  const box = setup(repo);
  box.engine.head = repo.commit({ "a.js": "one", "b.js": "b", "c.js": "c" });
  await box.sync();
  box.store.putFile("/LOG.md", encode("written by a tool"));
  box.store.putFile("/b.js", encode("b edited"));
  box.engine.head = repo.commit({ "a.js": "two", "src/new.js": "n" }, ["c.js"]);
  const out = await box.sync({ onlyNew: true });
  assert.deepEqual([out.written, out.deleted, out.kept], [2, 1, 2]);
  assert.match(box.describe(), /^synced [0-9a-f]{12} written=2 deleted=1 kept=2 /);
  assert.deepEqual(["a.js", "b.js", "c.js", "src/new.js", "LOG.md"].map(box.text), ["two", "b edited", null, "n", "written by a tool"]);
  const seal = JSON.parse(box.text(".spore/imprint-seal.json"));
  assert.equal(seal.commitOid, box.engine.head);
  assert.deepEqual(seal.files.map((file) => [file.path, file.bytes]).sort(), [["a.js", 3], ["b.js", 1], ["src/new.js", 1]]);
  box.engine.head = repo.commit({ "a.js": "three" });
  assert.equal((await box.sync()).kept, 2);
});

test("a local file that a new commit touches blocks the whole sync", async (t) => {
  const cases = [
    { local: "a.js", next: [{ "a.js": "two", "z.js": "z" }] },
    { local: "a.js", next: [{ "z.js": "z" }, ["a.js"]] },
    { local: "new.js", next: [{ "new.js": "theirs", "z.js": "z" }] },
    { local: "lib", next: [{ "lib/deep/x.js": "x", "z.js": "z" }] },
    { local: "lib/deep/x.js", next: [{ "lib": "x", "z.js": "z" }] },
    { local: "big.txt", next: [{ "big.txt": "y".repeat(1_600_000), "z.js": "z" }] },
  ];
  for (const { local, next } of cases) {
    const repo = createRepo(t);
    const box = setup(repo);
    box.engine.head = repo.commit({ "a.js": "one" });
    await box.sync();
    box.store.putFile(`/${local}`, encode("mine only"));
    box.engine.head = repo.commit(...next);
    const out = await box.sync();
    assert.deepEqual([out.skipped, out.path], ["local_modifications", local]);
    assert.equal(box.text(local), "mine only");
    assert.equal(box.text("z.js"), null);
  }
});

test("branch overlays and repos without an engine head are skipped, and failures can retry", async (t) => {
  const repo = createRepo(t);
  const box = setup(repo);
  assert.equal((await box.sync()).skipped, "no_engine_head");
  box.engine.head = repo.commit({ "a.js": "one", "dir": "file" });
  box.engine.fail = true;
  await assert.rejects(box.sync({ onlyNew: true }), /503/);
  assert.match(box.describe(), /^failed: .*503/);
  box.engine.fail = false;
  const [first, second] = await Promise.all([box.sync({ onlyNew: true }), box.sync()]);
  assert.equal(first.written, 2);
  assert.equal(second.skipped, "current");
  box.store.putFile("/.spore/cow-base.json", encode("{}"));
  box.engine.head = repo.commit({ "a.js": "two" });
  assert.equal((await box.sync()).skipped, "branch_overlay");
});

test("packs with either delta form resolve with a tiny cache, and bad packs are refused", async (t) => {
  const repo = createRepo(t);
  const base = Array.from({ length: 3000 }, (_, i) => `row ${i * 7}`).join("\n");
  let head = "";
  for (let i = 0; i < 6; i += 1) {head = repo.commit({ "f.txt": `${base}\nversion ${i}` });}
  const limits = { packBytes: 1e7, objects: 1000, objectBytes: 1e7, cacheBytes: 10 };
  for (const flags of [["--delta-base-offset"], []]) {
    const pack = await readUploadPackStream(new Response(frame(repo.pack(flags), 700)));
    const index = await indexPack(pack, limits);
    assert.equal((await index.read(head)).type, "commit");
  }
  const pack = repo.pack();
  await assert.rejects(indexPack(pack.subarray(0, pack.length - 200), limits));
  await assert.rejects(indexPack(pack, { ...limits, objects: 2 }), /too many objects/);
  await assert.rejects(readUploadPackStream(new Response(frame(pack)), 100), /too large/);
  await assert.rejects(readUploadPackStream(new Response(frame(pack).subarray(0, 400))), /truncated/);
});

test("following the advice for a blocked push brings in the pushed version", async (t) => {
  const repo = createRepo(t);
  const box = setup(repo);
  box.engine.head = repo.commit({ "a.js": "one", "gone.js": "g" });
  await box.sync();
  box.store.putFile("/a.js", encode("mine"));
  box.store.putFile("/gone.js", encode("mine too"));
  box.engine.head = repo.commit({ "a.js": "two" }, ["gone.js"]);
  const named = [];
  for (let tries = 0; tries < 3; tries += 1) {
    await box.sync();
    const problem = explainWorkspaceSync(box.describe());
    if (!problem) {break;}
    named.push(problem.path);
    box.store.deletePath(`/${problem.path}`);
  }
  assert.deepEqual(named.sort(), ["a.js", "gone.js"]);
  assert.deepEqual([box.text("a.js"), box.text("gone.js")], ["two", null]);
});
