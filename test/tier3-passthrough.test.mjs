import fs from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  TIER3_THRESHOLD_BYTES,
  TIER3_TIER,
  fanoutEphemeralJobs,
  isIncompressibleType,
  resolveTier3Bucket,
  resolveTier3Key,
  sanitizeTier3Box,
  shouldBypassWasm,
  streamTier3Object,
  tier3ObjectKey,
  withSporeSpan,
} from "../src/tier3-passthrough.mjs";

const encoder = new TextEncoder();

function chunkedStream(chunks, onPull) {
  let index = 0;
  return new ReadableStream({
    pull(controller) {
      if (onPull) {onPull();}
      if (index >= chunks.length) {
        controller.close();
        return;
      }
      controller.enqueue(chunks[index]);
      index += 1;
    },
  });
}

function createFakeBucket({ seed = new Map(), onGetStream = null } = {}) {
  const objects = new Map(seed);
  const calls = [];
  return {
    objects,
    calls,
    async put(key, value, options = {}) {
      calls.push({ op: "put", key });
      let bytes;
      if (typeof value === "string") {
        bytes = encoder.encode(value);
      } else if (value instanceof ReadableStream) {
        const reader = value.getReader();
        const parts = [];
        let total = 0;
        for (;;) {
          const { done, value: chunk } = await reader.read();
          if (done) {break;}
          parts.push(chunk);
          total += chunk.byteLength;
        }
        bytes = new Uint8Array(total);
        let offset = 0;
        for (const part of parts) {
          bytes.set(part, offset);
          offset += part.byteLength;
        }
      } else if (value instanceof Uint8Array) {
        bytes = value;
      } else {
        bytes = encoder.encode(String(value));
      }
      const record = {
        bytes,
        size: bytes.byteLength,
        etag: `etag-${key}`,
        httpMetadata: options.httpMetadata || {},
      };
      objects.set(key, record);
      return { size: record.size, etag: record.etag };
    },
    async get(key) {
      calls.push({ op: "get", key });
      const record = objects.get(key);
      if (!record) {return null;}
      return {
        size: record.size,
        etag: record.etag,
        httpMetadata: record.httpMetadata,
        body: chunkedStream(record.chunks || [record.bytes], onGetStream),
      };
    },
    async head(key) {
      calls.push({ op: "head", key });
      const record = objects.get(key);
      if (!record) {return null;}
      return { size: record.size, etag: record.etag, httpMetadata: record.httpMetadata };
    },
    async delete(key) {
      calls.push({ op: "delete", key });
      objects.delete(key);
    },
  };
}

function createFakeNamespace() {
  let counter = 0;
  const issued = [];
  return {
    issued,
    newUniqueId() {
      counter += 1;
      const value = `unique-${counter}`;
      const id = { value, toString: () => value };
      issued.push(id);
      return id;
    },
    get(id) {
      return { id, fetch: async () => new Response("ok") };
    },
  };
}

function createRepeatingNamespace() {
  const shared = { value: "same", toString: () => "same" };
  return {
    newUniqueId() {
      return shared;
    },
    get(id) {
      return { id, fetch: async () => new Response("ok") };
    },
  };
}

describe("tier3 threshold routing", () => {
  it("keeps blobs under 16 MiB on the Wasm path", () => {
    assert.equal(TIER3_THRESHOLD_BYTES, 16 * 1024 * 1024);
    assert.equal(shouldBypassWasm(0, "application/octet-stream"), false);
    assert.equal(shouldBypassWasm(1024, "text/plain"), false);
    assert.equal(shouldBypassWasm(TIER3_THRESHOLD_BYTES - 1, "application/octet-stream"), false);
    assert.equal(shouldBypassWasm(TIER3_THRESHOLD_BYTES - 1, "application/gzip"), false);
    assert.equal(shouldBypassWasm(Number.NaN, "text/plain"), false);
  });

  it("bypasses Wasm at and above 16 MiB", () => {
    assert.equal(shouldBypassWasm(TIER3_THRESHOLD_BYTES, "application/octet-stream"), true);
    assert.equal(shouldBypassWasm(TIER3_THRESHOLD_BYTES, "text/plain"), true);
    assert.equal(shouldBypassWasm(TIER3_THRESHOLD_BYTES + 1, "image/png"), true);
    assert.equal(shouldBypassWasm(TIER3_THRESHOLD_BYTES * 4, "video/mp4"), true);
  });

  it("streams unknown-length incompressible bodies instead of buffering them", () => {
    assert.equal(shouldBypassWasm(undefined, "application/octet-stream"), true);
    assert.equal(shouldBypassWasm(undefined, "application/x-zstd"), true);
    assert.equal(shouldBypassWasm(undefined, "text/plain"), false);
    assert.equal(isIncompressibleType("application/octet-stream; charset=binary"), true);
    assert.equal(isIncompressibleType("text/html"), false);
  });
});

describe("tier3 key hygiene", () => {
  it("normalizes box names and strips traversal segments", () => {
    assert.equal(sanitizeTier3Box("Box/A..b"), "box-a..b");
    assert.equal(sanitizeTier3Box(""), "default");
    assert.equal(tier3ObjectKey("demo", "/../../etc/passwd"), "tier3/demo/etc/passwd");
    assert.equal(resolveTier3Key("demo", "tier3/other/file.bin"), "tier3/other/file.bin");
    assert.throws(() => tier3ObjectKey("demo", "///"), /tier3 object key is required/);
  });
});

describe("streamTier3Object", () => {
  it("streams downloads straight from R2 without pre-buffering", async () => {
    const payload = encoder.encode("tier3-payload");
    const seed = new Map([
      [
        "tier3/demo/big.bin",
        {
          bytes: payload,
          chunks: [payload.slice(0, 4), payload.slice(4, 8), payload.slice(8, 12), payload.slice(12)],
          size: payload.byteLength,
          etag: "etag-big",
          httpMetadata: { contentType: "application/octet-stream" },
        },
      ],
    ]);
    let pulls = 0;
    const bucket = createFakeBucket({ seed, onGetStream: () => { pulls += 1; } });
    const res = await streamTier3Object({ env: { R2: bucket }, box: "demo", key: "big.bin", method: "GET" });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("X-Spore-Tier"), "3-passthrough");
    assert.equal(res.headers.get("X-Spore-Wasm-Cpu"), "0");
    assert.equal(res.headers.get("content-length"), String(payload.byteLength));
    assert.equal(res.headers.get("content-type"), "application/octet-stream");
    assert.equal(res.headers.get("etag"), "etag-big");
    assert.ok(pulls < 4, "response must not drain the R2 stream before the consumer reads");
    const body = new Uint8Array(await res.arrayBuffer());
    assert.deepEqual(Array.from(body), Array.from(payload));
    assert.ok(pulls >= 4, "consumer drains the R2 stream lazily");
    assert.equal(bucket.calls.filter((c) => c.op === "put").length, 0);
  });

  it("streams uploads directly into R2 without touching Wasm memory", async () => {
    const bucket = createFakeBucket();
    const payload = encoder.encode("upload-body");
    const request = new Request("https://spore.internal/api/tier3/demo/big.bin", {
      method: "PUT",
      headers: { "content-type": "application/octet-stream" },
      body: payload,
      duplex: "half",
    });
    const res = await streamTier3Object({ env: { R2: bucket }, box: "demo", key: "big.bin", request, method: "PUT" });
    assert.equal(res.status, 201);
    assert.equal(res.headers.get("X-Spore-Tier"), "3-passthrough");
    assert.equal(res.headers.get("X-Spore-Wasm-Cpu"), "0");
    const json = await res.json();
    assert.equal(json.ok, true);
    assert.equal(json.tier, TIER3_TIER);
    assert.equal(json.key, "tier3/demo/big.bin");
    assert.equal(json.bytes, payload.byteLength);
    assert.deepEqual(Array.from(bucket.objects.get("tier3/demo/big.bin").bytes), Array.from(payload));
  });

  it("answers HEAD, DELETE, missing objects, and unsupported verbs", async () => {
    const bucket = createFakeBucket({
      seed: new Map([
        ["tier3/demo/a.bin", { bytes: encoder.encode("a"), size: 1, etag: "e1", httpMetadata: { contentType: "image/png" } }],
      ]),
    });
    const env = { R2: bucket };
    const head = await streamTier3Object({ env, box: "demo", key: "a.bin", method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("X-Spore-Tier"), "3-passthrough");
    assert.equal(head.headers.get("content-length"), "1");
    assert.equal(await head.text(), "");
    const missing = await streamTier3Object({ env, box: "demo", key: "nope.bin", method: "GET" });
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.get("X-Spore-Tier"), "3-passthrough");
    const removed = await streamTier3Object({ env, box: "demo", key: "a.bin", method: "DELETE" });
    assert.equal(removed.status, 200);
    assert.equal(bucket.objects.has("tier3/demo/a.bin"), false);
    const unsupported = await streamTier3Object({ env, box: "demo", key: "a.bin", method: "PATCH" });
    assert.equal(unsupported.status, 405);
    assert.equal(unsupported.headers.get("X-Spore-Wasm-Cpu"), "0");
  });

  it("fails closed without a bucket binding and resolves provided buckets first", async () => {
    assert.equal(resolveTier3Bucket({}), null);
    const provided = createFakeBucket();
    const env = { R2: createFakeBucket(), SPORE_BINS: createFakeBucket() };
    assert.equal(resolveTier3Bucket(env, provided), provided);
    assert.equal(resolveTier3Bucket({ SPORE_BINS: env.SPORE_BINS }), env.SPORE_BINS);
    const res = await streamTier3Object({ env: {}, box: "demo", key: "a.bin", method: "GET" });
    assert.equal(res.status, 501);
    assert.equal(res.headers.get("X-Spore-Tier"), "3-passthrough");
  });
});

describe("withSporeSpan", () => {
  it("executes the callback and returns its value with or without a tracing runtime", async () => {
    let observed = null;
    const value = await withSporeSpan("spore.test.span", { "spore.test": 1 }, async (span) => {
      observed = span;
      return 42;
    });
    assert.equal(value, 42);
    assert.ok(observed === null || typeof observed.setAttribute === "function");
  });

  it("supports two-argument form and propagates errors", async () => {
    assert.equal(await withSporeSpan("spore.test.short", async () => "ok"), "ok");
    await assert.rejects(
      () =>
        withSporeSpan("spore.test.boom", {}, async () => {
          throw new Error("span failure");
        }),
      /span failure/
    );
    await assert.rejects(() => withSporeSpan("spore.test.missing", {}, null), /callback function/);
  });
});

describe("fanoutEphemeralJobs", () => {
  it("gives every job its own namespace.newUniqueId() stub", async () => {
    const namespace = createFakeNamespace();
    const results = await fanoutEphemeralJobs(namespace, ["a", "b", "c", "d"], async (job, ctx) => {
      assert.equal(ctx.ephemeral, true);
      assert.equal(ctx.stub.id, ctx.id);
      return `${job}:${ctx.idText}`;
    });
    assert.deepEqual(results, ["a:unique-1", "b:unique-2", "c:unique-3", "d:unique-4"]);
    assert.equal(new Set(namespace.issued.map(String)).size, 4);
  });

  it("rejects a namespace that reuses a single unique id", async () => {
    const namespace = createRepeatingNamespace();
    await assert.rejects(
      () => fanoutEphemeralJobs(namespace, ["a", "b"], async () => "never"),
      /strict newUniqueId\(\) isolation/
    );
  });

  it("rejects malformed namespaces and handlers", async () => {
    await assert.rejects(() => fanoutEphemeralJobs({}, ["a"], async () => 1), /newUniqueId\(\) and get\(\)/);
    await assert.rejects(() => fanoutEphemeralJobs(createFakeNamespace(), ["a"], null), /handler function/);
    assert.deepEqual(await fanoutEphemeralJobs(createFakeNamespace(), 2, async (job) => job), [0, 1]);
  });
});

describe("worker wiring", () => {
  it("routes /api/tier3/:box/* and large /api/files blobs through the passthrough", () => {
    const indexSrc = fs.readFileSync(new URL("../src/index.mjs", import.meta.url), "utf8");
    assert.match(indexSrc, /from "\.\/tier3-passthrough\.mjs"/);
    assert.ok(indexSrc.includes("const tier3Match = innerPath.match("));
    assert.ok(indexSrc.includes(String.raw`innerPath.match(/^\/tier3\/`));
    assert.match(indexSrc, /function handleTier3FileBypass\(/);
    assert.match(indexSrc, /handleTier3FileBypass\(\{ request, env, url, innerPath, target \}\)/);
    assert.match(indexSrc, /shouldBypassWasm\(declaredLength, contentType\)/);
    assert.match(indexSrc, /tier3Fallback\.status !== 404/);
  });
});
