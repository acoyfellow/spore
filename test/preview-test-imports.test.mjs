import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { sha256Hex } from "../src/preview-prebuilt.mjs";
import { MAX_IMPORT_ROUNDS } from "../src/preview-test-imports.mjs";
import { runPreviewTestFile } from "../src/preview-tests.mjs";

const encoder = new TextEncoder();
const HEADER = `import test from "node:test";\nimport assert from "node:assert/strict";\n`;

function createLoader(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "spore-imports-")));
  const cwd = process.cwd.bind(process);
  t.after(() => {
    process.cwd = cwd;
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { get(id, build) {
    const code = build();
    for (const [name, value] of Object.entries(code.modules)) {
      const target = path.join(root, id, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, value.js ?? value);
    }
    return { getEntrypoint: () => ({ fetch: async () => (await import(pathToFileURL(path.join(root, id, code.mainModule)))).default.fetch() }) };
  } };
}

async function run(t, files, loader = createLoader(t)) {
  const { outcome, ...rest } = await runPreviewTestFile({ loader, workspace: new Map(Object.entries(files).map(([name, text]) => [name, encoder.encode(text)])), file: "test/a.test.mjs", compatibilityDate: "2026-11-01" });
  return { ...rest, results: outcome };
}

function runInNode(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "spore-imports-node-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
  return spawnSync(process.execPath, ["--test", "test/a.test.mjs"], { cwd: root, encoding: "utf8", env });
}

const SHARED = {
  "src/shared.mjs": "export const seen = [];\n",
  "src/counter.mjs": `import { seen } from "./shared.mjs";\nseen.push(import.meta.url.split("/").pop());\nlet count = 0;\nexport const next = () => (count += 1);\nexport { seen };\n`,
  "src/typed.ts": "export const twice = (n: number): number => n * 2;\n",
};
const BEHAVIOUR = {
  ...SHARED,
  "test/a.test.mjs": `${HEADER}import { next } from "../src/counter.mjs";
import path from "node:path";
import { pathToFileURL } from "node:url";
const inner = "data:text/javascript;base64," + btoa("export const word = 'caf\\u00c3\\u00a9';");
test("data URLs run, nest and are cached", async () => {
  const outer = "data:text/javascript," + encodeURIComponent('import { word } from "' + inner + '"; import { basename } from "node:path"; export const text = word + basename("/a/b"); export const box = {}; export const own = import.meta.url;');
  const first = await import(outer);
  assert.equal(first.text, "caf\\u00e9b");
  assert.equal(first.own, outer);
  assert.equal((await import(outer)).box, first.box);
});
test("a query gives a fresh copy that shares its imports", async () => {
  next();
  for (const tag of [1, 2]) {
    const fresh = await import(\`../src/counter.mjs?fresh=\${tag}\`);
    assert.equal(fresh.next(), 1);
    assert.equal(fresh.seen.at(-1), "counter.mjs?fresh=" + tag);
  }
  assert.equal((await import("../src/counter.mjs?fresh=2")).next(), 2);
  assert.equal(next(), 2);
});
test("file URLs of repo files give the same module", async () => {
  const same = await import(new URL("../src/counter.mjs", import.meta.url));
  assert.equal(same.next(), 3);
  assert.equal((await import(pathToFileURL(path.resolve("src/typed.ts")).href)).twice(4), 8);
});
test("broken and missing modules reject", async () => {
  await assert.rejects(import("data:text/javascript," + encodeURIComponent("export const = ;import {")), SyntaxError);
  await assert.rejects(import("data:text/plain,hello"));
  await assert.rejects(import("data:text/javascript," + encodeURIComponent('import "../src/shared.mjs"')));
  await assert.rejects(import(\`../src/nope.mjs?x=\${1}\`));
  await assert.rejects(import(new URL("../src/nope.mjs", import.meta.url)), { code: "ERR_MODULE_NOT_FOUND" });
});
`,
};

test("code generated during a test imports as it does in Node", async (t) => {
  const { results, summary, sources } = await run(t, BEHAVIOUR);
  assert.deepEqual(results.filter(({ status }) => status !== "pass"), []);
  assert.deepEqual([summary.ok, summary.pass], [true, 4]);
  assert.ok(summary.rounds > 1 && summary.rounds <= MAX_IMPORT_ROUNDS);
  assert.match(sources, new RegExp(`${await sha256Hex(encoder.encode("export const word = 'caf\u00e9';"))}  __spore_generated__/`));
  const node = runInNode(t, BEHAVIOUR);
  assert.equal(node.status, 0, node.stdout);
});

test("a file that never settles fails, even when it catches the error", async (t) => {
  const { summary } = await run(t, { "test/a.test.mjs": `${HEADER}test("a", async () => {\n  await import("data:text/javascript,export default " + Math.random()).catch(() => {});\n});\n` });
  assert.deepEqual([summary.ok, summary.pass, summary.rounds], [false, 1, MAX_IMPORT_ROUNDS]);
  assert.match(summary.error, /still imported new generated code/);
});

test("a syntax error only the engine finds rejects that one import", async (t) => {
  const loader = createLoader(t);
  let broken = 0;
  const strict = { get(id, build) {
    const key = Object.keys(build().modules).find((name) => name.startsWith("__spore_generated__/"));
    if (!key) {return loader.get(id, build);}
    broken += 1;
    return { getEntrypoint: () => ({ fetch: () => Promise.reject(new Error(`Failed to start Worker:\nUncaught SyntaxError: Unexpected token '='\n  at ${key}:1:13`)) }) };
  } };
  const { results, summary } = await run(t, { "test/a.test.mjs": `${HEADER}test("bad", () => assert.rejects(import("data:text/javascript,export const = 1"), { name: "SyntaxError", message: "Unexpected token '='" }));\n` }, strict);
  assert.deepEqual(results, [{ name: "bad", status: "pass" }]);
  assert.deepEqual([broken, summary.ok, summary.rounds, summary.generatedModules], [1, true, 3, 0]);
});

test("unsupported imports say why", async (t) => {
  const files = { "test/a.test.mjs": `${HEADER}test("written file", () => import("file:///tmp/made.mjs"));\ntest("options", () => import(new URL("./a.test.mjs", import.meta.url), { with: {} }));\n` };
  const { results, summary } = await run(t, files);
  assert.equal(summary.rounds, undefined);
  assert.match(results[0].error, /files written during a test/);
  assert.match(results[1].error, /Import options/);
  const loading = await run(t, { "test/a.test.mjs": `${HEADER}const { a } = await import("data:text/javascript,export const a = 1");\ntest("a", () => assert.equal(a, 1));\n` });
  assert.match(loading.summary.error, /inside a test, not while/);
});

test("the Date mock matches Node and is restored", async (t) => {
  const files = { "test/a.test.mjs": `${HEADER}const before = Date;
test("mocked", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-01-02T03:04:05Z") });
  assert.equal(new Date().toISOString(), "2026-01-02T03:04:05.000Z");
  assert.equal(Date.now(), Date.UTC(2026, 0, 2, 3, 4, 5));
  assert.equal(new Date(0).getTime(), 0);
  assert.ok(new Date() instanceof Date);
  assert.equal(typeof Date(), "string");
  assert.throws(() => t.mock.timers.enable({ apis: ["Date"] }));
  t.mock.timers.reset();
  assert.equal(Date, before);
  t.mock.timers.enable({ apis: ["Date"] });
  assert.equal(Date.now(), 0);
});
test("restored", () => assert.equal(Date, before));
` };
  const { results } = await run(t, files);
  assert.deepEqual(results.map(({ status, error }) => error || status), ["pass", "pass"]);
  const node = runInNode(t, files);
  assert.equal(node.status, 0, node.stdout);
});
