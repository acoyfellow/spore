import test from "node:test";
import assert from "node:assert/strict";
import {
  BoxTracer,
  TRACE_SCHEMA_V2,
  classifyErrno,
  classifyPath,
  extractArgv0,
  normalizeCmdShape,
  splitBitboardHex,
} from "../src/trace.mjs";
import {
  analyzeHotSequences,
  buildForkFlamegraph,
  buildTaintHeatmap,
  buildTraceAnalyticsReport,
} from "../src/trace-tools.mjs";
import { V8_PRESETS, evalInV8Loader } from "../src/v8-sidecar.mjs";

test("BoxTracer v2 writes 19 blobs, 16 doubles, box_id index, bitboard split, and trips loop breaker", () => {
  const written = [];
  const env = {
    ANALYTICS: {
      writeDataPoint(dp) {
        written.push(dp);
      },
    },
  };
  const tracer = new BoxTracer({ env, boxId: "box-alpha" });
  tracer.record("exec", { cmd: "cat /workspace/a.txt", exitCode: 1, stderr: "No such file", wallMs: 12, dirtyPages: 2, bitboardHex: "0x0000000100000009" });
  tracer.record("exec", { cmd: "cat /workspace/a.txt", exitCode: 1, stderr: "No such file", wallMs: 14, dirtyPages: 2, bitboardHex: "0x0000000100000009" });
  tracer.record("exec", { cmd: "cat /workspace/a.txt", exitCode: 1, stderr: "No such file", wallMs: 11, dirtyPages: 2, bitboardHex: "0x0000000100000009" });

  assert.equal(written.length, 3);
  assert.deepEqual(written[0].indexes, ["box-alpha"]);
  assert.equal(written[0].blobs.length, TRACE_SCHEMA_V2.blobs.length);
  assert.equal(written[0].doubles.length, TRACE_SCHEMA_V2.doubles.length);
  assert.equal(written[0].doubles[14], 9);
  assert.equal(written[0].doubles[15], 1);

  const loop = tracer.detectLoopBreaker(3);
  assert.equal(loop.tripped, true);
  assert.equal(loop.argv0, "cat");

  const report = buildTraceAnalyticsReport(tracer.list());
  assert.equal(report.totalEvents, 3);
  assert.equal(report.hotSequences.length, 1);
  assert.equal(report.flamegraph[0].boxId, "box-alpha");
});

test("trace helpers normalize paths, commands, errnos, bitboards, and taint heatmaps cleanly", () => {
  assert.equal(extractArgv0("PATH=/opt/bin tcc -static foo.c"), "tcc");
  assert.equal(normalizeCmdShape("echo 'secret123' 42"), "echo 'S' N");
  assert.equal(classifyPath("/workspace/app.c"), "/workspace:.c");
  assert.equal(classifyPath("/mnt/v8/job.js"), "/mnt/v8:.js");
  assert.equal(classifyErrno({ code: 1, stderr: "Operation not permitted" }), "EPERM");
  assert.deepEqual(splitBitboardHex("0x000000020000000f"), { lo32: 15, hi32: 2 });

  const hm = buildTaintHeatmap([
    { kind: "net_flow", taint_labels: "tainted", target: "api.example.com", verdict: "allow" },
  ]);
  assert.equal(hm.rows[0].nearMiss, true);
  assert.equal(hm.recommendations.length, 1);
  assert.equal(analyzeHotSequences([]).length, 0);
  assert.equal(buildForkFlamegraph([]).length, 0);
});

test("V8 sidecar validates input and handles unbound loader cleanly", async () => {
  assert.deepEqual(Object.keys(V8_PRESETS), ["sieve", "json", "egress"]);
  const res = await evalInV8Loader({ env: {}, code: "return 42;" });
  assert.equal(res.ok, false);
  assert.equal(res.loaderBound, false);
});
