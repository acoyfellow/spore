import assert from "node:assert/strict";
import test from "node:test";
import { EFFECT_SOURCES, bundleSite, createEffectEntry, createPage, linkEffect, runBundler } from "../src/site-bundle.mjs";

const PAGE = '<head>\n</head>\n<body>\n<div id="root"></div>\n<script type="module" src="/src/main.ts"></script>\n</body>\n';
const SOURCES = {
  integrity: "sha512-a",
  manifest: { exports: { ".": "./dist/index.js", "./ui": "./dist/ui/index.js", "./internal/*": null, "./*": "./dist/*.js" } },
  modules: {
    "dist/index.js": 'import * as Effect2 from "./Effect.js";\nimport * as Queue from "./Queue.js";\nimport { pipe } from "./pipe.js";\nexport {\n  Effect2 as Effect,\n  Queue,\n  pipe\n};\n',
    "dist/Effect.js": 'import { core } from "./core.js";\nconst run = core;\nconst extra = core;\nexport {\n  extra,\n  run\n};\n',
    "dist/core.js": "export const core = 1;\n",
    "dist/Queue.js": "export const make = 1;\n",
    "dist/pipe.js": "export const pipe = 1;\n",
    "dist/ui/index.js": 'import * as Mount from "./Mount.js";\nexport {\n  Mount\n};\n',
    "dist/ui/Mount.js": "export const mount = 1;\n",
  },
};

function createSite({ files = {}, integrity = "sha512-a" } = {}) {
  const workspace = new Map(Object.entries({
    "site/index.html": PAGE,
    "site/package-lock.json": JSON.stringify({ packages: { "node_modules/effect": { integrity } } }),
    "site/src/main.ts": 'import "./app.css";\nimport { Effect as Fx, type Queue } from "effect";\nimport type { Mount } from "effect/ui";\nimport title from "../../shared/title.json";\nconst name: string = title.name;\nexport const run = () => [Fx.run, name, import("./lazy")];\n',
    "site/src/lazy.ts": 'export const load = (url: string) => import(url);\n',
    "site/src/app.css": "a{}",
    "site/src/unused.ts": "export {};",
    "shared/title.json": '{"name":"spore"}',
    ...files,
  }));
  const calls = [];
  const run = async ({ input }) => {
    calls.push(input);
    const paths = Object.entries(input.entries).map(([name, entry]) => [`assets/${name}-AAAAAAAA.js`, entry]);
    const imports = Object.values(input.external).map((path) => `assets/${path.slice(2)}`);
    return { files: Object.fromEntries(paths.map(([path]) => [path, "x"])), chunks: Object.fromEntries(paths.map(([path, entry]) => [path, { entry, imports }])) };
  };
  return { calls, build: () => bundleSite({ workspace, tools: new Map([[EFFECT_SOURCES, JSON.stringify(SOURCES)]]), styles: ["assets/index-b.css"], run }) };
}

test("the site and effect are bundled apart, with only what the site uses", async () => {
  const { calls, build } = createSite();
  const files = await build();
  const [effect, site] = calls;
  assert.equal(calls.length, 2);
  assert.deepEqual(Object.keys(effect.files).sort((a, b) => (a < b ? -1 : 1)), ["effect-Effect.js", "effect/dist/Effect.js", "effect/dist/core.js"]);
  assert.equal(effect.files["effect-Effect.js"], 'export { run } from "./effect/dist/Effect.js";\n');
  assert.deepEqual(site.external, { "/effect/dist/Effect.js": "./effect-Effect-AAAAAAAA.js" });
  assert.deepEqual(site.entries, { index: "site/src/main.js" });
  assert.deepEqual(Object.keys(site.files).sort((a, b) => (a < b ? -1 : 1)), ["shared/title.json", "site/src/lazy.js", "site/src/main.js"]);
  const page = files.get("index.html");
  assert.match(page, /<script type="module" crossorigin src="\/assets\/index-AAAAAAAA\.js"><\/script>\n {2}<link rel="modulepreload" crossorigin href="\/assets\/effect-Effect-AAAAAAAA\.js">\n {2}<link rel="stylesheet" crossorigin href="\/assets\/index-b\.css">\n<\/head>/);
  assert.doesNotMatch(page, /src\/main\.ts/);
});

test("a site build is refused when effect or the page is not what it expects", async () => {
  await assert.rejects(createSite({ integrity: "sha512-b" }).build(), /not the version in site\/package-lock\.json/);
  await assert.rejects(createSite({ files: { "site/index.html": "<head></head>" } }).build(), /one module script/);
  await assert.rejects(createSite({ files: { "site/src/main.ts": 'import { x } from "effect/internal/x";\nx();\n' } }).build(), /No such module "effect\/internal\/x"/);
  assert.throws(() => createPage(PAGE + PAGE, { entry: "a", preloads: [], styles: [] }), /one module script/);
});

function link(code) {
  const used = new Map();
  return { code: linkEffect(code, used, () => SOURCES), used: Object.fromEntries([...used].map(([path, names]) => [path, [...names]])) };
}

test("effect namespaces are imported directly, with the members each one uses", () => {
  assert.deepEqual(link('import { Effect, Queue as Q, pipe as p } from "effect"; p(Effect.run, Effect\n  .extra, a.Effect.no, Q.make);'), {
    code: 'import * as Effect from "/effect/dist/Effect.js"; import * as Q from "/effect/dist/Queue.js"; import { pipe as p } from "/effect/dist/index.js"; p(Effect.run, Effect\n  .extra, a.Effect.no, Q.make);',
    used: { "dist/Effect.js": ["run", "extra"], "dist/Queue.js": ["make"], "dist/index.js": ["pipe"] },
  });
  assert.deepEqual(link('import * as E from "effect/Effect"; import { Effect } from "effect"; E.run(Effect.extra);').used, { "dist/Effect.js": ["extra", "run"] });
  assert.deepEqual(link("export { Mount } from 'effect/ui'; import(\"effect/Effect\");"), {
    code: 'export * as Mount from "/effect/dist/ui/Mount.js"; import("/effect/dist/Effect.js");',
    used: { "dist/Effect.js": ["*"], "dist/ui/Mount.js": ["*"] },
  });
  const other = 'import x from "effective"; export * from "./effect"; const text = "effect";';
  assert.equal(linkEffect(other, new Map(), () => assert.fail("effect sources are not needed")), other);
});

test("an effect namespace used as a value keeps every member", () => {
  for (const use of ["f(Effect)", "Effect[name]", "const { run } = Effect", "({ ...Effect })", "Effect?.run"]) {
    assert.ok(link(`import { Effect } from "effect"; Effect.run; ${use};`).used["dist/Effect.js"].includes("*"), use);
  }
});

test("an effect entry exports only real members and opens up when it cannot tell", () => {
  const source = SOURCES.modules["dist/Effect.js"];
  const entry = (code, ...names) => createEffectEntry(code, "dist/Effect.js", new Set(names));
  assert.equal(entry(source, "run", "missing"), 'export { run } from "./effect/dist/Effect.js";\n');
  assert.equal(entry(source, "run", "*"), 'export * from "./effect/dist/Effect.js";\n');
  assert.equal(entry(`export * from "./core.js";\n${source}`, "run"), 'export { run } from "./effect/dist/Effect.js";\n');
  assert.equal(entry(`export * from "./core.js";\n${source}`, "core"), 'export * from "./effect/dist/Effect.js";\n');
  assert.equal(entry("const a = 1;\nexport {\n  a as b\n};\n", "b", "a"), 'export { b } from "./effect/dist/Effect.js";\n');
});

test("the bundler isolate gets no network or bindings, and its result is checked", async () => {
  let options;
  const createLoader = (reply) => ({ get: (_name, create) => {
    options = create();
    return { getEntrypoint: () => ({ fetch: async () => reply }) };
  } });
  const tools = new Map([["node_modules/esbuild-wasm/esbuild.wasm", new Uint8Array(4)], ["node_modules/esbuild-wasm/esm/browser.min.js", "api"]]);
  const run = (output) => runBundler({ loader: createLoader(Response.json(output)), tools, input: {} });
  const good = { files: { "assets/a.js": "1" }, chunks: { "assets/a.js": { entry: "", imports: [] } } };
  assert.deepEqual(await run(good), good);
  assert.deepEqual([options.globalOutbound, options.env, typeof options.limits.cpuMs], [null, {}, "number"]);
  await assert.rejects(run({ error: "No such module x" }), /No such module x/);
  for (const path of ["index.html", "assets/../a.js", "/assets/a.js"]) {await assert.rejects(run({ files: { [path]: "1" }, chunks: { [path]: {} } }), /invalid result/);}
  await assert.rejects(run({ files: {} }), /invalid result/);
});
