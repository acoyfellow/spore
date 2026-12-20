import { isValidAnonymousBoxName } from "./box-registry.mjs";

export const TRY_TTL_SECONDS = 3600;
export const TRY_BOX_PREFIX = "try-";
export const TRY_PREVIEW_OWNER = "anon";
export const TRY_MAX_BOX_NAME_LENGTH = 48;
export const TRY_RATE_WINDOW_MS = 60 * 1000;
export const TRY_RATE_MAX_PER_IP = 20;

export const TRY_CORS_HEADERS = Object.freeze({
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type",
  "cache-control": "no-store",
});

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

export function buildTryUrls({ origin = "", box = "" } = {}) {
  const base = String(origin || "").replace(/\/+$/, "");
  const cleanBox = String(box || "").trim();
  const encodedBox = encodeURIComponent(cleanBox);
  return {
    mcpUrl: base + "/mcp?box=" + encodedBox + "&mode=compact",
    previewUrl: base + "/apps/" + TRY_PREVIEW_OWNER + "/" + encodedBox + "/",
    claimUrl: base + "/auth/login?next=" + encodeURIComponent("/apps/" + TRY_PREVIEW_OWNER + "/" + cleanBox + "/"),
    execUrl: base + "/api/exec?box=" + encodedBox,
  };
}

export function buildTryPayload({ origin = "", box = "", ttlSeconds = TRY_TTL_SECONDS } = {}) {
  return {
    ok: true,
    box,
    ttlSeconds,
    ...buildTryUrls({ origin, box }),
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
