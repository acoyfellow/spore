import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { BUILTIN_PUBLIC_BOX_ALLOWLIST, isBuiltinPublicBox } from "../src/box-registry.mjs";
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
