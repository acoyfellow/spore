import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

import { evaluateCfConfigTs } from "./helpers/validate-cf-config.mjs";
import {
  CELL_BINDING_CATALOG,
  CellRegistryStore,
  buildCellCfConfigTs,
  buildCellManifest,
  buildCellWranglerConfig,
  buildCfDeployCommands,
  buildProgressiveScopeString,
  deployUserSporeCell,
  sanitizeWorkerName,
} from "../src/cell/deployer.mjs";
import { isValidCellUrl, proxyRequestToUserCell } from "../src/cell/proxy.mjs";

const SLASHES = String.fromCharCode(47, 47);
const HTTPS = "https:" + SLASHES;
const HTTP = "http:" + SLASHES;
const REPO_CONFIG_URL = new URL("../cloudflare.config.ts", import.meta.url);

const PARSED_CONFIG_CACHE = new Map();

async function parseCfConfig(ts) {
  if (!PARSED_CONFIG_CACHE.has(ts)) {PARSED_CONFIG_CACHE.set(ts, await evaluateCfConfigTs(ts));}
  return PARSED_CONFIG_CACHE.get(ts);
}

const SINGLE_BINDING_EXPECTATIONS = [
  ["r2", "SPORE_R2", "r2", { name: "cell-x-r2" }],
  ["analytics_engine", "SPORE_ANALYTICS", "analytics-engine-dataset", { name: "cell-x_events" }],
  ["ai", "SPORE_AI", "ai", {}],
  ["worker_loaders", "SPORE_LOADER", "worker-loader", {}],
  ["vectorize", "SPORE_VECTORIZE", "vectorize", { name: "cell-x-vectors" }],
  ["browser_rendering", "SPORE_BROWSER", "browser", {}],
  ["email_routing", "SPORE_EMAIL", "send-email", {}],
  ["kv", "SPORE_KV", "kv", {}],
  ["agent_memory", "AGENT_MEMORY", "agent-memory", { namespace: "cell-x-memory" }],
  ["artifacts", "ARTIFACTS", "artifacts", { namespace: "cell-x-artifacts" }],
  ["analytics_sql", "ANALYTICS_SQL", "analytics", {}],
  ["ai_search", "AI_SEARCH", "ai-search", { name: "cell-x-search" }],
  ["dispatch_namespace", "SPORE_DISPATCH", "dispatch-namespace", { namespace: "cell-x-dispatch" }],
];

function sqlStorageMock() {
  const tables = new Map();
  const tableFor = (name) => {
    const key = name.toLowerCase();
    if (!tables.has(key)) {tables.set(key, new Map());}
    return tables.get(key);
  };
  const exec = (query, ...bindings) => {
    const q = String(query).replaceAll(/\s+/g, " ").trim();
    const create = /^CREATE TABLE IF NOT EXISTS ([A-Za-z0-9_]+)/i.exec(q);
    if (create) {
      tableFor(create[1]);
      return [];
    }
    const insert = /^INSERT OR REPLACE INTO ([A-Za-z0-9_]+) \(([^)]+)\) VALUES \(([^)]*)\)/i.exec(q);
    if (insert) {
      const columns = insert[2].split(",").map((name) => name.trim().toLowerCase());
      const row = {};
      columns.forEach((name, index) => {
        row[name] = bindings[index];
      });
      tableFor(insert[1]).set(row.email, row);
      return [];
    }
    const select = /^SELECT (.+) FROM ([A-Za-z0-9_]+) WHERE ([A-Za-z0-9_]+) = \?$/i.exec(q);
    if (select) {
      const columns = select[1].split(",").map((name) => name.trim().toLowerCase());
      const row = tableFor(select[2]).get(bindings[0]);
      if (!row) {return [];}
      const projected = {};
      for (const name of columns) {projected[name] = row[name];}
      return [projected];
    }
    const remove = /^DELETE FROM ([A-Za-z0-9_]+) WHERE ([A-Za-z0-9_]+) = \?$/i.exec(q);
    if (remove) {
      tableFor(remove[1]).delete(bindings[0]);
      return [];
    }
    throw new Error(`unsupported sql in mock: ${q}`);
  };
  return {
    exec,
    count(name) {
      return tableFor(name).size;
    },
  };
}

test("CELL_BINDING_CATALOG has zero container entries and complete metadata", () => {
  assert.ok(Array.isArray(CELL_BINDING_CATALOG));
  assert.equal(CELL_BINDING_CATALOG.length, 18);

  for (const entry of CELL_BINDING_CATALOG) {
    assert.equal(typeof entry.id, "string");
    assert.equal(typeof entry.label, "string");
    assert.equal(typeof entry.desc, "string");
    assert.equal(typeof entry.scope, "string");
    assert.equal(typeof entry.core, "boolean");
    assert.equal(typeof entry.defaultEnabled, "boolean");
    assert.ok(entry.id.length > 0);
    assert.ok(entry.scope.length > 0);
    const haystack = `${entry.id} ${entry.label} ${entry.desc}`;
    assert.doesNotMatch(haystack, /container/i, `binding ${entry.id} mentions containers`);
  }

  const ids = CELL_BINDING_CATALOG.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids, [
    "durable_objects",
    "r2",
    "analytics_engine",
    "ai",
    "worker_loaders",
    "workflows",
    "vectorize",
    "queues",
    "browser_rendering",
    "pipelines",
    "email_routing",
    "ai_gateway",
    "kv",
    "agent_memory",
    "artifacts",
    "analytics_sql",
    "ai_search",
    "dispatch_namespace",
  ]);

  const core = CELL_BINDING_CATALOG.filter((entry) => entry.core);
  assert.equal(core.length, 1);
  assert.equal(core[0].id, "durable_objects");
  assert.equal(core[0].defaultEnabled, true);
});

test("buildProgressiveScopeString starts with base scopes and deduplicates", () => {
  const base = "user-details.read account:read workers_scripts:write";
  assert.equal(buildProgressiveScopeString([]), base);
  assert.equal(buildProgressiveScopeString(), base);
  assert.equal(buildProgressiveScopeString("not-an-array"), base);

  const scopes = buildProgressiveScopeString(["r2", "worker_loaders", "r2", "unknown-binding", "kv"]);
  assert.ok(scopes.startsWith(base + " "));

  const tokens = scopes.split(" ");
  assert.equal(new Set(tokens).size, tokens.length, "scope string must not repeat scopes");
  assert.equal(tokens.filter((token) => token === "workers_scripts:write").length, 1);
  assert.ok(tokens.includes("workers_r2:write"));
  assert.ok(tokens.includes("workers_kv_storage:write"));
  assert.equal(tokens.filter((token) => token === "unknown-binding").length, 0);
});

test("buildCellWranglerConfig emits selected bindings plus the LinuxBox durable object", () => {
  const config = buildCellWranglerConfig({
    workerName: "My-Cell",
    bindings: ["r2", "kv", "ai", "ai_gateway", "queues", "workflows", "r2"],
  });

  assert.equal(config.name, "my-cell");
  assert.equal(config.workers_dev, true);
  assert.deepEqual(config.durable_objects.bindings, [{ name: "LINUX_BOX", class_name: "LinuxBox" }]);
  assert.deepEqual(config.migrations, [{ tag: "v1", new_sqlite_classes: ["LinuxBox"] }]);

  assert.equal(config.r2_buckets.length, 1);
  assert.equal(config.r2_buckets[0].bucket_name, "my-cell-r2");
  assert.equal(config.kv_namespaces[0].title, "my-cell-kv");
  assert.equal(config.ai.binding, "SPORE_AI");
  assert.equal(config.ai.gateway.id, "my-cell-gateway");
  assert.equal(config.queues.producers[0].queue, "my-cell-queue");
  assert.equal(config.workflows[0].class_name, "SporeWorkflow");
  assert.equal(config.vars.SPORE_ENABLED_BINDINGS, "r2,kv,ai,ai_gateway,queues,workflows");

  assert.doesNotMatch(JSON.stringify(config), /container/i);
  assert.equal(Object.hasOwn(config, "containers"), false);

  const bare = buildCellWranglerConfig({ workerName: "spore-cell", bindings: [] });
  assert.deepEqual(bare.durable_objects.bindings, [{ name: "LINUX_BOX", class_name: "LinuxBox" }]);
  assert.equal(Object.hasOwn(bare, "r2_buckets"), false);
  assert.doesNotMatch(JSON.stringify(bare), /container/i);

  const unnamed = buildCellWranglerConfig({});
  assert.equal(unnamed.name, "spore-cell");
  assert.equal(unnamed.vars.SPORE_ENABLED_BINDINGS, "");
  assert.deepEqual(unnamed.durable_objects.bindings, [{ name: "LINUX_BOX", class_name: "LinuxBox" }]);

  const defaulted = buildCellWranglerConfig({ bindings: undefined });
  assert.deepEqual(defaulted.vars.SPORE_ENABLED_BINDINGS, "");
});

test("buildCellCfConfigTs parses through the real @cloudflare/config schema for every binding", async () => {
  for (const [id, bindingName, bindingType, expectedExtras] of SINGLE_BINDING_EXPECTATIONS) {
    const ts = buildCellCfConfigTs({ workerName: "Cell-X", bindings: [id] });
    const { parsed, entrypoints } = await parseCfConfig(ts);

    assert.deepEqual(entrypoints, [{ ident: "entrypoint", spec: "./src/index.ts" }]);
    assert.equal(parsed.worker.name, "cell-x");
    assert.equal(parsed.worker.compatibilityDate, "2026-11-01");
    assert.deepEqual(parsed.worker.compatibilityFlags, ["nodejs_compat"]);
    assert.equal(parsed.worker.workersDev, true);
    assert.deepEqual(parsed.worker.observability, { enabled: true });
    assert.equal(parsed.worker.entrypoint, "./src/index.ts");

    assert.deepEqual(Object.keys(parsed.worker.env), [bindingName]);
    assert.deepEqual(parsed.worker.env[bindingName], { type: bindingType, ...expectedExtras });

    assert.deepEqual(parsed.worker.exports, {
      LinuxBox: { type: "durable-object", storage: "sqlite" },
    });
    assert.equal(Object.hasOwn(parsed.worker, "triggers"), false);
    assert.deepEqual(parsed.containers, []);
    assert.equal(Object.hasOwn(parsed.worker, "containers"), false);
  }
});

test("buildCellCfConfigTs declares workflows, queues and the full binding set structurally", async () => {
  const ts = buildCellCfConfigTs({
    workerName: "My-Cell",
    bindings: [
      "durable_objects",
      "r2",
      "analytics_engine",
      "ai",
      "worker_loaders",
      "workflows",
      "vectorize",
      "queues",
      "browser_rendering",
      "email_routing",
      "kv",
      "agent_memory",
      "artifacts",
      "analytics_sql",
      "ai_search",
      "dispatch_namespace",
    ],
  });

  const { parsed } = await parseCfConfig(ts);

  assert.equal(parsed.worker.name, "my-cell");
  assert.equal(parsed.worker.compatibilityDate, "2026-11-01");
  assert.equal(parsed.worker.workersDev, true);

  assert.deepEqual(Object.keys(parsed.worker.env).sort(), [
    "AGENT_MEMORY",
    "AI_SEARCH",
    "ANALYTICS_SQL",
    "ARTIFACTS",
    "SPORE_AI",
    "SPORE_ANALYTICS",
    "SPORE_BROWSER",
    "SPORE_DISPATCH",
    "SPORE_EMAIL",
    "SPORE_KV",
    "SPORE_LOADER",
    "SPORE_R2",
    "SPORE_VECTORIZE",
  ]);

  const bindingTypes = Object.fromEntries(
    Object.entries(parsed.worker.env).map(([key, value]) => [key, value.type]),
  );
  assert.deepEqual(bindingTypes, {
    SPORE_R2: "r2",
    SPORE_ANALYTICS: "analytics-engine-dataset",
    SPORE_AI: "ai",
    SPORE_LOADER: "worker-loader",
    SPORE_VECTORIZE: "vectorize",
    SPORE_BROWSER: "browser",
    SPORE_EMAIL: "send-email",
    SPORE_KV: "kv",
    AGENT_MEMORY: "agent-memory",
    ARTIFACTS: "artifacts",
    ANALYTICS_SQL: "analytics",
    AI_SEARCH: "ai-search",
    SPORE_DISPATCH: "dispatch-namespace",
  });

  assert.deepEqual(parsed.worker.exports.LinuxBox, { type: "durable-object", storage: "sqlite" });
  assert.deepEqual(parsed.worker.exports.SporeWorkflow, { type: "workflow", name: "my-cell-workflow" });

  assert.deepEqual(parsed.worker.triggers, [
    { type: "queue", name: "my-cell-queue", deadLetterQueue: "my-cell-dlq" },
  ]);

  assert.deepEqual(parsed.containers, []);
  assert.equal(Object.hasOwn(parsed.worker, "containers"), false);
  assert.deepEqual(
    Object.values(parsed.worker.env).filter((value) => /container|sandbox/.test(value.type)),
    [],
    "no generated binding may resolve to a container or sandbox type",
  );

  assert.equal(ts.split(SLASHES).length - 1, 0, "generated config must not contain slash-slash comments");
  assert.ok(ts.trimEnd().endsWith("});"));
});

test("buildCellCfConfigTs omits workflow exports, queue triggers and env entries when unselected", async () => {
  const bare = await parseCfConfig(buildCellCfConfigTs({ workerName: "spore-cell", bindings: [] }));

  assert.equal(bare.parsed.worker.name, "spore-cell");
  assert.deepEqual(bare.parsed.worker.env, {});
  assert.deepEqual(bare.parsed.worker.exports, {
    LinuxBox: { type: "durable-object", storage: "sqlite" },
  });
  assert.equal(Object.hasOwn(bare.parsed.worker, "triggers"), false);
  assert.deepEqual(bare.parsed.containers, []);

  const defaulted = await parseCfConfig(buildCellCfConfigTs({}));
  assert.equal(defaulted.parsed.worker.name, "spore-cell");
  assert.deepEqual(defaulted.parsed.worker.env, {});
  assert.deepEqual(defaulted.parsed.containers, []);

  const manifestDefaults = await parseCfConfig(buildCellManifest({}).cfConfigTs);
  assert.deepEqual(Object.keys(manifestDefaults.parsed.worker.env).sort(), [
    "SPORE_AI",
    "SPORE_ANALYTICS",
    "SPORE_R2",
  ]);
  assert.deepEqual(manifestDefaults.parsed.containers, []);
});

test("the repository's own cloudflare.config.ts passes InputConfigSchema.parse()", async () => {
  const source = await readFile(REPO_CONFIG_URL, "utf8");
  const { parsed, entrypoints } = await evaluateCfConfigTs(source);

  assert.deepEqual(entrypoints, [{ ident: "entrypoint", spec: "./src/index.mjs" }]);
  assert.equal(parsed.worker.name, "spore");
  assert.equal(parsed.worker.compatibilityDate, "2026-11-01");
  assert.deepEqual(parsed.worker.compatibilityFlags, ["nodejs_compat"]);
  assert.equal(parsed.worker.workersDev, true);
  assert.deepEqual(parsed.worker.observability, { enabled: true });

  const bindingTypes = Object.fromEntries(
    Object.entries(parsed.worker.env).map(([key, value]) => [key, value.type]),
  );
  assert.deepEqual(bindingTypes, {
    SPORE_BINS: "r2",
    ARTIFACTS: "artifacts",
    ANALYTICS: "analytics-engine-dataset",
    AI: "ai",
    LOADER: "worker-loader",
    BROWSER: "browser",
    CF_VERSION_METADATA: "version-metadata",
    ASSETS: "assets",
  });
  assert.equal(parsed.worker.env.SPORE_BINS.name, "spore-bins");
  assert.equal(parsed.worker.env.ANALYTICS.name, "spore_events");

  assert.deepEqual(parsed.worker.exports, {
    LinuxBox: { type: "durable-object", storage: "sqlite" },
    BoxRegistry: { type: "durable-object", storage: "sqlite" },
  });

  assert.deepEqual(parsed.containers, []);
  assert.equal(Object.hasOwn(parsed.worker, "containers"), false);
  assert.deepEqual(
    Object.values(parsed.worker.env).filter((value) => /container|sandbox/.test(value.type)),
    [],
  );
});

test("buildCfDeployCommands returns the cf CLI 1.0 deploy, previews and secret guidance", () => {
  const commands = buildCfDeployCommands("Spore-Cell");

  assert.deepEqual(Object.keys(commands), ["init", "deploy", "preview", "secretNote"]);
  assert.equal(commands.init, "npx cf@1.0.0-beta.20 init spore-cell");
  assert.equal(commands.deploy, "npx cf@1.0.0-beta.20 deploy");
  assert.equal(commands.preview, "npx cf@1.0.0-beta.20 previews deploy");
  assert.match(commands.secretNote, /wrangler secret put/);
  assert.match(commands.secretNote.toLowerCase(), /history/);
  assert.equal(commands.deploy.split(SLASHES).length - 1, 0);

  const fallback = buildCfDeployCommands("");
  assert.equal(fallback.init, "npx cf@1.0.0-beta.20 init spore-cell");
  assert.equal(fallback.deploy, "npx cf@1.0.0-beta.20 deploy");
});

test("buildCellManifest advertises a zero-container user-owned cell", async () => {
  const manifest = buildCellManifest({
    user: { email: "a@b.co" },
    cellRecord: { email: "a@b.co", workerName: "spore-cell-a" },
    origin: HTTPS + "spore.test/",
    enabledBindingIds: ["durable_objects", "r2"],
  });

  assert.equal(manifest.ok, true);
  assert.equal(manifest.zeroContainers, true);
  assert.equal(manifest.architecture, "thin-control-plane-user-owned-cell");
  assert.deepEqual(manifest.bindings, CELL_BINDING_CATALOG);
  assert.deepEqual(manifest.userCell, { email: "a@b.co", workerName: "spore-cell-a" });
  assert.deepEqual(manifest.user, { email: "a@b.co" });
  assert.equal(manifest.oauthStartUrl.startsWith(HTTPS + "spore.test/oauth/start?scope="), true);
  assert.ok(manifest.progressiveScopes.includes("workers_r2:write"));

  assert.equal(manifest.cfCliVersion, "1.0.0-beta.20");
  assert.equal(manifest.cfConfigVersion, "0.27.0");
  assert.equal(manifest.wranglerConfig.name, "spore-cell-a");

  const { parsed } = await parseCfConfig(manifest.cfConfigTs);
  assert.equal(parsed.worker.name, "spore-cell-a");
  assert.deepEqual(parsed.worker.env, { SPORE_R2: { type: "r2", name: "spore-cell-a-r2" } });
  assert.deepEqual(parsed.containers, []);

  assert.equal(manifest.cfCommands.deploy, "npx cf@1.0.0-beta.20 deploy");

  const empty = buildCellManifest({});
  assert.equal(empty.userCell, null);
  assert.equal(empty.user, null);
  assert.equal(empty.oauthStartUrl.startsWith("/oauth/start?scope="), true);
  const emptyParsed = await parseCfConfig(empty.cfConfigTs);
  assert.equal(emptyParsed.parsed.worker.name, "spore-cell");
  assert.deepEqual(emptyParsed.parsed.containers, []);

  const falsyRecord = buildCellManifest({ cellRecord: {}, user: {} });
  assert.deepEqual(falsyRecord.userCell, {});
  assert.deepEqual(falsyRecord.user, {});
});

test("deployUserSporeCell rejects missing credentials and returns a dry-run plan", async () => {
  const missingAccount = await deployUserSporeCell({ apiToken: "t", workerName: "cell" });
  assert.equal(missingAccount.ok, false);
  assert.equal(missingAccount.error, "accountId is required");
  assert.equal(missingAccount.deployed, false);

  const missingToken = await deployUserSporeCell({ accountId: "acct", workerName: "cell" });
  assert.equal(missingToken.ok, false);
  assert.equal(missingToken.error, "apiToken is required");

  const missingName = await deployUserSporeCell({ accountId: "acct", apiToken: "t", workerName: "!!!" });
  assert.equal(missingName.ok, false);
  assert.equal(missingName.error, "workerName is required");
  assert.equal(missingName.config, null);
  assert.equal(missingName.cfConfigTs, "");

  const plan = await deployUserSporeCell({
    accountId: "acct",
    apiToken: "token",
    workerName: "cell",
    bindings: ["r2"],
    accountSubdomain: "Example-Sub",
    dryRun: true,
  });
  assert.equal(plan.ok, true);
  assert.equal(plan.deployed, false);
  assert.equal(plan.dryRun, true);
  assert.equal(plan.cellUrl, HTTPS + "cell.example-sub.workers.dev");
  assert.equal(plan.plan.method, "PUT");
  assert.ok(plan.plan.endpoint.endsWith("/client/v4/accounts/acct/workers/scripts/cell"));
  assert.equal(plan.plan.mainModule, "worker.mjs");
  assert.deepEqual(plan.plan.enabledBindings, ["r2"]);
  assert.equal(typeof plan.plan.workerSourceBytes, "number");
  assert.ok(plan.plan.workerSourceBytes > 0);
  assert.doesNotMatch(JSON.stringify(plan.config), /container/i);
  assert.deepEqual(plan.plan.metadata.bindings, [
    { type: "durable_object_namespace", name: "LINUX_BOX", class_name: "LinuxBox" },
    { type: "plain_text", name: "SPORE_CELL_NAME", text: "cell" },
    { type: "plain_text", name: "SPORE_ENABLED_BINDINGS", text: "r2" },
  ]);

  const parsedPlan = await parseCfConfig(plan.cfConfigTs);
  assert.equal(parsedPlan.parsed.worker.name, "cell");
  assert.deepEqual(parsedPlan.parsed.worker.env, { SPORE_R2: { type: "r2", name: "cell-r2" } });
  assert.deepEqual(parsedPlan.parsed.containers, []);
  assert.deepEqual(plan.cfCommands, buildCfDeployCommands("cell"));

  const noSubdomain = await deployUserSporeCell({
    accountId: "acct",
    apiToken: "token",
    workerName: "cell",
    accountSubdomain: "!!!",
    dryRun: true,
  });
  assert.equal(noSubdomain.cellUrl, HTTPS + "cell.workers.dev");
});

test("deployUserSporeCell uploads through the Cloudflare api with a bearer token", async () => {
  const calls = [];
  const result = await deployUserSporeCell({
    accountId: "acct",
    apiToken: "secret-token",
    workerName: "cell",
    bindings: ["r2"],
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ success: true, result: { id: "cell" } }), { status: 200 });
    },
  });

  assert.equal(result.ok, true);
  assert.equal(result.deployed, true);
  assert.deepEqual(result.result, { id: "cell" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, "PUT");
  assert.equal(calls[0].init.headers.authorization, "Bearer secret-token");
  assert.ok(calls[0].init.body instanceof FormData);
  assert.ok(calls[0].init.body.get("metadata"));
  assert.ok(calls[0].init.body.get("worker.mjs"));

  const metadata = JSON.parse(await calls[0].init.body.get("metadata").text());
  assert.equal(metadata.main_module, "worker.mjs");
  assert.equal(metadata.compatibility_date, "2026-11-01");
  assert.deepEqual(metadata.migrations, { new_tag: "v1", new_sqlite_classes: ["LinuxBox"] });

  const moduleSource = await calls[0].init.body.get("worker.mjs").text();
  assert.match(moduleSource, /export class LinuxBox/);
  assert.match(moduleSource, /zeroContainers: true/);
  assert.doesNotMatch(moduleSource, /@cloudflare\/(containers|sandbox)/);
  assert.doesNotMatch(moduleSource, /\bnew\s+Container\b/);
});

test("deployUserSporeCell surfaces api errors and never reports a deployed cell", async () => {
  const failed = await deployUserSporeCell({
    accountId: "acct",
    apiToken: "token",
    workerName: "cell",
    fetchImpl: async () =>
      new Response(JSON.stringify({ success: false, errors: [{ message: "worker name taken" }] }), { status: 409 }),
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.deployed, false);
  assert.equal(failed.cellUrl, null);
  assert.equal(failed.error, "worker name taken");

  const codeOnly = await deployUserSporeCell({
    accountId: "acct",
    apiToken: "token",
    workerName: "cell",
    fetchImpl: async () => new Response(JSON.stringify({ success: false, errors: [{ code: 10021 }] }), { status: 400 }),
  });
  assert.equal(codeOnly.ok, false);
  assert.equal(codeOnly.error, "10021");

  const blankDetail = await deployUserSporeCell({
    accountId: "acct",
    apiToken: "token",
    workerName: "cell",
    fetchImpl: async () =>
      new Response(JSON.stringify({ success: false, errors: [{ message: "   " }] }), { status: 400 }),
  });
  assert.equal(blankDetail.error, "cloudflare api rejected the upload");

  const okStatusButRejected = await deployUserSporeCell({
    accountId: "acct",
    apiToken: "token",
    workerName: "cell",
    fetchImpl: async () => new Response(JSON.stringify({ success: false }), { status: 200 }),
  });
  assert.equal(okStatusButRejected.ok, false);
  assert.equal(okStatusButRejected.deployed, false);
  assert.equal(okStatusButRejected.error, "cloudflare api rejected the upload");

  const nonJsonBody = await deployUserSporeCell({
    accountId: "acct",
    apiToken: "token",
    workerName: "cell",
    fetchImpl: async () => new Response("<html>gateway down</html>", { status: 502 }),
  });
  assert.equal(nonJsonBody.ok, false);
  assert.equal(nonJsonBody.error, "cloudflare api responded with status 502");

  const thrownString = await deployUserSporeCell({
    accountId: "acct",
    apiToken: "token",
    workerName: "cell",
    fetchImpl: async () => {
      throw new Error("network down");
    },
  });
  assert.equal(thrownString.ok, false);
  assert.equal(thrownString.error, "network down");

  const thrownError = await deployUserSporeCell({
    accountId: "acct",
    apiToken: "token",
    workerName: "cell",
    fetchImpl: async () => {
      throw new Error("socket hang up");
    },
  });
  assert.equal(thrownError.error, "socket hang up");
});

test("sanitizeWorkerName normalizes unsafe worker names and caps the length", () => {
  assert.equal(sanitizeWorkerName("  My Cell!!  "), "my-cell");
  assert.equal(sanitizeWorkerName(""), "");
  assert.equal(sanitizeWorkerName(null), "");
  assert.equal(sanitizeWorkerName(undefined), "");
  assert.equal(sanitizeWorkerName("---Leading and trailing---"), "leading-and-trailing");
  assert.equal(sanitizeWorkerName("a  b"), "a-b");
  assert.equal(sanitizeWorkerName("ÜBER_Cell"), "ber-cell");

  const capped = sanitizeWorkerName("a".repeat(120));
  assert.equal(capped.length, 54);
  assert.equal(sanitizeWorkerName("b".repeat(54) + "-c"), "b".repeat(54));
  assert.equal(sanitizeWorkerName("c".repeat(55)).length, 54);
});

test("isValidCellUrl accepts workers.dev and custom https hosts", () => {
  assert.equal(isValidCellUrl(HTTPS + "my-cell.example.workers.dev"), true);
  assert.equal(isValidCellUrl(HTTPS + "cell.example.com"), true);
  assert.equal(isValidCellUrl(HTTPS + "cell.example.com" + "/"), true);
  assert.equal(isValidCellUrl("  " + HTTPS + "cell.example.com  "), true);
  assert.equal(isValidCellUrl(HTTPS + "a-b.c-d.example.dev"), true);
  assert.equal(isValidCellUrl(HTTPS + "cell.example.com:443"), true);

  const label63 = "a".repeat(63);
  assert.equal(isValidCellUrl(HTTPS + `${label63}.example.com`), true);

  const host253 = [label63, label63, label63, "a".repeat(61)].join(".");
  assert.equal(host253.length, 253);
  assert.equal(isValidCellUrl(HTTPS + host253), true);
});

test("isValidCellUrl rejects insecure, local, credentialed and malformed urls", () => {
  const label63 = "a".repeat(63);
  const host254 = [label63, label63, label63, "a".repeat(62)].join(".");
  assert.equal(host254.length, 254);

  const rejected = [
    HTTP + "my-cell.example.workers.dev",
    HTTP + "127.0.0.1:8787",
    HTTPS + "127.0.0.1",
    HTTPS + "127.0.0.1:8787",
    HTTPS + "10.0.0.5",
    HTTPS + "192.168.1.4",
    HTTPS + "172.16.9.9",
    HTTPS + "169.254.169.254",
    HTTPS + "[::1]",
    HTTPS + "[2001:db8::1]",
    HTTPS + "localhost",
    HTTPS + "cell.localhost",
    HTTPS + "service.internal",
    HTTPS + "printer.local",
    HTTPS + "thing.home.arpa",
    HTTPS + "user:pass@cell.example.com",
    HTTPS + "user@cell.example.com",
    HTTPS + "cell.example.com/path",
    HTTPS + "cell.example.com?query=1",
    HTTPS + "cell.example.com#fragment",
    HTTPS + "cell.example.com:8443",
    HTTPS + "cell",
    HTTPS + label63 + "a.example.com",
    HTTPS + host254,
    HTTPS + "cell.example.123",
    HTTPS + "cell..example.com",
    HTTPS + "-cell.example.com",
    HTTPS + "cell.example.com.",
    "ftp:" + SLASHES + "cell.example.com",
    "not a url",
    "",
    "   ",
    null,
    undefined,
    {},
    42,
  ];
  for (const candidate of rejected) {
    assert.equal(isValidCellUrl(candidate), false, `expected rejection for ${String(candidate)}`);
  }

  assert.equal(isValidCellUrl(HTTPS + "a".repeat(2100) + ".example.com"), false);
});

test("proxyRequestToUserCell rewrites the origin and marks the thin proxy", async () => {
  const seen = [];
  const request = new Request(HTTPS + "spore.test/do/alpha/kv?k=1", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "session=abc", "cf-connecting-ip": "203.0.113.7" },
    body: JSON.stringify({ k: "1", v: "two" }),
  });

  const response = await proxyRequestToUserCell(
    request,
    HTTPS + "my-cell.example.workers.dev",
    { "x-spore-user": "a@b.co", "X-Spore-Tenant": "tenant-1", "x-spore-skip": null },
    async (url, init) => {
      seen.push({ url, init });
      return new Response("ok", { status: 200 });
    },
  );

  assert.equal(response.status, 200);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, HTTPS + "my-cell.example.workers.dev/do/alpha/kv?k=1");
  assert.equal(seen[0].init.method, "POST");
  assert.equal(seen[0].init.redirect, "manual");
  assert.equal(seen[0].init.duplex, "half");
  assert.equal(seen[0].init.headers.get("x-spore-control-plane"), "thin-proxy");
  assert.equal(seen[0].init.headers.get("x-forwarded-host"), "spore.test");
  assert.equal(seen[0].init.headers.get("x-forwarded-proto"), "https");
  assert.equal(seen[0].init.headers.get("x-spore-user"), "a@b.co");
  assert.equal(seen[0].init.headers.get("x-spore-tenant"), "tenant-1");
  assert.equal(seen[0].init.headers.get("x-spore-skip"), null);
  assert.equal(seen[0].init.headers.get("cookie"), null);
  assert.equal(seen[0].init.headers.get("host"), null);
  assert.equal(seen[0].init.headers.get("cf-connecting-ip"), null);
  assert.equal(seen[0].init.headers.get("content-type"), "application/json");
  assert.ok(seen[0].init.body);
});

test("proxyRequestToUserCell forwards methods and bodies but never for GET or HEAD", async () => {
  const seen = [];
  const capture = async (url, init) => {
    seen.push({ url, init });
    return new Response("ok", { status: 200 });
  };
  const cellUrl = HTTPS + "my-cell.example.workers.dev";

  const post = new Request(HTTPS + "spore.test/do/x", { method: "POST", body: "payload" });
  await proxyRequestToUserCell(post, cellUrl, undefined, capture);
  assert.equal(seen[0].init.method, "POST");
  assert.ok(seen[0].init.body instanceof ReadableStream);
  assert.equal(await new Response(seen[0].init.body).text(), "payload");
  assert.equal(seen[0].init.headers.get("x-spore-control-plane"), "thin-proxy");

  const get = new Request(HTTPS + "spore.test/do/x", { method: "GET" });
  await proxyRequestToUserCell(get, cellUrl, null, capture);
  assert.equal(seen[1].init.method, "GET");
  assert.equal(Object.hasOwn(seen[1].init, "body"), false);
  assert.equal(Object.hasOwn(seen[1].init, "duplex"), false);

  const head = new Request(HTTPS + "spore.test/do/x", { method: "HEAD" });
  await proxyRequestToUserCell(head, cellUrl, undefined, capture);
  assert.equal(seen[2].init.method, "HEAD");
  assert.equal(Object.hasOwn(seen[2].init, "body"), false);

  const emptyMethod = { url: HTTPS + "spore.test/health", method: "", headers: new Headers() };
  await proxyRequestToUserCell(emptyMethod, cellUrl, undefined, capture);
  assert.equal(seen[3].init.method, "GET");
});

test("proxyRequestToUserCell refuses invalid cell urls", async () => {
  const request = new Request(HTTPS + "spore.test/health");
  await assert.rejects(() => proxyRequestToUserCell(request, HTTP + "127.0.0.1:8787"), TypeError);
  await assert.rejects(() => proxyRequestToUserCell(request, "nope"), TypeError);
  await assert.rejects(() => proxyRequestToUserCell(request, null), TypeError);
  await assert.rejects(() => proxyRequestToUserCell(request, HTTPS + "localhost"), TypeError);
});

test("CellRegistryStore round-trips cell records through sqlite", () => {
  const sql = sqlStorageMock();
  const store = new CellRegistryStore(sql, { now: () => "2026-01-01T00:00:00.000Z" });

  assert.equal(store.getCell("nobody@example.com"), null);
  assert.equal(store.getCell("not-an-email"), null);
  assert.equal(store.getCell(""), null);

  const saved = store.saveCell("User@Example.com", {
    accountId: "acct-1",
    workerName: "Spore-Cell-User",
    cellUrl: HTTPS + "spore-cell-user.example.workers.dev",
    bindings: ["durable_objects", "r2"],
  });

  assert.equal(saved.email, "user@example.com");
  assert.equal(saved.accountId, "acct-1");
  assert.equal(saved.workerName, "spore-cell-user");
  assert.equal(saved.cellUrl, HTTPS + "spore-cell-user.example.workers.dev");
  assert.deepEqual(saved.bindings, ["durable_objects", "r2"]);
  assert.equal(saved.updatedAt, "2026-01-01T00:00:00.000Z");
  assert.equal(sql.count("spore_cells"), 1);

  const loaded = store.getCell("USER@example.com");
  assert.deepEqual(loaded, saved);

  const updated = store.saveCell("user@example.com", {
    account_id: "acct-2",
    worker_name: "spore-cell-user",
    cell_url: HTTPS + "spore-cell-user.example.workers.dev",
    bindings_json: JSON.stringify(["kv"]),
    updated_at: "2026-02-02T00:00:00.000Z",
  });
  assert.equal(updated.accountId, "acct-2");
  assert.deepEqual(updated.bindings, ["kv"]);
  assert.equal(updated.updatedAt, "2026-02-02T00:00:00.000Z");
  assert.equal(sql.count("spore_cells"), 1);

  assert.equal(store.deleteCell("user@example.com"), true);
  assert.equal(store.getCell("user@example.com"), null);
  assert.equal(sql.count("spore_cells"), 0);
  assert.equal(store.deleteCell(""), false);
  assert.equal(store.deleteCell("not-an-email"), false);
});

test("CellRegistryStore drops non-string and corrupt binding payloads", () => {
  const store = new CellRegistryStore(sqlStorageMock(), { now: () => "2026-03-03T00:00:00.000Z" });

  const mixedArray = store.saveCell("mixed@example.com", { bindings: ["r2", 5, null, { id: "kv" }, "kv"] });
  assert.deepEqual(mixedArray.bindings, ["r2", "kv"]);

  const mixedJson = store.saveCell("mixed-json@example.com", { bindings_json: JSON.stringify(["ai", 7, false]) });
  assert.deepEqual(mixedJson.bindings, ["ai"]);

  const corrupt = store.saveCell("corrupt@example.com", { bindings_json: "{not json" });
  assert.deepEqual(corrupt.bindings, []);

  const notArray = store.saveCell("object@example.com", { bindings_json: JSON.stringify({ r2: true }) });
  assert.deepEqual(notArray.bindings, []);

  const missing = store.saveCell("missing@example.com", {});
  assert.deepEqual(missing.bindings, []);
  assert.equal(missing.accountId, "");
  assert.equal(missing.workerName, "");
  assert.equal(missing.cellUrl, "");
  assert.equal(missing.updatedAt, "2026-03-03T00:00:00.000Z");
});

test("CellRegistryStore requires sql storage and an email on save", () => {
  assert.throws(() => new CellRegistryStore(null), TypeError);
  assert.throws(() => new CellRegistryStore({}), TypeError);
  const store = new CellRegistryStore(sqlStorageMock());
  assert.throws(() => store.saveCell("", {}), TypeError);
  assert.throws(() => store.saveCell("not-an-email", {}), TypeError);
});
