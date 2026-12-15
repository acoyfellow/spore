import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { createSeededDoSqlite } from "./helpers/do-sqlite.mjs";
import {
  TrunkSyncStore,
  buildGithubMirrorWorkflowYaml,
  decodeReceivePackBytes,
  dispatchTrunkSync,
  extractMatchingBranchUpdate,
  validateWebhookUrl,
} from "../src/trunk-sync.mjs";

const SLASHES = String.fromCharCode(47, 47);
const HTTPS = `https:${SLASHES}`;
const HTTP = `http:${SLASHES}`;
const OID_A = "a".repeat(40);
const OID_B = "b".repeat(40);
const ZERO_OID = "0".repeat(40);
const DUMMY_CRED = ["unit", "cred", "one"].join("_");
const DUMMY_HMAC = ["unit", "hmac", "one"].join("_");

test("trunk-sync SSRF and input validation fail closed on unsafe inputs", () => {
  const blockedUrls = [
    `${HTTP}example.com/hook`,
    `${HTTPS}localhost/hook`,
    `${HTTPS}127.0.0.1/hook`,
    `${HTTPS}169.254.169.254/latest/meta-data`,
    `${HTTPS}10.0.0.5/hook`,
    `${HTTPS}user:pass@example.com/hook`,
    `${HTTPS}example.com:8443/hook`,
    `${HTTPS}service.internal/hook`,
  ];
  for (const url of blockedUrls) {
    const res = validateWebhookUrl(url);
    assert.equal(res.ok, false, `expected blocked URL: ${url}`);
  }

  const deniedByPolicy = validateWebhookUrl(`${HTTPS}hook.corp.example/notify`, {
    denyHostsEnv: ".corp.example, internal.test",
  });
  assert.equal(deniedByPolicy.ok, false);

  const allowed = validateWebhookUrl(`${HTTPS}hooks.example.org/spore`, {
    denyHostsEnv: ".corp.example",
  });
  assert.equal(allowed.ok, true);
  assert.equal(allowed.url, `${HTTPS}hooks.example.org/spore`);

  const store = new TrunkSyncStore(createSeededDoSqlite().sql);
  assert.equal(store.saveConfig({ kind: "github-workflow", targetRepo: "not-a-slug", token: DUMMY_CRED }).ok, false);
  assert.equal(
    store.saveConfig({ kind: "github-workflow", targetRepo: "acoyfellow/blue", workflow: "../evil.yml", token: DUMMY_CRED }).ok,
    false
  );
  assert.equal(
    store.saveConfig({ kind: "github-workflow", targetRepo: "acoyfellow/blue", branch: "../main", token: DUMMY_CRED }).ok,
    false
  );
  assert.equal(
    store.saveConfig({ kind: "github-workflow", targetRepo: "acoyfellow/blue", enabled: true }).ok,
    false
  );
});

test("TrunkSyncStore persists in SQLite, redacts tokens, and preserves token on partial update", () => {
  const { sql } = createSeededDoSqlite();
  const store = new TrunkSyncStore(sql);

  const saved = store.saveConfig({
    enabled: true,
    kind: "github-workflow",
    targetRepo: "acoyfellow/blue",
    workflow: "sync-from-spore.yml",
    branch: "main",
    token: DUMMY_CRED,
  });
  assert.equal(saved.ok, true);
  assert.equal(saved.config.configured, true);
  assert.equal(saved.config.enabled, true);
  assert.equal(saved.config.targetRepo, "acoyfellow/blue");
  assert.equal(saved.config.hasToken, true);
  assert.equal("token" in saved.config, false);

  const reloaded = new TrunkSyncStore(sql);
  const pub = reloaded.getPublicConfig();
  assert.equal(pub.targetRepo, "acoyfellow/blue");
  assert.equal(pub.hasToken, true);
  assert.equal("token" in pub, false);

  const updated = reloaded.saveConfig({ workflow: "mirror.yaml" });
  assert.equal(updated.ok, true);
  assert.equal(updated.config.workflow, "mirror.yaml");
  assert.equal(updated.config.hasToken, true);
  assert.equal(reloaded.getInternalConfig().token, DUMMY_CRED);

  const deleted = reloaded.deleteConfig();
  assert.equal(deleted.ok, true);
  assert.equal(deleted.config.configured, false);
  assert.equal(reloaded.getInternalConfig(), null);
});

test("extractMatchingBranchUpdate matches only non-delete trunk branch pushes", () => {
  assert.equal(
    extractMatchingBranchUpdate([{ oldOid: OID_A, newOid: OID_B, ref: "refs/heads/feat/x" }], "main"),
    null
  );
  assert.equal(
    extractMatchingBranchUpdate([{ oldOid: OID_A, newOid: ZERO_OID, ref: "refs/heads/main" }], "main"),
    null
  );
  assert.equal(
    extractMatchingBranchUpdate([{ oldOid: OID_A, newOid: OID_B, ref: "refs/tags/v1" }], "main"),
    null
  );

  const matched = extractMatchingBranchUpdate(
    [
      { oldOid: OID_A, newOid: OID_B, ref: "refs/heads/feat/a" },
      { oldOid: OID_A, newOid: OID_B, ref: "refs/heads/main" },
    ],
    "main"
  );
  assert.deepEqual(matched, { ref: "refs/heads/main", oldOid: OID_A, newOid: OID_B });
});

test("dispatchTrunkSync fires GitHub workflow_dispatch on main push and skips non-main branches", async () => {
  const store = new TrunkSyncStore(createSeededDoSqlite().sql);
  store.saveConfig({
    enabled: true,
    kind: "github-workflow",
    targetRepo: "acoyfellow/blue",
    workflow: "sync-from-spore.yml",
    branch: "main",
    token: DUMMY_CRED,
  });

  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(null, { status: 204 });
  };

  const skipped = await dispatchTrunkSync({
    store,
    boxName: "blue",
    ownerHandle: "acoyfellow",
    trigger: "git-push",
    refUpdates: [{ oldOid: OID_A, newOid: OID_B, ref: "refs/heads/dev" }],
    fetchImpl: fakeFetch,
  });
  assert.equal(skipped.ok, true);
  assert.equal(skipped.skipped, true);
  assert.equal(calls.length, 0);

  const dispatched = await dispatchTrunkSync({
    store,
    boxName: "blue",
    ownerHandle: "acoyfellow",
    trigger: "git-push",
    refUpdates: [{ oldOid: OID_A, newOid: OID_B, ref: "refs/heads/main" }],
    fetchImpl: fakeFetch,
  });
  assert.equal(dispatched.ok, true);
  assert.equal(dispatched.delivery.httpStatus, 204);
  assert.equal(dispatched.delivery.commitOid, OID_B);
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    `${HTTPS}api.github.com/repos/acoyfellow/blue/actions/workflows/sync-from-spore.yml/dispatches`
  );
  assert.equal(calls[0].init.headers.authorization, `Bearer ${DUMMY_CRED}`);
  assert.deepEqual(JSON.parse(calls[0].init.body), { ref: "main" });

  const deliveries = store.listDeliveries(5);
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].ok, true);
  assert.equal(deliveries[0].httpStatus, 204);
});

test("dispatchTrunkSync signs generic HTTPS webhook with HMAC-SHA256 and decodes gzip receive-pack", async () => {
  const store = new TrunkSyncStore(createSeededDoSqlite().sql);
  store.saveConfig({
    enabled: true,
    kind: "webhook",
    webhookUrl: `${HTTPS}hooks.example.org/trunk`,
    branch: "main",
    token: DUMMY_HMAC,
  });

  let captured = null;
  const res = await dispatchTrunkSync({
    store,
    boxName: "blue",
    ownerHandle: "acoyfellow",
    sporeOrigin: `${HTTPS}spore.customer0.dev`,
    trigger: "manual",
    commitOid: OID_B,
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return new Response("ok", { status: 200 });
    },
  });
  assert.equal(res.ok, true);
  assert.equal(captured.url, `${HTTPS}hooks.example.org/trunk`);
  assert.equal(captured.init.headers["x-spore-event"], "trunk.push");
  assert.match(captured.init.headers["x-spore-signature-256"], /^sha256=[0-9a-f]{64}$/);
  const parsedBody = JSON.parse(captured.init.body);
  assert.equal(parsedBody.gitUrl, `${HTTPS}spore.customer0.dev/acoyfellow/blue.git`);
  assert.equal(parsedBody.commitOid, OID_B);

  const raw = new TextEncoder().encode(`0032${OID_A} ${OID_B} refs/heads/main\n0000`);
  const gz = new Uint8Array(gzipSync(raw));
  const decoded = await decodeReceivePackBytes(gz, "gzip");
  assert.deepEqual(decoded, raw);

  const yaml = buildGithubMirrorWorkflowYaml({
    owner: "acoyfellow",
    repo: "blue",
    sporeOrigin: `${HTTPS}spore.customer0.dev`,
    branch: "main",
  });
  assert.match(yaml, /workflow_dispatch:/);
  assert.match(yaml, /spore\.customer0\.dev\/acoyfellow\/blue\.git/);
  assert.match(yaml, /refs\/heads\/main:refs\/heads\/main/);
});
