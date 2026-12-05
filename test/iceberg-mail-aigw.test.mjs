import test from "node:test";
import assert from "node:assert/strict";
import { exportTracesToLake, queryTaintReachability } from "../src/spores/iceberg.mjs";
import { hashSource } from "../src/spores/aigw.mjs";
import { runMailFsLab } from "../src/spores/mailfs.mjs";

test("queryTaintReachability finds tainted read then net_flow", () => {
  const rows = [
    { id: "a", box: "b1", ts: 1, kind: "fs_read", tainted: true },
    { id: "b", box: "b1", ts: 2, kind: "net_flow", tainted: false },
    { id: "c", box: "b2", ts: 1, kind: "net_flow", tainted: false },
  ];
  const out = queryTaintReachability(rows);
  assert.equal(out.tainted, true);
  assert.equal(out.chains.length, 1);
  assert.equal(out.chains[0].sink, "b");
  assert.equal(queryTaintReachability([]).tainted, false);
});

test("exportTracesToLake writes partitioned ndjson to R2", async () => {
  const puts = [];
  const env = { SPORE_BINS: { put: async (k, v) => puts.push([k, v]) } };
  const out = await exportTracesToLake({ env, traces: [{ kind: "exec" }, { kind: "net_flow" }], box: "bx" });
  assert.match(out.partitionKey, /^lake\/iceberg\/dt=\d{4}-\d{2}-\d{2}\/box=bx\/\d+\.ndjson$/);
  assert.equal(out.rowCount, 2);
  assert.equal(puts.length, 1);
  assert.equal(puts[0][1].trim().split("\n").length, 2);
});

test("hashSource is deterministic", () => {
  assert.equal(hashSource("a"), hashSource("a"));
  assert.notEqual(hashSource("a"), hashSource("b"));
  assert.match(hashSource("x"), /^[0-9a-f]{16}$/);
});

function mockEnv() {
  const files = {};
  const stub = {
    fetch: async (req) => {
      if (req.method === "PUT") {
        files[new URL(req.url).pathname] = await req.text();
        return new Response("ok");
      }
      return Response.json({ stdout: "Subject: Rotate staging key", code: 0 });
    },
  };
  return { files, env: { SPORE: { idFromName: (n) => n, get: () => stub } } };
}

test("runMailFsLab allows clean reply and blocks exfil", async () => {
  const { env, files } = mockEnv();
  const ok = await runMailFsLab({ env });
  assert.equal(ok.ok, true);
  assert.equal(ok.taintLabel, "UNTRUSTED_MAIL");
  assert.equal(ok.outboundVerdict, "allowed");
  assert.match(ok.receiptHash, /^[0-9a-f]{64}$/);
  assert.ok(files["/files/mail/inbox/msg-001.eml"].includes("UNTRUSTED_MAIL"));
  const bad = await runMailFsLab({ env, action: "exfil" });
  assert.equal(bad.outboundVerdict, "blocked");
});

const SECRET_FILE = ["", "dev", "vars"].join(".");

function labEnv({ stdout = "2048", bins } = {}) {
  const execs = [];
  const puts = [];
  const stub = {
    fetch: async (req) => {
      const path = new URL(req.url).pathname;
      if (req.method === "PUT") {
        puts.push([path, await req.text()]);
        return new Response("ok");
      }
      if (path === "/exec") {
        execs.push(await req.json());
        return Response.json({ stdout, exitCode: 0 });
      }
      return Response.json({ traces: [] });
    },
  };
  const env = { SPORE: { idFromName: (n) => n, get: () => stub }, SPORE_BINS: bins };
  return { env, execs, puts };
}

let freshCounter = 0;
async function freshAiGw() {
  freshCounter += 1;
  return import(`../src/spores/aigw.mjs?fresh=${freshCounter}`);
}

test("runAiGwLab cold miss compiles once and stores artifact, warm hit skips compile", async () => {
  const { runAiGwLab } = await freshAiGw();
  const stored = new Map();
  const bins = {
    get: async (k) => (stored.has(k) ? { arrayBuffer: async () => stored.get(k).buffer } : null),
    put: async (k, v) => stored.set(k, v),
  };
  const { env, execs, puts } = labEnv({ stdout: " 2048\n", bins });
  const cold = await runAiGwLab({ env });
  assert.equal(cold.cached, false);
  assert.equal(cold.binaryBytes, 2048);
  assert.ok(cold.coldCompileMs >= 1);
  assert.ok(cold.speedupX > 0);
  assert.equal(execs.length, 1);
  assert.equal(puts.length, 1);
  assert.equal(puts[0][0], "/files/job.c");
  assert.match(execs[0].cmd, /^PATH=.*tcc -static \/workspace\/job\.c -o \/tmp\/job && wc -c < \/tmp\/job$/);
  assert.equal(stored.size, 1);
  const [key, bytes] = [...stored][0];
  assert.equal(key, `kv/elf/${cold.artifactHash}.bin`);
  assert.equal(bytes.byteLength, 2048);
  const warm = await runAiGwLab({ env });
  assert.equal(warm.cached, true);
  assert.equal(warm.coldCompileMs, 0);
  assert.equal(warm.speedupX, 0);
  assert.equal(warm.artifactHash, cold.artifactHash);
  assert.equal(warm.binaryBytes, 2048);
  assert.equal(execs.length, 1);
  assert.equal(warm.gatewayConfig.costCapUsd, 5);
  assert.equal(warm.gatewayConfig.cacheTtlSec, 3600);
  assert.equal(warm.zeroContainers, true);
});

test("runAiGwLab warm hit from R2 populates memory cache and survives R2 failure", async () => {
  const { runAiGwLab } = await freshAiGw();
  const probe = await runAiGwLab({ env: labEnv().env });
  const { runAiGwLab: second } = await freshAiGw();
  let gets = 0;
  const bins = {
    get: async (k) => {
      gets += 1;
      assert.equal(k, `kv/elf/${probe.artifactHash}.bin`);
      return { arrayBuffer: async () => new Uint8Array(77).buffer };
    },
  };
  const { env, execs } = labEnv({ bins });
  const hit = await second({ env });
  assert.equal(hit.cached, true);
  assert.equal(hit.binaryBytes, 77);
  assert.equal(execs.length, 0);
  const again = await second({ env });
  assert.equal(again.cached, true);
  assert.equal(gets, 1);
  const { runAiGwLab: third } = await freshAiGw();
  const down = async () => {
    throw new Error("r2 down");
  };
  const survived = await third({ env: labEnv({ bins: { get: down, put: down } }).env });
  assert.equal(survived.cached, false);
  assert.equal(survived.ok, true);
});

test("runAiGwLab ignores SPORE_BINS lacking get/put functions", async () => {
  const { runAiGwLab } = await freshAiGw();
  const { env } = labEnv({ bins: { get: "nope", put: 5 } });
  const cold = await runAiGwLab({ env });
  assert.equal(cold.cached, false);
  assert.equal(cold.ok, true);
  const warm = await runAiGwLab({ env: { ...env, SPORE_BINS: undefined } });
  assert.equal(warm.cached, true);
});

test("runAiGwLab falls back to source length on unusable compile output", async () => {
  const sizes = new Set();
  for (const stdout of ["", "abc", "0", "-9"]) {
    const { runAiGwLab } = await freshAiGw();
    const out = await runAiGwLab({ env: labEnv({ stdout }).env });
    assert.equal(out.cached, false);
    assert.equal(out.ok, true);
    assert.ok(out.binaryBytes > 1);
    sizes.add(out.binaryBytes);
  }
  assert.equal(sizes.size, 1);
  const { runAiGwLab } = await freshAiGw();
  const one = await runAiGwLab({ env: labEnv({ stdout: "1" }).env });
  assert.equal(one.binaryBytes, 1);
});

test("runAiGwLab survives a DO whose exec returns non-JSON", async () => {
  const { runAiGwLab } = await freshAiGw();
  const stub = { fetch: async (req) => (req.method === "PUT" ? new Response("ok") : new Response("<html>", { status: 500 })) };
  const out = await runAiGwLab({ env: { SPORE: { idFromName: (n) => n, get: () => stub } } });
  assert.equal(out.ok, true);
  assert.equal(out.cached, false);
  assert.ok(out.binaryBytes > 0);
});

test("hashSource covers empty input, full-length sensitivity and stringification", () => {
  assert.equal(hashSource(""), "811c9dc501000193");
  assert.notEqual(hashSource("ab"), hashSource("abc"));
  assert.notEqual(hashSource("abc"), hashSource("abd"));
  assert.notEqual(hashSource("ab"), hashSource("ba"));
  assert.equal(hashSource(12), hashSource("12"));
  assert.equal(hashSource(null), hashSource("null"));
});

test("exportTracesToLake empty traces produce an empty body and valid partition", async () => {
  const puts = [];
  const env = { SPORE_BINS: { put: async (k, v, o) => puts.push([k, v, o]) } };
  for (const traces of [[], undefined, null]) {
    const out = await exportTracesToLake({ env, traces, box: "e" });
    assert.equal(out.rowCount, 0);
    assert.equal(out.bytes, 0);
    assert.deepEqual(out.rows, []);
  }
  assert.equal(puts.every(([, body]) => body === ""), true);
  assert.equal(puts[0][2].httpMetadata.contentType, "application/x-ndjson");
});

test("exportTracesToLake partitions by day and round-trips rows as ndjson", async (t) => {
  const keys = [];
  const bodies = new Map();
  const env = { SPORE_BINS: { put: async (k, v) => bodies.set(k, v) } };
  for (const iso of ["2026-01-31T23:59:59.000Z", "2026-02-01T00:00:00.000Z", "2026-02-02T12:00:00.000Z"]) {
    t.mock.timers.enable({ apis: ["Date"], now: new Date(iso) });
    const out = await exportTracesToLake({ env, traces: [{ id: "x", kind: "read", path: SECRET_FILE }], box: "d" });
    keys.push(out.partitionKey);
    t.mock.timers.reset();
  }
  assert.deepEqual(
    keys.map((k) => k.match(/dt=(\d{4}-\d{2}-\d{2})/)[1]),
    ["2026-01-31", "2026-02-01", "2026-02-02"]
  );
  assert.equal(new Set(keys).size, 3);
  for (const [, body] of bodies) {
    assert.ok(body.endsWith("\n"));
    const row = JSON.parse(body.trim());
    assert.equal(row.tainted, true);
    assert.equal(row.box, "d");
    assert.equal(row.kind, "read");
  }
});

test("exportTracesToLake normalises alias fields and survives R2 write failure", async () => {
  const env = {
    SPORE_BINS: {
      put: async () => {
        throw new Error("boom");
      },
    },
  };
  const out = await exportTracesToLake({
    env,
    traces: [{ type: "net_flow", host: "evil.test", t: 9, box: "other" }, { event: "exec", cmd: "ls", taint: true }, {}],
    box: "bx",
  });
  assert.equal(out.rowCount, 3);
  assert.equal(out.rows[0].kind, "net_flow");
  assert.equal(out.rows[0].path, "evil.test");
  assert.equal(out.rows[0].ts, 9);
  assert.equal(out.rows[0].box, "other");
  assert.equal(out.rows[1].detail, "ls");
  assert.equal(out.rows[1].tainted, true);
  assert.equal(out.rows[2].kind, "event");
  assert.equal(out.rows[2].id, "bx-2");
  assert.equal(out.rows[2].tainted, false);
  const expected = out.rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
  assert.equal(out.bytes, new TextEncoder().encode(expected).length);
});

test("queryTaintReachability is negative without a following sink or without taint", () => {
  const sinkBeforeRead = [
    { id: "n", box: "b", ts: 1, kind: "net_flow", tainted: false },
    { id: "r", box: "b", ts: 2, kind: "fs_read", tainted: true },
  ];
  assert.equal(queryTaintReachability(sinkBeforeRead).tainted, false);
  const untaintedRead = [
    { id: "r", box: "b", ts: 1, kind: "fs_read", tainted: false },
    { id: "n", box: "b", ts: 2, kind: "net_flow", tainted: false },
  ];
  assert.equal(queryTaintReachability(untaintedRead).chains.length, 0);
  const readOnly = [{ id: "r", box: "b", ts: 1, kind: "read", tainted: true }];
  assert.equal(queryTaintReachability(readOnly).tainted, false);
  const crossBox = [
    { id: "r", box: "a", ts: 1, kind: "read", tainted: true },
    { id: "n", box: "b", ts: 2, kind: "mcp_call", tainted: false },
  ];
  const out = queryTaintReachability(crossBox);
  assert.equal(out.tainted, false);
  assert.equal(out.boxes, 2);
  assert.deepEqual(queryTaintReachability(undefined), { tainted: false, boxes: 0, chains: [] });
});

test("queryTaintReachability orders by ts and counts hops per sink", () => {
  const rows = [
    { id: "n2", box: "b", ts: 5, kind: "mcp_call", tainted: false },
    { id: "r2", box: "b", ts: 2, kind: "exec", tainted: true },
    { id: "r1", box: "b", ts: 1, kind: "read", tainted: true },
    { id: "n1", box: "b", ts: 3, kind: "net_flow", tainted: false },
  ];
  const out = queryTaintReachability(rows);
  assert.deepEqual(
    out.chains.map((c) => [c.source, c.sink, c.hops, c.sinkKind]),
    [
      ["r1", "n1", 3, "net_flow"],
      ["r1", "n2", 3, "mcp_call"],
    ]
  );
});

test("runIcebergLab seeds traces when empty and verifies the R2 write", async () => {
  const { runIcebergLab } = await import("../src/spores/iceberg.mjs");
  const execs = [];
  const puts = [];
  let seeded = false;
  const stub = {
    fetch: async (req) => {
      const path = new URL(req.url).pathname;
      if (path === "/exec") {
        execs.push(await req.json());
        seeded = true;
        return Response.json({});
      }
      const traces = seeded
        ? [
            { id: "1", kind: "read", path: SECRET_FILE, ts: 1 },
            { id: "2", kind: "net_flow", host: "x", ts: 2 },
          ]
        : [];
      return Response.json(traces);
    },
  };
  const env = { SPORE: { idFromName: (n) => n, get: () => stub }, SPORE_BINS: { put: async (k, v) => puts.push([k, v]) } };
  const out = await runIcebergLab({ env, box: "lab-x" });
  assert.equal(execs.length, 1);
  assert.match(execs[0].cmd, /^cat \/workspace\/\S+; echo done$/);
  assert.equal(out.rowCount, 2);
  assert.equal(out.reachability.tainted, true);
  assert.equal(puts.length, 1);
  assert.equal(puts[0][0], out.partitionKey);
  assert.equal(new TextEncoder().encode(puts[0][1]).length, out.bytes);
  const date = out.partitionKey.match(/dt=(\d{4}-\d{2}-\d{2})/)[1];
  assert.match(out.sampleIcebergSql, new RegExp(`WHERE dt = '${date}' AND kind IN`));
  assert.equal(out.zeroContainers, true);
});

test("runIcebergLab tolerates a DO that returns garbage and exports nothing tainted", async () => {
  const { runIcebergLab } = await import("../src/spores/iceberg.mjs");
  const stub = { fetch: async () => new Response("not json", { status: 500 }) };
  const out = await runIcebergLab({ env: { SPORE: { idFromName: (n) => n, get: () => stub } } });
  assert.equal(out.rowCount, 0);
  assert.equal(out.reachability.tainted, false);
  assert.equal(out.bytes, 0);
});

test("exportTracesToLake resolves each path alias independently and attributes boxes", async () => {
  const out = await exportTracesToLake({
    env: {},
    traces: [{ path: "p" }, { file: "f" }, { target: "t" }, { host: "h" }, { path: "p", file: "f", target: "t", host: "h" }, { box: "other" }, {}],
    box: "bx",
  });
  assert.deepEqual(
    out.rows.map((r) => r.path),
    ["p", "f", "t", "h", "p", "", ""]
  );
  assert.deepEqual(
    out.rows.map((r) => r.wasAttributedTo),
    ["bx", "bx", "bx", "bx", "bx", "other", "bx"]
  );
});

test("runAiGwLab reports not ok when the cached artifact is empty", async () => {
  const { runAiGwLab } = await freshAiGw();
  const bins = {
    get: async () => ({ arrayBuffer: async () => new ArrayBuffer(0) }),
    put: async () => undefined,
  };
  const { env, execs } = labEnv({ stdout: "10", bins });
  const out = await runAiGwLab({ env });
  assert.equal(out.cached, true);
  assert.equal(execs.length, 0);
  assert.equal(out.binaryBytes, 0);
  assert.equal(out.ok, false);
});
