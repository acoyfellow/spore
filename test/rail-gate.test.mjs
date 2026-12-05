import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  DEFAULT_RAIL_CONFIG,
  RailReleaseStore,
  evaluateRailChecks,
  parseRailConfig,
  probeCandidatePreview,
  runRailReleasePipeline,
} from "../src/rail-gate.mjs";

const SLASH = String.fromCharCode(47);
const ORIGIN = "https:" + SLASH + SLASH + "spore.customer0.dev";
const DATA_PREFIX = "data:text/javascript;base64,";
const BOX = "demo";

function sqlStorage() {
  const db = new DatabaseSync(":memory:");
  return {
    exec(query, ...bindings) {
      const statement = db.prepare(query);
      if (statement.columns().length === 0) {
        statement.run(...bindings);
        return [][Symbol.iterator]();
      }
      return statement.iterate(...bindings);
    },
  };
}

function loaderEnv() {
  return {
    LOADER: {
      get(_id, load) {
        return {
          getEntrypoint() {
            return {
              async fetch(request) {
                const options = await load();
                const source = options.modules[options.mainModule];
                const module = await import(DATA_PREFIX + Buffer.from(source, "utf8").toString("base64"));
                return module.default.fetch(request);
              },
            };
          },
        };
      },
    },
  };
}

function workerSource(healthStatus, rootStatus = 200) {
  return [
    "export default {",
    "  async fetch(request) {",
    "    const path = new URL(request.url).pathname;",
    `    if (path === "/health") return new Response("h", { status: ${healthStatus} });`,
    `    return new Response("r", { status: ${rootStatus} });`,
    "  },",
    "};",
  ].join("\n");
}

function files(source, extra = {}) {
  return { "worker.js": source, ...extra };
}

const STORES = [
  ["memory", () => new RailReleaseStore()],
  ["sqlite", () => new RailReleaseStore(sqlStorage())],
];

test("parseRailConfig returns defaults without rail.json", () => {
  const result = parseRailConfig({});
  assert.equal(result.ok, true);
  assert.equal(result.config.healthPath, DEFAULT_RAIL_CONFIG.healthPath);
  assert.equal(result.config.rootPath, "/");
  assert.equal(result.config.maxLatencyMs, 2500);
  assert.equal(result.config.requireZeroContainers, true);
  assert.deepEqual(result.config.checks, []);
  assert.equal(result.config.healthPathExplicit, false);
  assert.deepEqual(DEFAULT_RAIL_CONFIG.checks, []);
});

test("parseRailConfig accepts custom config from Map and Uint8Array", () => {
  const body = JSON.stringify({ healthPath: "/ready", rootPath: "/app", maxLatencyMs: 900, checks: ["npm test"] });
  const result = parseRailConfig(new Map([["rail.json", new TextEncoder().encode(body)]]));
  assert.equal(result.ok, true);
  assert.deepEqual(result.config, {
    healthPath: "/ready",
    rootPath: "/app",
    maxLatencyMs: 900,
    requireZeroContainers: true,
    checks: ["npm test"],
    healthPathExplicit: true,
  });
});

test("parseRailConfig clamps latency into [50, 30000]", () => {
  const low = parseRailConfig({ "rail.json": '{"maxLatencyMs": 1}' });
  const high = parseRailConfig({ "rail.json": '{"maxLatencyMs": 999999}' });
  const edgeLow = parseRailConfig({ "rail.json": '{"maxLatencyMs": 50}' });
  const edgeHigh = parseRailConfig({ "rail.json": '{"maxLatencyMs": 30000}' });
  assert.equal(low.config.maxLatencyMs, 50);
  assert.equal(high.config.maxLatencyMs, 30_000);
  assert.equal(edgeLow.config.maxLatencyMs, 50);
  assert.equal(edgeHigh.config.maxLatencyMs, 30_000);
});

test("parseRailConfig rejects hostile or malformed input", () => {
  const bad = [
    "{not json",
    "[]",
    "null",
    '{"healthPath": "/../etc/passwd"}',
    '{"healthPath": "health"}',
    '{"rootPath": "/a b"}',
    '{"rootPath": 5}',
    '{"maxLatencyMs": -5}',
    '{"maxLatencyMs": 0}',
    '{"maxLatencyMs": "fast"}',
    '{"maxLatencyMs": null}',
    '{"requireZeroContainers": false}',
    '{"requireZeroContainers": "true"}',
    '{"checks": "npm test"}',
    '{"checks": [""]}',
    '{"checks": ["  "]}',
    '{"checks": [1]}',
    JSON.stringify({ checks: ["a", "b", "c", "d", "e", "f", "g", "h", "i"] }),
  ];
  for (const body of bad) {
    const result = parseRailConfig({ "rail.json": body });
    assert.equal(result.ok, false, body);
    assert.equal(typeof result.error, "string");
    assert.equal(result.config, undefined);
  }
});

test("parseRailConfig allows exactly 8 checks and explicit true", () => {
  const checks = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const result = parseRailConfig({ "rail.json": JSON.stringify({ checks, requireZeroContainers: true }) });
  assert.equal(result.ok, true);
  assert.deepEqual(result.config.checks, checks);
});

test("evaluateRailChecks rejects container configurations", async () => {
  const sandbox = await evaluateRailChecks({
    fileMap: { "package.json": '{"dependencies":{"@cloudflare/sandbox":"1"}}' },
    railConfig: DEFAULT_RAIL_CONFIG,
  });
  assert.equal(sandbox.ok, false);
  assert.equal(sandbox.failedCheck, "zero-containers");
  assert.equal(sandbox.checks[0].ok, false);
  assert.notEqual(sandbox.checks[0].exitCode, 0);
  const containers = await evaluateRailChecks({
    fileMap: new Map([["cloudflare.config.ts", new TextEncoder().encode("export default { containers: [] }")]]),
    railConfig: DEFAULT_RAIL_CONFIG,
  });
  assert.equal(containers.ok, false);
  const quoted = await evaluateRailChecks({
    fileMap: { "wrangler.jsonc": '{ "containers": [{}] }' },
    railConfig: DEFAULT_RAIL_CONFIG,
  });
  assert.equal(quoted.ok, false);
});

test("evaluateRailChecks passes a clean workspace and runs declared checks", async () => {
  const seen = [];
  const result = await evaluateRailChecks({
    fileMap: files(workerSource(200)),
    railConfig: { ...DEFAULT_RAIL_CONFIG, checks: ["lint", "unit"] },
    runExec: async (cmd) => {
      seen.push(cmd);
      return { exitCode: 0, stdout: "fine" };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.failedCheck, null);
  assert.deepEqual(seen, ["lint", "unit"]);
  assert.deepEqual(
    result.checks.map((check) => check.name),
    ["zero-containers", "lint", "unit"]
  );
  assert.equal(result.checks[1].detail, "fine");
});

test("evaluateRailChecks skips container scan when not required and ignores rail.json itself", async () => {
  const relaxed = await evaluateRailChecks({
    fileMap: { "a.js": "containers: []" },
    railConfig: { ...DEFAULT_RAIL_CONFIG, requireZeroContainers: false },
  });
  assert.equal(relaxed.ok, true);
  assert.equal(relaxed.checks.length, 0);
  const railFile = await evaluateRailChecks({
    fileMap: { "rail.json": '{"checks":["echo containers: none"]}' },
    railConfig: DEFAULT_RAIL_CONFIG,
  });
  assert.equal(railFile.ok, true);
});

test("evaluateRailChecks fails closed on non-zero exit, thrown exec, bad result, and missing runExec", async () => {
  const railConfig = { ...DEFAULT_RAIL_CONFIG, checks: ["first", "second"] };
  const calls = [];
  const nonZero = await evaluateRailChecks({
    fileMap: {},
    railConfig,
    runExec: async (cmd) => {
      calls.push(cmd);
      return { exitCode: 2, stderr: "boom" };
    },
  });
  assert.equal(nonZero.ok, false);
  assert.equal(nonZero.failedCheck, "first");
  assert.deepEqual(calls, ["first"]);
  assert.equal(nonZero.checks.at(-1).exitCode, 2);
  assert.equal(nonZero.checks.at(-1).detail, "boom");
  const thrown = await evaluateRailChecks({
    fileMap: {},
    railConfig,
    runExec: async () => {
      throw new Error("exec down");
    },
  });
  assert.equal(thrown.ok, false);
  assert.equal(thrown.checks.at(-1).detail, "exec down");
  const malformed = await evaluateRailChecks({ fileMap: {}, railConfig, runExec: async () => ({}) });
  assert.equal(malformed.ok, false);
  const missing = await evaluateRailChecks({ fileMap: {}, railConfig });
  assert.equal(missing.ok, false);
  assert.equal(missing.failedCheck, "first");
  assert.equal(missing.checks.at(-1).exitCode, -1);
});

test("probeCandidatePreview probes root and health for worker-js", async () => {
  const report = await probeCandidatePreview({
    env: loaderEnv(),
    boxName: BOX,
    fileMap: files(workerSource(200)),
    railConfig: { ...DEFAULT_RAIL_CONFIG, healthPathExplicit: false },
    origin: ORIGIN,
  });
  assert.equal(report.ok, true);
  assert.equal(report.mode, "worker-js");
  assert.equal(report.error, null);
  assert.deepEqual(
    report.probes.map((probe) => [probe.path, probe.status]),
    [
      ["/", 200],
      ["/health", 200],
    ]
  );
});

test("probeCandidatePreview tolerates a defaulted 404 health but not an explicit one", async () => {
  const source = workerSource(404);
  const defaulted = await probeCandidatePreview({
    env: loaderEnv(),
    boxName: BOX,
    fileMap: files(source),
    railConfig: { ...DEFAULT_RAIL_CONFIG, healthPathExplicit: false },
    origin: ORIGIN,
  });
  assert.equal(defaulted.ok, true);
  const explicit = await probeCandidatePreview({
    env: loaderEnv(),
    boxName: BOX,
    fileMap: files(source),
    railConfig: { ...DEFAULT_RAIL_CONFIG, healthPathExplicit: true },
    origin: ORIGIN,
  });
  assert.equal(explicit.ok, false);
  assert.equal(explicit.probes.at(-1).status, 404);
});

test("probeCandidatePreview status boundaries 200, 399 pass; 199, 400 fail", async () => {
  const railConfig = { ...DEFAULT_RAIL_CONFIG, healthPathExplicit: true };
  const expectations = [
    [200, true],
    [399, true],
    [199, false],
    [400, false],
    [500, false],
  ];
  for (const [status, expected] of expectations) {
    const report = await probeCandidatePreview({
      env: loaderEnv(),
      boxName: BOX,
      fileMap: files(workerSource(status)),
      railConfig,
      origin: ORIGIN,
    });
    assert.equal(report.ok, expected, String(status));
  }
  const rootBad = await probeCandidatePreview({
    env: loaderEnv(),
    boxName: BOX,
    fileMap: files(workerSource(200, 404)),
    railConfig,
    origin: ORIGIN,
  });
  assert.equal(rootBad.ok, false);
  assert.equal(rootBad.probes.length, 1);
});

test("probeCandidatePreview enforces latency, loader absence and static mode", async () => {
  const slowSource = [
    "export default { async fetch() {",
    "  await new Promise((resolve) => setTimeout(resolve, 120));",
    '  return new Response("ok");',
    "} };",
  ].join("\n");
  const slow = await probeCandidatePreview({
    env: loaderEnv(),
    boxName: BOX,
    fileMap: files(slowSource),
    railConfig: { ...DEFAULT_RAIL_CONFIG, maxLatencyMs: 50, healthPathExplicit: true },
    origin: ORIGIN,
  });
  assert.equal(slow.ok, false);
  assert.equal(slow.probes[0].statusOk, true);
  assert.equal(slow.probes[0].latencyOk, false);
  const noLoader = await probeCandidatePreview({
    env: {},
    boxName: BOX,
    fileMap: files(workerSource(200)),
    railConfig: DEFAULT_RAIL_CONFIG,
    origin: ORIGIN,
  });
  assert.equal(noLoader.ok, false);
  const staticSite = await probeCandidatePreview({
    env: {},
    boxName: BOX,
    fileMap: { "index.html": "<h1>hi</h1>" },
    railConfig: { ...DEFAULT_RAIL_CONFIG, healthPathExplicit: true },
    origin: ORIGIN,
  });
  assert.equal(staticSite.ok, true);
  assert.equal(staticSite.mode, "static-html");
  assert.equal(staticSite.probes.length, 1);
  const sameRoot = await probeCandidatePreview({
    env: loaderEnv(),
    boxName: BOX,
    fileMap: files(workerSource(500)),
    railConfig: { ...DEFAULT_RAIL_CONFIG, healthPath: "/", healthPathExplicit: true },
    origin: ORIGIN,
  });
  assert.equal(sameRoot.probes.length, 1);
  assert.equal(sameRoot.ok, true);
});

test("probeCandidatePreview reports a thrown preview as failure", async () => {
  const report = await probeCandidatePreview({
    env: {
      LOADER: {
        get() {
          throw new Error("loader exploded");
        },
      },
    },
    boxName: BOX,
    fileMap: files(workerSource(200)),
    railConfig: DEFAULT_RAIL_CONFIG,
    origin: ORIGIN,
  });
  assert.equal(report.ok, false);
  assert.equal(typeof report.error, "string");
});

for (const [label, makeStore] of STORES) {
  test(`pipeline promotes, rejects fail-closed, and rolls back (${label})`, async () => {
    const env = loaderEnv();
    const store = makeStore();
    assert.equal(store.getLiveRelease(BOX), null);
    const first = await runRailReleasePipeline({
      env,
      boxName: BOX,
      commitOid: "a".repeat(40),
      fileMap: files(workerSource(200)),
      store,
      origin: ORIGIN + SLASH,
    });
    assert.equal(first.ok, true);
    assert.match(first.receiptHash, /^[0-9a-f]{64}$/);
    assert.equal(first.release.status, "live");
    assert.equal(first.zeroContainers, true);
    assert.equal(first.liveUrl, `${ORIGIN}/live/${BOX}/`);
    assert.equal(first.previewUrl, `${ORIGIN}/preview/${BOX}/`);
    assert.equal(store.getLiveRelease(BOX).id, first.release.id);
    assert.equal(store.getLiveRelease(BOX).fileMap["worker.js"], workerSource(200));

    const second = await runRailReleasePipeline({
      env,
      boxName: BOX,
      commitOid: "b".repeat(40),
      fileMap: files(workerSource(500)),
      store,
      origin: ORIGIN,
    });
    assert.equal(second.ok, false);
    assert.equal(second.stage, "probe");
    assert.equal(second.activeRelease.id, first.release.id);
    assert.equal(store.getLiveRelease(BOX).commitOid, "a".repeat(40));
    assert.equal(store.getLiveRelease(BOX).status, "live");
    assert.equal(store.listReleases(BOX)[0].status, "rejected");

    const third = await runRailReleasePipeline({
      env,
      boxName: BOX,
      commitOid: "c".repeat(40),
      fileMap: files(workerSource(200), { "notes.txt": "v3" }),
      store,
      origin: ORIGIN,
    });
    assert.equal(third.ok, true);
    assert.notEqual(third.receiptHash, first.receiptHash);
    assert.equal(store.getLiveRelease(BOX).id, third.release.id);
    const statuses = store.listReleases(BOX).map((release) => release.status);
    assert.deepEqual(statuses, ["live", "rejected", "superseded"]);

    const rolled = store.rollbackRelease(BOX);
    assert.equal(rolled.ok, true);
    assert.equal(rolled.release.id, first.release.id);
    assert.equal(store.getLiveRelease(BOX).id, first.release.id);
    const after = store.listReleases(BOX).map((release) => release.status);
    assert.deepEqual(after, ["rolled_back", "rejected", "live"]);

    const again = store.rollbackRelease(BOX);
    assert.equal(again.ok, false);
    assert.equal(typeof again.error, "string");
    assert.equal(store.getLiveRelease(BOX).id, first.release.id);
  });

  test(`rollback guards and explicit targets (${label})`, async () => {
    const store = makeStore();
    assert.equal(store.rollbackRelease("nobody").ok, false);
    const env = loaderEnv();
    const ids = [];
    for (const oid of ["1", "2", "3"]) {
      const result = await runRailReleasePipeline({
        env,
        boxName: BOX,
        commitOid: oid,
        fileMap: files(workerSource(200), { "v.txt": oid }),
        store,
        origin: ORIGIN,
      });
      ids.push(result.release.id);
    }
    const rejected = store.recordRejected({
      boxName: BOX,
      commitOid: "x",
      fileMap: {},
      checkReport: null,
      probeReport: null,
      reason: "nope",
    });
    assert.equal(store.rollbackRelease(BOX, rejected.id).ok, false);
    assert.equal(store.rollbackRelease(BOX, ids[2]).ok, false);
    assert.equal(store.rollbackRelease(BOX, 9999).ok, false);
    assert.equal(store.getLiveRelease(BOX).id, ids[2]);
    const jump = store.rollbackRelease(BOX, ids[0]);
    assert.equal(jump.ok, true);
    assert.equal(store.getLiveRelease(BOX).id, ids[0]);
    assert.equal(store.getLiveRelease("other"), null);
  });

  test(`listReleases is newest-first, limited, and isolated per box (${label})`, () => {
    const store = makeStore();
    for (const oid of ["1", "2", "3"]) {
      store.promoteRelease({ boxName: BOX, commitOid: oid, fileMap: {}, checkReport: {}, probeReport: {}, receiptHash: oid });
    }
    store.promoteRelease({ boxName: "b2", commitOid: "z", fileMap: {}, checkReport: {}, probeReport: {}, receiptHash: "z" });
    assert.deepEqual(
      store.listReleases(BOX).map((release) => release.commitOid),
      ["3", "2", "1"]
    );
    assert.equal(store.listReleases(BOX, 2).length, 2);
    assert.equal(store.listReleases(BOX, 0).length, 0);
    assert.equal(store.listReleases("b2").length, 1);
    assert.equal(store.getLiveRelease(BOX).commitOid, "3");
  });

  test(`pipeline rejects bad config, containers and failing checks without touching live (${label})`, async () => {
    const env = loaderEnv();
    const store = makeStore();
    const base = await runRailReleasePipeline({
      env,
      boxName: BOX,
      commitOid: "ok",
      fileMap: files(workerSource(200)),
      store,
      origin: ORIGIN,
    });
    const cases = [
      ["config", files(workerSource(200), { "rail.json": '{"requireZeroContainers": false}' })],
      ["checks", files(workerSource(200), { "package.json": '{"@cloudflare/sandbox":"1"}' })],
      ["checks", files(workerSource(200), { "rail.json": '{"checks":["lint"]}' })],
    ];
    for (const [stage, fileMap] of cases) {
      const result = await runRailReleasePipeline({
        env,
        boxName: BOX,
        commitOid: stage,
        fileMap,
        store,
        origin: ORIGIN,
        runExec: undefined,
      });
      assert.equal(result.ok, false);
      assert.equal(result.stage, stage);
      assert.equal(result.activeRelease.id, base.release.id);
    }
    const failing = await runRailReleasePipeline({
      env,
      boxName: BOX,
      commitOid: "f",
      fileMap: files(workerSource(200), { "rail.json": '{"checks":["lint"]}' }),
      store,
      origin: ORIGIN,
      runExec: async () => ({ exitCode: 1, stderr: "lint failed" }),
    });
    assert.equal(failing.ok, false);
    assert.equal(failing.stage, "checks");
    assert.equal(store.listReleases(BOX).filter((release) => release.status === "rejected").length, 4);
    assert.equal(store.getLiveRelease(BOX).id, base.release.id);
  });
}

test("receiptHash is deterministic across stores and sensitive to inputs", async () => {
  const env = loaderEnv();
  const run = async (commitOid, source) => {
    const result = await runRailReleasePipeline({
      env,
      boxName: BOX,
      commitOid,
      fileMap: files(source),
      store: new RailReleaseStore(),
      origin: ORIGIN,
    });
    return result.receiptHash;
  };
  const a = await run("1", workerSource(200));
  assert.equal(a, await run("1", workerSource(200)));
  assert.notEqual(a, await run("2", workerSource(200)));
  assert.notEqual(a, await run("1", workerSource(201)));
});

test("sqlite store reloads the same history from the same database", () => {
  const sql = sqlStorage();
  const writer = new RailReleaseStore(sql);
  writer.promoteRelease({ boxName: BOX, commitOid: "1", fileMap: { "a.js": new TextEncoder().encode("x") }, checkReport: { ok: true }, probeReport: { ok: true }, receiptHash: "h1" });
  const reader = new RailReleaseStore(sql);
  const live = reader.getLiveRelease(BOX);
  assert.equal(live.commitOid, "1");
  assert.deepEqual(live.fileMap, { "a.js": "x" });
  assert.deepEqual(live.checkReport, { ok: true });
  assert.equal(live.receiptHash, "h1");
});
