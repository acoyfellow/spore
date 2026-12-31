import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { attachPreviewBindings } from "../src/preview-assets.mjs";
import { createPreviewBuckets, readBucketBindings } from "../src/preview-bucket.mjs";
import { PREVIEW_OBJECTS_ENV } from "../src/preview-objects.mjs";

const buckets = [{ binding: "FILES", bucket: "files" }, { binding: "OTHER", bucket: "other" }];
const limits = { keyBytes: 64, metadataBytes: 200, fileBytes: 20, totalBytes: 40, files: 4, chunkBytes: 4 };

async function createEnv(seeds = []) {
  const db = new DatabaseSync(":memory:");
  const storage = {
    sql: { exec: (query, ...args) => {
      const statement = db.prepare(query);
      if (query.startsWith("SELECT")) {return { toArray: () => statement.all(...args) };}
      statement.run(...args);
      return null;
    } },
    transactionSync: (run) => run(),
  };
  const state = { at: 1000 };
  const store = createPreviewBuckets({ storage, now: () => state.at, limits });
  const graph = attachPreviewBindings({ mainModule: "a.js", modules: {} }, new Map(), { buckets }, () => "");
  const { createEnvExtender } = await import(`data:text/javascript,${encodeURIComponent(graph.modules["__spore_preview__/runtime.js"])}`);
  const seedFile = async (sha256, range) => ({ bytes: new TextEncoder().encode("pinned").slice(range?.offset ?? 0), range: { offset: range?.offset ?? 0, length: 6 - (range?.offset ?? 0) } });
  const stub = { seedFile, bucketCall: async (bucket, operation, args) => structuredClone(await store[operation](bucket, ...structuredClone(args))) };
  const env = createEnvExtender({ assets: null, objects: [], buckets: buckets.map((item) => ({ ...item, seeds: item.binding === "FILES" ? seeds : [] })), internal: PREVIEW_OBJECTS_ENV })({ [PREVIEW_OBJECTS_ENV]: stub });
  return { ...env, state, db };
}

test("bucket bindings come from the wrangler config", () => {
  assert.deepEqual(readBucketBindings({ r2_buckets: [{ binding: "FILES", bucket_name: "files" }, { binding: "B" }, { binding: "A;B" }, null, {}] }), [buckets[0], { binding: "B", bucket: "B" }]);
  assert.deepEqual(readBucketBindings(null), []);
});

test("files round-trip across chunks with metadata, and buckets are separate", async () => {
  const { FILES, OTHER } = await createEnv();
  const saved = await FILES.put("a", "0123456789", { httpMetadata: { contentType: "text/plain", cacheExpiry: new Date(0) }, customMetadata: { k: "v" } });
  assert.equal(saved.size, 10);
  const found = await FILES.get("a");
  const headers = new Headers();
  found.writeHttpMetadata(headers);
  assert.equal(headers.get("content-type"), "text/plain");
  assert.equal(headers.get("expires"), "Thu, 01 Jan 1970 00:00:00 GMT");
  assert.equal(found.httpEtag, `"${saved.etag}"`);
  assert.deepEqual(found.customMetadata, { k: "v" });
  assert.equal(found.uploaded.getTime(), 1000);
  assert.equal(await found.text(), "0123456789");
  assert.equal(found.bodyUsed, true);
  assert.equal(await OTHER.get("a"), null);
  assert.equal(await OTHER.head("a"), null);
  await FILES.put("empty", null);
  assert.equal((await (await FILES.get("empty")).bytes()).length, 0);
  for (const value of [new Uint8Array([1, 2]), new Uint8Array([1, 2]).buffer, new Blob([new Uint8Array([1, 2])]), new Response(new Uint8Array([1, 2])).body]) {
    await FILES.put("b", value);
    assert.deepEqual([...await (await FILES.get("b")).bytes()], [1, 2]);
  }
});

test("every range matches a plain slice", async () => {
  const { FILES } = await createEnv();
  const text = "0123456789";
  await FILES.put("a", text);
  for (let offset = 0; offset < 10; offset += 1) {
    for (let length = 1; length < 12; length += 1) {
      assert.equal(await (await FILES.get("a", { range: { offset, length } })).text(), text.slice(offset, offset + length));
    }
  }
  assert.equal(await (await FILES.get("a", { range: { suffix: 3 } })).text(), "789");
  assert.equal(await (await FILES.get("a", { range: new Headers({ range: "bytes=2-5" }) })).text(), "2345");
  await assert.rejects(FILES.get("a", { range: { offset: 10 } }), /not satisfiable/);
});

test("conditions, deletes and unsupported options", async () => {
  const { FILES, db } = await createEnv();
  const first = await FILES.put("a", "one");
  assert.equal(await FILES.put("a", "two", { onlyIf: { etagMatches: "nope" } }), null);
  assert.equal(await FILES.put("a", "two", { onlyIf: new Headers({ "if-none-match": "*" }) }), null);
  assert.ok(await FILES.put("new", "x", { onlyIf: { etagDoesNotMatch: "*" } }));
  const unchanged = await FILES.get("a", { onlyIf: new Headers({ "if-none-match": first.httpEtag }) });
  assert.equal(unchanged.etag, first.etag);
  assert.equal("body" in unchanged, false);
  assert.ok(await FILES.put("a", "two", { onlyIf: { etagMatches: first.etag, uploadedBefore: new Date(2000) } }));
  await FILES.delete(["a", "new", "missing"]);
  assert.equal(await FILES.get("a"), null);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM preview_chunks").get().n, 0);
  await assert.rejects(FILES.put("a", "x", { sha256: "00" }), /do not support checksum/);
  await assert.rejects(FILES.createMultipartUpload("a"), /multipart/);
});

test("listing pages through prefixes and delimiters", async () => {
  const { FILES } = await createEnv();
  for (const key of ["a/1", "a/2", "b", "c/1"]) {await FILES.put(key, "x");}
  const seen = [];
  let cursor;
  do {
    const page = await FILES.list({ limit: 1, delimiter: "/", cursor });
    seen.push(...page.objects.map(({ key }) => key), ...page.delimitedPrefixes);
    cursor = page.cursor;
  } while (cursor);
  assert.deepEqual(seen, ["a/", "b", "c/"]);
  assert.deepEqual((await FILES.list({ prefix: "a/", startAfter: "a/1" })).objects.map(({ key }) => key), ["a/2"]);
  assert.equal((await FILES.list({ prefix: "%" })).objects.length, 0);
});

test("storage is capped across all buckets and overwrites free space", async () => {
  const { FILES, OTHER } = await createEnv();
  await assert.rejects(FILES.put("a", "x".repeat(21)), /limited to 20/);
  await FILES.put("a", "x".repeat(20));
  await OTHER.put("b", "x".repeat(20));
  await assert.rejects(OTHER.put("c", "x"), /storage is full/);
  await FILES.put("a", "x".repeat(19));
  await OTHER.put("c", "x");
  await FILES.delete("a");
  await FILES.put("d", "");
  await FILES.put("e", "");
  await assert.rejects(FILES.put("f", ""), /storage is full/);
  await assert.rejects(FILES.put("k".repeat(65), ""), /Invalid preview bucket key/);
  await assert.rejects(FILES.put("d", "", { customMetadata: { k: "v".repeat(300) } }), /metadata is too large/);
});

test("pinned files fill in for missing keys and scratch writes win", async () => {
  const { FILES, OTHER } = await createEnv([["boot", { sha256: "a".repeat(64), size: 6 }]]);
  assert.equal((await FILES.head("boot")).size, 6);
  assert.equal(await (await FILES.get("boot")).text(), "pinned");
  assert.equal(await (await FILES.get("boot", { range: { offset: 3 } })).text(), "ned");
  assert.equal(await OTHER.get("boot"), null);
  assert.equal(await FILES.get("constructor"), null);
  await FILES.put("boot", "mine");
  assert.equal(await (await FILES.get("boot")).text(), "mine");
  assert.equal((await FILES.head("boot")).size, 4);
});
