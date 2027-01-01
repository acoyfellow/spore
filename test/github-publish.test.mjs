import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  buildPublishManifest,
  classifyDrift,
  createGitHubAppVault,
  githubSyncStatus,
  publishToGitHub,
} from "../src/github-publish.mjs";
import {
  buildWorkspaceGitObjects,
  extractFilesFromCommit,
  pktLine,
  unpackPackfile,
} from "../src/git-smart-http.mjs";

const TOKEN = "ghs_test_installation_token_never_leak_me";
const GZ = new Uint8Array(638);
for (let i = 0; i < GZ.length; i += 1) {GZ[i] = (i * 37 + 11) % 256;}
GZ[0] = 0x1f;
GZ[1] = 0x8b;
const GZ_SHA256 = createHash("sha256").update(GZ).digest("hex");

async function makeBox(files = null) {
  const fileMap = new Map(files || [
    ["README.md", "# subpixel\n"],
    ["model/model.py.gz", GZ],
  ]);
  const built = await buildWorkspaceGitObjects(fileMap, {
    author: "Jordan Coeyman",
    email: "jcoeyman@cloudflare.com",
    message: "subpixel model",
    timestamp: 1767225600,
  });
  const objects = new Map(built.objects.map((o) => [o.hash, o]));
  return { objects, headOid: built.headOid };
}

function fakeVault({ configured = true } = {}) {
  return {
    async status() {
      return configured
        ? { kind: "github-app", configured: true, installationId: 42, login: "acoyfellow", expiresAt: null }
        : { kind: "github-app", configured: false, code: "GITHUB_APP_NOT_CONFIGURED", installationId: null, login: null, expiresAt: null };
    },
    async mintToken() {
      if (!configured) {
        return { ok: false, code: "GITHUB_APP_NOT_CONFIGURED", error: "GitHub App is not configured on this cell." };
      }
      return { ok: true, token: TOKEN, expiresAt: "2027-01-01T14:00:00Z", login: "acoyfellow" };
    },
  };
}

function fakeGitHub({ repoExists = false, refSha = null } = {}) {
  const state = { repoExists, refSha, writes: [], pushes: [], description: "", topics: [] };
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url));
    const method = init.method || "GET";
    const json = (body, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (u.hostname === "api.github.com" && u.pathname === "/repos/acoyfellow/subpixel" && method === "GET") {
      if (!state.repoExists) {return json({ message: "Not Found" }, 404);}
      return json({ full_name: "acoyfellow/subpixel", private: false, description: state.description, topics: state.topics, default_branch: "main" });
    }
    if (u.hostname === "api.github.com" && u.pathname === "/user/repos" && method === "POST") {
      state.writes.push("create-repo");
      state.repoExists = true;
      const body = JSON.parse(init.body);
      state.description = body.description || "";
      return json({ full_name: "acoyfellow/subpixel", html_url: "https://github.com/acoyfellow/subpixel" }, 201);
    }
    if (u.hostname === "api.github.com" && u.pathname === "/repos/acoyfellow/subpixel/git/ref/heads/main" && method === "GET") {
      if (!state.refSha) {return json({ message: "Not Found" }, 404);}
      return json({ ref: "refs/heads/main", object: { sha: state.refSha, type: "commit" } });
    }
    if (u.hostname === "api.github.com" && u.pathname === "/repos/acoyfellow/subpixel" && method === "PATCH") {
      state.writes.push("patch-metadata");
      state.description = JSON.parse(init.body).description;
      return json({ full_name: "acoyfellow/subpixel", description: state.description });
    }
    if (u.hostname === "api.github.com" && u.pathname === "/repos/acoyfellow/subpixel/topics" && method === "PUT") {
      state.writes.push("put-topics");
      state.topics = JSON.parse(init.body).names;
      return json({ names: state.topics });
    }
    if (u.hostname === "github.com" && u.pathname === "/acoyfellow/subpixel.git/git-receive-pack" && method === "POST") {
      state.writes.push("push");
      const body = new Uint8Array(init.body);
      state.pushes.push(body);
      const text = new TextDecoder().decode(body.subarray(0, 200));
      const m = text.match(/([0-9a-f]{40}) ([0-9a-f]{40}) refs\/heads\/main/);
      state.refSha = m[2];
      const report = pktLine("unpack ok\n") + pktLine("ok refs/heads/main\n") + "0000";
      const frame = pktLine(`\x01${report}`);
      return new Response(frame, { status: 200, headers: { "content-type": "application/x-git-receive-pack-result" } });
    }
    return json({ message: `unrouted ${method} ${u.pathname}` }, 500);
  };
  return { state, fetchImpl };
}

function deps(box, gh, extra = {}) {
  const logs = [];
  const links = [];
  return {
    logs,
    links,
    input: {
      boxName: "subpixel",
      boxDescription: "638 byte MNIST model",
      boxVisibility: "public",
      ownerHandle: "acoyfellow",
      objects: box.objects,
      headOid: box.headOid,
      link: null,
      vault: fakeVault(),
      fetchImpl: gh.fetchImpl,
      actorKind: "owner",
      appendLog: async (entry) => { logs.push(entry); return `stamp-${logs.length}`; },
      saveLink: async (link) => { links.push(link); },
      ...extra,
    },
  };
}

test("kill 1: binary exactness - 638B .gz survives packfile push byte-identical", async () => {
  const box = await makeBox();
  const manifest = await buildPublishManifest(box.objects, box.headOid);
  const gz = manifest.binaryFiles.find((f) => f.path === "model/model.py.gz");
  assert.equal(gz.bytes, 638);
  assert.equal(gz.sha256, GZ_SHA256);

  const gh = fakeGitHub();
  const d = deps(box, gh);
  const res = await publishToGitHub({ ...d.input, mode: "publish" });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.receipt.created, true);
  assert.equal(res.receipt.githubSha, box.headOid);
  assert.equal(res.receipt.binaryManifestHash, manifest.binaryManifestHash);

  const pushBody = gh.state.pushes[0];
  const packStart = pushBody.findIndex((b, i) => b === 0x50 && pushBody[i + 1] === 0x41 && pushBody[i + 2] === 0x43 && pushBody[i + 3] === 0x4b);
  const objects = await unpackPackfile(pushBody.subarray(packStart));
  const files = extractFilesFromCommit(objects, box.headOid);
  assert.equal(files["model/model.py.gz"].length, 638);
  assert.equal(createHash("sha256").update(files["model/model.py.gz"]).digest("hex"), GZ_SHA256);
});

test("kill 2: credential containment - token in no result, receipt, or log", async () => {
  const box = await makeBox();
  const gh = fakeGitHub();
  const d = deps(box, gh);
  const res = await publishToGitHub({ ...d.input, mode: "publish" });
  assert.equal(res.ok, true);
  const everything = JSON.stringify({ res, logs: d.logs, links: d.links });
  assert.equal(everything.includes(TOKEN), false);
  assert.equal(everything.includes("ghs_"), false);
});

test("kill 3: drift refusal - github-ahead and diverged refuse, github untouched", async () => {
  const box = await makeBox();
  const other = await makeBox([["README.md", "# other\n"]]);
  const gh = fakeGitHub({ repoExists: true, refSha: other.headOid });
  const link = {
    githubRepo: "acoyfellow/subpixel",
    lastSyncedSporeSha: box.headOid,
    lastSyncedGithubSha: box.headOid,
    policy: { autoSync: false },
  };
  const d = deps(box, gh, { link });
  const res = await publishToGitHub({ ...d.input, mode: "sync" });
  assert.equal(res.ok, false);
  assert.equal(res.code, "GITHUB_AHEAD");
  assert.deepEqual(gh.state.writes, []);

  const link2 = { ...link, lastSyncedSporeSha: other.headOid, lastSyncedGithubSha: other.headOid };
  const gh2 = fakeGitHub({ repoExists: true, refSha: "a".repeat(40) });
  const d2 = deps(box, gh2, { link: link2 });
  const res2 = await publishToGitHub({ ...d2.input, mode: "sync" });
  assert.equal(res2.ok, false);
  assert.equal(res2.code, "DIVERGED");
  assert.deepEqual(gh2.state.writes, []);
});

test("kill 4: idempotency - second publish is in-sync with zero writes", async () => {
  const box = await makeBox();
  const gh = fakeGitHub();
  const d = deps(box, gh);
  const first = await publishToGitHub({ ...d.input, mode: "publish" });
  assert.equal(first.ok, true);
  const link = d.links[d.links.length - 1];
  gh.state.writes = [];
  const d2 = deps(box, gh, { link });
  const second = await publishToGitHub({ ...d2.input, mode: "sync" });
  assert.equal(second.ok, true, JSON.stringify(second));
  assert.equal(second.receipt.drift, "in-sync");
  assert.equal(second.receipt.pushedCommits, 0);
  assert.deepEqual(gh.state.writes, []);
});

test("kill 5: revocation / no app - status credential-missing, publish fails closed, no partial repo", async () => {
  const box = await makeBox();
  const gh = fakeGitHub();
  const d = deps(box, gh, { vault: fakeVault({ configured: false }) });
  const res = await publishToGitHub({ ...d.input, mode: "publish" });
  assert.equal(res.ok, false);
  assert.equal(res.code, "CREDENTIAL_MISSING");
  assert.equal(res.credentialCode, "GITHUB_APP_NOT_CONFIGURED");
  assert.deepEqual(gh.state.writes, []);

  const status = await githubSyncStatus({
    boxName: "subpixel",
    headOid: box.headOid,
    link: null,
    vault: fakeVault({ configured: false }),
    fetchImpl: gh.fetchImpl,
  });
  assert.equal(status.drift, "credential-missing");
  assert.equal(status.credential.kind, "github-app");
  assert.equal(JSON.stringify(status).includes(TOKEN), false);

  const vault = createGitHubAppVault({ env: {}, installation: null, fetchImpl: gh.fetchImpl });
  const st = await vault.status();
  assert.equal(st.configured, false);
  assert.equal(st.code, "GITHUB_APP_NOT_CONFIGURED");
  const mint = await vault.mintToken();
  assert.equal(mint.ok, false);
  assert.equal(mint.code, "GITHUB_APP_NOT_CONFIGURED");
});

test("kill 6: secret block - fake AWS key blocks public publish, value never printed", async () => {
  const secret = "AKIA" + "IOSFODNN7EXAMPLE";
  const box = await makeBox([
    ["README.md", "# x\n"],
    ["config.txt", `key = ${secret}\n`],
  ]);
  const gh = fakeGitHub();
  const d = deps(box, gh);
  const res = await publishToGitHub({ ...d.input, mode: "publish" });
  assert.equal(res.ok, false);
  assert.equal(res.code, "SECRET_SUSPECTED");
  assert.deepEqual(res.paths, ["config.txt"]);
  assert.equal(JSON.stringify({ res, logs: d.logs }).includes(secret), false);
  assert.deepEqual(gh.state.writes, []);
});

test("description required, visibility confirmation, target-not-empty, crew owner-authorization", async () => {
  const box = await makeBox();
  const gh = fakeGitHub();
  const noDesc = deps(box, gh, { boxDescription: "" });
  const r1 = await publishToGitHub({ ...noDesc.input, mode: "publish" });
  assert.equal(r1.code, "DESCRIPTION_REQUIRED");

  const priv = deps(box, gh, { boxVisibility: "private" });
  const r2 = await publishToGitHub({ ...priv.input, mode: "publish", visibility: "public" });
  assert.equal(r2.code, "VISIBILITY_CONFIRMATION_REQUIRED");

  const other = await makeBox([["README.md", "# other\n"]]);
  const gh3 = fakeGitHub({ repoExists: true, refSha: other.headOid });
  const d3 = deps(box, gh3);
  const r3 = await publishToGitHub({ ...d3.input, mode: "publish" });
  assert.equal(r3.code, "TARGET_NOT_EMPTY");
  assert.deepEqual(gh3.state.writes, []);

  const gh4 = fakeGitHub();
  const crew = deps(box, gh4, { actorKind: "crew" });
  const r4 = await publishToGitHub({ ...crew.input, mode: "publish" });
  assert.equal(r4.code, "OWNER_AUTHORIZATION_REQUIRED");
  assert.equal(r4.plan.target, "acoyfellow/subpixel");
  assert.deepEqual(gh4.state.writes, []);
});

test("dry-run returns exact plan with no writes, even without credential", async () => {
  const box = await makeBox();
  const gh = fakeGitHub();
  const d = deps(box, gh, { vault: fakeVault({ configured: false }) });
  const res = await publishToGitHub({ ...d.input, mode: "dry-run" });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.plan.target, "acoyfellow/subpixel");
  assert.equal(res.plan.fileCount, 2);
  assert.equal(res.plan.binaryFiles[0].sha256, GZ_SHA256);
  assert.deepEqual(gh.state.writes, []);
});

test("classifyDrift covers spec states", () => {
  assert.equal(classifyDrift({ link: null, sporeSha: "a", githubSha: null }), "unlinked");
  const link = { lastSyncedSporeSha: "a", lastSyncedGithubSha: "a" };
  assert.equal(classifyDrift({ link, sporeSha: "a", githubSha: "a" }), "in-sync");
  assert.equal(classifyDrift({ link, sporeSha: "b", githubSha: "a" }), "spore-ahead");
  assert.equal(classifyDrift({ link, sporeSha: "a", githubSha: "c" }), "github-ahead");
  assert.equal(classifyDrift({ link, sporeSha: "b", githubSha: "c" }), "diverged");
});

test("mcp wiring: tools listed for authenticated, hidden anonymous, publish classified write", async () => {
  const { handleMcpRequest, GITHUB_MCP_TOOLS, classifyMcpToolAction } = await import("../src/mcp.mjs");
  assert.deepEqual(GITHUB_MCP_TOOLS.map((t) => t.name), ["github_sync_status", "github_publish"]);
  assert.equal(GITHUB_MCP_TOOLS[1].annotations.destructiveHint, false);
  assert.equal(GITHUB_MCP_TOOLS[1].annotations.openWorldHint, true);
  assert.equal(classifyMcpToolAction("github_publish"), "write");
  assert.equal(classifyMcpToolAction("github_sync_status"), "read");
  const url = new URL("https://spore.customer0.dev/mcp?box=subpixel");
  const list = (authContext) =>
    handleMcpRequest(
      new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }),
      {},
      url,
      authContext
    ).then((r) => r.json());
  const anon = await list(null);
  assert.equal(anon.result.tools.some((t) => t.name === "github_publish"), false);
  const authed = await list({ crewToolsEnabled: true, identity: { authenticated: true } });
  assert.equal(authed.result.tools.some((t) => t.name === "github_publish"), true);
  assert.equal(authed.result.tools.some((t) => t.name === "github_sync_status"), true);
  const denied = await handleMcpRequest(
    new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "github_publish", arguments: { mode: "dry-run" } } }) }),
    {},
    url,
    null
  ).then((r) => r.json());
  assert.equal(denied.result.structuredContent.code, "AUTH_REQUIRED");
});
