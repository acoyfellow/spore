import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  ADMIN_SQL_QUERIES,
  buildAdminOverview,
  checkAdminAccess,
  inspectWorkerBindings,
  readR2StorageSnapshot,
  readRegistryAdminSnapshot,
} from "../src/admin.mjs";
import { BoxRegistryStore } from "../src/box-registry.mjs";

const HTTPS_PREFIX = "https:" + String.fromCharCode(47, 47);
const HTTP_PREFIX = "http:" + String.fromCharCode(47, 47);

test("checkAdminAccess enforces strict admin gate in prod and allows loopback dev", () => {
  const prodReq = new Request(HTTPS_PREFIX + "spore.customer0.dev/api/admin/overview");
  const localReq = new Request(HTTP_PREFIX + "127.0.0.1:8921/api/admin/overview");

  const anon = checkAdminAccess({ request: prodReq, identity: { authenticated: false, user: null }, env: {} });
  assert.equal(anon.allow, false);
  assert.equal(anon.status, 401);
  assert.equal(anon.code, "AUTH_REQUIRED");

  const regular = checkAdminAccess({
    request: prodReq,
    identity: { authenticated: true, user: { email: "user@example.com", isAdmin: false } },
    env: {},
  });
  assert.equal(regular.allow, false);
  assert.equal(regular.status, 403);
  assert.equal(regular.code, "ADMIN_REQUIRED");

  const admin = checkAdminAccess({
    request: prodReq,
    identity: { authenticated: true, user: { email: "jordan@cloudflare.com", isAdmin: true } },
    env: {},
  });
  assert.equal(admin.allow, true);
  assert.equal(admin.mode, "admin-session");

  const sampleToken = ["tok", "unit", "admin"].join("-");
  const tokenReq = new Request(HTTPS_PREFIX + "spore.customer0.dev/api/admin/overview", {
    headers: { "x-spore-token": sampleToken },
  });
  const byToken = checkAdminAccess({
    request: tokenReq,
    identity: { authenticated: false, user: null },
    env: { SPORE_AUTH_TOKEN: sampleToken },
  });
  assert.equal(byToken.allow, true);
  assert.equal(byToken.mode, "bearer-token");

  const local = checkAdminAccess({
    request: localReq,
    identity: { authenticated: false, user: null },
    env: {},
  });
  assert.equal(local.allow, true);
  assert.equal(local.mode, "dev-loopback");
});

test("readRegistryAdminSnapshot aggregates boxes, images, and owner leaderboard", async () => {
  const boxRegistry = new BoxRegistryStore(null);
  const alice = { authenticated: true, user: { sub: "sub-a", email: "alice@example.com", isAdmin: true } };
  const bob = { authenticated: true, user: { sub: "sub-b", email: "bob@example.com", isAdmin: false } };

  await boxRegistry.createBox({ name: "alpha", image: "dev", visibility: "public", isLab: false, identity: alice });
  await boxRegistry.createBox({ name: "beta-lab", image: "mcp", visibility: "public", isLab: true, identity: alice });
  await boxRegistry.createBox({ name: "gamma", image: "dev", visibility: "private", sharedWith: ["alice@example.com"], identity: bob });

  const snap = readRegistryAdminSnapshot({ sql: null, boxRegistry });
  assert.equal(snap.ok, true);
  assert.equal(snap.totals.totalBoxes, 3);
  assert.equal(snap.totals.publicBoxes, 2);
  assert.equal(snap.totals.privateBoxes, 1);
  assert.equal(snap.totals.labBoxes, 1);
  assert.equal(snap.totals.userBoxes, 2);
  assert.equal(snap.totals.uniqueOwners, 2);
  assert.equal(snap.totals.totalShares, 1);
  assert.equal(snap.byImage.dev, 2);
  assert.equal(snap.byImage.mcp, 1);
  assert.equal(snap.owners[0].owner, "alice@example.com");
  assert.equal(snap.owners[0].boxCount, 2);
});

test("readR2StorageSnapshot summarizes prefixes, sizes, and pagination cleanly", async () => {
  const pages = [
    {
      objects: [
        { key: "bins/tcc", size: 400000, uploaded: "2026-12-01T10:00:00Z" },
        { key: "bins/sqlite3", size: 800000, uploaded: "2026-12-01T11:00:00Z" },
      ],
      truncated: true,
      cursor: "p2",
    },
    {
      objects: [
        { key: "proofs/abc.json", size: 2048, uploaded: "2026-12-02T12:00:00Z" },
      ],
      truncated: false,
    },
  ];
  const fakeBucket = {
    async list({ cursor } = {}) {
      return cursor === "p2" ? pages[1] : pages[0];
    },
  };
  const snap = await readR2StorageSnapshot(fakeBucket);
  assert.equal(snap.bound, true);
  assert.equal(snap.totalObjects, 3);
  assert.equal(snap.totalBytes, 1202048);
  assert.equal(snap.truncated, false);
  assert.equal(snap.prefixes[0].prefix, "bins/");
  assert.equal(snap.prefixes[0].objects, 2);
  assert.equal(snap.largest[0].key, "bins/sqlite3");
  assert.equal(snap.newest[0].key, "proofs/abc.json");
});

test("buildAdminOverview fails closed for non-admins and returns full read-only snapshot for admins", async () => {
  const prodReq = new Request(HTTPS_PREFIX + "spore.customer0.dev/api/admin/overview");
  const denied = await buildAdminOverview({
    request: prodReq,
    identity: { authenticated: true, user: { email: "nope@example.com", isAdmin: false } },
    env: {},
  });
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 403);
  assert.equal(denied.body.readOnly, true);

  const allowed = await buildAdminOverview({
    request: prodReq,
    identity: { authenticated: true, user: { email: "jordan@cloudflare.com", isAdmin: true } },
    env: {
      SPORE_ADMIN_EMAILS: "jordan@cloudflare.com",
      ANALYTICS: { writeDataPoint() {} },
    },
    version: "test-sha-123",
  });
  assert.equal(allowed.ok, true);
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.readOnly, true);
  assert.equal(allowed.body.platform.version, "test-sha-123");
  assert.equal(allowed.body.platform.runtimes.length, 5);
  assert.equal(allowed.body.platform.bindings.length, inspectWorkerBindings({}).length);
  assert.equal(allowed.body.analytics.queries.length, ADMIN_SQL_QUERIES.length);
});

test("Worker wires read-only /api/admin/overview (GET only) and noindex /admin", () => {
  const indexSrc = fs.readFileSync(new URL("../src/index.mjs", import.meta.url), "utf8");
  assert.match(indexSrc, /\/_registry\/admin-snapshot/);
  assert.match(indexSrc, /\/api\/admin\/overview/);
  assert.match(indexSrc, /Admin overview is read-only \(GET only\)\./);
  assert.match(indexSrc, /x-robots-tag.*noindex, nofollow/);
});
