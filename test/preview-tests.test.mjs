import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { sha256Hex } from "../src/preview-prebuilt.mjs";
import { NODE_TEST_RUNTIME, listTestFiles, servePreviewTest } from "../src/preview-tests.mjs";
import { ReceiptChainStore, verifyDetachedReceipt } from "../src/receipt-chain.mjs";

function createStore() {
  const db = new DatabaseSync(":memory:");
  return new ReceiptChainStore({ exec: (query, ...args) => {
    const statement = db.prepare(query);
    return /^\s*select/i.test(query) ? statement.all(...args) : (statement.run(...args), []);
  } });
}

function createLoader(t, seen = []) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "spore-preview-tests-"));
  const cwd = process.cwd.bind(process);
  t.after(() => {
    process.cwd = cwd;
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { get(id, build) {
    const code = build();
    seen.push(code);
    return { getEntrypoint: () => ({ async fetch() {
      for (const [name, value] of Object.entries(code.modules)) {
        const isSource = typeof value === "string" || typeof value.js === "string";
        const target = path.join(root, id, isSource ? name : `${name}.mjs`);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        const literal = value.json ? JSON.stringify(value.json) : `new Uint8Array(${JSON.stringify([...new Uint8Array(value.data || 0)])}).buffer`;
        const source = isSource ? String(value.js ?? value).replace(/"\.\/(repo-index\.json|repo\.bin)"/g, '"./$1.mjs"') : `export default ${literal};`;
        fs.writeFileSync(target, source);
      }
      const main = await import(pathToFileURL(path.join(root, id, code.mainModule)));
      return main.default.fetch();
    } }) };
  } };
}

async function runFile(t, files, { file = "test/a.test.mjs", method = "POST", loader = createLoader(t), store = createStore() } = {}) {
  const encode = new TextEncoder();
  const response = await servePreviewTest({
    env: { LOADER: loader },
    request: new Request(`https://spore.test/__spore/test${file === null ? "" : `?file=${encodeURIComponent(file)}`}`, { method }),
    workspace: new Map(Object.entries(files).map(([name, text]) => [name, encode.encode(text)])),
    compatibilityDate: "2026-11-01",
    box: "box",
    worker: "v1",
    sign: (payload) => store.signDetached(payload),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

test("only test files outside node_modules are listed", async (t) => {
  const files = { "test/a.test.mjs": "", "b.test.ts": "", "specs/c.spec.mjs": "", "node_modules/x/d.test.js": "", "src/e.mjs": "" };
  assert.deepEqual(listTestFiles(new Map(Object.entries(files))), ["b.test.ts", "test/a.test.mjs"]);
  assert.deepEqual((await runFile(t, files, { file: null, method: "GET" })).body.files, ["b.test.ts", "test/a.test.mjs"]);
  assert.equal((await runFile(t, files, { method: "GET" })).status, 405);
  for (const file of ["src/e.mjs", "../secret.test.mjs", null]) {assert.equal((await runFile(t, files, { file })).status, 404);}
});

test("a passing file gets a signed receipt over its exact sources", async (t) => {
  const seen = [];
  const store = createStore();
  const files = { "src/add.ts": "export const add = (a: number, b: number): number => a + b;\n", "src/unused.mjs": "export {};", "test/a.test.mjs": `import test from "node:test";\nimport assert from "node:assert/strict";\nimport { add } from "../src/add.ts";\ntest("adds", () => assert.equal(add(1, 2), 3));\n` };
  const { status, body } = await runFile(t, files, { loader: createLoader(t, seen), store });
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.deepEqual([body.receipt.tests, body.receipt.pass, body.receipt.fail], [1, 1, 0]);
  assert.deepEqual([seen[0].globalOutbound, seen[0].env], [null, {}]);
  const expected = await Promise.all(["src/add.ts", "test/a.test.mjs"].map(async (name) => `${await sha256Hex(new TextEncoder().encode(files[name]))}  ${name}\n`));
  assert.equal(body.sources, expected.join(""));
  assert.equal(body.receipt.sourcesSha256, await sha256Hex(new TextEncoder().encode(body.sources)));
  const publicKey = await store.publicKey();
  assert.equal(await verifyDetachedReceipt(body, publicKey), true);
  assert.equal(await verifyDetachedReceipt({ ...body, receipt: { ...body.receipt, fail: 1 } }, publicKey), false);
  assert.equal(await verifyDetachedReceipt(body, await createStore().publicKey()), false);
});

test("failures, crashes, empty files and malformed results never report success", async (t) => {
  const failing = await runFile(t, { "test/a.test.mjs": `import test from "node:test";\ntest("no", () => { throw new Error("boom"); });\n` });
  assert.deepEqual([failing.body.ok, failing.body.receipt.fail, failing.body.results[0].error], [false, 1, "boom"]);
  const crash = await runFile(t, { "test/a.test.mjs": `throw new Error("top level");\n` });
  assert.equal(crash.body.ok, false);
  assert.match(crash.body.receipt.error, /top level/);
  assert.match((await runFile(t, { "test/a.test.mjs": "export {};" })).body.receipt.error, /registered no tests/);
  assert.equal((await runFile(t, { "test/a.test.mjs": "import 'missing-package';" })).status, 422);
  const loader = { get: () => ({ getEntrypoint: () => ({ fetch: async () => Response.json([{ name: "x", status: "great" }]) }) }) };
  assert.match((await runFile(t, { "test/a.test.mjs": "export {};" }, { loader })).body.receipt.error, /invalid result/);
});

test("the node:test runtime keeps suites, hooks, subtests, skip, todo and timeouts", async (t) => {
  const source = `import { describe, it, test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
const log = [];
describe("outer", () => {
  before(() => log.push("before"));
  beforeEach(() => log.push("each"));
  afterEach(() => log.push("done"));
  it("one", () => log.push("one"));
  describe("inner", () => { it("two", async () => { log.push("two"); }); });
});
test("order", () => assert.deepEqual(log, ["before", "each", "one", "done", "each", "two", "done"]));
test("parent", async (t) => { await t.test("child", () => { throw new Error("child broke"); }); });
test("skipped", (t) => t.skip("not here"));
test("todo", { todo: true }, () => { throw new Error("later"); });
test("slow", { timeout: 5 }, () => new Promise(() => {}));
test("callback", (_t, done) => done());
describe("broken", () => { before(() => { throw new Error("setup"); }); it("blocked", () => {}); });
describe("crashed", () => { throw new Error("suite"); });
`;
  const { body } = await runFile(t, { "test/a.test.mjs": source });
  assert.deepEqual(Object.fromEntries(body.results.map(({ name, status }) => [name, status])), {
    "outer > one": "pass", "outer > inner > two": "pass", order: "pass", "parent > child": "fail", parent: "fail",
    skipped: "skip", todo: "todo", slow: "fail", callback: "fail", "broken > blocked": "fail", crashed: "fail",
  });
  assert.equal(body.receipt.fail, 6);
  assert.ok(NODE_TEST_RUNTIME.length < 10_000);
});

test("tests read the original repo files and the receipt covers them", async (t) => {
  const source = `import test from "node:test";
import assert from "node:assert/strict";
import fs, { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { value } from "../src/lib.ts";
const root = path.resolve(import.meta.dirname, "..");
test("original text", async () => {
  assert.equal(value, 1);
  const text = "export const value: number = 1;\\n";
  assert.equal(readFileSync(new URL("../src/lib.ts", import.meta.url), "utf8"), text);
  assert.equal(readFileSync(path.join(root, "src/lib.ts")).toString(), text);
  assert.equal(readFileSync(path.resolve("src/lib.ts"), { encoding: "utf8" }), text);
  assert.equal(readFileSync("/bundle/src/lib.ts", "utf8"), text);
  assert.equal(await readFile("src/lib.ts", "utf8"), text);
  assert.equal(import.meta.filename, "/repo/test/a.test.mjs");
});
test("listing and stats", () => {
  assert.deepEqual(fs.readdirSync(root), ["README.md", "src", "test"]);
  assert.deepEqual(fs.readdirSync(root, { recursive: true }), ["README.md", "src", "src/lib.ts", "test", "test/a.test.mjs"]);
  assert.equal(fs.readdirSync(root, { withFileTypes: true })[1].isDirectory(), true);
  assert.deepEqual([fs.statSync("README.md").size, fs.statSync("src").isDirectory()], [2, true]);
  assert.deepEqual([existsSync("src"), existsSync("README.md"), existsSync("nope")], [true, true, false]);
  assert.throws(() => readFileSync("nope"), { code: "ENOENT" });
  assert.throws(() => readFileSync("src"), { code: "EISDIR" });
  assert.throws(() => readFileSync("README.md/x"), { code: "ENOTDIR" });
});
test("unsupported access is loud", async () => {
  assert.throws(() => fs.writeFileSync("README.md", "x"), { code: "EROFS" });
  assert.throws(() => fs.renameSync("/tmp/a", path.join(root, "b")), { code: "EROFS" });
  assert.throws(() => fs.openSync("README.md"), { code: "EROFS" });
  await assert.rejects(fs.promises.rm("README.md"), { code: "EROFS" });
  assert.throws(() => existsSync("node_modules/x"), /not available/);
  assert.throws(() => existsSync(".git"), /not available/);
});
test("scratch files still work", () => {
  const folder = fs.mkdtempSync("/tmp/spore-shim-");
  fs.writeFileSync(folder + "/a", "scratch");
  assert.equal(readFileSync(folder + "/a", "utf8"), "scratch");
  fs.rmSync(folder, { recursive: true });
});
`;
  const files = { "README.md": "hi", "src/lib.ts": "export const value: number = 1;\n", "test/a.test.mjs": source };
  const { body } = await runFile(t, files);
  assert.deepEqual(body.results.filter(({ status }) => status !== "pass"), []);
  assert.equal(body.ok, true);
  assert.equal(body.receipt.repoCount, 3);
  const lines = await Promise.all(Object.keys(files).sort((a, b) => (a < b ? -1 : 1)).map(async (name) => `${await sha256Hex(new TextEncoder().encode(files[name]))}  ${name}\n`));
  assert.equal(body.receipt.repoSha256, await sha256Hex(new TextEncoder().encode(lines.join(""))));
  const changed = await runFile(t, { ...files, "README.md": "yo" });
  assert.equal(changed.body.receipt.sourcesSha256, body.receipt.sourcesSha256);
  assert.notEqual(changed.body.receipt.repoSha256, body.receipt.repoSha256);
});
