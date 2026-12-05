import assert from "node:assert/strict";
import test from "node:test";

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

function sqlStorageMock() {
  const tables = new Map();
  const tableFor = (name) => {
    const key = name.toLowerCase();
    if (!tables.has(key)) tables.set(key, new Map());
    return tables.get(key);
  };
  const exec = (query, ...bindings) => {
    const q = String(query).replace(/\s+/g, " ").trim();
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
      if (!row) return [];
      const projected = {};
      for (const name of columns) projected[name] = row[name];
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
    const haystack = `${entry.id} ${entry.label} ${entry.desc}`.toLowerCase();
    assert.equal(haystack.includes("container"), false, `binding ${entry.id} mentions containers`);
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
  assert.equal(scopes.includes("unknown-binding"), false);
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

  const serialized = JSON.stringify(config).toLowerCase();
  assert.equal(serialized.includes("container"), false);
  assert.equal(Object.hasOwn(config, "containers"), false);

  const bare = buildCellWranglerConfig({ workerName: "spore-cell", bindings: [] });
  assert.deepEqual(bare.durable_objects.bindings, [{ name: "LINUX_BOX", class_name: "LinuxBox" }]);
  assert.equal(Object.hasOwn(bare, "r2_buckets"), false);
  assert.equal(JSON.stringify(bare).toLowerCase().includes("container"), false);
});

test("buildCellCfConfigTs emits a typed cf/config cloudflare.config.ts with zero containers", () => {
  const ts = buildCellCfConfigTs({
    workerName: "My-Cell",
    bindings: [
      "durable_objects",
      "r2",
      "analytics_engine",
      "ai",
      "worker_loaders",
      "workflows",
      "queues",
      "agent_memory",
      "artifacts",
      "analytics_sql",
      "ai_search",
      "dispatch_namespace",
    ],
  });

  assert.ok(ts.includes('import { bindings, defineConfig, exports } from "cf/config";'));
  assert.ok(ts.includes('import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };'));
  assert.ok(ts.includes("export default defineConfig({"));
  assert.ok(ts.includes('name: "my-cell"'));
  assert.ok(ts.includes("entrypoint,"));
  assert.ok(ts.includes('compatibilityDate: "2026-11-01"'));
  assert.ok(ts.includes('compatibilityFlags: ["nodejs_compat"]'));
  assert.ok(ts.includes("workersDev: true"));
  assert.ok(ts.includes('LinuxBox: exports.durableObject({ storage: "sqlite" })'));
  assert.ok(ts.includes('SporeWorkflow: exports.workflow({ name: "my-cell-workflow" })'));

  assert.ok(ts.includes('SPORE_R2: bindings.r2({ bucket: "my-cell-r2" })'));
  assert.ok(ts.includes('SPORE_ANALYTICS: bindings.analyticsEngineDataset({ dataset: "my-cell_events" })'));
  assert.ok(ts.includes("SPORE_AI: bindings.ai()"));
  assert.ok(ts.includes("SPORE_LOADER: bindings.workerLoader()"));
  assert.ok(ts.includes('AGENT_MEMORY: bindings.agentMemory({ name: "my-cell-memory" })'));
  assert.ok(ts.includes('ARTIFACTS: bindings.artifacts({ name: "my-cell-artifacts" })'));
  assert.ok(ts.includes("ANALYTICS_SQL: bindings.analytics()"));
  assert.ok(ts.includes('AI_SEARCH: bindings.aiSearch({ name: "my-cell-search" })'));
  assert.ok(ts.includes('SPORE_DISPATCH: bindings.dispatchNamespace({ namespace: "my-cell-dispatch" })'));

  assert.ok(ts.includes("triggers: {"));
  assert.ok(ts.includes('consumers: [{ queue: "my-cell-queue" }]'));

  assert.equal(/container/i.test(ts), false);
  assert.equal(ts.includes(SLASHES), false, "generated config must not contain slash-slash comments");
  assert.ok(ts.trimEnd().endsWith("});"));

  const bare = buildCellCfConfigTs({ workerName: "spore-cell", bindings: [] });
  assert.ok(bare.includes("worker: {"));
  assert.ok(bare.includes('LinuxBox: exports.durableObject({ storage: "sqlite" })'));
  assert.ok(bare.includes("env: {"));
  assert.equal(bare.includes("SporeWorkflow"), false);
  assert.equal(bare.includes("triggers"), false);
  assert.equal(bare.includes("bindings.r2"), false);
  assert.equal(/container/i.test(bare), false);

  const defaulted = buildCellCfConfigTs({});
  assert.ok(defaulted.includes('name: "spore-cell"'));
  assert.equal(/container/i.test(defaulted), false);
});

test("buildCfDeployCommands returns the cf CLI 1.0 deploy, previews and secret guidance", () => {
  const commands = buildCfDeployCommands("Spore-Cell");

  assert.deepEqual(Object.keys(commands), ["init", "deploy", "preview", "secretNote"]);
  assert.equal(commands.init, "npx cf@1.0.0-beta.20 init spore-cell");
  assert.equal(commands.deploy, "npx cf@1.0.0-beta.20 deploy");
  assert.equal(commands.preview, "npx cf@1.0.0-beta.20 previews deploy");
  assert.ok(commands.secretNote.includes("wrangler secret put"));
  assert.ok(commands.secretNote.toLowerCase().includes("history"));
  assert.equal(commands.deploy.includes(SLASHES), false);

  const fallback = buildCfDeployCommands("");
  assert.equal(fallback.init, "npx cf@1.0.0-beta.20 init spore-cell");
  assert.equal(fallback.deploy, "npx cf@1.0.0-beta.20 deploy");
});

test("buildCellManifest advertises a zero-container user-owned cell", () => {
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
  assert.ok(manifest.oauthStartUrl.startsWith(HTTPS + "spore.test/oauth/start?scope="));
  assert.ok(manifest.progressiveScopes.includes("workers_r2:write"));

  assert.equal(manifest.cfCliVersion, "1.0.0-beta.20");
  assert.equal(manifest.wranglerConfig.name, "spore-cell-a");
  assert.ok(manifest.cfConfigTs.includes('import { bindings, defineConfig, exports } from "cf/config";'));
  assert.ok(manifest.cfConfigTs.includes('name: "spore-cell-a"'));
  assert.ok(manifest.cfConfigTs.includes('SPORE_R2: bindings.r2({ bucket: "spore-cell-a-r2" })'));
  assert.equal(/container/i.test(manifest.cfConfigTs), false);
  assert.equal(manifest.cfCommands.deploy, "npx cf@1.0.0-beta.20 deploy");

  const empty = buildCellManifest({});
  assert.equal(empty.userCell, null);
  assert.equal(empty.oauthStartUrl.includes("?"), true);
  assert.ok(empty.cfConfigTs.includes('name: "spore-cell"'));
  assert.equal(/container/i.test(empty.cfConfigTs), false);
});

test("deployUserSporeCell rejects missing credentials and returns a dry-run plan", async () => {
  const missingAccount = await deployUserSporeCell({ apiToken: "t", workerName: "cell" });
  assert.equal(missingAccount.ok, false);
  assert.equal(missingAccount.error, "accountId is required");
  assert.equal(missingAccount.deployed, false);

  const missingToken = await deployUserSporeCell({ accountId: "acct", workerName: "cell" });
  assert.equal(missingToken.ok, false);
  assert.equal(missingToken.error, "apiToken is required");

  const plan = await deployUserSporeCell({
    accountId: "acct",
    apiToken: "token",
    workerName: "cell",
    bindings: ["r2"],
    accountSubdomain: "example",
    dryRun: true,
  });
  assert.equal(plan.ok, true);
  assert.equal(plan.deployed, false);
  assert.equal(plan.dryRun, true);
  assert.equal(plan.cellUrl, HTTPS + "cell.example.workers.dev");
  assert.equal(plan.plan.method, "PUT");
  assert.ok(plan.plan.endpoint.endsWith("/client/v4/accounts/acct/workers/scripts/cell"));
  assert.equal(plan.plan.metadata.main_module, "worker.mjs");
  assert.equal(JSON.stringify(plan.config).toLowerCase().includes("container"), false);
  assert.ok(plan.cfConfigTs.includes('name: "cell"'));
  assert.ok(plan.cfConfigTs.includes('SPORE_R2: bindings.r2({ bucket: "cell-r2" })'));
  assert.equal(/container/i.test(plan.cfConfigTs), false);
  assert.deepEqual(plan.cfCommands, buildCfDeployCommands("cell"));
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
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, "PUT");
  assert.equal(calls[0].init.headers.authorization, "Bearer secret-token");
  assert.ok(calls[0].init.body instanceof FormData);
  assert.ok(calls[0].init.body.get("metadata"));
  assert.ok(calls[0].init.body.get("worker.mjs"));
});

test("deployUserSporeCell surfaces api errors", async () => {
  const failed = await deployUserSporeCell({
    accountId: "acct",
    apiToken: "token",
    workerName: "cell",
    fetchImpl: async () =>
      new Response(JSON.stringify({ success: false, errors: [{ message: "worker name taken" }] }), { status: 409 }),
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.deployed, false);
  assert.equal(failed.error, "worker name taken");
});

test("sanitizeWorkerName normalizes unsafe worker names", () => {
  assert.equal(sanitizeWorkerName("  My Cell!!  "), "my-cell");
  assert.equal(sanitizeWorkerName(""), "");
  assert.equal(sanitizeWorkerName(null), "");
  assert.ok(sanitizeWorkerName("a".repeat(120)).length <= 54);
});

test("isValidCellUrl accepts workers.dev and custom https hosts", () => {
  assert.equal(isValidCellUrl(HTTPS + "my-cell.example.workers.dev"), true);
  assert.equal(isValidCellUrl(HTTPS + "cell.example.com"), true);
  assert.equal(isValidCellUrl(HTTPS + "cell.example.com" + "/"), true);
  assert.equal(isValidCellUrl("  " + HTTPS + "cell.example.com  "), true);
  assert.equal(isValidCellUrl(HTTPS + "a-b.c-d.example.dev"), true);
});

test("isValidCellUrl rejects insecure, local and credentialed urls", () => {
  const rejected = [
    HTTP + "my-cell.example.workers.dev",
    HTTP + "127.0.0.1:8787",
    HTTPS + "127.0.0.1",
    HTTPS + "127.0.0.1:8787",
    HTTPS + "10.0.0.5",
    HTTPS + "192.168.1.4",
    HTTPS + "172.16.9.9",
    HTTPS + "169.254.169.254",
    HTTPS + "localhost",
    HTTPS + "cell.localhost",
    HTTPS + "service.internal",
    HTTPS + "printer.local",
    HTTPS + "user:pass@cell.example.com",
    HTTPS + "user@cell.example.com",
    HTTPS + "cell.example.com/path",
    HTTPS + "cell.example.com?query=1",
    HTTPS + "cell",
    "ftp:" + SLASHES + "cell.example.com",
    "not a url",
    "",
    null,
    undefined,
    {},
  ];
  for (const candidate of rejected) {
    assert.equal(isValidCellUrl(candidate), false, `expected rejection for ${String(candidate)}`);
  }
});

test("proxyRequestToUserCell rewrites the origin and marks the thin proxy", async () => {
  const seen = [];
  const request = new Request(HTTPS + "spore.test/do/alpha/kv?k=1", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "session=abc" },
    body: JSON.stringify({ k: "1", v: "two" }),
  });

  const response = await proxyRequestToUserCell(
    request,
    HTTPS + "my-cell.example.workers.dev",
    { "x-spore-user": "a@b.co" },
    async (url, init) => {
      seen.push({ url, init });
      return new Response("ok", { status: 200 });
    },
  );

  assert.equal(response.status, 200);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, HTTPS + "my-cell.example.workers.dev/do/alpha/kv?k=1");
  assert.equal(seen[0].init.method, "POST");
  assert.equal(seen[0].init.headers.get("x-spore-control-plane"), "thin-proxy");
  assert.equal(seen[0].init.headers.get("x-forwarded-host"), "spore.test");
  assert.equal(seen[0].init.headers.get("x-spore-user"), "a@b.co");
  assert.equal(seen[0].init.headers.get("cookie"), null);
  assert.equal(seen[0].init.headers.get("host"), null);
  assert.ok(seen[0].init.body);
});

test("proxyRequestToUserCell refuses invalid cell urls", async () => {
  const request = new Request(HTTPS + "spore.test/health");
  await assert.rejects(() => proxyRequestToUserCell(request, HTTP + "127.0.0.1:8787"), TypeError);
  await assert.rejects(() => proxyRequestToUserCell(request, "nope"), TypeError);
});

test("CellRegistryStore round-trips cell records through sqlite", () => {
  const sql = sqlStorageMock();
  const store = new CellRegistryStore(sql, { now: () => "2026-01-01T00:00:00.000Z" });

  assert.equal(store.getCell("nobody@example.com"), null);
  assert.equal(store.getCell("not-an-email"), null);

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

  const loaded = store.getCell("user@example.com");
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
});

test("CellRegistryStore requires sql storage and an email on save", () => {
  assert.throws(() => new CellRegistryStore(null), TypeError);
  assert.throws(() => new CellRegistryStore({}), TypeError);
  const store = new CellRegistryStore(sqlStorageMock());
  assert.throws(() => store.saveCell("", {}), TypeError);
});
