import assert from "node:assert/strict";
import test from "node:test";
import { serveBoxLivePreview } from "../src/box-preview.mjs";
import { attachPreviewBindings, listAssetPaths, readAssetConfig, rebaseAssetUrls } from "../src/preview-assets.mjs";

const config = { assets: { binding: "ASSETS", directory: "./site/dist" } };
const typeFor = (path) => (path.endsWith(".html") ? "text/html" : "text/plain");

async function loadRuntime() {
  const graph = attachPreviewBindings({ mainModule: "src/a.js", modules: {} }, new Map([["site/dist/a.txt", "a"]]), { assets: readAssetConfig(config) }, typeFor);
  return import(`data:text/javascript,${encodeURIComponent(graph.modules["__spore_preview__/runtime.js"])}`);
}

test("only a named binding with a directory inside the workspace enables assets", () => {
  assert.deepEqual(readAssetConfig(config), { binding: "ASSETS", root: "site/dist/", notFound: "none" });
  for (const assets of [undefined, { directory: "dist" }, { binding: "ASSETS" }, { binding: "A;B", directory: "dist" }, { binding: "ASSETS", directory: "../dist" }]) {
    assert.equal(readAssetConfig({ assets }), null);
  }
  assert.deepEqual(listAssetPaths(["index.html", ".env", "a/.git/config", "node_modules/x.js"], readAssetConfig({ assets: { binding: "A", directory: "." } })), ["index.html"]);
});

test("the generated main module imports the Worker and embeds asset files only", () => {
  const graph = { mainModule: "src/index.js", modules: { "src/index.js": "export default {}" } };
  const files = new Map([["site/dist/index.html", "<h1>hi</h1>"], ["secret.txt", "no"]]);
  const out = attachPreviewBindings(graph, files, { assets: readAssetConfig(config) }, typeFor);
  assert.equal(out.mainModule, "__spore_preview__/main.js");
  assert.match(out.modules[out.mainModule], /import \* as user from "\.\.\/src\/index\.js"/);
  assert.equal(new TextDecoder().decode(out.modules["__spore_preview__/asset-0.bin"].data), "<h1>hi</h1>");
  assert.equal(Object.keys(out.modules).length, 4);
  assert.equal(attachPreviewBindings(graph, new Map(), { assets: readAssetConfig(config) }, typeFor), graph);
  assert.equal(attachPreviewBindings(graph, files, {}, typeFor), graph);
});

test("the assets binding resolves files, html pages, methods and not-found modes", async () => {
  const { createPreviewAssets } = await loadRuntime();
  const files = new Map([["/index.html", ["home", "text/html"]], ["/docs.html", ["docs", "text/html"]], ["/a b.txt", ["ab", "text/plain"]], ["/404.html", ["lost", "text/html"]]]);
  const get = async (mode, path, init) => {
    const response = await createPreviewAssets(files, mode).fetch(`https://x${path}`, init);
    return [response.status, await response.text()];
  };
  assert.deepEqual(await get("none", "/"), [200, "home"]);
  assert.deepEqual(await get("none", "/docs/"), [200, "docs"]);
  assert.deepEqual(await get("none", "/a%20b.txt"), [200, "ab"]);
  assert.deepEqual(await get("none", "/nope"), [404, ""]);
  assert.deepEqual(await get("404-page", "/nope"), [404, "lost"]);
  assert.deepEqual(await get("single-page-application", "/nope"), [200, "home"]);
  assert.deepEqual(await get("none", "/", { method: "HEAD" }), [200, ""]);
  assert.deepEqual(await get("none", "/", { method: "POST" }), [405, ""]);
});

test("object and class Workers both receive the binding and keep their other env", async () => {
  const { wrapPreviewWorker } = await loadRuntime();
  const addA = (env) => ({ ...env, A: 1 });
  const app = { label: "kept", fetch(_request, env) {return [this.label, env.A, env.KEY];} };
  assert.deepEqual(wrapPreviewWorker(app, addA).fetch(null, { KEY: 2 }), ["kept", 1, 2]);
  class Entry {
    constructor(ctx, env) {this.seen = [ctx, env];}
  }
  assert.deepEqual(new (wrapPreviewWorker(Entry, addA))("ctx", { KEY: 2 }).seen, ["ctx", { KEY: 2, A: 1 }]);
});

test("only known asset urls are moved under the preview path", () => {
  const html = '<head></head><script type="module" src="/a.js?v=1"></script><link href="/a.js"><a href="/a.js">x</a><img src="//cdn/a.js"><img src="/api/x">';
  assert.equal(rebaseAssetUrls(html, "/apps/o/b", ["/a.js"]),
    '<head><meta name="spore-app-base" content="/apps/o/b"></head><script type="module" src="/apps/o/b/a.js?v=1"></script><link href="/apps/o/b/a.js"><a href="/a.js">x</a><img src="//cdn/a.js"><img src="/api/x">');
});

test("previews hand assets to the isolate and leave custom-domain html untouched", async () => {
  const html = '<head></head><script src="/app.js"></script>';
  const run = async (appBase) => {
    let code;
    const LOADER = { get: (_id, build) => ({ getEntrypoint: () => ({ fetch: async () => {
      code = await build();
      return new Response(html, { headers: { "content-type": "text/html", "content-length": String(html.length) } });
    } }) }) };
    const response = await serveBoxLivePreview({
      env: { LOADER },
      boxName: "site",
      appBase,
      fileMap: { "src/index.js": "export default { fetch() {} }", "wrangler.json": '{"main":"src/index.js","assets":{"binding":"ASSETS","directory":"public"}}', "public/app.js": "1" },
    });
    return { code, body: await response.text(), length: response.headers.get("content-length") };
  };
  const mounted = await run("/apps/o/site");
  assert.equal(mounted.code.mainModule, "__spore_preview__/main.js");
  assert.equal(mounted.code.globalOutbound, null);
  assert.equal(mounted.code.env, undefined);
  assert.match(mounted.body, /src="\/apps\/o\/site\/app\.js"/);
  assert.equal(mounted.length, null);
  assert.equal((await run("")).body, html);
});
