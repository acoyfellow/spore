import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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

test("buildPreviewCfConfig emits a typed cf/config cloudflare.config.ts", () => {
  const workerConfig = buildPreviewCfConfig("Demo Box", "worker.js");
  assert.equal(workerConfig.startsWith('import { defineConfig } from "cf/config";'), true);
  assert.equal(workerConfig.includes('import * as entrypoint from "./worker.js" with { type: "cf-worker" };'), true);
  assert.equal(workerConfig.includes("export default defineConfig({"), true);
  assert.equal(workerConfig.includes("worker: {"), true);
  assert.equal(workerConfig.includes('name: "spore-preview-demo-box",'), true);
  assert.equal(workerConfig.includes("entrypoint,"), true);
  assert.equal(workerConfig.includes(`compatibilityDate: "${PREVIEW_COMPATIBILITY_DATE}",`), true);
  assert.equal(workerConfig.includes("observability: { enabled: true },"), true);
  assert.equal(workerConfig.includes(COMMENT_MARKER), false);

  const staticConfig = buildPreviewCfConfig("demo box", "index.html");
  assert.equal(staticConfig.includes('import * as entrypoint from "./worker.js" with { type: "cf-worker" };'), true);
  assert.equal(staticConfig.includes('name: "spore-preview-demo-box",'), true);

  const nestedConfig = buildPreviewCfConfig("Demo Box", "src/worker.js");
  assert.equal(nestedConfig.includes('import * as entrypoint from "./src/worker.js" with { type: "cf-worker" };'), true);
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
  assert.match(calls[0].options.modules["lib/format.js"], /toUpperCase/);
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
  assert.equal(source.includes(COMMENT_MARKER), false);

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
    boxName: "bare-box",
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
  assert.equal(html.includes("mode: directory"), true);
  assert.equal(html.includes("zero containers"), true);
  assert.equal(html.includes("README.md"), true);
  assert.equal(html.includes("src/main.rs"), true);
  assert.equal(html.includes("git clone " + ORIGIN + "/git/bare-box.git"), true);
  assert.equal(html.includes("npx cf@1.0.0-beta.20 previews deploy"), true);
  assert.equal(html.includes(ORIGIN + "/preview/bare-box/"), true);
  assert.equal(html.includes("<script"), false);

  const file = await serveBoxLivePreview({
    env: {},
    boxName: "bare-box",
    fileMap: DIRECTORY_BOX,
    request: new Request(`${PREVIEW_ORIGIN}/bare-box/README.md`),
    subpath: "/README.md",
  });
  assert.equal(file.status, 200);
  assert.equal(file.headers.get("content-type"), "text/markdown; charset=utf-8");
  assert.equal(await file.text(), DIRECTORY_BOX["README.md"]);
});

test("buildBoxPreviewManifest reports mode, urls, cf config and the zero-container contract", () => {
  const manifest = buildBoxPreviewManifest({ boxName: "demo", fileMap: STATIC_BOX, origin: ORIGIN });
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
  assert.equal(manifest.previewUrl, `${ORIGIN}/preview/demo/`);
  assert.equal(manifest.gitCloneUrl, `${ORIGIN}/git/demo.git`);
  assert.equal(manifest.cfPreviewCmd, CF_PREVIEW_CMD);
  assert.equal(manifest.zeroContainers, true);
  assert.equal(manifest.cfConfigTs.includes('from "cf/config"'), true);

  const directory = buildBoxPreviewManifest({ boxName: "bare", fileMap: DIRECTORY_BOX });
  assert.equal(directory.mode, "directory");
  assert.equal(directory.entryPath, null);
  assert.equal(directory.previewUrl, "https:" + COMMENT_MARKER + "spore.customer0.dev/preview/bare/");
});

test("box-preview source stays comment free and container free", async () => {
  const source = await readFile(SOURCE_URL, "utf8");
  assert.equal(source.includes(COMMENT_MARKER), false);
  assert.equal(source.includes(String.fromCharCode(47) + "*"), false);
  assert.equal(source.includes("*" + String.fromCharCode(47)), false);
  assert.equal(source.includes("@cloudflare/containers"), false);
  assert.equal(source.includes("@cloudflare/sandbox"), false);
  assert.equal(source.includes("cloudflare:sockets"), false);
  assert.equal(source.includes('from "node:'), false);
  assert.equal(source.includes("require("), false);
  assert.equal(source.includes("new Container"), false);
  assert.equal(source.includes('"containers"'), false);
  assert.equal(buildPreviewCfConfig("demo", "worker.js").includes("containers"), false);
  assert.equal(source.includes("globalOutbound: null"), true);
  assert.equal(source.includes("String.fromCharCode(47)"), true);
  assert.equal(source.includes("compatibilityDate: PREVIEW_COMPATIBILITY_DATE"), true);
});
