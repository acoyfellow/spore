import { isValidAnonymousBoxName } from "./box-registry.mjs";

export const TRY_TTL_SECONDS = 3600;
export const TRY_BOX_PREFIX = "try-";
export const TRY_PREVIEW_OWNER = "anon";
export const TRY_MAX_BOX_NAME_LENGTH = 48;
export const TRY_RATE_WINDOW_MS = 60 * 1000;
export const TRY_RATE_MAX_PER_IP = 20;
export const TRY_TOKEN_PREFIX = "try1.";

export const TRY_CORS_HEADERS = Object.freeze({
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type",
  "cache-control": "no-store",
});

function bytesToBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(input) {
  const clean = String(input || "").trim();
  if (!clean || !/^[A-Za-z0-9_-]+$/.test(clean)) {return null;}
  const padded = clean.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (clean.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function timingSafeEqualBytes(a, b) {
  if (!a || !b || a.length !== b.length) {return false;}
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function signTryPayload(payloadB64, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode("try1:" + payloadB64));
  return new Uint8Array(sig);
}

export async function mintTryToken({ box = "", secret = "", ttlSeconds = TRY_TTL_SECONDS, nowMs = Date.now() } = {}) {
  const cleanBox = String(box || "").trim();
  const cleanSecret = String(secret || "").trim();
  if (!cleanBox.startsWith(TRY_BOX_PREFIX) || !cleanSecret) {return "";}
  const ttl = Math.max(60, Math.min(86400, Number(ttlSeconds) || TRY_TTL_SECONDS));
  const payloadBytes = new TextEncoder().encode(JSON.stringify({ box: cleanBox, exp: Math.floor(nowMs + ttl * 1000) }));
  const payloadB64 = bytesToBase64Url(payloadBytes);
  const sigBytes = await signTryPayload(payloadB64, cleanSecret);
  return TRY_TOKEN_PREFIX + payloadB64 + "." + bytesToBase64Url(sigBytes);
}

export async function verifyTryToken({ token = "", expectedBox = "", secret = "", nowMs = Date.now() } = {}) {
  const raw = String(token || "").trim();
  const cleanBox = String(expectedBox || "").trim();
  const cleanSecret = String(secret || "").trim();
  if (!raw.startsWith(TRY_TOKEN_PREFIX) || !cleanBox.startsWith(TRY_BOX_PREFIX) || !cleanSecret) {return false;}
  const rest = raw.slice(TRY_TOKEN_PREFIX.length);
  const dot = rest.indexOf(".");
  if (dot <= 0 || dot === rest.length - 1 || rest.indexOf(".", dot + 1) !== -1) {return false;}
  const payloadB64 = rest.slice(0, dot);
  const sigB64 = rest.slice(dot + 1);
  const payloadBytes = base64UrlToBytes(payloadB64);
  const providedSig = base64UrlToBytes(sigB64);
  if (!payloadBytes || !providedSig) {return false;}
  const expectedSig = await signTryPayload(payloadB64, cleanSecret);
  if (!timingSafeEqualBytes(providedSig, expectedSig)) {return false;}
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder().decode(payloadBytes));
  } catch {
    return false;
  }
  if (!parsed || typeof parsed !== "object") {return false;}
  if (String(parsed.box || "") !== cleanBox) {return false;}
  return Number.isFinite(Number(parsed.exp)) && Number(parsed.exp) > nowMs;
}

export function extractTryToken(request) {
  if (!request) {return "";}
  try {
    const parsed = new URL(request.url);
    const fromQuery = String(parsed.searchParams.get("try_token") || "").trim();
    if (fromQuery.startsWith(TRY_TOKEN_PREFIX)) {return fromQuery;}
  } catch {
    return "";
  }
  const auth = String(request.headers?.get?.("authorization") || "").trim();
  if (/^bearer\s+/i.test(auth)) {
    const bearer = auth.replace(/^bearer\s+/i, "").trim();
    if (bearer.startsWith(TRY_TOKEN_PREFIX)) {return bearer;}
  }
  return "";
}

export function randomTrySuffix(byteCount = 4) {
  const size = Math.max(2, Math.min(16, Number(byteCount) || 4));
  const buf = new Uint8Array(size);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function sanitizeTryBoxName(raw) {
  const cleaned = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .replace(/[._-]+$/, "");
  if (!cleaned) {return "";}
  const prefixed = cleaned.startsWith(TRY_BOX_PREFIX) ? cleaned : TRY_BOX_PREFIX + cleaned;
  const bounded = prefixed.slice(0, TRY_MAX_BOX_NAME_LENGTH).replace(/[._-]+$/, "");
  if (bounded.length < TRY_BOX_PREFIX.length + 2) {return "";}
  return isValidAnonymousBoxName(bounded) ? bounded : "";
}

export function buildTryBoxName(raw = "") {
  const requested = sanitizeTryBoxName(raw);
  if (requested) {return requested;}
  return TRY_BOX_PREFIX + randomTrySuffix();
}

export function buildTryUrls({ origin = "", box = "", tryToken = "" } = {}) {
  const base = String(origin || "").replace(/\/+$/, "");
  const cleanBox = String(box || "").trim();
  const encodedBox = encodeURIComponent(cleanBox);
  const tokenParam = tryToken ? "&try_token=" + encodeURIComponent(String(tryToken)) : "";
  return {
    mcpUrl: base + "/mcp?box=" + encodedBox + "&mode=compact" + tokenParam,
    previewUrl: base + "/apps/" + TRY_PREVIEW_OWNER + "/" + encodedBox + "/",
    claimUrl: base + "/auth/login?next=" + encodeURIComponent("/apps/" + TRY_PREVIEW_OWNER + "/" + cleanBox + "/"),
    execUrl: base + "/api/exec?box=" + encodedBox + tokenParam,
  };
}

export function buildTryPayload({ origin = "", box = "", ttlSeconds = TRY_TTL_SECONDS, tryToken = "" } = {}) {
  return {
    ok: true,
    box,
    ttlSeconds,
    ...(tryToken ? { tryToken } : {}),
    ...buildTryUrls({ origin, box, tryToken }),
  };
}

export function buildTrySeedHtml({ box = "try", origin = "" } = {}) {
  const safeBox = String(box || "try").replace(/[^a-zA-Z0-9._-]+/g, "");
  const base = String(origin || "").replace(/\/+$/, "");
  const execUrl = base + "/api/exec?box=" + safeBox;
  const filesUrl = base + "/api/files/index.html?box=" + safeBox;
  return [
    "<!doctype html>",
    "<html lang=\"en\">",
    "<head>",
    "<meta charset=\"utf-8\">",
    "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">",
    "<title>" + safeBox + " · ephemeral spore</title>",
    "<style>",
    ":root { color-scheme: light dark; }",
    "body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: ui-sans-serif, system-ui, sans-serif; background: #070b08; color: #e8f5ec; }",
    "main { padding: 32px; max-width: 640px; }",
    "p.eyebrow { letter-spacing: 0.14em; text-transform: uppercase; font-size: 12px; color: #4ade80; }",
    "h1 { font-size: 40px; margin: 8px 0 16px; }",
    "code, pre { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 13px; }",
    "pre { padding: 12px; border: 1px solid #1f2a22; border-radius: 8px; overflow-x: auto; background: #0b120d; }",
    "</style>",
    "</head>",
    "<body>",
    "<main>",
    "<p class=\"eyebrow\">ephemeral spore · lives for 1 hour</p>",
    "<h1>" + safeBox + "</h1>",
    "<p>This page live-reloads. Write <code>/workspace/index.html</code> over MCP or PUT it to the files API and the browser refreshes itself.</p>",
    "<pre>curl -sS -X PUT '" + filesUrl + "' --data-binary '&lt;h1&gt;hello&lt;/h1&gt;'</pre>",
    "<pre>" + execUrl + "</pre>",
    "</main>",
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

export function createTryRateLimiter({
  windowMs = TRY_RATE_WINDOW_MS,
  maxPerIp = TRY_RATE_MAX_PER_IP,
  now = () => Date.now(),
} = {}) {
  const windowLength = Math.max(1000, Number(windowMs) || TRY_RATE_WINDOW_MS);
  const limit = Math.max(1, Number(maxPerIp) || TRY_RATE_MAX_PER_IP);
  const hits = new Map();
  return {
    consume(rawIp) {
      const key = String(rawIp || "unknown").trim().toLowerCase().slice(0, 128) || "unknown";
      const currentMs = now();
      const recent = (hits.get(key) || []).filter((ts) => ts > currentMs - windowLength);
      if (recent.length >= limit) {
        hits.set(key, recent);
        const retryAfterMs = Math.max(1000, recent[0] + windowLength - currentMs);
        return { allowed: false, limit, remaining: 0, retryAfterSec: Math.ceil(retryAfterMs / 1000) };
      }
      recent.push(currentMs);
      hits.set(key, recent);
      return { allowed: true, limit, remaining: Math.max(0, limit - recent.length), retryAfterSec: 0 };
    },
    reset() {
      hits.clear();
    },
  };
}
