import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { CANONICAL_SPORE_REPO_URL, validateSporeDeployRepoUrl } from "../scripts/deploy-from-spore.mjs";
import { readDeploySettings } from "../scripts/seal-build-imprint.mjs";
import { readWranglerConfig } from "../src/box-preview.mjs";
import { hashSettings } from "../src/deploy-settings.mjs";
import { describeSelfDeploy, executeSelfDeploy, findConfigProblem, findReleaseProblem, findRendererProblem, readSelfDeployStatus } from "../src/self-deploy.mjs";

const SLASH = String.fromCharCode(47);
const COMMIT = "a".repeat(40);
const encoder = new TextEncoder();
const CONFIG = { compatibility_date: "2026-11-01", compatibility_flags: ["nodejs_compat"], assets: { directory: "site/dist", binding: "ASSETS", run_worker_first: true } };
const FILES = { "assets/index.html": ["Asset", "<h1>new</h1>"], "assets/a/b.js": ["Asset", "b()"], "worker/entry.mjs": ["ESModule", "export default {};"], "worker/lib/x.wasm": ["CompiledWasm", "wasm"], "worker/lib/y.bin": ["Data", "data"] };
const built = {
  summary: { commit: COMMIT, main: "worker/entry.mjs", outputSha256: "f".repeat(64), site: "source" },
  index: Object.entries(FILES).map(([name, [type]]) => ({ path: name, type })),
  files: new Map(Object.entries(FILES).map(([name, [type, text]]) => [name, { type, bytes: encoder.encode(text) }])),
};

function createCloudflare({ health = () => ({}), hook = () => {}, assetsStored = false } = {}) {
  const state = { deployments: [{ id: "d0", versions: [{ version_id: "v1", percentage: 100 }] }], calls: [], assets: new Map(), metadata: null, modules: new Map() };
  const ok = (result) => Response.json({ success: true, result });
  const post = {
    deployments: (body) => {
      const deployment = { id: `d${state.deployments.length}`, versions: JSON.parse(body).versions };
      state.deployments.unshift(deployment);
      return ok(deployment);
    },
    "assets-upload-session": (body) => {
      state.manifest = JSON.parse(body).manifest;
      return ok({ jwt: assetsStored ? "done" : "upload", buckets: assetsStored ? [] : Object.values(state.manifest).map(({ hash }) => [hash]) });
    },
    upload: async (body) => {
      for (const [hash, file] of body) {state.assets.set(hash, [file.type, atob(await file.text())]);}
      return ok(state.assets.size === Object.keys(state.manifest).length ? { jwt: "done" } : {});
    },
    versions: async (body, headers) => {
      for (const [name, file] of await new Response(body, { headers }).formData()) {
        if (name === "metadata") {state.metadata = JSON.parse(await file.text());} else {state.modules.set(name, [file.type, await file.text()]);}
      }
      return ok({ id: "v2" });
    },
  };
  state.fetch = async (raw, init = {}) => {
    const url = new URL(raw);
    if (url.hostname === "spore.test") {
      state.calls.push(`health ${init.headers["cloudflare-workers-version-overrides"]}`);
      assert.equal(init.headers.authorization, undefined);
      return Response.json({ ok: true, versionId: "v2", gitSha: COMMIT, ...health(state) });
    }
    assert.equal(url.hostname, "api.cloudflare.com");
    assert.equal(init.redirect, "manual");
    const name = url.pathname.split(SLASH).pop();
    assert.equal(init.headers.authorization, `Bearer ${name === "upload" ? "upload" : "secret"}`);
    state.calls.push(`${init.method || "GET"} ${name}`);
    const replaced = hook(state, state.calls.at(-1));
    return replaced || (init.method ? post[name](init.body, init.headers) : ok({ deployments: state.deployments }));
  };
  state.live = () => state.deployments[0].versions.map(({ version_id: id, percentage }) => `${id}:${percentage}`);
  state.run = (changes = {}) => executeSelfDeploy({ built, config: CONFIG, liveVersionId: "v1", healthUrl: `https:${SLASH}${SLASH}spore.test/health`, apiToken: "secret", accountId: "acc", attempts: 2, delayMs: 0, fetchImpl: state.fetch, ...changes });
  return state;
}

test("a self-deploy uploads the build, checks it without traffic, then sends it all traffic", async () => {
  const cloudflare = createCloudflare();
  const result = await cloudflare.run();
  assert.deepEqual([result.ok, result.stage, result.promoted, result.versionId, result.previousVersionId, result.outputSha256, result.site], [true, "promoted", true, "v2", "v1", "f".repeat(64), "source"]);
  assert.deepEqual(cloudflare.calls, ["GET deployments", "POST assets-upload-session", "POST upload", "POST upload", "POST versions", "GET deployments", "POST deployments", 'health spore="v2"', "GET deployments", "POST deployments"]);
  assert.deepEqual(cloudflare.deployments.map(({ versions }) => versions.map(({ version_id: id, percentage }) => `${id}:${percentage}`)), [["v2:100"], ["v1:100", "v2:0"], ["v1:100"]]);
  const { main_module: main, assets, bindings, keep_bindings: kept, compatibility_flags: flags } = cloudflare.metadata;
  assert.deepEqual([main, assets, bindings, flags], ["entry.mjs", { jwt: "done", config: { run_worker_first: true } }, [{ type: "assets", name: "ASSETS" }], ["nodejs_compat"]]);
  assert.ok(["secret_text", "durable_object_namespace", "queue"].every((type) => kept.includes(type)));
  assert.deepEqual([...cloudflare.modules], [["entry.mjs", ["application/javascript+module", "export default {};"]], ["lib/x.wasm", ["application/wasm", "wasm"]], ["lib/y.bin", ["application/octet-stream", "data"]]]);
  assert.deepEqual(Object.entries(cloudflare.manifest).map(([name, { size }]) => [name, size]), [["/index.html", 12], ["/a/b.js", 3]]);
  assert.ok(Object.values(cloudflare.manifest).every(({ hash }) => /^[0-9a-f]{32}$/.test(hash)));
  assert.deepEqual([...cloudflare.assets.values()].map(([, text]) => text), ["<h1>new</h1>", "b()"]);
  const stored = createCloudflare({ assetsStored: true });
  const uploaded = await stored.run({ promote: false });
  assert.deepEqual([uploaded.stage, uploaded.promoted, stored.live(), stored.assets.size, stored.metadata.assets.jwt], ["uploaded", false, ["v1:100"], 0, "done"]);
});

test("an unhealthy version never gets traffic and the old deployment is restored", async () => {
  for (const health of [{ ok: false }, { versionId: "v1" }, { gitSha: "b".repeat(40) }]) {
    const cloudflare = createCloudflare({ health: () => health });
    const result = await cloudflare.run();
    assert.deepEqual([result.ok, result.stage, result.promoted, result.restored, cloudflare.live()], [false, "health_check", false, true, ["v1:100"]]);
    assert.equal(cloudflare.calls.filter((call) => call.startsWith("health")).length, 2);
  }
  let tries = 0;
  const slow = createCloudflare({ health: () => ({ versionId: (tries += 1) > 1 ? "v2" : "v1" }) });
  assert.deepEqual([(await slow.run()).healthAttempts, slow.live()], [2, ["v2:100"]]);
});

test("a self-deploy never overwrites another deploy", async () => {
  const other = (state) => {state.deployments.unshift({ id: "other", versions: [{ version_id: "v9", percentage: 100 }] });};
  const before = createCloudflare();
  other(before);
  assert.deepEqual([(await before.run()).status, before.calls], [409, ["GET deployments"]]);
  const during = createCloudflare({ hook: (state, call) => {if (call === "POST versions") {other(state);}} });
  assert.deepEqual([(await during.run()).stage, during.live()], ["live_version", ["v9:100"]]);
  const checking = createCloudflare({ health: (state) => {
    other(state);
    return {};
  } });
  const result = await checking.run();
  assert.deepEqual([result.stage, result.status, result.restored, checking.live()], ["promote", 409, undefined, ["v9:100"]]);
  const unhealthy = createCloudflare({ health: (state) => {
    other(state);
    return { ok: false };
  } });
  assert.deepEqual([(await unhealthy.run()).restored, unhealthy.live()], [false, ["v9:100"]]);
});

const RENDERER = { name: "page", main: "index.mjs", compatibility_date: "2026-03-01", version_metadata: { binding: "VERSION" } };

function createPair({ page = {}, version = "v2", hook, health } = {}) {
  const main = createCloudflare({ hook, health });
  const renderer = createCloudflare({ hook: (state, call) => page.hook?.(state, call, main) });
  renderer.deployments[0].versions[0].version_id = "r1";
  const order = [];
  const fetchImpl = async (raw, init) => {
    const isPage = new URL(raw).pathname.includes("/scripts/page/");
    const response = await (isPage ? renderer : main).fetch(raw, init);
    if (init.method === "POST" && raw.endsWith("/deployments")) {order.push(`${isPage ? "page" : "main"} ${(isPage ? renderer : main).live().join(" ")}`);}
    return response;
  };
  const render = async (request) => {
    assert.deepEqual([request.headers.get("cloudflare-workers-version-overrides"), (await request.json()).pathname], ['page="v2"', "/docs"]);
    return Response.json({ ok: true, html: "<p>", failures: 0, ...page.result }, { headers: { "x-spore-version": version } });
  };
  const pageBuild = { summary: { main: "worker/entry.mjs", outputSha256: "e".repeat(64) }, index: [{ path: "worker/entry.mjs", type: "ESModule" }], files: built.files };
  return { main, renderer, order, run: (changes) => main.run({ renderer: { built: pageBuild, config: RENDERER, render }, fetchImpl, ...changes }) };
}

test("the page renderer is checked and goes live together with the main Worker", async () => {
  const { main, renderer, order, run } = createPair();
  const result = await run();
  assert.deepEqual([result.ok, result.versionId, result.renderer], [true, "v2", { scriptName: "page", outputSha256: "e".repeat(64), previousVersionId: "r1", versionId: "v2" }]);
  assert.deepEqual(order, ["main v1:100 v2:0", "page r1:100 v2:0", "page v2:100", "main v2:100"]);
  assert.deepEqual([renderer.metadata.bindings, renderer.metadata.keep_bindings, renderer.metadata.assets, renderer.metadata.compatibility_date], [[{ type: "version_metadata", name: "VERSION" }], [], undefined, "2026-03-01"]);
  assert.deepEqual([...renderer.modules.keys(), main.modules.size], ["entry.mjs", 3]);
  const uploaded = createPair();
  assert.deepEqual([(await uploaded.run({ promote: false })).stage, uploaded.order], ["uploaded", []]);
});

test("a renderer that is broken or not the new version sends both Workers back", async () => {
  for (const [options, reason] of [[{ version: "r1" }, /renderer version r1/], [{ page: { result: { failures: 1 } } }, /could not render/], [{ page: { result: { html: "" } } }, /could not render/], [{ page: { result: { ok: false, error: "boom" } } }, /could not render a page: boom/]]) {
    const { main, renderer, run } = createPair(options);
    const result = await run();
    assert.deepEqual([result.stage, result.restored, main.live(), renderer.live()], ["health_check", true, ["v1:100"], ["r1:100"]]);
    assert.match(result.error, reason);
  }
});

test("both Workers go back when only the renderer was promoted, unless the main one did go live", async () => {
  const failPromote = (apply) => {
    let deploys = 0;
    return (state, call) => {
      if (call !== "POST deployments" || (deploys += 1) !== 2) {return null;}
      if (apply) {state.deployments.unshift({ id: "late", versions: [{ version_id: "v2", percentage: 100 }] });}
      return Response.json({ success: false, errors: [{ message: "no" }] }, { status: 500 });
    };
  };
  const failed = createPair({ hook: failPromote(false) });
  assert.deepEqual([(await failed.run()).restored, failed.main.live(), failed.renderer.live()], [true, ["v1:100"], ["r1:100"]]);
  const landed = createPair({ hook: failPromote(true) });
  assert.deepEqual([(await landed.run()).restored, landed.main.live(), landed.renderer.live()], [false, ["v2:100"], ["v2:100"]]);
});

test("a renderer deploy by someone else is left alone", async () => {
  const other = (state) => {state.deployments.unshift({ id: "other", versions: [{ version_id: "r9", percentage: 100 }] });};
  const during = createPair({ page: { hook: (state, call) => {if (call === "POST versions") {other(state);}} } });
  assert.deepEqual([(await during.run()).stage, during.main.live(), during.renderer.live()], ["live_version", ["v1:100"], ["r9:100"]]);
  let reads = 0;
  const checking = createPair({ page: { hook: (state, call) => {if (call === "GET deployments" && (reads += 1) === 3) {other(state);}} } });
  const result = await checking.run();
  assert.deepEqual([result.stage, result.restored, checking.main.live(), checking.renderer.live()], ["promote", true, ["v1:100"], ["r9:100"]]);
});

test("renderer settings that cannot be applied or checked are refused", () => {
  const config = readWranglerConfig(new Map([["wrangler.jsonc", fs.readFileSync(path.resolve("wrangler.jsonc"))]]));
  const renderer = readWranglerConfig(new Map([["wrangler.jsonc", fs.readFileSync(path.resolve("workers/site-ssr/wrangler.jsonc"))]]));
  assert.equal(findRendererProblem(config, renderer), "");
  assert.match(findRendererProblem(config, { ...renderer, vars: {} }), /settings: vars/);
  assert.match(findRendererProblem(config, { ...renderer, version_metadata: undefined }), /cannot be checked/);
  assert.match(findRendererProblem(config, { ...renderer, name: "other" }), /points to spore-site-ssr, not other/);
  assert.match(findRendererProblem({}, renderer), /points to no Worker/);
});

test("Cloudflare errors stop the deploy and name the step", async () => {
  const fail = () => Response.json({ success: false, errors: [{ message: "no" }] }, { status: 400 });
  for (const [call, stage] of [["GET deployments", "live_version"], ["POST assets-upload-session", "upload_assets"], ["POST upload", "upload_assets"], ["POST versions", "upload_version"], ["POST deployments", "stage"]]) {
    const cloudflare = createCloudflare({ hook: (_state, current) => (current === call ? fail() : null) });
    const result = await cloudflare.run();
    assert.deepEqual([result.ok, result.stage, result.error, result.status, cloudflare.live()], [false, stage, "no", 400, ["v1:100"]]);
  }
  let deploys = 0;
  const promote = createCloudflare({ hook: (_state, call) => (call === "POST deployments" && (deploys += 1) === 2 ? fail() : null) });
  const result = await promote.run();
  assert.deepEqual([result.stage, result.restored, promote.live()], ["promote", true, ["v1:100"]]);
  assert.equal((await createCloudflare().run({ apiToken: " " })).stage, "auth");
});

test("only a current release of the same code at the repository head can deploy", async () => {
  const receipt = { schema: "spore.release-receipt.v1", box: "spore", ok: true, worker: "v1", repoSha256: "r" };
  const check = (changes = {}, options = {}) => findReleaseProblem({ release: { receipt: { ...receipt, ...changes } }, identity: { repoSha256: "r" }, box: "spore", worker: "v1", commit: COMMIT, headCommit: COMMIT, verify: async () => true, ...options });
  assert.equal(await check(), "");
  assert.match(await check({}, { release: null }), /Send the release receipt/);
  assert.match(await check({}, { verify: async () => false }), /not signed by this Spore/);
  assert.match(await check({ schema: "spore.suite-receipt.v1" }), /not a release receipt/);
  assert.match(await check({ box: "other" }), /not a release receipt/);
  assert.match(await check({ ok: false, blockers: ["a failed"] }), /blocked: a failed/);
  assert.match(await check({ worker: "v0" }), /another Spore version/);
  assert.match(await check({ repoSha256: "x" }), /other code/);
  assert.match(await check({}, { headCommit: "b".repeat(40) }), /not the head/);
  assert.match(await check({}, { headCommit: "" }), /not the head/);
});

test("settings that a self-deploy cannot apply are refused", async () => {
  const config = { ...CONFIG, vars: { MODE: "x" }, durable_objects: { bindings: [{ name: "ROOM", class_name: "Room" }] }, queues: { producers: [{ binding: "JOBS", queue: "q" }] }, ai: { binding: "AI" } };
  const env = { ASSETS: {}, MODE: "x", ROOM: {}, JOBS: {}, AI: {} };
  const live = await hashSettings(config);
  assert.equal(await findConfigProblem(config, env, live), "");
  assert.match(await findConfigProblem(config, { ASSETS: {}, MODE: "x" }, live), /values: JOBS, AI, ROOM\./);
  assert.match(await findConfigProblem(config, { ...env, MODE: "old" }, live), /values: MODE\./);
  assert.match(await findConfigProblem({ ...config, limits: { cpu_ms: 5 } }, env, live), /cannot apply these wrangler settings: limits/);
  assert.match(await findConfigProblem({ ...config, assets: { ...CONFIG.assets, extra: 1 } }, env, live), /cannot apply these wrangler settings: assets\.extra/);
  assert.match(await findConfigProblem(config, env), /does not record which wrangler settings/);
});

test("every setting in the real Spore config is kept or its change is refused", async () => {
  const workspace = new Map([["wrangler.jsonc", fs.readFileSync(path.resolve("wrangler.jsonc"))]]);
  const read = () => readWranglerConfig(workspace);
  const live = await hashSettings(read());
  const everything = new Proxy({}, { get: () => ({}) });
  const check = (config) => findConfigProblem(config, everything, live);
  assert.equal(await check(read()), "");
  assert.ok(Object.keys(live).length > 10);
  assert.deepEqual(await readDeploySettings(path.resolve(".")), live);
  assert.equal(await readDeploySettings(path.resolve("docs")), null);
  const reordered = Object.fromEntries(Object.entries(read()).toReversed());
  reordered.queues = Object.fromEntries(Object.entries(reordered.queues).toReversed());
  assert.equal(await check({ ...reordered, compatibility_date: "2026-12-01", minify: false }), "");
  const edits = {
    routes: (config) => {config.routes.pop();},
    migrations: (config) => {config.migrations.push({ tag: "v2", deleted_classes: ["LinuxBox"] });},
    queues: (config) => {config.queues.consumers[0].max_retries = 9;},
    r2_buckets: (config) => {config.r2_buckets[0].bucket_name = "other";},
    services: (config) => {config.services[0].service = "other";},
    workers_dev: (config) => {config.workers_dev = false;},
    vectorize: (config) => {delete config.vectorize;},
    vars: (config) => {config.vars = { MODE: "new" };},
  };
  for (const [setting, edit] of Object.entries(edits)) {
    const config = read();
    edit(config);
    assert.match(await check(config), new RegExp(`cannot apply them: ${setting}\\.`));
  }
  const cloudflare = createCloudflare();
  await cloudflare.run();
  for (const type of ["vectorize", "workflow", "service", "r2_bucket", "worker_loader", "artifacts", "secret_text"]) {assert.ok(cloudflare.metadata.keep_bindings.includes(type), type);}
});

test("the status never contains the token", () => {
  assert.deepEqual([describeSelfDeploy({ env: {}, filesCount: 3, changedSettings: [] }).ready, ...[[], ["routes"], null].map((changedSettings) => describeSelfDeploy({ env: { CF_SELF_DEPLOY_TOKEN: "secret" }, filesCount: 3, changedSettings }).ready)], [false, true, false, false]);
  assert.ok(!JSON.stringify(describeSelfDeploy({ env: { CF_SELF_DEPLOY_TOKEN: "secret" } })).includes("secret"));
});

test("the status compares stored settings with the version that answers", async () => {
  const env = { CF_VERSION_METADATA: { id: "v2" }, CF_SELF_DEPLOY_TOKEN: "secret" };
  const read = async (wranglerConfig, liveSettings) => {
    const { ready, currentVersionId, changedSettings } = await readSelfDeployStatus({ env, filesCount: 1, wranglerConfig, liveSettings });
    return [ready, currentVersionId, changedSettings];
  };
  const liveSettings = await hashSettings({ name: "app", routes: ["a"] });
  assert.deepEqual(await read('{ "name": "app", "routes": ["a"] }', liveSettings), [true, "v2", []]);
  assert.deepEqual(await read('{ "name": "app", "routes": ["b"] }', liveSettings), [false, "v2", ["routes"]]);
  assert.deepEqual(await read(null, liveSettings), [false, "v2", null]);
});

test("forbids GitHub Actions prod deploys and enforces Spore-only deploy source", () => {
  const repoRoot = path.resolve(import.meta.dirname, "..");
  const workflowsDir = path.join(repoRoot, ".github", "workflows");
  assert.equal(fs.existsSync(path.join(workflowsDir, "deploy.yml")), false);
  for (const file of fs.readdirSync(workflowsDir)) {
    if (!file.endsWith(".yml") && !file.endsWith(".yaml")) {continue;}
    const body = fs.readFileSync(path.join(workflowsDir, file), "utf8");
    for (const line of body.split("\n")) {
      if (/\bwrangler\s+deploy\b/.test(line)) {
        assert.match(line, /--dry-run/, `${file} must never run live wrangler deploy`);
      }
    }
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
  assert.equal(pkg.scripts.deploy, "node scripts/deploy-from-spore.mjs");
  assert.equal(validateSporeDeployRepoUrl(CANONICAL_SPORE_REPO_URL).ok, true);
  assert.equal(validateSporeDeployRepoUrl(`https:${SLASH}${SLASH}github.com/acoyfellow/spore.git`).ok, false);
  assert.equal(validateSporeDeployRepoUrl(`http:${SLASH}${SLASH}spore.customer0.dev/acoyfellow/spore.git`).ok, false);
});
