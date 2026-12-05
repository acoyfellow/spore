import test from "node:test";
import assert from "node:assert/strict";
import {
  IMPRINT_DO_PATH,
  loadImprintSeal,
  persistImprintSeal,
  sealCommitImprint,
  verifyCommitImprint,
} from "../src/imprint.mjs";
import { runAiVfsLab, invokeAiVfs } from "../src/ai-vfs.mjs";
import { runTrainDoLab } from "../src/spores/train-do.mjs";
import { HotSwapVfsRegistry } from "../src/vfs-registry.mjs";

function mockSpore({ failPut = false } = {}) {
  const files = new Map();
  const stub = {
    fetch: async (request) => {
      const key = new URL(request.url).pathname;
      if (request.method === "PUT") {
        if (failPut) {
          return new Response("boom", { status: 500 });
        }
        files.set(key, await request.text());
        return new Response("ok");
      }
      return files.has(key) ? new Response(files.get(key)) : new Response("missing", { status: 404 });
    },
  };
  return { files, binding: { idFromName: (name) => name, get: () => stub } };
}

const sampleSeal = () =>
  sealCommitImprint({ boxName: "b", commitOid: "abc", fileMap: { "a.txt": "hello\nworld", "b.txt": "x" } });

test("persist then load round-trips a verified seal", async () => {
  const { binding, files } = mockSpore();
  const env = { SPORE: binding };
  const seal = await sampleSeal();
  const saved = await persistImprintSeal(env, "b", seal);
  assert.equal(saved.ok, true);
  assert.equal(saved.path, IMPRINT_DO_PATH);
  assert.equal(saved.commitOid, "abc");
  assert.equal(files.size, 1);
  const loaded = await loadImprintSeal(env, "b");
  assert.equal(loaded.ok, true);
  assert.deepEqual(loaded.seal, seal);
  assert.equal(typeof loaded.savedAt, "number");
  assert.equal((await verifyCommitImprint(loaded.seal)).ok, true);
});

test("tampered, corrupt, and absent records fail closed", async () => {
  const { binding, files } = mockSpore();
  const env = { SPORE: binding };
  assert.equal(await loadImprintSeal(env, "b"), null);
  await persistImprintSeal(env, "b", await sampleSeal());
  const [key] = files.keys();
  const record = JSON.parse(files.get(key));

  const forgedHash = structuredClone(record);
  forgedHash.seal.files[0].sha256 = "0".repeat(64);
  files.set(key, JSON.stringify(forgedHash));
  assert.equal(await loadImprintSeal(env, "b"), null);

  const forgedCommit = structuredClone(record);
  forgedCommit.seal.commitOid = "evil";
  files.set(key, JSON.stringify(forgedCommit));
  assert.equal(await loadImprintSeal(env, "b"), null);

  const forgedLine = structuredClone(record);
  forgedLine.seal.lineIndex[0].fileSha256 = "f".repeat(64);
  files.set(key, JSON.stringify(forgedLine));
  assert.equal(await loadImprintSeal(env, "b"), null);

  files.set(key, "{not json");
  assert.equal(await loadImprintSeal(env, "b"), null);
  files.set(key, JSON.stringify({ savedAt: 1 }));
  assert.equal(await loadImprintSeal(env, "b"), null);

  files.set(key, JSON.stringify(record));
  assert.equal((await loadImprintSeal(env, "b")).ok, true);
});

test("missing SPORE or failed PUT fails closed", async () => {
  const seal = await sampleSeal();
  const noEnv = await persistImprintSeal({}, "b", seal);
  assert.equal(noEnv.ok, false);
  assert.equal(typeof noEnv.error, "string");
  assert.equal((await persistImprintSeal(null, "b", seal)).ok, false);
  assert.equal(await loadImprintSeal({}, "b"), null);
  const failed = await persistImprintSeal({ SPORE: mockSpore({ failPut: true }).binding }, "b", seal);
  assert.equal(failed.ok, false);
  assert.match(failed.error, /500/);
  const throwing = { SPORE: { idFromName: () => { throw new Error("dead"); }, get: () => null } };
  assert.equal((await persistImprintSeal(throwing, "b", seal)).error, "dead");
  assert.equal(await loadImprintSeal(throwing, "b"), null);
});

test("verifyCommitImprint rejects malformed seals", async () => {
  for (const bad of [null, {}, { files: [], lineIndex: [] }, { files: [{}], lineIndex: [], sealHash: "x", commitOid: "o" }]) {
    assert.equal((await verifyCommitImprint(bad)).ok, false);
  }
});

test("train-do hot swap changes /api/ai/vfs output", async () => {
  const vfsRegistry = new HotSwapVfsRegistry();
  const prompt = "leaked api key in public repo";
  const before = await runAiVfsLab({ prompt, vfsRegistry });
  assert.equal(before.activeModelSource, "bitproof-default");
  assert.equal("hotSwappedPrediction" in before, false);

  const trained = await runTrainDoLab({ vfsRegistry });
  const after = await runAiVfsLab({ prompt, vfsRegistry });
  assert.equal(after.activeModelSource, "train-do-hotswap");
  assert.equal(after.activeCertHash, trained.certHash);
  assert.equal(after.activeVfsVersion, trained.hotSwap.version);
  assert.equal(after.hotSwappedPrediction.label, 1);
  assert.equal(after.guardrail.blocked, true);
  assert.equal(after.guardrail.reason, "train-do-hotswap");
  assert.equal(after.guardrail.label, "BLOCKED_BY_HOTSWAP");
  assert.equal(after.guardrailBlocked, true);

  const benign = await invokeAiVfs({ prompt: "weekly backup completed successfully", vfsRegistry });
  assert.equal(benign.activeModelSource, "train-do-hotswap");
  assert.equal(benign.hotSwappedPrediction.label, 0);
  assert.notEqual(benign.guardrail.label, "BLOCKED_BY_HOTSWAP");
  assert.equal(benign.activeCertHash, trained.certHash);
});

test("retraining swaps the cert and version", async () => {
  const vfsRegistry = new HotSwapVfsRegistry();
  const first = await runTrainDoLab({ vfsRegistry, epochs: 1 });
  const second = await runTrainDoLab({
    vfsRegistry,
    epochs: 8,
    dataset: [
      { text: "alpha beta", label: 1 },
      { text: "gamma delta", label: 0 },
    ],
  });
  const out = await runAiVfsLab({ prompt: "alpha beta", vfsRegistry });
  assert.equal(out.activeCertHash, second.certHash);
  assert.notEqual(second.certHash, first.certHash);
  assert.equal(out.activeVfsVersion, 2);
});
