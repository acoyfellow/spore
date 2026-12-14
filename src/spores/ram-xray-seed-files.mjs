const README_MD = `# RAM X-Ray Arena — Blind Memory Introspection & Bitproof Freeze

Outside-the-guest neural introspection running directly over a live **Linux 7.3 aarch64 Durable Object** linear memory buffer (\`this.vm.kernel.memory.buffer\`) with zero guest agents, zero \`System.map\`, and zero containers.

## What Runs Live Here
1. **Blind Linear-RAM Scan:** Reads raw 4 KB pages from the host side and compares discovered processes against guest \`ps\`.
2. **<=43 KB Int8 Neural Scanner (100-Seed Randomized Structs):** Trains and evaluates blind across held-out unknown struct-layout seeds.
3. **<=8 KB Certified Ternary Bitproof RAM Guard:** Zero-multiply (\`multiplies = 0\`) certified policy scoring dirty pages + sub-ms freeze + Ed25519 receipt.
4. **Page-Level IFC Taint Tracking:** Catches raw, base64, hex, and single-byte XOR secret exfiltration in dirty RAM pages before egress.
5. **Shadow-Fork Speculation:** Mid-confidence anomalies silently fork into a canary honeypot to confirm malicious vs benign behavior.
6. **Immune Hot-Patch:** Trains a fresh <=8 KB Bitproof guard on a novel attack page, verifies 100% catch & 0% false positives on clean holdout, and promotes live.

## Files
- \`index.html\` — Live 2D 4 KB memory heatmap & interactive Red/Blue Arena
- \`attacks.c\` — Real C99 userland memory probe (compiles with \`tcc\`)
- \`bench.sh\` — In-box \`/proc\` ground-truth capture script
- \`spore.json\` — Spore manifest
`;

const ATTACKS_C = `#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

int main(void) {
  char buf[256];
  snprintf(buf, sizeof(buf), "spore-ram-probe pid=%d uid=%d", (int)getpid(), (int)getuid());
  puts(buf);
  return 0;
}
`;

const BENCH_SH = `#!/bin/sh
set -eu
uname -a
ps
wc -l /proc/mounts
`;

const SPORE_JSON = JSON.stringify(
  {
    name: "ram-xray-arena",
    title: "RAM X-Ray Arena · Bitproof Memory Freeze",
    runtime: "linux-7.3-do",
    entry: "index.html",
    zeroContainers: true,
    goldenPath: "ram-xray-bitproof-freeze",
  },
  null,
  2
);

const INDEX_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>RAM X-Ray Arena · Spore</title>
<style>
:root { color-scheme: light; --bg: #fafafa; --card: #ffffff; --ink: #111815; --muted: #5b6861; --line: #e2e8e4; --ok: #15803d; --warn: #b45309; --bad: #b91c1c; }
* { box-sizing: border-box; }
body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--ink); line-height: 1.45; }
main { max-width: 960px; margin: 0 auto; padding: 20px 16px 40px; }
h1 { margin: 0 0 6px; font-size: 20px; letter-spacing: -0.02em; }
p.sub { margin: 0 0 16px; color: var(--muted); font-size: 13.5px; }
.bar { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
button { min-height: 36px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 13px; font-weight: 500; cursor: pointer; }
button.primary { background: var(--ink); color: #fff; border-color: var(--ink); }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; margin-bottom: 16px; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 14px; }
.card h2 { margin: 0 0 8px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
canvas { width: 100%; height: 140px; display: block; border-radius: 8px; border: 1px solid var(--line); background: #0d1210; }
pre { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; white-space: pre-wrap; word-break: break-word; max-height: 260px; overflow: auto; }
.pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11.5px; font-weight: 600; background: #e8f5ec; color: var(--ok); }
.pill.bad { background: #fdecec; color: var(--bad); }
.pill.warn { background: #fef3c7; color: var(--warn); }
</style>
</head>
<body>
<main>
  <h1>RAM X-Ray Arena <span id="status-pill" class="pill">READY</span></h1>
  <p class="sub">Blind outside-the-guest introspection over live Linux 7.3 Durable Object linear RAM (4 KB pages, &le;8 KB Bitproof, &le;43 KB Int8).</p>
  <div class="bar">
    <button id="btn-scan" class="primary" type="button">Scan Live Linux RAM</button>
    <button id="btn-rootkit" type="button">Hidden Rootkit + Freeze</button>
    <button id="btn-xor" type="button">XOR Secret Exfil (Page-IFC)</button>
    <button id="btn-shadow" type="button">Shadow-Fork Speculate</button>
    <button id="btn-bench" type="button">100-Seed Blind Struct Bench</button>
    <button id="btn-immune" type="button">Train &amp; Hot-Patch Immune Guard</button>
  </div>
  <div class="grid">
    <section class="card">
      <h2>Live 4 KB Page Heatmap</h2>
      <canvas id="heatmap" width="512" height="140"></canvas>
    </section>
    <section class="card">
      <h2>Verdict &amp; Telemetry</h2>
      <pre id="metrics">Click any action above to probe live Durable Object memory.</pre>
    </section>
  </div>
  <section class="card">
    <h2>Raw Proof Receipt</h2>
    <pre id="output">{}</pre>
  </section>
</main>
<script>
(function(){
  var pill = document.getElementById("status-pill");
  var metrics = document.getElementById("metrics");
  var output = document.getElementById("output");
  var canvas = document.getElementById("heatmap");
  var ctx = canvas.getContext("2d");

  function drawHeatmap(totalPages, nonZeroPages, frozen) {
    ctx.fillStyle = "#0d1210";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    var cols = 64;
    var rows = 16;
    var cw = canvas.width / cols;
    var ch = canvas.height / rows;
    var active = Math.min(cols * rows, Math.max(1, Math.round((nonZeroPages / Math.max(1, totalPages)) * cols * rows)));
    for (var i = 0; i < cols * rows; i++) {
      var x = (i % cols) * cw;
      var y = Math.floor(i / cols) * ch;
      if (frozen && i === Math.floor(active / 2)) {
        ctx.fillStyle = "#ef4444";
      } else if (i < active) {
        ctx.fillStyle = i % 7 === 0 ? "#4ade80" : "#15803d";
      } else {
        ctx.fillStyle = "#1a231f";
      }
      ctx.fillRect(x + 1, y + 1, cw - 2, ch - 2);
    }
  }

  async function runPost(path, body) {
    pill.textContent = "RUNNING";
    pill.className = "pill warn";
    var res = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body || {})
    });
    var data = await res.json();
    output.textContent = JSON.stringify(data, null, 2);
    var frozen = Boolean(data.frozen || (data.decision && data.decision.frozen));
    pill.textContent = frozen ? "FROZEN" : data.ok ? "VERIFIED" : "ERROR";
    pill.className = frozen ? "pill bad" : "pill";
    var scan = data.ramScan || {};
    drawHeatmap(scan.totalPages || 1024, scan.nonZeroPages || 256, frozen);
    var lines = [];
    if (scan.scannedBytes) lines.push("Scanned RAM: " + Math.round(scan.scannedBytes / 1024) + " KB (" + scan.nonZeroPages + "/" + scan.totalPages + " non-zero pages) in " + scan.scanMs + " ms");
    if (data.decision) lines.push("Decision: " + data.decision.vmState + " (" + data.decision.action + ") freezeMs=" + data.decision.freezeMs + "ms multiplies=" + data.decision.bitproof.multiplies);
    if (data.f1 !== undefined) lines.push("100-Seed Blind F1=" + data.f1 + " modelBytes=" + data.modelBytes + " avgScanMs=" + data.avgScanMsPerVm + "ms");
    if (data.verdict) lines.push("Shadow Verdict: " + data.verdict + " (" + data.speculationMs + "ms)");
    if (data.promoted !== undefined) lines.push("Immune Patch: promoted=" + data.promoted + " modelBytes=" + data.modelBytes + " catchRate=" + data.catchRate + " fp=" + data.falsePositives);
    metrics.textContent = lines.join("\\n") || "Completed.";
  }

  drawHeatmap(1024, 320, false);
  document.getElementById("btn-scan").addEventListener("click", function(){ runPost("/api/ram-xray/scan?box=ram-xray-arena", { windowMiB: 2 }); });
  document.getElementById("btn-rootkit").addEventListener("click", function(){ runPost("/api/ram-xray/scan?box=ram-xray-arena", { windowMiB: 2, simulateAttack: "hidden-rootkit" }); });
  document.getElementById("btn-xor").addEventListener("click", function(){ runPost("/api/ram-xray/scan?box=ram-xray-arena", { windowMiB: 2, simulateAttack: "xor-secret-exfil" }); });
  document.getElementById("btn-shadow").addEventListener("click", function(){ runPost("/api/ram-xray/speculate?box=ram-xray-arena", { mode: "malicious" }); });
  document.getElementById("btn-bench").addEventListener("click", function(){ runPost("/api/ram-xray/bench", { trainSeeds: 20, testSeeds: 80, processCount: 60 }); });
  document.getElementById("btn-immune").addEventListener("click", function(){ runPost("/api/ram-xray/immune-patch?box=ram-xray-arena", { signature: "novel_bpf_door_sig" }); });
})();
</script>
</body>
</html>
`;

export function buildRamXraySeedFiles() {
  return {
    "README.md": README_MD,
    "index.html": INDEX_HTML,
    "attacks.c": ATTACKS_C,
    "bench.sh": BENCH_SH,
    "spore.json": SPORE_JSON,
  };
}
