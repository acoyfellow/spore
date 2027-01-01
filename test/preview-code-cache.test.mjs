import assert from "node:assert/strict";
import test from "node:test";
import { createPreviewCodeCache } from "../src/preview-code-cache.mjs";

const code = (...modules) => ({ modules: Object.fromEntries(modules.map((value, index) => [`m${index}`, value])) });
const held = (cache, keys) => keys.filter((key) => cache.get(key));

test("the least recently used build is dropped at the entry limit", () => {
  const cache = createPreviewCodeCache({ entries: 2, bytes: 100 });
  cache.set("a", code("1"));
  cache.set("b", code("2"));
  assert.ok(cache.get("a"));
  cache.set("c", code("3"));
  assert.deepEqual(held(cache, ["a", "b", "c"]), ["a", "c"]);
});

test("the byte limit counts every module type, and oversized builds are not kept", () => {
  const cache = createPreviewCodeCache({ entries: 9, bytes: 20 });
  cache.set("a", code("12345", { js: "\u4e2d\u4e2d" }));
  cache.set("b", code({ wasm: new ArrayBuffer(6) }, { json: { a: 1 } }));
  assert.deepEqual(held(cache, ["a"]), []);
  cache.set("b", code("1"));
  cache.set("c", code({ data: new ArrayBuffer(19) }));
  assert.deepEqual(held(cache, ["b", "c"]), ["b", "c"]);
  cache.set("b", code({ text: "x".repeat(21) }));
  assert.deepEqual(held(cache, ["b", "c"]), ["c"]);
});
