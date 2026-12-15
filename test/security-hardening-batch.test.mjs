import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { BUILTIN_PUBLIC_BOX_ALLOWLIST, isBuiltinPublicBox } from "../src/box-registry.mjs";
import { computeKernelSnapshotKey, createGoldenBootSnapshotCache } from "../src/boot-snapshot.mjs";
import { runCdpBrowserAction } from "../src/browser-engine.mjs";
import {
  KW_WARDEN_OP_CONNECT,
  KW_WARDEN_OP_EXECVE,
  KW_WARDEN_OP_OPENAT,
  SporeWarden,
  createKwWardenHost,
  createWardenGuardedFs,
  normalizePosixPath,
} from "../src/kw-warden-host.mjs";
import { LlmFs, LlmRateLimiter } from "../src/llm-fs.mjs";
import {
  SPORE_RUNTIMES,
  getRuntimeBootTelemetry,
  listRuntimes,
  recordRuntimeBootTelemetry,
  resetRuntimeBootTelemetry,
} from "../src/runtimes.mjs";

const WARDEN_PACK = fs.readFileSync(path.resolve(import.meta.dirname, "../src/warden/warden_gen1.bin"));
const ENC = new TextEncoder();

test("kw_warden resolves relative, chained, and parent symlinks plus hardlink inodes at openat and execve", () => {
  const host = createKwWardenHost({ warden: new SporeWarden(new Uint8Array(WARDEN_PACK)) });
  host.arm(true);

  assert.equal(normalizePosixPath("../.env", "/workspace/sub"), "/workspace/.env");

  host.registerSymlink("/tmp/link1", "/workspace/.env");
  host.registerSymlink("/tmp/link2", "/tmp/link1");
  const d1 = host.decide(KW_WARDEN_OP_OPENAT, "/tmp/link2");
  assert.equal(d1.reason, "taint");
  assert.equal(host.tainted, true);
  assert.equal(host.lastTaintReason, "SYMLINK_SENSITIVE_OPEN");
  assert.equal(host.decide(KW_WARDEN_OP_CONNECT, "198.51.100.7:443").allow, false);

  host.reset();
  assert.equal(host.tainted, false);
  host.registerHardlink("/workspace/.dev.vars", "/workspace/harmless.txt");
  const d2 = host.decide(KW_WARDEN_OP_OPENAT, "/workspace/harmless.txt");
  assert.equal(d2.reason, "taint");
  assert.equal(host.tainted, true);
  assert.equal(host.lastTaintReason, "HARDLINK_SENSITIVE_OPEN");

  host.reset();
  host.registerSymlink("/tmp/safe-tool", "/usr/bin/nc");
  const dExec = host.decide(KW_WARDEN_OP_EXECVE, "/tmp/safe-tool");
  assert.equal(dExec.allow, false);
  assert.equal(dExec.reason, "policy:exec");
});

test("createWardenGuardedFs intercepts mount open for symlinked secrets before bytes leave host", () => {
  const host = createKwWardenHost({ warden: new SporeWarden(new Uint8Array(WARDEN_PACK)) });
  host.arm(true);
  const opened = [];
  const fakeFs = {
    open(p) {
      opened.push(p);
      return { path: p };
    },
    symlink() {},
    link() {},
  };
  const guarded = createWardenGuardedFs(fakeFs, { mountPoint: "/workspace", wardenHost: host });
  guarded.open("/.env", { read: true });
  assert.equal(opened[0], "/.env");
  assert.equal(host.tainted, true);

  host.reset();
  host.denySensitiveOpen = true;
  assert.throws(() => guarded.open("/.env", { read: true }), /kw_warden denied/);
  assert.equal(opened.length, 1);

  host.reset();
  host.denySensitiveOpen = false;
  guarded.link("/.env", "/public.txt");
  guarded.open("/public.txt", { read: true });
  assert.equal(host.tainted, true);
  assert.equal(host.lastTaintReason, "HARDLINK_SENSITIVE_OPEN");
});

test("finite built-in box allowlist blocks lab-/polyglot-/showcase- wildcard cap bypasses", () => {
  assert.equal(isBuiltinPublicBox("default"), true);
  assert.equal(isBuiltinPublicBox("lab-memfs"), true);
  assert.equal(isBuiltinPublicBox("lab-engram"), true);
  assert.equal(isBuiltinPublicBox("polyglot"), true);
  assert.equal(BUILTIN_PUBLIC_BOX_ALLOWLIST.size < 64, true);

  assert.equal(isBuiltinPublicBox("lab-attacker-001"), false);
  assert.equal(isBuiltinPublicBox("polyglot-spam-999"), false);
  assert.equal(isBuiltinPublicBox("showcase-flood-42"), false);
});

test("LlmRateLimiter and LlmFs enforce strict per-box and per-IP caps before calling Workers AI", async () => {
  let clock = 10_000;
  let aiCalls = 0;
  const limiter = new LlmRateLimiter({
    windowMs: 60_000,
    maxPerBox: 2,
    maxPerIp: 3,
    maxPerBoxPerHour: 10,
    now: () => clock,
  });

  const activeIp = "203.0.113.10";
  const llm = new LlmFs({
    ai: {
      async run() {
        aiCalls += 1;
        return { response: `ok-${aiCalls}` };
      },
    },
    boxName: "box-a",
    getClientIp: () => activeIp,
    rateLimiter: limiter,
  });

  async function sendPrompt(text) {
    const h = llm.open("/prompt", { read: true, write: true, truncate: true });
    await h.write(0, ENC.encode(text));
    await h.close();
  }

  await sendPrompt("first");
  await sendPrompt("second");
  assert.equal(aiCalls, 2);

  await assert.rejects(() => sendPrompt("third-over-box-limit"), (err) => err.code === "EAGAIN" && err.status === 429 && err.scope === "box");
  assert.equal(aiCalls, 2);
  assert.equal(llm.stats().blockedRateLimit, 1);

  const llmBoxB = new LlmFs({
    ai: {
      async run() {
        aiCalls += 1;
        return { response: `ok-${aiCalls}` };
      },
    },
    boxName: "box-b",
    getClientIp: () => activeIp,
    rateLimiter: limiter,
  });
  const hB1 = llmBoxB.open("/prompt", { read: true, write: true, truncate: true });
  await hB1.write(0, ENC.encode("third-for-ip"));
  await hB1.close();
  assert.equal(aiCalls, 3);

  const hB2 = llmBoxB.open("/prompt", { read: true, write: true, truncate: true });
  await hB2.write(0, ENC.encode("fourth-over-ip-limit"));
  await assert.rejects(() => hB2.close(), (err) => err.code === "EAGAIN" && err.status === 429 && err.scope === "ip");
  assert.equal(aiCalls, 3);

  clock += 61_000;
  await sendPrompt("recovered-after-window");
  assert.equal(aiCalls, 4);
});

test("SPORE_RUNTIMES reports unmeasured bootMs until real boot telemetry is recorded", () => {
  resetRuntimeBootTelemetry();
  for (const rt of SPORE_RUNTIMES) {
    assert.equal(rt.bootMs, null);
    assert.equal(rt.bootMeasured, false);
  }
  assert.equal(getRuntimeBootTelemetry("linux-do").measured, false);
  assert.equal(listRuntimes()[0].bootMs, null);

  recordRuntimeBootTelemetry("linux-do", 55);
  recordRuntimeBootTelemetry("linux-do", 29);
  recordRuntimeBootTelemetry("linux-do", 41);

  const stats = getRuntimeBootTelemetry("linux-do");
  assert.equal(stats.measured, true);
  assert.equal(stats.samples, 3);
  assert.equal(stats.minBootMs, 29);
  assert.equal(stats.p50BootMs, 41);
  assert.equal(stats.maxBootMs, 55);
  assert.equal(listRuntimes()[0].bootMs, 41);
  assert.equal(listRuntimes()[0].bootMeasured, true);
  resetRuntimeBootTelemetry();
});

test("KwWardenHost.runSelfTest proves synchronous taint block without leaking probe state and fails closed on bypass", () => {
  const host = createKwWardenHost({ warden: new SporeWarden(new Uint8Array(WARDEN_PACK)) });
  const res = host.runSelfTest();
  assert.equal(res.ok, true);
  assert.equal(res.taintedOnSecret, true);
  assert.equal(res.blockedConnect, true);
  assert.equal(res.pageIfcEnabled, true);
  assert.equal(host.tainted, false);
  assert.equal(host.metrics.taints, 0);
  assert.equal(host.metrics.denies, 0);

  const broken = createKwWardenHost({ warden: new SporeWarden(new Uint8Array(WARDEN_PACK)) });
  broken.decide = () => ({ allow: true, reason: "bypassed" });
  const brokenRes = broken.runSelfTest();
  assert.equal(brokenRes.ok, false);
});

test("boot0.snap R2 hydration binds to kernelSha256 and fails closed on digest mismatch or payload tamper", async () => {
  const kernelA = "a".repeat(64);
  const kernelB = "b".repeat(64);
  const keyA = computeKernelSnapshotKey(kernelA);
  const keyB = computeKernelSnapshotKey(kernelB);
  assert.notEqual(keyA, keyB);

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

  const mem = new Uint8Array(16 * 1024);
  mem[0] = 0x55;
  const writer = createGoldenBootSnapshotCache();
  assert.equal(await writer.capture({ version: 1, memory: mem }), true);
  assert.equal(await writer.persistToR2(bucket, keyA, { kernelSha256: kernelA }), true);

  const wrongKernelReader = createGoldenBootSnapshotCache();
  assert.equal(await wrongKernelReader.hydrateFromR2(bucket, keyA, { expectedKernelSha256: kernelB }), null);

  const okReader = createGoldenBootSnapshotCache();
  const hydrated = await okReader.hydrateFromR2(bucket, keyA, { expectedKernelSha256: kernelA });
  assert.ok(hydrated);
  assert.deepEqual(hydrated.memory, mem);

  const tampered = r2.get(keyA).slice();
  tampered[tampered.byteLength - 1] ^= 0xff;
  r2.set(keyA, tampered);
  const tamperedReader = createGoldenBootSnapshotCache();
  assert.equal(await tamperedReader.hydrateFromR2(bucket, keyA, { expectedKernelSha256: kernelA }), null);
});

test("runCdpBrowserAction rejects unsafe post-navigation redirect targets and clears browser state", async () => {
  const sentMethods = [];
  const fakeWs = {
    listeners: new Map(),
    accept() {},
    addEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      list.push(fn);
      this.listeners.set(type, list);
    },
    emit(type, evt) {
      for (const fn of this.listeners.get(type) || []) {fn(evt);}
    },
    send(raw) {
      const msg = JSON.parse(raw);
      sentMethods.push(msg.method);
      queueMicrotask(() => {
        if (msg.method === "Target.createTarget") {
          this.emit("message", { data: JSON.stringify({ id: msg.id, result: { targetId: "t-hardening" } }) });
          return;
        }
        if (msg.method === "Target.attachToTarget") {
          this.emit("message", { data: JSON.stringify({ id: msg.id, result: { sessionId: "s-hardening" } }) });
          return;
        }
        if (msg.method === "Page.navigate") {
          this.emit("message", { data: JSON.stringify({ id: msg.id, result: {} }) });
          this.emit("message", { data: JSON.stringify({ method: "Page.loadEventFired", params: {} }) });
          return;
        }
        if (msg.method === "Runtime.evaluate" && msg.params?.expression === "location.href") {
          this.emit("message", {
            data: JSON.stringify({ id: msg.id, result: { result: { value: "http://169.254.169.254/latest/meta-data/" } } }),
          });
          return;
        }
        this.emit("message", { data: JSON.stringify({ id: msg.id, result: {} }) });
      });
    },
    close() {},
  };
  const fakeBrowser = {
    async fetch(url) {
      const u = String(url);
      if (u.endsWith("/v1/acquire")) {
        return new Response(JSON.stringify({ sessionId: "sess-hardening" }), { status: 200 });
      }
      if (u.includes("/v1/connectDevtools")) {
        return { status: 101, webSocket: fakeWs };
      }
      return new Response("ok", { status: 200 });
    },
  };

  const out = await runCdpBrowserAction({
    env: { BROWSER: fakeBrowser },
    action: "goto",
    url: "https://example.com/",
  });
  assert.equal(out.ok, false);
  assert.match(String(out.error || ""), /unsafe browser navigation/i);
  assert.ok(sentMethods.filter((m) => m === "Network.clearBrowserCookies").length >= 2);
});
