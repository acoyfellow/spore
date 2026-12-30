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
