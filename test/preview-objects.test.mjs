import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { findPreviewObjectCode, storePreviewObjectCode, loadPreviewObjectWorker, serveBoxLivePreview } from "../src/box-preview.mjs";
import { attachPreviewBindings } from "../src/preview-assets.mjs";
import { createPreviewTiming } from "../src/preview-timing.mjs";
import { PREBUILT_MANIFEST, sha256Hex } from "../src/preview-prebuilt.mjs";
import { createPreviewSecretReader } from "../src/preview-secrets.mjs";
import { PREVIEW_OBJECTS_ENV, PREVIEW_TICKET_HEADER, createPreviewObjectHost, previewObjectHostName, readObjectBindings } from "../src/preview-objects.mjs";

const objects = [{ binding: "BOX", className: "Box" }];
const configText = '{"main":"src/index.js","durable_objects":{"bindings":[{"name":"BOX","class_name":"Box"}]}}';
const fileMap = { "src/index.js": "export class Box {} export default { fetch() {} }", "wrangler.json": configText };

async function loadRuntime() {
  const graph = attachPreviewBindings({ mainModule: "a.js", modules: {} }, new Map(), { objects }, () => "");
  return import(`data:text/javascript,${encodeURIComponent(graph.modules["__spore_preview__/runtime.js"])}`);
}

function createHost(limits) {
  const db = new DatabaseSync(":memory:");
  const log = [];
  const state = { at: 1 };
  const ctx = {
    storage: { sql: { exec(query, ...args) {
      const statement = db.prepare(query);
      if (!query.startsWith("SELECT")) {statement.run(...args); return null;}
      return { toArray: () => statement.all(...args) };
    } } },
    facets: {
      get: (name) => {log.push(`get ${name}`); return name;},
      delete: (name) => log.push(`delete ${name}`),
      abort: (name) => log.push(`abort ${name}`),
    },
  };
  const host = createPreviewObjectHost({ ctx, loadWorker: () => assert.fail("lazy"), now: () => state.at, limits });
  return { host, log, state };
}

test("only local, well-formed Durable Object bindings are provided", () => {
  const read = (bindings) => readObjectBindings({ durable_objects: { bindings } });
  assert.deepEqual(read([{ name: "BOX", class_name: "Box" }]), objects);
  assert.deepEqual(read([{ name: "BOX", class_name: "Box", script_name: "production" }, { name: "A;B", class_name: "Box" }, { name: "A" }, null]), []);
  assert.deepEqual(readObjectBindings(null), []);
  const many = Array.from({ length: 40 }, (_, index) => ({ name: `B${index}`, class_name: `C${index}` }));
  assert.equal(read(many).length, 40);
});

test("the preview namespace maps ids, fetch and methods onto the scratch stub", async () => {
  const { createEnvExtender } = await loadRuntime();
  const calls = [];
  const stub = {
    objectFetch: async (...args) => {calls.push(["fetch", args[0], args[1], args[2].url]); return new Response("ok");},
    objectCall: async (...args) => {calls.push(["call", ...args]); return 5;},
  };
  const env = createEnvExtender({ assets: null, objects, internal: PREVIEW_OBJECTS_ENV })({ [PREVIEW_OBJECTS_ENV]: stub, KEY: 1 });
  assert.deepEqual(Object.keys(env), ["KEY", "BOX"]);
  const id = env.BOX.idFromName("caf\u00e9");
  assert.equal(id.name, "caf\u00e9");
  assert.ok(env.BOX.idFromString(String(id)).equals(id));
  assert.ok(!env.BOX.newUniqueId().equals(env.BOX.newUniqueId()));
  assert.throws(() => env.BOX.idFromString("zz"), /Invalid/);
  assert.equal(await (await env.BOX.get(id).fetch("https://x/a")).text(), "ok");
  assert.equal(await env.BOX.getByName("n").add(2, 3), 5);
  assert.deepEqual(calls, [["fetch", "Box", "caf\u00e9", "https://x/a"], ["call", "Box", "n", "add", [2, 3]]]);
});

test("websocket upgrades use a one-use ticket", async () => {
  const { createEnvExtender } = await loadRuntime();
  const seen = [];
  const stub = { objectTicket: async (...args) => `ticket ${args.join(" ")}`, fetch: async (request) => {seen.push(request.headers.get(PREVIEW_TICKET_HEADER)); return new Response();} };
  const env = createEnvExtender({ assets: null, objects, internal: PREVIEW_OBJECTS_ENV })({ [PREVIEW_OBJECTS_ENV]: stub });
  await env.BOX.getByName("n").fetch("https://x/ws", { headers: { upgrade: "websocket" } });
  assert.deepEqual(seen, ["ticket Box n"]);

  const { host, state } = createHost();
  host.get = ({ key }) => ({ fetch: (request) => new Response(`${key} ${request.headers.has(PREVIEW_TICKET_HEADER)}`) });
  const redeem = (ticket) => host.redeem(new Request("https://x/ws", { headers: { [PREVIEW_TICKET_HEADER]: ticket } }));
  const ticket = host.issueTicket({ key: "n" });
  assert.equal(await redeem(ticket).text(), "n false");
  assert.equal(redeem(ticket).status, 403);
  const late = host.issueTicket({ key: "n" });
  state.at += 10_000;
  assert.equal(redeem(late).status, 403);
});

test("object classes are exported with the extended env", () => {
  const out = attachPreviewBindings({ mainModule: "src/index.js", modules: {} }, new Map(), { objects: [...objects, { binding: "TWO", className: "Box" }] }, () => "");
  const main = out.modules[out.mainModule];
  assert.equal(main.match(/export \{ c\d+ as Box \}/g).length, 1);
  assert.match(main, /wrapPreviewWorker\(user\["Box"\], extend\)/);
});

test("the host evicts the least recently used and idle objects", () => {
  const { host, log, state } = createHost({ bindings: 16, objects: 2, keyLength: 8, idleMs: 100 });
  const get = (key, isolateId = "v1") => host.get({ target: { isolateId }, className: "Box", key });
  for (const key of ["a", "b", "c"]) {get(key); state.at += 1;}
  assert.deepEqual(log, ["get Box:a", "get Box:b", "delete Box:a", "get Box:c"]);
  state.at += 200;
  get("c");
  assert.deepEqual(log.slice(4), ["delete Box:b", "get Box:c"]);
  get("c", "v2");
  get("c", "v2");
  assert.deepEqual(log.slice(6), ["abort Box:c", "get Box:c", "get Box:c"]);
  for (const key of ["", "123456789", undefined]) {assert.throws(() => get(key), /Invalid preview/);}
  assert.throws(() => host.get({ target: {}, className: "a:b", key: "x" }), /Invalid preview/);
});

test("previews get only the scratch stub and the host refuses changed code", async () => {
  const seen = {};
  const LOADER = { get: (id, build) => {
    seen.id = id;
    seen.build = build;
    return { getEntrypoint: () => ({ fetch: async () => {seen.code = await build(); return new Response("ok");} }) };
  } };
  const base = { env: { LOADER, SPORE: "production" }, boxName: "b", isolateScope: "b", fileMap };
  await serveBoxLivePreview(base);
  assert.deepEqual(seen.code.env, {});
  assert.doesNotMatch(seen.id, /-do$/);
  let target;
  await serveBoxLivePreview({ ...base, createObjects: (props) => {target = props; return "stub";} });
  assert.deepEqual(seen.code.env, { [PREVIEW_OBJECTS_ENV]: "stub" });
  assert.equal(seen.code.globalOutbound, null);
  assert.equal(target.isolateId, seen.id);
  const mainModule = seen.code.mainModule;
  loadPreviewObjectWorker({ env: { LOADER }, target, readFileMap: async () => fileMap, objects: "stub" });
  assert.equal((await seen.build()).mainModule, mainModule);
  const unknown = { ...target, isolateId: target.isolateId.replace(/[0-9a-f]{24}/, "0".repeat(24)) };
  assert.notEqual(unknown.isolateId, target.isolateId);
  for (const changed of [unknown, { ...target, scope: "other" }, { ...target, entryPath: "other.js" }, { ...target, visitor: "v2" }]) {
    loadPreviewObjectWorker({ env: { LOADER }, target: changed, readFileMap: async () => fileMap, objects: "stub" });
    await assert.rejects(seen.build(), /preview code changed/);
  }
  assert.notEqual(previewObjectHostName("b"), "b");
});

test("visitors and their Durable Objects share one build but never bindings or secrets", async () => {
  const source = new TextEncoder().encode("export const pinned = 1;");
  const sha256 = await sha256Hex(source);
  const files = {
    ...fileMap,
    "src/index.js": 'import { pinned } from "./pinned.mjs"; export class Box {} export default { fetch() {return pinned;} }',
    [PREBUILT_MANIFEST]: JSON.stringify({ scratchSecrets: ["TOKEN"], files: { "src/pinned.mjs": { sha256, bytes: source.length } } }),
  };
  const state = { reads: 0, stored: false, codes: [] };
  const env = {
    LOADER: { get: (id, build) => ({ getEntrypoint: () => ({ fetch: async () => {state.codes.push({ id, ...(await build()) }); return new Response("ok");} }) }) },
    SPORE_BINS: { get: async () => {
      state.reads += 1;
      return state.stored ? { size: source.length, arrayBuffer: async () => source.slice().buffer } : null;
    } },
  };
  const targets = [];
  const stubFor = (visitor) => ({ visitor, secretValues: async () => ({ TOKEN: `secret-${visitor}` }) });
  const visit = (visitorScope) => serveBoxLivePreview({ env, boxName: "share", isolateScope: "share", visitorScope, fileMap: files, createObjects: (props) => {targets.push(props); return stubFor(props.visitor);} });
  await visit("ann");
  assert.equal(state.codes.length, 0);
  state.stored = true;
  assert.equal((await visit("ann")).status, 200);
  assert.equal((await visit("bob")).status, 200);
  const host = loadPreviewObjectWorker({ env, target: targets.at(-1), readFileMap: () => assert.fail("a cached build needs no files"), objects: stubFor("bob") });
  await host.getEntrypoint().fetch();
  const ownStub = { visitor: "bob", secretValues: () => assert.fail("the host must not call itself for secrets") };
  const readSecrets = (names) => Object.fromEntries(names.map((name) => [name, "secret-own"]));
  await loadPreviewObjectWorker({ env, target: targets.at(-1), readFileMap: () => assert.fail("a cached build needs no files"), objects: ownStub, readSecrets }).getEntrypoint().fetch();
  assert.deepEqual([state.codes.at(-1).env.TOKEN, state.codes.pop().env[PREVIEW_OBJECTS_ENV]], ["secret-own", ownStub]);
  assert.equal(state.reads, 2);
  const timing = createPreviewTiming();
  await serveBoxLivePreview({ env, boxName: "share", isolateScope: "share", visitorScope: "cat", fileMap: files, createObjects: (props) => stubFor(props.visitor), timing });
  assert.deepEqual([Object.keys(timing.stages), timing.usesObjectHost], [["wait", "build", "secrets", "run"], true]);
  state.codes.pop();
  const started = [];
  const derived = createPreviewSecretReader({ key: "a".repeat(64), visitor: "dan" });
  const noStored = { secretValues: () => assert.fail("derived secrets need no stored ones") };
  const response = await serveBoxLivePreview({ env, boxName: "share", isolateScope: "share", visitorScope: "dan", fileMap: files, createObjects: () => noStored, readSecrets: derived, startObjects: (target, { isBuilt }) => {started.push({ ...target, isBuilt }); return new Promise(() => {});} });
  const page = state.codes.pop();
  assert.equal(started[0].isBuilt, true);
  assert.deepEqual([response.status, started.length, started[0].visitor, started[0].isolateId, page.env.TOKEN], [200, 1, "dan", page.id, (await derived(["TOKEN"])).TOKEN]);
  assert.equal(JSON.stringify(page.env).includes("a".repeat(64)), false);
  await loadPreviewObjectWorker({ env, target: started[0], readFileMap: () => assert.fail("a cached build needs no files"), objects: noStored, readSecrets: derived }).getEntrypoint().fetch();
  assert.equal(state.codes.pop().env.TOKEN, page.env.TOKEN);
  const [ann, bob, object] = state.codes;
  const known = targets.at(-1);
  const code = findPreviewObjectCode(known);
  assert.equal(code.modules, bob.modules);
  assert.equal(JSON.stringify(code).includes("secret-"), false);
  const foreign = { ...known, scope: "foreign" };
  storePreviewObjectCode(foreign, code);
  assert.equal(findPreviewObjectCode(foreign), null);
  const moved = { ...foreign, isolateId: known.isolateId.replace("share", "foreign") };
  assert.equal(findPreviewObjectCode(moved), null);
  storePreviewObjectCode(moved, code);
  assert.equal(findPreviewObjectCode(moved), code);
  assert.notEqual(ann.id, bob.id);
  assert.equal(object.id, bob.id);
  assert.equal(ann.modules, bob.modules);
  assert.deepEqual([ann, bob, object].map((code) => [code.env.TOKEN, code.env[PREVIEW_OBJECTS_ENV].visitor, code.globalOutbound]), [["secret-ann", "ann", null], ["secret-bob", "bob", null], ["secret-bob", "bob", null]]);
  const order = [];
  await serveBoxLivePreview({ env, boxName: "share", isolateScope: "share", fileMap: { ...files, "extra.js": "" }, createObjects: () => stubFor("ann"), startObjects: (_target, { isBuilt }) => {order.push([isBuilt, state.reads]);} });
  assert.equal(state.reads, 3);
  assert.deepEqual(order, [[false, 2], [true, 3]]);
});

test("scratch secrets are random, stable for one host and different between hosts", () => {
  const { host } = createHost();
  const first = host.secretValues(["KEY", "OTHER"]);
  assert.ok(first.KEY.length >= 64);
  assert.notEqual(first.KEY, first.OTHER);
  assert.deepEqual(host.secretValues(["KEY", "OTHER"]), first);
  assert.notEqual(createHost().host.secretValues(["KEY"]).KEY, first.KEY);
});

test("previewObjectHostName scopes per visitor when visitor key is provided", () => {
  assert.equal(previewObjectHostName("demo-box"), "__preview_objects__:demo-box");
  assert.equal(previewObjectHostName("demo-box", "abcd1234"), "__preview_objects__:demo-box:abcd1234");
  assert.notEqual(
    previewObjectHostName("demo-box", "visitorA"),
    previewObjectHostName("demo-box", "visitorB"),
  );
});
