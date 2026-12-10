import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ejectGitHubIntoGitEngine,
  getGitEngineHealth,
  getGitEngineRepoStatus,
  hasGitEngine,
  proxyGitEngineSmartHttp,
  repackGitEngineRepo,
} from "../src/git-engine.mjs";

const SLASH = String.fromCharCode(47);
const ORIGIN = ["https:", "", "spore.customer0.dev"].join(SLASH);

describe("git-engine service binding bridge", () => {
  it("degrades cleanly when GIT_ENGINE is unbound", async () => {
    assert.equal(hasGitEngine({}), false);

    const health = await getGitEngineHealth({});
    assert.equal(health.ok, true);
    assert.equal(health.bound, false);
    assert.equal(health.engine, "fallback-js");

    const status = await getGitEngineRepoStatus({}, "demo");
    assert.equal(status.ok, false);
    assert.equal(status.available, false);

    const repack = await repackGitEngineRepo({}, "demo");
    assert.equal(repack.ok, false);
    assert.equal(repack.status, 503);

    const proxied = await proxyGitEngineSmartHttp({
      env: {},
      boxName: "demo",
      action: "info/refs",
      request: new Request(`${ORIGIN}/git/demo.git/info/refs?service=git-upload-pack`),
      url: new URL(`${ORIGIN}/git/demo.git/info/refs?service=git-upload-pack`),
      isWrite: false,
    });
    assert.equal(proxied.ok, false);
    assert.equal(proxied.fallback, true);
  });

  it("proxies Smart HTTP, status, repack, and GitHub full-history eject when bound", async () => {
    const seen = [];
    const env = {
      GIT_ENGINE: {
        async fetch(req) {
          const u = new URL(req.url);
          seen.push({ method: req.method, path: u.pathname, search: u.search });
          if (u.pathname === "/health") {
            return Response.json({
              ok: true,
              worker: "spore-git",
              engine: "libgit2-v1.9.7-wasm",
              persistent: true,
            });
          }
          if (u.pathname === "/repo/my-box/status") {
            return Response.json({
              ok: true,
              exists: true,
              name: "my-box",
              persistent: true,
              deleted: false,
              upstreamSync: "none",
              headRef: "refs/heads/main",
              headOid: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
              refs: [{ refname: "refs/heads/main", oid: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" }],
              objects: 12,
              packBytes: 4096,
              repackCount: 1,
              refusedExpiryAlarms: 2,
              engine: "libgit2-v1.9.7-wasm",
            });
          }
          if (u.pathname === "/repo/my-box/repack" && req.method === "POST") {
            return Response.json({
              ok: true,
              name: "my-box",
              persistent: true,
              deleted: false,
              objects: 12,
              beforeBytes: 4096,
              afterBytes: 2800,
              savedBytes: 1296,
              repackCount: 2,
              elapsedMs: 9,
              engine: "libgit2-v1.9.7-wasm",
            });
          }
          if (u.pathname === "/repo/my-box/eject-github" && req.method === "POST") {
            const payload = await req.json();
            assert.equal(payload.owner, "octocat");
            assert.equal(payload.repo, "Hello-World");
            return Response.json({
              ok: true,
              persistent: true,
              deleted: false,
              upstreamSync: "none",
              source: "octocat/Hello-World",
              headRef: "refs/heads/master",
              headOid: "7fd1a60b01f91b314f59955a4e4d4e80d8edf11d",
              refs: [{ refname: "refs/heads/master", oid: "7fd1a60b01f91b314f59955a4e4d4e80d8edf11d" }],
              objects: 13,
              inputBytes: 1586,
              packBytes: 1586,
              elapsedMs: 420,
              engine: "libgit2-v1.9.7-wasm",
            });
          }
          if (u.pathname === "/repo/missing-box/info/refs") {
            return new Response("Not initialized", { status: 404 });
          }
          if (u.pathname === "/repo/my-box/info/refs") {
            return new Response("001e# service=git-upload-pack\n0000", {
              status: 200,
              headers: { "content-type": "application/x-git-upload-pack-advertisement" },
            });
          }
          return new Response("Not Found", { status: 404 });
        },
      },
    };

    assert.equal(hasGitEngine(env), true);

    const health = await getGitEngineHealth(env);
    assert.equal(health.ok, true);
    assert.equal(health.bound, true);
    assert.equal(health.persistent, true);

    const status = await getGitEngineRepoStatus(env, "my-box");
    assert.equal(status.exists, true);
    assert.equal(status.persistent, true);
    assert.equal(status.deleted, false);
    assert.equal(status.objects, 12);
    assert.equal(status.refusedExpiryAlarms, 2);

    const repacked = await repackGitEngineRepo(env, "my-box", ORIGIN);
    assert.equal(repacked.ok, true);
    assert.equal(repacked.objects, 12);
    assert.equal(repacked.savedBytes, 1296);
    assert.equal(repacked.deleted, false);

    const ejected = await ejectGitHubIntoGitEngine(env, "my-box", {
      owner: "octocat",
      repo: "Hello-World",
      origin: ORIGIN,
    });
    assert.equal(ejected.ok, true);
    assert.equal(ejected.persistent, true);
    assert.equal(ejected.upstreamSync, "none");
    assert.equal(ejected.objects, 13);

    const missFallback = await proxyGitEngineSmartHttp({
      env,
      boxName: "missing-box",
      action: "info/refs",
      request: new Request(`${ORIGIN}/git/missing-box.git/info/refs?service=git-upload-pack`),
      url: new URL(`${ORIGIN}/git/missing-box.git/info/refs?service=git-upload-pack`),
      isWrite: false,
    });
    assert.equal(missFallback.ok, false);
    assert.equal(missFallback.fallback, true);

    const hit = await proxyGitEngineSmartHttp({
      env,
      boxName: "my-box",
      action: "info/refs",
      request: new Request(`${ORIGIN}/git/my-box.git/info/refs?service=git-upload-pack`),
      url: new URL(`${ORIGIN}/git/my-box.git/info/refs?service=git-upload-pack`),
      isWrite: false,
    });
    assert.equal(hit.ok, true);
    assert.equal(hit.response.status, 200);
    assert.equal(hit.response.headers.get("x-spore-git-engine"), "wasm-persistent");
    assert.equal(seen.length, 6);
  });
});
