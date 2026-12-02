const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /\.local$/i,
  /\.internal$/i,
  /^127\./,
  /^10\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^0\./,
  /^\[?::1\]?$/,
  /^\[?fc/i,
  /^\[?fd/i,
  /^\[?fe80:/i,
];

export function isBlockedNetworkHost(hostname) {
  const clean = String(hostname || "").trim().toLowerCase();
  if (!clean) return true;
  return PRIVATE_HOST_PATTERNS.some((rx) => rx.test(clean));
}

export function hostMatchesAllowlist(hostname, allowlist) {
  const clean = String(hostname || "").trim().toLowerCase();
  if (!clean || !Array.isArray(allowlist) || allowlist.length === 0) return false;
  for (const raw of allowlist) {
    const rule = String(raw || "").trim().toLowerCase();
    if (!rule) continue;
    if (rule === clean) return true;
    if (rule.startsWith("*.") && clean.endsWith(rule.slice(1)) && clean.length > rule.length - 1) {
      return true;
    }
  }
  return false;
}

function stripSchemePrefix(value) {
  if (value.startsWith("https:")) return value.slice(6).replace(/^\/+/, "");
  if (value.startsWith("http:")) return value.slice(5).replace(/^\/+/, "");
  return value;
}

export function normalizeAllowlist(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const raw of list) {
    const item = stripSchemePrefix(String(raw || "").trim().toLowerCase())
      .replace(/\/.*$/, "");
    if (!item || item === "*" || item === "*.*") continue;
    if (isBlockedNetworkHost(item.replace(/^\*\./, ""))) continue;
    if (!out.includes(item)) out.push(item);
  }
  return out.slice(0, 32);
}

export class NetProxyStore {
  constructor(sql = null) {
    this.sql = sql;
    this.memPolicy = {
      enabled: false,
      allow: [],
      recordReplay: true,
      replayOnly: false,
      secrets: {},
    };
    this.memLog = [];
    this.memCache = new Map();
    if (this.sql) {
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS net_policy (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          json TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS net_cache (
          cache_key TEXT PRIMARY KEY,
          json TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS net_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          json TEXT NOT NULL
        );
      `);
    }
  }

  getPolicyRaw() {
    if (!this.sql) return structuredClone(this.memPolicy);
    const rows = this.sql.exec("SELECT json FROM net_policy WHERE id = 1").toArray();
    if (!rows.length) return structuredClone(this.memPolicy);
    try {
      return { ...structuredClone(this.memPolicy), ...JSON.parse(rows[0].json) };
    } catch {
      return structuredClone(this.memPolicy);
    }
  }

  getPublicPolicy() {
    const p = this.getPolicyRaw();
    return {
      enabled: Boolean(p.enabled),
      allow: Array.isArray(p.allow) ? p.allow : [],
      recordReplay: p.recordReplay !== false,
      replayOnly: Boolean(p.replayOnly),
      injectedSecretHosts: Object.keys(p.secrets || {}).sort(),
    };
  }

  setPolicy(patch = {}) {
    const cur = this.getPolicyRaw();
    const next = {
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : cur.enabled,
      allow: patch.allow !== undefined ? normalizeAllowlist(patch.allow) : cur.allow,
      recordReplay: patch.recordReplay !== undefined ? Boolean(patch.recordReplay) : cur.recordReplay,
      replayOnly: patch.replayOnly !== undefined ? Boolean(patch.replayOnly) : cur.replayOnly,
      secrets: { ...(cur.secrets || {}) },
    };
    if (Array.isArray(patch.addAllow)) {
      next.allow = normalizeAllowlist([...next.allow, ...patch.addAllow]);
      if (next.allow.length > 0 && patch.enabled === undefined) next.enabled = true;
    }
    if (patch.secrets && typeof patch.secrets === "object") {
      for (const [host, cfg] of Object.entries(patch.secrets)) {
        const cleanHost = String(host || "").trim().toLowerCase();
        if (!cleanHost) continue;
        if (cfg === null) {
          delete next.secrets[cleanHost];
        } else if (typeof cfg === "string") {
          next.secrets[cleanHost] = { header: "authorization", value: cfg };
        } else if (cfg && typeof cfg.value === "string") {
          next.secrets[cleanHost] = {
            header: String(cfg.header || "authorization").toLowerCase(),
            value: cfg.value,
          };
        }
      }
    }
    if (this.sql) {
      this.sql.exec(
        "INSERT INTO net_policy (id, json) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json",
        JSON.stringify(next)
      );
    } else {
      this.memPolicy = next;
    }
    return this.getPublicPolicy();
  }

  appendLog(entry) {
    if (this.sql) {
      this.sql.exec("INSERT INTO net_log (json) VALUES (?)", JSON.stringify(entry));
      this.sql.exec(
        "DELETE FROM net_log WHERE id NOT IN (SELECT id FROM net_log ORDER BY id DESC LIMIT 40)"
      );
    } else {
      this.memLog.push(entry);
      if (this.memLog.length > 40) this.memLog.shift();
    }
  }

  getLog() {
    if (!this.sql) return this.memLog.slice();
    return this.sql
      .exec("SELECT json FROM net_log ORDER BY id ASC")
      .toArray()
      .map((r) => {
        try {
          return JSON.parse(r.json);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  }

  getCached(key) {
    if (!this.sql) return this.memCache.get(key) || null;
    const rows = this.sql.exec("SELECT json FROM net_cache WHERE cache_key = ?", key).toArray();
    if (!rows.length) return null;
    try {
      return JSON.parse(rows[0].json);
    } catch {
      return null;
    }
  }

  putCached(key, value) {
    if (!this.sql) {
      this.memCache.set(key, value);
      return;
    }
    this.sql.exec(
      "INSERT INTO net_cache (cache_key, json) VALUES (?, ?) ON CONFLICT(cache_key) DO UPDATE SET json = excluded.json",
      key,
      JSON.stringify(value)
    );
  }

  clear() {
    if (this.sql) {
      this.sql.exec("DELETE FROM net_policy; DELETE FROM net_cache; DELETE FROM net_log;");
    } else {
      this.memPolicy = { enabled: false, allow: [], recordReplay: true, replayOnly: false, secrets: {} };
      this.memLog = [];
      this.memCache.clear();
    }
  }

  async proxyFetch({ url, method = "GET", headers = {}, body = null, tainted = false, useReplay = false, fetchImpl = fetch }) {
    const t0 = Date.now();
    const policy = this.getPolicyRaw();
    let parsed;
    try {
      parsed = new URL(String(url || ""));
    } catch {
      return { ok: false, allowed: false, code: "INVALID_URL", status: 400, error: "Invalid URL" };
    }
    if (parsed.protocol !== "https:") {
      return {
        ok: false,
        allowed: false,
        code: "HTTPS_REQUIRED",
        status: 403,
        host: parsed.hostname,
        error: "Only https:// URLs are permitted through the capability proxy",
      };
    }
    const host = parsed.hostname.toLowerCase();
    const cleanMethod = String(method || "GET").toUpperCase();
    if (!["GET", "HEAD", "POST"].includes(cleanMethod)) {
      return {
        ok: false,
        allowed: false,
        code: "METHOD_NOT_ALLOWED",
        status: 405,
        host,
        error: `Method ${cleanMethod} is not enabled`,
      };
    }
    if (isBlockedNetworkHost(host)) {
      const entry = { ts: Date.now(), method: cleanMethod, url: parsed.toString(), host, allowed: false, code: "PRIVATE_HOST_BLOCKED" };
      this.appendLog(entry);
      return { ok: false, allowed: false, code: "PRIVATE_HOST_BLOCKED", status: 403, host, error: `Blocked private/local host: ${host}` };
    }
    if (tainted) {
      const entry = { ts: Date.now(), method: cleanMethod, url: parsed.toString(), host, allowed: false, code: "TAINT_CUTOFF" };
      this.appendLog(entry);
      return {
        ok: false,
        allowed: false,
        code: "TAINT_CUTOFF",
        status: 403,
        host,
        error: "kw_warden taint active: outbound network cut off after sensitive file access",
      };
    }
    if (!policy.enabled || !hostMatchesAllowlist(host, policy.allow)) {
      const entry = { ts: Date.now(), method: cleanMethod, url: parsed.toString(), host, allowed: false, code: "HOST_NOT_ALLOWED" };
      this.appendLog(entry);
      return {
        ok: false,
        allowed: false,
        code: "HOST_NOT_ALLOWED",
        status: 403,
        host,
        allow: policy.allow,
        error: `Outbound host "${host}" denied by default. Allowlist it via POST /api/net/policy first.`,
      };
    }

    const cacheKey = `${cleanMethod}:${parsed.toString()}`;
    if ((useReplay || policy.replayOnly) && cleanMethod === "GET") {
      const hit = this.getCached(cacheKey);
      if (hit) {
        const entry = {
          ts: Date.now(),
          method: cleanMethod,
          url: parsed.toString(),
          host,
          allowed: true,
          status: hit.status,
          replayed: true,
          durationMs: Date.now() - t0,
        };
        this.appendLog(entry);
        return {
          ok: true,
          allowed: true,
          replayed: true,
          host,
          status: hit.status,
          contentType: hit.contentType,
          secretInjected: Boolean(hit.secretInjected),
          body: hit.body,
          bytes: hit.body.length,
          durationMs: Date.now() - t0,
        };
      }
      if (policy.replayOnly) {
        return {
          ok: false,
          allowed: false,
          code: "REPLAY_MISS",
          status: 404,
          host,
          error: "Replay-only mode enabled and no recorded response exists for this URL",
        };
      }
    }

    const outHeaders = new Headers();
    outHeaders.set("user-agent", "spore-capability-proxy/1.0");
    outHeaders.set("accept", "application/json, text/plain;q=0.9, */*;q=0.5");
    if (headers && typeof headers === "object") {
      for (const [k, v] of Object.entries(headers)) {
        const lower = k.toLowerCase();
        if (lower === "host" || lower === "authorization" || lower === "cookie") continue;
        outHeaders.set(k, String(v));
      }
    }

    const hostSecret = policy.secrets?.[host];
    let secretInjected = false;
    if (hostSecret && typeof hostSecret.value === "string") {
      outHeaders.set(hostSecret.header || "authorization", hostSecret.value);
      secretInjected = true;
    }

    const res = await fetchImpl(parsed.toString(), {
      method: cleanMethod,
      headers: outHeaders,
      body: cleanMethod === "POST" && body != null ? String(body) : undefined,
      redirect: "manual",
    });

    const rawText = await res.text();
    const trimmed = rawText.length > 65536 ? rawText.slice(0, 65536) : rawText;
    const contentType = res.headers.get("content-type") || "text/plain";
    const durationMs = Date.now() - t0;

    if (policy.recordReplay !== false && cleanMethod === "GET" && res.status >= 200 && res.status < 400) {
      this.putCached(cacheKey, {
        status: res.status,
        contentType,
        secretInjected,
        body: trimmed,
        recordedAt: Date.now(),
      });
    }

    this.appendLog({
      ts: Date.now(),
      method: cleanMethod,
      url: parsed.toString(),
      host,
      allowed: true,
      status: res.status,
      replayed: false,
      secretInjected,
      bytes: trimmed.length,
      durationMs,
    });

    return {
      ok: res.status >= 200 && res.status < 400,
      allowed: true,
      replayed: false,
      host,
      status: res.status,
      contentType,
      secretInjected,
      body: trimmed,
      bytes: trimmed.length,
      durationMs,
    };
  }
}
