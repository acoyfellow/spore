import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { listChecks, readCheckCommand } from "../src/preview-checks.mjs";
import { runChecks } from "../scripts/run-checks-in-spore.mjs";
import { servePreviewTest } from "../src/preview-tests.mjs";
import { ReceiptChainStore } from "../src/receipt-chain.mjs";
import { DatabaseSync } from "node:sqlite";

const encoder = new TextEncoder();
const toWorkspace = (files) => new Map(Object.entries(files).map(([name, text]) => [name, encoder.encode(text)]));
const { NODE_TEST_CONTEXT: _context, ...childEnv } = process.env;

function createFolder(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "spore-checks-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

const SCRIPTS = {
  "prints and passes": [`console.log("a %d", 1, { b: [2] }); console.error("warned"); process.stdout.write("raw\\n");`, 0],
  "exit code property": [`console.log("x"); process.exitCode = 3;`, 3],
  "exit stops output": [`console.log("x"); process.exit(2); console.log("never");`, 2],
  "exit inside try": [`try { console.log("x"); process.exit(4); } catch { console.log("caught"); process.exit(0); }`, 4],
  "exit uses the property": [`console.log("x"); process.exitCode = 5; process.exit();`, 5],
  "unawaited work": [`const sleep = (ms) => new Promise((done) => setTimeout(done, ms)); const main = async () => { await sleep(120); console.log("late"); await sleep(120); throw new Error("bad"); }; main().catch((error) => { console.log(error.message); process.exit(1); });`, 1],
  "cleared interval": [`let n = 0; const id = setInterval(() => { n += 1; console.log(n); if (n === 3) { clearInterval(id); process.exitCode = 6; } }, 70);`, 6],
  "awaited timer": [`await new Promise((done) => setTimeout(done, 60)); console.log("after"); await new Promise((done) => setTimeout(done, 5)); console.log("again");`, 0],
  "own exports and imports": [`import fs, { readFileSync } from "node:fs"; import * as all from "node:path"; export const a = 1; export function b() { return a + 1; } export default class C {} export { a as d }; let n = 0; export const bump = () => (n += 1); bump(); console.log(a, b(), new C().constructor.name, n, fs.readFileSync === readFileSync, all.basename("/x/y"), typeof all.default.join, this === undefined);`, 0],
  "own require and run": [`import { createRequire } from "node:module"; import "node:path"; const require = createRequire(import.meta.url); const run = 1; const load = 2; console.log(typeof require, run, load);`, 0],
  "main script guard": [`if (import.meta.url === "file://" + process.argv[1]) { console.log(process.argv.slice(2).join()); }`, 0],
};

test("only plain node commands on workspace files are checks", () => {
  const scripts = { good: "node ./scripts/a.mjs --max=2 x", suite: "node --test test/a.mjs", chain: "node scripts/a.mjs && rm x", env: "A=1 node scripts/a.mjs", missing: "node scripts/b.mjs", outside: "node scripts/../scripts/a.mjs", quoted: "node scripts/a.mjs '$(id)'", number: 1 };
  const workspace = toWorkspace({ "package.json": JSON.stringify({ scripts }), "scripts/a.mjs": "" });
  assert.deepEqual(listChecks(workspace), ["good"]);
  assert.deepEqual(readCheckCommand(workspace, "good"), { command: scripts.good, file: "scripts/a.mjs", args: ["--max=2", "x"] });
  assert.equal(readCheckCommand(workspace, "constructor").file, "");
  assert.deepEqual(listChecks(toWorkspace({ "package.json": "{" })), []);
  assert.deepEqual(listChecks(new Map()), []);
});

function createHost(t, files) {
  const root = createFolder(t);
  const db = new DatabaseSync(":memory:");
  const store = new ReceiptChainStore({ exec: (query, ...args) => {
    const statement = db.prepare(query);
    return /^\s*select/i.test(query) ? statement.all(...args) : (statement.run(...args), []);
  } });
  const loader = { get(id, build) {
    const code = build();
    for (const [name, value] of Object.entries(code.modules)) {
      const source = typeof value === "string" ? value : value.js;
      const target = path.join(root, id, source === undefined ? `${name}.mjs` : name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const literal = value.json ? JSON.stringify(value.json) : `new Uint8Array(${JSON.stringify([...new Uint8Array(value.data || 0)])}).buffer`;
      fs.writeFileSync(target, source === undefined ? `export default ${literal};` : source.replace(/"\.\/(repo-index\.json|repo\.bin)"/g, '"./$1.mjs"'));
    }
    return { getEntrypoint: () => ({ async fetch() {
      const run = spawnSync(process.execPath, ["--input-type=module", "-e", `import main from ${JSON.stringify(path.join(root, id, code.mainModule))}; const response = await main.fetch(); console.log(await response.text());`], { encoding: "utf8", env: childEnv });
      return new Response(run.stdout);
    } }) };
  } };
  return (url, init) => servePreviewTest({ env: { LOADER: loader }, request: new Request(url, init), workspace: toWorkspace(files), compatibilityDate: "2026-11-01", box: "box", worker: "v1", sign: (payload) => store.signDetached(payload) });
}

const FILES = {
  "package.json": JSON.stringify({ scripts: { good: "node scripts/good.mjs --deep", bad: "node scripts/bad.mjs", silent: "node scripts/silent.mjs", unloadable: "node scripts/unloadable.mjs", chain: "node scripts/good.mjs && true" } }),
  "scripts/good.mjs": `import { value } from "../src/value.mjs";\nconsole.log("value", value, process.argv.slice(2).join());\n`,
  "scripts/bad.mjs": `console.error("broken rule");\nprocess.exit(1);\n`,
  "scripts/silent.mjs": "export {};\n",
  "scripts/unloadable.mjs": `import "not-installed";\n`,
  "src/value.mjs": "export const value = 7;\n",
};

test("a check gets a signed receipt with its exit code and output hash", async (t) => {
  const fetchImpl = createHost(t, FILES);
  const [good, bad, silent, unloadable] = await runChecks("https://spore.test/", ["good", "bad", "silent", "unloadable"], { fetchImpl });
  assert.deepEqual([good.ok, good.output, good.receipt.exitCode, good.receipt.command, good.receipt.sourceCount], [true, "value 7 --deep\n", 0, "node scripts/good.mjs --deep", 2]);
  assert.equal(good.receipt.outputSha256, createHash("sha256").update(good.output).digest("hex"));
  assert.deepEqual([bad.ok, bad.receipt.ok, bad.receipt.exitCode, bad.output], [false, false, 1, "broken rule\n"]);
  assert.equal(silent.ok, false);
  assert.match(silent.receipt.error, /printed nothing/);
  assert.deepEqual([unloadable.ok, unloadable.receipt.exitCode], [false, null]);
  assert.match(unloadable.receipt.error, /not-installed/);
  assert.equal(new Set([good, bad, silent, unloadable].map(({ receipt }) => receipt.repoSha256)).size, 1);
  await assert.rejects(runChecks("https://spore.test", ["chain"], { fetchImpl }), /only run checks of the form/);
  await assert.rejects(runChecks("https://spore.test", ["nope"], { fetchImpl }), /No such script/);
  const tampered = async (url, init) => {
    const body = await (await fetchImpl(url, init)).json();
    return Response.json({ ...body, output: `${body.output}x` });
  };
  await assert.rejects(runChecks("https://spore.test", ["good"], { fetchImpl: tampered }), /does not match its receipt/);
});

test("scripts print and exit as they do in Node", async (t) => {
  const crash = (source) => [source, 1, "x\nUncaught TypeError: broken\n"];
  const cases = Object.entries({
    ...SCRIPTS,
    thrown: crash(`console.log("x"); throw new TypeError("broken");`),
    rejected: crash(`const main = async () => { throw new TypeError("broken"); }; console.log("x"); main();`),
    timer: crash(`console.log("x"); setTimeout(() => { throw new TypeError("broken"); }, 5);`),
  });
  const root = createFolder(t);
  const files = { "package.json": JSON.stringify({ scripts: Object.fromEntries(cases.map((_case, index) => [`s${index}`, `node s${index}.mjs --a b`])) }) };
  for (const [index, [, [source]]] of cases.entries()) {
    files[`s${index}.mjs`] = source;
    fs.writeFileSync(path.join(root, `s${index}.mjs`), source);
  }
  const runs = await runChecks("https://spore.test", cases.map((_case, index) => `s${index}`), { fetchImpl: createHost(t, files) });
  for (const [index, [name, [, exitCode, output]]] of cases.entries()) {
    const node = spawnSync("/bin/sh", ["-c", `"$0" "$1" --a b 2>&1`, process.execPath, path.join(root, `s${index}.mjs`)], { cwd: root, encoding: "utf8", env: childEnv });
    assert.deepEqual([name, runs[index].receipt.exitCode, runs[index].output], [name, node.status, output ?? node.stdout]);
    assert.equal(node.status, exitCode, name);
  }
});
