import assert from "node:assert/strict";
import test from "node:test";
import { sealCommitImprint, verifyImprintSeal, askSealedImprint, verifyCommitImprint } from "../src/imprint.mjs";
import { HotSwapVfsRegistry } from "../src/vfs-registry.mjs";
import { runTrainDoLab } from "../src/spores/train-do.mjs";
import { runAiVfsLab } from "../src/ai-vfs.mjs";

function mockSpore() {
  const files = new Map();
  const binding = {
    idFromName(name) {
      return name;
    },
    get(id) {
      return {
        async fetch(req) {
          const url = new URL(req.url);
          const key = `${id}:${url.pathname}`;
          if (req.method === "PUT") {
            files.set(key, await req.text());
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }
          if (req.method === "GET") {
            if (!files.has(key)) {return new Response("not found", { status: 404 });}
            return new Response(files.get(key), { status: 200 });
          }
          return new Response("method", { status: 405 });
        },
      };
    },
  };
  return { binding, files };
}

test("imprint normalizes dotted paths, counts empty file lines as 0, and sorts files and driftedPaths", async () => {
  const sealed = await sealCommitImprint({
    boxName: "box",
    commitOid: "sort1",
    fileMap: {
      "./z/last.txt": "",
      "/a//./one.txt": "alpha\nbeta",
      "m/mid.txt": new TextEncoder().encode("gamma"),
    },
  });
  assert.deepEqual(sealed.files.map((f) => f.path), ["a/one.txt", "m/mid.txt", "z/last.txt"]);
  assert.equal(sealed.files[0].lines, 2);
  assert.equal(sealed.files[2].lines, 0);
  await assert.rejects(sealCommitImprint({ boxName: "box", commitOid: "o", fileMap: { "./.": "x" } }), RangeError);
  const drift = await verifyImprintSeal(sealed, { "z.txt": "1", "a/one.txt": "changed", "m.txt": "2" });
  assert.equal(drift.ok, false);
  assert.deepEqual(drift.driftedPaths, ["a/one.txt", "m.txt", "m/mid.txt", "z.txt", "z/last.txt"]);
  const forged = await verifyImprintSeal(
    { ...sealed, sealHash: "0".repeat(64) },
    { "a/one.txt": "alpha\nbeta", "m/mid.txt": "gamma", "z/last.txt": "" },
  );
  assert.deepEqual(forged.driftedPaths, ["<seal>"]);
});

test("imprint ask tie-breaks citations by path then line number", async () => {
  const sealed = await sealCommitImprint({
    boxName: "box",
    commitOid: "tie1",
    fileMap: {
      "z.txt": "token alpha",
      "a.txt": "token beta\ntoken gamma",
      "m.txt": "token delta",
    },
  });
  const hit = askSealedImprint(sealed, "token");
  assert.equal(hit.grounded, true);
  assert.deepEqual(
    hit.citations.map((c) => `${c.path}:${c.line}`),
    ["a.txt:1", "a.txt:2", "m.txt:1", "z.txt:1"],
  );
});

test("verifyCommitImprint enforces every structural and hash invariant fail-closed", async () => {
  const valid = await sealCommitImprint({
    boxName: "box",
    commitOid: "abc123",
    fileMap: { "a/one.txt": "alpha line\nrefund policy here", "b/two.txt": "beta line" },
  });
  assert.equal((await verifyCommitImprint(valid)).ok, true);
  const sha = valid.files[0].sha256;
  const path = valid.files[0].path;
  for (const candidate of [
    null,
    "str",
    { ...valid, files: "bad" },
    { ...valid, lineIndex: "bad" },
    { ...valid, sealHash: 123 },
    { ...valid, commitOid: undefined },
    { ...valid, commitOid: null },
    { ...valid, files: [null] },
    { ...valid, files: [{ path: 123, sha256: sha }] },
    { ...valid, files: [{ path, sha256: 123 }] },
    { ...valid, lineIndex: [null] },
    { ...valid, lineIndex: [{ path, fileSha256: "wrong", text: "ok" }] },
    { ...valid, lineIndex: [{ path, fileSha256: sha, text: 123 }] },
  ]) {
    assert.equal((await verifyCommitImprint(candidate)).ok, false);
  }
});

test("train-do persists hot-swapped weights in DO storage across fresh Worker isolates", async () => {
  const spore = mockSpore();
  const env = { SPORE: spore.binding };
  const isolateA = new HotSwapVfsRegistry();
  const trained = await runTrainDoLab({ vfsRegistry: isolateA, env });
  assert.equal(trained.hotSwap.persistedInDo, true);

  const isolateB = new HotSwapVfsRegistry();
  const res = await runAiVfsLab({
    env,
    prompt: "leaked api key in public repo",
    vfsRegistry: isolateB,
  });
  assert.equal(res.activeModelSource, "train-do-hotswap");
  assert.equal(res.activeModelStorage, "do-persisted");
  assert.equal(res.activeCertHash, trained.certHash);
  assert.equal(res.hotSwappedPrediction.label, 1);
  assert.equal(res.guardrail.blocked, true);
  assert.equal(res.guardrail.label, "BLOCKED_BY_HOTSWAP");
});
