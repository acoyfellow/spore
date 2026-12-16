import assert from "node:assert/strict";
import test from "node:test";
import { RailWsHub, createRailEventStream, injectRailLiveReloadHtml } from "../src/hot-reload.mjs";

function fakeSocket({ dead = false } = {}) {
  const listeners = {};
  const frames = [];
  return {
    frames,
    listeners,
    send(raw) {
      if (dead) {throw new Error("closed");}
      frames.push(JSON.parse(raw));
    },
    addEventListener(name, fn) {
      (listeners[name] ??= []).push(fn);
    },
  };
}

test("attach sends initial frame and broadcast reaches all clients on promote and rollback", () => {
  const hub = new RailWsHub();
  const a = fakeSocket();
  const b = fakeSocket();
  assert.equal(hub.attach(a, { box: "x", releaseId: "r1", version: "v1" }), true);
  hub.attach(b, { box: "x", releaseId: "r1", version: "v1" });
  assert.equal(a.frames[0].type, "rail");
  assert.equal(a.frames[0].releaseId, "r1");
  assert.equal(a.frames[0].version, "v1");
  assert.equal(typeof a.frames[0].at, "number");
  assert.deepEqual(hub.broadcast({ box: "x", releaseId: "r2", version: "v2" }), { delivered: 2, pruned: 0, total: 2 });
  assert.deepEqual(hub.broadcast({ box: "x", releaseId: "r1", version: "v1" }), { delivered: 2, pruned: 0, total: 2 });
  assert.deepEqual(
    b.frames.map((f) => f.releaseId),
    ["r1", "r2", "r1"],
  );
});

test("normalizes missing release and version", () => {
  const hub = new RailWsHub();
  const s = fakeSocket();
  hub.attach(s, { box: "x" });
  assert.equal(s.frames[0].releaseId, "");
  assert.equal(s.frames[0].version, "dev-local");
  hub.broadcast({ box: "x", releaseId: null, version: "  " });
  assert.equal(s.frames[1].version, "dev-local");
});

test("prunes dead sockets without throwing", () => {
  const hub = new RailWsHub();
  const live = fakeSocket();
  hub.attach(live, { box: "x", releaseId: "r1" });
  const dying = fakeSocket();
  hub.attach(dying, { box: "x", releaseId: "r1" });
  dying.send = () => {
    throw new Error("gone");
  };
  assert.deepEqual(hub.broadcast({ box: "x", releaseId: "r2" }), { delivered: 1, pruned: 1, total: 2 });
  assert.equal(hub.size(), 1);
  assert.deepEqual(hub.broadcast({ box: "x", releaseId: "r3" }), { delivered: 1, pruned: 0, total: 1 });
});

test("attach rejects invalid sockets and sockets dead on arrival", () => {
  const hub = new RailWsHub();
  assert.equal(hub.attach(null, {}), false);
  assert.equal(hub.attach({}, {}), false);
  assert.equal(hub.attach({ send: "no" }, {}), false);
  assert.equal(hub.attach(fakeSocket({ dead: true }), { box: "x" }), false);
  assert.equal(hub.size(), 0);
});

test("close and error listeners remove clients", () => {
  const hub = new RailWsHub();
  const a = fakeSocket();
  const b = fakeSocket();
  hub.attach(a, { box: "x" });
  hub.attach(b, { box: "x" });
  a.listeners.close[0]();
  assert.equal(hub.size(), 1);
  b.listeners.error[0]();
  assert.equal(hub.size(), 0);
});

test("injected script wires ws first with SSE fallback, idempotent", () => {
  const html = "<html><body>hi</body></html>";
  const out = injectRailLiveReloadHtml(html, { owner: "team", boxName: "demo", releaseId: "r1" });
  const script = /<script data-spore-rail-live="1">([\s\S]*?)<\/script>/.exec(out)[1];
  assert.doesNotThrow(() => new Function(script));
  assert.ok(script.indexOf("/live/team/demo/__rail_ws") !== -1);
  assert.ok(script.indexOf("/live/team/demo/__rail_events") !== -1);
  assert.ok(script.indexOf("new WebSocket") < script.indexOf("new EventSource"));
  assert.equal(injectRailLiveReloadHtml(out, { owner: "team", boxName: "demo", releaseId: "r2" }), out);
});

test("script executes: ws message reloads on new release, falls back on close", () => {
  const out = injectRailLiveReloadHtml("<body></body>", { owner: "team", boxName: "demo", releaseId: "r1" });
  const script = /<script data-spore-rail-live="1">([\s\S]*?)<\/script>/.exec(out)[1];
  const sockets = [];
  const sources = [];
  let reloads = 0;
  class WS {
    constructor(url) {
      this.url = url;
      this.l = {};
      sockets.push(this);
    }
    addEventListener(n, fn) {
      this.l[n] = fn;
    }
    close() {}
  }
  class ES {
    constructor(url) {
      this.url = url;
      sources.push(this);
    }
    addEventListener() {}
    close() {}
  }
  const style = {};
  const run = () =>
    new Function("WebSocket", "EventSource", "location", "document", "window", "setTimeout", script)(
      WS,
      ES,
      { protocol: "https:", host: "h.dev", reload: () => (reloads += 1) },
      { documentElement: { style } },
      { addEventListener() {} },
      (fn) => fn(),
    );
  run();
  assert.equal(sockets[0].url, "wss:" + String.fromCharCode(47, 47) + "h.dev/live/team/demo/__rail_ws");
  sockets[0].l.message({ data: JSON.stringify({ type: "rail", releaseId: "r1" }) });
  assert.equal(reloads, 0);
  sockets[0].l.message({ data: "garbage" });
  assert.equal(reloads, 0);
  sockets[0].l.message({ data: JSON.stringify({ type: "rail", releaseId: "r2" }) });
  assert.equal(reloads, 1);
  sockets[0].l.close();
  sockets[0].l.error();
  assert.equal(sources.length, 1);
  assert.equal(sources[0].url, "/live/team/demo/__rail_events");
});

test("escapes malicious boxName and releaseId", () => {
  const out = injectRailLiveReloadHtml("<body></body>", { owner: "team",
    boxName: "</script><img onerror=x>",
    releaseId: '"</script><script>alert(1)</script>',
  });
  assert.equal((out.match(/<script/g) ?? []).length, 1);
  assert.equal((out.match(/<\/script>/g) ?? []).length, 1);
  assert.equal(out.indexOf("<img"), -1);
});

test("createRailEventStream handles non-AbortSignal object and reader cancel cleanly", async () => {
  const res = createRailEventStream({ boxName: "demo", releaseId: "r1", version: "v1", signal: {} });
  const reader = res.body.getReader();
  const first = await reader.read();
  assert.ok(new TextDecoder().decode(first.value).includes("event: rail"));
  await reader.cancel();
  const ac = new AbortController();
  const res2 = createRailEventStream({ boxName: "demo", releaseId: "r2", version: "v2", signal: ac.signal });
  const reader2 = res2.body.getReader();
  await reader2.read();
  ac.abort();
  const done = await reader2.read();
  assert.equal(done.done, true);
});
