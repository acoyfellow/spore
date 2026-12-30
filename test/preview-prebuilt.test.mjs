import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildPreviewModuleGraph } from "../src/preview-modules.mjs";
import { PREBUILT_MANIFEST, PREBUILT_PREFIX, loadPrebuiltFiles, readPrebuiltEntries, sha256Hex } from "../src/preview-prebuilt.mjs";

const encode = (text) => new TextEncoder().encode(text);
const readRoot = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function setup(outputs, sources) {
  const blobs = new Map();
  const files = {};
  for (const [path, text] of Object.entries(outputs)) {
    const bytes = encode(text);
    const sha256 = await sha256Hex(bytes);
    files[path] = { sha256, bytes: bytes.length };
    blobs.set(`${PREBUILT_PREFIX}${sha256}`, bytes);
  }
  const reads = [];
  const bucket = {
    async get(key) {
      reads.push(key);
      const bytes = blobs.get(key);
      return bytes ? { size: bytes.length, arrayBuffer: async () => bytes.slice().buffer } : null;
    },
  };
  const workspace = new Map(Object.entries({ ...sources, [PREBUILT_MANIFEST]: JSON.stringify({ files }) }));
  return { blobs, files, bucket, reads, workspace };
}

test("prebuilt packages and outputs link without the registry and do not widen the graph", async () => {
  const { bucket, workspace } = await setup({
    "node_modules/big/package.json": '{"type":"module","exports":"./index.mjs"}',
    "node_modules/big/index.mjs": "export const big = 1;",
    "vendor/engine.mjs": "export const load = (name) => import(name);",
  }, {
    "index.js": 'import { big } from "big"; import { load } from "./vendor/engine.mjs"; export default { big, load };',
    "unrelated.js": "export default 1;",
  });
  const graph = await buildPreviewModuleGraph(workspace, "index.js", {
    prebuilt: await loadPrebuiltFiles(workspace, bucket),
    fetchPackage: () => assert.fail("registry must not be used"),
  });
  assert.deepEqual(Object.keys(graph.modules).sort(), ["index.js", "node_modules/big/index.mjs", "vendor/engine.mjs"]);
});

test("committed files win over prebuilt ones and are not fetched", async () => {
  const { bucket, reads, workspace } = await setup({ "vendor/a.mjs": "old" }, { "vendor/a.mjs": "new" });
  assert.equal((await loadPrebuiltFiles(workspace, bucket)).size, 0);
  assert.equal(reads.length, 0);
});

test("missing, resized or altered blobs are refused", async () => {
  const { blobs, files, bucket, workspace } = await setup({ "vendor/a.mjs": "good" }, {});
  const key = `${PREBUILT_PREFIX}${files["vendor/a.mjs"].sha256}`;
  blobs.set(key, encode("evil"));
  await assert.rejects(loadPrebuiltFiles(workspace, bucket), /No such module "vendor\/a\.mjs": prebuilt file does not match its sha256/);
  blobs.set(key, encode("longer"));
  await assert.rejects(loadPrebuiltFiles(workspace, bucket), /wrong size/);
  blobs.delete(key);
  await assert.rejects(loadPrebuiltFiles(workspace, bucket), /is not stored/);
  await assert.rejects(loadPrebuiltFiles(workspace, undefined), /is not stored/);
});

test("unsafe paths, bad hashes and oversized manifests are refused", () => {
  const read = (files, limits) => readPrebuiltEntries(new Map([[PREBUILT_MANIFEST, JSON.stringify({ files })]]), limits);
  const good = { sha256: "a".repeat(64), bytes: 5 };
  for (const path of ["../a.js", "/a.js", "a//b.js", "a/../b.js", ""]) {assert.throws(() => read({ [path]: good }), /invalid file entry/);}
  assert.throws(() => read({ "a.js": { ...good, sha256: "../secret" } }), /invalid file entry/);
  assert.throws(() => read({ "a.js": { ...good, bytes: -1 } }), /invalid file entry/);
  assert.throws(() => read({ "a.js": good, "b.js": good }, { files: 32, bytes: 9 }), /too many files or bytes/);
  assert.throws(() => readPrebuiltEntries(new Map([[PREBUILT_MANIFEST, "{"]])), /Cannot parse/);
  assert.deepEqual(readPrebuiltEntries(new Map()), []);
});

test("Spore's prebuilt package versions match its lockfile", async () => {
  const { files } = JSON.parse(readRoot(PREBUILT_MANIFEST));
  const lock = JSON.parse(readRoot("package-lock.json")).packages;
  const manifests = {
    effect: { exports: { ".": "./index.mjs", "./http-api": "./http-api.mjs" } },
    sucrase: { exports: { ".": "./index.mjs" } },
  };
  for (const [name, { exports }] of Object.entries(manifests)) {
    const text = `${JSON.stringify({ name, version: lock[`node_modules/${name}`].version, type: "module", exports })}\n`;
    assert.equal(files[`node_modules/${name}/package.json`].sha256, await sha256Hex(encode(text)), `run node scripts/sync-preview-prebuilt.mjs after changing ${name}`);
  }
});
