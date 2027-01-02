import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadPinnedFiles } from "../src/preview-pin-pack.mjs";
import { createPreviewTiming } from "../src/preview-timing.mjs";
import { PREBUILT_MANIFEST, PREBUILT_PREFIX, sha256Hex } from "../src/preview-prebuilt.mjs";

const encode = (text) => new TextEncoder().encode(text);
const decode = (files) => Object.fromEntries([...files].map(([path, bytes]) => [path, new TextDecoder().decode(bytes)]));

async function setup(contents = { "a.mjs": "first", "b.wasm": "", "c/d.mjs": "third file" }) {
  const stored = new Map();
  const files = {};
  for (const [path, text] of Object.entries(contents)) {
    const bytes = encode(text);
    files[path] = { sha256: await sha256Hex(bytes), bytes: bytes.length };
    stored.set(`${PREBUILT_PREFIX}${files[path].sha256}`, bytes);
  }
  const state = { reads: 0, packs: new Map(), work: [] };
  const bucket = { get: async (key) => {
    state.reads += 1;
    const bytes = stored.get(key);
    return bytes ? { size: bytes.length, arrayBuffer: async () => bytes.slice().buffer } : null;
  } };
  const cache = {
    match: async (url) => (state.packs.has(url) ? new Response(state.packs.get(url)) : undefined),
    put: async (url, response) => {state.packs.set(url, new Uint8Array(await response.arrayBuffer()));},
  };
  const workspace = new Map([[PREBUILT_MANIFEST, JSON.stringify({ files })]]);
  const load = async (options = {}) => {
    state.reads = 0;
    const loaded = await loadPinnedFiles(options.workspace || workspace, options.bucket || bucket, { waitUntil: (work) => state.work.push(work), open: async () => cache, ...options });
    await Promise.all(state.work.splice(0).map((work) => Promise.resolve(work)));
    return loaded;
  };
  return { contents, files, state, workspace, load };
}

test("pinned files are read once, then come from one cached pack", async () => {
  const { contents, state, load } = await setup();
  const [miss, hit] = [createPreviewTiming(), createPreviewTiming()];
  assert.deepEqual(decode(await load({ timing: miss })), contents);
  assert.deepEqual([state.reads, state.packs.size], [3, 1]);
  assert.deepEqual(decode(await load({ timing: hit })), contents);
  assert.deepEqual([miss, hit].map((timing) => Object.keys(timing.stages)), [["pack", "pins"], ["pack"]]);
  assert.equal(state.reads, 0);
  assert.equal(new URL([...state.packs.keys()][0]).host, JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "")).routes[0].pattern);
});

test("a damaged, short or unreadable pack is never used and is replaced", async () => {
  const { contents, state, load } = await setup();
  await load();
  const [[url, good]] = state.packs;
  for (const bad of [good.map((byte, index) => (index === 7 ? byte ^ 1 : byte)), good.slice(1), new Uint8Array(0)]) {
    state.packs.set(url, bad);
    assert.deepEqual(decode(await load()), contents);
    assert.equal(state.reads, 3);
    assert.deepEqual(state.packs.get(url), good);
  }
  const broken = { match: async () => {throw new Error("cache down");}, put: async () => {throw new Error("cache down");} };
  assert.deepEqual(decode(await load({ open: async () => broken })), contents);
  assert.deepEqual(decode(await load({ open: async () => {throw new Error("no cache");} })), contents);
});

test("changed pins use another pack, and a missing file is an error that caches nothing", async () => {
  const { files, state, workspace, load } = await setup();
  await load();
  const changed = new Map([[PREBUILT_MANIFEST, JSON.stringify({ files: { ...files, "a.mjs": files["c/d.mjs"] } })]]);
  assert.equal(decode(await load({ workspace: changed }))["a.mjs"], "third file");
  assert.equal(state.packs.size, 2);
  const local = new Map([...workspace, ["a.mjs", "edited"]]);
  assert.equal((await load({ workspace: local })).has("a.mjs"), false);
  state.packs.clear();
  await assert.rejects(load({ bucket: { get: async () => null } }), /is not stored/);
  assert.equal(state.packs.size, 0);
});

test("without a request lifetime or cache the files are read directly", async () => {
  const { contents, state, load } = await setup();
  assert.deepEqual(decode(await load({ waitUntil: null })), contents);
  assert.deepEqual(decode(await load({ open: async () => undefined })), contents);
  assert.equal(state.packs.size, 0);
});
