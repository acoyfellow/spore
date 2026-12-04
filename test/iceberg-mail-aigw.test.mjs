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
