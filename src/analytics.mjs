export const ANALYTICS_DATASET = "spore_events";

export const ANALYTICS_SCHEMA = {
  dataset: ANALYTICS_DATASET,
  binding: "ANALYTICS",
  indexes: ["event"],
  blobs: ["event", "target", "outcome", "actor", "detail"],
  doubles: ["durationMs", "bytes", "count"],
};

export const ANALYTICS_SAMPLE_SQL = `SELECT
  blob1 AS event,
  blob2 AS target,
  blob3 AS outcome,
  COUNT() AS events,
  ROUND(AVG(double1), 1) AS avg_ms
FROM ${ANALYTICS_DATASET}
WHERE timestamp >= NOW() - INTERVAL '24' HOUR
GROUP BY event, target, outcome
ORDER BY events DESC
LIMIT 50`;

const RECENT_MAX = 60;
const recentEvents = [];
const eventCounts = new Map();

function clipBlob(value, max = 128) {
  return String(value ?? "").trim().slice(0, max);
}

function safeDouble(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function recordSporeEvent(env, evt = {}) {
  const event = clipBlob(evt.event || "unknown", 64);
  const target = clipBlob(evt.target || "", 96);
  const outcome = clipBlob(evt.outcome || "ok", 32);
  const actor = clipBlob(evt.actor || "anon", 32);
  const detail = clipBlob(evt.detail || "", 128);
  const durationMs = safeDouble(evt.durationMs);
  const bytes = safeDouble(evt.bytes);
  const count = safeDouble(evt.count ?? 1);

  const cur = eventCounts.get(event) || { count: 0, totalMs: 0, errors: 0 };
  cur.count += 1;
  cur.totalMs += durationMs;
  if (outcome === "error" || outcome === "denied" || outcome === "blocked" || outcome === "rollback") {
    cur.errors += 1;
  }
  eventCounts.set(event, cur);

  recentEvents.push({
    ts: Date.now(),
    event,
    target,
    outcome,
    actor,
    detail,
    durationMs,
    bytes,
    count,
  });
  if (recentEvents.length > RECENT_MAX) {recentEvents.shift();}

  const binding = env?.ANALYTICS;
  if (!binding || typeof binding.writeDataPoint !== "function") {return false;}
  try {
    binding.writeDataPoint({
      indexes: [event.slice(0, 64)],
      blobs: [event, target, outcome, actor, detail],
      doubles: [durationMs, bytes, count],
    });
    return true;
  } catch {
    return false;
  }
}

export async function getAnalyticsSummary(env) {
  const enabled = Boolean(env?.ANALYTICS && typeof env.ANALYTICS.writeDataPoint === "function");
  const byEvent = {};
  for (const [k, v] of eventCounts.entries()) {
    byEvent[k] = {
      count: v.count,
      errors: v.errors,
      avgMs: v.count > 0 ? Math.round((v.totalMs / v.count) * 10) / 10 : 0,
    };
  }
  const summary = {
    ok: true,
    enabled,
    dataset: ANALYTICS_DATASET,
    schema: ANALYTICS_SCHEMA,
    sampleSql: ANALYTICS_SAMPLE_SQL,
    source: "isolate-ring",
    bindingMode: "isolate-ring",
    totals: {
      bufferedEvents: recentEvents.length,
      byEvent,
    },
    recent: recentEvents.slice(-20).reverse(),
    sqlRows: null,
  };

  if (typeof env?.ANALYTICS_SQL?.query === "function") {
    try {
      const out = await env.ANALYTICS_SQL.query(ANALYTICS_SAMPLE_SQL);
      const rows = Array.isArray(out) ? out : out?.data;
      if (Array.isArray(rows)) {
        summary.source = "analytics-engine-sql";
        summary.bindingMode = "cf-analytics-sql-binding";
        summary.sqlRows = rows;
        return summary;
      }
    } catch {}
  }

  const accountId = String(env?.CF_ACCOUNT_ID || "").trim();
  const apiToken = String(env?.CF_ANALYTICS_API_TOKEN || "").trim();
  if (accountId && apiToken) {
    try {
      const apiBase = "https:" + String.fromCharCode(47, 47) + "api.cloudflare.com/client/v4/accounts/";
      const res = await fetch(`${apiBase}${encodeURIComponent(accountId)}/analytics_engine/sql`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${apiToken}`,
          "content-type": "text/plain",
        },
        body: ANALYTICS_SAMPLE_SQL,
      });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json?.data)) {
          summary.source = "analytics-engine-sql";
          summary.sqlRows = json.data;
          summary.bindingMode = "rest-sql-api";
        }
      }
    } catch {}
  }

  return summary;
}

export const queryAnalyticsSummary = getAnalyticsSummary;
