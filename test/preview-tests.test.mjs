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
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { get(id, build) {
    const code = build();
    seen.push(code);
    return { getEntrypoint: () => ({ async fetch() {
      for (const [name, value] of Object.entries(code.modules)) {
        const target = path.join(root, id, name);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, typeof value === "string" ? value : value.js);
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
test.skip("skipped", () => { throw new Error("never"); });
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
