import assert from "node:assert/strict";
import test from "node:test";
import {
  createGoldenBootSnapshotCache,
  createHeadOidCache,
  GOLDEN_BOOT_R2_KEY,
  gunzipSnapshotMemory,
  gzipSnapshotMemory,
  packSparseBootMemory,
  unpackSparseBootMemory,
} from "../src/boot-snapshot.mjs";
import { buildNamesOnlyWorkspaceMap, selectPreviewEntries } from "../src/player-card.mjs";
import { BoundedR2PageStore } from "../src/ai-vfs.mjs";

test("gzipSnapshotMemory and gunzipSnapshotMemory round-trip byte-exact with high compression on sparse pages", async () => {
  const raw = new Uint8Array(256 * 1024);
  for (let i = 0; i < 4096; i++) {
    raw[i] = (i * 31) & 0xff;
    raw[131072 + i] = (i * 17) & 0xff;
  }
  const gz = await gzipSnapshotMemory(raw);
  assert.ok(gz.byteLength < raw.byteLength / 8);
  const restored = await gunzipSnapshotMemory(gz);
  assert.equal(restored.byteLength, raw.byteLength);
  assert.deepEqual(restored, raw);
});

test("createGoldenBootSnapshotCache captures once, hydrates independent copies, and tracks stats", async () => {
  const cache = createGoldenBootSnapshotCache();
  assert.equal(cache.has(), false);
  assert.equal(await cache.hydrate(), null);

  const mem = new Uint8Array(16384);
  mem[0] = 0xde;
  mem[4096] = 0xad;
  mem[16383] = 0xef;

  assert.equal(await cache.capture({ version: 1, cpu: { pc: 42 }, memory: mem }), true);
  assert.equal(cache.has(), true);
  assert.equal(await cache.capture({ version: 2, memory: mem }), false);

  const r1 = await cache.hydrate();
  const r2 = await cache.hydrate();
  assert.equal(r1.version, 1);
  assert.equal(r1.cpu.pc, 42);
  assert.deepEqual(r1.memory, mem);
  assert.notEqual(r1.memory.buffer, r2.memory.buffer);
  r1.memory[0] = 0x00;
  assert.equal(r2.memory[0], 0xde);

  const stats = cache.stats();
  assert.equal(stats.ready, true);
  assert.equal(stats.rawBytes, 16384);
  assert.equal(stats.restores, 2);

  cache.clear();
  assert.equal(cache.has(), false);
});

test("createHeadOidCache hits on exact head, invalidates on external head change, and advances on recordCommit", () => {
  const cache = createHeadOidCache({ maxEntries: 2 });
  const head1 = "1".repeat(40);
  const head2 = "2".repeat(40);
  const head3 = "3".repeat(40);

  cache.set("rig--br-1", head1, new Set(["aaa", "bbb"]));
  const sortStr = (list) => list.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const hit1 = cache.get("rig--br-1", head1);
  assert.deepEqual(sortStr([...hit1]), ["aaa", "bbb"]);
  hit1.add("mutated-locally");
  assert.equal(cache.get("rig--br-1", head1).has("mutated-locally"), false);

  assert.equal(cache.get("rig--br-1", head2), null);
  assert.equal(cache.recordCommit("rig--br-1", head1, head2, ["ccc", head2]), true);
  assert.deepEqual(sortStr([...cache.get("rig--br-1", head2)]), [head2, "aaa", "bbb", "ccc"]);

  cache.set("rig--br-2", head3, new Set(["zzz"]));
  assert.equal(cache.size(), 2);
});

test("selectPreviewEntries narrows subpath requests to the exact file and falls back for COW or dynamic apps", () => {
  const plain = [
    { kind: "file", path: "/index.html" },
    { kind: "file", path: "/style.css" },
    { kind: "file", path: "/assets/logo.png" },
  ];
  assert.deepEqual(selectPreviewEntries(plain, { subpath: "/", method: "GET" }), [{ kind: "file", path: "/index.html" }]);
  assert.deepEqual(selectPreviewEntries(plain, { subpath: "/style.css", method: "GET" }), [{ kind: "file", path: "/style.css" }]);
  assert.deepEqual(selectPreviewEntries(plain, { subpath: "/style.css", method: "HEAD" }), [{ kind: "file", path: "/style.css" }]);
  assert.deepEqual(selectPreviewEntries(plain, { subpath: "/missing.js", method: "GET" }), []);
  assert.equal(selectPreviewEntries(plain, { subpath: "/style.css", method: "POST" }), plain);

  const publicSite = [
    { kind: "file", path: "/public/index.html" },
    { kind: "file", path: "/public/app.css" },
  ];
  assert.deepEqual(selectPreviewEntries(publicSite, { subpath: "/app.css", method: "GET" }), [{ kind: "file", path: "/public/app.css" }]);

  const cow = [...plain, { kind: "file", path: "/.spore/cow-base.json" }];
  assert.equal(selectPreviewEntries(cow, { subpath: "/style.css", method: "GET" }), cow);
  assert.equal(buildNamesOnlyWorkspaceMap(cow), null);

  const namesOnly = buildNamesOnlyWorkspaceMap(plain);
  assert.equal(namesOnly.size, 3);
  assert.equal(namesOnly.has("index.html"), true);
});

test("BoundedR2PageStore strict mode fails closed on unbound, missing, or failing R2 with zero synthetic reads", async () => {
  const unbound = new BoundedR2PageStore({ bucket: null, strict: true });
  await assert.rejects(() => unbound.readRange(0, 4096), (err) => err?.code === "EIO");
  assert.equal(unbound.stats().strict, true);
  assert.equal(unbound.stats().syntheticPageReads, 0);

  const missingBucket = { async get() { return null; } };
  const missing = new BoundedR2PageStore({ bucket: missingBucket, strict: true });
  await assert.rejects(() => missing.readRange(0, 4096), (err) => err?.code === "EIO");
  assert.equal(missing.stats().syntheticPageReads, 0);

  const failingBucket = { async get() { throw new Error("network down"); } };
  const failing = new BoundedR2PageStore({ bucket: failingBucket, strict: true });
  await assert.rejects(() => failing.readRange(0, 4096), (err) => err?.code === "EIO");
  assert.equal(failing.stats().syntheticPageReads, 0);

  const realPayload = new Uint8Array(4096).fill(0x5a);
  const okBucket = { async get() { return { arrayBuffer: async () => realPayload.buffer }; } };
  const okStore = new BoundedR2PageStore({ bucket: okBucket, strict: true });
  const got = await okStore.readRange(0, 4096);
  assert.equal(got[0], 0x5a);
  assert.equal(okStore.stats().physicalR2Reads, 1);
  assert.equal(okStore.stats().syntheticPageReads, 0);
});

test("packSparseBootMemory and R2 boot0.snap round-trip byte-exact while skipping zero pages", async () => {
  const mem = new Uint8Array(1024 * 1024);
  mem[0] = 0x7f;
  mem[4095] = 0xaa;
  mem[512 * 1024 + 17] = 0x55;
  const packed = packSparseBootMemory(mem);
  assert.equal(packed.nonZeroPages, 2);
  assert.ok(packed.packed.byteLength < 10_000);
  const unpacked = unpackSparseBootMemory(packed.packed);
  assert.deepEqual(unpacked, mem);

  const r2 = new Map();
  const bucket = {
    async put(key, bytes) {
      r2.set(key, bytes instanceof Uint8Array ? bytes.slice() : new Uint8Array(bytes));
    },
    async get(key) {
      const hit = r2.get(key);
      if (!hit) {return null;}
      return { arrayBuffer: async () => hit.buffer.slice(hit.byteOffset, hit.byteOffset + hit.byteLength) };
    },
  };

  const writer = createGoldenBootSnapshotCache();
  assert.equal(await writer.capture({ version: 2, cpu: { pc: 99 }, memory: mem }), true);
  assert.equal(await writer.persistToR2(bucket, GOLDEN_BOOT_R2_KEY), true);
  assert.ok(r2.has(GOLDEN_BOOT_R2_KEY));

  const reader = createGoldenBootSnapshotCache();
  const restored = await reader.hydrateFromR2(bucket, GOLDEN_BOOT_R2_KEY);
  assert.equal(restored.version, 2);
  assert.equal(restored.cpu.pc, 99);
  assert.deepEqual(restored.memory, mem);
  assert.equal(reader.stats().r2Hits, 1);
  assert.equal(reader.stats().nonZeroPages, 2);

  const oversized = new Uint8Array(12);
  const dv = new DataView(oversized.buffer);
  dv.setUint32(0, 0x31304253, true);
  dv.setUint32(4, 512 * 1024 * 1024, true);
  dv.setUint32(8, 0, true);
  assert.throws(() => unpackSparseBootMemory(oversized), /totalBytes exceeds cap/);
});

