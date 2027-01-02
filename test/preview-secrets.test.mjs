import assert from "node:assert/strict";
import test from "node:test";
import { createPreviewSecretReader, readPreviewSecretKey } from "../src/preview-secrets.mjs";

function createStorage() {
  const values = new Map();
  return { values, get: async (name) => values.get(name), put: async (name, value) => {values.set(name, value);} };
}

test("a repo keeps one random key", async () => {
  const storage = createStorage();
  const key = await readPreviewSecretKey(storage);
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(await readPreviewSecretKey(storage), key);
  assert.notEqual(await readPreviewSecretKey(createStorage()), key);
});

test("both sides derive the same secrets, which differ by repo, visitor and name", async () => {
  const key = "a".repeat(64);
  const read = (options, names = ["KEY", "OTHER"]) => createPreviewSecretReader({ key, visitor: "ann", ...options })(names);
  const own = await read();
  assert.deepEqual(await read(), own);
  assert.match(own.KEY, /^[0-9a-f]{64}$/);
  const others = [own.OTHER, (await read({ visitor: "bob" })).KEY, (await read({ key: "b".repeat(64) })).KEY];
  assert.equal(new Set([own.KEY, ...others]).size, 4);
  assert.ok(!JSON.stringify(own).includes(key));
});

test("without a usable key or visitor there is no reader, so stored secrets are used", () => {
  for (const options of [{ key: "", visitor: "ann" }, { key: undefined, visitor: "ann" }, { key: "short", visitor: "ann" }, { key: "a".repeat(64), visitor: "" }]) {
    assert.equal(createPreviewSecretReader(options), undefined);
  }
});
