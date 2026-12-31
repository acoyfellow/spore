import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { evaluateCfConfigTs } from "./helpers/validate-cf-config.mjs";
import {
  CF_PREVIEW_CMD,
  PREVIEW_COMPATIBILITY_DATE,
  buildBoxPreviewManifest,
  buildPreviewCfConfig,
  buildPreviewWorkerSource,
  detectPreviewEntrypoint,
  serveBoxLivePreview,
} from "../src/box-preview.mjs";

const SOURCE_URL = new URL("../src/box-preview.mjs", import.meta.url);
const SLASH = String.fromCharCode(47);
const COMMENT_MARKER = SLASH + SLASH;
const ORIGIN = "https:" + COMMENT_MARKER + "spore.customer0.dev";
const PREVIEW_ORIGIN = ORIGIN + "/preview";
const DATA_PREFIX = "data:text/javascript;base64,";

function toDataUrl(source) {
  return DATA_PREFIX + Buffer.from(source, "utf8").toString("base64");
}

async function importModuleSource(source) {
  return import(toDataUrl(source));
}

function createMockLoader(calls) {
  return {
    get(id, load) {
      return {
        getEntrypoint() {
          return {
            async fetch(request) {
              const options = await load();
              calls.push({ id, options });
              const module = await importModuleSource(options.modules[options.mainModule]);
              return module.default.fetch(request);
            },
          };
        },
      };
    },
  };
}

const WORKER_BOX = {
  "worker.js": `export default {
  async fetch(request) {
    const url = new URL(request.url);
    return Response.json({
      ok: true,
      path: url.pathname,
      box: request.headers.get("x-spore-preview-box"),
      mode: request.headers.get("x-spore-preview-mode"),
      zero: request.headers.get("x-spore-zero-containers"),
    });
  },
};`,
  "lib/format.js": `export function format(value) {
  return String(value).toUpperCase();
}`,
  "notes.md": "# box notes",
};

const STATIC_BOX = {
  "index.html": `<!doctype html><html><body><h1>static box</h1></body></html>`,
  "styles/site.css": "body { background: #070b08; }",
  "data/config.json": `{"ok":true}`,
};

const DIRECTORY_BOX = {
  "README.md": "# bare box",
  "src/main.rs": "fn main() {}",
};

test("detectPreviewEntrypoint prefers a real JS worker entrypoint", () => {
  assert.deepEqual(detectPreviewEntrypoint({ "worker.js": "export default {}" }), {
    mode: "worker-js",
    entryPath: "worker.js",
  });
  assert.deepEqual(detectPreviewEntrypoint({ "src/worker.js": "export default {}" }), {
    mode: "worker-js",
    entryPath: "src/worker.js",
  });
  assert.deepEqual(detectPreviewEntrypoint({ "src/index.js": "export default {}" }), {
    mode: "worker-js",
    entryPath: "src/index.js",
  });
  assert.deepEqual(detectPreviewEntrypoint({ "index.js": "export default {}" }), {
    mode: "worker-js",
    entryPath: "index.js",
  });
  assert.deepEqual(detectPreviewEntrypoint({ "worker.js": "", "index.html": "<h1>x</h1>" }), {
    mode: "worker-js",
    entryPath: "worker.js",
  });
  assert.deepEqual(detectPreviewEntrypoint({ "src/worker.mjs": "onmessage = (e) => postMessage(e.data);", "index.html": "<h1>x</h1>" }), {
    mode: "static-html",
    entryPath: "index.html",
  });
});

test("detectPreviewEntrypoint finds static HTML workspaces", () => {
  assert.deepEqual(detectPreviewEntrypoint({ "index.html": "<h1>x</h1>" }), {
    mode: "static-html",
    entryPath: "index.html",
  });
  assert.deepEqual(detectPreviewEntrypoint({ "public/index.html": "<h1>x</h1>", "README.md": "# x" }), {
    mode: "static-html",
    entryPath: "public/index.html",
  });
});

test("detectPreviewEntrypoint falls back to directory mode and accepts byte maps", () => {
  assert.deepEqual(detectPreviewEntrypoint(DIRECTORY_BOX), { mode: "directory", entryPath: null });
  assert.deepEqual(detectPreviewEntrypoint({}), { mode: "directory", entryPath: null });

  const bytes = new Map([["src/worker.js", new TextEncoder().encode("export default {}")]]);
  assert.deepEqual(detectPreviewEntrypoint(bytes), { mode: "worker-js", entryPath: "src/worker.js" });

  const mixed = { "/worker.js": new TextEncoder().encode("export default {}") };
  assert.deepEqual(detectPreviewEntrypoint(mixed), { mode: "worker-js", entryPath: "worker.js" });
});

test("buildPreviewCfConfig parses through the real @cloudflare/config schema", async () => {
  const worker = await evaluateCfConfigTs(buildPreviewCfConfig("Demo Box", "worker.js"));
  assert.equal(worker.parsed.worker.name, "spore-preview-demo-box");
  assert.equal(worker.parsed.worker.compatibilityDate, PREVIEW_COMPATIBILITY_DATE);
  assert.equal(worker.parsed.worker.workersDev, true);
  assert.deepEqual(worker.parsed.worker.observability, { enabled: true });
  assert.deepEqual(worker.entrypoints, [{ ident: "entrypoint", spec: "./worker.js" }]);
  assert.deepEqual(worker.parsed.containers, []);
  assert.equal(worker.parsed.worker.containers, undefined);

  const staticConfig = await evaluateCfConfigTs(buildPreviewCfConfig("demo box", "index.html"));
  assert.deepEqual(staticConfig.entrypoints, [{ ident: "entrypoint", spec: "./worker.js" }]);
  assert.equal(staticConfig.parsed.worker.name, "spore-preview-demo-box");

  const nested = await evaluateCfConfigTs(buildPreviewCfConfig("Demo Box", "src/worker.js"));
  assert.deepEqual(nested.entrypoints, [{ ident: "entrypoint", spec: "./src/worker.js" }]);

  const traversal = await evaluateCfConfigTs(buildPreviewCfConfig("x", "../../etc/evil.js"));
  assert.deepEqual(traversal.entrypoints, [{ ident: "entrypoint", spec: "./etc/evil.js" }]);

  const hostile = await evaluateCfConfigTs(buildPreviewCfConfig('"; evil(); "', "worker.js"));
  assert.equal(hostile.parsed.worker.name, "spore-preview-evil");
  assert.equal(hostile.parsed.worker.name.length <= 63, true);

  const long = await evaluateCfConfigTs(buildPreviewCfConfig("a".repeat(200), "worker.js"));
  assert.equal(long.parsed.worker.name, "spore-preview-" + "a".repeat(48));

  const empty = await evaluateCfConfigTs(buildPreviewCfConfig("", "worker.js"));
  assert.equal(empty.parsed.worker.name, "spore-preview-box");
});

test("serveBoxLivePreview runs a box worker.js inside a zero-egress loader isolate", async () => {
  const calls = [];
  const request = new Request(`${PREVIEW_ORIGIN}/demo/`, {
    headers: { accept: "application/json", "x-forwarded-proto": "https" },
  });

  const response = await serveBoxLivePreview({
    env: { LOADER: createMockLoader(calls) },
    boxName: "demo",
    fileMap: WORKER_BOX,
    request,
    subpath: "/api/status",
  });

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-spore-preview-box"), "demo");
  assert.equal(response.headers.get("x-spore-preview-mode"), "worker-js");
  assert.equal(response.headers.get("x-spore-zero-containers"), "1");
  assert.equal(response.headers.get("cache-control"), "no-store");

  const payload = await response.json();
  assert.equal(payload.ok, true);
  assert.equal(payload.path, "/api/status");
  assert.equal(payload.box, "demo");
  assert.equal(payload.mode, "worker-js");
  assert.equal(payload.zero, "1");

  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.globalOutbound, null);
  assert.equal(calls[0].options.compatibilityDate, PREVIEW_COMPATIBILITY_DATE);
  assert.equal(calls[0].options.mainModule, "worker.js");
  assert.match(calls[0].options.modules["worker.js"], /export default/);
  assert.equal(calls[0].options.modules["lib/format.js"], undefined);
  assert.equal(calls[0].options.modules["notes.md"], undefined);
  assert.match(calls[0].id, /^spore-preview-demo-/);
});

test("serveBoxLivePreview forwards the preview request and keeps loader failures legible", async () => {
  const seen = [];
  const loader = {
    get() {
      return {
        getEntrypoint() {
          return {
            async fetch(request) {
              seen.push(request);
              return new Response("box says hi", {
                status: 201,
                headers: { "content-type": "text/plain; charset=utf-8" },
              });
            },
          };
        },
      };
    },
  };

  const response = await serveBoxLivePreview({
    env: { LOADER: loader },
    boxName: "forwarded",
    fileMap: { "worker.js": "export default { async fetch() { return new Response('x'); } };" },
    request: new Request(`${PREVIEW_ORIGIN}/forwarded/`, { headers: { "user-agent": "spore-test" } }),
  });

  assert.equal(response.status, 201);
  assert.equal(await response.text(), "box says hi");
  assert.equal(response.headers.get("x-spore-preview-box"), "forwarded");
  assert.equal(seen.length, 1);
  assert.equal(seen[0].method, "GET");
  assert.equal(seen[0].headers.get("user-agent"), "spore-test");
  assert.equal(seen[0].headers.get("x-spore-zero-containers"), "1");
  assert.equal(seen[0].url, "https:" + COMMENT_MARKER + "preview.spore.internal/");

  const failing = {
    get() {
      throw new Error("loader refused isolate");
    },
  };
  const failed = await serveBoxLivePreview({
    env: { LOADER: failing },
    boxName: "broken",
    fileMap: { "worker.js": "export default {}" },
    request: new Request(`${PREVIEW_ORIGIN}/broken/`),
  });
  assert.equal(failed.status, 502);
  assert.equal(failed.headers.get("x-spore-preview-mode"), "worker-js");
  assert.equal(failed.headers.get("x-spore-zero-containers"), "1");
  assert.match((await failed.json()).error, /loader refused isolate/);
});

test("serveBoxLivePreview serves index.html and workspace assets directly", async () => {
  const response = await serveBoxLivePreview({
    env: {},
    boxName: "static-box",
    fileMap: STATIC_BOX,
    request: new Request(`${PREVIEW_ORIGIN}/static-box/`),
  });

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(response.headers.get("x-spore-preview-mode"), "static-html");
  assert.equal(response.headers.get("x-spore-preview-box"), "static-box");
  assert.equal(response.headers.get("x-spore-zero-containers"), "1");
  assert.equal(await response.text(), STATIC_BOX["index.html"]);

  const css = await serveBoxLivePreview({
    env: {},
    boxName: "static-box",
    fileMap: STATIC_BOX,
    request: new Request(`${PREVIEW_ORIGIN}/static-box/styles/site.css`),
    subpath: "/styles/site.css",
  });
  assert.equal(css.status, 200);
  assert.equal(css.headers.get("content-type"), "text/css; charset=utf-8");
  assert.equal(await css.text(), STATIC_BOX["styles/site.css"]);

  const pretty = await serveBoxLivePreview({
    env: {},
    boxName: "static-box",
    fileMap: { "about.html": "<h1>about</h1>" },
    request: new Request(`${PREVIEW_ORIGIN}/static-box/about`),
    subpath: "/about",
  });
  assert.equal(pretty.status, 200);
  assert.equal(await pretty.text(), "<h1>about</h1>");

  const nested = await serveBoxLivePreview({
    env: {},
    boxName: "public-box",
    fileMap: { "public/index.html": "<h1>public</h1>", "public/app.js": "export const x = 1;" },
    request: new Request(`${PREVIEW_ORIGIN}/public-box/`),
  });
  assert.equal(await nested.text(), "<h1>public</h1>");

  const nestedAsset = await serveBoxLivePreview({
    env: {},
    boxName: "public-box",
    fileMap: { "public/index.html": "<h1>public</h1>", "public/app.js": "export const x = 1;" },
    request: new Request(`${PREVIEW_ORIGIN}/public-box/app.js`),
    subpath: "/app.js",
  });
  assert.equal(nestedAsset.status, 200);
  assert.equal(await nestedAsset.text(), "export const x = 1;");

  const missing = await serveBoxLivePreview({
    env: {},
    boxName: "static-box",
    fileMap: STATIC_BOX,
    request: new Request(`${PREVIEW_ORIGIN}/static-box/nope`),
    subpath: "/nope",
  });
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get("x-spore-preview-mode"), "static-html");
  assert.equal(missing.headers.get("x-spore-zero-containers"), "1");
  assert.equal((await missing.json()).path, "/nope");

  const head = await serveBoxLivePreview({
    env: {},
    boxName: "static-box",
    fileMap: STATIC_BOX,
    request: new Request(`${PREVIEW_ORIGIN}/static-box/`, { method: "HEAD" }),
  });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal(head.headers.get("content-length"), String(STATIC_BOX["index.html"].length));
});

test("static preview serves the same bytes through the generated deployable worker", async () => {
  const direct = await serveBoxLivePreview({
    env: {},
    boxName: "static-box",
    fileMap: STATIC_BOX,
    request: new Request(`${PREVIEW_ORIGIN}/static-box/`),
  });
  const directBody = await direct.text();

  const source = buildPreviewWorkerSource({
    boxName: "static-box",
    fileMap: STATIC_BOX,
    mode: "static-html",
    entryPath: "index.html",
  });
  assert.doesNotMatch(source, new RegExp(String.fromCharCode(47, 47)));

  const module = await importModuleSource(source);
  const response = await module.default.fetch(new Request("https:" + COMMENT_MARKER + "preview.spore.internal/"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(await response.text(), directBody);

  const meta = await module.default.fetch(
    new Request("https:" + COMMENT_MARKER + "preview.spore.internal/__spore/preview.json")
  );
  const metaJson = await meta.json();
  assert.equal(metaJson.ok, true);
  assert.equal(metaJson.mode, "static-html");
  assert.deepEqual(metaJson.files, Object.keys(STATIC_BOX).sort());

  const missing = await module.default.fetch(
    new Request("https:" + COMMENT_MARKER + "preview.spore.internal/absent")
  );
  assert.equal(missing.status, 404);
});

test("worker-js previews degrade to a clear JSON error when env.LOADER is unbound", async () => {
  const response = await serveBoxLivePreview({
    env: {},
    boxName: "demo",
    fileMap: WORKER_BOX,
    request: new Request(`${PREVIEW_ORIGIN}/demo/`),
  });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("x-spore-preview-mode"), "worker-js");
  assert.equal(response.headers.get("x-spore-zero-containers"), "1");
  const payload = await response.json();
  assert.equal(payload.ok, false);
  assert.equal(payload.entryPath, "worker.js");
  assert.match(payload.error, /env\.LOADER/);
  assert.equal(payload.zeroContainers, true);
});

test("serveBoxLivePreview renders a clean directory listing with clone and deploy instructions", async () => {
  const response = await serveBoxLivePreview({
    env: {},
    boxName: "bare-box", owner: "leo",
    fileMap: DIRECTORY_BOX,
    origin: ORIGIN + "/",
    request: new Request(`${PREVIEW_ORIGIN}/bare-box/`),
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(response.headers.get("x-spore-preview-mode"), "directory");
  assert.equal(response.headers.get("x-spore-preview-box"), "bare-box");
  assert.equal(response.headers.get("x-spore-zero-containers"), "1");

  const html = await response.text();
  assert.equal(html.startsWith("<!doctype html>"), true);
  assert.match(html, /<span class="badge">mode: directory<\/span>/);
  assert.match(html, /<span class="badge">zero containers<\/span>/);
  assert.match(html, /<td><code>README\.md<\/code><\/td><td class="n">\d+ B<\/td><td class="n">text\/markdown; charset=utf-8<\/td>/);
  assert.match(html, /<code>src\/main\.rs<\/code>/);
  assert.match(html, /<pre>git clone https:\/\/spore\.customer0\.dev\/leo\/bare-box\.git<\/pre>/);
  assert.match(html, /<pre>npx cf@1\.0\.0-beta\.20 previews deploy<\/pre>/);
  assert.match(html, /<pre>https:\/\/spore\.customer0\.dev\/apps\/leo\/bare-box\/<\/pre>/);
  assert.doesNotMatch(html, /<script/i);

  const file = await serveBoxLivePreview({
    env: {},
    boxName: "bare-box", owner: "leo",
    fileMap: DIRECTORY_BOX,
    request: new Request(`${PREVIEW_ORIGIN}/bare-box/README.md`),
    subpath: "/README.md",
  });
  assert.equal(file.status, 200);
  assert.equal(file.headers.get("content-type"), "text/markdown; charset=utf-8");
  assert.equal(await file.text(), DIRECTORY_BOX["README.md"]);
});

test("buildBoxPreviewManifest reports mode, urls, cf config and the zero-container contract", async () => {
  const manifest = buildBoxPreviewManifest({ owner: "leo", boxName: "demo", fileMap: STATIC_BOX, origin: ORIGIN });
  assert.deepEqual(Object.keys(manifest).sort(), [
    "box",
    "cfConfigTs",
    "cfPreviewCmd",
    "entryPath",
    "gitCloneUrl",
    "mode",
    "ok",
    "previewUrl",
    "zeroContainers",
  ]);
  assert.equal(manifest.ok, true);
  assert.equal(manifest.box, "demo");
  assert.equal(manifest.mode, "static-html");
  assert.equal(manifest.entryPath, "index.html");
  assert.equal(manifest.previewUrl, `${ORIGIN}/apps/leo/demo/`);
  assert.equal(manifest.gitCloneUrl, `${ORIGIN}/leo/demo.git`);
  assert.equal(manifest.cfPreviewCmd, CF_PREVIEW_CMD);
  assert.equal(manifest.zeroContainers, true);
  const evaluated = await evaluateCfConfigTs(manifest.cfConfigTs);
  assert.equal(evaluated.parsed.worker.name, "spore-preview-demo");
  assert.equal(evaluated.parsed.worker.compatibilityDate, PREVIEW_COMPATIBILITY_DATE);

  const directory = buildBoxPreviewManifest({ owner: "leo", boxName: "bare", fileMap: DIRECTORY_BOX });
  assert.equal(directory.mode, "directory");
  assert.equal(directory.entryPath, null);
  assert.equal(directory.previewUrl, "https:" + COMMENT_MARKER + "spore.customer0.dev/apps/leo/bare/");
});

test("box-preview source stays comment free and container free", async () => {
  const source = await readFile(SOURCE_URL, "utf8");
  assert.doesNotMatch(source, new RegExp(`${String.fromCharCode(47, 47)}|${String.fromCharCode(47)}\\*|\\*${String.fromCharCode(47)}`));
  assert.doesNotMatch(source, /@cloudflare\/(containers|sandbox)|cloudflare:sockets|from "node:|require\(|new Container|"containers"/);
  assert.match(source, /globalOutbound: null/);
  assert.match(source, /compatibilityDate: PREVIEW_COMPATIBILITY_DATE/);
  const config = await evaluateCfConfigTs(buildPreviewCfConfig("demo", "worker.js"));
  assert.deepEqual(config.parsed.containers, []);
  assert.equal(JSON.stringify(config.parsed.worker).match(/container/i), null);
});

const TRAVERSAL_BOX = { "index.html": "<h1>hi</h1>", "secret": "top", "a/b/c.txt": "deep", "app.js": "1", "s.css": "b{}", "d.json": "{}", "i.svg": "<svg/>", "p.png": "x", "t.txt": "t", "x.bin": "b" };

async function preview(subpath, method = "GET", fileMap = TRAVERSAL_BOX) {
  return serveBoxLivePreview({
    env: {},
    boxName: "tb",
    fileMap,
    subpath,
    request: new Request(PREVIEW_ORIGIN + "/tb/", { method: method === "HEAD" || method === "GET" ? method : method, body: method === "POST" ? "x" : undefined }),
  });
}

test("serveBoxLivePreview picks exact MIME types per extension", async () => {
  const expected = {
    "/app.js": "text/javascript; charset=utf-8",
    "/s.css": "text/css; charset=utf-8",
    "/d.json": "application/json; charset=utf-8",
    "/i.svg": "image/svg+xml",
    "/p.png": "image/png",
    "/t.txt": "text/plain; charset=utf-8",
    "/index.html": "text/html; charset=utf-8",
    "/x.bin": "application/octet-stream",
  };
  for (const [path, type] of Object.entries(expected)) {
    const response = await preview(path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get("content-type"), type, path);
    assert.equal(
      response.headers.get("cache-control"),
      path === "/index.html" ? "public, max-age=0, must-revalidate" : "no-store"
    );
  }
});

test("serveBoxLivePreview normalizes slashes and never escapes the workspace", async () => {
  for (const path of ["a/b/c.txt", "/a/b/c.txt", "/a/b/c.txt/", SLASH.repeat(2) + "a" + SLASH.repeat(3) + "b/c.txt", "/./a/b/c.txt"]) {
    const response = await preview(path);
    assert.equal(response.status, 200, path);
    assert.equal(await response.text(), "deep");
  }
  for (const path of ["../secret.env", "/%2e%2e/secret.env", "/../../etc/passwd", "/missing"]) {
    const response = await preview(path);
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
    const body = JSON.parse(await response.text());
    assert.equal(body.ok, false);
    assert.equal(body.zeroContainers, true);
    assert.equal(body.error, "Not found in box preview.");
  }
  const dotted = JSON.parse(await (await preview("/../missing")).text());
  assert.equal(dotted.path, "/missing");
  const encoded = JSON.parse(await (await preview("/%2e%2e/secret")).text());
  assert.equal(encoded.path, "/%2e%2e/secret");
});

test("serveBoxLivePreview answers HEAD without a body and GET with the bytes", async () => {
  const head = await preview("/a/b/c.txt", "HEAD");
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-length"), "4");
  assert.equal(await head.text(), "");
  const get = await preview("/a/b/c.txt", "GET");
  assert.equal(await get.text(), "deep");
  const post = await preview("/a/b/c.txt", "POST");
  assert.equal(post.status, 200);
  assert.equal(await post.text(), "deep");
});

test("serveBoxLivePreview handles nested static entrypoints and empty workspaces", async () => {
  const nested = { "public/index.html": "<p>pub</p>", "public/app.js": "1" };
  const root = await preview("/", "GET", nested);
  assert.equal(root.headers.get("x-spore-preview-mode"), "static-html");
  assert.equal(await root.text(), "<p>pub</p>");
  const relative = await preview("/app.js", "GET", nested);
  assert.equal(await relative.text(), "1");
  const full = await preview("/public/app.js", "GET", nested);
  assert.equal(await full.text(), "1");
  const meta = await preview("/__spore/preview.json", "GET", nested);
  const info = JSON.parse(await meta.text());
  assert.deepEqual(info.files, ["public/app.js", "public/index.html"]);
  assert.equal(info.mode, "static-html");

  const empty = await preview("/", "GET", {});
  assert.equal(empty.status, 200);
  const html = await empty.text();
  assert.match(html, /This box workspace is empty\./);
  assert.match(html, /<span class="badge">0 files<\/span>/);
  const one = await preview("/", "GET", { "x.txt": "1" });
  assert.match(await one.text(), /<span class="badge">1 file<\/span>/);
});

test("serveBoxLivePreview escapes hostile file names in the directory listing", async () => {
  const response = await preview("/", "GET", { "<img src=x onerror=1>.txt": "1", "q\"'&.txt": "2" });
  const html = await response.text();
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img src=x onerror=1&gt;\.txt/);
  assert.match(html, /q&quot;&#39;&amp;\.txt/);
});

test("buildPreviewWorkerSource falls back for worker-js and executes route workers", async () => {
  const worker = buildPreviewWorkerSource({ boxName: "w", fileMap: { "worker.js": "export default 1;" } });
  assert.equal(worker, "export default 1;");
  const source = buildPreviewWorkerSource({ boxName: "d", fileMap: TRAVERSAL_BOX });
  const module = await importModuleSource(source);
  const ok = await module.default.fetch(new Request("https:" + COMMENT_MARKER + "h/a/b/c.txt", { method: "HEAD" }));
  assert.equal(ok.headers.get("content-length"), "4");
  assert.equal(ok.status, 200);
  const missing = await module.default.fetch(new Request("https:" + COMMENT_MARKER + "h/nope"));
  assert.equal(missing.status, 404);
  assert.equal(JSON.parse(await missing.text()).path, "/nope");
});


test("serveBoxLivePreview isolates loader ids by isolateScope and content SHA-256", async () => {
  const calls = [];
  const loader = createMockLoader(calls);
  const fileMapA = new Map([["worker.js", "export default { fetch() { return new Response('aaa'); } }"]]);
  const fileMapB = new Map([["worker.js", "export default { fetch() { return new Response('bbb'); } }"]]);

  await serveBoxLivePreview({
    env: { LOADER: loader },
    boxName: "site",
    isolateScope: "u-alice-site",
    fileMap: fileMapA,
    request: new Request("https://spore.customer0.dev/apps/alice/site/"),
  });
  await serveBoxLivePreview({
    env: { LOADER: loader },
    boxName: "site",
    isolateScope: "u-bob-site",
    fileMap: fileMapA,
    request: new Request("https://spore.customer0.dev/apps/bob/site/"),
  });
  await serveBoxLivePreview({
    env: { LOADER: loader },
    boxName: "site",
    isolateScope: "u-alice-site",
    fileMap: fileMapB,
    request: new Request("https://spore.customer0.dev/apps/alice/site/"),
  });

  assert.equal(calls.length, 3);
  assert.notEqual(calls[0].id, calls[1].id);
  assert.notEqual(calls[0].id, calls[2].id);
});

test("allows HTTPS iframes in static HTML preview CSP", async () => {
  const res = await serveBoxLivePreview({
    env: {},
    boxName: "outworld",
    fileMap: new Map([["index.html", new TextEncoder().encode("<!doctype html><iframe src=\"https://outworld.customer0.dev/\"></iframe>")]]),
    request: new Request("https://spore.customer0.dev/apps/acoyfellow/outworld/"),
  });
  assert.equal(res.status, 200);
  const csp = res.headers.get("content-security-policy") || "";
  assert.match(csp, /frame-src 'self' data: blob: https:/);
});

test("handles HEAD requests on streaming worker previews and non-fetch ESM libraries", async () => {
  const loader = {
    get(_id, factory) {
      return {
        getEntrypoint() {
          return {
            async fetch(req) {
              assert.equal(req.method, "GET");
              const stream = new ReadableStream({
                start(controller) {
                  controller.enqueue(new TextEncoder().encode("data: ping\n\n"));
                },
              });
              return new Response(stream, {
                status: 200,
                headers: { "content-type": "text/event-stream" },
              });
            },
          };
        },
      };
    },
  };
  const headRes = await serveBoxLivePreview({
    env: { LOADER: loader },
    boxName: "pocket-galaxy",
    fileMap: new Map([["worker.js", new TextEncoder().encode("export default { fetch() {} }")]]),
    request: new Request("https://spore.customer0.dev/apps/acoyfellow/pocket-galaxy/__cosmic/events", { method: "HEAD" }),
  });
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get("content-type"), "text/event-stream");
  assert.equal(headRes.body, null);

  const libLoader = {
    get() {
      return {
        getEntrypoint() {
          return {
            fetch() {
              throw new Error("Exported value's prototype chain does not end in Object.");
            },
          };
        },
      };
    },
  };
  const libRes = await serveBoxLivePreview({
    env: { LOADER: libLoader },
    boxName: "s0",
    fileMap: new Map([
      ["index.mjs", new TextEncoder().encode("export const x = 1;")],
      ["README.md", new TextEncoder().encode("# s0\n\nWorld-building kit.")],
    ]),
    request: new Request("https://spore.customer0.dev/apps/acoyfellow/s0/"),
  });
  assert.equal(libRes.status, 200);
  assert.equal(libRes.headers.get("x-spore-preview-fallback"), "worker-no-fetch");
});
