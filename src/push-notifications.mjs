const ENC = new TextEncoder();

export const PUSH_EVENT_TYPES = Object.freeze(["verdict", "merge_ready", "push", "deploy", "revoked"]);

function toBase64Url(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  for (let i = 0; i < arr.length; i += 1) {
    bin += String.fromCharCode(arr[i]);
  }
  return btoa(bin).split("+").join("-").split(String.fromCharCode(47)).join("_").replace(/=+$/, "");
}

function fromBase64Url(str) {
  const slash = String.fromCharCode(47);
  const clean = String(str || "").split("-").join("+").split("_").join(slash);
  const pad = clean.length % 4 === 0 ? "" : "=".repeat(4 - (clean.length % 4));
  const bin = atob(clean + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function randomId(prefix) {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return `${prefix}_${toBase64Url(bytes)}`;
}

export function normalizePushEvents(raw) {
  if (!Array.isArray(raw) || raw.length === 0) {
    return [...PUSH_EVENT_TYPES];
  }
  const out = [];
  for (const item of raw) {
    const clean = String(item || "").trim().toLowerCase();
    if (PUSH_EVENT_TYPES.includes(clean) && !out.includes(clean)) {
      out.push(clean);
    }
  }
  return out.length > 0 ? out : [...PUSH_EVENT_TYPES];
}

export function isValidPushEndpoint(raw) {
  const str = String(raw || "").trim();
  if (!str || str.length > 2048) {return false;}
  try {
    const u = new URL(str);
    if (u.protocol !== "https:") {return false;}
    const host = u.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function generateVapidKeyPair() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const xBytes = fromBase64Url(publicJwk.x);
  const yBytes = fromBase64Url(publicJwk.y);
  const uncompressed = new Uint8Array(65);
  uncompressed[0] = 0x04;
  uncompressed.set(xBytes, 1);
  uncompressed.set(yBytes, 33);
  return {
    publicKey: toBase64Url(uncompressed),
    privateJwk,
  };
}

export async function createVapidAuthorization({
  endpoint,
  subject = "mailto:notifications@spore.customer0.dev",
  publicKey,
  privateJwk,
  nowSec = Math.floor(Date.now() / 1000),
}) {
  const url = new URL(endpoint);
  const headerB64 = toBase64Url(ENC.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claimsB64 = toBase64Url(
    ENC.encode(
      JSON.stringify({
        aud: url.origin,
        exp: nowSec + 12 * 3600,
        sub: subject,
      })
    )
  );
  const signingInput = `${headerB64}.${claimsB64}`;
  const privateKey = await crypto.subtle.importKey(
    "jwk",
    privateJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, ENC.encode(signingInput));
  const jwt = `${signingInput}.${toBase64Url(new Uint8Array(sigBuf))}`;
  return {
    jwt,
    authorization: `vapid t=${jwt}, k=${publicKey}`,
  };
}

function parseJsonSafe(raw, fallback) {
  try {
    return JSON.parse(String(raw || ""));
  } catch {
    return fallback;
  }
}

function serializeSubRow(row) {
  if (!row) {return null;}
  return {
    id: String(row.id ?? ""),
    box: String(row.box ?? ""),
    ownerEmail: String(row.owner_email ?? row.ownerEmail ?? ""),
    endpoint: String(row.endpoint ?? ""),
    keys: {
      p256dh: String(row.p256dh ?? row.keys?.p256dh ?? ""),
      auth: String(row.auth ?? row.keys?.auth ?? ""),
    },
    events: typeof row.events_json === "string" ? parseJsonSafe(row.events_json, [...PUSH_EVENT_TYPES]) : row.events || [...PUSH_EVENT_TYPES],
    createdAt: String(row.created_at ?? row.createdAt ?? ""),
    updatedAt: String(row.updated_at ?? row.updatedAt ?? ""),
  };
}

export class PushSubscriptionStore {
  constructor(sql = null) {
    this.sql = sql;
    this.vapidMem = null;
    this.subsMem = new Map();
    this.deliveriesMem = [];
    if (this.sql) {
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS push_vapid_keys (
          id TEXT PRIMARY KEY,
          public_key TEXT NOT NULL,
          private_jwk TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS push_subscriptions (
          id TEXT PRIMARY KEY,
          box TEXT NOT NULL,
          owner_email TEXT NOT NULL,
          endpoint TEXT NOT NULL,
          p256dh TEXT NOT NULL DEFAULT '',
          auth TEXT NOT NULL DEFAULT '',
          events_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(box, endpoint)
        );
        CREATE TABLE IF NOT EXISTS push_deliveries (
          id TEXT PRIMARY KEY,
          box TEXT NOT NULL,
          event_type TEXT NOT NULL,
          endpoint TEXT NOT NULL,
          title TEXT NOT NULL,
          body TEXT NOT NULL,
          url TEXT NOT NULL,
          status INTEGER NOT NULL,
          ok INTEGER NOT NULL,
          created_at TEXT NOT NULL
        );
      `);
    }
  }

  async ensureVapidKeys(env = {}) {
    const envPub = String(env?.SPORE_VAPID_PUBLIC_KEY || "").trim();
    const envPrivRaw = String(env?.SPORE_VAPID_PRIVATE_JWK || "").trim();
    if (envPub && envPrivRaw) {
      const parsed = parseJsonSafe(envPrivRaw, null);
      if (parsed && parsed.kty === "EC") {
        return { publicKey: envPub, privateJwk: parsed };
      }
    }
    if (this.sql) {
      const row = this.sql.exec("SELECT public_key, private_jwk FROM push_vapid_keys WHERE id = 'default'").toArray()[0];
      if (row) {
        return { publicKey: String(row.public_key), privateJwk: parseJsonSafe(row.private_jwk, null) };
      }
      const generated = await generateVapidKeyPair();
      this.sql.exec(
        "INSERT INTO push_vapid_keys (id, public_key, private_jwk, created_at) VALUES ('default', ?, ?, ?)",
        generated.publicKey,
        JSON.stringify(generated.privateJwk),
        new Date().toISOString()
      );
      return generated;
    }
    if (!this.vapidMem) {
      this.vapidMem = await generateVapidKeyPair();
    }
    return this.vapidMem;
  }

  subscribe({ box, ownerEmail, endpoint, keys = {}, events = PUSH_EVENT_TYPES, nowMs = Date.now() } = {}) {
    const cleanBox = String(box || "").trim().toLowerCase();
    const cleanOwner = String(ownerEmail || "").trim().toLowerCase();
    const cleanEndpoint = String(endpoint || "").trim();
    if (!cleanBox) {
      return { ok: false, status: 400, code: "INVALID_BOX", error: "box is required." };
    }
    if (!cleanOwner || !cleanOwner.includes("@")) {
      return { ok: false, status: 401, code: "AUTH_REQUIRED", error: "Sign in to subscribe to repo notifications." };
    }
    if (!isValidPushEndpoint(cleanEndpoint)) {
      return { ok: false, status: 400, code: "INVALID_PUSH_ENDPOINT", error: "Push endpoint must be a valid public HTTPS URL." };
    }
    const cleanEvents = normalizePushEvents(events);
    const p256dh = String(keys?.p256dh || "").trim().slice(0, 256);
    const auth = String(keys?.auth || "").trim().slice(0, 256);
    const nowIso = new Date(nowMs).toISOString();
    const id = randomId("sub");
    if (this.sql) {
      const existing = this.sql
        .exec("SELECT id, created_at FROM push_subscriptions WHERE box = ? AND endpoint = ?", cleanBox, cleanEndpoint)
        .toArray()[0];
      if (existing) {
        this.sql.exec(
          "UPDATE push_subscriptions SET owner_email = ?, p256dh = ?, auth = ?, events_json = ?, updated_at = ? WHERE id = ?",
          cleanOwner,
          p256dh,
          auth,
          JSON.stringify(cleanEvents),
          nowIso,
          existing.id
        );
        return {
          ok: true,
          status: 200,
          subscription: {
            id: String(existing.id),
            box: cleanBox,
            ownerEmail: cleanOwner,
            endpoint: cleanEndpoint,
            keys: { p256dh, auth },
            events: cleanEvents,
            createdAt: String(existing.created_at),
            updatedAt: nowIso,
          },
        };
      }
      this.sql.exec(
        `INSERT INTO push_subscriptions (id, box, owner_email, endpoint, p256dh, auth, events_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        cleanBox,
        cleanOwner,
        cleanEndpoint,
        p256dh,
        auth,
        JSON.stringify(cleanEvents),
        nowIso,
        nowIso
      );
      return {
        ok: true,
        status: 201,
        subscription: {
          id,
          box: cleanBox,
          ownerEmail: cleanOwner,
          endpoint: cleanEndpoint,
          keys: { p256dh, auth },
          events: cleanEvents,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      };
    }
    const key = `${cleanBox}::${cleanEndpoint}`;
    const prev = this.subsMem.get(key);
    const record = {
      id: prev?.id || id,
      box: cleanBox,
      ownerEmail: cleanOwner,
      endpoint: cleanEndpoint,
      keys: { p256dh, auth },
      events: cleanEvents,
      createdAt: prev?.createdAt || nowIso,
      updatedAt: nowIso,
    };
    this.subsMem.set(key, record);
    return { ok: true, status: prev ? 200 : 201, subscription: record };
  }

  unsubscribe({ box, ownerEmail = "", endpoint = "" } = {}) {
    const cleanBox = String(box || "").trim().toLowerCase();
    const cleanOwner = String(ownerEmail || "").trim().toLowerCase();
    const cleanEndpoint = String(endpoint || "").trim();
    if (!cleanBox) {
      return { ok: false, status: 400, code: "INVALID_BOX", error: "box is required." };
    }
    if (this.sql) {
      if (cleanEndpoint) {
        this.sql.exec(
          "DELETE FROM push_subscriptions WHERE box = ? AND endpoint = ? AND (? = '' OR owner_email = ?)",
          cleanBox,
          cleanEndpoint,
          cleanOwner,
          cleanOwner
        );
      } else if (cleanOwner) {
        this.sql.exec("DELETE FROM push_subscriptions WHERE box = ? AND owner_email = ?", cleanBox, cleanOwner);
      }
      return { ok: true, status: 200, box: cleanBox };
    }
    for (const [k, sub] of [...this.subsMem.entries()]) {
      if (sub.box !== cleanBox) {continue;}
      if (cleanEndpoint && sub.endpoint !== cleanEndpoint) {continue;}
      if (cleanOwner && sub.ownerEmail !== cleanOwner) {continue;}
      this.subsMem.delete(k);
    }
    return { ok: true, status: 200, box: cleanBox };
  }

  listSubscriptions({ box = "", ownerEmail = "" } = {}) {
    const cleanBox = String(box || "").trim().toLowerCase();
    const cleanOwner = String(ownerEmail || "").trim().toLowerCase();
    if (this.sql) {
      let rows;
      if (cleanBox && cleanOwner) {
        rows = this.sql
          .exec("SELECT * FROM push_subscriptions WHERE box = ? AND owner_email = ? ORDER BY updated_at DESC", cleanBox, cleanOwner)
          .toArray();
      } else if (cleanBox) {
        rows = this.sql
          .exec("SELECT * FROM push_subscriptions WHERE box = ? ORDER BY updated_at DESC", cleanBox)
          .toArray();
      } else if (cleanOwner) {
        rows = this.sql
          .exec("SELECT * FROM push_subscriptions WHERE owner_email = ? ORDER BY updated_at DESC", cleanOwner)
          .toArray();
      } else {
        rows = this.sql.exec("SELECT * FROM push_subscriptions ORDER BY updated_at DESC LIMIT 200").toArray();
      }
      return rows.map(serializeSubRow);
    }
    return [...this.subsMem.values()]
      .filter((s) => (!cleanBox || s.box === cleanBox) && (!cleanOwner || s.ownerEmail === cleanOwner))
      .map(serializeSubRow);
  }

  recordDelivery({ box, eventType, endpoint, title, body, url, status, ok, nowMs = Date.now() }) {
    const entry = {
      id: randomId("dlv"),
      box: String(box || "").trim().toLowerCase(),
      eventType: String(eventType || ""),
      endpoint: String(endpoint || ""),
      title: String(title || "").slice(0, 140),
      body: String(body || "").slice(0, 300),
      url: String(url || "/").slice(0, 300),
      status: Number(status || 0),
      ok: Boolean(ok),
      createdAt: new Date(nowMs).toISOString(),
    };
    if (this.sql) {
      this.sql.exec(
        `INSERT INTO push_deliveries (id, box, event_type, endpoint, title, body, url, status, ok, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        entry.id,
        entry.box,
        entry.eventType,
        entry.endpoint,
        entry.title,
        entry.body,
        entry.url,
        entry.status,
        entry.ok ? 1 : 0,
        entry.createdAt
      );
    } else {
      this.deliveriesMem.unshift(entry);
      if (this.deliveriesMem.length > 200) {this.deliveriesMem.length = 200;}
    }
    return entry;
  }

  listDeliveries({ box = "", limit = 20 } = {}) {
    const cleanBox = String(box || "").trim().toLowerCase();
    const cap = Math.max(1, Math.min(100, Number(limit) || 20));
    if (this.sql) {
      const rows = cleanBox
        ? this.sql
            .exec("SELECT * FROM push_deliveries WHERE box = ? ORDER BY created_at DESC LIMIT ?", cleanBox, cap)
            .toArray()
        : this.sql.exec("SELECT * FROM push_deliveries ORDER BY created_at DESC LIMIT ?", cap).toArray();
      return rows.map((r) => ({
        id: String(r.id),
        box: String(r.box),
        eventType: String(r.event_type),
        endpoint: String(r.endpoint),
        title: String(r.title),
        body: String(r.body),
        url: String(r.url),
        status: Number(r.status),
        ok: Boolean(r.ok),
        createdAt: String(r.created_at),
      }));
    }
    return this.deliveriesMem.filter((d) => !cleanBox || d.box === cleanBox).slice(0, cap);
  }
}

export async function dispatchRepoPush({
  store,
  env = {},
  box,
  eventType,
  title,
  body,
  url = "/",
  tag = "",
  recipientAllowed = () => true,
  fetchImpl = fetch,
  subject = "mailto:notifications@spore.customer0.dev",
  nowMs = Date.now(),
}) {
  const cleanBox = String(box || "").trim().toLowerCase();
  const cleanEvent = String(eventType || "").trim().toLowerCase();
  if (!store || !cleanBox || !PUSH_EVENT_TYPES.includes(cleanEvent)) {
    return { ok: true, sent: 0, deliveries: [] };
  }
  const subs = store.listSubscriptions({ box: cleanBox }).filter((s) => s.events.includes(cleanEvent) && recipientAllowed(s.ownerEmail));
  if (subs.length === 0) {
    return { ok: true, sent: 0, deliveries: [] };
  }
  const vapid = await store.ensureVapidKeys(env);
  const payload = JSON.stringify({
    title: String(title || `Spore · ${cleanBox}`),
    body: String(body || ""),
    url: String(url || "/"),
    tag: String(tag || `spore:${cleanBox}:${cleanEvent}`),
    box: cleanBox,
    eventType: cleanEvent,
    icon: "/icon-192.png",
  });
  const deliveries = [];
  for (const sub of subs) {
    let status;
    let ok;
    try {
      const vapidAuth = await createVapidAuthorization({
        endpoint: sub.endpoint,
        subject,
        publicKey: vapid.publicKey,
        privateJwk: vapid.privateJwk,
        nowSec: Math.floor(nowMs / 1000),
      });
      const res = await fetchImpl(sub.endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ttl: "3600",
          urgency: cleanEvent === "merge_ready" || cleanEvent === "revoked" ? "high" : "normal",
          authorization: vapidAuth.authorization,
        },
        body: payload,
      });
      status = res.status;
      ok = res.ok;
      if (status === 404 || status === 410) {
        store.unsubscribe({ box: cleanBox, endpoint: sub.endpoint });
      }
    } catch {
      deliveries.push(
        store.recordDelivery({
          box: cleanBox,
          eventType: cleanEvent,
          endpoint: sub.endpoint,
          title: String(title || `Spore · ${cleanBox}`),
          body: String(body || ""),
          url: String(url || "/"),
          status: 0,
          ok: false,
          nowMs,
        })
      );
      continue;
    }
    deliveries.push(
      store.recordDelivery({
        box: cleanBox,
        eventType: cleanEvent,
        endpoint: sub.endpoint,
        title: String(title || `Spore · ${cleanBox}`),
        body: String(body || ""),
        url: String(url || "/"),
        status,
        ok,
        nowMs,
      })
    );
  }
  return {
    ok: true,
    sent: deliveries.filter((d) => d.ok).length,
    attempted: deliveries.length,
    deliveries,
  };
}
