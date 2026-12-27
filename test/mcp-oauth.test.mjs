import assert from "node:assert/strict";
import test from "node:test";
import { handleMcpOAuthRequest, buildMcpWwwAuthenticate } from "../src/mcp-oauth.mjs";
import { resolveIdentity, signTokenPayload } from "../src/auth.mjs";

const ENV = {
  SPORE_SESSION_SECRET: "test-session-secret-0123456789abcdef",
  SPORE_ALLOWED_EMAILS: "acoyfellow@customer0.dev",
};
const ORIGIN = "https://spore.customer0.dev";

async function sha256B64Url(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Buffer.from(buf).toString("base64url");
}

test("discovery metadata (RFC 9728 + RFC 8414) and WWW-Authenticate header", async () => {
  const r1 = await handleMcpOAuthRequest(new Request(`${ORIGIN}/.well-known/oauth-protected-resource`), ENV, resolveIdentity);
  assert.equal(r1.status, 200);
  const j1 = await r1.json();
  assert.equal(j1.resource, ORIGIN);
  assert.deepEqual(j1.authorization_servers, [ORIGIN]);

  const r2 = await handleMcpOAuthRequest(new Request(`${ORIGIN}/.well-known/oauth-authorization-server`), ENV, resolveIdentity);
  assert.equal(r2.status, 200);
  const j2 = await r2.json();
  assert.equal(j2.authorization_endpoint, `${ORIGIN}/oauth/authorize`);
  assert.equal(j2.token_endpoint, `${ORIGIN}/oauth/token`);
  assert.equal(j2.registration_endpoint, `${ORIGIN}/oauth/register`);
  assert.ok(j2.code_challenge_methods_supported.includes("S256"));
  assert.equal(buildMcpWwwAuthenticate(ORIGIN), `Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`);
});

test("full DCR + PKCE S256 authorize + token + resolveIdentity + refresh flow", async () => {
  // 1. Reject invalid redirect_uri
  const badReg = await handleMcpOAuthRequest(
    new Request(`${ORIGIN}/oauth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "Bad", redirect_uris: ["javascript:alert(1)"] }),
    }),
    ENV,
    resolveIdentity
  );
  assert.equal(badReg.status, 400);

  // 2. Valid DCR
  const redirectUri = "https://my-ax.cloudflare.dev/api/connectors/oauth/callback";
  const regRes = await handleMcpOAuthRequest(
    new Request(`${ORIGIN}/oauth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "My AX", redirect_uris: [redirectUri] }),
    }),
    ENV,
    resolveIdentity
  );
  assert.equal(regRes.status, 201);
  const { client_id } = await regRes.json();
  assert.ok(client_id.startsWith("spore_client_"));

  // 3. Unauthenticated GET /oauth/authorize redirects to /auth/login?next=...
  const verifier = "verifier-0123456789abcdefghijklmnopqrstuvwxyz";
  const challenge = await sha256B64Url(verifier);
  const authUrl = `${ORIGIN}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(client_id)}&redirect_uri=${encodeURIComponent(redirectUri)}&state=st_42&code_challenge=${challenge}&code_challenge_method=S256`;
  const unauth = await handleMcpOAuthRequest(new Request(authUrl), ENV, resolveIdentity);
  assert.equal(unauth.status, 302);
  assert.ok(unauth.headers.get("location").startsWith(`${ORIGIN}/auth/login?next=`));

  // 4. Authenticated GET /oauth/authorize renders consent form with approval_token
  const nowMs = Date.now();
  const sessionCookie = await signTokenPayload(
    { sub: "acoyfellow", email: "acoyfellow@customer0.dev", name: "Jordan", role: "admin", provider: "google", iat: nowMs, exp: nowMs + 3600_000 },
    ENV.SPORE_SESSION_SECRET
  );
  const consentRes = await handleMcpOAuthRequest(
    new Request(authUrl, { headers: { cookie: `spore_session=${sessionCookie}` } }),
    ENV,
    resolveIdentity
  );
  assert.equal(consentRes.status, 200);
  const html = await consentRes.text();
  const m = html.match(/name="approval_token" value="([^"]+)"/);
  assert.ok(m && m[1], "consent page contains signed approval_token");

  // 5. POST /oauth/authorize (allow) -> 302 redirect_uri?code=...&state=st_42
  const approveRes = await handleMcpOAuthRequest(
    new Request(`${ORIGIN}/oauth/authorize`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie: `spore_session=${sessionCookie}`,
      },
      body: new URLSearchParams({ approval_token: m[1], decision: "allow" }).toString(),
    }),
    ENV,
    resolveIdentity
  );
  assert.equal(approveRes.status, 302);
  const cbUrl = new URL(approveRes.headers.get("location"));
  assert.equal(`${cbUrl.origin}${cbUrl.pathname}`, redirectUri);
  assert.equal(cbUrl.searchParams.get("state"), "st_42");
  const code = cbUrl.searchParams.get("code");
  assert.ok(code);

  // 6. Wrong PKCE verifier rejected
  const badTok = await handleMcpOAuthRequest(
    new Request(`${ORIGIN}/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id,
        redirect_uri: redirectUri,
        code_verifier: "wrong-verifier",
      }).toString(),
    }),
    ENV,
    resolveIdentity
  );
  assert.equal(badTok.status, 400);

  // 7. Correct PKCE verifier mints Bearer access_token + refresh_token
  const tokRes = await handleMcpOAuthRequest(
    new Request(`${ORIGIN}/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }).toString(),
    }),
    ENV,
    resolveIdentity
  );
  assert.equal(tokRes.status, 200);
  const tok = await tokRes.json();
  assert.equal(tok.token_type, "Bearer");
  assert.ok(tok.access_token && tok.refresh_token);

  // 8. Access token authenticates Spore's resolveIdentity() as token-session
  const idn = await resolveIdentity(
    new Request(`${ORIGIN}/mcp`, { headers: { authorization: `Bearer ${tok.access_token}` } }),
    ENV
  );
  assert.equal(idn.authenticated, true);
  assert.equal(idn.authMode, "token-session");
  assert.equal(idn.user.email, "acoyfellow@customer0.dev");

  // 9. Refresh token rotates cleanly
  const refRes = await handleMcpOAuthRequest(
    new Request(`${ORIGIN}/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: tok.refresh_token }).toString(),
    }),
    ENV,
    resolveIdentity
  );
  assert.equal(refRes.status, 200);
  const refTok = await refRes.json();
  assert.ok(refTok.access_token && refTok.refresh_token);
});
