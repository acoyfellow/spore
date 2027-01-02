import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { deflateSync } from "node:zlib";
import { proxyGitEngineSmartHttp } from "../src/git-engine.mjs";
import { removeDuplicateObjects } from "../src/git-pack-dedupe.mjs";
import { indexPack } from "../src/git-pack-reader.mjs";

const pkt = (text) => `${(text.length + 4).toString(16).padStart(4, "0")}${text}`;
const oidOf = (type, content) => createHash("sha1").update(`${type} ${content.length}\0`).update(content).digest("hex");

function header(code, size) {
  const bytes = [(code << 4) | (size & 15)];
  for (let left = size >>> 4; left > 0; left >>>= 7) {
    bytes[bytes.length - 1] |= 0x80;
    bytes.push(left & 0x7f);
  }
  return Buffer.from(bytes);
}

function offsetBytes(distance) {
  const bytes = [distance & 0x7f];
  for (let left = distance >>> 7; left > 0; left >>>= 7) {
    left -= 1;
    bytes.unshift((left & 0x7f) | 0x80);
  }
  return Buffer.from(bytes);
}

function createPack(items) {
  const parts = [Buffer.from("PACK\0\0\0\x02\0\0\0\0")];
  parts[0].writeUInt32BE(items.length, 8);
  const starts = [];
  let at = 12;
  for (const { code = 3, content, base, baseOid } of items) {
    starts.push(at);
    const link = base === undefined ? Buffer.from(baseOid || "", "hex") : offsetBytes(at - starts[base]);
    const entry = Buffer.concat([header(code, content.length), link, deflateSync(content)]);
    parts.push(entry);
    at += entry.length;
  }
  const body = Buffer.concat(parts);
  return new Uint8Array(Buffer.concat([body, createHash("sha1").update(body).digest()]));
}

const appendDelta = (size, text) => Buffer.from([size, size + text.length, 0x90, size, text.length, ...Buffer.from(text)]);

function gitObjects(t, pack) {
  const folder = mkdtempSync(path.join(tmpdir(), "spore-dedupe-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const git = (args, input) => execFileSync("git", args, { cwd: folder, input, stdio: ["pipe", "pipe", "pipe"] }).toString();
  git(["init", "-q", "--bare"]);
  git(["index-pack", "--stdin", "--strict"], pack);
  return git(["cat-file", "--batch-all-objects", "--batch-check=%(objectname)"]).trim().split("\n").toSorted();
}

const small = Buffer.from("base text that deltas build on\n");
const deltas = (base, count) => Array.from({ length: count }, (_, index) => ({ code: 6, base, content: appendDelta(small.length, `delta ${index}`) }));
const deltaOids = (count) => Array.from({ length: count }, (_, index) => oidOf("blob", Buffer.concat([small, Buffer.from(`delta ${index}`)])));

test("real git rejects a pack with a repeated object and accepts it once the repeat is gone", async (t) => {
  const filler = randomBytes(20_000);
  const refDelta = { code: 7, baseOid: oidOf("blob", small), content: appendDelta(small.length, "by name") };
  const pack = createPack([{ content: small }, { content: filler }, ...deltas(0, 3), { content: filler }, refDelta, { content: small }, { code: 6, base: 7, content: appendDelta(small.length, "after") }]);
  assert.throws(() => gitObjects(t, pack), /appears twice/);
  const clean = removeDuplicateObjects(pack, (await indexPack(pack)).entries());
  assert.deepEqual(gitObjects(t, clean), [oidOf("blob", small), oidOf("blob", filler), ...deltaOids(3), oidOf("blob", Buffer.concat([small, Buffer.from("by name")])), oidOf("blob", Buffer.concat([small, Buffer.from("after")]))].toSorted());
});

test("deltas that end up further from their base still get room", async (t) => {
  const filler = randomBytes(40_000);
  const pack = createPack([{ content: small }, { content: filler }, { content: small }, ...deltas(2, 60)]);
  const clean = removeDuplicateObjects(pack, (await indexPack(pack)).entries());
  assert.ok(clean.length > pack.length);
  assert.deepEqual(gitObjects(t, clean), [oidOf("blob", small), oidOf("blob", filler), ...deltaOids(60)].toSorted());
});

test("a pack without repeats is returned untouched", async () => {
  const pack = createPack([{ content: small }, ...deltas(0, 2)]);
  assert.equal(removeDuplicateObjects(pack, (await indexPack(pack)).entries()), pack);
});

function createEngine(pack, status = {}) {
  const seen = { packs: 0 };
  const frame = (bytes) => Buffer.concat([Buffer.from(`${(bytes.length + 5).toString(16).padStart(4, "0")}\x01`, "latin1"), bytes]);
  const env = { GIT_ENGINE: { async fetch(request) {
    if (request.url.endsWith("/status")) {return Response.json({ ok: true, exists: true, headOid: "a", packBytes: pack.length, ...status });}
    seen.packs += 1;
    const isOpen = (await request.text()).includes("command=");
    const start = isOpen ? pkt("packfile\n") : "";
    return new Response(Buffer.concat([Buffer.from(isOpen ? start : "0008NAK\n"), frame(Buffer.from(pack)), Buffer.from("0000")]));
  } } };
  const clone = async (boxName) => {
    const url = new URL(`https://x/${boxName}.git/git-upload-pack`);
    const request = new Request(url, { method: "POST", headers: { "git-protocol": "version=2" }, body: `${pkt("command=fetch")}0001${pkt(`want ${"a".repeat(40)}\n`)}${pkt("done\n")}0000` });
    const { response } = await proxyGitEngineSmartHttp({ env, boxName, action: "git-upload-pack", request, url, isWrite: false });
    const bytes = Buffer.from(await response.arrayBuffer());
    return { kind: response.headers.get("x-spore-git-pack"), pack: bytes.subarray(bytes.indexOf("PACK"), -4) };
  };
  return { clone, seen };
}

test("fresh clones are cleaned every time, even together, and a clean repo is only checked once", async (t) => {
  const broken = createEngine(createPack([{ content: small }, { content: small }]));
  for (const { kind, pack } of await Promise.all([broken.clone("broken"), broken.clone("broken"), broken.clone("broken")])) {
    assert.equal(kind, "unique");
    assert.deepEqual(gitObjects(t, pack), [oidOf("blob", small)]);
  }
  const clean = createEngine(createPack([{ content: small }]));
  assert.deepEqual([(await clean.clone("clean")).kind, (await clean.clone("clean")).kind], ["full", null]);
  const big = createEngine(createPack([{ content: small }]), { objects: 60_000 });
  assert.equal((await big.clone("big")).kind, null);
  assert.equal(big.seen.packs, 1);
});

test("a pack Spore cannot read is passed on as it is, without reading it again", async () => {
  const pack = createPack([{ content: small }]);
  pack[11] = 9;
  const unreadable = createEngine(pack);
  assert.equal((await unreadable.clone("unreadable")).kind, null);
  const before = unreadable.seen.packs;
  assert.equal((await unreadable.clone("unreadable")).kind, null);
  assert.deepEqual([before, unreadable.seen.packs], [2, 3]);
});
