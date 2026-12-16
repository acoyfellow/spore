import { CommunityStore } from '../../src/community.mjs';
import { createSeededDoSqlite } from '../helpers/do-sqlite.mjs';
import assert from "node:assert/strict";
import test from "node:test";
import { verifyTraceAgainstSpec } from "../../scripts/model-check.mjs";
import authSpec from "../../specs/auth-session.spec.mjs";
import {
  buildOAuthStartResponse,
  handleDevLogin,
  handleLogoutResponse,
  mintSessionResponse,
  normalizeSafeNext,
  resolveIdentity,
} from "../../src/auth.mjs";

const SLASH = String.fromCharCode(47);
const ORIGIN = `https:${SLASH}${SLASH}spore.customer0.dev`;
const LOCAL_ORIGIN = `http:${SLASH}${SLASH}127.0.0.1:8787`;

function cookieFromSetCookie(header) {
  return String(header || "").split(";")[0];
}

test("E2E golden path: auth-session full lifecycle verified against formal spec", async () => {
  const env = {
    SPORE_SESSION_SECRET: "golden-e2e-session-secret-key-01",
    CF_OAUTH_CLIENT_ID: "cf-client-123",
    CF_OAUTH_CLIENT_SECRET: "cf-secret-456",
  };
  const profiles=new CommunityStore(createSeededDoSqlite().sql);
  const onSignIn=user=>profiles.ensureProfileForEmail({email:user.email,displayName:user.name}).ok;
  const trace = [];
  trace.push({ action: "init", state: authSpec.init() });

  const startReq = new Request(`${ORIGIN}/auth/login?next=/explore`);
  const startRes = await buildOAuthStartResponse(startReq, env);
  assert.equal(startRes.status, 302);
  const startLoc = startRes.headers.get("location") || "";
  assert.ok(startLoc.includes("code_challenge="));
  trace.push({
    action: "start_oauth_pkce",
    state: {
      oauthStatePending: true,
      sessionActive: false,
      sessionExpired: false,
      sessionSource: "none",
      lastOriginLoopback: false,
      nextPath: normalizeSafeNext("/explore"),
    },
  });

  const remoteDevRes = await handleDevLogin(
    new Request(`${ORIGIN}/auth/dev-login`, { method: "POST" }),
    env
  );
  assert.equal(remoteDevRes.status, 403);

  const localDevRes = await handleDevLogin(
    new Request(`${LOCAL_ORIGIN}/auth/dev-login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "dev@example.com" }),
    }),
    env,onSignIn
  );
  assert.equal(localDevRes.status, 200);
  const devCookie = cookieFromSetCookie(localDevRes.headers.get("set-cookie"));
  const devIdentity = await resolveIdentity(
    new Request(`${LOCAL_ORIGIN}/api/me`, { headers: { cookie: devCookie } }),
    env
  );
  assert.equal(devIdentity.authenticated, true);
  assert.equal(devIdentity.user.email, "dev@example.com");
  trace.push({
    action: "dev_login_loopback",
    state: {
      oauthStatePending: true,
      profileRegistered:profiles.getProfileByEmail(devIdentity.user.email)?.handle==="dev",
      sessionActive: devIdentity.authenticated,
      sessionExpired: false,
      sessionSource: "dev_login",
      lastOriginLoopback: true,
      nextPath: "/explore",
    },
  });

  const failed = await mintSessionResponse({user:{email:"nobody@example.com"},request:new Request(`${ORIGIN}/auth/callback`),env,onSignIn:()=>false});
  assert.equal(failed.status,503);
  assert.equal(failed.headers.has('set-cookie'),false);
  const minted = await mintSessionResponse({
    onSignIn,
    user: { email: "alice@example.com", name: "Alice" },
    next: "/explore",
    request: new Request(`${ORIGIN}/auth/callback`),
    env,
  });
  assert.equal(minted.status, 302);
  const prodCookie = cookieFromSetCookie(minted.headers.get("set-cookie"));
  const prodIdentity = await resolveIdentity(
    new Request(`${ORIGIN}/api/me`, { headers: { cookie: prodCookie } }),
    env
  );
  assert.equal(prodIdentity.authenticated, true);
  assert.equal(prodIdentity.user.email, "alice@example.com");
  trace.push({
    action: "oauth_callback_valid",
    state: {
      oauthStatePending: false,
      profileRegistered:profiles.getProfileByEmail(prodIdentity.user.email)?.handle==="alice",
      sessionActive: prodIdentity.authenticated,
      sessionExpired: false,
      sessionSource: "oauth",
      lastOriginLoopback: false,
      nextPath: "/explore",
    },
  });

  const logoutRes = handleLogoutResponse(new Request(`${ORIGIN}/auth/logout`, { method: "POST" }));
  assert.ok((logoutRes.headers.get("set-cookie") || "").includes("Max-Age=0"));
  const anonIdentity = await resolveIdentity(new Request(`${ORIGIN}/api/me`), env);
  assert.equal(anonIdentity.authenticated, false);
  trace.push({
    action: "logout",
    state: {
      oauthStatePending: false,
      sessionActive: anonIdentity.authenticated,
      sessionExpired: false,
      sessionSource: "none",
      lastOriginLoopback: false,
      nextPath: "/explore",
    },
  });

  const check = verifyTraceAgainstSpec(authSpec, trace);
  assert.equal(check.ok, true, JSON.stringify(check));
});
