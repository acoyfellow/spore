import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createDeployConfig, readDeployment } from "../scripts/build-in-spore.mjs";
import { computeSiteBuildImprint } from "../src/deploy-cas.mjs";
import { buildDeployment, hashSiteSources, selectSiteLoader } from "../src/preview-build.mjs";
import { hashSettings } from "../src/deploy-settings.mjs";
import { PREBUILT_PREFIX, hashSources } from "../src/preview-prebuilt.mjs";
import { servePreviewTest } from "../src/preview-tests.mjs";
import { ReceiptChainStore } from "../src/receipt-chain.mjs";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const COMMIT = "a".repeat(40);
const CONFIG = { name: "app", main: "./src/index.ts", minify: true, assets: { directory: "./site/dist/", binding: "ASSETS" }, rules: [{ type: "Data", globs: ["**/*.bin"] }] };

async function createHost({ files = {}, rendererInput = "shared", siteInput = "site", siteStyle = "a{}", config = CONFIG } = {}) {
  const db = new DatabaseSync(":memory:");
  const store = new ReceiptChainStore({ exec: (query, ...args) => {
    const statement = db.prepare(query);
    return /^\s*select/i.test(query) ? statement.all(...args) : (statement.run(...args), []);
  } });
  const pinned = { "vendor/build-imprint.mjs": "export const BUILD_IMPRINT = {};\n", "site/dist/index.html": "<h1>built</h1>", "site/dist/assets/a.js": "a()", "vendor/site-ssr.mjs": "export const ssr = 1;\n" };
  const entry = (path) => ({ sha256: sha256(pinned[path]), bytes: pinned[path].length });
  const { "vendor/site-ssr.mjs": ssr, ...rest } = pinned;
  const { sourcesSha256: inputsSha256 } = await hashSources(new Map([["shared/route.mjs", "shared"], ["site/src/app.ts", "site"]]));
  const { sourceImprintSha: siteSourcesSha256 } = await hashSiteSources(new Map([["site/src/app.ts", "site"], ["site/src/app.css", "a{}"], ["site/public/robots.txt", "all"]]));
  const manifest = { siteSourcesSha256, files: Object.fromEntries(Object.keys(rest).map((path) => [path, entry(path)])), testFiles: { "vendor/site-ssr.mjs": { ...entry("vendor/site-ssr.mjs"), inputs: ["shared/route.mjs", "site/src/app.ts"], inputsSha256 } } };
  const blobs = new Map(Object.values({ ...rest, ssr }).map((text) => [`${PREBUILT_PREFIX}${sha256(text)}`, encoder.encode(text)]));
  const source = {
    "preview-prebuilt.json": JSON.stringify(manifest),
    "shared/route.mjs": rendererInput,
    "site/src/app.ts": siteInput,
    "site/src/app.css": siteStyle,
    "site/public/robots.txt": "all",
    "site/readme.md": "not an input",
    "src/index.ts": `import { BUILD_IMPRINT } from "../vendor/build-imprint.mjs";\nimport data from "./data.json" with { type: "json" };\nimport raw from "./raw.bin";\nconst count: number = data.count;\nexport default { fetch: () => Response.json([BUILD_IMPRINT, count, raw.byteLength]) };\n`,
    "src/data.json": '{"count": 3}',
    "src/raw.bin": "\u0000\u0001",
    "src/unused.mjs": "export {};",
    ...files,
  };
  const workspace = new Map(Object.entries(source).map(([name, text]) => [name, encoder.encode(text)]));
  const reads = [];
  const bucket = { get: async (key) => (reads.push(key) && blobs.has(key) ? { size: blobs.get(key).length, arrayBuffer: async () => blobs.get(key).slice().buffer } : null) };
  const build = async (query = `commit=${COMMIT}`, method = "POST") => {
    const response = await servePreviewTest({ env: { SPORE_BINS: bucket }, request: new Request(`https://spore.test/__spore/test?build&${query}`, { method }), workspace, config, compatibilityDate: "2026-11-01", box: "box", worker: "v1", sign: (payload) => store.signDetached(payload) });
    return { status: response.status, bytes: new Uint8Array(await response.arrayBuffer()) };
  };
  return { build, reads, workspace, pinned, publicKey: await store.publicKey() };
}

test("a build holds the compiled Worker, its assets and the commit it came from", async () => {
  const { build, reads, workspace, pinned, publicKey } = await createHost();
  const first = await build();
  assert.equal(first.status, 200);
  assert.equal(reads.length, Object.keys(pinned).length);
  const { signed: { receipt }, index, files } = await readDeployment(first.bytes, { publicKey, commit: COMMIT, script: "app" });
  assert.deepEqual([...files.keys()], ["assets/assets/a.js", "assets/imprint.json", "assets/index.html", "worker/spore-entry.mjs", "worker/src/data.json", "worker/src/index.js", "worker/src/raw.bin", "worker/vendor/build-imprint.mjs"]);
  assert.deepEqual([receipt.main, receipt.modules, receipt.assets, receipt.commit], ["worker/spore-entry.mjs", 5, 3, COMMIT]);
  assert.deepEqual(index.filter(({ type }) => type === "Data").map(({ path }) => path), ["worker/src/raw.bin"]);
  assert.equal(decoder.decode(files.get("worker/src/data.json")), 'export default {"count":3};\n');
  const imprint = JSON.parse(decoder.decode(files.get("assets/imprint.json")));
  const site = await computeSiteBuildImprint(new Map([...workspace].filter(([name]) => /^site\/(?:src|public)\//.test(name))));
  assert.deepEqual(imprint, { schema: "spore.build-imprint.v1", gitSha: COMMIT, ...site, ssrSha256: sha256(pinned["vendor/site-ssr.mjs"]), distIndexSha256: sha256(pinned["site/dist/index.html"]), settings: await hashSettings(CONFIG), builtAt: "" });
  assert.match(decoder.decode(files.get("worker/vendor/build-imprint.mjs")), new RegExp(COMMIT));
  assert.deepEqual((await build()).bytes, first.bytes);
  const { main, no_bundle: noBundle, minify, assets, rules } = createDeployConfig(CONFIG, { main: receipt.main, index });
  assert.deepEqual([main, noBundle, minify, assets], ["worker/spore-entry.mjs", true, undefined, { directory: "assets", binding: "ASSETS" }]);
  assert.deepEqual(rules.map(({ type, globs }) => [type, globs]), [["ESModule", ["**/*.mjs", "**/*.json", "**/*.js"]], ["Data", ["**/*.bin"]]]);
  assert.throws(() => createDeployConfig(CONFIG, { main: "", index: [{ path: "worker/a.js", type: "ESModule" }, { path: "worker/b.js", type: "Text" }] }), /more than one module type/);
});

test("changed, cut off, unsafe or unsigned builds are refused", async () => {
  const { build, publicKey } = await createHost();
  const { bytes } = await build();
  const end = bytes.indexOf(10);
  const rewrite = (change) => {
    const head = JSON.parse(decoder.decode(bytes.subarray(0, end)));
    change(head);
    return new Uint8Array([...encoder.encode(`${JSON.stringify(head)}\n`), ...bytes.subarray(end + 1)]);
  };
  const refused = (value, reason, options) => assert.rejects(readDeployment(value, { publicKey, commit: COMMIT, script: "app", ...options }), reason);
  const flipped = bytes.slice();
  flipped[flipped.length - 3] ^= 1;
  await refused(flipped, /does not match its hash/);
  await refused(bytes.subarray(0, bytes.length - 1), /does not match its hash/);
  await refused(new Uint8Array([...bytes, 1]), /do not match the build receipt/);
  await refused(rewrite(({ index }) => {index[0].path = "assets/../../x";}), /Unsafe build path/);
  await refused(rewrite(({ index }) => {index[0].path = "assets/other.js";}), /do not match the build receipt/);
  await refused(rewrite(({ receipt }) => {receipt.commit = "b".repeat(40);}), /not signed by this Spore/, { commit: "b".repeat(40) });
  await refused(bytes, /not signed by this Spore/, { publicKey: (await createHost()).publicKey });
  await refused(bytes, /not a build of b/, { commit: "b".repeat(40) });
  await refused(bytes, /a build of app, not site/, { script: "site" });
});

test("a build that cannot be current says why", async () => {
  const refused = async (options, query, reason) => {
    const host = await createHost(options);
    const { status, bytes } = await host.build(query);
    assert.equal(status, 422);
    await assert.rejects(readDeployment(bytes, { publicKey: host.publicKey, commit: COMMIT }), reason);
  };
  await refused({}, "", /full Git commit/);
  await refused({}, "commit=abc", /full Git commit/);
  await refused({ siteInput: "changed" }, undefined, /site-ssr\.mjs was built from different source files/);
  await refused({ siteStyle: "b{}" }, undefined, /site\/dist\/ was built from different source files/);
  await refused({}, `commit=${COMMIT}&target=other`, /No such Worker to build: other/);
  await refused({}, `commit=${COMMIT}&target=constructor`, /No such Worker to build/);
  await refused({ config: null }, undefined, /no main file/);
  await refused({ files: { "src/index.ts": 'import "./gone.mjs";' } }, undefined, /gone\.mjs/);
  assert.notEqual((await (await createHost()).build(undefined, "GET")).status, 422);
});

test("a build from site sources drops every pinned site file and works after an edit", async () => {
  const { build, workspace, pinned, publicKey } = await createHost({ siteInput: "edited", siteStyle: "b{}" });
  const bucket = { get: async (key) => {
    const text = Object.values(pinned).find((value) => key.endsWith(sha256(value)));
    return { size: text.length, arrayBuffer: async () => encoder.encode(text).buffer };
  } };
  const site = new Map([["index.html", encoder.encode("new")], ["assets/b.js", encoder.encode("b()")]]);
  const options = { workspace, config: CONFIG, bucket, commit: COMMIT };
  const { summary, files } = await buildDeployment({ ...options, site });
  assert.deepEqual([...files.keys()].filter((path) => path.startsWith("assets/")).sort((a, b) => (a < b ? -1 : 1)), ["assets/assets/b.js", "assets/imprint.json", "assets/index.html"]);
  const imprint = JSON.parse(decoder.decode(files.get("assets/imprint.json").bytes));
  assert.deepEqual([summary.site, imprint.distIndexSha256, imprint.ssrSha256, imprint.sourceImprintSha], ["source", sha256("new"), "", (await hashSiteSources(workspace)).sourceImprintSha]);
  await assert.rejects(buildDeployment(options), /built from different source files/);
  await assert.rejects(buildDeployment({ ...options, config: { main: "src/index.ts" }, site }), /Only a Worker that serves site\/dist\//);
  for (const query of ["site=pinned", "site=", "site=source&target=site"]) {
    const { status, bytes } = await build(`commit=${COMMIT}&${query}`);
    assert.equal(status, 422);
    await assert.rejects(readDeployment(bytes, { publicKey, commit: COMMIT }), /Only \?build&site=source/);
  }
  const current = await createHost();
  const { bytes } = await current.build();
  await assert.rejects(readDeployment(bytes, { publicKey: current.publicKey, commit: COMMIT, script: "app", site: "source" }), /has a pinned site/);
});

test("the pinned site is used while it is current, and the site is built from source after an edit", async () => {
  const loader = {};
  const select = async (options, choice) => selectSiteLoader({ workspace: (await createHost(options)).workspace, config: CONFIG, loader, ...choice });
  assert.equal(await select({}), null);
  assert.equal(await select({}, { site: null }), null);
  assert.equal(await select({}, { site: "source" }), loader);
  assert.equal(await select({ siteStyle: "b{}" }), loader);
  assert.equal(await select({ siteInput: "edited" }), loader);
  assert.equal(await select({ rendererInput: "edited" }), loader);
  assert.equal(await select({ siteInput: "edited" }, { config: { main: "src/index.ts" } }), null);
  assert.equal(await select({ files: { "preview-prebuilt.json": "{}" } }), null);
  for (const site of ["pinned", "", false]) {await assert.rejects(select({}, { site }), /site can only be "source"/);}
});

test("the page renderer is compiled from site sources, not from its pinned bundle", async () => {
  const files = {
    "workers/site-ssr/wrangler.jsonc": '{ "name": "renderer", "main": "index.mjs" }',
    "workers/site-ssr/index.mjs": 'import { render } from "../../vendor/site-ssr.mjs";\nexport default { fetch: () => new Response(render()) };\n',
    "site/src/entry-server.ts": 'import { title } from "./app";\nimport { mount } from "cloudterm";\nexport const load = (url: string) => import(url);\nexport const render = (): string => `${title} ${typeof mount}`;\n',
    "site/src/ssr-cloudterm-stub.ts": "export async function mount() {}\n",
  };
  const { build, publicKey } = await createHost({ files, siteInput: 'export const title: string = "edited";\n' });
  const { status, bytes } = await build(`commit=${COMMIT}&target=site-ssr`);
  assert.equal(status, 200);
  const { signed: { receipt }, files: built } = await readDeployment(bytes, { publicKey, commit: COMMIT, script: "renderer" });
  assert.deepEqual([...built.keys()], ["worker/site/src/app.js", "worker/site/src/entry-server.js", "worker/site/src/ssr-cloudterm-stub.js", "worker/spore-entry.mjs", "worker/workers/site-ssr/index.mjs"]);
  assert.match(decoder.decode(built.get("worker/site/src/app.js")), /edited/);
  assert.deepEqual([receipt.script, receipt.assets], ["renderer", 0]);
});
