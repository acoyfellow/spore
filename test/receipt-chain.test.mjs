import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  GENESIS_HASH,
  ReceiptChainStore,
  appendSignedReceipt,
  canonicalizeReceiptPayload,
  exportPrivateKeyJwk,
  exportPublicKeyJwk,
  generateSigningKeyPair,
  hashWorkspaceEntries,
  importSigningKeyPair,
  summarizeKernelReceipt,
  verifyReceiptChain,
} from "../src/receipt-chain.mjs";

const encoder = new TextEncoder();

function createDoSql(db = new DatabaseSync(":memory:")) {
  return {
    db,
    exec(query, ...params) {
      const stmt = db.prepare(query);
      if (stmt.columns().length === 0) {
        stmt.run(...params);
        return [][Symbol.iterator]();
      }
      return stmt.all(...params)[Symbol.iterator]();
    },
  };
}

const kernelFixture = {
  armed: true,
  version: 2,
  records: 42,
  dropped: 0,
  execs: [{ pid: 7, comm: "ls", path: "/bin/ls" }],
  files: [{ pid: 7, syscall: "openat", path: "/workspace/a.txt" }],
  payloadHeads: [],
  clones: 1,
  exits: 1,
  faults: 3,
  majorFaults: 0,
  syscalls: { total: 30, unique: 5, top: [["read", 10], ["write", 8]] },
  sockets: [],
  networkAttempts: [],
};

const steps = [
  { cmd: "echo hi > a.txt", exitCode: 0, before: [], after: [{ path: "/a.txt", bytes: encoder.encode("hi\n") }] },
  { cmd: "cat a.txt", exitCode: 0, before: [{ path: "/a.txt", bytes: encoder.encode("hi\n") }], after: [{ path: "/a.txt", bytes: encoder.encode("hi\n") }] },
  { cmd: "rm a.txt", exitCode: 1, before: [{ path: "/a.txt", bytes: encoder.encode("hi\n") }], after: [] },
];

async function buildChain(keyPair) {
  const chain = [];
  for (const [i, step] of steps.entries()) {
    chain.push(await appendSignedReceipt(chain, {
      ts: 1_700_000_000_000 + i,
      cmd: step.cmd,
      exitCode: step.exitCode,
      beforeEntries: step.before,
      afterEntries: step.after,
      kernelSummary: summarizeKernelReceipt(kernelFixture),
      wardenVerdict: { action: "ALLOW", blocked: false },
    }, keyPair.privateKey));
  }
  return chain;
}

async function setup() {
  const keyPair = await generateSigningKeyPair();
  const publicJwk = await exportPublicKeyJwk(keyPair);
  const chain = await buildChain(keyPair);
  return { keyPair, publicJwk, chain };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

test("hashWorkspaceEntries is order independent and content sensitive", async () => {
  const a = { path: "/a", bytes: encoder.encode("1") };
  const b = { path: "/b", bytes: encoder.encode("2") };
  const h1 = await hashWorkspaceEntries([a, b]);
  const h2 = await hashWorkspaceEntries([b, a]);
  assert.equal(h1, h2);
  assert.match(h1, /^[0-9a-f]{64}$/);
  assert.notEqual(h1, await hashWorkspaceEntries([a, { path: "/b", bytes: encoder.encode("3") }]));
  assert.notEqual(
    await hashWorkspaceEntries([{ path: "/ab", bytes: encoder.encode("c") }]),
    await hashWorkspaceEntries([{ path: "/a", bytes: encoder.encode("bc") }]),
  );
  assert.notEqual(await hashWorkspaceEntries([]), h1);
});

test("canonicalizeReceiptPayload sorts keys deeply", () => {
  const x = canonicalizeReceiptPayload({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: null } });
  const y = canonicalizeReceiptPayload({ a: { c: null, d: [3, { y: 2, z: 1 }] }, b: 1 });
  assert.equal(x, y);
  assert.equal(x, '{"a":{"c":null,"d":[3,{"y":2,"z":1}]},"b":1}');
});

test("valid 3-step chain verifies", async () => {
  const { publicJwk, chain } = await setup();
  assert.equal(chain.length, 3);
  assert.equal(chain[0].prevHash, GENESIS_HASH);
  assert.equal(chain[1].prevHash, chain[0].entryHash);
  assert.equal(chain[2].prevHash, chain[1].entryHash);
  assert.equal(chain[0].afterTreeHash, chain[1].beforeTreeHash);
  const result = await verifyReceiptChain(chain, publicJwk);
  assert.deepEqual(result, { ok: true, verifiedCount: 3, brokenAt: null, reason: null });
});

test("signing key round-trips through JWK import", async () => {
  const keyPair = await generateSigningKeyPair();
  const restored = await importSigningKeyPair(await exportPrivateKeyJwk(keyPair));
  const chain = await buildChain(restored);
  const result = await verifyReceiptChain(chain, await exportPublicKeyJwk(keyPair));
  assert.equal(result.ok, true);
});

test("wrong public key fails at index 0", async () => {
  const { chain } = await setup();
  const other = await exportPublicKeyJwk(await generateSigningKeyPair());
  const result = await verifyReceiptChain(chain, other);
  assert.equal(result.ok, false);
  assert.equal(result.brokenAt, 0);
  assert.match(result.reason, /signature/);
});

const tamperCases = [
  ["cmd", 1, (r) => { r.cmd = "curl evil.example"; }, /entryHash/],
  ["kernelSummary", 2, (r) => { r.kernelSummary.networkAttempts = [{ op: "connect" }]; }, /entryHash/],
  ["afterTreeHash", 0, (r) => { r.afterTreeHash = "f".repeat(64); }, /entryHash/],
  ["prevHash", 2, (r) => { r.prevHash = "a".repeat(64); }, /prevHash/],
  ["signature", 1, (r) => { r.signature = r.signature.replace(/^../, r.signature.startsWith("00") ? "11" : "00"); }, /signature/],
];

for (const [field, index, mutate, reason] of tamperCases) {
  test(`tampering ${field} breaks at index ${index}`, async () => {
    const { publicJwk, chain } = await setup();
    const tampered = clone(chain);
    mutate(tampered[index]);
    const result = await verifyReceiptChain(tampered, publicJwk);
    assert.equal(result.ok, false);
    assert.equal(result.brokenAt, index);
    assert.equal(result.verifiedCount, index);
    assert.match(result.reason, reason);
  });
}

test("recomputed entryHash with re-signature still breaks linkage downstream", async () => {
  const { keyPair, publicJwk, chain } = await setup();
  const forged = await appendSignedReceipt(chain.slice(0, 1), { ...chain[1], cmd: "forged" }, keyPair.privateKey);
  const tampered = [chain[0], forged, chain[2]];
  const result = await verifyReceiptChain(tampered, publicJwk);
  assert.equal(result.brokenAt, 2);
  assert.match(result.reason, /prevHash/);
});

test("re-ordering receipts fails at first swapped index", async () => {
  const { publicJwk, chain } = await setup();
  const result = await verifyReceiptChain([chain[0], chain[2], chain[1]], publicJwk);
  assert.equal(result.ok, false);
  assert.equal(result.brokenAt, 1);
});

test("re-ordering with rewritten indexes still fails on prevHash", async () => {
  const { publicJwk, chain } = await setup();
  const swapped = clone([chain[0], chain[2], chain[1]]);
  swapped[1].index = 1;
  swapped[2].index = 2;
  const result = await verifyReceiptChain(swapped, publicJwk);
  assert.equal(result.brokenAt, 1);
  assert.match(result.reason, /prevHash/);
});

test("dropping the first receipt fails at index 0", async () => {
  const { publicJwk, chain } = await setup();
  const result = await verifyReceiptChain(chain.slice(1), publicJwk);
  assert.equal(result.brokenAt, 0);
});

test("ReceiptChainStore persists keys and chain across instances", async () => {
  const sql = createDoSql();
  const store1 = new ReceiptChainStore(sql);
  for (const step of steps) {
    await store1.append({
      cmd: step.cmd,
      exitCode: step.exitCode,
      beforeEntries: step.before,
      afterEntries: step.after,
      kernelSummary: summarizeKernelReceipt(kernelFixture),
      wardenVerdict: { action: "ALLOW" },
    });
  }
  const bundle1 = await store1.exportBundle();
  assert.equal(bundle1.receipts.length, 3);
  assert.equal(bundle1.algorithm, "Ed25519");

  const store2 = new ReceiptChainStore(sql);
  assert.deepEqual(await store2.publicKey(), bundle1.publicKey);
  assert.deepEqual(store2.list(), bundle1.receipts);
  assert.deepEqual(await store2.verify(), { ok: true, verifiedCount: 3, brokenAt: null, reason: null });

  const fourth = await store2.append({ cmd: "true", exitCode: 0, beforeEntries: [], afterEntries: [] });
  assert.equal(fourth.index, 3);
  assert.equal(fourth.prevHash, bundle1.headHash);
  assert.equal((await store2.verify()).verifiedCount, 4);

  const bundle2 = await store2.exportBundle();
  const independent = await verifyReceiptChain(clone(bundle2.receipts), clone(bundle2.publicKey));
  assert.equal(independent.ok, true);

  const stored = JSON.parse(String(sql.db.prepare("SELECT receipt_json FROM receipt_chain WHERE idx = 1").get().receipt_json));
  stored.cmd = "tampered";
  sql.db.prepare("UPDATE receipt_chain SET receipt_json = ? WHERE idx = 1").run(JSON.stringify(stored));
  const afterTamper = await new ReceiptChainStore(sql).verify();
  assert.equal(afterTamper.ok, false);
  assert.equal(afterTamper.brokenAt, 1);
});

test("receipts signed at the same moment on a new box share one key", async () => {
  const db = new DatabaseSync(":memory:");
  const sql = { exec: (query, ...args) => {
    const statement = db.prepare(query);
    return /^\s*select/i.test(query) ? statement.all(...args) : (statement.run(...args), []);
  } };
  const stores = [new ReceiptChainStore(sql), new ReceiptChainStore(sql)];
  const signed = await Promise.all([0, 1, 2, 3].map((n) => stores[n % 2].signDetached({ n })));
  assert.equal(new Set(signed.map(({ publicKey }) => JSON.stringify(publicKey))).size, 1);
  const later = new ReceiptChainStore(sql);
  assert.deepEqual(await Promise.all(signed.map((item) => later.verifyDetached(item))), [true, true, true, true]);
});

test("a failed key load is tried again", async () => {
  const db = new DatabaseSync(":memory:");
  let broken = true;
  const store = new ReceiptChainStore({ exec: (query, ...args) => {
    if (broken && /^\s*insert/i.test(query)) {throw new Error("disk");}
    const statement = db.prepare(query);
    return /^\s*select/i.test(query) ? statement.all(...args) : (statement.run(...args), []);
  } });
  await assert.rejects(store.signDetached({}), /disk/);
  broken = false;
  assert.equal(await store.verifyDetached(await store.signDetached({})), true);
});
