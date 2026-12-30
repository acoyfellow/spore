import test from "node:test";
import assert from "node:assert/strict";
import { detectPreviewEntrypoint, serveBoxLivePreview } from "../src/box-preview.mjs";

test("detectPreviewEntrypoint resolves wrangler.jsonc main and TypeScript worker entrypoints", () => {
  const fromWrangler = detectPreviewEntrypoint({
    "wrangler.jsonc": '{\n  // comment\n  "name": "my-worker",\n  "main": "src/custom-entry.ts",\n}\n',
    "src/custom-entry.ts": "export default { async fetch() { return new Response('ok'); } };",
    "index.html": "<h1>fallback</h1>",
  });
  assert.deepEqual(fromWrangler, { mode: "worker-js", entryPath: "src/custom-entry.ts" });

  const fromIndexTs = detectPreviewEntrypoint({
    "src/index.ts": "export interface Env { FOO: string }\nexport default { async fetch(_req: Request): Promise<Response> { return new Response('ts'); } };",
  });
  assert.deepEqual(fromIndexTs, { mode: "worker-js", entryPath: "src/index.ts" });
});

test("serveBoxLivePreview compiles TypeScript Worker modules and aliases for env.LOADER", async () => {
  let capturedConfig = null;
  const loader = {
    get(_id, factory) {
      return {
        getEntrypoint() {
          return {
            async fetch(req) {
              capturedConfig = await factory();
              return new Response(`ok:${new URL(req.url).pathname}:${capturedConfig.mainModule}`);
            },
          };
        },
      };
    },
  };
  const res = await serveBoxLivePreview({
    env: { LOADER: loader },
    boxName: "ts-worker",
    fileMap: {
      "src/index.ts": [
        "import type { Foo } from './helper';",
        "import { greet } from './helper';",
        "export default { async fetch(req: Request): Promise<Response> { return new Response(greet('world')); } };",
      ].join("\n"),
      "src/helper.ts": [
        "export interface Foo { bar: string }",
        "export function greet(name: string): string { return 'hi ' + name; }",
      ].join("\n"),
    },
    subpath: "/hello",
  });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "ok:/hello:src/index.js");
  assert.equal(capturedConfig.mainModule, "src/index.js");
  assert.equal(typeof capturedConfig.modules["src/index.js"]?.js, "string");
  assert.ok(capturedConfig.modules["src/index.js"].js.includes("./helper.js"));
  assert.ok(!capturedConfig.modules["src/helper.js"].js.includes("export interface Foo"));
  assert.ok(!capturedConfig.modules["src/index.js"].js.includes("import type"));
});

function loaderReturning(handler) {
  return { get: () => ({ getEntrypoint: () => ({ fetch: async (request) => handler(request) }) }) };
}

const ASSET_WORKER = {
  "wrangler.jsonc": '{ "main": "src/worker.mjs", "assets": { "directory": "./public", "run_worker_first": ["/api/*"] } }',
  "src/worker.mjs": "export default { fetch() { return new Response('no', { status: 404 }); } }",
  "public/index.html": "<h1>asset home</h1>",
  "public/app.js": "console.log(1)",
  "secret.txt": "not an asset",
};

test("declared wrangler assets answer when the preview Worker returns 404 or lacks a binding", async () => {
  const notFound = loaderReturning(() => new Response("no", { status: 404 }));
  const missing = loaderReturning(() => {throw new TypeError("Cannot read properties of undefined (reading 'fetch')");});
  const serve = (loader, subpath, extra = {}) =>
    serveBoxLivePreview({ env: { LOADER: loader }, boxName: "assets", fileMap: ASSET_WORKER, subpath, ...extra });
  const home = await serve(notFound, "/");
  assert.equal(home.status, 200);
  assert.equal(await home.text(), "<h1>asset home</h1>");
  assert.equal(home.headers.get("x-spore-preview-fallback"), "worker-not-found");
  assert.equal((await serve(notFound, "/app.js")).status, 200);
  assert.equal((await serve(notFound, "/secret.txt")).status, 404);
  assert.equal((await serve(notFound, "/../secret.txt")).status, 404);
  const bound = await serve(missing, "/");
  assert.equal(bound.status, 200);
  assert.equal(bound.headers.get("x-spore-preview-fallback"), "worker-binding-missing");
  const post = await serve(notFound, "/", { request: new Request("https://x.test/", { method: "POST", body: "a" }) });
  assert.equal(post.status, 404);
});

test("a missing binding falls back to the README while ordinary Worker errors stay visible", async () => {
  const fileMap = { "src/index.js": "export default { fetch() {} }", "README.md": "# Docs" };
  const run = (message) => serveBoxLivePreview({
    env: { LOADER: loaderReturning(() => {throw new TypeError(message);}) },
    boxName: "docs",
    fileMap,
    subpath: "/",
  });
  const docs = await run("Cannot read properties of undefined (reading 'getByName')");
  assert.equal(docs.status, 200);
  assert.equal(docs.headers.get("x-spore-preview-fallback"), "worker-binding-missing");
  const broken = await run("Cannot read properties of undefined (reading 'title')");
  assert.equal(broken.status, 502);
  assert.match((await broken.json()).error, /title/);
});

test("a Worker 404 shows the README at the root only", async () => {
  const run = (subpath, files = { "README.md": "# Docs" }) => serveBoxLivePreview({
    env: { LOADER: loaderReturning(() => new Response("none", { status: 404 })) },
    boxName: "api",
    fileMap: { "src/index.js": "export default { fetch() {} }", ...files },
    subpath,
  });
  const root = await run("/");
  assert.equal(root.status, 200);
  assert.equal(root.headers.get("x-spore-preview-fallback"), "worker-not-found");
  assert.equal((await run("/missing")).status, 404);
  assert.equal(await (await run("/", {})).text(), "none");
});
