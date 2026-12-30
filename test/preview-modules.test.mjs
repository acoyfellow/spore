import test from "node:test";
import assert from "node:assert/strict";
import { buildPreviewModuleGraph, compilePreviewSource, resolvePreviewImport } from "../src/preview-modules.mjs";

const workspaceOf = (files) => {
  const encoder = new TextEncoder();
  return new Map(Object.entries(files).map(([path, value]) => [path, typeof value === "string" ? encoder.encode(value) : value]));
};

async function runGraph(graph) {
  const urls = new Map();
  const visit = (key) => {
    if (urls.has(key)) {return urls.get(key);}
    const code = graph.modules[key].js.replaceAll(/(from\s+)"(\.[^"]+)"/g, (_match, head, spec) => {
      const target = new URL(spec, `file:///${key}`).pathname.slice(1);
      return `${head}"${visit(target)}"`;
    });
    const url = `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
    urls.set(key, url);
    return url;
  };
  return import(visit(graph.mainModule));
}

test("compiles TypeScript syntax the regex stripper broke and runs the result", async () => {
  const graph = await buildPreviewModuleGraph(workspaceOf({
    "src/index.ts": [
      'import type { Env } from "./types";',
      'import { Mode, type Turn, label } from "./lib/label";',
      "type Local = { tokens?: unknown; generate?: unknown };",
      "class Counter<T extends number> {",
      "  #value: T;",
      "  constructor(private readonly step: number, value: T) { this.#value = value; }",
      "  next(): number { return (this.#value as number) + this.step; }",
      "}",
      "const turn = { tokens: [1] } satisfies Local & Turn;",
      "export default { run: (_env: Env) => `${label(Mode.Fast)}:${new Counter<number>(2, 40).next()}:${turn.tokens!.length}` };",
    ].join("\n"),
    "src/types.ts": "export interface Env { A: string }",
    "src/lib/label.ts": [
      "export enum Mode { Slow, Fast }",
      "export type Turn = { tokens?: unknown };",
      "export function label(mode: Mode): string { return `mode${mode}`; }",
    ].join("\n"),
  }), "src/index.ts");
  assert.equal(graph.mainModule, "src/index.js");
  assert.deepEqual(Object.keys(graph.modules).sort(), ["src/index.js", "src/lib/label.js"]);
  const loaded = await runGraph(graph);
  assert.equal(loaded.default.run({}), "mode1:42:1");
});

test("loads html, bin, wasm and json imports with wrangler default module types", async () => {
  const pool = new Uint8Array([9, 9, 0, 97, 115, 109, 9]);
  const graph = await buildPreviewModuleGraph(workspaceOf({
    "src/index.ts": 'import page from "../index.html"; import data from "../m.bin"; import wasm from "../k.wasm?module"; import cfg from "../c.json"; export default { page, data, wasm, cfg };',
    "index.html": "<h1>hi</h1>",
    "m.bin": pool.subarray(0, 2),
    "k.wasm": pool.subarray(2, 6),
    "c.json": '{"a":1}',
  }), "src/index.ts");
  assert.equal(graph.modules["index.html"].text, "<h1>hi</h1>");
  assert.deepEqual([...new Uint8Array(graph.modules["m.bin"].data)], [9, 9]);
  assert.deepEqual([...new Uint8Array(graph.modules["k.wasm"].wasm)], [0, 97, 115, 109]);
  assert.deepEqual(graph.modules["c.json"].json, { a: 1 });
  assert.ok(graph.modules["src/index.js"].js.includes('"../k.wasm"'));
});

test("ignores broken files the entrypoint never imports and names the file when a reachable one is broken", async () => {
  const files = { "src/index.js": "export default {}", "site/broken.ts": "const = ;" };
  assert.deepEqual(Object.keys((await buildPreviewModuleGraph(workspaceOf(files), "src/index.js")).modules), ["src/index.js"]);
  files["src/index.js"] = 'import "../site/broken"; export default {}';
  await assert.rejects(buildPreviewModuleGraph(workspaceOf(files), "src/index.js"), /Cannot compile site\/broken\.ts/);
});

test("mixed import spellings share one module instance and platform imports are left alone", async () => {
  const graph = await buildPreviewModuleGraph(workspaceOf({
    "index.ts": 'import { a } from "./lib"; import { b } from "./lib/index.js"; import { DurableObject } from "cloudflare:workers"; export default { a, b, DurableObject };',
    "lib/index.ts": "export const a = 1; export const b = 2;",
  }), "index.ts");
  assert.deepEqual(Object.keys(graph.modules).sort(), ["index.js", "lib/index.js"]);
  assert.equal(graph.modules["index.js"].js.split("./lib/index.js").length - 1, 2);
  assert.ok(graph.modules["index.js"].js.includes('"cloudflare:workers"'));
});

test("follows literal dynamic imports and widens for computed ones without failing on broken files", async () => {
  const base = { "a.js": "export default 1", "b.js": "export default 2", "bad.ts": "const = ;" };
  const literal = await buildPreviewModuleGraph(workspaceOf({ ...base, "index.js": 'export default () => import("./a.js")' }), "index.js");
  assert.deepEqual(Object.keys(literal.modules).sort(), ["a.js", "index.js"]);
  const computed = await buildPreviewModuleGraph(workspaceOf({ ...base, "index.js": "export default (name) => import(`./${name}.js`)" }), "index.js");
  assert.deepEqual(Object.keys(computed.modules).sort(), ["a.js", "b.js", "index.js"]);
});

test("import resolution stays inside the workspace and handles cycles", async () => {
  const workspace = workspaceOf({ "src/a.js": 'import "./b.js"; export default 1', "src/b.js": 'import "./a.js"' });
  assert.equal(resolvePreviewImport(workspace, "src/a.js", "../../../src/b.js"), "");
  assert.equal(resolvePreviewImport(workspace, "src/a.js", "./b"), "src/b.js");
  assert.equal(Object.keys((await buildPreviewModuleGraph(workspace, "src/a.js")).modules).length, 2);
  assert.equal(compilePreviewSource("src/a.js", "const x = 1 as const"), "const x = 1 as const");
});

test("json import attributes are removed for static, unsemicoloned and dynamic imports", async () => {
  const graph = await buildPreviewModuleGraph(workspaceOf({
    "index.js": 'import a from "./a.json" with { type: "json" }\nimport b from \'./a.json\' with {type:"json"};\nexport default async () => [a, b, await import("./a.json", { with: { type: "json" } })];',
    "a.json": '{"ok":true}',
  }), "index.js");
  assert.equal(graph.modules["index.js"], 'import a from "./a.json"\nimport b from \'./a.json\';\nexport default async () => [a, b, await import("./a.json")];');
  assert.deepEqual(graph.modules["a.json"], { json: { ok: true } });
});
