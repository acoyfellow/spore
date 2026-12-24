const ENC = new TextEncoder();
const DEC = new TextDecoder();
const SESSION_COOKIE_NAME = "spore_session";
const SHARED_SESSION_COOKIE_NAME = "c0_session";
const OAUTH_TX_COOKIE_NAME = "spore_oauth_tx";
const SESSION_TTL_SEC = 60 * 60 * 24 * 7;
const OAUTH_TX_TTL_SEC = 60 * 10;

const jwksKeyCache = new Map();

function timingSafeEqualStr(a, b) {
  const ab = ENC.encode(String(a || ""));
  const bb = ENC.encode(String(b || ""));
  if (ab.length !== bb.length) {return false;}
  let diff = 0;
  for (let i = 0; i < ab.length; i += 1) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

function toBase64Url(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  for (let i = 0; i < arr.length; i += 1) {bin += String.fromCharCode(arr[i]);}
  return btoa(bin).split("+").join("-").split("/").join("_").replace(/=+$/, "");
}

function fromBase64Url(str) {
  const clean = String(str || "").replaceAll('-', "+").replaceAll('_', "/");
  const pad = clean.length % 4 === 0 ? "" : "=".repeat(4 - (clean.length % 4));
  const bin = atob(clean + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {out[i] = bin.charCodeAt(i);}
  return out;
}

const COOKIE_NAME_TOKEN_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

function trimAsciiOws(value) {
  let start = 0;
  let end = value.length;
  while (start < end && (value.charCodeAt(start) === 0x20 || value.charCodeAt(start) === 0x09)) {
    start += 1;
  }
  while (end > start && (value.charCodeAt(end - 1) === 0x20 || value.charCodeAt(end - 1) === 0x09)) {
    end -= 1;
  }
  return value.slice(start, end);
}

function hasControlChar(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {return true;}
  }
  return false;
}

function isSensitiveCookieName(name) {
  return (
    name === SESSION_COOKIE_NAME ||
    name === SHARED_SESSION_COOKIE_NAME ||
    name === OAUTH_TX_COOKIE_NAME ||
    name.startsWith("__Host-") ||
    name.startsWith("__Secure-")
  );
}

export function parseCookies(cookieHeader) {
  const map = new Map();
  const seen = new Set();
  const raw = String(cookieHeader || "");
  if (!raw) {return map;}
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) {continue;}
    const k = trimAsciiOws(part.slice(0, idx));
    const v = trimAsciiOws(part.slice(idx + 1));
    if (!k || !COOKIE_NAME_TOKEN_RE.test(k)) {continue;}
    if (hasControlChar(v)) {continue;}
    if (seen.has(k)) {
      if (isSensitiveCookieName(k)) {
        return new Map();
      }
      map.delete(k);
      continue;
    }
    seen.add(k);
    map.set(k, v);
  }
  return map;
}

export function isLoopbackRequest(request) {
  try {
    const h = new URL(request.url).hostname.toLowerCase();
    return h === "localhost" || h === "127.0.0.1" || h === "::1" || h.endsWith(".localhost");
  } catch {
    return false;
  }
}

export function normalizeSafeNext(rawNext) {
  const s = String(rawNext || "/").trim();
  if (!s.startsWith("/") || s.startsWith("//") || s.includes("\\")) {return "/";}
  return s;
}

export function isAdminEmail(email, env) {
  const normalized = String(email || "").trim().toLowerCase();
  if (!normalized) {return false;}
  const rawList = String(env?.SPORE_ADMIN_EMAILS || "");
  if (!rawList.trim()) {return false;}
  const allowed = rawList
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(normalized);
}

export function isPrivateMode(env) {
  const raw = String(env?.SPORE_PRIVATE_MODE || "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

function parseCsvLower(raw) {
  return String(raw || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function checkEmailAccessPolicy(email, env) {
  const normalized = String(email || "").trim().toLowerCase();
  const allowedEmails = parseCsvLower(env?.SPORE_ALLOWED_EMAILS);
  const allowedDomains = parseCsvLower(env?.SPORE_ALLOWED_DOMAINS).map((d) => d.replace(/^@+/, ""));
  if (allowedEmails.length === 0 && allowedDomains.length === 0) {
    return { allow: true, code: "OK" };
  }
  if (!normalized || !normalized.includes("@")) {
    return { allow: false, status: 403, code: "ACCESS_DENIED", error: "This private Spore cell requires an authorized account." };
  }
  if (isAdminEmail(normalized, env)) {
    return { allow: true, code: "ADMIN" };
  }
  if (allowedEmails.length > 0 && allowedEmails.includes(normalized)) {
    return { allow: true, code: "EMAIL_ALLOWLIST" };
  }
  const domain = normalized.slice(normalized.lastIndexOf("@") + 1);
  if (allowedDomains.length > 0 && allowedDomains.includes(domain)) {
    return { allow: true, code: "DOMAIN_ALLOWLIST" };
  }
  if (allowedDomains.length > 0 && allowedEmails.length === 0) {
    return {
      allow: false,
      status: 403,
      code: "ACCESS_DOMAIN_DENIED",
      error: `Access to this private Spore cell is restricted to authorized domains.`,
    };
  }
  return {
    allow: false,
    status: 403,
    code: "ACCESS_EMAIL_DENIED",
    error: "Your account is not on this private Spore cell's allowlist.",
  };
}

export async function ownerScopeHash(seed) {
  const normalized = String(seed || "").trim().toLowerCase();
  const digest = await crypto.subtle.digest("SHA-256", ENC.encode(normalized));
  const hex = Array.from(new Uint8Array(digest))
    .slice(0, 4)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `u-${hex}`;
}

export function extractBasicAuthToken(request) {
  const auth = request.headers.get("authorization") || "";
  if (!auth.toLowerCase().startsWith("basic ")) {return "";}
  try {
    const decoded = atob(auth.slice(6).trim());
    const colon = decoded.indexOf(":");
    if (colon < 0) {return decoded.trim();}
    const pass = decoded.slice(colon + 1).trim();
    const user = decoded.slice(0, colon).trim();
    return pass || user;
  } catch {
    return "";
  }
}

export function extractAuthToken(request) {
  const auth = request.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  const basic = extractBasicAuthToken(request);
  if (basic) {return basic;}
  const hdr = request.headers.get("x-spore-token");
  if (hdr) {return hdr.trim();}
  try {
    const u = new URL(request.url);
    const q = u.searchParams.get("token");
    if (q) {return q.trim();}
  } catch {}
  return "";
}

export function checkSporeAuth(request, env) {
  const expected = env && typeof env.SPORE_AUTH_TOKEN === "string" ? env.SPORE_AUTH_TOKEN.trim() : "";
  if (!expected) {return { ok: true, mode: "open" };}
  const provided = extractAuthToken(request);
  if (provided && timingSafeEqualStr(provided, expected)) {
    return { ok: true, mode: "token" };
  }
  return { ok: false, status: 401, mode: "token" };
}

export async function resolveScopedBoxName(rawBox, request, env) {
  const clean = String(rawBox || "default").trim() || "default";
  if (env && env.SPORE_ACCESS_SCOPE === "off") {return clean;}
  const email = (request?.headers?.get("cf-access-authenticated-user-email") || "").trim().toLowerCase();
  if (!email) {return clean;}
  const prefix = await ownerScopeHash(email);
  return `${prefix}--${clean}`;
}

export function resolveSessionSecret(env, request = null) {
  const explicit =
    String(env?.C0_SESSION_SECRET || "").trim() ||
    String(env?.SPORE_SESSION_SECRET || "").trim() ||
    String(env?.CF_OAUTH_CLIENT_SECRET || "").trim() ||
    String(env?.CLOUDFLARE_OAUTH_CLIENT_SECRET || "").trim() ||
    String(env?.SPORE_AUTH_TOKEN || "").trim();
  if (explicit) {return explicit;}
  if (request && isLoopbackRequest(request)) {
    return "spore-local-loopback-dev-session-secret";
  }
  return "";
}

async function importHmacKey(secret) {
  return crypto.subtle.importKey("raw", ENC.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

export async function signTokenPayload(payload, secret) {
  if (!secret) {throw new Error("Session secret is not configured");}
  const key = await importHmacKey(secret);
  const body = toBase64Url(ENC.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign("HMAC", key, ENC.encode(body));
  return `${body}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifyTokenPayload(token, secret, nowMs = Date.now()) {
  if (!token || !secret) {return null;}
  const parts = String(token).split(".");
  if (parts.length !== 2) {return null;}
  const [body, sigB64] = parts;
  if (!body || !sigB64) {return null;}
  try {
    const key = await importHmacKey(secret);
    const sigBytes = fromBase64Url(sigB64);
    const ok = await crypto.subtle.verify("HMAC", key, sigBytes, ENC.encode(body));
    if (!ok) {return null;}
    const parsed = JSON.parse(DEC.decode(fromBase64Url(body)));
    if (parsed && typeof parsed.exp === "number" && parsed.exp < nowMs) {return null;}
    return parsed;
  } catch {
    return null;
  }
}

export function buildCookieHeader(
  name,
  value,
  { maxAge, secure, httpOnly = true, sameSite = "Lax", path = "/", domain = "" }
) {
  const parts = [`${name}=${value}`, `Path=${path}`, `SameSite=${sameSite}`];
  if (domain) {parts.push(`Domain=${domain}`);}
  if (typeof maxAge === "number") {parts.push(`Max-Age=${maxAge}`);}
  if (httpOnly) {parts.push("HttpOnly");}
  if (secure) {parts.push("Secure");}
  return parts.join("; ");
}

function getOAuthConfig(env) {
  const c0AuthOrigin = String(env?.C0_AUTH_ORIGIN || "").trim().replace(/\/+$/, "");
  const clientId = String(env?.CF_OAUTH_CLIENT_ID || env?.CLOUDFLARE_OAUTH_CLIENT_ID || "").trim();
  const clientSecret = String(env?.CF_OAUTH_CLIENT_SECRET || env?.CLOUDFLARE_OAUTH_CLIENT_SECRET || "").trim();
  const authorizeUrl =
    String(env?.CF_OAUTH_AUTHORIZE_URL || env?.CLOUDFLARE_OAUTH_AUTHORIZE_URL || "").trim() ||
    "https://dash.cloudflare.com/oauth2/auth";
  const tokenUrl =
    String(env?.CF_OAUTH_TOKEN_URL || env?.CLOUDFLARE_OAUTH_TOKEN_URL || "").trim() ||
    "https://dash.cloudflare.com/oauth2/token";
  const userinfoUrl =
    String(env?.CF_OAUTH_USERINFO_URL || env?.CLOUDFLARE_OAUTH_USERINFO_URL || "").trim() ||
    "https://api.cloudflare.com/client/v4/user";
  const scope =
    String(env?.CF_OAUTH_SCOPE || env?.CLOUDFLARE_OAUTH_SCOPE || "").trim() || "user-details.read";
  const accessIss = String(env?.CF_ACCESS_ISS || "").trim().replace(/\/+$/, "");
  const accessAud = String(env?.CF_ACCESS_AUD || "").trim();
  const accessLoginUrl = String(env?.CF_ACCESS_LOGIN_URL || "").trim();
  return {
    c0AuthOrigin,
    clientId,
    clientSecret,
    authorizeUrl,
    tokenUrl,
    userinfoUrl,
    scope,
    oauthConfigured: Boolean(c0AuthOrigin || (clientId && clientSecret)),
    accessIss,
    accessAud,
    accessLoginUrl,
    accessConfigured: Boolean(accessIss && accessAud),
  };
}

async function fetchJwksKeys(iss) {
  const cached = jwksKeyCache.get(iss);
  if (cached && cached.expiresAt > Date.now()) {return cached.keys;}
  const res = await fetch(`${iss}/cdn-cgi/access/certs`);
  if (!res.ok) {return [];}
  const data = await res.json().catch(() => ({}));
  const keys = Array.isArray(data?.keys) ? data.keys : [];
  jwksKeyCache.set(iss, { keys, expiresAt: Date.now() + 10 * 60 * 1000 });
  return keys;
}

export async function verifyCloudflareAccessJwt(token, env) {
  const cfg = getOAuthConfig(env);
  if (!token || !cfg.accessConfigured) {return null;}
  const parts = String(token).split(".");
  if (parts.length !== 3) {return null;}
  try {
    const header = JSON.parse(DEC.decode(fromBase64Url(parts[0])));
    const payload = JSON.parse(DEC.decode(fromBase64Url(parts[1])));
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp === "number" && payload.exp < nowSec) {return null;}
    const issList = cfg.accessIss
      .split(",")
      .map((s) => s.trim().replace(/\/+$/, ""))
      .filter(Boolean);
    const tokenIss = String(payload.iss || "").replace(/\/+$/, "");
    if (!issList.includes(tokenIss)) {return null;}
    const audList = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!audList.includes(cfg.accessAud)) {return null;}
    const jwks = await fetchJwksKeys(tokenIss);
    const jwk = jwks.find((k) => !header.kid || k.kid === header.kid) || jwks[0];
    if (!jwk) {return null;}
    const key = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const data = ENC.encode(`${parts[0]}.${parts[1]}`);
    const sig = fromBase64Url(parts[2]);
    const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, sig, data);
    if (!valid) {return null;}
    const email = String(payload.email || "").trim().toLowerCase();
    const sub = String(payload.sub || email || "").trim();
    if (!sub) {return null;}
    return {
      sub,
      email: email || `${sub}@cloudflare.access`,
      name: String(payload.name || (email ? email.split("@")[0] : sub)),
      provider: "cloudflare-access",
    };
  } catch {
    return null;
  }
}

function normalizeScopes(raw) {
  if (Array.isArray(raw)) {
    return [...new Set(raw.map((s) => String(s || "").trim()).filter(Boolean))];
  }
  const str = String(raw || "").trim();
  if (!str) {return ["user-details.read"];}
  return [...new Set(str.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean))];
}

function buildUserObject({ sub, email, name, provider, scope, scopes }, env) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  const isAdmin = isAdminEmail(cleanEmail, env);
  return {
    sub: String(sub || cleanEmail),
    email: cleanEmail,
    name: String(name || (cleanEmail ? cleanEmail.split("@")[0] : "user")),
    role: isAdmin ? "admin" : "user",
    isAdmin,
    provider: String(provider || "cloudflare-oauth"),
    scopes: normalizeScopes(scopes ?? scope),
  };
}

export function isGitSmartHttpPath(pathname) {
  const clean = String(pathname || "").trim();
  return /^\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+(?:\.git)?\/(?:info\/refs|git-upload-pack|git-receive-pack)$/.test(clean)
    || /^\/[A-Za-z0-9._-]+(?:\.git)?\/(?:info\/refs|git-upload-pack|git-receive-pack)$/.test(clean);
}

export async function resolveIdentity(request, env) {
  const cfg = getOAuthConfig(env);
  const localDevAllowed = isLoopbackRequest(request);
  const baseInfo = {
    oauthConfigured: cfg.oauthConfigured,
    accessConfigured: cfg.accessConfigured,
    localDevAllowed,
    loginUrl: "/auth/login",
    policy: "anyone",
  };

  const expectedToken = String(env?.SPORE_AUTH_TOKEN || "").trim();
  if (expectedToken) {
    const provided = extractAuthToken(request);
    if (provided && timingSafeEqualStr(provided, expectedToken)) {
      return {
        ...baseInfo,
        authenticated: true,
        authMode: "bearer-token",
        user: {
          sub: "token-admin",
          email: "token-admin@spore.local",
          name: "API Token",
          role: "admin",
          isAdmin: true,
          provider: "bearer-token",
        },
      };
    }
  }

  const gitPushToken = String(env?.SPORE_GIT_PUSH_TOKEN || "").trim();
  if (gitPushToken) {
    const provided = extractAuthToken(request);
    if (provided && timingSafeEqualStr(provided, gitPushToken)) {
      let pathname = "";
      try {
        pathname = new URL(request.url).pathname;
      } catch {
        // invalid URL stays empty and fails closed below
      }
      if (!isGitSmartHttpPath(pathname)) {
        return {
          ...baseInfo,
          authenticated: false,
          authMode: "denied",
          accessDenied: {
            allow: false,
            code: "GIT_TOKEN_ROUTE_FORBIDDEN",
            reason: "SPORE_GIT_PUSH_TOKEN is restricted to Git Smart HTTP routes. Use a Crew Passport or session cookie for API/MCP access.",
          },
          user: null,
        };
      }
      return {
        ...baseInfo,
        authenticated: true,
        authMode: "git-token",
        user: {
          sub: "acoyfellow",
          email: "acoyfellow@customer0.dev",
          name: "acoyfellow",
          role: "admin",
          isAdmin: true,
          provider: "git-token",
          scopes: ["git:read", "git:write"],
        },
      };
    }
  }

  const secret = resolveSessionSecret(env, request);
  const cookies = parseCookies(request.headers.get("cookie") || "");
  const cookieSessionToken = cookies.get(SHARED_SESSION_COOKIE_NAME) || cookies.get(SESSION_COOKIE_NAME);
  const headerSessionToken = cookieSessionToken ? "" : extractAuthToken(request);
  const sessionToken = cookieSessionToken || headerSessionToken;
  if (sessionToken && secret) {
    const parsed = await verifyTokenPayload(sessionToken, secret);
    if (parsed && parsed.sub && parsed.email) {
      const policy = checkEmailAccessPolicy(parsed.email, env);
      if (!policy.allow) {
        return {
          ...baseInfo,
          authenticated: false,
          authMode: "denied",
          accessDenied: policy,
          user: null,
        };
      }
      return {
        ...baseInfo,
        authenticated: true,
        authMode: cookieSessionToken
          ? cookies.get(SHARED_SESSION_COOKIE_NAME)
            ? "c0-session"
            : "session"
          : "token-session",
        sessionIatMs: normalizeSessionIatMs(parsed.iat),
        user: buildUserObject(parsed, env),
      };
    }
  }

  const accessJwt = request.headers.get("cf-access-jwt-assertion") || "";
  if (accessJwt && cfg.accessConfigured) {
    const verified = await verifyCloudflareAccessJwt(accessJwt, env);
    if (verified) {
      const policy = checkEmailAccessPolicy(verified.email, env);
      if (!policy.allow) {
        return {
          ...baseInfo,
          authenticated: false,
          authMode: "denied",
          accessDenied: policy,
          user: null,
        };
      }
      return {
        ...baseInfo,
        authenticated: true,
        authMode: "cloudflare-access",
        user: buildUserObject(verified, env),
      };
    }
  }

  if (!cfg.accessConfigured) {
    const accessEmail = (request.headers.get("cf-access-authenticated-user-email") || "").trim().toLowerCase();
    if (accessEmail && accessJwt) {
      const policy = checkEmailAccessPolicy(accessEmail, env);
      if (!policy.allow) {
        return {
          ...baseInfo,
          authenticated: false,
          authMode: "denied",
          accessDenied: policy,
          user: null,
        };
      }
      return {
        ...baseInfo,
        authenticated: true,
        authMode: "cloudflare-access-header",
        user: buildUserObject(
          { sub: accessEmail, email: accessEmail, name: accessEmail.split("@")[0], provider: "cloudflare-access" },
          env
        ),
      };
    }
  }

  return {
    ...baseInfo,
    authenticated: false,
    authMode: "anonymous",
    user: null,
  };
}

function randomBase64Url(byteLen = 24) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

async function sha256Base64Url(str) {
  const digest = await crypto.subtle.digest("SHA-256", ENC.encode(str));
  return toBase64Url(new Uint8Array(digest));
}

function decodeJwtPayloadUnsafe(jwt) {
  const parts = String(jwt || "").split(".");
  if (parts.length < 2) {return null;}
  try {
    return JSON.parse(DEC.decode(fromBase64Url(parts[1])));
  } catch {
    return null;
  }
}

export async function mintSessionResponse({ user, next = "/", request, env, json = false, onSignIn }) {
  const policy = checkEmailAccessPolicy(user?.email, env);
  if (!policy.allow) {
    return Response.json(
      { ok: false, code: policy.code, error: policy.error },
      { status: policy.status || 403 }
    );
  }
  const secret = resolveSessionSecret(env, request);
  if (!secret) {
    return Response.json(
      { ok: false, error: "SPORE_SESSION_SECRET is not configured on this deployment." },
      { status: 500 }
    );
  }
  const now = Date.now();
  const built = buildUserObject(user, env);
  const token = await signTokenPayload(
    {
      sub: built.sub,
      email: built.email,
      name: built.name,
      provider: built.provider,
      iat: now,
      exp: now + SESSION_TTL_SEC * 1000,
    },
    secret
  );
  if (onSignIn && !await onSignIn(built)) {
    return Response.json({ok:false,error:'Profile registration unavailable'},{status:503});
  }
  const secure = new URL(request.url).protocol === "https:";
  const headers = new Headers();
  headers.append(
    "set-cookie",
    buildCookieHeader(SESSION_COOKIE_NAME, token, { maxAge: SESSION_TTL_SEC, secure })
  );
  headers.append(
    "set-cookie",
    buildCookieHeader(OAUTH_TX_COOKIE_NAME, "", { maxAge: 0, secure })
  );
  if (json) {
    headers.set("content-type", "application/json");
    return new Response(JSON.stringify({ ok: true, user: built }), { status: 200, headers });
  }
  headers.set("location", normalizeSafeNext(next));
  return new Response(null, { status: 302, headers });
}

export async function buildOAuthStartResponse(request, env, onSignIn) {
  const url = new URL(request.url);
  const next = normalizeSafeNext(url.searchParams.get("next") || "/");
  const cfg = getOAuthConfig(env);
  const secure = url.protocol === "https:";

  const accessJwt = request.headers.get("cf-access-jwt-assertion") || "";
  if (accessJwt) {
    const verified = cfg.accessConfigured
      ? await verifyCloudflareAccessJwt(accessJwt, env)
      : (() => {
          const email = (request.headers.get("cf-access-authenticated-user-email") || "").trim().toLowerCase();
          return email ? { sub: email, email, name: email.split("@")[0], provider: "cloudflare-access" } : null;
        })();
    if (verified) {
      return mintSessionResponse({ onSignIn, user: verified, next, request, env });
    }
  }

  if (cfg.c0AuthOrigin && !isLoopbackRequest(request)) {
    const requestedScope = String(url.searchParams.get("scope") || "").trim() || cfg.scope;
    const brokerUrl = new URL(`${cfg.c0AuthOrigin}/oauth/start`);
    brokerUrl.searchParams.set("next", `${url.origin}${next}`);
    brokerUrl.searchParams.set("scope", requestedScope);
    return Response.redirect(brokerUrl.toString(), 302);
  }

  if (cfg.oauthConfigured && cfg.clientId && cfg.clientSecret) {
    const secret = resolveSessionSecret(env, request);
    const state = randomBase64Url(24);
    const verifier = randomBase64Url(32);
    const challenge = await sha256Base64Url(verifier);
    const txToken = await signTokenPayload(
      { state, verifier, next, exp: Date.now() + OAUTH_TX_TTL_SEC * 1000 },
      secret
    );
    const redirectUri = `${url.origin}/auth/callback`;
    const authUrl = new URL(cfg.authorizeUrl);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("client_id", cfg.clientId);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("scope", cfg.scope);
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("code_challenge", challenge);
    authUrl.searchParams.set("code_challenge_method", "S256");

    const headers = new Headers();
    headers.set("location", authUrl.toString());
    headers.append(
      "set-cookie",
      buildCookieHeader(OAUTH_TX_COOKIE_NAME, txToken, { maxAge: OAUTH_TX_TTL_SEC, secure })
    );
    return new Response(null, { status: 302, headers });
  }

  if (cfg.accessLoginUrl) {
    const target = new URL(cfg.accessLoginUrl);
    target.searchParams.set("redirect_url", `${url.origin}/auth/login?next=${encodeURIComponent(next)}`);
    return Response.redirect(target.toString(), 302);
  }

  if (isLoopbackRequest(request)) {
    const headers = new Headers({ "content-type": "text/html; charset=utf-8" });
    return new Response(
      `<!doctype html><meta charset="utf-8"><title>Sign in · spore (local dev)</title>
<style>body{font-family:ui-monospace,SFMono-Regular,monospace;background:#070b08;color:#ecfdf2;display:grid;place-items:center;min-height:100vh;margin:0}
.card{box-sizing:border-box;border:1px solid #1e3024;background:#0b120d;padding:24px;max-width:420px;width:90%}
input,button{font:inherit;width:100%;box-sizing:border-box;padding:10px;margin-top:10px}
input{background:#070b08;border:1px solid #1e3024;color:#ecfdf2}
button{background:#84ff4e;color:#070b08;border:0;font-weight:700;cursor:pointer}
p{color:#8aa391;font-size:13px;line-height:1.5}</style>
<div class="card">
<h2 style="margin:0 0 8px">Sign in with Cloudflare (Local Dev)</h2>
<p>Cloudflare OAuth secrets are not configured on localhost. Enter any email to test private/public box RBAC locally.</p>
<form method="POST" action="/auth/dev-login">
<input type="hidden" name="next" value="${next.replaceAll('"', "&quot;")}" />
<input name="email" type="email" required value="dev@localhost.test" placeholder="you@example.com" />
<button type="submit">Continue locally →</button>
</form></div>`,
      { status: 200, headers }
    );
  }

  const headers = new Headers({ "content-type": "text/html; charset=utf-8" });
  return new Response(
    `<!doctype html><meta charset="utf-8"><title>Cloudflare OAuth Setup · spore</title>
<style>body{font-family:ui-monospace,SFMono-Regular,monospace;background:#070b08;color:#ecfdf2;display:grid;place-items:center;min-height:100vh;margin:0}
.card{box-sizing:border-box;border:1px solid #1e3024;background:#0b120d;padding:24px;max-width:520px;width:90%}
code{background:#122017;padding:2px 5px}a{color:#84ff4e}</style>
<div class="card">
<h2 style="margin:0 0 8px">Cloudflare OAuth not yet connected</h2>
<p style="color:#8aa391;font-size:13px;line-height:1.6">Set Cloudflare OAuth secrets (<code>CF_OAUTH_CLIENT_ID</code>, <code>CF_OAUTH_CLIENT_SECRET</code>, <code>SPORE_SESSION_SECRET</code>) or attach Cloudflare Access (policy: Anyone) to <code>/auth/login</code>.</p>
<p style="font-size:13px"><a href="/labs">← Back to public Labs</a></p>
</div>`,
    { status: 503, headers }
  );
}

export async function handleOAuthCallback(request, env, onSignIn) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  const errParam = url.searchParams.get("error") || "";
  if (errParam) {
    return Response.json(
      { ok: false, error: `Cloudflare OAuth error: ${errParam}`, description: url.searchParams.get("error_description") || "" },
      { status: 400 }
    );
  }
  const cfg = getOAuthConfig(env);
  if (!cfg.oauthConfigured) {
    return Response.json({ ok: false, error: "Cloudflare OAuth is not configured" }, { status: 503 });
  }
  const secret = resolveSessionSecret(env, request);
  const cookies = parseCookies(request.headers.get("cookie") || "");
  const tx = await verifyTokenPayload(cookies.get(OAUTH_TX_COOKIE_NAME) || "", secret);
  if (!tx || !code || !state || !timingSafeEqualStr(tx.state, state)) {
    return Response.json({ ok: false, error: "Invalid or expired OAuth state. Please try signing in again." }, { status: 400 });
  }

  const tokenBody = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: `${url.origin}/auth/callback`,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    code_verifier: tx.verifier,
  });

  const tokenRes = await fetch(cfg.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: tokenBody.toString(),
  });
  const tokenData = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || (!tokenData.access_token && !tokenData.id_token)) {
    return Response.json(
      { ok: false, error: "OAuth token exchange failed", status: tokenRes.status },
      { status: 502 }
    );
  }

  let sub = "";
  let email = "";
  let name = "";

  if (tokenData.id_token) {
    const idClaims = decodeJwtPayloadUnsafe(tokenData.id_token);
    if (idClaims) {
      sub = String(idClaims.sub || "");
      email = String(idClaims.email || "").trim().toLowerCase();
      name = String(idClaims.name || idClaims.preferred_username || "");
    }
  }

  if ((!email || !sub) && tokenData.access_token && cfg.userinfoUrl) {
    const uiRes = await fetch(cfg.userinfoUrl, {
      headers: { authorization: `Bearer ${tokenData.access_token}`, accept: "application/json" },
    });
    const uiData = await uiRes.json().catch(() => ({}));
    const src = uiData?.result && typeof uiData.result === "object" ? uiData.result : uiData;
    sub = sub || String(src?.sub || src?.id || "");
    email = email || String(src?.email || "").trim().toLowerCase();
    const rawUsername = String(src?.username || "").trim();
    const cleanUsername = /^[0-9a-f]{24,}$/i.test(rawUsername) ? "" : rawUsername;
    name =
      name ||
      String(src?.name || [src?.first_name, src?.last_name].filter(Boolean).join(" ") || cleanUsername || "");
  }

  if (!email) {
    return Response.json({ ok: false, error: "OAuth provider did not return an email address." }, { status: 502 });
  }

  return mintSessionResponse({
    onSignIn,
    user: {
      sub: sub || email,
      email,
      name: name || email.split("@")[0],
      provider: "cloudflare-oauth",
    },
    next: tx.next || "/",
    request,
    env,
  });
}

export async function handleDevLogin(request, env, onSignIn) {
  if (!isLoopbackRequest(request)) {
    return Response.json({ ok: false, error: "Local dev login is disabled outside localhost." }, { status: 403 });
  }
  let email;
  let next;
  let isJson = false;
  const ct = request.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    isJson = true;
    const body = await request.json().catch(() => ({}));
    email = String(body.email || "").trim().toLowerCase();
    next = normalizeSafeNext(body.next || "/");
  } else {
    const form = await request.formData().catch(() => null);
    email = String(form?.get("email") || "").trim().toLowerCase();
    next = normalizeSafeNext(String(form?.get("next") || "/"));
  }
  if (!email || !email.includes("@")) {
    return Response.json({ ok: false, error: "Valid email is required." }, { status: 400 });
  }
  return mintSessionResponse({
    onSignIn,
    user: { sub: `dev:${email}`, email, name: email.split("@")[0], provider: "local-dev" },
    next,
    request,
    env,
    json: isJson,
  });
}

export function injectBootPayloadIntoHtml(html, payload) {
  const safeJson = JSON.stringify(payload)
    .replaceAll('<', String.raw`\u003c`)
    .replaceAll('>', String.raw`\u003e`)
    .replaceAll('&', String.raw`\u0026`)
    .replaceAll('\u2028', String.raw`\u2028`)
    .replaceAll('\u2029', String.raw`\u2029`);
  const tag = `<script id="spore-boot" type="application/json">${safeJson}</script>`;
  const closeHeadIdx = html.indexOf("</head>");
  if (closeHeadIdx >= 0) {
    return `${html.slice(0, closeHeadIdx)}${tag}${html.slice(closeHeadIdx)}`;
  }
  return `${tag}${html}`;
}

export function normalizeSessionIatMs(raw) {
  const n = Number(raw || 0);
  if (!Number.isFinite(n) || n <= 0) {return 0;}
  return n < 1_000_000_000_000 ? Math.floor(n * 1000) : Math.floor(n);
}

export function isSessionRevokedByWatermark(identity, revokedAtMs) {
  const watermark = Number(revokedAtMs || 0);
  if (!Number.isFinite(watermark) || watermark <= 0) {return false;}
  if (!identity?.authenticated) {return false;}
  const mode = String(identity.authMode || "");
  if (mode !== "session" && mode !== "c0-session" && mode !== "token-session") {return false;}
  const issuedMs = normalizeSessionIatMs(identity.sessionIatMs);
  return issuedMs <= watermark;
}

export function appendClearSessionCookies(headers, request) {
  const url = new URL(request.url);
  const secure = url.protocol === "https:";
  const host = url.hostname.toLowerCase();
  const sharedDomain = host === "customer0.dev" || host.endsWith(".customer0.dev") ? ".customer0.dev" : "";
  headers.append("set-cookie", buildCookieHeader(SESSION_COOKIE_NAME, "", { maxAge: 0, secure }));
  headers.append("set-cookie", buildCookieHeader(SHARED_SESSION_COOKIE_NAME, "", { maxAge: 0, secure }));
  if (sharedDomain) {
    headers.append(
      "set-cookie",
      buildCookieHeader(SHARED_SESSION_COOKIE_NAME, "", { maxAge: 0, secure, domain: sharedDomain })
    );
  }
  headers.append("set-cookie", buildCookieHeader(OAUTH_TX_COOKIE_NAME, "", { maxAge: 0, secure }));
  return headers;
}

export function handleLogoutResponse(request) {
  const headers = appendClearSessionCookies(new Headers(), request);
  if (request.method === "POST") {
    headers.set("content-type", "application/json");
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
  }
  headers.set("location", "/");
  return new Response(null, { status: 302, headers });
}

const PRIVATE_MODE_AUTH_PATHS = new Set([
  "/auth/login",
  "/auth/callback",
  "/auth/logout",
  "/auth/dev-login",
  "/api/auth/me",
  "/favicon.svg",
  "/favicon.ico",
  "/favicon-32x32.png",
  "/icon-192.png",
  "/icon-512.png",
  "/manifest.webmanifest",
]);

export async function enforcePrivateModeGate(request, env) {
  if (!isPrivateMode(env)) {return null;}
  const url = new URL(request.url);
  const p = url.pathname;
  if (
    PRIVATE_MODE_AUTH_PATHS.has(p) ||
    p.startsWith("/assets/") ||
    p.startsWith("/fonts/") ||
    p.startsWith("/brand/")
  ) {
    return null;
  }
  const identity = await resolveIdentity(request, env);
  if (identity.authenticated) {return null;}
  if (identity.accessDenied) {
    return Response.json(
      { ok: false, code: identity.accessDenied.code, error: identity.accessDenied.error },
      { status: 403, headers: { "cache-control": "no-store" } }
    );
  }
  const isApiLike =
    p.startsWith("/api/") ||
    p === "/api" ||
    p === "/mcp" ||
    /^\/[^/]+\/[^/]+\.git(\/|$)/.test(p) ||
    p === "/ws" ||
    p.startsWith("/ws/") ||
    p.startsWith("/apps/") ||
    p.startsWith("/previews/") ||
    p.startsWith("/live/") ||
    p === "/openapi.json";
  if (isApiLike || request.method !== "GET") {
    return Response.json(
      {
        ok: false,
        code: "PRIVATE_CELL_AUTH_REQUIRED",
        error: "This private Spore cell requires authentication.",
        loginUrl: "/auth/login",
      },
      { status: 401, headers: { "cache-control": "no-store" } }
    );
  }
  const next = `${url.pathname}${url.search}`;
  return Response.redirect(`${url.origin}/auth/login?next=${encodeURIComponent(next)}`, 302);
}
