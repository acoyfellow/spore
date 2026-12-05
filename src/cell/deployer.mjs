export const COMPATIBILITY_DATE = "2026-11-01";
export const WORKER_MODULE_NAME = "worker.mjs";
export const CELL_WORKER_PREFIX = "spore-cell";
export const CF_CLI_VERSION = "1.0.0-beta.20";
export const CF_CONFIG_VERSION = "0.27.0";

const SLASHES = String.fromCharCode(47, 47);
const HTTPS = "https:" + SLASHES;
const API_ORIGIN = HTTPS + "api.cloudflare.com";
const BASE_SCOPES = ["user-details.read", "account:read", "workers_scripts:write"];

export const CELL_BINDING_CATALOG = [
  {
    id: "durable_objects",
    label: "Durable Objects",
    desc: "SQLite-backed LinuxBox cell state, always provisioned for every cell",
    scope: "workers_scripts:write",
    core: true,
    defaultEnabled: true,
  },
  {
    id: "r2",
    label: "R2",
    desc: "Object storage for cell binaries, snapshots and lazy-loaded images",
    scope: "workers_r2:write",
    core: false,
    defaultEnabled: true,
  },
  {
    id: "analytics_engine",
    label: "Analytics Engine",
    desc: "Append-only event dataset for cell telemetry",
    scope: "account_analytics:write",
    core: false,
    defaultEnabled: true,
  },
  {
    id: "ai",
    label: "Workers AI",
    desc: "Serverless inference from inside the cell worker",
    scope: "workers_ai:write",
    core: false,
    defaultEnabled: true,
  },
  {
    id: "worker_loaders",
    label: "Worker Loaders",
    desc: "Dynamic isolate loading for user-supplied modules",
    scope: "workers_scripts:write",
    core: false,
    defaultEnabled: false,
  },
  {
    id: "workflows",
    label: "Workflows",
    desc: "Durable multi-step jobs triggered by the cell",
    scope: "workflows:write",
    core: false,
    defaultEnabled: false,
  },
  {
    id: "vectorize",
    label: "Vectorize",
    desc: "Vector index for retrieval over cell documents",
    scope: "vectorize:write",
    core: false,
    defaultEnabled: false,
  },
  {
    id: "queues",
    label: "Queues",
    desc: "Producer and consumer queue for deferred cell work",
    scope: "queues:write",
    core: false,
    defaultEnabled: false,
  },
  {
    id: "browser_rendering",
    label: "Browser Rendering",
    desc: "Headless browser sessions driven by the cell",
    scope: "browser_rendering:write",
    core: false,
    defaultEnabled: false,
  },
  {
    id: "pipelines",
    label: "Pipelines",
    desc: "Stream ingestion pipeline for cell output",
    scope: "pipelines:write",
    core: false,
    defaultEnabled: false,
  },
  {
    id: "email_routing",
    label: "Email Routing",
    desc: "Outbound email delivery from the cell",
    scope: "email_routing:write",
    core: false,
    defaultEnabled: false,
  },
  {
    id: "ai_gateway",
    label: "AI Gateway",
    desc: "Gateway-routed model calls with caching and logs",
    scope: "ai_gateway:write",
    core: false,
    defaultEnabled: false,
  },
  {
    id: "kv",
    label: "KV",
    desc: "Low-latency key/value namespace for cell config",
    scope: "workers_kv_storage:write",
    core: false,
    defaultEnabled: false,
  },
  {
    id: "agent_memory",
    label: "Agent Memory",
    desc: "Typed long-term agent recall with namespaces, summaries and TTLs",
    scope: "agent_memory:write",
    core: false,
    defaultEnabled: false,
  },
  {
    id: "artifacts",
    label: "Artifacts",
    desc: "Versioned file artifacts the cell writes and serves without a bucket",
    scope: "artifacts:write",
    core: false,
    defaultEnabled: false,
  },
  {
    id: "analytics_sql",
    label: "Analytics SQL",
    desc: "Direct SQL over your Analytics Engine datasets from inside the cell",
    scope: "account_analytics:write",
    core: false,
    defaultEnabled: false,
  },
  {
    id: "ai_search",
    label: "AI Search",
    desc: "Managed retrieval index with chunking, embeddings and reranking",
    scope: "ai_search:write",
    core: false,
    defaultEnabled: false,
  },
  {
    id: "dispatch_namespace",
    label: "Dispatch Namespace",
    desc: "Spawn per-user workers from the cell into your own dispatch namespace",
    scope: "workers_scripts:write",
    core: false,
    defaultEnabled: false,
  },
];

const CATALOG_BY_ID = new Map(CELL_BINDING_CATALOG.map((entry) => [entry.id, entry]));

export const WORKER_SOURCE = [
  "export class LinuxBox {",
  "  constructor(ctx, env) {",
  "    this.ctx = ctx;",
  "    this.env = env;",
  "    this.sql = ctx.storage.sql;",
  '    this.sql.exec("CREATE TABLE IF NOT EXISTS cell_kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)");',
  "  }",
  "",
  "  async fetch(request) {",
  "    const url = new URL(request.url);",
  '    if (url.pathname === "/health") {',
  '      return Response.json({ ok: true, zeroContainers: true, service: "spore-cell" });',
  "    }",
  '    if (url.pathname === "/kv" && request.method === "POST") {',
  "      const body = await request.json();",
  '      this.sql.exec("INSERT OR REPLACE INTO cell_kv (k, v) VALUES (?, ?)", String(body.k), JSON.stringify(body.v));',
  "      return Response.json({ ok: true, k: String(body.k) });",
  "    }",
  '    if (url.pathname === "/kv") {',
  '      const key = url.searchParams.get("k") || "";',
  '      const rows = [...this.sql.exec("SELECT v FROM cell_kv WHERE k = ?", key)];',
  "      return Response.json({",
  "        ok: true,",
  "        k: key,",
  "        found: rows.length > 0,",
  "        v: rows.length > 0 ? JSON.parse(rows[0].v) : null,",
  "      });",
  "    }",
  '    return new Response("spore-cell", { status: 200, headers: { "content-type": "text/plain" } });',
  "  }",
  "}",
  "",
  "export class SporeWorkflow {",
  "  constructor(ctx, env) {",
  "    this.ctx = ctx;",
  "    this.env = env;",
  "  }",
  "",
  "  async run(event) {",
  "    return { ok: true, event };",
  "  }",
  "}",
  "",
  "export default {",
  "  async fetch(request, env) {",
  "    const url = new URL(request.url);",
  '    if (url.pathname.startsWith("/do/")) {',
  '      const name = url.pathname.slice(4) || "default";',
  "      const id = env.LINUX_BOX.idFromName(name);",
  "      return env.LINUX_BOX.get(id).fetch(request);",
  "    }",
  "    return Response.json({ ok: true, service: \"spore-cell\", zeroContainers: true });",
  "  },",
  "",
  "  async queue(batch) {",
  "    return { ok: true, messages: batch.messages.length };",
  "  },",
  "};",
  "",
].join("\n");

export function sanitizeWorkerName(raw) {
  const cleaned = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 54);
  return cleaned;
}

export function normalizeBindingIds(ids) {
  if (!Array.isArray(ids)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of ids) {
    const id = String(raw || "").trim().toLowerCase();
    if (!id || seen.has(id) || !CATALOG_BY_ID.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function defaultBindingIds() {
  return CELL_BINDING_CATALOG.filter((entry) => entry.defaultEnabled).map((entry) => entry.id);
}

export function buildProgressiveScopeString(enabledBindingIds) {
  const scopes = [];
  const seen = new Set();
  const push = (value) => {
    const scope = String(value || "").trim();
    if (!scope || seen.has(scope)) return;
    seen.add(scope);
    scopes.push(scope);
  };
  for (const scope of BASE_SCOPES) push(scope);
  for (const id of normalizeBindingIds(enabledBindingIds)) push(CATALOG_BY_ID.get(id).scope);
  return scopes.join(" ");
}

function applyBinding(config, id, workerName) {
  switch (id) {
    case "r2":
      config.r2_buckets = [{ binding: "SPORE_R2", bucket_name: `${workerName}-r2` }];
      break;
    case "analytics_engine":
      config.analytics_engine_datasets = [{ binding: "SPORE_ANALYTICS", dataset: `${workerName}_events` }];
      break;
    case "ai":
      config.ai = { binding: "SPORE_AI" };
      break;
    case "worker_loaders":
      config.worker_loaders = [{ binding: "SPORE_LOADER" }];
      break;
    case "workflows":
      config.workflows = [{ binding: "SPORE_WORKFLOW", name: `${workerName}-workflow`, class_name: "SporeWorkflow" }];
      break;
    case "vectorize":
      config.vectorize = [{ binding: "SPORE_VECTORIZE", index_name: `${workerName}-vectors` }];
      break;
    case "queues":
      config.queues = {
        producers: [{ binding: "SPORE_QUEUE", queue: `${workerName}-queue` }],
        consumers: [{ queue: `${workerName}-queue` }],
      };
      break;
    case "browser_rendering":
      config.browser = { binding: "SPORE_BROWSER" };
      break;
    case "pipelines":
      config.pipelines = [{ binding: "SPORE_PIPELINE", pipeline: `${workerName}-pipeline` }];
      break;
    case "email_routing":
      config.send_email = [{ name: "SPORE_EMAIL" }];
      break;
    case "ai_gateway": {
      const gateway = { id: `${workerName}-gateway` };
      config.ai = config.ai ? { ...config.ai, gateway } : { binding: "SPORE_AI", gateway };
      break;
    }
    case "kv":
      config.kv_namespaces = [{ binding: "SPORE_KV", title: `${workerName}-kv` }];
      break;
    default:
      break;
  }
}

export function buildCellWranglerConfig({ workerName, bindings } = {}) {
  const name = sanitizeWorkerName(workerName) || CELL_WORKER_PREFIX;
  const enabled = normalizeBindingIds(bindings);
  const config = {
    name,
    main: WORKER_MODULE_NAME,
    compatibility_date: COMPATIBILITY_DATE,
    compatibility_flags: ["nodejs_compat"],
    workers_dev: true,
    observability: { enabled: true },
    durable_objects: { bindings: [{ name: "LINUX_BOX", class_name: "LinuxBox" }] },
    migrations: [{ tag: "v1", new_sqlite_classes: ["LinuxBox"] }],
    vars: { SPORE_ENABLED_BINDINGS: enabled.join(",") },
  };
  for (const id of enabled) applyBinding(config, id, name);
  return config;
}

function buildCfBindingPairs(enabled, workerName) {
  const pairs = [];
  const seen = new Set();
  const push = (key, expression) => {
    if (seen.has(key)) return;
    seen.add(key);
    pairs.push([key, expression]);
  };
  for (const id of enabled) {
    switch (id) {
      case "r2":
        push("SPORE_R2", `bindings.r2({ bucket: "${workerName}-r2" })`);
        break;
      case "analytics_engine":
        push("SPORE_ANALYTICS", `bindings.analyticsEngineDataset({ dataset: "${workerName}_events" })`);
        break;
      case "ai":
      case "ai_gateway":
        push(
          "SPORE_AI",
          enabled.includes("ai_gateway") ? `bindings.ai({ gateway: "${workerName}-gateway" })` : "bindings.ai()",
        );
        break;
      case "worker_loaders":
        push("SPORE_LOADER", "bindings.workerLoader()");
        break;
      case "vectorize":
        push("SPORE_VECTORIZE", `bindings.vectorize({ index: "${workerName}-vectors" })`);
        break;
      case "browser_rendering":
        push("SPORE_BROWSER", "bindings.browser()");
        break;
      case "email_routing":
        push("SPORE_EMAIL", `bindings.sendEmail({ name: "${workerName}-email" })`);
        break;
      case "kv":
        push("SPORE_KV", `bindings.kv({ title: "${workerName}-kv" })`);
        break;
      case "agent_memory":
        push("AGENT_MEMORY", `bindings.agentMemory({ name: "${workerName}-memory" })`);
        break;
      case "artifacts":
        push("ARTIFACTS", `bindings.artifacts({ name: "${workerName}-artifacts" })`);
        break;
      case "analytics_sql":
        push("ANALYTICS_SQL", "bindings.analytics()");
        break;
      case "ai_search":
        push("AI_SEARCH", `bindings.aiSearch({ name: "${workerName}-search" })`);
        break;
      case "dispatch_namespace":
        push("SPORE_DISPATCH", `bindings.dispatchNamespace({ namespace: "${workerName}-dispatch" })`);
        break;
      default:
        break;
    }
  }
  return pairs;
}

export function buildCellCfConfigTs({ workerName, bindings } = {}) {
  const name = sanitizeWorkerName(workerName) || CELL_WORKER_PREFIX;
  const enabled = normalizeBindingIds(bindings);
  const pairs = buildCfBindingPairs(enabled, name);
  const exportLines = ['      LinuxBox: exports.durableObject({ storage: "sqlite" }),'];
  if (enabled.includes("workflows")) {
    exportLines.push(`      SporeWorkflow: exports.workflow({ name: "${name}-workflow" }),`);
  }
  const lines = [
    'import { bindings, defineConfig, exports } from "cf/config";',
    'import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };',
    "",
    "export default defineConfig({",
    "  worker: {",
    `    name: "${name}",`,
    "    entrypoint,",
    `    compatibilityDate: "${COMPATIBILITY_DATE}",`,
    '    compatibilityFlags: ["nodejs_compat"],',
    "    workersDev: true,",
    "    observability: { enabled: true },",
    "    env: {",
  ];
  for (const [key, expression] of pairs) lines.push(`      ${key}: ${expression},`);
  lines.push("    },");
  lines.push("    exports: {", ...exportLines, "    },");
  if (enabled.includes("queues")) {
    lines.push(
      "    triggers: {",
      "      queue: {",
      `        consumers: [{ queue: "${name}-queue" }],`,
      "      },",
      "    },",
    );
  }
  lines.push("  },", "});", "");
  return lines.join("\n");
}

export function buildCfDeployCommands(workerName) {
  const name = sanitizeWorkerName(workerName) || CELL_WORKER_PREFIX;
  const cf = `npx cf@${CF_CLI_VERSION}`;
  return {
    init: `${cf} init ${name}`,
    deploy: `${cf} deploy`,
    preview: `${cf} previews deploy`,
    secretNote:
      "Set secrets with `npx wrangler secret put <NAME>` so the value is read from stdin and never lands in shell history, argv or CI logs.",
  };
}

function trimTrailingSlashes(value) {
  let out = String(value || "").trim();
  while (out.endsWith("/")) out = out.slice(0, -1);
  return out;
}

export function buildCellManifest({ user, cellRecord, origin, enabledBindingIds } = {}) {
  const enabled = Array.isArray(enabledBindingIds) ? normalizeBindingIds(enabledBindingIds) : defaultBindingIds();
  const progressiveScopes = buildProgressiveScopeString(enabled);
  const base = trimTrailingSlashes(origin);
  const oauthPath = `/oauth/start?scope=${encodeURIComponent(progressiveScopes)}`;
  const workerName = sanitizeWorkerName(cellRecord?.workerName) || CELL_WORKER_PREFIX;
  return {
    ok: true,
    zeroContainers: true,
    architecture: "thin-control-plane-user-owned-cell",
    bindings: CELL_BINDING_CATALOG,
    userCell: cellRecord || null,
    user: user || null,
    enabledBindingIds: enabled,
    cfCliVersion: CF_CLI_VERSION,
    cfConfigVersion: CF_CONFIG_VERSION,
    wranglerConfig: buildCellWranglerConfig({ workerName, bindings: enabled }),
    cfConfigTs: buildCellCfConfigTs({ workerName, bindings: enabled }),
    cfCommands: buildCfDeployCommands(workerName),
    oauthStartUrl: base ? base + oauthPath : oauthPath,
    progressiveScopes,
  };
}

function buildCellUrl(workerName, accountSubdomain) {
  const subdomain = sanitizeWorkerName(accountSubdomain);
  if (subdomain) return `${HTTPS}${workerName}.${subdomain}.workers.dev`;
  return `${HTTPS}${workerName}.workers.dev`;
}

function buildScriptMetadata({ workerName, bindings }) {
  return {
    main_module: WORKER_MODULE_NAME,
    compatibility_date: COMPATIBILITY_DATE,
    compatibility_flags: ["nodejs_compat"],
    bindings: [
      { type: "durable_object_namespace", name: "LINUX_BOX", class_name: "LinuxBox" },
      { type: "plain_text", name: "SPORE_CELL_NAME", text: workerName },
      { type: "plain_text", name: "SPORE_ENABLED_BINDINGS", text: bindings.join(",") },
    ],
    migrations: { new_tag: "v1", new_sqlite_classes: ["LinuxBox"] },
  };
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function describeApiError(response, payload) {
  const errors = Array.isArray(payload?.errors) ? payload.errors : [];
  const detail = errors
    .map((entry) => String(entry?.message || entry?.code || "").trim())
    .filter(Boolean)
    .join("; ");
  if (detail) return detail;
  if (payload?.success === false) return "cloudflare api rejected the upload";
  return `cloudflare api responded with status ${response?.status ?? 0}`;
}

export async function deployUserSporeCell(options = {}) {
  const {
    accountId,
    apiToken,
    workerName,
    bindings = [],
    accountSubdomain = "",
    dryRun = false,
    fetchImpl = fetch,
  } = options;
  const account = String(accountId || "").trim();
  const token = String(apiToken || "").trim();
  const name = sanitizeWorkerName(workerName);
  const enabled = normalizeBindingIds(bindings);
  const config = name ? buildCellWranglerConfig({ workerName: name, bindings: enabled }) : null;
  const cfConfigTs = name ? buildCellCfConfigTs({ workerName: name, bindings: enabled }) : "";
  const cfCommands = buildCfDeployCommands(name);
  const base = {
    ok: false,
    deployed: false,
    dryRun: Boolean(dryRun),
    workerName: name,
    cellUrl: null,
    config,
    cfConfigTs,
    cfCommands,
    error: null,
  };
  if (!account) return { ...base, error: "accountId is required" };
  if (!token) return { ...base, error: "apiToken is required" };
  if (!name) return { ...base, error: "workerName is required" };

  const cellUrl = buildCellUrl(name, accountSubdomain);
  const metadata = buildScriptMetadata({ workerName: name, bindings: enabled });
  const endpoint = `${API_ORIGIN}/client/v4/accounts/${encodeURIComponent(account)}/workers/scripts/${encodeURIComponent(name)}`;

  if (dryRun) {
    return {
      ...base,
      ok: true,
      cellUrl,
      plan: {
        method: "PUT",
        endpoint,
        mainModule: WORKER_MODULE_NAME,
        metadata,
        enabledBindings: enabled,
        workerSourceBytes: WORKER_SOURCE.length,
      },
    };
  }

  try {
    const form = new FormData();
    form.set("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }), "metadata.json");
    form.set(
      WORKER_MODULE_NAME,
      new Blob([WORKER_SOURCE], { type: "application/javascript+module" }),
      WORKER_MODULE_NAME,
    );
    const response = await fetchImpl(endpoint, {
      method: "PUT",
      headers: { authorization: `Bearer ${token}` },
      body: form,
    });
    const payload = await readJson(response);
    if (!response.ok || payload?.success === false) {
      return { ...base, cellUrl: null, error: describeApiError(response, payload) };
    }
    return { ...base, ok: true, deployed: true, cellUrl, result: payload?.result ?? null };
  } catch (error) {
    return { ...base, error: error?.message || String(error) };
  }
}

const CELL_SCHEMA = [
  "CREATE TABLE IF NOT EXISTS spore_cells (",
  "  email TEXT PRIMARY KEY,",
  "  account_id TEXT NOT NULL,",
  "  worker_name TEXT NOT NULL,",
  "  cell_url TEXT NOT NULL,",
  "  bindings_json TEXT NOT NULL,",
  "  updated_at TEXT NOT NULL",
  ")",
].join("\n");

const SELECT_CELL =
  "SELECT email, account_id, worker_name, cell_url, bindings_json, updated_at FROM spore_cells WHERE email = ?";
const UPSERT_CELL =
  "INSERT OR REPLACE INTO spore_cells (email, account_id, worker_name, cell_url, bindings_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)";
const DELETE_CELL = "DELETE FROM spore_cells WHERE email = ?";

function normalizeEmail(raw) {
  const email = String(raw || "").trim().toLowerCase();
  if (!email || !email.includes("@")) return "";
  return email;
}

function parseBindings(raw) {
  if (Array.isArray(raw)) return raw.filter((item) => typeof item === "string");
  try {
    const parsed = JSON.parse(String(raw || "[]"));
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function rowToCell(row) {
  if (!row) return null;
  return {
    email: String(row.email),
    accountId: String(row.account_id),
    workerName: String(row.worker_name),
    cellUrl: String(row.cell_url),
    bindings: parseBindings(row.bindings_json),
    updatedAt: String(row.updated_at),
  };
}

export class CellRegistryStore {
  constructor(sql, options = {}) {
    if (!sql || typeof sql.exec !== "function") throw new TypeError("CellRegistryStore needs ctx.storage.sql");
    this.sql = sql;
    this.now = options.now ?? (() => new Date().toISOString());
    this.sql.exec(CELL_SCHEMA);
  }

  getCell(email) {
    const key = normalizeEmail(email);
    if (!key) return null;
    const rows = [...this.sql.exec(SELECT_CELL, key)];
    return rowToCell(rows[0]);
  }

  saveCell(email, record = {}) {
    const key = normalizeEmail(email);
    if (!key) throw new TypeError("saveCell needs an email");
    const accountId = String(record.accountId ?? record.account_id ?? "").trim();
    const workerName = sanitizeWorkerName(record.workerName ?? record.worker_name);
    const cellUrl = String(record.cellUrl ?? record.cell_url ?? "").trim();
    const bindings = parseBindings(record.bindings ?? record.bindings_json);
    const updatedAt = String(record.updatedAt ?? record.updated_at ?? this.now());
    this.sql.exec(UPSERT_CELL, key, accountId, workerName, cellUrl, JSON.stringify(bindings), updatedAt);
    return this.getCell(key);
  }

  deleteCell(email) {
    const key = normalizeEmail(email);
    if (!key) return false;
    this.sql.exec(DELETE_CELL, key);
    return true;
  }
}
