import assert from "node:assert/strict";
import test from "node:test";
import { createPreviewFilePack, isPublicWorkspace } from "../src/preview-file-pack.mjs";

const encode = (text) => new TextEncoder().encode(text);
const files = new Map([["src/index.js", encode("export default 1;")], ["empty.txt", new Uint8Array(0)], ["wrangler.json", encode("{}")]]);
const limits = { minBytes: 4, maxBytes: 100 };

function setup() {
  const packs = new Map();
  const cache = {
    match: async (url) => (packs.has(url) ? new Response(packs.get(url)) : undefined),
    put: async (url, response) => {packs.set(url, new Uint8Array(await response.arrayBuffer()));},
  };
  const pack = (options) => createPreviewFilePack({ box: "repo", epoch: "7-0-abc", secret: "hidden", isPublic: true, open: async () => cache, limits, ...options });
  return { packs, pack };
}

test("a stored workspace comes back whole from a pack", async () => {
  const { pack } = setup();
  assert.equal(await pack().read(), null);
  assert.equal(await pack().write(files), true);
  assert.deepEqual(await pack().read(), files);
});

test("another version, box or secret never finds the pack, and its address reveals none of them", async () => {
  const { packs, pack } = setup();
  await pack().write(files);
  for (const other of [{ epoch: "7-1-abc" }, { box: "other" }, { secret: "guess" }]) {assert.equal(await pack(other).read(), null);}
  const [url] = packs.keys();
  assert.match(url, /^https:\/\/spore\.customer0\.dev\/__preview-files\/v1\/[0-9a-f]{64}$/);
});

test("private workspaces and unknown versions are neither stored nor read", async () => {
  const { packs, pack } = setup();
  for (const unusable of [{ isPublic: false }, { epoch: "" }, { secret: "" }]) {assert.equal(await pack(unusable).write(files), false);}
  assert.equal(packs.size, 0);
  await pack().write(files);
  assert.equal(await pack({ isPublic: false }).read(), null);
});

test("only a public record or a listed repo without a record counts as public", () => {
  const publicBoxes = [{ ownerHandle: "ann", name: "site" }];
  const check = (record, owner = "ann", name = "site") => isPublicWorkspace({ record, owner, name, publicBoxes });
  assert.deepEqual([check({ visibility: "public" }, "bob", "x"), check(null), check(undefined)], [true, true, true]);
  assert.deepEqual([check({ visibility: "private" }), check({}), check(null, "bob"), check(null, "ann", "other"), check(null, "", "")], [false, false, false, false, false]);
});

test("small, oversized and text workspaces are not stored", async () => {
  const { packs, pack } = setup();
  for (const map of [new Map(), new Map([["a", encode("abc")]]), new Map([["a", new Uint8Array(101)]]), new Map([["a", "plain text"]])]) {assert.equal(await pack().write(map), false);}
  assert.equal(packs.size, 0);
});

test("damaged packs and cache failures fall back to the workspace", async () => {
  const { packs, pack } = setup();
  await pack().write(files);
  const [[url, good]] = packs;
  for (const bad of [good.slice(0, -1), new Uint8Array(0), new Uint8Array([...good, 1])]) {
    packs.set(url, bad);
    assert.equal(await pack().read(), null);
  }
  for (const open of [async () => undefined, async () => {throw new Error("no cache");}, async () => ({ match: async () => {throw new Error("down");}, put: async () => {throw new Error("down");} })]) {
    assert.equal(await pack({ open }).read(), null);
    assert.equal(await pack({ open }).write(files), false);
  }
});
