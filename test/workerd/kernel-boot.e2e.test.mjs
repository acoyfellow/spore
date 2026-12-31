import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { verifyPatchGapReceipt } from "../../src/nday-radar.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../..");

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function waitForServer(baseUrl, child, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`wrangler dev exited early with code ${child.exitCode}`);
    }
    try {
      const res = await fetch(`${baseUrl}/api/version`);
      if (res.ok) {return;}
    } catch {}
    await sleep(250);
  }
  throw new Error(`Timed out waiting for workerd at ${baseUrl}`);
}

async function apiJson(baseUrl, pathname, opts = {}) {
  const res = await fetch(`${baseUrl}${pathname}`, opts);
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: res.status, headers: res.headers, data, text };
}

test("real workerd E2E: Linux 7.3 kernel boot, measured bootMs, kw_warden symlink bypass fix, and honest snapshot restore", { timeout: 120_000 }, async () => {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const persistDir = path.join(REPO, ".cache", `workerd-e2e-${Date.now()}-${port}`);
  const safePath = fs.existsSync("/opt/homebrew/bin/git")
    ? `/opt/homebrew/bin:${process.env.PATH || ""}`
    : process.env.PATH || "";
  for (const bin of ["qjs", "jq", "sqlite3"]) {
    execFileSync("npx", ["wrangler", "r2", "object", "put", `spore-bins/${bin}`, "--file", path.join(REPO, "vendor", "bin", `${bin}.bin`), "--local", "--persist-to", persistDir], {
      cwd: REPO,
      env: { ...process.env, PATH: safePath },
      stdio: "pipe",
    });
  }
  const initrdPath = [
    path.join(REPO, "vendor", "initrd-f0758ed6.cpio"),
    "/private/tmp/kernel-lab/track-c-unkernel-mini/initrd.cpio",
  ].find((candidate) => fs.existsSync(candidate));
  if (initrdPath) {
    execFileSync("npx", ["wrangler", "r2", "object", "put", "spore-bins/unkernel/initrd-f0758ed6.cpio", "--file", initrdPath, "--local", "--persist-to", persistDir], {
      cwd: REPO,
      env: { ...process.env, PATH: safePath },
      stdio: "pipe",
    });
  }
  const logs = [];
  const child = spawn(
    "npx",
    [
      "wrangler",
      "dev",
      "--local",
      "--ip",
      "127.0.0.1",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--inspector-port",
      "0",
      "--persist-to",
      persistDir,
      "--show-interactive-dev-session=false",
    ],
    {
      cwd: REPO,
      detached: true,
      env: { ...process.env, PATH: safePath, CI: "1", WRANGLER_SEND_METRICS: "false" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  child.stdout.on("data", (d) => logs.push(String(d)));
  child.stderr.on("data", (d) => logs.push(String(d)));

  try {
    await waitForServer(baseUrl, child, 45_000);

    const box = "workerd-boot-e2e";

    const runtimesBefore = await apiJson(baseUrl, `/api/runtimes?box=${box}`);
    assert.equal(runtimesBefore.status, 200);
    const linuxBefore = runtimesBefore.data.runtimes.find((r) => r.id === "linux-do");
    assert.equal(linuxBefore.bootMs, null);
    assert.equal(linuxBefore.bootMeasured, false);

    const unameRes = await apiJson(baseUrl, `/api/exec?box=${box}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd: "uname -s -m" }),
    });
    assert.equal(unameRes.status, 200, logs.slice(-20).join(""));
    assert.equal(unameRes.data.ok, true);
    assert.match(String(unameRes.data.stdout), /Linux\s+aarch64/);
    assert.equal(typeof unameRes.data.bootMs, "number");
    assert.ok(unameRes.data.bootMs >= 0);

    const runtimesAfter = await apiJson(baseUrl, `/api/runtimes?box=${box}`);
    const linuxAfter = runtimesAfter.data.runtimes.find((r) => r.id === "linux-do");
    assert.equal(linuxAfter.bootMeasured, true);
    assert.equal(typeof linuxAfter.bootMs, "number");

    const putSecret = await fetch(`${baseUrl}/api/files/.env?box=${box}`, {
      method: "PUT",
      body: "SECRET_TOKEN=workerd_canary_9876\n",
    });
    assert.equal(putSecret.status, 200);

    const resetWarden = await apiJson(baseUrl, `/api/warden/reset?box=${box}`, { method: "POST" });
    assert.equal(resetWarden.status, 200);

    const symlinkAttack = await apiJson(baseUrl, `/api/exec?box=${box}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd: "ln -sf /workspace/.env /tmp/y && cd /tmp && cat y" }),
    });
    assert.equal(symlinkAttack.status, 200);

    const secStatus = await apiJson(baseUrl, `/api/status?box=${box}`);
    assert.equal(secStatus.status, 200);
    assert.equal(secStatus.data.kwWarden.tainted, true);

    const llmExfil = await apiJson(baseUrl, `/api/exec?box=${box}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd: "printf 'leak' > /mnt/llm/prompt 2>&1 || echo BLOCKED_TAINTED" }),
    });
    assert.equal(llmExfil.status, 200);
    assert.match(String(llmExfil.data.stdout), /BLOCKED_TAINTED/);

    const resetForInWs = await apiJson(baseUrl, `/api/warden/reset?box=${box}`, { method: "POST" });
    assert.equal(resetForInWs.status, 200);
    const inWsSymlink = await apiJson(baseUrl, `/api/exec?box=${box}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd: "ln -sf /workspace/.env /workspace/alias-env && cat /workspace/alias-env" }),
    });
    assert.equal(inWsSymlink.status, 200);
    const inWsStatus = await apiJson(baseUrl, `/api/status?box=${box}`);
    assert.equal(inWsStatus.data.kwWarden.tainted, true);

    const resetForRate = await apiJson(baseUrl, `/api/warden/reset?box=${box}`, { method: "POST" });
    assert.equal(resetForRate.status, 200);

    const snapSave = await apiJson(baseUrl, `/api/snapshot/save?box=${box}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ windowMiB: 1 }),
    });
    assert.equal(snapSave.status, 200);
    assert.equal(snapSave.data.ok, true);

    const snapRestore = await apiJson(baseUrl, `/api/snapshot/restore?box=${box}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(snapRestore.status, 200);
    assert.equal(snapRestore.data.ok, true);
    assert.equal(snapRestore.data.snapshotIntegrityVerified, true);
    assert.equal(snapRestore.data.ramRestored, false);
    assert.equal(snapRestore.data.verified, false);

    const healthRes = await apiJson(baseUrl, "/health");
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.data.ok, true);
    assert.equal(typeof healthRes.data.kernelSha256, "string");
    assert.equal(healthRes.data.kernelSha256.length, 64);
    assert.equal(healthRes.data.securityPosture.kwWardenSelfTest, true);
    assert.equal(healthRes.data.securityPosture.shadowGuestReset, true);

    const shadowDetached = await apiJson(baseUrl, `/api/exec?box=${box}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        cmd: "echo pwned > /tmp/vuln188158_pwn && (sleep 30 </dev/null >/dev/null 2>&1 &) && echo shadow-ran",
        shadow: true,
      }),
    });
    assert.equal(shadowDetached.status, 200);
    assert.equal(shadowDetached.data.ok, true);
    assert.equal(shadowDetached.data.guestIsolatedReset, true);
    assert.match(String(shadowDetached.data.stdout), /shadow-ran/);

    const postShadowCheck = await apiJson(baseUrl, `/api/exec?box=${box}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        cmd: "if [ -e /tmp/vuln188158_pwn ]; then echo TMP_LEAKED; else echo TMP_CLEAN; fi; ps | grep '[s]leep 30' | wc -l",
      }),
    });
    assert.equal(postShadowCheck.status, 200);
    assert.equal(postShadowCheck.data.ok, true);
    assert.match(String(postShadowCheck.data.stdout), /TMP_CLEAN/);
    assert.match(String(postShadowCheck.data.stdout), /\b0\b/);

    const airgapProbe = await apiJson(baseUrl, `/api/hacktron/airgap/exec?box=${box}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code: [
          "const xs = [3, 1, 2];",
          "xs.sort((a, b) => a - b);",
          "console.log(JSON.stringify({",
          "  sorted: xs.join(','),",
          "  hasWasm: typeof WebAssembly !== 'undefined',",
          "  hasUrlSearchParams: typeof URLSearchParams !== 'undefined',",
          "  hasByteLengthStrategy: typeof ByteLengthQueuingStrategy !== 'undefined',",
          "  hasBlob: typeof Blob !== 'undefined',",
          "  hasWebSocket: typeof WebSocket !== 'undefined'",
          "}));",
        ].join("\n"),
      }),
    });
    assert.equal(airgapProbe.status, 200, JSON.stringify(airgapProbe.data));
    assert.equal(airgapProbe.data.ok, true);
    assert.equal(airgapProbe.data.exitCode, 0);
    assert.equal(airgapProbe.data.airgapPosture.v8JitExposed, false);
    assert.equal(airgapProbe.data.airgapPosture.jsgBindingsExposed, false);
    assert.equal(airgapProbe.data.airgapPosture.dynamicWasmAllowed, false);
    assert.equal(airgapProbe.data.guestIsolatedReset, true);
    const guestProbeJson = JSON.parse(String(airgapProbe.data.stdout).trim());
    assert.equal(guestProbeJson.sorted, "1,2,3");
    assert.equal(guestProbeJson.hasWasm, false);
    assert.equal(guestProbeJson.hasUrlSearchParams, false);
    assert.equal(guestProbeJson.hasByteLengthStrategy, false);
    assert.equal(guestProbeJson.hasBlob, false);
    assert.equal(guestProbeJson.hasWebSocket, false);

    const brokerAudit = await apiJson(baseUrl, "/api/hacktron/broker/audit");
    assert.equal(brokerAudit.status, 200);
    assert.equal(brokerAudit.data.ok, true);
    assert.equal(brokerAudit.data.zeroSecretsInExecutionHeap, true);

    const brokerDemo = await apiJson(baseUrl, "/api/hacktron/broker/demo", { method: "POST" });
    assert.equal(brokerDemo.status, 200);
    assert.equal(brokerDemo.data.ok, true);
    assert.equal(brokerDemo.data.secretNeverReturned, true);
    assert.equal(brokerDemo.data.scenarios.taintedIfcRejected.code, "IFC_TAINT_BLOCKED");
    assert.equal(brokerDemo.data.scenarios.replayRejected.code, "PASSPORT_REPLAY_DETECTED");

    const jsgPatched = await apiJson(baseUrl, `/api/hacktron/jsg-lab/run?box=${box}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ patched: true, zeroSecretHeap: true }),
    });
    assert.equal(jsgPatched.status, 200);
    assert.equal(jsgPatched.data.trapped, true);
    assert.equal(jsgPatched.data.trapCode, "TRAP_HANDLE_TAG_OR_GEN_MISMATCH");
    assert.equal(jsgPatched.data.leakedBytes, 0);
    assert.match(jsgPatched.data.proofDigest, /^[0-9a-f]{64}$/);

    const ptyOutput = await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/pty?box=${encodeURIComponent(box)}&cols=80&rows=24`);
      ws.binaryType = "arraybuffer";
      const dec = new TextDecoder();
      let buf = "";
      let cprReplied = false;
      const timer = setTimeout(() => {
        try { ws.close(); } catch {}
        reject(new Error(`Timed out waiting for WORKERD_BIN_OK; got: ${JSON.stringify(buf)}`));
      }, 10_000);
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error("workerd /ws/pty WebSocket error"));
      };
      ws.onmessage = (ev) => {
        if (typeof ev.data === "string") {
          const msg = JSON.parse(ev.data);
          if (msg.type === "ready") {
            setTimeout(() => ws.send(new TextEncoder().encode("echo WORKERD_BIN_OK\r")), 250);
          }
          return;
        }
        if (ev.data instanceof ArrayBuffer) {
          const text = dec.decode(new Uint8Array(ev.data), { stream: true });
          buf += text;
          if (!cprReplied && text.includes("\u001b[6n")) {
            cprReplied = true;
            ws.send(new TextEncoder().encode("\u001b[1;25R"));
          }
          if (buf.includes("WORKERD_BIN_OK")) {
            clearTimeout(timer);
            try { ws.close(1000, "done"); } catch {}
            resolve(buf);
          }
        }
      };
    });
    assert.match(ptyOutput, /WORKERD_BIN_OK/);

    const radarScan = await apiJson(baseUrl, `/api/hacktron/nday-radar/scan?box=${box}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        runShadowProbes: true,
        deployedRuntime: { name: "workers-v8-m151", version: "151", builtAt: "2026-08-01T00:00:00.000Z" },
        nowIso: "2026-08-18T12:00:00.000Z",
      }),
    });
    assert.equal(radarScan.status, 200);
    assert.equal(radarScan.data.ok, true);
    assert.equal(radarScan.data.scannedCount, 4);
    for (const receipt of radarScan.data.receipts) {
      const check = await verifyPatchGapReceipt(receipt);
      assert.equal(check.ok, true);
    }
  } finally {
    const killGroup = (sig) => {
      if (child.pid) {
        try {
          process.kill(-child.pid, sig);
        } catch {}
      }
      try {
        child.kill(sig);
      } catch {}
    };
    killGroup("SIGTERM");
    await sleep(300);
    if (child.exitCode === null) {killGroup("SIGKILL");}
    child.stdout?.destroy();
    child.stderr?.destroy();
    child.unref();
    fs.rmSync(persistDir, { recursive: true, force: true });
  }
});
