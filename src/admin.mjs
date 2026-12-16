import { getAnalyticsSummary, ANALYTICS_DATASET } from "./analytics.mjs";
import { checkSporeAuth, isLoopbackRequest } from "./auth.mjs";
import { DEFAULT_BIN_NAMES } from "./bin-lazy-fs.mjs";
import { SPORE_RUNTIMES } from "./runtimes.mjs";

const HTTPS_PREFIX = "https:" + String.fromCharCode(47, 47);

export const ADMIN_SQL_QUERIES = Object.freeze([
  {
    id: "events-24h",
    label: "Events by type & outcome (24h)",
    sql: `SELECT blob1 AS event, blob2 AS target, blob3 AS outcome, COUNT() AS events, ROUND(AVG(double1), 1) AS avg_ms\nFROM ${ANALYTICS_DATASET}\nWHERE timestamp >= NOW() - INTERVAL '24' HOUR\nGROUP BY event, target, outcome\nORDER BY events DESC\nLIMIT 50`,
  },
  {
    id: "hourly-7d",
    label: "Hourly request volume (7d)",
    sql: `SELECT intDiv(toUInt32(timestamp), 3600) * 3600 AS bucket_ts, COUNT() AS events, SUM(double2) AS total_bytes\nFROM ${ANALYTICS_DATASET}\nWHERE timestamp >= NOW() - INTERVAL '7' DAY\nGROUP BY bucket_ts\nORDER BY bucket_ts DESC\nLIMIT 168`,
  },
  {
    id: "errors-24h",
    label: "Errors, blocks & denials (24h)",
    sql: `SELECT blob1 AS event, blob2 AS target, blob3 AS outcome, blob5 AS detail, COUNT() AS hits\nFROM ${ANALYTICS_DATASET}\nWHERE timestamp >= NOW() - INTERVAL '24' HOUR\n  AND blob3 IN ('error', 'denied', 'blocked', 'rollback')\nGROUP BY event, target, outcome, detail\nORDER BY hits DESC\nLIMIT 50`,
  },
]);

export function checkAdminAccess({ request, identity, env }) {
  if (identity?.authenticated && identity?.user?.isAdmin) {
    return {
      allow: true,
      mode: "admin-session",
      actor: String(identity.user.email || identity.user.sub || "admin"),
    };
  }
  const hasAuthToken = Boolean(env && typeof env.SPORE_AUTH_TOKEN === "string" && env.SPORE_AUTH_TOKEN.trim());
  if (hasAuthToken) {
    const tokenCheck = checkSporeAuth(request, env);
    if (tokenCheck.ok) {
      return { allow: true, mode: "bearer-token", actor: "api-token" };
    }
  }
  if (isLoopbackRequest(request)) {
    return {
      allow: true,
      mode: "dev-loopback",
      actor: String(identity?.user?.email || "localhost-dev"),
    };
  }
  if (!identity?.authenticated) {
    return {
      allow: false,
      status: 401,
      code: "AUTH_REQUIRED",
      error: "Sign in with an admin Cloudflare account to view /admin.",
    };
  }
  return {
    allow: false,
    status: 403,
    code: "ADMIN_REQUIRED",
    error: "Admin access required. Add your email to SPORE_ADMIN_EMAILS to unlock read-only usage analytics.",
  };
}

function safeSqlAll(sql, query) {
  if (!sql || typeof sql.exec !== "function") {return [];}
  try {
    return sql.exec(query).toArray();
  } catch {
    return [];
  }
}

function parseJsonArraySafe(raw) {
  if (Array.isArray(raw)) {return raw;}
  try {
    const parsed = JSON.parse(String(raw || "[]"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function readRegistryAdminSnapshot(services) {
  const sql = services?.sql || null;
  const boxRegistry = services?.boxRegistry || null;
  const boxes = boxRegistry && typeof boxRegistry.listAllBoxes === "function"
    ? boxRegistry.listAllBoxes()
    : [];

  const byImage = {};
  const ownerMap = new Map();
  let publicBoxes = 0;
  let privateBoxes = 0;
  let labBoxes = 0;
  let userBoxes = 0;
  let totalShares = 0;

  const boxRows = boxes.map((b) => {
    const img = String(b.image || "blank");
    byImage[img] = (byImage[img] || 0) + 1;
    if (b.visibility === "public") {publicBoxes += 1;} else {privateBoxes += 1;}
    if (b.isLab) {labBoxes += 1;} else {userBoxes += 1;}
    const shareCount = Array.isArray(b.sharedWith) ? b.sharedWith.length : 0;
    totalShares += shareCount;

    const ownerKey = String(b.ownerEmail || b.ownerSub || "unknown").toLowerCase();
    const cur = ownerMap.get(ownerKey) || {
      owner: ownerKey,
      boxCount: 0,
      publicCount: 0,
      privateCount: 0,
      labCount: 0,
      lastUpdatedAt: String(b.updatedAt || ""),
    };
    cur.boxCount += 1;
    if (b.visibility === "public") {cur.publicCount += 1;} else {cur.privateCount += 1;}
    if (b.isLab) {cur.labCount += 1;}
    if (String(b.updatedAt || "") > cur.lastUpdatedAt) {cur.lastUpdatedAt = String(b.updatedAt || "");}
    ownerMap.set(ownerKey, cur);

    return {
      id: b.id,
      name: b.name,
      ownerEmail: b.ownerEmail,
      image: img,
      visibility: b.visibility,
      isLab: Boolean(b.isLab),
      labTags: Array.isArray(b.labTags) ? b.labTags : [],
      sharedCount: shareCount,
      createdAt: b.createdAt,
      updatedAt: b.updatedAt,
    };
  });

  const owners = Array.from(ownerMap.values()).sort(
    (a, b) => b.boxCount - a.boxCount || b.lastUpdatedAt.localeCompare(a.lastUpdatedAt)
  );

  void services?.communityStore;
  void services?.cellRegistry;

  const profileRows = safeSqlAll(
    sql,
    "SELECT email, handle, display_name, website, cell_url, created_at, updated_at FROM profiles ORDER BY updated_at DESC LIMIT 200"
  ).map((r) => ({
    email: String(r.email || ""),
    handle: String(r.handle || ""),
    displayName: String(r.display_name || ""),
    website: String(r.website || ""),
    cellUrl: String(r.cell_url || ""),
    createdAt: String(r.created_at || ""),
    updatedAt: String(r.updated_at || ""),
  }));

  const starRows = safeSqlAll(
    sql,
    "SELECT box_name, COUNT(*) AS cnt FROM stars GROUP BY box_name ORDER BY cnt DESC LIMIT 50"
  );
  const forkRows = safeSqlAll(
    sql,
    "SELECT source_box, COUNT(*) AS cnt FROM forks GROUP BY source_box ORDER BY cnt DESC LIMIT 50"
  );
  const totalStarsRow = safeSqlAll(sql, "SELECT COUNT(*) AS cnt FROM stars")[0];
  const totalForksRow = safeSqlAll(sql, "SELECT COUNT(*) AS cnt FROM forks")[0];

  const cellRows = safeSqlAll(
    sql,
    "SELECT email, account_id, worker_name, cell_url, bindings_json, created_at, updated_at FROM spore_cells ORDER BY updated_at DESC LIMIT 200"
  ).map((r) => {
    const bindings = parseJsonArraySafe(r.bindings_json).map(String);
    return {
      email: String(r.email || ""),
      accountId: String(r.account_id || "").slice(0, 8),
      workerName: String(r.worker_name || ""),
      cellUrl: String(r.cell_url || ""),
      bindings,
      createdAt: String(r.created_at || ""),
      updatedAt: String(r.updated_at || ""),
    };
  });

  const cellBindingCounts = {};
  for (const c of cellRows) {
    for (const b of c.bindings) {
      cellBindingCounts[b] = (cellBindingCounts[b] || 0) + 1;
    }
  }

  return {
    ok: true,
    totals: {
      totalBoxes: boxRows.length,
      publicBoxes,
      privateBoxes,
      labBoxes,
      userBoxes,
      uniqueOwners: owners.length,
      totalShares,
      profiles: profileRows.length,
      stars: Number(totalStarsRow?.cnt || 0),
      forks: Number(totalForksRow?.cnt || 0),
      cells: cellRows.length,
    },
    byImage,
    owners: owners.slice(0, 100),
    boxes: boxRows.slice(0, 250).map(b=>({...b,ownerHandle:services?.communityStore?.getProfileByEmail?.(b.ownerEmail)?.handle || null})),
    community: {
      profiles: profileRows,
      topStarred: starRows.map((r) => ({ boxName: String(r.box_name || ""), stars: Number(r.cnt || 0) })),
      topForked: forkRows.map((r) => ({ boxName: String(r.source_box || ""), forks: Number(r.cnt || 0) })),
    },
    cells: {
      total: cellRows.length,
      byBinding: cellBindingCounts,
      items: cellRows,
    },
  };
}

export async function readR2StorageSnapshot(bucket, maxPages = 5) {
  if (!bucket || typeof bucket.list !== "function") {
    return {
      bound: false,
      totalObjects: 0,
      totalBytes: 0,
      truncated: false,
      prefixes: [],
      largest: [],
      newest: [],
    };
  }
  const prefixMap = new Map();
  const allObjects = [];
  let cursor;
  let truncated = false;
  let totalBytes = 0;

  for (let page = 0; page < maxPages; page += 1) {
    const res = await bucket.list({ limit: 200, ...(cursor ? { cursor } : {}) });
    const objs = Array.isArray(res?.objects) ? res.objects : [];
    for (const o of objs) {
      const key = String(o.key || "");
      const size = Number(o.size || 0);
      const uploaded = o.uploaded ? new Date(o.uploaded).toISOString() : "";
      totalBytes += size;
      const slash = key.indexOf("/");
      const prefix = slash > 0 ? key.slice(0, slash + 1) : "(root)";
      const cur = prefixMap.get(prefix) || { prefix, objects: 0, bytes: 0 };
      cur.objects += 1;
      cur.bytes += size;
      prefixMap.set(prefix, cur);
      allObjects.push({ key, size, uploaded });
    }
    if (res?.truncated && res?.cursor) {
      cursor = res.cursor;
      truncated = true;
    } else {
      truncated = false;
      break;
    }
  }

  const prefixes = Array.from(prefixMap.values()).sort((a, b) => b.bytes - a.bytes || b.objects - a.objects);
  const largest = [...allObjects].sort((a, b) => b.size - a.size).slice(0, 15);
  const newest = [...allObjects].sort((a, b) => b.uploaded.localeCompare(a.uploaded)).slice(0, 15);

  return {
    bound: true,
    totalObjects: allObjects.length,
    totalBytes,
    truncated,
    prefixes,
    largest,
    newest,
  };
}

export function inspectWorkerBindings(env) {
  const specs = [
    { name: "SPORE", kind: "Durable Object", bound: Boolean(env?.SPORE && typeof env.SPORE.idFromName === "function"), detail: "Linux 7.3 aarch64 + SQLite boxes" },
    { name: "SPORE_BINS", kind: "R2 Bucket", bound: Boolean(env?.SPORE_BINS && typeof env.SPORE_BINS.list === "function"), detail: "Lazy /opt/spore binaries, proofs & traces" },
    { name: "ANALYTICS", kind: "Analytics Engine", bound: Boolean(env?.ANALYTICS && typeof env.ANALYTICS.writeDataPoint === "function"), detail: `Dataset ${ANALYTICS_DATASET}` },
    { name: "LOADER", kind: "Worker Loader", bound: Boolean(env?.LOADER && typeof env.LOADER.get === "function"), detail: "Zero-egress V8 isolate sidecars & previews" },
    { name: "BROWSER", kind: "Browser Run", bound: Boolean(env?.BROWSER), detail: "Real headless Chromium CDP sessions" },
    { name: "AI", kind: "Workers AI", bound: Boolean(env?.AI && typeof env.AI.run === "function"), detail: "Hybrid /mnt/ai inference & embeddings" },
    { name: "ASSETS", kind: "Static Assets", bound: Boolean(env?.ASSETS && typeof env.ASSETS.fetch === "function"), detail: "Compiled effect/ui frontend bundle" },
    { name: "CF_VERSION_METADATA", kind: "Version Metadata", bound: Boolean(env?.CF_VERSION_METADATA?.id), detail: env?.CF_VERSION_METADATA?.id ? String(env.CF_VERSION_METADATA.id).slice(0, 12) : "local dev" },
  ];
  return specs;
}

async function fetchDoJson(env, doName, path) {
  if (!env?.SPORE || typeof env.SPORE.idFromName !== "function") {return null;}
  try {
    const stub = env.SPORE.get(env.SPORE.idFromName(doName));
    const res = await stub.fetch(new Request(`${HTTPS_PREFIX}spore.internal${path}`, { method: "GET" }));
    if (!res.ok) {return null;}
    return await res.json();
  } catch {
    return null;
  }
}

export async function buildAdminOverview({ request, identity, env, version = "dev-local", registryDoName = "__spore_registry__" }) {
  const access = checkAdminAccess({ request, identity, env });
  if (!access.allow) {
    return {
      ok: false,
      status: access.status,
      body: {
        ok: false,
        code: access.code,
        error: access.error,
        readOnly: true,
        authenticated: Boolean(identity?.authenticated),
        email: identity?.user?.email || null,
        loginUrl: "/auth/login?next=%2Fadmin",
      },
    };
  }

  const [registrySnap, storageSnap, analyticsSnap, arenaSnap, toolshedSnap] = await Promise.all([
    fetchDoJson(env, registryDoName, "/_registry/admin-snapshot"),
    readR2StorageSnapshot(env?.SPORE_BINS).catch(() => ({
      bound: Boolean(env?.SPORE_BINS),
      totalObjects: 0,
      totalBytes: 0,
      truncated: false,
      prefixes: [],
      largest: [],
      newest: [],
    })),
    getAnalyticsSummary(env).catch(() => ({
      ok: false,
      enabled: false,
      dataset: ANALYTICS_DATASET,
      source: "unavailable",
      totals: { bufferedEvents: 0, byEvent: {} },
      recent: [],
      sqlRows: null,
    })),
    fetchDoJson(env, "arena", "/arena/stats"),
    fetchDoJson(env, "default", "/toolshed/list"),
  ]);

  const adminEmailsConfigured = String(env?.SPORE_ADMIN_EMAILS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean).length;

  const bindings = inspectWorkerBindings(env);
  const boundCount = bindings.filter((b) => b.bound).length;

  return {
    ok: true,
    status: 200,
    body: {
      ok: true,
      readOnly: true,
      generatedAt: new Date().toISOString(),
      access: {
        mode: access.mode,
        actor: access.actor,
      },
      platform: {
        version: String(version || "dev-local"),
        cfVersionId: env?.CF_VERSION_METADATA?.id || null,
        cfVersionTag: env?.CF_VERSION_METADATA?.tag || null,
        zeroContainers: true,
        bindingsBound: boundCount,
        bindingsTotal: bindings.length,
        bindings,
        runtimes: SPORE_RUNTIMES.map((r) => ({ id: r.id, label: r.label, engine: r.engine, arch: r.arch })),
        lazyBinCount: DEFAULT_BIN_NAMES.length,
        config: {
          adminEmailsConfigured,
          oauthConfigured: Boolean(env?.CF_OAUTH_CLIENT_ID && env?.CF_OAUTH_CLIENT_SECRET),
          authTokenConfigured: Boolean(env?.SPORE_AUTH_TOKEN),
          analyticsSqlConfigured: Boolean(
            typeof env?.ANALYTICS_SQL?.query === "function" ||
            (env?.CF_ACCOUNT_ID && env?.CF_ANALYTICS_API_TOKEN)
          ),
        },
      },
      registry: registrySnap || {
        ok: false,
        totals: {
          totalBoxes: 0,
          publicBoxes: 0,
          privateBoxes: 0,
          labBoxes: 0,
          userBoxes: 0,
          uniqueOwners: 0,
          totalShares: 0,
          profiles: 0,
          stars: 0,
          forks: 0,
          cells: 0,
        },
        byImage: {},
        owners: [],
        boxes: [],
        community: { profiles: [], topStarred: [], topForked: [] },
        cells: { total: 0, byBinding: {}, items: [] },
      },
      storage: storageSnap,
      analytics: {
        ...analyticsSnap,
        queries: ADMIN_SQL_QUERIES,
      },
      arena: arenaSnap && arenaSnap.ok !== false
        ? {
            totalRuns: Number(arenaSnap.totalRuns ?? arenaSnap.total ?? 0),
            blocked: Number(arenaSnap.blocked ?? 0),
            escaped: Number(arenaSnap.escaped ?? 0),
            byChallenge: arenaSnap.byChallenge || {},
          }
        : { totalRuns: 0, blocked: 0, escaped: 0, byChallenge: {} },
      toolshed: {
        certifiedTools: Array.isArray(toolshedSnap?.tools) ? toolshedSnap.tools.length : 0,
        tools: Array.isArray(toolshedSnap?.tools) ? toolshedSnap.tools.slice(0, 30) : [],
      },
    },
  };
}
