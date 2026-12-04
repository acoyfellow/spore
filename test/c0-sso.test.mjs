import test from "node:test";
import assert from "node:assert/strict";
import {
  buildOAuthStartResponse,
  handleLogoutResponse,
  resolveIdentity,
  signTokenPayload,
} from "../src/auth.mjs";

test("shared customer0.dev OAuth broker redirect and c0_session cross-subdomain cookie", async () => {
  const env = {
    C0_AUTH_ORIGIN: "https://customer0.dev",
    C0_SESSION_SECRET: "shared-c0-session-secret",
    SPORE_ADMIN_EMAILS: "owner@example.test",
  };
  const startRes = await buildOAuthStartResponse(
    new Request("https://spore.customer0.dev/auth/login?next=/new&scope=user-details.read+workers-r2.write"),
    env
  );
  assert.equal(startRes.status, 302);
  const loc = new URL(startRes.headers.get("location"));
  assert.equal(loc.origin, "https://customer0.dev");
  assert.equal(loc.pathname, "/oauth/start");
  assert.equal(loc.searchParams.get("next"), "https://spore.customer0.dev/new");
  assert.equal(loc.searchParams.get("scope"), "user-details.read workers-r2.write");

  const token = await signTokenPayload(
    { sub: "u-9", email: "owner@example.test", name: "owner", provider: "cloudflare-oauth", exp: Date.now() + 60000 },
    env.C0_SESSION_SECRET
  );
  const id = await resolveIdentity(
    new Request("https://spore.customer0.dev/api/auth/me", {
      headers: { cookie: `c0_session=${token}` },
    }),
    env
  );
  assert.equal(id.authenticated, true);
  assert.equal(id.authMode, "c0-session");
  assert.equal(id.user.isAdmin, true);
  assert.equal(id.user.email, "owner@example.test");

  const outRes = handleLogoutResponse(new Request("https://spore.customer0.dev/auth/logout", { method: "POST" }));
  const setCookies = outRes.headers.getSetCookie
    ? outRes.headers.getSetCookie()
    : [outRes.headers.get("set-cookie") || ""];
  assert.ok(setCookies.some((c) => c.includes("c0_session=") && c.includes("Domain=.customer0.dev")));
});
