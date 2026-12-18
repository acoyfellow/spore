import assert from "node:assert/strict";
import test from "node:test";
import {
  ensureArtifactsRepo,
  forkArtifactsRepo,
  getArtifactsGitStatus,
  importRemoteToArtifacts,
  isArtifactsBound,
  mintArtifactsGitToken,
  proxyArtifactsGitHttp,
  readArtifactsTreeFiles,
  repoKey,
  resolveArtifactsRepoName,
  toArtifactsRepoName,
} from "../src/artifacts-git.mjs";

const ENC = new TextEncoder();

function createMockArtifactsEnv() {
  const repos = new Map();
  const makeRepoCapability = (name) => ({
    async info() {
      const rec = repos.get(name);
      if (!rec) {
        const err = new Error("Repository not found");
        err.code = "NOT_FOUND";
        throw err;
      }
      return { ...rec.info };
    },
    async createToken(scope = "write", ttl = 3600) {
      const rec = repos.get(name);
      if (!rec) {throw new Error("NOT_FOUND");}
      const tok = {
        id: `tok_${rec.tokens.length + 1}`,
        plaintext: `art_${name}_${scope}_${rec.tokens.length + 1}`,
        scope,
        expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
      };
      rec.tokens.push(tok);
      return tok;
    },
    async log({ limit = 15 } = {}) {
      const rec = repos.get(name);
      return rec ? rec.commits.slice(0, limit) : [];
    },
    async readTree(hash) {
      const rec = repos.get(name);
      return rec?.trees.get(hash) || null;
    },
    async readBlob(hash) {
      const rec = repos.get(name);
      const bytes = rec?.blobs.get(hash);
      return bytes ? new Blob([bytes]) : null;
    },
    async fork(targetName) {
      const src = repos.get(name);
      if (!src) {throw new Error("NOT_FOUND");}
      const forked = {
        info: {
          id: `id_${targetName}`,
          name: targetName,
          defaultBranch: src.info.defaultBranch,
          remote: `https:${String.fromCharCode(47, 47)}artifacts.internal/spore/${targetName}.git`,
          createdAt: "2026-12-09T00:00:00.000Z",
          updatedAt: "2026-12-09T00:00:00.000Z",
          lastPushAt: src.info.lastPushAt,
        },
        tokens: [],
        commits: [...src.commits],
        trees: new Map(src.trees),
        blobs: new Map(src.blobs),
      };
      repos.set(targetName, forked);
      return { ...forked.info, token: `art_${targetName}_init` };
    },
  });

  return {
    repos,
    env: {
      ARTIFACTS: {
        async get(name) {
          return makeRepoCapability(name);
        },
        async create(name, opts = {}) {
          const rec = {
            info: {
              id: `id_${name}`,
              name,
              description: opts.description || "",
              defaultBranch: opts.setDefaultBranch || "main",
              remote: `https:${String.fromCharCode(47, 47)}artifacts.internal/spore/${name}.git`,
              createdAt: "2026-12-09T00:00:00.000Z",
              updatedAt: "2026-12-09T00:00:00.000Z",
              lastPushAt: null,
            },
            tokens: [],
            commits: [],
            trees: new Map(),
            blobs: new Map(),
          };
          repos.set(name, rec);
          return { ...rec.info, token: `art_${name}_init` };
        },
        async import({ target }) {
          const name = target.name;
          await this.create(name, target.opts || {});
          return { name, remote: repos.get(name).info.remote, defaultBranch: "main" };
        },
      },
    },
  };
}

test("toArtifactsRepoName preserves scoped DO names and sanitizes unsafe characters", () => {
  assert.equal(toArtifactsRepoName("u-7459fb19--sec-patch.git"), "u-7459fb19--sec-patch");
  assert.equal(toArtifactsRepoName("mcp--issue-329"), "mcp--issue-329");
  assert.equal(toArtifactsRepoName(`${String.fromCharCode(47, 47, 47)}bad space/name`), "bad-space-name");
  assert.equal(isArtifactsBound({}), false);
});

test("ensureArtifactsRepo creates lazily, reuses existing repos, and supports fork, status, and token minting", async () => {
  const { env, repos } = createMockArtifactsEnv();
  assert.equal(isArtifactsBound(env), true);

  const first = await ensureArtifactsRepo(env, "u-7459fb19--sec-patch");
  assert.equal(first.ok, true);
  assert.equal(first.created, true);
  assert.equal(first.repoName, "u-7459fb19--sec-patch");

  const second = await ensureArtifactsRepo(env, "u-7459fb19--sec-patch");
  assert.equal(second.ok, true);
  assert.equal(second.created, false);

  const rec = repos.get("u-7459fb19--sec-patch");
  rec.commits.push({
    hash: "a".repeat(40),
    treeHash: "b".repeat(40),
    message: "fix: enforce git RBAC",
    author: { name: "Jordan", email: "jordan@example.test" },
    committer: { name: "Jordan", email: "jordan@example.test" },
    parents: [],
    authoredAt: 1796800000,
    committedAt: 1796800000,
  });
  rec.trees.set("b".repeat(40), [
    { name: "src", mode: "040000", hash: "c".repeat(40), type: "tree" },
    { name: "README.md", mode: "100644", hash: "d".repeat(40), type: "blob" },
  ]);
  rec.trees.set("c".repeat(40), [
    { name: "index.mjs", mode: "100644", hash: "e".repeat(40), type: "blob" },
  ]);
  rec.blobs.set("d".repeat(40), ENC.encode("# Spore\n"));
  rec.blobs.set("e".repeat(40), ENC.encode("export default {};\n"));

  const treeOut = await readArtifactsTreeFiles({ repo: second.repo, ref: "main" });
  assert.equal(treeOut.ok, true);
  assert.equal(treeOut.headOid, "a".repeat(40));
  assert.deepEqual(Object.keys(treeOut.files).sort(), ["README.md", "src/index.mjs"]);

  const status = await getArtifactsGitStatus(env, "u-7459fb19--sec-patch");
  assert.equal(status.ok, true);
  assert.equal(status.backend, "cloudflare-artifacts");
  assert.equal(status.commits.length, 1);
  assert.equal(status.commits[0].message, "fix: enforce git RBAC");

  const tok = await mintArtifactsGitToken(env, "u-7459fb19--sec-patch", { scope: "read", ttl: 120 });
  assert.equal(tok.ok, true);
  assert.equal(tok.scope, "read");
  assert.ok(tok.token.startsWith("art_u-7459fb19--sec-patch_read_"));

  const forked = await forkArtifactsRepo(env, "u-7459fb19--sec-patch", "u-7459fb19--sec-patch-fork");
  assert.equal(forked.ok, true);
  assert.equal(repos.get("u-7459fb19--sec-patch-fork").commits.length, 1);

  const imported = await importRemoteToArtifacts(env, {
    url: `https:${String.fromCharCode(47, 47)}example.test/org/repo.git`,
    branch: "main",
    boxName: "imported-repo",
  });
  assert.equal(imported.ok, true);
  assert.equal(imported.repoName, "imported-repo");
});

test("proxyArtifactsGitHttp forwards Git Smart HTTP with Basic token, seeds initial files, and syncs workspace on push", async () => {
  const { env, repos } = createMockArtifactsEnv();
  const seenCalls = [];
  let syncedResult = null;

  const fetchImpl = async (targetUrl, init) => {
    seenCalls.push({
      url: String(targetUrl),
      method: init.method,
      auth: init.headers.get("authorization"),
      proto: init.headers.get("git-protocol"),
    });
    if (String(targetUrl).endsWith("/git-receive-pack")) {
      const rec = repos.get("u-7459fb19--live-git");
      rec.commits.unshift({
        hash: "f".repeat(40),
        treeHash: "1".repeat(40),
        message: "pushed feature commit",
        author: { name: "Jordan", email: "jordan@example.test" },
        committer: { name: "Jordan", email: "jordan@example.test" },
        parents: [],
        authoredAt: 1796800100,
        committedAt: 1796800100,
      });
      rec.trees.set("1".repeat(40), [{ name: "patch.txt", mode: "100644", hash: "2".repeat(40), type: "blob" }]);
      rec.blobs.set("2".repeat(40), ENC.encode("real-git-branch\n"));
      return new Response("000eunpack ok\n0000", {
        status: 200,
        headers: { "content-type": "application/x-git-receive-pack-result" },
      });
    }
    return new Response("001e# service=git-upload-pack\n0000", {
      status: 200,
      headers: { "content-type": "application/x-git-upload-pack-advertisement" },
    });
  };

  const infoUrl = new URL(`https:${String.fromCharCode(47, 47)}spore.customer0.dev/git/u-7459fb19--live-git.git/info/refs?service=git-upload-pack`);
  const infoRes = await proxyArtifactsGitHttp({
    env,
    boxName: "u-7459fb19--live-git",
    action: "info/refs",
    request: new Request(infoUrl, { method: "GET", headers: { "git-protocol": "version=2" } }),
    url: infoUrl,
    isWrite: false,
    seedFileMap: new Map([["README.md", ENC.encode("# Seeded\n")]]),
    fetchImpl,
  });
  assert.equal(infoRes.ok, true);
  assert.equal(infoRes.response.status, 200);
  assert.equal(infoRes.response.headers.get("x-spore-git-backend"), "cloudflare-artifacts");
  assert.equal(seenCalls.length, 2);
  assert.ok(seenCalls[0].url.endsWith("/git-receive-pack"));
  assert.ok(seenCalls[1].url.endsWith("/info/refs?service=git-upload-pack"));
  assert.equal(seenCalls[1].proto, "version=2");

  const pushUrl = new URL(`https:${String.fromCharCode(47, 47)}spore.customer0.dev/git/u-7459fb19--live-git.git/git-receive-pack`);
  const pushRes = await proxyArtifactsGitHttp({
    env,
    boxName: "u-7459fb19--live-git",
    action: "git-receive-pack",
    request: new Request(pushUrl, { method: "POST", body: ENC.encode("PACK") }),
    url: pushUrl,
    isWrite: true,
    onSyncWorkspace: async (synced) => {
      syncedResult = synced;
    },
    fetchImpl,
  });
  assert.equal(pushRes.ok, true);
  assert.equal(pushRes.response.status, 200);
  assert.equal(syncedResult.headOid, "f".repeat(40));
  assert.equal(new TextDecoder().decode(syncedResult.files["patch.txt"]), "real-git-branch\n");
});

test("repoKey produces collision-free 70-char keys and resolveArtifactsRepoName prefers immutable repoId", async () => {
  const k1 = await repoKey("repo-id-1");
  const k2 = await repoKey("repo-id-2");
  assert.match(k1, /^spore-[0-9a-f]{64}$/);
  assert.notEqual(k1, k2);
  assert.equal(await repoKey("abc"), "spore-ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  await assert.rejects(repoKey(""), TypeError);
  await assert.rejects(repoKey("bad id"), TypeError);
  assert.equal(await resolveArtifactsRepoName({ boxName: "a/b", repoId: "uuid-1" }), await repoKey("uuid-1"));
  assert.equal(await resolveArtifactsRepoName({ boxName: "u-1--box" }), "u-1--box");
});

test("proxyArtifactsGitHttp skips onSyncWorkspace for non-default branch pushes", async () => {
  const { env, repos } = createMockArtifactsEnv();
  let syncCalled = false;
  const fetchImpl = async () => new Response("000eunpack ok\n0000", {
    status: 200,
    headers: { "content-type": "application/x-git-receive-pack-result" },
  });
  const pushUrl = new URL(`https:${String.fromCharCode(47, 47)}spore.customer0.dev/git/u-1--branch.git/git-receive-pack`);
  const res = await proxyArtifactsGitHttp({
    env,
    boxName: "u-1--branch",
    action: "git-receive-pack",
    request: new Request(pushUrl, { method: "POST", body: ENC.encode("PACK") }),
    url: pushUrl,
    isWrite: true,
    refUpdates: [{ oldOid: "0".repeat(40), newOid: "a".repeat(40), ref: "refs/heads/feature" }],
    onSyncWorkspace: async () => { syncCalled = true; },
    fetchImpl,
  });
  assert.equal(res.ok, true);
  assert.equal(syncCalled, false);
  assert.ok(repos.has("u-1--branch"));
});

test("workspace sync refuses incomplete snapshots", async () => {
  const repo = { log: async () => [{hash: 'abc', treeHash: 'tree'}], readTree: async () => null };
  await assert.rejects(readArtifactsTreeFiles({repo}), /Incomplete tree/);
  repo.readTree = async () => [{type: 'blob', name: 'a'}];
  repo.readBlob = async () => null;
  await assert.rejects(readArtifactsTreeFiles({repo}), /Incomplete file/);
});
