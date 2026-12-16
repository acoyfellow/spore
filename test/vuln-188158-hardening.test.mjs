import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  buildGoldenBootR2Key,
  createGoldenBootSnapshotCache,
  GOLDEN_BOOT_R2_KEY,
  PINNED_KERNEL_SHA256,
  verifyBootEnvelope,
} from "../src/boot-snapshot.mjs";
import { runCdpBrowserAction, validateBrowserUrl } from "../src/browser-engine.mjs";
import { createKwWardenHost, SporeWarden } from "../src/kw-warden-host.mjs";

const WARDEN_BIN = new Uint8Array(fs.readFileSync(path.resolve("src/warden/warden_gen1.bin")));

function createMemoryR2Bucket() {
  const store = new Map();
  return {
    store,
    async put(key, value) {
      const bytes = value instanceof Uint8Array ? new Uint8Array(value) : new Uint8Array(value);
      store.set(key, bytes);
    },
    async get(key) {
      const bytes = store.get(key);
      if (!bytes) {return null;}
      return {
        async arrayBuffer() {
          return bytes.slice().buffer;
        },
      };
    },
  };
}

function createMockCdpSocket({ landedUrl = "https://example.com/", title = "Example" } = {}) {
  const listeners = new Map();
  const calls = [];
  const emit = (type, event) => {
    for (const fn of listeners.get(type) || []) {fn(event);}
  };
  return {
    calls,
    accept() {},
    addEventListener(type, fn) {
      const list = listeners.get(type) || [];
      list.push(fn);
      listeners.set(type, list);
    },
    send(raw) {
      const msg = JSON.parse(raw);
      calls.push({ method: msg.method, params: msg.params || {}, sessionId: msg.sessionId || null });
      let result = {};
      if (msg.method === "Target.createBrowserContext") {
        result = { browserContextId: "ctx-isolated-1" };
      } else if (msg.method === "Target.createTarget") {
        result = { targetId: "tgt-1" };
      } else if (msg.method === "Target.attachToTarget") {
        result = { sessionId: "sess-1" };
      } else if (msg.method === "Page.navigate") {
        queueMicrotask(() => emit("message", { data: JSON.stringify({ method: "Page.loadEventFired", params: {} }) }));
      } else if (msg.method === "Runtime.evaluate") {
        const expr = String(msg.params?.expression || "");
        if (expr === "document.title") {
          result = { result: { value: title } };
        } else if (expr === "location.href") {
          result = { result: { value: landedUrl } };
        } else if (expr.startsWith("document.body")) {
          result = { result: { value: "hello world" } };
        } else {
          result = { result: { value: [] } };
        }
      }
      queueMicrotask(() => {
        emit("message", { data: JSON.stringify({ id: msg.id, result }) });
      });
    },
    close() {
      emit("close", {});
    },
  };
}

test("VULN-188158 hardening: boot0.snap binds kernel SHA-256 and fails closed on R2 tamper or kernel mismatch", async () => {
  assert.equal(GOLDEN_BOOT_R2_KEY, buildGoldenBootR2Key(PINNED_KERNEL_SHA256));
  assert.equal(GOLDEN_BOOT_R2_KEY.endsWith(`${PINNED_KERNEL_SHA256.slice(0, 16)}.snap`), true);

  const mem = new Uint8Array(64 * 4096);
  mem.set([0xde, 0xad, 0xbe, 0xef], 4096 * 3);
  mem.set([0xca, 0xfe, 0xba, 0xbe], 4096 * 17);

  const bucket = createMemoryR2Bucket();
  const writerCache = createGoldenBootSnapshotCache({ kernelSha256: PINNED_KERNEL_SHA256 });
  assert.equal(await writerCache.capture({ version: 2, memory: mem }), true);
  assert.equal(await writerCache.persistToR2(bucket), true);

  const storedEnvelope = bucket.store.get(GOLDEN_BOOT_R2_KEY);
  assert.ok(storedEnvelope instanceof Uint8Array);
  const verified = await verifyBootEnvelope(storedEnvelope, PINNED_KERNEL_SHA256);
  assert.equal(verified.ok, true);
  assert.equal(verified.kernelSha256, PINNED_KERNEL_SHA256);

  const readerGood = createGoldenBootSnapshotCache({ kernelSha256: PINNED_KERNEL_SHA256 });
  const restored = await readerGood.hydrateFromR2(bucket);
  assert.ok(restored);
  assert.deepEqual(restored.memory, mem);

  const readerNewKernel = createGoldenBootSnapshotCache({
    kernelSha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  });
  const mismatchRes = await readerNewKernel.hydrateFromR2(bucket, GOLDEN_BOOT_R2_KEY);
  assert.equal(mismatchRes, null);
  assert.equal(readerNewKernel.stats().rejectedKernelMismatch, 1);

  const tampered = storedEnvelope.slice();
  tampered[tampered.byteLength - 1] ^= 0xff;
  bucket.store.set(GOLDEN_BOOT_R2_KEY, tampered);
  const readerTampered = createGoldenBootSnapshotCache({ kernelSha256: PINNED_KERNEL_SHA256 });
  const tamperedRes = await readerTampered.hydrateFromR2(bucket, GOLDEN_BOOT_R2_KEY);
  assert.equal(tamperedRes, null);
  assert.equal(readerTampered.stats().rejectedCorrupt, 1);
});

test("VULN-188158 hardening: kw_warden boot self-test verifies syscall + Page-IFC enforcement without mutating live state", () => {
  const kw = createKwWardenHost({ warden: new SporeWarden(WARDEN_BIN) });
  const result = kw.runSelfTest();
  assert.equal(result.ok, true);
  assert.equal(result.checks.armed, true);
  assert.equal(result.checks.deniedExecBlocked, true);
  assert.equal(result.checks.sensitiveOpenTainted, true);
  assert.equal(result.checks.taintedEgressBlocked, true);
  assert.equal(result.checks.pageIfcEgressBlocked, true);
  assert.equal(kw.tainted, false);
  assert.equal(kw.metrics.calls, 0);
  assert.equal(kw.pageIfc.taintedPages.size, 0);

  const broken = createKwWardenHost({
    warden: new SporeWarden(WARDEN_BIN),
    policy: { denyEgressWhenTainted: false },
  });
  const brokenRes = broken.runSelfTest();
  assert.equal(brokenRes.ok, false);
  assert.equal(brokenRes.checks.taintedEgressBlocked, false);
});

test("VULN-188158 hardening: browser-engine blocks SSRF/obfuscated schemes, isolates BrowserContext, and fails closed on post-redirect escape", async () => {
  const blockedUrls = [
    "file:///etc/passwd",
    "chrome://version",
    "devtools://devtools/bundled/inspector.html",
    "http://127.0.0.1:31345/json/list",
    "http://169.254.169.254/latest/meta-data/",
    "https://metadata.google.internal/computeMetadata/v1/",
    "https://100.64.0.1/",
    "https://2130706433/",
    "https://0x7f000001/",
    "https://0177.0.0.1/",
    "https://[::ffff:127.0.0.1]/",
  ];
  for (const bad of blockedUrls) {
    assert.equal(validateBrowserUrl(bad, { allowHttp: true }).ok, false, `Expected blocked: ${bad}`);
  }
  assert.equal(validateBrowserUrl("https://example.com/ok").ok, true);

  const goodSocket = createMockCdpSocket({ landedUrl: "https://example.com/final", title: "Safe" });
  let releasedGood = false;
  const goodEnv = {
    BROWSER: {
      async fetch(url) {
        if (String(url).endsWith("/v1/acquire")) {
          return Response.json({ sessionId: "sess-good" });
        }
        if (String(url).includes("/v1/release")) {
          releasedGood = true;
          return Response.json({ ok: true });
        }
        return { ok: true, status: 101, webSocket: goodSocket };
      },
    },
  };
  const goodRes = await runCdpBrowserAction({
    env: goodEnv,
    action: "goto",
    url: "https://example.com/",
  });
  assert.equal(goodRes.ok, true);
  assert.equal(goodRes.isolatedContext, true);
  assert.equal(releasedGood, true);
  const methods = goodSocket.calls.map((c) => c.method);
  assert.equal(methods[0], "Target.createBrowserContext");
  assert.equal(methods[1], "Target.createTarget");
  assert.equal(goodSocket.calls[1].params.browserContextId, "ctx-isolated-1");
  assert.equal(methods.indexOf("Network.clearBrowserCookies") >= 0, true);
  assert.equal(methods.indexOf("Target.closeTarget") >= 0, true);
  assert.equal(methods.indexOf("Target.disposeBrowserContext") >= 0, true);

  const redirectSocket = createMockCdpSocket({ landedUrl: "http://127.0.0.1:31345/json/list", title: "DevTools" });
  const redirectEnv = {
    BROWSER: {
      async fetch(url) {
        if (String(url).endsWith("/v1/acquire")) {
          return Response.json({ sessionId: "sess-redir" });
        }
        if (String(url).includes("/v1/release")) {
          return Response.json({ ok: true });
        }
        return { ok: true, status: 101, webSocket: redirectSocket };
      },
    },
  };
  const redirectRes = await runCdpBrowserAction({
    env: redirectEnv,
    action: "goto",
    url: "https://example.com/redirect-to-devtools",
  });
  assert.equal(redirectRes.ok, false);
  assert.match(String(redirectRes.error || ""), /Post-navigation URL blocked/);
});

test("VULN-188158 hardening: LinuxBox wires boot self-test, version-epoch drain, monotonic kw_warden, shadow VM reset, and /health attestation", () => {
  const indexSrc = fs.readFileSync(path.resolve("src/index.mjs"), "utf8");
  assert.match(indexSrc, /this\.bootedWorkerVersion\s*!==\s*currentVersion/);
  assert.match(indexSrc, /this\.kwWarden\.runSelfTest\(\)/);
  assert.match(indexSrc, /guestIsolatedReset\s*=\s*true/);
  assert.match(indexSrc, /kernelSha256:\s*PINNED_KERNEL_SHA256/);
  assert.match(indexSrc, /x-spore-kernel-sha256/);
  assert.doesNotMatch(indexSrc, /this\.kwWarden\.arm\(false\);\s*\n\s*(?:const\s+)?pty\s*=\s*await\s+this\.vm\.spawn/);
});
