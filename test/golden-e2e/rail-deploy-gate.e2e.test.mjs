import assert from "node:assert/strict";
import test from "node:test";
import { verifyTraceAgainstSpec } from "../../scripts/model-check.mjs";
import railSpec from "../../specs/rail-deploy-gate.spec.mjs";
import { RailReleaseStore, runRailReleasePipeline } from "../../src/rail-gate.mjs";
import { createSeededDoSqlite } from "../helpers/do-sqlite.mjs";

const SLASH = String.fromCharCode(47);
const ORIGIN = `https:${SLASH}${SLASH}spore.customer0.dev`;

function mapReleaseStatus(status) {
  if (status === "live" || status === "superseded" || status === "rolled_back") {
    return "promoted";
  }
  assert.equal(status, "rejected");
  return "rejected";
}

test("E2E golden path: rail-deploy-gate seeded SQLite promotion, rejection & rollback verified against spec", async () => {
  const { sql, writes } = createSeededDoSqlite();
  const store = new RailReleaseStore(sql);

  const snap = (containerPromoted = false) => {
    const list = store.listReleases("golden-app", 20).reverse();
    const live = store.getLiveRelease("golden-app");
    return {
      releases: list.map((r) => ({ id: r.id, status: mapReleaseStatus(r.status) })),
      liveId: live ? live.id : null,
      containerPromoted,
    };
  };

  const trace = [{ action: "init", state: snap() }];

  const v1 = await runRailReleasePipeline({
    env: {},
    boxName: "golden-app",
    commitOid: "1".repeat(40),
    fileMap: { "index.html": "<h1>v1</h1>" },
    store,
    origin: ORIGIN,
    runExec: async () => ({ exitCode: 0, stdout: "ok", stderr: "" }),
  });
  assert.equal(v1.ok, true);
  trace.push({ action: "promote_clean_release", state: snap() });

  const containerBad = await runRailReleasePipeline({
    env: {},
    boxName: "golden-app",
    commitOid: "2".repeat(40),
    fileMap: { "index.html": "<h1>bad</h1>", "package.json": '{"dependencies":{"@cloudflare/sandbox":"1.0.0"}}' },
    store,
    origin: ORIGIN,
    runExec: async () => ({ exitCode: 0, stdout: "ok", stderr: "" }),
  });
  assert.equal(containerBad.ok, false);
  assert.equal(store.getLiveRelease("golden-app").id, v1.release.id);
  trace.push({ action: "reject_container_config", state: snap(false) });

  const v2 = await runRailReleasePipeline({
    env: {},
    boxName: "golden-app",
    commitOid: "3".repeat(40),
    fileMap: { "index.html": "<h1>v2</h1>" },
    store,
    origin: ORIGIN,
    runExec: async () => ({ exitCode: 0, stdout: "ok", stderr: "" }),
  });
  assert.equal(v2.ok, true);
  assert.equal(store.getLiveRelease("golden-app").id, v2.release.id);
  trace.push({ action: "promote_clean_release", state: snap() });

  const rolled = store.rollbackRelease("golden-app", v1.release.id);
  assert.equal(rolled.ok, true);
  assert.equal(store.getLiveRelease("golden-app").id, v1.release.id);
  trace.push({ action: "rollback_to_prior_promoted", state: snap() });

  assert.ok(writes.length >= 5);
  const check = verifyTraceAgainstSpec(railSpec, trace);
  assert.equal(check.ok, true, JSON.stringify(check));
});
