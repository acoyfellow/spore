const SLASH = String.fromCharCode(47);
const SPORE_HOST = ["https:", "", "spore.customer0.dev"].join(SLASH);

export const SPORENET_GAME_SERVER_C = `#include <stdio.h>
#include <string.h>

static int read_file_lines(const char *path, char *out, size_t max_len) {
  FILE *f = fopen(path, "r");
  if (!f) return -1;
  size_t n = fread(out, 1, max_len - 1, f);
  out[n] = 0;
  fclose(f);
  int lines = 0;
  for (size_t i = 0; i < n; i++) {
    if (out[i] == '\\n') lines++;
  }
  return lines;
}

static int write_text(const char *path, const char *msg) {
  FILE *f = fopen(path, "w");
  if (!f) return -1;
  fputs(msg, f);
  fclose(f);
  return 0;
}

int main(void) {
  char dgram_buf[4096];
  char stream_buf[4096];
  int dgram_lines = read_file_lines("/mnt/net/dgram", dgram_buf, sizeof(dgram_buf));
  int stream_lines = read_file_lines("/mnt/net/stream", stream_buf, sizeof(stream_buf));
  if (dgram_lines < 0 || stream_lines < 0) {
    fprintf(stderr, "SPORENET_ERR: /mnt/net unavailable\\n");
    return 1;
  }
  char tick_msg[256];
  snprintf(
    tick_msg,
    sizeof(tick_msg),
    "{\\"tick\\":1,\\"engine\\":\\"tcc-linux-7.3\\",\\"dgramsRead\\":%d,\\"streamsRead\\":%d}\\n",
    dgram_lines,
    stream_lines
  );
  if (write_text("/mnt/net/dgram", tick_msg) != 0) {
    fprintf(stderr, "SPORENET_ERR: write /mnt/net/dgram failed\\n");
    return 1;
  }
  if (write_text("/mnt/net/stream", "checkpoint:linux-guest-tick-1\\n") != 0) {
    fprintf(stderr, "SPORENET_ERR: write /mnt/net/stream failed\\n");
    return 1;
  }
  printf("SPORENET_GUEST_OK dgrams=%d streams=%d\\n", dgram_lines, stream_lines);
  return 0;
}
`;

export const SPORENET_RUN_SH = [
  "#!/bin/sh",
  "set -eu",
  "cat /mnt/net/room",
  "tcc -run /workspace/game_server.c",
  "cat /mnt/net/outbox",
  "cat /mnt/net/stats",
  "",
].join("\n");

export function buildSporeNetIndexHtml({ boxName = "sporenet", defaultRoom = "sporenet-arena" } = {}) {
  const safeBox = String(boxName || "sporenet").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "sporenet";
  const safeRoom = String(defaultRoom || "sporenet-arena").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) || "sporenet-arena";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>SporeNet · Dual-Plane UDP + TCP Multiplayer Transport</title>
<style>
:root {
  --bg: #070b14;
  --surface: #0f172a;
  --surface-2: #16213a;
  --border: #253659;
  --text: #f1f5f9;
  --muted: #94a3b8;
  --udp: #22d3ee;
  --tcp: #f59e0b;
  --ok: #34d399;
  --warn: #fb7185;
  --mono: ui-monospace, SFMono-Regular, Menlo, monospace;
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; max-width: 100%; overflow-x: clip; background: var(--bg); color: var(--text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
.wrap { max-width: 1080px; margin: 0 auto; padding: 18px 14px 48px; display: grid; gap: 14px; }
header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; border-bottom: 1px solid var(--border); padding-bottom: 12px; }
h1 { margin: 0; font-size: clamp(18px, 3.2vw, 24px); letter-spacing: -0.02em; }
.badges { display: flex; flex-wrap: wrap; gap: 6px; }
.badge { padding: 4px 9px; border-radius: 999px; font: 700 11px/1.2 var(--mono); border: 1px solid var(--border); background: var(--surface); color: var(--muted); }
.badge.ok { color: var(--ok); border-color: rgba(52,211,153,0.45); }
.badge.udp { color: var(--udp); border-color: rgba(34,211,238,0.45); }
.badge.tcp { color: var(--tcp); border-color: rgba(245,158,11,0.45); }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr)); gap: 14px; min-width: 0; }
.card { border: 1px solid var(--border); border-radius: 10px; background: var(--surface); padding: 14px; display: flex; flex-direction: column; gap: 10px; min-width: 0; max-width: 100%; }
.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; min-width: 0; }
button { min-height: 34px; padding: 0 12px; border-radius: 7px; border: 1px solid var(--border); background: var(--surface-2); color: var(--text); font: 600 12px/1 var(--mono); cursor: pointer; }
button.primary { background: var(--udp); color: #04131c; border-color: var(--udp); }
input { min-height: 34px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--border); background: #050811; color: var(--text); font: 12px var(--mono); min-width: 0; max-width: 100%; flex: 1 1 140px; }
canvas { width: 100%; height: 240px; border-radius: 8px; border: 1px solid var(--border); background: #04070f; display: block; touch-action: none; }
pre { margin: 0; padding: 10px; border-radius: 8px; background: #04070f; border: 1px solid var(--border); color: #cbd5e1; font: 11.5px/1.45 var(--mono); max-height: 220px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; width: 100%; max-width: 100%; }
.kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(110px, 100%), 1fr)); gap: 8px; }
.kpi { background: #04070f; border: 1px solid var(--border); border-radius: 7px; padding: 8px 10px; }
.kpi-k { font: 10px var(--mono); color: var(--muted); text-transform: uppercase; }
.kpi-v { font: 700 16px var(--mono); margin-top: 3px; color: var(--udp); }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>SporeNet · Dual-Plane UDP + TCP Multiplayer</h1>
      <div style="font:12px var(--mono);color:var(--muted)" id="room-subtitle">Connecting...</div>
    </div>
    <div class="badges">
      <span id="badge-ws" class="badge">WS-TCP: init</span>
      <span id="badge-rtc" class="badge">WEBRTC-UDP: waiting peer</span>
      <span id="badge-h3" class="badge">DO-DGRAM: ready</span>
      <span id="badge-wt" class="badge">WEBTRANSPORT: probe</span>
    </div>
  </header>

  <section class="card">
    <div class="row">
      <canvas id="arena" width="640" height="240"></canvas>
    </div>
    <div class="row">
      <button id="btn-udp-ping" class="primary" type="button">Send UDP Datagram</button>
      <button id="btn-h3-burst" type="button">Send H3 DO Datagram</button>
      <button id="btn-guest-tick" type="button">Run C99 Linux /mnt/net/dgram</button>
      <button id="btn-open-peer" type="button">Open 2nd Peer Tab</button>
    </div>
    <div class="kpis">
      <div class="kpi"><div class="kpi-k">Peers</div><div class="kpi-v" id="k-peers">0</div></div>
      <div class="kpi"><div class="kpi-k">UDP RX (WebRTC)</div><div class="kpi-v" id="k-rtc-rx">0</div></div>
      <div class="kpi"><div class="kpi-k">DO Dgram RX</div><div class="kpi-v" id="k-do-rx">0</div></div>
      <div class="kpi"><div class="kpi-k">WS TCP RX</div><div class="kpi-v" id="k-tcp-rx">0</div></div>
      <div class="kpi"><div class="kpi-k">Active UDP Mode</div><div class="kpi-v" id="k-mode" style="font-size:12px">DO-DGRAM</div></div>
    </div>
  </section>

  <div class="grid">
    <section class="card">
      <div class="row">
        <strong style="font:700 12px var(--mono);color:var(--tcp)">RELIABLE TCP STREAM (HIBERNATABLE WS)</strong>
      </div>
      <form id="chat-form" class="row">
        <input id="chat-input" type="text" placeholder="Reliable ordered message over WS..." autocomplete="off">
        <button type="submit">Send TCP</button>
      </form>
      <pre id="log-stream">Waiting for reliable stream events...</pre>
    </section>

    <section class="card">
      <div class="row">
        <strong style="font:700 12px var(--mono);color:var(--udp)">DATAGRAM TELEMETRY &amp; /mnt/net/dgram</strong>
      </div>
      <pre id="log-dgram">Move pointer on arena or click Send UDP Datagram...</pre>
    </section>
  </div>
</div>

<script>
(() => {
  const qs = new URLSearchParams(location.search);
  const room = (qs.get("room") || "${safeRoom}").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) || "${safeRoom}";
  const peerParam = (qs.get("peer") || "p-" + Math.random().toString(36).slice(2, 7)).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24);
  const boxName = qs.get("box") || "${safeBox}";

  const state = {
    room,
    peerId: peerParam,
    peerSlot: 0,
    wsOpen: false,
    webTransportSupported: typeof WebTransport === "function",
    peers: [],
    rtcChannels: {},
    rtcOpenPeers: [],
    rtcDatagramsSent: 0,
    rtcDatagramsReceived: [],
    doDatagramsReceived: [],
    tcpStreamsReceived: [],
    positions: {},
    seq: 0,
  };
  window.__SPORENET__ = state;

  const badgeWs = document.getElementById("badge-ws");
  const badgeRtc = document.getElementById("badge-rtc");
  const badgeWt = document.getElementById("badge-wt");
  const subtitle = document.getElementById("room-subtitle");
  const logStream = document.getElementById("log-stream");
  const logDgram = document.getElementById("log-dgram");
  const canvas = document.getElementById("arena");
  const ctx = canvas.getContext("2d");

  subtitle.textContent = "room=" + room + " · peer=" + state.peerId + " · box=" + boxName;
  badgeWt.textContent = state.webTransportSupported ? "WEBTRANSPORT: adapter-ready" : "WEBTRANSPORT: fallback->UDP";

  function encodeFrame(seq, peerSlot, text) {
    const payload = new TextEncoder().encode(text);
    const out = new Uint8Array(14 + payload.byteLength);
    const view = new DataView(out.buffer);
    out[0] = 0x53;
    out[1] = 0x4e;
    out[2] = 1;
    out[3] = 3;
    view.setUint32(4, seq >>> 0, false);
    view.setUint32(8, Date.now() >>> 0, false);
    view.setUint16(12, peerSlot & 0xffff, false);
    out.set(payload, 14);
    return out;
  }

  function decodeFrame(buf) {
    const bytes = new Uint8Array(buf);
    if (bytes.byteLength < 14 || bytes[0] !== 0x53 || bytes[1] !== 0x4e) { return null; }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return {
      seq: view.getUint32(4, false),
      tsMs: view.getUint32(8, false),
      peerSlot: view.getUint16(12, false),
      text: new TextDecoder().decode(bytes.subarray(14)),
    };
  }

  function appendLog(el, line) {
    const prev = el.textContent.startsWith("Waiting") || el.textContent.startsWith("Move pointer") ? "" : el.textContent + "\\n";
    const lines = (prev + line).split("\\n").slice(-14);
    el.textContent = lines.join("\\n");
  }

  function updateKpis() {
    document.getElementById("k-peers").textContent = String(state.peers.length);
    document.getElementById("k-rtc-rx").textContent = String(state.rtcDatagramsReceived.length);
    document.getElementById("k-do-rx").textContent = String(state.doDatagramsReceived.length);
    document.getElementById("k-tcp-rx").textContent = String(state.tcpStreamsReceived.length);
    document.getElementById("k-mode").textContent = state.rtcOpenPeers.length > 0 ? "WEBRTC-UDP" : "DO-DGRAM";
    if (state.rtcOpenPeers.length > 0) {
      badgeRtc.textContent = "WEBRTC-UDP: open (" + state.rtcOpenPeers.length + ")";
      badgeRtc.className = "badge udp";
    }
    drawArena();
  }

  function drawArena() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "rgba(37,54,89,0.5)";
    for (let x = 0; x < canvas.width; x += 40) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke();
    }
    for (const [pid, pos] of Object.entries(state.positions)) {
      ctx.fillStyle = pid === state.peerId ? "#22d3ee" : "#f59e0b";
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#f1f5f9";
      ctx.font = "11px monospace";
      ctx.fillText(pid + " (" + pos.via + ")", pos.x + 12, pos.y + 4);
    }
  }

  const pcs = new Map();
  state.pcs = pcs;
  const pendingIce = new Map();
  const isLoopback = location.hostname === "127.0.0.1" || location.hostname === "localhost";
  let iceServers = isLoopback ? [] : [{ urls: ["stun:stun.cloudflare.com:3478"] }];
  if (!isLoopback) {
    fetch("/api/mp/ice", { method: "POST" })
      .then((r) => r.json())
      .then((d) => { if (Array.isArray(d.iceServers)) { iceServers = d.iceServers; } })
      .catch(() => {});
  }

  const wsProto = location.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(wsProto + String.fromCharCode(47, 47) + location.host + "/ws/mp/" + encodeURIComponent(room) + "?peer=" + encodeURIComponent(state.peerId) + "&box=" + encodeURIComponent(boxName));
  ws.binaryType = "arraybuffer";

  function wireDataChannel(remotePeerId, dc) {
    dc.binaryType = "arraybuffer";
    state.rtcChannels[remotePeerId] = {
      label: dc.label,
      ordered: dc.ordered,
      maxRetransmits: dc.maxRetransmits,
      readyState: dc.readyState,
      dc,
    };
    dc.onopen = () => {
      state.rtcChannels[remotePeerId].readyState = "open";
      if (!state.rtcOpenPeers.includes(remotePeerId)) { state.rtcOpenPeers.push(remotePeerId); }
      appendLog(logDgram, "[WEBRTC-UDP OPEN] peer=" + remotePeerId + " ordered=" + dc.ordered + " maxRetransmits=" + dc.maxRetransmits);
      updateKpis();
    };
    dc.onclose = () => {
      state.rtcChannels[remotePeerId].readyState = "closed";
      state.rtcOpenPeers = state.rtcOpenPeers.filter((p) => p !== remotePeerId);
      updateKpis();
    };
    dc.onmessage = (ev) => {
      const f = decodeFrame(ev.data);
      if (!f) { return; }
      state.rtcDatagramsReceived.push({ from: remotePeerId, seq: f.seq, text: f.text, ordered: dc.ordered, maxRetransmits: dc.maxRetransmits });
      try {
        const parsed = JSON.parse(f.text);
        if (typeof parsed.x === "number" && typeof parsed.y === "number") {
          state.positions[remotePeerId] = { x: parsed.x, y: parsed.y, via: "UDP" };
        }
      } catch {}
      appendLog(logDgram, "[UDP RX <- " + remotePeerId + "] seq=" + f.seq + " " + f.text);
      updateKpis();
    };
  }

  function ensurePeerConnection(remotePeerId, initiate) {
    if (remotePeerId === state.peerId) { return null; }
    let pc = pcs.get(remotePeerId);
    if (!pc) {
      pc = new RTCPeerConnection({ iceServers });
      pcs.set(remotePeerId, pc);
      pc.onicecandidate = (ev) => {
        if (ev.candidate && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "rtc_ice", to: remotePeerId, candidate: ev.candidate }));
        }
      };
      pc.ondatachannel = (ev) => {
        wireDataChannel(remotePeerId, ev.channel);
      };
    }
    if (initiate && !state.rtcChannels[remotePeerId]) {
      const dc = pc.createDataChannel("sporenet-udp", { ordered: false, maxRetransmits: 0 });
      wireDataChannel(remotePeerId, dc);
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer).then(() => offer))
        .then((offer) => {
          ws.send(JSON.stringify({ type: "rtc_offer", to: remotePeerId, sdp: offer }));
          state.debugSentOffer = (state.debugSentOffer || 0) + 1;
        })
        .catch((err) => { console.error("RTC_OFFER_ERR", String(err)); });
    }
    return pc;
  }

  function syncWebRtcPeers() {
    for (const p of state.peers) {
      if (p.peerId === state.peerId) { continue; }
      const initiate = state.peerId < p.peerId;
      ensurePeerConnection(p.peerId, initiate);
    }
  }

  ws.onopen = () => {
    state.wsOpen = true;
    badgeWs.textContent = "WS-TCP: open";
    badgeWs.className = "badge ok";
  };

  ws.onmessage = async (ev) => {
    if (ev.data instanceof ArrayBuffer) {
      const f = decodeFrame(ev.data);
      if (f) {
        state.doDatagramsReceived.push(f);
        try {
          const parsed = JSON.parse(f.text);
          if (typeof parsed.x === "number" && typeof parsed.y === "number") {
            state.positions["slot-" + f.peerSlot] = { x: parsed.x, y: parsed.y, via: "DO" };
          }
        } catch {}
        appendLog(logDgram, "[DO-DGRAM RX] slot=" + f.peerSlot + " seq=" + f.seq + " " + f.text);
        updateKpis();
      }
      return;
    }
    const msg = JSON.parse(ev.data);
    if (msg.type === "welcome") {
      state.peerId = msg.peerId;
      state.peerSlot = msg.peerSlot;
      state.peers = msg.peers || [];
      subtitle.textContent = "room=" + room + " · peer=" + state.peerId + " (slot " + state.peerSlot + ")";
      syncWebRtcPeers();
      updateKpis();
      return;
    }
    if (msg.type === "peer_joined" || msg.type === "peer_left") {
      state.peers = msg.peers || [];
      syncWebRtcPeers();
      updateKpis();
      return;
    }
    if (msg.type === "rtc_offer") {
      const pc = ensurePeerConnection(msg.from, false);
      if (pc) {
        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        for (const cand of (pendingIce.get(msg.from) || [])) {
          await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
        pendingIce.delete(msg.from);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        ws.send(JSON.stringify({ type: "rtc_answer", to: msg.from, sdp: answer }));
      }
      return;
    }
    if (msg.type === "rtc_answer") {
      const pc = pcs.get(msg.from);
      if (pc && pc.signalingState === "have-local-offer") {
        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        for (const cand of (pendingIce.get(msg.from) || [])) {
          await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
        pendingIce.delete(msg.from);
      }
      return;
    }
    if (msg.type === "rtc_ice" && msg.candidate) {
      const pc = ensurePeerConnection(msg.from, false);
      if (pc && pc.remoteDescription) {
        await pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
      } else {
        const list = pendingIce.get(msg.from) || [];
        list.push(msg.candidate);
        pendingIce.set(msg.from, list);
      }
      return;
    }
    if (msg.type === "stream") {
      state.tcpStreamsReceived.push(msg);
      appendLog(logStream, "[TCP <- " + msg.from + "] " + JSON.stringify(msg.payload));
      updateKpis();
    }
  };

  function sendUdpDatagram(text) {
    state.seq += 1;
    const frame = encodeFrame(state.seq, state.peerSlot, text);
    let sentRtc = 0;
    for (const pid of state.rtcOpenPeers) {
      const entry = state.rtcChannels[pid];
      if (entry && entry.dc && entry.dc.readyState === "open") {
        entry.dc.send(frame);
        state.rtcDatagramsSent += 1;
        sentRtc += 1;
      }
    }
    if (sentRtc === 0 && ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 16384) {
      ws.send(frame);
    }
    return { seq: state.seq, via: sentRtc > 0 ? "webrtc-udp" : "do-dgram", sentRtc };
  }

  function sendTcpStream(text) {
    if (ws.readyState !== WebSocket.OPEN) { return false; }
    ws.send(JSON.stringify({ type: "stream", payload: text, seq: ++state.seq }));
    appendLog(logStream, "[TCP -> room] " + text);
    return true;
  }

  async function sendHttp3Datagram(text) {
    const res = await fetch("/api/mp/" + encodeURIComponent(room) + "/dgram?box=" + encodeURIComponent(boxName), {
      method: "POST",
      headers: { "content-type": "application/json", "x-spore-peer": state.peerId },
      body: JSON.stringify({ seq: ++state.seq, payload: text }),
    });
    return res.json();
  }

  window.__SPORENET_API__ = { sendUdpDatagram, sendTcpStream, sendHttp3Datagram };

  canvas.addEventListener("pointermove", (ev) => {
    const r = canvas.getBoundingClientRect();
    const x = Math.round(((ev.clientX - r.left) / r.width) * canvas.width);
    const y = Math.round(((ev.clientY - r.top) / r.height) * canvas.height);
    state.positions[state.peerId] = { x, y, via: state.rtcOpenPeers.length > 0 ? "UDP" : "DO" };
    sendUdpDatagram(JSON.stringify({ x, y }));
    drawArena();
  });

  document.getElementById("btn-udp-ping").addEventListener("click", () => {
    const r = sendUdpDatagram(JSON.stringify({ ping: Date.now(), from: state.peerId }));
    appendLog(logDgram, "[TX " + r.via + "] seq=" + r.seq);
  });
  document.getElementById("btn-h3-burst").addEventListener("click", async () => {
    const r = await sendHttp3Datagram(JSON.stringify({ h3Burst: Date.now(), from: state.peerId }));
    appendLog(logDgram, "[H3-DGRAM TX] " + JSON.stringify(r));
  });
  document.getElementById("btn-guest-tick").addEventListener("click", async () => {
    appendLog(logDgram, "[LINUX 7.3] compiling & running /workspace/game_server.c over /mnt/net/dgram...");
    const res = await fetch("/api/exec?box=" + encodeURIComponent(boxName), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd: "tcc -run /workspace/game_server.c" }),
    });
    const d = await res.json();
    appendLog(logDgram, "[LINUX 7.3 OUT] " + String(d.stdout || d.stderr || JSON.stringify(d)).trim());
  });
  document.getElementById("btn-open-peer").addEventListener("click", () => {
    window.open(location.pathname + "?room=" + encodeURIComponent(room) + "&box=" + encodeURIComponent(boxName), "_blank");
  });
  document.getElementById("chat-form").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const inp = document.getElementById("chat-input");
    const val = inp.value.trim();
    if (!val) { return; }
    sendTcpStream(val);
    inp.value = "";
  });
})();
</script>
</body>
</html>
`;
}

export function buildSporeNetSeedFiles({ boxName = "sporenet", roomName = "" } = {}) {
  const cleanBox = String(boxName || "sporenet").trim() || "sporenet";
  const cleanRoom = String(roomName || (cleanBox === "sporenet" ? "sporenet-arena" : `${cleanBox}-room`)).trim();
  const readme = [
    `# ${cleanBox} — Dual-Plane UDP + TCP Multiplayer Transport`,
    "",
    "Unified multiplayer networking for Cloudflare Durable Objects & Linux 7.3 userland (zero containers):",
    "",
    "- **True wire-level UDP (`webrtc-datachannel`):** Browser-to-browser unordered, unreliable `RTCDataChannel({ ordered: false, maxRetransmits: 0 })` negotiated through the DO's Hibernatable WebSocket (`/ws/mp/:room`) + Cloudflare STUN/TURN (`POST /api/mp/ice`).",
    "- **DO-authoritative UDP datagram plane (`do-dgram` + `POST /api/mp/:room/dgram`):** 14-byte binary framing with MTU cap (1200 B), sequence & age stale-drop, backpressure shedding, and non-HoL HTTP/3 burst ingress.",
    "- **Reliable TCP/stream plane (`do-stream`):** Hibernatable WebSocket directly on the Spore DO.",
    "- **Linux 7.3 Plan 9 VFS (`/mnt/net/`):** Read/write `/mnt/net/dgram` and `/mnt/net/stream` from C99 (`/opt/bin/tcc`), QuickJS, or BusyBox `sh`.",
    "- **WebTransport-ready adapter:** Drop-in `createWebTransportAdapter()` targeting RFC 9221 QUIC `DATAGRAM` frames with zero userland API changes once `workerd` ships server-side WebTransport.",
    "",
    "## Try It",
    "```bash",
    `git clone ${SPORE_HOST}/git/${cleanBox}.git`,
    "tcc -run /workspace/game_server.c",
    "```",
    "",
  ].join("\n");

  const manifest = JSON.stringify(
    {
      name: cleanBox,
      owner: "spore",
      lab: "sporenet",
      title: `${cleanBox} · Dual-Plane UDP + TCP Multiplayer`,
      runtime: "linux-7.3-do+webrtc-udp+hibernatable-ws",
      image: "multiplayer",
      entry: "game_server.c",
      app: `${SPORE_HOST}/apps/acoyfellow/${cleanBox}/`,
      containers: 0,
    },
    null,
    2
  ) + "\n";

  return {
    "README.md": readme,
    "index.html": buildSporeNetIndexHtml({ boxName: cleanBox, defaultRoom: cleanRoom }),
    "game_server.c": SPORENET_GAME_SERVER_C,
    "run.sh": SPORENET_RUN_SH,
    "spore.json": manifest,
  };
}
