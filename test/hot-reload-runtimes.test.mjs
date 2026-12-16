import assert from "node:assert/strict";
import test from "node:test";
import {
  createRailEventStream,
  injectRailLiveReloadHtml,
  resolveDeployVersion,
  stampVersionHeader,
} from "../src/hot-reload.mjs";
import {
  SPORE_RUNTIMES,
  TetherRelayHub,
  getRuntimeBootTelemetry,
  getRuntimeMeta,
  listRuntimes,
  normalizeRuntimeId,
  recordRuntimeBootTelemetry,
  resetRuntimeBootTelemetry,
} from "../src/runtimes.mjs";

function fakeSocket() {
  const sent = [];
  return { sent, send: (raw) => sent.push(JSON.parse(raw)) };
}

function lastOfType(socket, type) {
  return socket.sent.findLast((message) => message.type === type);
}

test("resolveDeployVersion prefers metadata, then SPORE_VERSION, then dev-local", () => {
  assert.equal(resolveDeployVersion({ CF_VERSION_METADATA: { id: "v1" }, SPORE_VERSION: "v2" }), "v1");
  assert.equal(resolveDeployVersion({ CF_VERSION_METADATA: { id: "  " }, SPORE_VERSION: "v2" }), "v2");
  assert.equal(resolveDeployVersion({ CF_VERSION_METADATA: { id: 7 } }), "dev-local");
  assert.equal(resolveDeployVersion(undefined), "dev-local");
  assert.equal(resolveDeployVersion(null), "dev-local");
});

test("stampVersionHeader sets version and merges exposed headers idempotently", async () => {
  const original = new Response("body", { status: 201, headers: { "access-control-expose-headers": "etag", "x-keep": "1" } });
  const stamped = stampVersionHeader(original, "abc");
  assert.equal(stamped.status, 201);
  assert.equal(stamped.headers.get("x-spore-version"), "abc");
  assert.equal(stamped.headers.get("x-keep"), "1");
  assert.deepEqual(stamped.headers.get("access-control-expose-headers").split(", "), ["etag", "x-spore-version"]);
  assert.equal(await stamped.text(), "body");
  const again = stampVersionHeader(stampVersionHeader(new Response("b", { headers: { "access-control-expose-headers": "etag" } }), "abc"), "abc");
  assert.equal(again.headers.get("access-control-expose-headers"), "etag, x-spore-version");
  assert.equal(stampVersionHeader(new Response("x"), "").headers.get("x-spore-version"), "dev-local");
});

test("stampVersionHeader preserves 101 upgrades and no-body statuses", () => {
  const upgrade = { status: 101, headers: new Headers(), webSocket: {} };
  assert.equal(stampVersionHeader(upgrade, "v"), upgrade);
  assert.equal(stampVersionHeader(null, "v"), null);
  const empty = stampVersionHeader(new Response(null, { status: 204 }), "v");
  assert.equal(empty.status, 204);
  assert.equal(empty.headers.get("x-spore-version"), "v");
});

test("injectRailLiveReloadHtml injects once before </body> and is idempotent", () => {
  const html = "<html><body><p>hi</p></BODY></html>";
  const once = injectRailLiveReloadHtml(html, { owner: "team", boxName: "my box", releaseId: "r1", version: "v" });
  assert.ok(once.indexOf("<script") < once.indexOf("</BODY>"));
  assert.ok(once.startsWith("<html><body><p>hi</p><script"));
  assert.equal(injectRailLiveReloadHtml(once, { owner: "team", boxName: "my box", releaseId: "r2" }), once);
  const script = once.match(/<script[^>]*>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(script));
  assert.ok(script.includes("/live/team/my%20box/__rail_events"));
});

test("injectRailLiveReloadHtml ignores non-HTML and appends when no closers", () => {
  assert.equal(injectRailLiveReloadHtml('{"a":1}', { owner: "team", boxName: "b" }), '{"a":1}');
  assert.equal(injectRailLiveReloadHtml("plain text", { owner: "team", boxName: "b" }), "plain text");
  const bytes = new Uint8Array(2);
  assert.equal(injectRailLiveReloadHtml(bytes, { owner: "team", boxName: "b" }), bytes);
  const open = injectRailLiveReloadHtml("<body>x", { owner: "team", boxName: "b", releaseId: "1" });
  assert.ok(open.endsWith("</script>"));
  const closeOnly = injectRailLiveReloadHtml("x</html>", { owner: "team", boxName: "b" });
  assert.ok(closeOnly.endsWith("</script></html>"));
});

test("injectRailLiveReloadHtml escapes malicious box names and release ids", () => {
  const evil = '</script><img src=x onerror=alert(1)>"\';';
  const out = injectRailLiveReloadHtml("<body></body>", { owner: "team", boxName: evil, releaseId: evil });
  const closers = out.match(/<\/script>/gi) ?? [];
  assert.equal(closers.length, 1);
  assert.equal(out.includes("<img"), false);
  const script = out.match(/<script[^>]*>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(script));
  assert.ok(script.includes("%3C%2Fscript%3E"));
});

test("createRailEventStream emits a parseable initial SSE frame and closes on abort", async () => {
  const controller = new AbortController();
  const response = createRailEventStream({ boxName: "demo", releaseId: 42, version: "v9", signal: controller.signal });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/event-stream");
  assert.equal(response.headers.get("cache-control"), "no-store");
  const reader = response.body.getReader();
  const first = await reader.read();
  const frame = new TextDecoder().decode(first.value);
  const [eventLine, dataLine, ...rest] = frame.split("\n");
  assert.equal(eventLine, "event: rail");
  assert.deepEqual(rest, ["", ""]);
  const payload = JSON.parse(dataLine.slice("data: ".length));
  assert.equal(payload.box, "demo");
  assert.equal(payload.releaseId, "42");
  assert.equal(payload.version, "v9");
  assert.equal(typeof payload.at, "number");
  controller.abort();
  assert.equal((await reader.read()).done, true);
});

test("createRailEventStream defaults and pre-aborted signal", async () => {
  const controller = new AbortController();
  controller.abort();
  const response = createRailEventStream({ signal: controller.signal });
  const reader = response.body.getReader();
  const frame = new TextDecoder().decode((await reader.read()).value);
  const payload = JSON.parse(frame.split("\n")[1].slice(6));
  assert.equal(payload.box, "default");
  assert.equal(payload.version, "dev-local");
  assert.equal((await reader.read()).done, true);
});

test("runtime catalog has five frozen zero-container runtimes with honest boot telemetry", () => {
  resetRuntimeBootTelemetry();
  assert.equal(Object.isFrozen(SPORE_RUNTIMES), true);
  assert.deepEqual(SPORE_RUNTIMES.map((runtime) => runtime.id), ["linux-do", "darwin-xnu", "v8-isolate", "mario-vm", "circuit-box"]);
  for (const runtime of SPORE_RUNTIMES) {
    assert.equal(runtime.containers, 0);
    assert.equal(runtime.bootMs, null);
    assert.equal(runtime.bootMeasured, false);
    assert.equal(getRuntimeMeta(runtime.id), runtime);
    assert.equal(normalizeRuntimeId(runtime.id), runtime.id);
  }
  assert.equal(getRuntimeMeta("darwin-xnu").partnerUrl, "https:" + String.fromCharCode(47, 47) + "xnu.customer0.dev");
  assert.equal(getRuntimeMeta("circuit-box").arch, "f32-circuit");
  assert.equal(getRuntimeMeta("circuit-box").deterministic, true);
  const listedBefore = listRuntimes();
  assert.equal(listedBefore[0].bootMs, null);
  assert.equal(listedBefore[0].bootMeasured, false);
  assert.equal(listedBefore[0].bootLabel, "unmeasured");
  listedBefore[0].id = "mutated";
  assert.equal(SPORE_RUNTIMES[0].id, "linux-do");

  recordRuntimeBootTelemetry("linux-do", 48);
  recordRuntimeBootTelemetry("linux-do", 32);
  const telemetry = getRuntimeBootTelemetry("linux-do");
  assert.equal(telemetry.measured, true);
  assert.equal(telemetry.samples, 2);
  assert.equal(telemetry.lastBootMs, 32);
  assert.equal(telemetry.minBootMs, 32);
  assert.equal(telemetry.maxBootMs, 48);
  const listedAfter = listRuntimes();
  assert.equal(listedAfter[0].bootMs, 32);
  assert.equal(listedAfter[0].bootMeasured, true);
  assert.equal(listedAfter[0].bootLabel, "32ms");
  resetRuntimeBootTelemetry();
});

test("normalizeRuntimeId defaults and rejects prototype-pollution keys", () => {
  for (const bad of ["__proto__", "constructor", "prototype", "toString", "", "nope", undefined, 5, null]) {
    assert.equal(normalizeRuntimeId(bad), "linux-do");
  }
  assert.equal(normalizeRuntimeId("  DARWIN-XNU "), "darwin-xnu");
  assert.equal(getRuntimeMeta("__proto__"), null);
  assert.equal(getRuntimeMeta("constructor"), null);
  assert.equal(getRuntimeMeta("missing"), null);
});

function rig(options = {}) {
  const hub = new TetherRelayHub({ boxName: "mac", ...options });
  const sockets = { host: fakeSocket(), viewer: fakeSocket(), agent: fakeSocket() };
  const ids = {};
  for (const role of ["host", "viewer", "agent"]) {
    ids[role] = hub.attachPeer({ role, socket: sockets[role] }).id;
  }
  return { hub, sockets, ids };
}

test("TetherRelayHub routes exec_req from agent to host and exec_res back by reqId", async () => {
  const { hub, sockets, ids } = rig();
  const sent = hub.handleMessage(ids.agent, JSON.stringify({ type: "exec_req", reqId: "r1", command: "uname -a" }));
  assert.equal(sent.ok, true);
  assert.deepEqual(lastOfType(sockets.host, "exec_req"), { type: "exec_req", reqId: "r1", command: "uname -a", from: "agent", box: "mac" });
  assert.equal(hub.snapshot().pendingExecs, 1);
  const reply = hub.handleMessage(ids.host, { type: "exec_res", reqId: "r1", ok: true, code: 0, stdout: "Darwin 25.6\n", stderr: "" });
  assert.equal(reply.resolved, true);
  const result = await sent.result;
  assert.equal(result.stdout, "Darwin 25.6\n");
  assert.equal(result.code, 0);
  assert.equal(lastOfType(sockets.agent, "exec_res").reqId, "r1");
  assert.equal(hub.snapshot().pendingExecs, 0);
  assert.equal(hub.handleMessage(ids.host, { type: "exec_res", reqId: "r1" }).error, "unknown_req_id");
});

test("TetherRelayHub requestExec uses the agent peer and correlates concurrent requests", async () => {
  const { hub, ids } = rig();
  const a = hub.requestExec("echo a");
  const b = hub.requestExec("echo b");
  assert.notEqual(a.reqId, b.reqId);
  hub.handleMessage(ids.host, { type: "exec_res", reqId: b.reqId, stdout: "b" });
  hub.handleMessage(ids.host, { type: "exec_res", reqId: a.reqId, stdout: "a", ok: false, code: 2 });
  assert.equal((await a.result).stdout, "a");
  assert.equal((await a.result).ok, false);
  assert.equal((await b.result).stdout, "b");
  assert.equal(hub.snapshot().stats.execFailures, 1);
  const lonely = new TetherRelayHub();
  assert.equal(lonely.requestExec("x").error, "agent_unavailable");
});

test("TetherRelayHub exec boundaries fail closed", async () => {
  const { hub, ids } = rig();
  const first = hub.handleMessage(ids.agent, { type: "exec_req", reqId: "dup", command: "ls" });
  assert.equal(hub.handleMessage(ids.agent, { type: "exec_req", reqId: "dup", command: "ls" }).error, "duplicate_req_id");
  assert.equal(hub.handleMessage(ids.agent, { type: "exec_req", reqId: "", command: "ls" }).error, "invalid_req_id");
  assert.equal(hub.handleMessage(ids.agent, { type: "exec_req", reqId: "x".repeat(129), command: "ls" }).error, "invalid_req_id");
  assert.equal(hub.handleMessage(ids.agent, { type: "exec_req", reqId: "n", command: "  " }).error, "invalid_command");
  assert.equal(hub.handleMessage(ids.agent, { type: "exec_req", reqId: "n", command: "x".repeat(8193) }).error, "command_too_large");
  assert.equal(hub.handleMessage(ids.agent, { type: "exec_res", reqId: "dup" }).error, "exec_res_from_non_host");
  assert.equal(hub.handleMessage(ids.viewer, { type: "exec_res", reqId: "dup" }).error, "exec_res_from_non_host");
  hub.detachPeer(ids.agent);
  await assert.rejects(first.result, { code: "peer_detached" });
  assert.equal(hub.detachPeer(ids.agent).ok, false);
  hub.dispose();
});

test("TetherRelayHub exec queue cap, no host, and timeout", async () => {
  const { hub, ids } = rig({ execTimeoutMs: 20 });
  let last;
  for (let index = 0; index < 32; index += 1) {
    last = hub.handleMessage(ids.agent, { type: "exec_req", reqId: "q" + index, command: "ls" });
  }
  assert.equal(hub.handleMessage(ids.agent, { type: "exec_req", reqId: "over", command: "ls" }).error, "exec_queue_full");
  const keepAlive = setInterval(() => {}, 10);
  await assert.rejects(last.result, { code: "exec_timeout" });
  clearInterval(keepAlive);
  const bare = new TetherRelayHub();
  const agentId = bare.attachPeer({ role: "agent", socket: fakeSocket() }).id;
  assert.equal(bare.handleMessage(agentId, { type: "exec_req", reqId: "z", command: "ls" }).error, "host_unavailable");
});

test("TetherRelayHub blocks viewer input unless allowed, agent input passes", () => {
  const { hub, sockets, ids } = rig({ allowViewerInput: false });
  assert.equal(hub.handleMessage(ids.viewer, { type: "input", data: "k" }).error, "viewer_input_blocked");
  assert.equal(hub.handleMessage(ids.viewer, { type: "exec_req", reqId: "v", command: "ls" }).error, "viewer_input_blocked");
  assert.equal(sockets.host.sent.some((message) => message.type === "input"), false);
  assert.equal(hub.handleMessage(ids.agent, { type: "input", data: "a" }).ok, true);
  hub.setAllowViewerInput(true);
  assert.equal(hub.handleMessage(ids.viewer, { type: "input", data: "k" }).ok, true);
  assert.equal(lastOfType(sockets.host, "input").from, "viewer");
  hub.setAllowViewerInput(false);
  assert.equal(hub.handleMessage(ids.viewer, { type: "input", data: "k" }).error, "viewer_input_blocked");
  assert.equal(hub.handleMessage(ids.agent, { type: "input", data: "x".repeat(4097) }).error, "input_too_large");
  assert.equal(hub.handleMessage(ids.agent, { type: "input", data: "" }).error, "invalid_input");
});

test("TetherRelayHub console buffer is bounded at 64KB and keeps the newest bytes", () => {
  const { hub, sockets, ids } = rig();
  for (let index = 0; index < 40; index += 1) {
    hub.handleMessage(ids.host, { type: "console", text: String(index % 10).repeat(4096) });
  }
  assert.ok(hub.snapshot().consoleBytes <= 65536);
  assert.equal(hub.getConsole().length, hub.snapshot().consoleBytes);
  assert.ok(hub.getConsole().endsWith("9".repeat(4096)));
  assert.equal(lastOfType(sockets.viewer, "console").from, "host");
  const huge = hub.handleMessage(ids.host, { type: "console", text: "A".repeat(200000) + "TAIL" });
  assert.equal(huge.bytes, 65536);
  assert.ok(hub.getConsole().endsWith("TAIL"));
  assert.equal(hub.handleMessage(ids.host, { type: "console" }).error, "invalid_console");
  const small = new TetherRelayHub({ maxConsoleBytes: 10 });
  small.appendConsole("0123456789abcdef");
  assert.equal(small.getConsole(), "6789abcdef");
  const big = new TetherRelayHub({ maxConsoleBytes: 10 ** 9 });
  assert.equal(big.maxConsoleBytes, 65536);
});

test("TetherRelayHub frames, status, viewer counts, and malformed messages", () => {
  const { hub, sockets, ids } = rig();
  assert.equal(hub.viewerCount, 1);
  const extra = hub.attachPeer({ role: "viewer", socket: fakeSocket() });
  assert.equal(extra.viewerCount, 2);
  const frame = hub.handleMessage(ids.host, { type: "frame", data: "abc" });
  assert.equal(frame.delivered, 3);
  assert.equal(frame.viewers, 2);
  assert.equal(hub.handleMessage(ids.host, { type: "frame", data: "x".repeat(1048577) }).error, "frame_too_large");
  assert.equal(hub.snapshot().stats.framesDropped, 1);
  assert.equal(hub.handleMessage(ids.host, { type: "frame" }).error, "invalid_frame");
  hub.handleMessage(ids.host, { type: "status", status: { state: "running", __proto__: { x: 1 }, nested: { a: 1 } } });
  assert.equal(lastOfType(sockets.viewer, "status").status.state, "running");
  assert.equal("nested" in hub.snapshot().status, false);
  assert.equal(Object.getPrototypeOf(hub.snapshot().status), Object.prototype);
  assert.equal(hub.handleMessage(ids.host, "{bad").error, "invalid_json");
  assert.equal(hub.handleMessage(ids.host, "[]").error, "invalid_message");
  assert.equal(hub.handleMessage(ids.host, { type: "bogus" }).error, "unsupported_type");
  assert.equal(hub.handleMessage(ids.host, { type: 5 }).type, null);
  assert.equal(hub.handleMessage("peer-999", { type: "console", text: "x" }).error, "unknown_peer");
  hub.detachPeer(extra.id);
  assert.equal(hub.viewerCount, 1);
  hub.detachPeer(ids.host);
  assert.equal(hub.snapshot().status.state, "disconnected");
  assert.equal(hub.handleMessage(ids.agent, { type: "input", data: "a" }).error, "host_unavailable");
});

test("TetherRelayHub attachPeer rejects bad roles and sockets", () => {
  const hub = new TetherRelayHub();
  assert.throws(() => hub.attachPeer({ role: "root", socket: fakeSocket() }), TypeError);
  assert.throws(() => hub.attachPeer({ role: "host", socket: {} }), TypeError);
  assert.throws(() => hub.attachPeer({ role: "host" }), TypeError);
  assert.equal(hub.peerCount, 0);
  const dead = { send() { throw new Error("closed"); } };
  const hostId = hub.attachPeer({ role: "host", socket: dead }).id;
  const agentId = hub.attachPeer({ role: "agent", socket: fakeSocket() }).id;
  assert.equal(hub.handleMessage(agentId, { type: "exec_req", reqId: "d", command: "ls" }).error, "host_unreachable");
  assert.equal(hub.snapshot().pendingExecs, 0);
  assert.equal(hostId.startsWith("peer-"), true);
});
