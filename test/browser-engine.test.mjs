import assert from "node:assert/strict";
import test from "node:test";
import { IfcLattice } from "../src/ifc-lattice.mjs";
import {
  buildPlan9BrowserFiles,
  clampViewport,
  runCdpBrowserAction,
  validateBrowserAction,
  validateBrowserUrl,
} from "../src/browser-engine.mjs";

const PNG_B64 = "iVBORw0KGgo=";
const SLASHES = String.fromCharCode(47, 47);

function mockBrowser({ failOn } = {}) {
  const calls = [];
  const state = { acquired: 0, released: 0, closed: 0 };
  return {
    calls,
    state,
    async fetch(target, init = {}) {
      if (String(target).includes("/v1/acquire")) {
        state.acquired += 1;
        return Response.json({ sessionId: "sess-" + state.acquired });
      }
      if (String(target).includes("/v1/release")) {
        state.released += 1;
        return new Response("ok");
      }
      return new Response("nope", { status: 404, statusText: String(init.method) });
    },
    async runCdp({ sessionId }) {
      return {
        sessionId,
        consoleLogs: ["hello log"],
        close() {
          state.closed += 1;
        },
        async send(method, params) {
          calls.push({ method, params });
          if (method === failOn) {throw new Error("boom " + method);}
          if (method === "Page.captureScreenshot") {return { data: PNG_B64 };}
          if (method === "DOM.getDocument") {return { root: { nodeId: 1 } };}
          if (method === "DOM.querySelector") {
            return { nodeId: params.selector === "#missing" ? 0 : 7 };
          }
          if (method === "DOM.getBoxModel") {
            return { model: { content: [0, 0, 10, 0, 10, 20, 0, 20] } };
          }
          if (method === "Accessibility.getFullAXTree") {
            return {
              nodes: [
                { role: { value: "button" }, name: { value: "Go" } },
                { ignored: true, role: { value: "none" } },
              ],
            };
          }
          if (method === "Runtime.evaluate") {
            const expr = params.expression;
            if (expr === "document.title") {return { result: { value: "Example" } };}
            if (expr === "location.href") {return { result: { value: "https:" + SLASHES + "example.com/" } };}
            if (expr.startsWith("document.body")) {return { result: { value: "body text" } };}
            return { result: { value: 42 } };
          }
          return {};
        },
      };
    },
  };
}

test("validateBrowserUrl accepts public https and normalizes", () => {
  const result = validateBrowserUrl("https:" + SLASHES + "example.com/a?b=1");
  assert.equal(result.ok, true);
  assert.equal(new URL(result.url).hostname, "example.com");
});

test("validateBrowserUrl fails closed on private, credentialed and non-http targets", () => {
  const bad = [
    "http:" + SLASHES + "localhost",
    "https:" + SLASHES + "localhost:8787",
    "https:" + SLASHES + "127.0.0.1",
    "https:" + SLASHES + "0.0.0.0",
    "https:" + SLASHES + "[::1]",
    "https:" + SLASHES + "[fe80::1]",
    "https:" + SLASHES + "[fd00::1]",
    "https:" + SLASHES + "169.254.169.254/latest",
    "https:" + SLASHES + "10.0.0.1",
    "https:" + SLASHES + "172.16.0.1",
    "https:" + SLASHES + "172.31.255.255",
    "https:" + SLASHES + "192.168.1.1",
    "https:" + SLASHES + "db.internal",
    "https:" + SLASHES + "printer.local",
    "https:" + SLASHES + "user:pass@example.com",
    "javascript:alert(1)",
    "file:" + SLASHES + "/etc/passwd",
    "data:text/html,hi",
    "",
    "not a url",
  ];
  for (const raw of bad) {
    const result = validateBrowserUrl(raw);
    assert.equal(result.ok, false, raw);
    assert.equal(typeof result.error, "string");
  }
});

test("validateBrowserUrl permits public 172 range edges and http only when allowed", () => {
  assert.equal(validateBrowserUrl("https:" + SLASHES + "172.32.0.1").ok, true);
  assert.equal(validateBrowserUrl("https:" + SLASHES + "172.15.0.1").ok, true);
  const plain = "http:" + SLASHES + "example.com";
  assert.equal(validateBrowserUrl(plain).ok, false);
  assert.equal(validateBrowserUrl(plain, { allowHttp: true }).ok, true);
  assert.equal(validateBrowserUrl("http:" + SLASHES + "localhost", { allowHttp: true }).ok, false);
});

test("validateBrowserAction rejects unknown actions and oversized inputs", () => {
  assert.equal(validateBrowserAction({ action: "rm" }).ok, false);
  assert.equal(validateBrowserAction(null).ok, false);
  assert.equal(validateBrowserAction({ action: "click", selector: "a".repeat(513) }).ok, false);
  assert.equal(validateBrowserAction({ action: "click", selector: "a".repeat(512) }).ok, true);
  assert.equal(validateBrowserAction({ action: "eval", expression: "x".repeat(4097) }).ok, false);
  assert.equal(validateBrowserAction({ action: "eval", expression: "x".repeat(4096) }).ok, true);
  assert.equal(validateBrowserAction({ action: "goto" }).ok, false);
  assert.equal(validateBrowserAction({ action: "goto", url: "http:" + SLASHES + "localhost" }).ok, false);
  assert.equal(validateBrowserAction({ action: "click" }).ok, false);
  assert.equal(validateBrowserAction({ action: "type", selector: "#a" }).ok, false);
  assert.equal(validateBrowserAction({ action: "eval" }).ok, false);
});

test("viewport clamping is bounded and idempotent", () => {
  assert.deepEqual(clampViewport({ width: 10, height: 10 }), { width: 320, height: 240 });
  assert.deepEqual(clampViewport({ width: 9999, height: 9999 }), { width: 1920, height: 1200 });
  assert.deepEqual(clampViewport({ width: "abc" }), { width: 1280, height: 800 });
  const once = clampViewport({ width: 5000, height: 1 });
  assert.deepEqual(clampViewport(once), once);
  const parsed = validateBrowserAction({ action: "a11y", viewport: { width: 1, height: 99999 } });
  assert.deepEqual(parsed.value.viewport, { width: 320, height: 1200 });
});

test("goto taints lattice, fences mcp_write and releases the session", async () => {
  const env = { BROWSER: mockBrowser() };
  const lattice = new IfcLattice();
  assert.equal(lattice.canFlowTo("mcp_write"), true);
  const out = await runCdpBrowserAction({
    env,
    action: "goto",
    url: "https:" + SLASHES + "example.com/",
    lattice,
  });
  assert.equal(out.ok, true);
  assert.equal(out.engine, "cf-browser-rendering");
  assert.equal(out.title, "Example");
  assert.equal(out.text, "body text");
  assert.equal(out.tainted, true);
  assert.equal(out.zeroContainers, true);
  assert.deepEqual(out.consoleLogs, ["hello log"]);
  assert.equal(lattice.canFlowTo("mcp_write"), false);
  assert.deepEqual(lattice.blockedBy("mcp_write"), ["UNTRUSTED_WEB"]);
  assert.equal(env.BROWSER.state.acquired, 1);
  assert.equal(env.BROWSER.state.released, 1);
  assert.equal(env.BROWSER.state.closed, 1);
  assert.ok(env.BROWSER.calls.some((call) => call.method === "Page.navigate"));
});

test("screenshot returns decodable PNG base64", async () => {
  const env = { BROWSER: mockBrowser() };
  const out = await runCdpBrowserAction({
    env,
    action: "screenshot",
    url: "https:" + SLASHES + "example.com/",
  });
  assert.equal(out.ok, true);
  const bytes = Buffer.from(out.screenshotBase64, "base64");
  assert.deepEqual([...bytes.subarray(1, 4)], [0x50, 0x4e, 0x47]);
});

test("click dispatches mouse events at element center; missing selector fails closed", async () => {
  const env = { BROWSER: mockBrowser() };
  const out = await runCdpBrowserAction({ env, action: "click", selector: "#go" });
  assert.equal(out.ok, true);
  const mouse = env.BROWSER.calls.filter((call) => call.method === "Input.dispatchMouseEvent");
  assert.deepEqual(mouse.map((call) => call.params.type), ["mousePressed", "mouseReleased"]);
  assert.equal(mouse[0].params.x, 5);
  assert.equal(mouse[0].params.y, 10);
  const missing = await runCdpBrowserAction({ env, action: "click", selector: "#missing" });
  assert.equal(missing.ok, false);
  assert.equal(env.BROWSER.state.released, 2);
});

test("type focuses node and inserts text", async () => {
  const env = { BROWSER: mockBrowser() };
  const out = await runCdpBrowserAction({ env, action: "type", selector: "#q", text: "hi" });
  assert.equal(out.ok, true);
  const insert = env.BROWSER.calls.find((call) => call.method === "Input.insertText");
  assert.equal(insert.params.text, "hi");
});

test("eval and a11y return values", async () => {
  const env = { BROWSER: mockBrowser() };
  const evaluated = await runCdpBrowserAction({ env, action: "eval", expression: "6*7" });
  assert.equal(evaluated.evalValue, 42);
  const tree = await runCdpBrowserAction({ env, action: "a11y" });
  assert.deepEqual(tree.a11y, [{ role: "button", name: "Go" }]);
});

test("session is released and failure reported when a CDP command throws", async () => {
  const env = { BROWSER: mockBrowser({ failOn: "Page.navigate" }) };
  const lattice = new IfcLattice();
  const out = await runCdpBrowserAction({
    env,
    action: "goto",
    url: "https:" + SLASHES + "example.com/",
    lattice,
  });
  assert.equal(out.ok, false);
  assert.match(out.error, /boom Page\.navigate/);
  assert.equal(env.BROWSER.state.released, 1);
  assert.equal(env.BROWSER.state.closed, 1);
  assert.equal(lattice.canFlowTo("mcp_write"), false);
});

test("invalid requests are rejected before any session is acquired or taint stamped", async () => {
  const env = { BROWSER: mockBrowser() };
  const lattice = new IfcLattice();
  const out = await runCdpBrowserAction({
    env,
    action: "goto",
    url: "https:" + SLASHES + "169.254.169.254/",
    lattice,
  });
  assert.equal(out.ok, false);
  assert.equal(env.BROWSER.state.acquired, 0);
  assert.equal(lattice.canFlowTo("mcp_write"), true);
});

test("fallback fetch extracts title, text and links and still taints", async () => {
  const realFetch = globalThis.fetch;
  const html =
    "<html><title>Hi &amp; bye</title><script>x()</script><body>Hello <a href=\"/p\">p</a>" +
    "<a href=\"http:" + SLASHES + "localhost/x\">bad</a></body></html>";
  globalThis.fetch = async () => new Response(html);
  const lattice = new IfcLattice();
  try {
    const out = await runCdpBrowserAction({
      env: {},
      action: "goto",
      url: "https:" + SLASHES + "example.com/",
      lattice,
    });
    assert.equal(out.ok, true);
    assert.equal(out.engine, "edge-fetch-fallback");
    assert.equal(out.title, "Hi & bye");
    assert.equal(out.screenshotBase64, null);
    assert.deepEqual(out.consoleLogs, []);
    assert.equal(out.text.includes("x()"), false);
    assert.deepEqual(out.a11y.map((link) => new URL(link.href).pathname), ["/p"]);
    assert.equal(lattice.canFlowTo("mcp_write"), false);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("buildPlan9BrowserFiles emits parseable a11y.json and taint stamp", () => {
  const files = buildPlan9BrowserFiles({
    url: "https:" + SLASHES + "example.com/",
    title: "T",
    text: "body",
    a11y: [{ role: "link", name: "x" }],
    consoleLogs: ["a", "b"],
  });
  assert.deepEqual(Object.keys(files).toSorted(), [
    "/workspace/browser/a11y.json",
    "/workspace/browser/console.log",
    "/workspace/browser/refs.json",
    "/workspace/browser/snapshot.txt",
    "/workspace/browser/taint",
    "/workspace/browser/text",
    "/workspace/browser/title",
    "/workspace/browser/url",
  ]);
  assert.deepEqual(JSON.parse(files["/workspace/browser/a11y.json"]), [{ role: "link", name: "x" }]);
  assert.equal(files["/workspace/browser/console.log"], "a\nb");
  assert.ok(files["/workspace/browser/taint"].length > 0);
  const empty = buildPlan9BrowserFiles(null);
  assert.deepEqual(JSON.parse(empty["/workspace/browser/a11y.json"]), []);
  assert.ok(empty["/workspace/browser/taint"].length > 0);
});
