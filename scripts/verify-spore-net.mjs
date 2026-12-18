import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { canonicalJsonString, sha256Hex } from "../src/core/primitives.mjs";
import {
  exportPublicKeyJwk,
  generateSigningKeyPair,
  importPublicKeyJwk,
} from "../src/receipt-chain.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
const RECEIPT_PATH = path.join(REPO, ".context", "spore-net-receipt.json");
const REPORT_PATH = path.join(REPO, ".context", "spore-net-report.md");
const ENC = new TextEncoder();

function bytesToHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex) {
  const clean = String(hex || "").trim();
  if (!clean || clean.length % 2 !== 0 || /[^0-9a-f]/i.test(clean)) {return null;}
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function signReceipt(payload) {
  const canonicalPayload = canonicalJsonString(payload);
  const payloadSha256 = await sha256Hex(canonicalPayload);
  const keyPair = await generateSigningKeyPair();
  const publicKeyJwk = await exportPublicKeyJwk(keyPair);
  const sigBuf = await globalThis.crypto.subtle.sign(
    { name: "Ed25519" },
    keyPair.privateKey,
    ENC.encode(payloadSha256)
  );
  return {
    version: "spore-net-receipt-v1",
    algorithm: "Ed25519",
    payloadSha256,
    signatureHex: bytesToHex(sigBuf),
    publicKeyJwk,
    payload,
  };
}

async function verifyReceipt(receipt) {
  if (!receipt || typeof receipt !== "object" || !receipt.payload) {
    return { ok: false, error: "Malformed receipt" };
  }
  const canonicalPayload = canonicalJsonString(receipt.payload);
  const recomputed = await sha256Hex(canonicalPayload);
  if (recomputed !== receipt.payloadSha256) {
    return { ok: false, error: "SHA-256 mismatch" };
  }
  const sigBytes = hexToBytes(receipt.signatureHex);
  if (!sigBytes) {return { ok: false, error: "Malformed signatureHex" };}
  const pubKey = await importPublicKeyJwk(receipt.publicKeyJwk);
  const valid = await globalThis.crypto.subtle.verify(
    { name: "Ed25519" },
    pubKey,
    sigBytes,
    ENC.encode(recomputed)
  );
  return valid ? { ok: true, payloadSha256: recomputed } : { ok: false, error: "Invalid Ed25519 signature" };
}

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

async function waitForWorkerd(baseUrl, child, logs, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`wrangler dev exited early (${child.exitCode}):\n${logs.join("").slice(-2000)}`);
    }
    try {
      const res = await fetch(`${baseUrl}/api/version`);
      if (res.ok) {return;}
    } catch {}
    await sleep(250);
  }
  throw new Error(`Timed out waiting for workerd at ${baseUrl}`);
}

function measureBundleGzipMiB() {
  const safePath = fs.existsSync("/opt/homebrew/bin/git")
    ? `/opt/homebrew/bin:${process.env.PATH || ""}`
    : process.env.PATH || "";
  const out = execFileSync("npx", ["wrangler", "deploy", "--dry-run", "--outdir", "/tmp/spore-net-mp/dry-run"], {
    cwd: REPO,
    encoding: "utf8",
    env: { ...process.env, PATH: safePath, CI: "1", WRANGLER_SEND_METRICS: "false" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const m = /Total Upload:\s*([0-9.]+)\s*KiB\s*\/\s*gzip:\s*([0-9.]+)\s*KiB/i.exec(out);
  if (!m) {throw new Error(`Could not parse bundle size from wrangler output:\n${out.slice(0, 600)}`);}
  const rawKiB = Number(m[1]);
  const gzipKiB = Number(m[2]);
  return {
    rawKiB,
    gzipKiB,
    gzipMiB: Number((gzipKiB / 1024).toFixed(3)),
    underLimit: gzipKiB / 1024 < 9.0,
  };
}

async function runLiveVerification() {
  fs.mkdirSync("/tmp/spore-net-mp", { recursive: true });
  const bundleSize = measureBundleGzipMiB();
  if (!bundleSize.underLimit) {
    throw new Error(`Bundle gzip ${bundleSize.gzipMiB} MiB exceeds 9.0 MiB limit`);
  }

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const persistDir = path.join("/tmp/spore-net-mp", `workerd-${Date.now()}-${port}`);
  fs.mkdirSync(persistDir, { recursive: true });
  const safePath = fs.existsSync("/opt/homebrew/bin/git")
    ? `/opt/homebrew/bin:${process.env.PATH || ""}`
    : process.env.PATH || "";

  const logs = [];
  const child = spawn(
    "npx",
    [
      "wrangler",
      "dev",
      "--local",
      "--ip",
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
    }
  );
  child.stdout.on("data", (d) => logs.push(String(d)));
  child.stderr.on("data", (d) => logs.push(String(d)));

  let browser = null;
  try {
    await waitForWorkerd(baseUrl, child, logs, 45_000);

    const iceRes = await fetch(`${baseUrl}/api/mp/ice`, { method: "POST" }).then((r) => r.json());
    if (!iceRes.ok || !Array.isArray(iceRes.iceServers) || iceRes.iceServers.length === 0) {
      throw new Error(`ICE config failed: ${JSON.stringify(iceRes)}`);
    }

    browser = await chromium.launch({
      channel: "chrome",
      args: [
        "--disable-features=WebRtcHideLocalIpsWithMdns",
        "--force-webrtc-ip-handling-policy=default",
      ],
    });
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      serviceWorkers: "block",
      permissions: ["microphone"],
    });
    const pageA = await ctx.newPage();
    const pageB = await ctx.newPage();
    await pageB.setViewportSize({ width: 390, height: 844 });
    pageA.setDefaultTimeout(25_000);
    pageB.setDefaultTimeout(25_000);

    const consoleErrors = [];
    pageA.on("console", (m) => { if (m.type() === "error") {consoleErrors.push(`A:${m.text()}`);} });
    pageB.on("console", (m) => { if (m.type() === "error") {consoleErrors.push(`B:${m.text()}`);} });
    pageA.on("pageerror", (e) => consoleErrors.push(`A-err:${e.message}`));
    pageB.on("pageerror", (e) => consoleErrors.push(`B-err:${e.message}`));

    const room = "e2e-arena";
    const resA = await pageA.goto(`${baseUrl}/apps/acoyfellow/sporenet/?room=${room}&peer=alice&box=sporenet`, { waitUntil: "domcontentloaded" });
    const resB = await pageB.goto(`${baseUrl}/apps/acoyfellow/sporenet/?room=${room}&peer=bob&box=sporenet`, { waitUntil: "domcontentloaded" });
    if (!resA || resA.status() !== 200 || !resB || resB.status() !== 200) {
      throw new Error(`Unexpected /apps/acoyfellow/sporenet status: A=${resA?.status()} B=${resB?.status()}`);
    }

    try {
      await pageA.waitForFunction(() => window.__SPORENET__?.rtcOpenPeers?.includes("bob"), null, { timeout: 8_000 });
      await pageB.waitForFunction(() => window.__SPORENET__?.rtcOpenPeers?.includes("alice"), null, { timeout: 8_000 });
    } catch (err) {
      const inspectPc = () => {
        const out = {};
        for (const [k, pc] of (window.__SPORENET__?.pcs || new Map()).entries()) {
          out[k] = {
            sig: pc.signalingState,
            ice: pc.iceConnectionState,
            conn: pc.connectionState,
            gather: pc.iceGatheringState,
            hasLocal: Boolean(pc.localDescription),
            hasRemote: Boolean(pc.remoteDescription),
            localCands: String(pc.localDescription?.sdp || "").split("\n").filter((l) => l.includes("candidate")).slice(0, 6),
            remoteCands: String(pc.remoteDescription?.sdp || "").split("\n").filter((l) => l.includes("candidate")).slice(0, 6),
          };
        }
        return { wsOpen: window.__SPORENET__?.wsOpen, rtcOpen: window.__SPORENET__?.rtcOpenPeers, pcs: out };
      };
      const stA = await pageA.evaluate(inspectPc);
      const stB = await pageB.evaluate(inspectPc);
      const stats = await fetch(`${baseUrl}/api/mp/${room}/stats?box=sporenet`).then((r) => r.json()).catch((e) => ({ err: String(e) }));
      throw new Error(`${err.message}\nA=${JSON.stringify(stA)}\nB=${JSON.stringify(stB)}\nstats=${JSON.stringify(stats)}\nconsole=${JSON.stringify(consoleErrors)}`);
    }

    const overflowDesktop = await pageA.evaluate(() => ({
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      ok: document.documentElement.scrollWidth <= window.innerWidth,
    }));
    const overflowMobile = await pageB.evaluate(() => ({
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      ok: document.documentElement.scrollWidth <= window.innerWidth,
    }));

    const udpSent = await pageA.evaluate(() => {
      const results = [];
      for (let i = 1; i <= 5; i += 1) {
        results.push(window.__SPORENET_API__.sendUdpDatagram(JSON.stringify({ x: 100 + i * 20, y: 120, n: i })));
      }
      return results;
    });

    await pageB.waitForFunction(() => (window.__SPORENET__?.rtcDatagramsReceived?.length || 0) >= 5, { timeout: 15_000 });

    await pageB.evaluate(() => {
      window.__SPORENET_API__.sendTcpStream("reliable-tcp-msg-1");
      window.__SPORENET_API__.sendTcpStream("reliable-tcp-msg-2");
    });
    await pageA.waitForFunction(() => (window.__SPORENET__?.tcpStreamsReceived?.length || 0) >= 2, { timeout: 15_000 });

    const h3BurstRes = await pageA.evaluate(() =>
      window.__SPORENET_API__.sendHttp3Datagram(JSON.stringify({ x: 320, y: 90, burst: "h3-ok" }))
    );
    await pageB.waitForFunction(() => (window.__SPORENET__?.doDatagramsReceived?.length || 0) >= 1, { timeout: 15_000 });

    const guestExec = await fetch(`${baseUrl}/api/exec?box=sporenet`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd: "tcc -run /workspace/game_server.c", timeoutMs: 25_000 }),
    }).then((r) => r.json());

    if (!guestExec.ok || Number(guestExec.exitCode) !== 0 || !String(guestExec.stdout || "").includes("SPORENET_GUEST_OK")) {
      throw new Error(`Linux 7.3 guest game_server.c failed: ${JSON.stringify(guestExec)}`);
    }

    await pageA.waitForFunction(
      () =>
        (window.__SPORENET__?.doDatagramsReceived || []).some((d) => String(d.text || "").includes("tcc-linux-7.3")) &&
        (window.__SPORENET__?.tcpStreamsReceived || []).some((s) => String(s.payload || "").includes("checkpoint:linux-guest-tick-1")),
      { timeout: 15_000 }
    );

    const peerAState = await pageA.evaluate(() => ({
      peerId: window.__SPORENET__.peerId,
      wsOpen: window.__SPORENET__.wsOpen,
      rtcOpenPeers: window.__SPORENET__.rtcOpenPeers,
      rtcChannelProps: window.__SPORENET__.rtcChannels.bob
        ? {
            ordered: window.__SPORENET__.rtcChannels.bob.ordered,
            maxRetransmits: window.__SPORENET__.rtcChannels.bob.maxRetransmits,
            readyState: window.__SPORENET__.rtcChannels.bob.readyState,
          }
        : null,
      tcpStreamsReceived: window.__SPORENET__.tcpStreamsReceived.length,
      doDatagramsReceived: window.__SPORENET__.doDatagramsReceived.length,
      sawGuestDgram: window.__SPORENET__.doDatagramsReceived.some((d) => String(d.text || "").includes("tcc-linux-7.3")),
      sawGuestStream: window.__SPORENET__.tcpStreamsReceived.some((s) => String(s.payload || "").includes("checkpoint:linux-guest-tick-1")),
    }));

    const peerBState = await pageB.evaluate(() => ({
      peerId: window.__SPORENET__.peerId,
      wsOpen: window.__SPORENET__.wsOpen,
      rtcOpenPeers: window.__SPORENET__.rtcOpenPeers,
      rtcChannelProps: window.__SPORENET__.rtcChannels.alice
        ? {
            ordered: window.__SPORENET__.rtcChannels.alice.ordered,
            maxRetransmits: window.__SPORENET__.rtcChannels.alice.maxRetransmits,
            readyState: window.__SPORENET__.rtcChannels.alice.readyState,
          }
        : null,
      rtcDatagramsReceived: window.__SPORENET__.rtcDatagramsReceived.length,
      doDatagramsReceived: window.__SPORENET__.doDatagramsReceived.length,
    }));

    const roomStats = await fetch(`${baseUrl}/api/mp/${room}/stats?box=sporenet`).then((r) => r.json());

    const payload = {
      schemaVersion: "spore-net-e2e-v1",
      generatedAt: new Date().toISOString(),
      bundleSize,
      iceProvider: iceRes.provider,
      overflowProof: {
        desktop1440: overflowDesktop,
        mobile390: overflowMobile,
        allPassed: overflowDesktop.ok && overflowMobile.ok,
      },
      webrtcUdpProof: {
        peerA: peerAState,
        peerB: peerBState,
        udpSentCount: udpSent.length,
        allSentViaWebRtcUdp: udpSent.every((r) => r.via === "webrtc-udp"),
      },
      http3DgramBurst: h3BurstRes,
      linuxGuestProof: {
        cmd: "tcc -run /workspace/game_server.c",
        exitCode: guestExec.exitCode,
        stdout: String(guestExec.stdout || "").trim(),
        browserReceivedGuestDgram: peerAState.sawGuestDgram,
        browserReceivedGuestStream: peerAState.sawGuestStream,
      },
      doRoomStats: roomStats,
    };

    const receipt = await signReceipt(payload);
    fs.mkdirSync(path.dirname(RECEIPT_PATH), { recursive: true });
    fs.writeFileSync(RECEIPT_PATH, `${JSON.stringify(receipt, null, 2)}\n`);

    const report = [
      "# SporeNet — Live 2-Browser WebRTC UDP + Hibernatable WS TCP + Linux 7.3 `/mnt/net` Proof",
      "",
      `- **Generated:** ${payload.generatedAt}`,
      `- **Ed25519 Receipt SHA-256:** \`${receipt.payloadSha256}\``,
      `- **Worker Bundle Gzip:** \`${bundleSize.gzipMiB} MiB\` (\`${bundleSize.gzipKiB} KiB\` < 9.0 MiB)`,
      `- **WebRTC True UDP DataChannel:** \`ordered=${peerAState.rtcChannelProps?.ordered}\`, \`maxRetransmits=${peerAState.rtcChannelProps?.maxRetransmits}\`, \`readyState=${peerAState.rtcChannelProps?.readyState}\`, Alice→Bob UDP packets: \`${peerBState.rtcDatagramsReceived}/5\``,
      `- **Reliable WS TCP Stream:** Bob→Alice received \`${peerAState.tcpStreamsReceived}\` messages (including Linux guest checkpoint)`,
      `- **HTTP/3 DO Datagram Burst:** \`POST /api/mp/${room}/dgram\` delivered=\`${h3BurstRes.delivered}\`, Bob DO-dgram RX=\`${peerBState.doDatagramsReceived}\``,
      `- **Linux 7.3 C99 Guest (\`tcc -run /workspace/game_server.c\`):** \`${payload.linuxGuestProof.stdout}\` · Browser received guest UDP=\`${peerAState.sawGuestDgram}\`, guest TCP=\`${peerAState.sawGuestStream}\``,
      `- **UI Overflow Proof:** desktop-1440 \`${overflowDesktop.scrollWidth}/${overflowDesktop.innerWidth}px\` · mobile-390 \`${overflowMobile.scrollWidth}/${overflowMobile.innerWidth}px\``,
      "",
    ].join("\n");
    fs.writeFileSync(REPORT_PATH, report);
    console.log(report);
  } finally {
    if (browser) {await browser.close().catch(() => {});}
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {}
    try {
      fs.rmSync(persistDir, { recursive: true, force: true });
    } catch {}
  }
}

async function verifySavedReceipt() {
  if (!fs.existsSync(RECEIPT_PATH)) {
    throw new Error(`Missing SporeNet receipt: ${RECEIPT_PATH}`);
  }
  const receipt = JSON.parse(fs.readFileSync(RECEIPT_PATH, "utf8"));
  const sig = await verifyReceipt(receipt);
  if (!sig.ok) {throw new Error(`Receipt verification failed: ${sig.error}`);}
  const p = receipt.payload;
  if (!p?.bundleSize?.underLimit || Number(p.bundleSize.gzipMiB) >= 9.0) {
    throw new Error(`Bundle gzip ${p?.bundleSize?.gzipMiB} MiB exceeds 9.0 MiB`);
  }
  if (!p?.overflowProof?.allPassed) {throw new Error("Overflow proof failed");}
  if (!p?.webrtcUdpProof?.allSentViaWebRtcUdp) {throw new Error("WebRTC UDP datagrams did not flow over RTCDataChannel");}
  if (p?.webrtcUdpProof?.peerA?.rtcChannelProps?.ordered !== false) {throw new Error("RTCDataChannel must be unordered (ordered=false)");}
  if (p?.webrtcUdpProof?.peerA?.rtcChannelProps?.maxRetransmits !== 0) {throw new Error("RTCDataChannel must be unreliable (maxRetransmits=0)");}
  if ((p?.webrtcUdpProof?.peerB?.rtcDatagramsReceived || 0) < 5) {throw new Error("Expected >=5 WebRTC UDP datagrams received");}
  if (!p?.linuxGuestProof?.browserReceivedGuestDgram || !p?.linuxGuestProof?.browserReceivedGuestStream) {
    throw new Error("Browser did not receive live Linux 7.3 guest /mnt/net broadcasts");
  }
  console.log("VERIFIED SPORENET DUAL-PLANE UDP+TCP RECEIPT");
  console.log(`Receipt SHA-256 (Ed25519): ${receipt.payloadSha256}`);
  console.log(`Bundle Gzip: ${p.bundleSize.gzipMiB} MiB (${p.bundleSize.gzipKiB} KiB < 9.0 MiB)`);
  console.log(`WebRTC UDP: ordered=${p.webrtcUdpProof.peerA.rtcChannelProps.ordered} maxRetransmits=${p.webrtcUdpProof.peerA.rtcChannelProps.maxRetransmits} rx=${p.webrtcUdpProof.peerB.rtcDatagramsReceived}/5`);
  console.log(`Linux 7.3 Guest (/mnt/net): ${p.linuxGuestProof.stdout} (browserSawDgram=${p.linuxGuestProof.browserReceivedGuestDgram}, browserSawStream=${p.linuxGuestProof.browserReceivedGuestStream})`);
}

if (process.argv.includes("--verify")) {
  await verifySavedReceipt();
} else {
  await runLiveVerification();
}
