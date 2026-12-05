import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  EnvelopeStore,
  createEnvelope,
  deserializeEnvelope,
  enforceKernelReceipt,
  lockEnvelope,
  normalizeFilePath,
  observeKernelReceipt,
  serializeEnvelope,
} from "../src/envelope.mjs";

function durableSqlAdapter(db) {
  return {
    exec(query, ...bindings) {
      const statement = db.prepare(query);
      if (/^\s*select/i.test(query)) {return statement.all(...bindings)[Symbol.iterator]();}
      statement.run(...bindings);
      return [][Symbol.iterator]();
    },
  };
}

function honestReceipt(runId) {
  return {
    version: 2,
    armed: true,
    execs: [
      { pid: 10, comm: "sh", path: "/bin/sh" },
      { pid: 11, comm: "node", path: "/usr/bin/node" },
    ],
    files: [
      { pid: 11, syscall: "openat", path: "/workspace/package.json" },
      { pid: 11, syscall: "openat", path: `/tmp/build-${runId}.log` },
      { pid: 11, syscall: "openat", path: `/workspace/cache/3f2a9c1e-7b4d-4e8f-9a01-${runId.padStart(12, "0")}.json` },
    ],
    syscalls: { total: 40, unique: 5, top: [["read", 20]] },
    networkAttempts: [],
    payloadHeads: [],
  };
}

async function lockedFromHonestRuns() {
  let envelope = createEnvelope("build");
  for (const runId of ["111111", "222222", "333333"]) {
    envelope = observeKernelReceipt(envelope, honestReceipt(runId));
  }
  return lockEnvelope(envelope, { now: "2025-01-01T00:00:00.000Z" });
}

test("normalizeFilePath collapses dynamic paths and keeps sensitive ones explicit", () => {
  assert.equal(normalizeFilePath("/tmp/abc123.sock"), "/tmp/*");
  assert.equal(normalizeFilePath("/data/3f2a9c1e-7b4d-4e8f-9a01-0123456789ab.json"), "/data/*");
  assert.equal(normalizeFilePath("/workspace/package.json"), "/workspace/package.json");
  assert.equal(normalizeFilePath("/tmp/.dev.vars"), "/tmp/.dev.vars");
  assert.equal(normalizeFilePath("/home/u/.ssh/id_rsa"), "/home/u/.ssh/id_rsa");
});

test("observe merges receipts and increments sampleCount", () => {
  const first = observeKernelReceipt(createEnvelope("build"), honestReceipt("111111"));
  const second = observeKernelReceipt(first, honestReceipt("222222"));
  assert.equal(second.sampleCount, 2);
  assert.deepEqual(second.execs, ["/bin/sh", "/usr/bin/node"]);
  assert.deepEqual(second.files, ["/tmp/*", "/workspace/cache/*", "/workspace/package.json"]);
  assert.deepEqual(second.network, []);
});

test("lock produces frozen enforced envelope with deterministic fingerprint", async () => {
  const a = await lockedFromHonestRuns();
  const b = await lockedFromHonestRuns();
  assert.equal(a.mode, "enforced");
  assert.match(a.fingerprint, /^[0-9a-f]{64}$/);
  assert.equal(a.fingerprint, b.fingerprint);
  assert.ok(Object.isFrozen(a));
  assert.ok(Object.isFrozen(a.execs));
  await assert.rejects(lockEnvelope(createEnvelope("x"), { minSamples: 2 }));
});

test("observe mode always allows and records", () => {
  const receipt = { ...honestReceipt("1"), execs: [{ pid: 1, comm: "wget", path: "/usr/bin/wget" }] };
  const result = enforceKernelReceipt(createEnvelope("build"), receipt);
  assert.equal(result.allowed, true);
  assert.equal(result.mode, "observe");
  assert.deepEqual(result.violations, []);
  assert.ok(result.envelope.execs.includes("/usr/bin/wget"));
});

test("enforced envelope allows an honest run with fresh dynamic paths", async () => {
  const locked = await lockedFromHonestRuns();
  const result = enforceKernelReceipt(locked, honestReceipt("999999"));
  assert.equal(result.allowed, true);
  assert.equal(result.mode, "enforced");
  assert.deepEqual(result.violations, []);
});

test("enforced envelope blocks hidden wget exec", async () => {
  const locked = await lockedFromHonestRuns();
  const receipt = honestReceipt("444444");
  receipt.execs.push({ pid: 12, comm: "wget", path: "/usr/bin/wget" });
  const result = enforceKernelReceipt(locked, receipt);
  assert.equal(result.allowed, false);
  assert.deepEqual(result.violations, [{ kind: "exec", value: "/usr/bin/wget", reason: "exec_not_in_envelope" }]);
});

test("enforced envelope blocks extra sensitive file read even under a glob", async () => {
  const locked = await lockedFromHonestRuns();
  for (const path of ["/.dev.vars", "/tmp/.dev.vars"]) {
    const receipt = honestReceipt("555555");
    receipt.files.push({ pid: 11, syscall: "openat", path });
    const result = enforceKernelReceipt(locked, receipt);
    assert.equal(result.allowed, false);
    assert.deepEqual(result.violations, [{ kind: "file", value: path, reason: "sensitive_file_not_in_envelope" }]);
  }
});

test("enforced envelope blocks network attempt", async () => {
  const locked = await lockedFromHonestRuns();
  const receipt = honestReceipt("666666");
  receipt.networkAttempts.push({ pid: 11, op: "connect", family: "AF_INET", target: "203.0.113.9:443", ret: -101 });
  const result = enforceKernelReceipt(locked, receipt);
  assert.equal(result.allowed, false);
  assert.deepEqual(result.violations, [{ kind: "network", value: "203.0.113.9:443", reason: "network_not_in_envelope" }]);
});

test("serialize and deserialize round-trip preserves policy", async () => {
  const locked = await lockedFromHonestRuns();
  const restored = deserializeEnvelope(serializeEnvelope(locked));
  assert.deepEqual(restored, { ...locked });
  assert.throws(() => deserializeEnvelope('{"version":99}'));
});

test("in-memory EnvelopeStore load/save/list/reset", async () => {
  const store = new EnvelopeStore();
  assert.equal(store.load("build").sampleCount, 0);
  store.save("build", await lockedFromHonestRuns());
  assert.deepEqual(store.list(), ["build"]);
  assert.equal(store.load("build").mode, "enforced");
  store.reset("build");
  assert.deepEqual(store.list(), []);
  assert.equal(store.load("build").mode, "observe");
});

test("SQLite EnvelopeStore persists across store instances", async () => {
  const db = new DatabaseSync(":memory:");
  const locked = await lockedFromHonestRuns();
  new EnvelopeStore(durableSqlAdapter(db)).save("build", locked);
  new EnvelopeStore(durableSqlAdapter(db)).save("deploy", createEnvelope("deploy"));
  const reopened = new EnvelopeStore(durableSqlAdapter(db));
  assert.deepEqual(reopened.list(), ["build", "deploy"]);
  const restored = reopened.load("build");
  assert.equal(restored.fingerprint, locked.fingerprint);
  assert.equal(enforceKernelReceipt(restored, honestReceipt("777777")).allowed, true);
  const tampered = honestReceipt("888888");
  tampered.execs.push({ pid: 13, comm: "wget", path: "/usr/bin/wget" });
  assert.equal(enforceKernelReceipt(restored, tampered).allowed, false);
  reopened.reset("build");
  assert.deepEqual(reopened.list(), ["deploy"]);
  db.close();
});
