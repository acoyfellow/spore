import assert from "node:assert/strict";
import test from "node:test";
import { sealCommitImprint, verifyImprintSeal, askSealedImprint } from "../src/imprint.mjs";
import { CAPA_CATALOG, invokeCapaOperation, projectCapaPlan9Tree } from "../src/capa-fs.mjs";
import { IfcLattice, IFC_LABELS } from "../src/ifc-lattice.mjs";

const files = () => ({ "b/two.txt": "beta line\nshared word", "a/one.txt": "alpha line\nrefund policy here" });
const seal = () => sealCommitImprint({ boxName: "box", commitOid: "abc123", fileMap: files() });

test("seal is deterministic and order independent", async () => {
  const reordered = { "a/one.txt": "alpha line\nrefund policy here", "b/two.txt": "beta line\nshared word" };
  const first = await seal();
  const second = await sealCommitImprint({ boxName: "box", commitOid: "abc123", fileMap: new Map(Object.entries(reordered)) });
  assert.equal(first.sealHash, second.sealHash);
  assert.deepEqual(first.files.map((file) => file.path), ["a/one.txt", "b/two.txt"]);
  assert.equal(first.fileCount, 2);
  assert.equal(first.totalBytes, first.files.reduce((sum, file) => sum + file.bytes, 0));
});

test("seal changes with commit oid", async () => {
  const other = await sealCommitImprint({ boxName: "box", commitOid: "def", fileMap: files() });
  assert.notEqual(other.sealHash, (await seal()).sealHash);
});

test("path traversal and NUL rejected", async () => {
  for (const path of ["../etc/passwd", "a/../../x", "a/%2e%2e/x", "a\0b"]) {
    await assert.rejects(sealCommitImprint({ boxName: "b", commitOid: "o", fileMap: { [path]: "x" } }), RangeError);
  }
});

test("verify round trip and tamper detection", async () => {
  const sealed = await seal();
  assert.equal((await verifyImprintSeal(sealed, files())).ok, true);
  const modified = { ...files(), "a/one.txt": "changed" };
  assert.deepEqual((await verifyImprintSeal(sealed, modified)).driftedPaths, ["a/one.txt"]);
  const added = { ...files(), "c.txt": "new" };
  assert.deepEqual((await verifyImprintSeal(sealed, added)).driftedPaths, ["c.txt"]);
  const removed = { "a/one.txt": "alpha line\nrefund policy here" };
  assert.deepEqual((await verifyImprintSeal(sealed, removed)).driftedPaths, ["b/two.txt"]);
  const forged = { ...sealed, sealHash: "0".repeat(64) };
  assert.equal((await verifyImprintSeal(forged, files())).ok, false);
  assert.equal((await verifyImprintSeal(sealed, { "../x": "y" })).ok, false);
});

test("ask is grounded with citations and refuses fabrication", async () => {
  const sealed = await seal();
  const hit = askSealedImprint(sealed, "what is the refund policy?");
  assert.equal(hit.grounded, true);
  assert.equal(hit.citations[0].path, "a/one.txt");
  assert.equal(hit.citations[0].line, 2);
  const file = sealed.files.find((entry) => entry.path === "a/one.txt");
  assert.equal(hit.citations[0].fileSha256, file.sha256);
  const miss = askSealedImprint(sealed, "kubernetes quantum");
  assert.equal(miss.grounded, false);
  assert.deepEqual(miss.citations, []);
  assert.equal(askSealedImprint(sealed, "").grounded, false);
});

test("catalog is frozen with four services", () => {
  assert.deepEqual(Object.keys(CAPA_CATALOG).toSorted((a, b) => a.localeCompare(b)), ["github", "gitlab", "jira", "stripe"]);
  assert.ok(Object.isFrozen(CAPA_CATALOG));
  assert.equal(CAPA_CATALOG.stripe.mountPath, "/mnt/capa/stripe");
  assert.equal(CAPA_CATALOG.stripe.operations["charges.create"].mutating, true);
});

test("clean mutating call passes with evidence digest", async () => {
  const request = { service: "stripe", operation: "charges.create", params: { amount: 5, currency: "usd" }, lattice: new IfcLattice() };
  const out = await invokeCapaOperation(request);
  assert.equal(out.ok, true);
  assert.match(out.evidence.sha256, /^[0-9a-f]{64}$/);
  assert.equal(out.evidence.guestKeysExposed, 0);
  assert.equal(out.evidence.policy, "zero-key-host-binding");
  const again = await invokeCapaOperation(request);
  assert.equal(again.evidence.sha256, out.evidence.sha256);
  const other = await invokeCapaOperation({ ...request, params: { amount: 6, currency: "usd" } });
  assert.notEqual(other.evidence.sha256, out.evidence.sha256);
});

test("mutating blocked under taint, reads allowed", async () => {
  for (const label of [IFC_LABELS.UNTRUSTED_WEB, IFC_LABELS.SECRET_ENV]) {
    const lattice = new IfcLattice({ label });
    const blocked = await invokeCapaOperation({ service: "stripe", operation: "charges.create", params: { amount: 1, currency: "usd" }, lattice });
    assert.deepEqual(blocked, { ok: false, result: null, evidence: { verdict: "fail", reason: "IFC_TAINT_BLOCKED", tainted: true, guestKeysExposed: 0 } });
    const read = await invokeCapaOperation({ service: "stripe", operation: "customers.list", params: {}, lattice });
    assert.equal(read.ok, true);
  }
  const mail = new IfcLattice({ label: IFC_LABELS.UNTRUSTED_MAIL });
  assert.equal((await invokeCapaOperation({ service: "gitlab", operation: "mrs.comment", params: { project: "p", mrIid: 1, body: "x" }, lattice: mail })).ok, true);
});

test("unknown service, operation, prototype keys and missing params rejected", async () => {
  const lattice = new IfcLattice();
  const cases = [
    [{ service: "aws", operation: "x" }, "UNKNOWN_SERVICE"],
    [{ service: "__proto__", operation: "x" }, "UNKNOWN_SERVICE"],
    [{ service: "stripe", operation: "refunds.create" }, "UNKNOWN_OPERATION"],
    [{ service: "stripe", operation: "constructor" }, "UNKNOWN_OPERATION"],
    [{ service: "jira", operation: "issues.get", params: {} }, "MISSING_PARAMS"],
    [{ service: "jira", operation: "issues.get", params: { key: "" } }, "MISSING_PARAMS"],
  ];
  for (const [request, reason] of cases) {
    const out = await invokeCapaOperation({ ...request, lattice });
    assert.equal(out.ok, false);
    assert.equal(out.evidence.reason, reason);
    assert.equal(out.evidence.guestKeysExposed, 0);
  }
});

test("executor used and failure fails closed", async () => {
  const lattice = new IfcLattice();
  const ok = await invokeCapaOperation({ service: "jira", operation: "issues.get", params: { key: "A-1" }, lattice, executor: async () => ({ id: 1 }) });
  assert.deepEqual(ok.result, { id: 1 });
  const bad = await invokeCapaOperation({ service: "jira", operation: "issues.get", params: { key: "A-1" }, lattice, executor: async () => { throw new Error("boom"); } });
  assert.equal(bad.ok, false);
  assert.equal(bad.result, null);
});

test("plan9 tree is parseable and complete", () => {
  const tree = projectCapaPlan9Tree();
  assert.ok(tree.has("/mnt/capa/README"));
  const services = tree.get("/mnt/capa/services").trim().split("\n");
  assert.deepEqual(services.toSorted((a, b) => a.localeCompare(b)), ["github", "gitlab", "jira", "stripe"]);
  for (const service of services) {
    const schema = JSON.parse(tree.get(`/mnt/capa/${service}/schema.json`));
    assert.deepEqual(schema, JSON.parse(JSON.stringify(CAPA_CATALOG[service])));
    assert.ok(tree.has(`/mnt/capa/${service}/invoke`));
  }
});
