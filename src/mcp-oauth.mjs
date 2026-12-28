// Standards-compliant MCP OAuth 2.1 + PKCE (S256) + Dynamic Client Registration
// RFC 9728 (Protected Resource Metadata), RFC 8414 (AS Metadata), RFC 7591 (DCR).
// Stateless HMAC-signed codes & client IDs via Spore's existing session secret.

import {
  checkEmailAccessPolicy,
  resolveSessionSecret,
  signTokenPayload,
  verifyTokenPayload,
} from "./auth.mjs";

const CLIENT_PREFIX = "spore_client_";
const CODE_TTL_MS = 5 * 60 * 1000;
const APPROVAL_TTL_MS = 10 * 60 * 1000;
const ACCESS_TTL_SECS = 7 * 24 * 3600;
const REFRESH_TTL_SECS = 30 * 24 * 3600;
const CLIENT_TTL_SECS = 365 * 24 * 3600;

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, authorization, accept",
  "cache-control": "no-store",
};

function jsonCors(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS_HEADERS },
  });
}

function oauthError(error, description, status = 400) {
  return jsonCors({ error, error_description: description }, status);
}

function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isAllowedRedirectUri(raw) {
  if (typeof raw !== "string" || !raw || raw.length > 512) {return false;}
  try {
    const u = new URL(raw);
    if (u.hash) {return false;}
    if (u.protocol === "https:") {return true;}
    if (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1")) {return true;}
    return false;
  } catch {
    return false;
  }
}

async function sha256Base64Url(str) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  const bytes = new Uint8Array(digest);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {bin += String.fromCharCode(bytes[i]);}
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function parseTokenBody(request) {
  const ct = String(request.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("application/json")) {
    const obj = await request.json().catch(() => null);
    return obj && typeof obj === "object" ? obj : {};
  }
  const text = await request.text().catch(() => "");
  const params = new URLSearchParams(text);
  const out = {};
  for (const [k, v] of params.entries()) {out[k] = v;}
  return out;
}

async function verifyClientAndRedirect(clientId, redirectUri, secret) {
  if (!clientId || !isAllowedRedirectUri(redirectUri)) {
    return { ok: false, error: "Invalid client_id or redirect_uri." };
  }
  if (clientId.startsWith(CLIENT_PREFIX)) {
    const parsed = await verifyTokenPayload(clientId.slice(CLIENT_PREFIX.length), secret);
    if (!parsed || parsed.kind !== "mcp_client" || !Array.isArray(parsed.redirect_uris)) {
      return { ok: false, error: "Unknown or expired client_id." };
    }
    if (!parsed.redirect_uris.includes(redirectUri)) {
      return { ok: false, error: "redirect_uri is not registered for this client_id." };
    }
    return { ok: true, clientName: String(parsed.client_name || "MCP Client") };
  }
  return { ok: true, clientName: clientId.slice(0, 64) };
}

function renderConsentHtml({ origin, clientName, email, redirectHost, scope, approvalToken }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Authorize ${escapeHtml(clientName)} · Spore</title>
<style>
  :root{color-scheme:light dark}
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0b0a;color:#f3f4f6;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:20px}
  .card{width:100%;max-width:420px;background:#141715;border:1px solid #262c28;border-radius:14px;padding:24px;box-shadow:0 12px 40px rgba(0,0,0,.4)}
  h1{margin:0 0 6px;font-size:18px} .mut{color:#9ca3af;font-size:13px;margin:0 0 18px}
  .box{background:#0d100e;border:1px solid #222824;border-radius:10px;padding:12px 14px;margin-bottom:18px;font-size:13px}
  .row{display:flex;justify-content:space-between;gap:10px;padding:4px 0} .k{color:#9ca3af}
  .actions{display:flex;gap:10px} button{flex:1;padding:10px 14px;border-radius:10px;border:1px solid transparent;font:inherit;font-weight:600;cursor:pointer}
  .allow{background:#22c55e;color:#052e16} .deny{background:#1f2421;border-color:#2e3531;color:#e5e7eb}
</style></head><body>
<div class="card">
  <h1>Connect ${escapeHtml(clientName)} to Spore</h1>
  <p class="mut">Signed in as <strong>${escapeHtml(email)}</strong></p>
  <div class="box">
    <div class="row"><span class="k">Client</span><span>${escapeHtml(clientName)}</span></div>
    <div class="row"><span class="k">Redirect</span><span>${escapeHtml(redirectHost)}</span></div>
    <div class="row"><span class="k">Scope</span><span>${escapeHtml(scope)}</span></div>
    <div class="row"><span class="k">Server</span><span>${escapeHtml(new URL(origin).host)}</span></div>
  </div>
  <form method="POST" action="/oauth/authorize">
    <input type="hidden" name="approval_token" value="${escapeHtml(approvalToken)}">
    <div class="actions">
      <button class="deny" type="submit" name="decision" value="deny">Deny</button>
      <button class="allow" type="submit" name="decision" value="allow">Allow access</button>
    </div>
  </form>
</div></body></html>`;
}

export function buildMcpWwwAuthenticate(origin) {
  return `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`;
}

export async function handleMcpOAuthRequest(request, env, resolveIdentityFn) {
  const url = new URL(request.url);
  const p = url.pathname;
  const origin = url.origin;

  const isDiscovery =
    p === "/.well-known/oauth-protected-resource" ||
    p === "/.well-known/oauth-protected-resource/mcp" ||
    p === "/.well-known/oauth-authorization-server" ||
    p === "/.well-known/openid-configuration";
  const isAuth = p === "/oauth/authorize" || p === "/oauth/auth/authorize";
  const isOAuth = p === "/oauth/register" || isAuth || p === "/oauth/token";

  if (!isDiscovery && !isOAuth) {return null;}

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (
    (p === "/.well-known/oauth-protected-resource" || p === "/.well-known/oauth-protected-resource/mcp") &&
    request.method === "GET"
  ) {
    return jsonCors({
      resource: origin,
      authorization_servers: [origin],
      bearer_methods_supported: ["header"],
      scopes_supported: ["spore:all"],
    });
  }

  if (
    (p === "/.well-known/oauth-authorization-server" || p === "/.well-known/openid-configuration") &&
    request.method === "GET"
  ) {
    return jsonCors({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none", "client_secret_post"],
      scopes_supported: ["spore:all"],
    });
  }

  const secret = resolveSessionSecret(env, request);
  if (!secret) {
    return oauthError("server_error", "Session signing secret is not configured.", 500);
  }

  // RFC 7591 Dynamic Client Registration
  if (p === "/oauth/register" && request.method === "POST") {
    const body = await request.json().catch(() => null);
    const redirectUris = Array.isArray(body?.redirect_uris) ? body.redirect_uris : [];
    if (redirectUris.length === 0 || redirectUris.length > 10 || !redirectUris.every(isAllowedRedirectUri)) {
      return oauthError("invalid_redirect_uri", "redirect_uris must be 1..10 valid HTTPS or localhost URLs.");
    }
    const clientName = String(body?.client_name || "MCP Client").trim().slice(0, 80) || "MCP Client";
    const nowMs = Date.now();
    const tok = await signTokenPayload(
      { kind: "mcp_client", client_name: clientName, redirect_uris: redirectUris, iat: nowMs, exp: nowMs + CLIENT_TTL_SECS * 1000 },
      secret
    );
    return jsonCors(
      {
        client_id: `${CLIENT_PREFIX}${tok}`,
        client_id_issued_at: Math.floor(nowMs / 1000),
        client_name: clientName,
        redirect_uris: redirectUris,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      },
      201
    );
  }

  // Authorization endpoint (GET consent / redirect to login; POST decision)
  if (isAuth && request.method === "GET") {
    const responseType = url.searchParams.get("response_type") || "";
    const clientId = url.searchParams.get("client_id") || "";
    const redirectUri = url.searchParams.get("redirect_uri") || "";
    const state = url.searchParams.get("state") || "";
    const codeChallenge = url.searchParams.get("code_challenge") || "";
    const codeChallengeMethod = url.searchParams.get("code_challenge_method") || "";
    const scope = (url.searchParams.get("scope") || "spore:all").slice(0, 120);

    if (responseType !== "code") {
      return oauthError("unsupported_response_type", "Only response_type=code is supported.");
    }
    if (!codeChallenge || codeChallengeMethod !== "S256") {
      return oauthError("invalid_request", "PKCE S256 code_challenge is required.");
    }
    const check = await verifyClientAndRedirect(clientId, redirectUri, secret);
    if (!check.ok) {
      return oauthError("invalid_request", check.error);
    }

    const identity = await resolveIdentityFn(request, env);
    if (!identity?.authenticated || !identity?.user?.email || identity.authMode === "crew-passport") {
      const next = `${url.pathname}${url.search}`;
      return new Response(null, {
        status: 302,
        headers: {
          location: `${origin}/auth/login?next=${encodeURIComponent(next)}`,
          "cache-control": "no-store",
        },
      });
    }

    const nowMs = Date.now();
    const approvalToken = await signTokenPayload(
      {
        kind: "mcp_approval",
        sub: identity.user.sub,
        email: identity.user.email,
        name: identity.user.name || identity.user.email,
        picture: identity.user.picture || "",
        provider: identity.user.provider || "oauth",
        role: identity.user.role || "member",
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: codeChallenge,
        state,
        scope,
        iat: nowMs,
        exp: nowMs + APPROVAL_TTL_MS,
      },
      secret
    );

    return new Response(
      renderConsentHtml({
        origin,
        clientName: check.clientName,
        email: identity.user.email,
        redirectHost: new URL(redirectUri).host,
        scope,
        approvalToken,
      }),
      { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } }
    );
  }

  if (isAuth && request.method === "POST") {
    const body = await parseTokenBody(request);
    const approval = await verifyTokenPayload(String(body.approval_token || ""), secret);
    if (!approval || approval.kind !== "mcp_approval" || !isAllowedRedirectUri(approval.redirect_uri)) {
      return oauthError("invalid_request", "Expired or invalid authorization request.");
    }
    const identity = await resolveIdentityFn(request, env);
    if (!identity?.authenticated || identity.user?.email !== approval.email) {
      return oauthError("access_denied", "Signed-in user does not match authorization request.", 403);
    }

    const target = new URL(approval.redirect_uri);
    if (body.decision !== "allow") {
      target.searchParams.set("error", "access_denied");
      if (approval.state) {target.searchParams.set("state", approval.state);}
      return new Response(null, { status: 302, headers: { location: target.toString(), "cache-control": "no-store" } });
    }

    const nowMs = Date.now();
    const code = await signTokenPayload(
      {
        kind: "mcp_code",
        sub: approval.sub,
        email: approval.email,
        name: approval.name,
        picture: approval.picture,
        provider: approval.provider,
        role: approval.role,
        client_id: approval.client_id,
        redirect_uri: approval.redirect_uri,
        code_challenge: approval.code_challenge,
        scope: approval.scope,
        iat: nowMs,
        exp: nowMs + CODE_TTL_MS,
      },
      secret
    );
    target.searchParams.set("code", code);
    if (approval.state) {target.searchParams.set("state", approval.state);}
    return new Response(null, { status: 302, headers: { location: target.toString(), "cache-control": "no-store" } });
  }

  // Token endpoint (authorization_code + refresh_token)
  if (p === "/oauth/token" && request.method === "POST") {
    const body = await parseTokenBody(request);
    const grantType = String(body.grant_type || "");

    if (grantType === "authorization_code") {
      const code = String(body.code || "");
      const clientId = String(body.client_id || "");
      const redirectUri = String(body.redirect_uri || "");
      const codeVerifier = String(body.code_verifier || "");
      const parsed = await verifyTokenPayload(code, secret);
      if (!parsed || parsed.kind !== "mcp_code") {
        return oauthError("invalid_grant", "Invalid or expired authorization code.");
      }
      if (clientId && parsed.client_id !== clientId) {
        return oauthError("invalid_grant", "client_id mismatch.");
      }
      if (redirectUri && parsed.redirect_uri !== redirectUri) {
        return oauthError("invalid_grant", "redirect_uri mismatch.");
      }
      const computed = await sha256Base64Url(codeVerifier);
      if (!codeVerifier || computed !== parsed.code_challenge) {
        return oauthError("invalid_grant", "PKCE code_verifier verification failed.");
      }
      const policy = checkEmailAccessPolicy(parsed.email, env);
      if (!policy.allow) {
        return oauthError("access_denied", "Account is not allowed.", 403);
      }

      const nowMs = Date.now();
      const userClaims = {
        sub: parsed.sub,
        email: parsed.email,
        name: parsed.name,
        picture: parsed.picture,
        provider: parsed.provider,
        role: parsed.role,
      };
      const accessToken = await signTokenPayload({ ...userClaims, iat: nowMs, exp: nowMs + ACCESS_TTL_SECS * 1000 }, secret);
      const refreshToken = await signTokenPayload(
        { kind: "mcp_refresh", ...userClaims, client_id: parsed.client_id, scope: parsed.scope, iat: nowMs, exp: nowMs + REFRESH_TTL_SECS * 1000 },
        secret
      );
      return jsonCors({
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: ACCESS_TTL_SECS,
        refresh_token: refreshToken,
        scope: parsed.scope || "spore:all",
      });
    }

    if (grantType === "refresh_token") {
      const rt = String(body.refresh_token || "");
      const parsed = await verifyTokenPayload(rt, secret);
      if (!parsed || parsed.kind !== "mcp_refresh") {
        return oauthError("invalid_grant", "Invalid or expired refresh token.");
      }
      const policy = checkEmailAccessPolicy(parsed.email, env);
      if (!policy.allow) {
        return oauthError("access_denied", "Account is not allowed.", 403);
      }
      const nowMs = Date.now();
      const userClaims = {
        sub: parsed.sub,
        email: parsed.email,
        name: parsed.name,
        picture: parsed.picture,
        provider: parsed.provider,
        role: parsed.role,
      };
      const accessToken = await signTokenPayload({ ...userClaims, iat: nowMs, exp: nowMs + ACCESS_TTL_SECS * 1000 }, secret);
      const refreshToken = await signTokenPayload(
        { kind: "mcp_refresh", ...userClaims, client_id: parsed.client_id, scope: parsed.scope, iat: nowMs, exp: nowMs + REFRESH_TTL_SECS * 1000 },
        secret
      );
      return jsonCors({
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: ACCESS_TTL_SECS,
        refresh_token: refreshToken,
        scope: parsed.scope || "spore:all",
      });
    }

    return oauthError("unsupported_grant_type", "Only authorization_code and refresh_token are supported.");
  }

  return oauthError("invalid_request", "Method not allowed.", 405);
}
