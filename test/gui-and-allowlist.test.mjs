import test from "node:test";
import assert from "node:assert/strict";
import { NetProxyStore, validateAllowlistRuleInput } from "../src/net-proxy.mjs";
import {
  generateEvolvedGuiC,
  GUI_DEFAULT_HEIGHT,
  GUI_DEFAULT_WIDTH,
  packDisplayFramePacket,
  parseDisplayControlMessage,
  SPORE_FB_HEADER_C,
  SPORE_GUI_C_SOURCE,
} from "../src/gui-lab.mjs";
import { FAVICON_SVG, renderHeadMeta } from "../src/seo.mjs";

const HTTPS = "https:" + String.fromCharCode(47, 47);
const HTTP = "http:" + String.fromCharCode(47, 47);

test("validateAllowlistRuleInput enforces strict HTTPS URL format and rejects unsafe inputs", () => {
  const ok = validateAllowlistRuleInput({
    url: HTTPS + "api.github.com/repos/*",
    methods: ["get", "post"],
    headerName: "Authorization",
    headerValue: "Bearer demo-value",
    note: "GitHub API",
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.rule.origin, HTTPS + "api.github.com");
  assert.equal(ok.rule.pathPrefix, "/repos/");
  assert.equal(ok.rule.url, HTTPS + "api.github.com/repos/*");
  assert.deepEqual(ok.rule.methods, ["GET", "POST"]);

  assert.equal(validateAllowlistRuleInput({ url: HTTP + "api.github.com" }).code, "HTTPS_REQUIRED");
  assert.equal(validateAllowlistRuleInput({ url: HTTPS + "127.0.0.1/admin" }).code, "PRIVATE_HOST_BLOCKED");
  assert.equal(validateAllowlistRuleInput({ url: HTTPS + "169.254.169.254/latest" }).code, "PRIVATE_HOST_BLOCKED");
  assert.equal(validateAllowlistRuleInput({ url: HTTPS + "api.github.com/repos?foo=1" }).code, "QUERY_NOT_ALLOWED");
  assert.equal(validateAllowlistRuleInput({ url: HTTPS + "user:pass@api.github.com/" }).code, "CREDENTIALS_IN_URL");
  assert.equal(validateAllowlistRuleInput({ url: "not-a-url" }).code, "INVALID_URL");
});

test("NetProxyStore URL allowlist CRUD enforces path, method, secret injection, toggle, and delete", async () => {
  const store = new NetProxyStore(null);

  const created = store.createRule({
    url: HTTPS + "api.example.com/v1/*",
    methods: ["GET", "POST"],
    headerName: "X-Demo-Key",
    headerValue: "secret-val-123",
    note: "Example v1 API",
  });
  assert.equal(created.ok, true);
  assert.equal(created.rule.hasSecret, true);
  assert.equal("headerValue" in created.rule, false);

  const dup = store.createRule({ url: HTTPS + "api.example.com/v1/*" });
  assert.equal(dup.ok, false);
  assert.equal(dup.code, "DUPLICATE_RULE");

  let capturedHeader = null;
  const mockFetch = async (_u, init) => {
    capturedHeader = init.headers.get("X-Demo-Key");
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  const allowedRes = await store.proxyFetch({
    url: HTTPS + "api.example.com/v1/items",
    method: "GET",
    fetchImpl: mockFetch,
  });
  assert.equal(allowedRes.allowed, true);
  assert.equal(allowedRes.secretInjected, true);
  assert.equal(capturedHeader, "secret-val-123");

  const wrongMethod = await store.proxyFetch({
    url: HTTPS + "api.example.com/v1/items",
    method: "DELETE",
    fetchImpl: mockFetch,
  });
  assert.equal(wrongMethod.allowed, false);

  const paused = store.updateRule(created.rule.id, { enabled: false });
  assert.equal(paused.ok, true);
  assert.equal(paused.rule.enabled, false);

  const deleted = store.deleteRule(created.rule.id);
  assert.equal(deleted.ok, true);
  assert.equal(store.listRules().length, 0);
});

test("gui-lab display control parser, frame packer, and C source are valid", () => {
  assert.deepEqual(parseDisplayControlMessage(JSON.stringify({ type: "move", x: 1.5, y: -0.2 })), {
    type: "move",
    x: 1,
    y: 0,
  });
  assert.deepEqual(parseDisplayControlMessage(JSON.stringify({ type: "button", code: 272, down: true })), {
    type: "button",
    code: 272,
    down: true,
  });
  assert.equal(parseDisplayControlMessage("bad json"), null);

  const pkt = packDisplayFramePacket(GUI_DEFAULT_WIDTH, GUI_DEFAULT_HEIGHT, 7, new Uint8Array([1, 2, 3, 4]));
  const dv = new DataView(pkt.buffer);
  assert.equal(dv.getUint16(0, true), GUI_DEFAULT_WIDTH);
  assert.equal(dv.getUint16(2, true), GUI_DEFAULT_HEIGHT);
  assert.equal(dv.getUint32(4, true), 7);
  assert.equal(pkt.byteLength, 12);
  assert.match(SPORE_FB_HEADER_C, /open\("\/dev\/fb0"/);
  assert.match(SPORE_GUI_C_SOURCE, /#include "spore_fb\.h"/);
});

test("generateEvolvedGuiC synthesizes Space Invaders, Calculator, and broken-C rollback test", async () => {
  const inv = await generateEvolvedGuiC({ prompt: "Build Space Invaders in C", currentApp: "hud", currentTheme: "spore" });
  assert.equal(inv.appId, "invaders");
  assert.match(inv.source, /INVADERS/);

  const calc = await generateEvolvedGuiC({ prompt: "Build a calculator in C", currentApp: "invaders", currentTheme: "cyberpunk" });
  assert.equal(calc.appId, "calc");
  assert.match(calc.source, /CALCULATOR/);

  const bad = await generateEvolvedGuiC({ prompt: "Test broken C rollback", currentApp: "invaders", currentTheme: "cyberpunk" });
  assert.equal(bad.engine, "rollback-test");
  assert.match(bad.source, /UNDEFINED_KERNEL_SYMBOL/);
});

test("SEO uses off-center crescent moon favicon and includes og:video", () => {
  assert.match(FAVICON_SVG, /M 31\.08 7\.02/);
  const head = renderHeadMeta(HTTPS + "spore.customer0.dev");
  assert.match(head, /property="og:video"/);
  assert.match(head, /\/og\.mp4/);
});
