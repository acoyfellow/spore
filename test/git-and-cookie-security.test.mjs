import assert from "node:assert/strict";
import test from "node:test";
import {
  extractBasicAuthToken,
  ownerScopeHash,
  parseCookies,
  resolveIdentity,
  signTokenPayload,
} from "../src/auth.mjs";
import { BoxRegistryStore, canManageBox, canReadBox } from "../src/box-registry.mjs";
import { authorizeGitRequest } from "../src/git-smart-http.mjs";

const TEST_ENV = {
  SPORE_SESSION_SECRET: "git-cookie-security-test-secret-987654321",
  SPORE_AUTH_TOKEN: "spore-test-static-api-key-value",
  SPORE_ADMIN_EMAILS: "admin@example.test",
};

function makeBasicHeader(user, pass) {
  return `Basic ${btoa(`${user}:${pass}`)}`;
}

function makeRegistryResolver(registry) {
  return async function resolveTarget(rawBox, request, env, { requireManage = false } = {}) {
    const cleanRaw = String(rawBox || "").trim();
    const identity = await resolveIdentity(request, env);
    let record = null;
    if (identity?.authenticated && identity?.user?.email) {
      record = registry.findForOwnerAndName(identity.user.email, cleanRaw);
    }
    if (!record) {
      record = registry.findPublicOrByIdOrName(cleanRaw);
    }
    if (record) {
      const readCheck = canReadBox(record, identity);
      const manageCheck = canManageBox(record, identity);
      if (!readCheck.allow) {
        return { ok: false, status: readCheck.status, code: readCheck.code, error: readCheck.error };
      }
      if (requireManage && !manageCheck.allow) {
        return { ok: false, status: manageCheck.status, code: manageCheck.code, error: manageCheck.error };
      }
      return { ok: true, box: record.doName, record, identity };
    }
    if (/^u-[0-9a-f]{8,32}--/i.test(cleanRaw)) {
      if (!identity?.authenticated || !identity?.user) {
        return { ok: false, status: 401, code: "AUTH_REQUIRED", error: "Private box requires sign-in." };
      }
      if (!identity.user.isAdmin) {
        const expectedPrefix = `${await ownerScopeHash(identity.user.email)}--`;
        if (!cleanRaw.toLowerCase().startsWith(expectedPrefix.toLowerCase())) {
          return { ok: false, status: 403, code: "FORBIDDEN_PRIVATE_BOX", error: "Forbidden." };
        }
      }
    }
    return { ok: true, box: cleanRaw, record: null, identity };
  };
}

test("parseCookies trims only ASCII SP/HTAB and rejects Unicode/C0 Cookie Chaos smuggling", () => {
  const normal = parseCookies(" \tspore_session=abc.123\t ;  theme=dark ");
  assert.equal(normal.get("spore_session"), "abc.123");
  assert.equal(normal.get("theme"), "dark");

  const nbspHost = parseCookies("\u00A0__Host-c0_session=evil; c0_session=real");
  assert.equal(nbspHost.has("__Host-c0_session"), false);
  assert.equal(nbspHost.get("c0_session"), "real");

  const bomSession = parseCookies("\uFEFFspore_session=evil");
  assert.equal(bomSession.has("spore_session"), false);
  assert.equal(bomSession.size, 0);

  const vtSession = parseCookies("\u000Bspore_session=evil; \u000Cc0_session=evil");
  assert.equal(vtSession.size, 0);

  const unicodeSpace = parseCookies("\u2000spore_session=evil; \u2028c0_session=evil");
  assert.equal(unicodeSpace.size, 0);

  const crlfValue = parseCookies("spore_session=good\r\nInjected=1");
  assert.equal(crlfValue.has("spore_session"), false);
});

test("parseCookies and resolveIdentity fail closed on duplicate cookies", async () => {
  const validTok = await signTokenPayload(
    { sub: "u-alice", email: "alice@example.test", name: "Alice", provider: "cloudflare-oauth", exp: Date.now() + 60_000 },
    TEST_ENV.SPORE_SESSION_SECRET
  );

  const dupNonSensitive = parseCookies("pref=a; theme=dark; pref=b");
  assert.equal(dupNonSensitive.has("pref"), false);
  assert.equal(dupNonSensitive.get("theme"), "dark");

  const dupHost = parseCookies("__Host-token=one; theme=dark; __Host-token=two");
  assert.equal(dupHost.size, 0);

  const dupSessionFirst = new Request("https://spore.example.test/api/auth/me", {
    headers: { cookie: `spore_session=forged; spore_session=${validTok}` },
  });
  const resFirst = await resolveIdentity(dupSessionFirst, TEST_ENV);
  assert.equal(resFirst.authenticated, false);

  const dupSessionSecond = new Request("https://spore.example.test/api/auth/me", {
    headers: { cookie: `spore_session=${validTok}; spore_session=forged` },
  });
  const resSecond = await resolveIdentity(dupSessionSecond, TEST_ENV);
  assert.equal(resSecond.authenticated, false);

  const dupSharedWithFallback = new Request("https://spore.example.test/api/auth/me", {
    headers: { cookie: `c0_session=evil1; c0_session=evil2; spore_session=${validTok}` },
  });
  const resFallback = await resolveIdentity(dupSharedWithFallback, TEST_ENV);
  assert.equal(resFallback.authenticated, false);
});

test("extractBasicAuthToken and resolveIdentity support Git HTTP Basic auth with session or static token", async () => {
  const aliceTok = await signTokenPayload(
    { sub: "u-alice", email: "alice@example.test", name: "Alice", provider: "cloudflare-oauth", exp: Date.now() + 60_000 },
    TEST_ENV.SPORE_SESSION_SECRET
  );

  const reqSessionBasic = new Request("https://spore.example.test/git/sec-patch.git/info/refs?service=git-upload-pack", {
    headers: { authorization: makeBasicHeader("spore", aliceTok) },
  });
  assert.equal(extractBasicAuthToken(reqSessionBasic), aliceTok);
  const idSession = await resolveIdentity(reqSessionBasic, TEST_ENV);
  assert.equal(idSession.authenticated, true);
  assert.equal(idSession.authMode, "token-session");
  assert.equal(idSession.user.email, "alice@example.test");

  const reqStaticBasic = new Request("https://spore.example.test/git/sec-patch.git/info/refs?service=git-upload-pack", {
    headers: { authorization: makeBasicHeader("x-token", TEST_ENV.SPORE_AUTH_TOKEN) },
  });
  const idStatic = await resolveIdentity(reqStaticBasic, TEST_ENV);
  assert.equal(idStatic.authenticated, true);
  assert.equal(idStatic.authMode, "bearer-token");
  assert.equal(idStatic.user.isAdmin, true);

  const reqWrongBasic = new Request("https://spore.example.test/git/sec-patch.git/info/refs?service=git-upload-pack", {
    headers: { authorization: makeBasicHeader("spore", "wrong-secret") },
  });
  const idWrong = await resolveIdentity(reqWrongBasic, TEST_ENV);
  assert.equal(idWrong.authenticated, false);
});

test("authorizeGitRequest fails closed on unauthenticated and non-owner clone/push to private boxes by name and doName", async () => {
  const registry = new BoxRegistryStore(null);
  const resolveTarget = makeRegistryResolver(registry);

  const aliceId = {
    authenticated: true,
    user: { sub: "u-alice", email: "alice@example.test", name: "Alice", isAdmin: false, role: "user" },
  };
  const createdPriv = await registry.createBox({
    name: "sec-patch",
    visibility: "private",
    sharedWith: ["carol@example.test"],
    identity: aliceId,
  });
  assert.equal(createdPriv.ok, true);
  const privDoName = createdPriv.record.doName;

  const createdPub = await registry.createBox({
    name: "public-demo",
    visibility: "public",
    identity: aliceId,
  });
  assert.equal(createdPub.ok, true);

  const aliceTok = await signTokenPayload(
    { sub: "u-alice", email: "alice@example.test", name: "Alice", provider: "cloudflare-oauth", exp: Date.now() + 60_000 },
    TEST_ENV.SPORE_SESSION_SECRET
  );
  const bobTok = await signTokenPayload(
    { sub: "u-bob", email: "bob@example.test", name: "Bob", provider: "cloudflare-oauth", exp: Date.now() + 60_000 },
    TEST_ENV.SPORE_SESSION_SECRET
  );
  const carolTok = await signTokenPayload(
    { sub: "u-carol", email: "carol@example.test", name: "Carol", provider: "cloudflare-oauth", exp: Date.now() + 60_000 },
    TEST_ENV.SPORE_SESSION_SECRET
  );

  for (const targetRef of ["sec-patch", privDoName]) {
    const anonInfoUpload = await authorizeGitRequest({
      box: targetRef,
      action: "info/refs",
      service: "git-upload-pack",
      request: new Request(`https://spore.example.test/git/${targetRef}.git/info/refs?service=git-upload-pack`),
      env: TEST_ENV,
      resolveTarget,
    });
    assert.equal(anonInfoUpload.ok, false);
    assert.equal(anonInfoUpload.response.status, 401);
    assert.equal(anonInfoUpload.response.headers.get("www-authenticate"), 'Basic realm="Spore Git", charset="UTF-8"');

    const anonUpload = await authorizeGitRequest({
      box: targetRef,
      action: "git-upload-pack",
      request: new Request(`https://spore.example.test/git/${targetRef}.git/git-upload-pack`, { method: "POST" }),
      env: TEST_ENV,
      resolveTarget,
    });
    assert.equal(anonUpload.ok, false);
    assert.equal(anonUpload.response.status, 401);

    const anonInfoPush = await authorizeGitRequest({
      box: targetRef,
      action: "info/refs",
      service: "git-receive-pack",
      request: new Request(`https://spore.example.test/git/${targetRef}.git/info/refs?service=git-receive-pack`),
      env: TEST_ENV,
      resolveTarget,
    });
    assert.equal(anonInfoPush.ok, false);
    assert.equal(anonInfoPush.response.status, 401);

    const anonPush = await authorizeGitRequest({
      box: targetRef,
      action: "git-receive-pack",
      request: new Request(`https://spore.example.test/git/${targetRef}.git/git-receive-pack`, { method: "POST" }),
      env: TEST_ENV,
      resolveTarget,
    });
    assert.equal(anonPush.ok, false);
    assert.equal(anonPush.response.status, 401);

    const bobClone = await authorizeGitRequest({
      box: targetRef,
      action: "git-upload-pack",
      request: new Request(`https://spore.example.test/git/${targetRef}.git/git-upload-pack`, {
        method: "POST",
        headers: { authorization: makeBasicHeader("bob", bobTok) },
      }),
      env: TEST_ENV,
      resolveTarget,
    });
    assert.equal(bobClone.ok, false);
    assert.equal(bobClone.response.status, 403);

    const bobPush = await authorizeGitRequest({
      box: targetRef,
      action: "git-receive-pack",
      request: new Request(`https://spore.example.test/git/${targetRef}.git/git-receive-pack`, {
        method: "POST",
        headers: { authorization: makeBasicHeader("bob", bobTok) },
      }),
      env: TEST_ENV,
      resolveTarget,
    });
    assert.equal(bobPush.ok, false);
    assert.equal(bobPush.response.status, 403);
  }

  const carolClone = await authorizeGitRequest({
    box: privDoName,
    action: "git-upload-pack",
    request: new Request(`https://spore.example.test/git/${privDoName}.git/git-upload-pack`, {
      method: "POST",
      headers: { authorization: makeBasicHeader("carol", carolTok) },
    }),
    env: TEST_ENV,
    resolveTarget,
  });
  assert.equal(carolClone.ok, true);
  assert.equal(carolClone.box, privDoName);

  const carolPush = await authorizeGitRequest({
    box: privDoName,
    action: "git-receive-pack",
    request: new Request(`https://spore.example.test/git/${privDoName}.git/git-receive-pack`, {
      method: "POST",
      headers: { authorization: makeBasicHeader("carol", carolTok) },
    }),
    env: TEST_ENV,
    resolveTarget,
  });
  assert.equal(carolPush.ok, false);
  assert.equal(carolPush.response.status, 403);

  const aliceClone = await authorizeGitRequest({
    box: "sec-patch",
    action: "git-upload-pack",
    request: new Request("https://spore.example.test/git/sec-patch.git/git-upload-pack", {
      method: "POST",
      headers: { authorization: makeBasicHeader("alice", aliceTok) },
    }),
    env: TEST_ENV,
    resolveTarget,
  });
  assert.equal(aliceClone.ok, true);
  assert.equal(aliceClone.box, privDoName);

  const alicePush = await authorizeGitRequest({
    box: "sec-patch",
    action: "git-receive-pack",
    request: new Request("https://spore.example.test/git/sec-patch.git/git-receive-pack", {
      method: "POST",
      headers: { authorization: makeBasicHeader("alice", aliceTok) },
    }),
    env: TEST_ENV,
    resolveTarget,
  });
  assert.equal(alicePush.ok, true);
  assert.equal(alicePush.box, privDoName);

  const pubAnonClone = await authorizeGitRequest({
    box: "public-demo",
    action: "info/refs",
    service: "git-upload-pack",
    request: new Request("https://spore.example.test/git/public-demo.git/info/refs?service=git-upload-pack"),
    env: TEST_ENV,
    resolveTarget,
  });
  assert.equal(pubAnonClone.ok, true);

  const pubAnonPush = await authorizeGitRequest({
    box: "public-demo",
    action: "info/refs",
    service: "git-receive-pack",
    request: new Request("https://spore.example.test/git/public-demo.git/info/refs?service=git-receive-pack"),
    env: TEST_ENV,
    resolveTarget,
  });
  assert.equal(pubAnonPush.ok, false);
  assert.equal(pubAnonPush.response.status, 401);

  const pubBobPush = await authorizeGitRequest({
    box: "public-demo",
    action: "git-receive-pack",
    request: new Request("https://spore.example.test/git/public-demo.git/git-receive-pack", {
      method: "POST",
      headers: { authorization: makeBasicHeader("bob", bobTok) },
    }),
    env: TEST_ENV,
    resolveTarget,
  });
  assert.equal(pubBobPush.ok, false);
  assert.equal(pubBobPush.response.status, 403);

  const guessedDoAnon = await authorizeGitRequest({
    box: "u-deadbeef--secret",
    action: "info/refs",
    service: "git-upload-pack",
    request: new Request("https://spore.example.test/git/u-deadbeef--secret.git/info/refs?service=git-upload-pack"),
    env: TEST_ENV,
    resolveTarget,
  });
  assert.equal(guessedDoAnon.ok, false);
  assert.equal(guessedDoAnon.response.status, 401);

  const guessedDoBob = await authorizeGitRequest({
    box: "u-deadbeef--secret",
    action: "info/refs",
    service: "git-upload-pack",
    request: new Request("https://spore.example.test/git/u-deadbeef--secret.git/info/refs?service=git-upload-pack", {
      headers: { authorization: makeBasicHeader("bob", bobTok) },
    }),
    env: TEST_ENV,
    resolveTarget,
  });
  assert.equal(guessedDoBob.ok, false);
  assert.equal(guessedDoBob.response.status, 403);

  const anonUnregisteredPush = await authorizeGitRequest({
    box: "scratch-unregistered",
    action: "git-receive-pack",
    request: new Request("https://spore.example.test/git/scratch-unregistered.git/git-receive-pack", { method: "POST" }),
    env: TEST_ENV,
    resolveTarget,
  });
  assert.equal(anonUnregisteredPush.ok, false);
  assert.equal(anonUnregisteredPush.response.status, 401);
});
