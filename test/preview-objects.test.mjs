import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { loadPreviewObjectWorker, serveBoxLivePreview } from "../src/box-preview.mjs";
import { attachPreviewBindings } from "../src/preview-assets.mjs";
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
  loadPreviewObjectWorker({ env: { LOADER }, target, readFileMap: async () => ({ ...fileMap, "new.js": "" }), objects: "stub" });
  await assert.rejects(seen.build(), /preview code changed/);
  assert.notEqual(previewObjectHostName("b"), "b");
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
