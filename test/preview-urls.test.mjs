import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { serveBoxLivePreview } from "../src/box-preview.mjs";
import { cspAllowsInlineScript, readPreflight, rebasePreviewHtml } from "../src/preview-urls.mjs";

const BASE = "/apps/o/b";

function createPage() {
  const calls = [];
  const listeners = {};
  class Element {
    constructor(attributes = {}) {this.attributes = attributes;}
    getAttribute(name) {return this.attributes[name] ?? null;}
    setAttribute(name, value) {this.attributes[name] = value;}
    closest() {return this;}
  }
  const withProperty = (name) => {
    const type = class extends Element {};
    Object.defineProperty(type.prototype, name, { configurable: true, get() {return this.attributes[name];}, set(value) {this.attributes[name] = value;} });
    return type;
  };
  class XMLHttpRequest {open(...args) {calls.push(["xhr", ...args]);}}
  const recorder = (name) => class {constructor(url) {calls.push([name, url]);}};
  const page = {
    URL, Element, XMLHttpRequest,
    HTMLScriptElement: withProperty("src"), HTMLLinkElement: withProperty("href"), HTMLImageElement: withProperty("src"),
    Request: recorder("Request"), EventSource: recorder("EventSource"), WebSocket: recorder("WebSocket"),
    fetch: (input) => calls.push(["fetch", input]),
    navigator: { sendBeacon: (url) => calls.push(["beacon", url]) },
    location: new URL("https://spore.test/apps/o/b/"),
    addEventListener: (name, listener) => {listeners[name] = listener;},
  };
  page.window = page;
  const html = rebasePreviewHtml("<head></head>", BASE);
  vm.runInNewContext(/<script[^>]*>([\s\S]*)<\/script>/.exec(html)[1], page);
  return { page, calls, listeners, Element };
}

test("page requests to the root reach the preview and Spore's own paths stay", () => {
  const { page, calls } = createPage();
  const inputs = ["/api/x?q=1", "/", "api/x", "//cdn/x", "https://spore.test/api/x", "/apps/o/b/x", "/apps/o/b2/x", "/_scout/a", "/api/exec", "/api/exec?box=b", "/api/executions", "/api/preview/demo-exec"];
  for (const input of inputs) {page.fetch(input);}
  assert.deepEqual(calls.map(([, url]) => url), ["/apps/o/b/api/x?q=1", "/apps/o/b/", "api/x", "//cdn/x", "https://spore.test/api/x", "/apps/o/b/x", "/apps/o/b2/x", "/_scout/a", "/api/exec", "/api/exec?box=b", "/apps/o/b/api/executions", "/api/preview/demo-exec"]);
});

test("every request api is moved, and sockets only on this host", () => {
  const { page, calls } = createPage();
  new page.XMLHttpRequest().open("GET", "/a", true);
  page.navigator.sendBeacon("/b");
  assert.ok(new page.Request("/c"));
  assert.ok(new page.EventSource("/d"));
  for (const url of ["wss://spore.test/ws?x=1", "wss://spore.test/apps/o/b/@vite/ws", "wss://other.test/ws", "/ws"]) {assert.ok(new page.WebSocket(url));}
  assert.deepEqual(calls, [
    ["xhr", "GET", "/apps/o/b/a", true], ["beacon", "/apps/o/b/b"], ["Request", "/apps/o/b/c"], ["EventSource", "/apps/o/b/d"],
    ["WebSocket", "wss://spore.test/apps/o/b/ws?x=1"], ["WebSocket", "wss://spore.test/apps/o/b/@vite/ws"], ["WebSocket", "wss://other.test/ws"], ["WebSocket", "wss://spore.test/apps/o/b/ws"],
  ]);
});

test("created elements, links and forms are moved unless the page handled the event", () => {
  const { page, listeners, Element } = createPage();
  const link = new page.HTMLLinkElement();
  link.href = "/assets/a.js";
  assert.equal(link.href, "/apps/o/b/assets/a.js");
  link.href = "https://spore.test/assets/b.js";
  assert.equal(link.href, "https://spore.test/apps/o/b/assets/b.js");
  link.href = "https://spore.test.evil/a.js";
  assert.equal(link.href, "https://spore.test.evil/a.js");
  const script = new page.HTMLScriptElement();
  script.setAttribute("src", "/a.js");
  script.setAttribute("id", "/a.js");
  assert.deepEqual(script.attributes, { src: "/apps/o/b/a.js", id: "/a.js" });
  const anchor = new Element({ href: "/docs" });
  listeners.click({ target: anchor, defaultPrevented: true });
  assert.equal(anchor.attributes.href, "/docs");
  listeners.click({ target: anchor });
  listeners.click({ target: anchor });
  assert.equal(anchor.attributes.href, "/apps/o/b/docs");
  const form = new Element({ action: "/save" });
  listeners.submit({ target: form });
  assert.equal(form.attributes.action, "/apps/o/b/save");
});

test("html attributes are moved and the script obeys the page policy", () => {
  const html = '<!doctype html><head></head><script src="/a.js?v=1"></script><a href="/a">x</a><img src="//cdn/a"><img src="/_scout/x"><link href="/apps/o/b/c">';
  assert.equal(rebasePreviewHtml(html, BASE, { inlineScript: false }),
    '<!doctype html><head><meta name="spore-app-base" content="/apps/o/b"></head><script src="/apps/o/b/a.js?v=1"></script><a href="/a">x</a><img src="//cdn/a"><img src="/_scout/x"><link href="/apps/o/b/c">');
  assert.match(rebasePreviewHtml("<!doctype html><p>x", BASE), /^<!doctype html><meta/);
  assert.equal(rebasePreviewHtml("", "/apps/</script>/b").match(/<\/script>/g).length, 1 + 1);
  assert.equal(cspAllowsInlineScript("script-src 'self'"), false);
  assert.equal(cspAllowsInlineScript(""), true);
});

test("preflights are answered without running the Worker", async () => {
  const request = new Request("https://spore.test/apps/o/b/api", { method: "OPTIONS", headers: { "access-control-request-method": "POST", "access-control-request-headers": "content-type" } });
  const LOADER = { get: () => assert.fail("must not load") };
  const response = await serveBoxLivePreview({ env: { LOADER }, boxName: "b", appBase: BASE, subpath: "/api", request, fileMap: { "wrangler.json": '{"main":"w.js"}', "w.js": "export default { fetch() {} }" } });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal(response.headers.get("access-control-allow-headers"), "content-type");
  assert.equal(readPreflight(new Request("https://x", { method: "OPTIONS" })), null);
});
