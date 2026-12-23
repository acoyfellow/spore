import test from "node:test";
import assert from "node:assert/strict";
import { maybeAutoCreateOnGitPush } from "../src/git-push-create.mjs";

const notFound = { ok: false, status: 404, code: "NOT_FOUND" };

test("auto-creates private repo on authenticated owner git-token push", async () => {
  const createdCalls = [];
  const res = await maybeAutoCreateOnGitPush({
    isWrite: true,
    target: notFound,
    box: "blood-objects",
    routeOwner: "acoyfellow",
    resolveIdentity: async () => ({
      authenticated: true,
      authMode: "git-token",
      user: { email: "git@spore.internal", sub: "acoyfellow", isAdmin: true },
    }),
    getProfile: async (key, val) => {
      assert.equal(key, "handle");
      assert.equal(val, "acoyfellow");
      return { email: "jcoeyman@cloudflare.com", handle: "acoyfellow" };
    },
    createSpore: async (owner, body) => {
      createdCalls.push({ owner, body });
      return { ok: true, box: { name: body.name } };
    },
    resolveTarget: async () => ({ ok: true, box: "u-abc--blood-objects", record: { name: "blood-objects" } }),
  });
  assert.equal(res.ok, true);
  assert.equal(res.box, "u-abc--blood-objects");
  assert.equal(createdCalls.length, 1);
  assert.equal(createdCalls[0].owner.user.email, "jcoeyman@cloudflare.com");
  assert.deepEqual(createdCalls[0].body, {
    name: "blood-objects",
    visibility: "private",
    runtime: "linux-do",
    description: "",
  });
});

test("fails closed on read, unauthenticated, crew-passport, wrong owner, or invalid name", async () => {
  let called = 0;
  const base = {
    isWrite: true,
    target: notFound,
    box: "blood-objects",
    routeOwner: "acoyfellow",
    resolveIdentity: async () => ({
      authenticated: true,
      authMode: "git-token",
      user: { email: "git@spore.internal", sub: "acoyfellow", isAdmin: true },
    }),
    getProfile: async () => ({ email: "jcoeyman@cloudflare.com", handle: "acoyfellow" }),
    createSpore: async () => {
      called += 1;
      return { ok: true };
    },
    resolveTarget: async () => ({ ok: true }),
  };

  assert.equal((await maybeAutoCreateOnGitPush({ ...base, isWrite: false })).code, "NOT_FOUND");
  assert.equal((await maybeAutoCreateOnGitPush({ ...base, resolveIdentity: async () => ({ authenticated: false }) })).code, "NOT_FOUND");
  assert.equal((await maybeAutoCreateOnGitPush({ ...base, resolveIdentity: async () => ({ authenticated: true, authMode: "crew-passport", agent: { agentId: "a1" }, user: { email: "a@b.c" } }) })).code, "NOT_FOUND");
  assert.equal((await maybeAutoCreateOnGitPush({ ...base, routeOwner: "otheruser" })).code, "NOT_FOUND");
  assert.equal((await maybeAutoCreateOnGitPush({ ...base, box: "../escape" })).code, "NOT_FOUND");
  assert.equal(called, 0);
});
