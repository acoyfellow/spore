import test from "node:test";
import assert from "node:assert/strict";
import {
  buildOAuthStartResponse,
  handleDevLogin,
  handleLogoutResponse,
  resolveIdentity,
  signTokenPayload,
  verifyTokenPayload,
} from "../src/auth.mjs";
import {
  BoxRegistryStore,
  canCreateLabListing,
  canManageBox,
  canReadBox,
} from "../src/box-registry.mjs";

const ADMIN_ENV = {
  SPORE_SESSION_SECRET: "test-session-secret-0123456789",
  SPORE_ADMIN_EMAILS: "owner@example.test",
};

test("signed session cookie authenticates user and computes admin vs user role", async () => {
  const userTok = await signTokenPayload(
    { sub: "u1", email: "alice@example.test", name: "Alice", provider: "cloudflare-oauth", exp: Date.now() + 60_000 },
    ADMIN_ENV.SPORE_SESSION_SECRET
  );
  const adminTok = await signTokenPayload(
    { sub: "a1", email: "owner@example.test", name: "Owner", provider: "cloudflare-oauth", exp: Date.now() + 60_000 },
    ADMIN_ENV.SPORE_SESSION_SECRET
  );

  const reqUser = new Request("https://spore.example.test/api/auth/me", {
    headers: { cookie: `spore_session=${userTok}` },
  });
  const idUser = await resolveIdentity(reqUser, ADMIN_ENV);
  assert.equal(idUser.authenticated, true);
  assert.equal(idUser.user.email, "alice@example.test");
  assert.equal(idUser.user.isAdmin, false);
  assert.equal(idUser.user.role, "user");

  const reqAdmin = new Request("https://spore.example.test/api/auth/me", {
    headers: { cookie: `spore_session=${adminTok}` },
  });
  const idAdmin = await resolveIdentity(reqAdmin, ADMIN_ENV);
  assert.equal(idAdmin.authenticated, true);
  assert.equal(idAdmin.user.isAdmin, true);
  assert.equal(idAdmin.user.role, "admin");

  const tampered = await verifyTokenPayload(`${userTok}x`, ADMIN_ENV.SPORE_SESSION_SECRET);
  assert.equal(tampered, null);
});

test("OAuth start redirects to Cloudflare authorize URL with PKCE when configured and blocks dev-login off localhost", async () => {
  const oauthEnv = {
    ...ADMIN_ENV,
    CF_OAUTH_CLIENT_ID: "cf-client-123",
    CF_OAUTH_CLIENT_SECRET: "cf-secret-456",
  };
  const startRes = await buildOAuthStartResponse(
    new Request("https://spore.example.test/auth/login?next=/new"),
    oauthEnv
  );
  assert.equal(startRes.status, 302);
  const loc = new URL(startRes.headers.get("location"));
  assert.equal(loc.origin, "https://dash.cloudflare.com");
  assert.equal(loc.searchParams.get("client_id"), "cf-client-123");
  assert.equal(loc.searchParams.get("code_challenge_method"), "S256");
  assert.ok(loc.searchParams.get("state"));
  assert.ok((startRes.headers.get("set-cookie") || "").includes("spore_oauth_tx="));

  const devBlocked = await handleDevLogin(
    new Request("https://spore.example.test/auth/dev-login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "alice@example.test" }),
    }),
    ADMIN_ENV
  );
  assert.equal(devBlocked.status, 403);

  const devLocal = await handleDevLogin(
    new Request("http://127.0.0.1:8921/auth/dev-login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "alice@example.test" }),
    }),
    {}
  );
  assert.equal(devLocal.status, 200);
  assert.ok((devLocal.headers.get("set-cookie") || "").includes("spore_session="));

  const logout = handleLogoutResponse(new Request("https://spore.example.test/auth/logout", { method: "POST" }));
  assert.equal(logout.status, 200);
  assert.ok((logout.headers.get("set-cookie") || "").includes("Max-Age=0"));
});

test("BoxRegistryStore enforces private-by-default RBAC, public toggle, invited sharing, and admin-only lab listings", async () => {
  const store = new BoxRegistryStore(null);
  const anon = { authenticated: false, user: null };
  const alice = {
    authenticated: true,
    user: { sub: "u-alice", email: "alice@example.test", name: "Alice", role: "user", isAdmin: false },
  };
  const bob = {
    authenticated: true,
    user: { sub: "u-bob", email: "bob@example.test", name: "Bob", role: "user", isAdmin: false },
  };
  const admin = {
    authenticated: true,
    user: { sub: "u-admin", email: "owner@example.test", name: "Owner", role: "admin", isAdmin: true },
  };

  const anonCreate = await store.createBox({ name: "my-box", identity: anon });
  assert.equal(anonCreate.ok, false);
  assert.equal(anonCreate.status, 401);

  const nonAdminLab = await store.createBox({ name: "my-lab", isLab: true, identity: alice });
  assert.equal(nonAdminLab.ok, false);
  assert.equal(nonAdminLab.status, 403);
  assert.equal(nonAdminLab.code, "ADMIN_REQUIRED_FOR_LAB");
  assert.equal(canCreateLabListing(alice).allow, false);
  assert.equal(canCreateLabListing(admin).allow, true);

  const created = await store.createBox({ name: "secret-box", image: "dev", identity: alice });
  assert.equal(created.ok, true);
  assert.equal(created.record.visibility, "private");
  assert.equal(created.record.isLab, false);

  assert.equal(canReadBox(created.record, alice).allow, true);
  assert.equal(canReadBox(created.record, admin).allow, true);
  assert.equal(canReadBox(created.record, anon).status, 401);
  assert.equal(canReadBox(created.record, bob).status, 403);
  assert.equal(canManageBox(created.record, bob).status, 403);

  const invited = store.updateBox(created.record, { sharedWith: ["bob@example.test"] }, alice);
  assert.equal(invited.ok, true);
  assert.equal(canReadBox(invited.record, bob).allow, true);
  assert.equal(canReadBox(invited.record, bob).role, "invited");
  assert.equal(canManageBox(invited.record, bob).allow, false);

  const alicePromoteLab = store.updateBox(invited.record, { visibility: "public", isLab: true }, alice);
  assert.equal(alicePromoteLab.ok, false);
  assert.equal(alicePromoteLab.status, 403);

  const madePublic = store.updateBox(invited.record, { visibility: "public" }, alice);
  assert.equal(madePublic.ok, true);
  assert.equal(madePublic.record.visibility, "public");
  assert.equal(canReadBox(madePublic.record, anon).allow, true);
  assert.equal(canReadBox(madePublic.record, anon).role, "public");

  const adminLab = store.updateBox(madePublic.record, { isLab: true, labTags: ["security"] }, admin);
  assert.equal(adminLab.ok, true);
  assert.equal(adminLab.record.isLab, true);
  assert.equal(store.listPublicLabs().length, 1);

  const bobDel = store.deleteBox(adminLab.record, bob);
  assert.equal(bobDel.ok, false);
  assert.equal(bobDel.status, 403);

  const aliceDel = store.deleteBox(adminLab.record, alice);
  assert.equal(aliceDel.ok, true);
  assert.equal(store.listForUser(alice).length, 0);
});
