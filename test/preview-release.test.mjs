import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { runRelease } from "../scripts/run-release-in-spore.mjs";
import { verifyRelease } from "../scripts/verify-release-receipt.mjs";
import { readReleasePolicy } from "../src/preview-release.mjs";
import { servePreviewTest } from "../src/preview-tests.mjs";
import { ReceiptChainStore } from "../src/receipt-chain.mjs";

const encoder = new TextEncoder();
const results = (pass, fail) => [...Array.from({ length: pass }, (_value, index) => ({ name: `p${index}`, status: "pass" })), ...Array.from({ length: fail }, (_value, index) => ({ name: `f${index}`, status: "fail", error: "no" }))];

function createStore() {
  const db = new DatabaseSync(":memory:");
  return new ReceiptChainStore({ exec: (query, ...args) => {
    const statement = db.prepare(query);
    return /^\s*select/i.test(query) ? statement.all(...args) : (statement.run(...args), []);
  } });
}

async function createHost({ exceptions = { "test/b.test.mjs": { reason: "no child processes", pass: 2, fail: 1 } }, checks = ["guards", "specs"] } = {}) {
  const store = createStore();
  const outcomes = { "test/a.test.mjs": results(1, 0), "test/b.test.mjs": results(2, 1), "guards.mjs": { exitCode: 0, output: "ok\n" }, "specs.mjs": { exitCode: 0, output: "ok\n" } };
  const host = { store, outcomes, worker: "v1", box: "spore", files: {
    "package.json": JSON.stringify({ scripts: { guards: "node guards.mjs", specs: "node specs.mjs", extra: "node specs.mjs" } }),
    "spore-release.json": JSON.stringify({ schema: "spore.release-policy.v1", publicKey: await store.publicKey(), checks, exceptions }),
    ...Object.fromEntries(Object.keys(outcomes).map((name) => [name, "export {};\n"])),
  } };
  host.workspace = () => new Map(Object.entries(host.files).map(([name, text]) => [name, encoder.encode(text)]));
  host.fetch = (url, init) => {
    const request = new Request(url, init);
    const { searchParams } = new URL(url);
    const target = searchParams.get("file") || `${searchParams.get("check")}.mjs`;
    const LOADER = { get: () => ({ getEntrypoint: () => ({ fetch: async () => Response.json({ outcome: outcomes[target], needs: [] }) }) }) };
    return servePreviewTest({ env: { LOADER }, request, workspace: host.workspace(), compatibilityDate: "2026-11-01", box: host.box, worker: host.worker, sign: (payload) => store.signDetached(payload), verify: (items) => Promise.all(items.map((item) => store.verifyDetached(item))) });
  };
  host.run = () => runRelease("https://spore.test/", { fetchImpl: host.fetch });
  host.submit = async (receipts, checkReceipts) => {
    const response = await host.fetch("https://spore.test/__spore/test?release", { method: "POST", body: JSON.stringify({ receipts, checks: checkReceipts }) });
    return { status: response.status, body: await response.json() };
  };
  host.verify = (result, changes = {}) => verifyRelease({ release: result.release, sources: result.sources, files: host.workspace(), worker: "v1", ...changes });
  return host;
}

test("a release passes with accepted exceptions and is verified against a checkout", async () => {
  const host = await createHost();
  const result = await host.run();
  const { receipt } = result.release;
  assert.deepEqual([receipt.ok, receipt.blockers, receipt.exceptionsUsed, receipt.exceptionsUnused, Object.keys(receipt.checks)], [true, [], ["test/b.test.mjs"], [], ["guards", "specs"]]);
  assert.deepEqual([receipt.suite.files, receipt.suite.filesOk, receipt.suite.failedFiles], [2, 1, ["test/b.test.mjs"]]);
  assert.deepEqual(await host.verify(result), { ok: true, receiptSha256: result.release.receiptSha256, files: 6, exceptions: 1 });
  const refused = async (changes, reason) => {
    const verdict = await host.verify(result, changes);
    assert.equal(verdict.ok, false);
    assert.match(verdict.error, reason);
  };
  await refused({ worker: "v2" }, /another Spore version/);
  await refused({ worker: undefined }, /another Spore version/);
  await refused({ box: "other" }, /not a release receipt for other/);
  await refused({ sources: `${result.sources}x` }, /other code/);
  await refused({ sources: undefined }, /not a release receipt file/);
  await refused({ release: { ...result.release, receipt: { ...receipt, worker: "v2" } }, worker: "v2" }, /signature/);
  await refused({ release: await createStore().signDetached(receipt) }, /signature/);
  await refused({ release: result.checks[0] }, /not a release receipt/);
  await refused({ files: host.workspace().set("test/a.test.mjs", encoder.encode("changed")) }, /a\.test\.mjs is not the file Spore tested/);
  await refused({ files: host.workspace().set("new.mjs", encoder.encode("")) }, /new\.mjs is not the file Spore tested/);
  const fewer = host.workspace();
  fewer.delete("specs.mjs");
  await refused({ files: fewer }, /specs\.mjs, which is not in this checkout/);
});

test("new failures, worse exceptions and failed checks block a release", async () => {
  const cases = [
    [{ "test/a.test.mjs": results(0, 1) }, ["test/a.test.mjs failed"]],
    [{ "test/a.test.mjs": [] }, ["test/a.test.mjs failed"]],
    [{ "test/b.test.mjs": results(1, 1) }, ["test/b.test.mjs got worse: 1 passed and 1 failed, but its exception allows 2 and 1"]],
    [{ "test/b.test.mjs": results(2, 2) }, ["test/b.test.mjs got worse: 2 passed and 2 failed, but its exception allows 2 and 1"]],
    [{ "guards.mjs": { exitCode: 1, output: "bad\n" } }, ["guards failed"]],
    [{ "guards.mjs": { exitCode: 0, output: "" } }, ["guards failed"]],
  ];
  for (const [changes, blockers] of cases) {
    const host = await createHost();
    Object.assign(host.outcomes, changes);
    const result = await host.run();
    assert.deepEqual([result.release.ok, result.release.receipt.blockers], [false, blockers]);
    assert.match((await host.verify(result)).error, /The release is blocked/);
  }
  const fixed = await createHost();
  fixed.outcomes["test/b.test.mjs"] = results(3, 0);
  assert.deepEqual((await fixed.run()).release.receipt.exceptionsUnused, ["test/b.test.mjs"]);
});

test("a release needs one current receipt for every required check and test file", async () => {
  const host = await createHost();
  const { runs, checks: [guards, specs] } = await host.run();
  const { "test/a.test.mjs": a, "test/b.test.mjs": b } = runs;
  const extra = await (await host.fetch("https://spore.test/__spore/test?check=extra", { method: "POST" })).json();
  const refused = async (receipts, checks, reason, names, status = 422) => {
    const { status: actual, body } = await host.submit(receipts, checks);
    assert.deepEqual([actual, body.receipt, body.checks || body.files], [status, undefined, names]);
    assert.match(body.error, reason);
  };
  await refused([a, b], [guards], /have no receipt/, ["specs"]);
  await refused([a, b], [guards, guards, specs], /more than one/, ["guards"]);
  await refused([a, b], [guards, specs, extra], /not required/, ["extra"]);
  await refused([a, b], [{ ...guards, receipt: { ...guards.receipt, durationMs: 1 } }, specs], /not signed/, ["guards"]);
  await refused([a, b], [await host.store.signDetached({ ...a.receipt, check: "guards" }), specs], /other code/, ["guards"]);
  await refused([a], [guards, specs], /have no receipt/, ["test/b.test.mjs"]);
  await refused([a, b], undefined, /Send \{ receipts/, undefined, 400);
  host.files["specs.mjs"] = "export const changed = 1;\n";
  await refused([a, b], [guards, specs], /other code/, ["test/a.test.mjs", "test/b.test.mjs"]);
});

test("a release policy must be complete", async () => {
  const good = { schema: "spore.release-policy.v1", checks: ["guards"], exceptions: { "a.test.mjs": { reason: "why", pass: 0, fail: 0 } } };
  const read = (policy) => readReleasePolicy(new Map([["spore-release.json", typeof policy === "string" ? policy : JSON.stringify(policy)]]));
  assert.deepEqual((await read(good)).policy, good);
  await assert.rejects(readReleasePolicy(new Map()), /has no spore-release\.json/);
  await assert.rejects(read("{"), /not valid JSON/);
  for (const bad of ["null", { ...good, schema: "x" }, { ...good, checks: [] }, { ...good, checks: ["a", "a"] }, { ...good, exceptions: [] }, { ...good, exceptions: { a: { reason: " ", pass: 0, fail: 0 } } }, { ...good, exceptions: { a: { reason: "why", pass: 0 } } }]) {
    await assert.rejects(read(bad), /needs schema/);
  }
  const root = path.resolve(import.meta.dirname, "..");
  const { policy } = await read(readFileSync(path.join(root, "spore-release.json"), "utf8"));
  for (const file of Object.keys(policy.exceptions)) {assert.ok(readFileSync(path.join(root, file)).length > 0, file);}
});
