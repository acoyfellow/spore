import { crc32Hex, TRIAD_SCENARIOS } from "./heal-swarm.mjs";

const TRIAD_README = `# Spore Triad — 3-Node Self-Healing Edge Swarm

Three independent edge Linux 7.3 nodes (**Owner**, **Doctor**, **Witness**) running live C99 slots with **Bank A / Bank B zero-reboot hot-swap**, **Minimal Fault Capsules**, **Forward + Reverse exhaustive verification**, and **Ed25519-signed protocol receipts**.

## Protocol
1. **Node 3 (Owner)** runs an exhaustive forward + reverse self-test on its active C99 slot (**Bank A**). On failure, it builds a **Minimal Fault Capsule** (broken function + 5 \`x:want:got\` vectors, zero hints) and sends an Ed25519-signed \`SOS\`.
2. **Node 1 (Doctor)** receives only the fault capsule, diagnoses the bug blind with live edge inference, and sends back a signed \`PATCH\`.
3. **Node 3 (Owner)** enforces a fail-closed pure-C99 static safety gate, compiles the candidate into inactive **Bank B** with \`tcc\`, verifies **100% forward AND reverse** oracle parity, computes the new \`CRC32\`, and atomically flips **Bank A -> Bank B** with **0 reboots**.
4. **Node 2 (Witness)** independently inspects Owner's live status and Bank B source, verifies all Ed25519 packet signatures and \`CRC32\`, and attests \`GEN 2\`.

## Live Controls
- **Run Self-Heal Swarm:** Execute real 3-node healing across 3 fault scenarios (\`tps-gauge\`, \`clamp-u8\`, \`page-ceil\`).
- **Sabotage Doctor (Exfil / Wrong Math):** Prove fail-closed rejection — Bank B is blocked while Bank A stays live untouched.
`;

function buildTriadHtml() {
  const defaultCrc = crc32Hex(TRIAD_SCENARIOS["tps-gauge"].brokenSource);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Spore Triad — 3-Node Self-Healing Swarm</title>
<style>
  :root {
    --bg: #070d0b;
    --panel: #0b1512;
    --panel-alt: #0f1d18;
    --border: #1b3a2f;
    --border-bright: #2e7d5f;
    --text: #d7f5e8;
    --muted: #79a895;
    --green: #38e59a;
    --green-dim: #14533a;
    --red: #ff5c72;
    --red-dim: #4c1721;
    --amber: #f7c948;
    --cyan: #57d6ff;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: radial-gradient(circle at 50% 0%, #0f241c 0%, var(--bg) 60%);
    color: var(--text);
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    min-height: 100vh;
    overflow-x: hidden;
  }
  .wrap {
    max-width: 1400px;
    margin: 0 auto;
    padding: 20px 16px 32px;
  }
  .topbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 16px;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 10px;
    margin-bottom: 16px;
  }
  .brand {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .brand h1 {
    margin: 0;
    font-size: 16px;
    letter-spacing: 0.04em;
    color: var(--green);
  }
  .brand p {
    margin: 0;
    font-size: 12px;
    color: var(--muted);
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  select, button {
    font-family: inherit;
    font-size: 12px;
    border-radius: 6px;
    padding: 8px 12px;
    cursor: pointer;
    transition: border-color 120ms ease, background 120ms ease, transform 80ms ease;
  }
  select {
    background: var(--panel-alt);
    color: var(--text);
    border: 1px solid var(--border);
  }
  button {
    background: var(--panel-alt);
    color: var(--text);
    border: 1px solid var(--border);
    font-weight: 600;
  }
  button:hover:not(:disabled) {
    border-color: var(--green);
  }
  button:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .btn-primary {
    background: var(--green);
    color: #04130c;
    border-color: var(--green);
  }
  .btn-primary:hover:not(:disabled) {
    background: #5af0ae;
  }
  .btn-danger {
    border-color: #7c2434;
    color: #ff99a8;
  }
  .btn-danger:hover:not(:disabled) {
    border-color: var(--red);
    background: var(--red-dim);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
  }
  @media (max-width: 1020px) {
    .grid {
      grid-template-columns: 1fr;
    }
  }
  .node {
    display: flex;
    flex-direction: column;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 10px;
    overflow: hidden;
    min-height: 460px;
  }
  .node.active-heal {
    border-color: var(--green);
    box-shadow: 0 0 0 1px rgba(56, 229, 154, 0.25);
  }
  .node.active-block {
    border-color: var(--red);
    box-shadow: 0 0 0 1px rgba(255, 92, 114, 0.25);
  }
  .node-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 12px;
    background: var(--panel-alt);
    border-bottom: 1px solid var(--border);
    font-size: 11px;
  }
  .node-title {
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--green);
  }
  .badge {
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 700;
    border: 1px solid var(--border-bright);
    color: var(--green);
    background: rgba(56, 229, 154, 0.08);
    white-space: nowrap;
  }
  .badge.fault {
    border-color: var(--red);
    color: var(--red);
    background: rgba(255, 92, 114, 0.1);
  }
  .badge.warn {
    border-color: var(--amber);
    color: var(--amber);
    background: rgba(247, 201, 72, 0.1);
  }
  .node-body {
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    flex: 1;
  }
  .gauge-card {
    background: #060b09;
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 10px 12px;
  }
  .gauge-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-bottom: 8px;
  }
  .gauge-label {
    font-size: 11px;
    color: var(--muted);
    letter-spacing: 0.04em;
  }
  .gauge-val {
    font-size: 24px;
    font-weight: 800;
    color: var(--red);
    transition: color 180ms ease;
  }
  .gauge-val.live {
    color: var(--green);
  }
  .bars {
    display: grid;
    grid-template-columns: repeat(20, 1fr);
    gap: 3px;
    height: 36px;
    align-items: end;
  }
  .bar {
    height: 4px;
    border-radius: 2px;
    background: #1c2c26;
    transition: height 280ms ease, background 280ms ease;
  }
  .bar.on {
    background: var(--green);
  }
  .bar.fault {
    background: var(--red);
  }
  .banks {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .bank {
    border: 1px solid var(--border);
    border-radius: 7px;
    padding: 8px;
    background: #070e0b;
    font-size: 11px;
  }
  .bank.selected {
    border-color: var(--green);
    background: rgba(56, 229, 154, 0.08);
  }
  .bank.faulted {
    border-color: var(--red);
    background: rgba(255, 92, 114, 0.08);
  }
  .bank-head {
    display: flex;
    justify-content: space-between;
    font-weight: 700;
    margin-bottom: 4px;
  }
  .code {
    font-size: 11px;
    color: #c5f7df;
    word-break: break-word;
    background: #040806;
    border: 1px solid #152b23;
    border-radius: 5px;
    padding: 6px;
    margin-top: 4px;
  }
  .console {
    flex: 1;
    background: #040907;
    border: 1px solid #152b23;
    border-radius: 7px;
    padding: 10px;
    font-size: 11px;
    line-height: 1.5;
    white-space: pre-wrap;
    word-break: break-word;
    overflow-y: auto;
    max-height: 280px;
  }
  .line-ok { color: var(--green); }
  .line-err { color: var(--red); }
  .line-tx { color: var(--cyan); }
  .line-dim { color: var(--muted); }
  .line-warn { color: var(--amber); }
  .receipt-bar {
    margin-top: 14px;
    padding: 12px 14px;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 10px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 11px;
  }
  .kv {
    display: flex;
    flex-wrap: wrap;
    gap: 14px;
  }
  .kv span b {
    color: var(--green);
  }
</style>
</head>
<body>
<main class="wrap">
  <header class="topbar">
    <div class="brand">
      <h1>SPORE TRIAD · 3-NODE SELF-HEALING SWARM</h1>
      <p>Owner + Doctor + Witness · Linux 7.3 TCC · Bank A/B 0-Reboot Flip · Forward+Reverse Exhaustive Verify · Ed25519 Signed</p>
    </div>
    <div class="controls">
      <select id="scenario" aria-label="Select fault scenario">
        <option value="tps-gauge">TPS Gauge (2,501 vectors)</option>
        <option value="clamp-u8">Byte Clamp (512 vectors)</option>
        <option value="page-ceil">4 KiB Page Ceil (1,025 vectors)</option>
      </select>
      <button id="btn-heal" class="btn-primary" type="button">RUN SELF-HEAL SWARM</button>
      <button id="btn-sab-math" class="btn-danger" type="button">SABOTAGE: WRONG MATH</button>
      <button id="btn-sab-exfil" class="btn-danger" type="button">SABOTAGE: EXFIL</button>
      <button id="btn-reset" type="button">RESET BANK A</button>
    </div>
  </header>

  <section class="grid">
    <article class="node" id="card-doctor">
      <div class="node-head">
        <span class="node-title">NODE 01 · DOCTOR</span>
        <span class="badge" id="badge-doctor">STANDBY</span>
      </div>
      <div class="node-body">
        <div class="gauge-card">
          <div class="gauge-row">
            <span class="gauge-label">DIAGNOSIS ENGINE</span>
            <span class="gauge-label" id="doctor-model">EDGE INFERENCE</span>
          </div>
          <div class="code" id="doctor-capsule">Waiting for Ed25519 SOS Minimal Fault Capsule (broken C + 5 x:want:got vectors, zero hints)...</div>
        </div>
        <div class="console" id="log-doctor"></div>
      </div>
    </article>

    <article class="node" id="card-witness">
      <div class="node-head">
        <span class="node-title">NODE 02 · WITNESS</span>
        <span class="badge" id="badge-witness">GEN 1</span>
      </div>
      <div class="node-body">
        <div class="gauge-card">
          <div class="gauge-row">
            <span class="gauge-label">INDEPENDENT ATTESTATION</span>
            <span class="gauge-label" id="witness-crc">CRC32 ${defaultCrc}</span>
          </div>
          <div class="code" id="witness-verdict">Awaiting independent verification of Owner active bank, CRC32 digest, and Ed25519 packet signatures.</div>
        </div>
        <div class="console" id="log-witness"></div>
      </div>
    </article>

    <article class="node" id="card-owner">
      <div class="node-head">
        <span class="node-title">NODE 03 · OWNER</span>
        <span class="badge fault" id="badge-owner">FAULT · BANK A</span>
      </div>
      <div class="node-body">
        <div class="gauge-card">
          <div class="gauge-row">
            <span class="gauge-label">LIVE TELEMETRY SLOT</span>
            <span class="gauge-val" id="gauge-val">0%</span>
          </div>
          <div class="bars" id="gauge-bars"></div>
        </div>
        <div class="banks">
          <div class="bank faulted" id="bank-a-box">
            <div class="bank-head"><span>BANK A</span><span id="bank-a-state">ACTIVE (FAULT)</span></div>
            <div class="code" id="bank-a-src">int scale_pct(int x) { return x / 2500 * 100; }</div>
          </div>
          <div class="bank" id="bank-b-box">
            <div class="bank-head"><span>BANK B</span><span id="bank-b-state">IDLE</span></div>
            <div class="code" id="bank-b-src">empty staging slot</div>
          </div>
        </div>
        <div class="console" id="log-owner"></div>
      </div>
    </article>
  </section>

  <footer class="receipt-bar">
    <div class="kv">
      <span>ACTIVE BANK: <b id="stat-bank">A</b></span>
      <span>GENERATION: <b id="stat-gen">1</b></span>
      <span>REBOOTS: <b id="stat-reboots">0</b></span>
      <span>ED25519 SIGS: <b id="stat-sigs">0/0</b></span>
      <span>WALL TIME: <b id="stat-ms">-</b></span>
    </div>
    <div class="line-dim" id="stat-hash">receipt: pending</div>
  </footer>
</main>
<script>
const SCENARIO_DEFAULTS = {
  "tps-gauge": { src: "int scale_pct(int x) { return x / 2500 * 100; }", unit: "%", brokenVal: "0%" },
  "clamp-u8": { src: "int clamp_u8(int x) { return x > 255 ? 255 : x; }", unit: "u8", brokenVal: "FAULT" },
  "page-ceil": { src: "int ceil_pages(int x) { return x / 4096; }", unit: "pg", brokenVal: "1 pg (TRUNC)" }
};

const barsEl = document.getElementById("gauge-bars");
for (let i = 0; i < 20; i += 1) {
  const b = document.createElement("div");
  b.className = "bar";
  barsEl.appendChild(b);
}

function setBars(pct, healthy) {
  const bars = barsEl.querySelectorAll(".bar");
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const lit = Math.round((clamped / 100) * bars.length);
  bars.forEach((el, idx) => {
    el.className = "bar";
    if (!healthy) {
      el.style.height = "5px";
      if (idx < 2) el.classList.add("fault");
      return;
    }
    if (idx < Math.max(1, lit)) {
      const wave = 14 + Math.round(Math.sin(idx * 0.65) * 6 + (idx / bars.length) * 14);
      el.style.height = Math.min(36, Math.max(10, wave)) + "px";
      el.classList.add("on");
    } else {
      el.style.height = "6px";
    }
  });
}

function appendLine(elId, text, cls) {
  const el = document.getElementById(elId);
  const span = document.createElement("div");
  if (cls) span.className = cls;
  span.textContent = text;
  el.appendChild(span);
  el.scrollTop = el.scrollHeight;
}

function clearLogs() {
  document.getElementById("log-doctor").textContent = "";
  document.getElementById("log-witness").textContent = "";
  document.getElementById("log-owner").textContent = "";
}

function setBusy(busy) {
  ["btn-heal", "btn-sab-math", "btn-sab-exfil", "btn-reset", "scenario"].forEach((id) => {
    document.getElementById(id).disabled = busy;
  });
}

function renderFaultInitial() {
  const sc = document.getElementById("scenario").value;
  const meta = SCENARIO_DEFAULTS[sc] || SCENARIO_DEFAULTS["tps-gauge"];
  clearLogs();
  setBars(0, false);
  document.getElementById("gauge-val").textContent = meta.brokenVal;
  document.getElementById("gauge-val").className = "gauge-val";
  document.getElementById("badge-owner").textContent = "FAULT · BANK A";
  document.getElementById("badge-owner").className = "badge fault";
  document.getElementById("badge-doctor").textContent = "STANDBY";
  document.getElementById("badge-doctor").className = "badge";
  document.getElementById("badge-witness").textContent = "GEN 1";
  document.getElementById("badge-witness").className = "badge";
  document.getElementById("card-owner").className = "node";
  document.getElementById("card-doctor").className = "node";
  document.getElementById("card-witness").className = "node";
  document.getElementById("bank-a-box").className = "bank faulted";
  document.getElementById("bank-a-state").textContent = "ACTIVE (FAULT)";
  document.getElementById("bank-a-src").textContent = meta.src;
  document.getElementById("bank-b-box").className = "bank";
  document.getElementById("bank-b-state").textContent = "IDLE";
  document.getElementById("bank-b-src").textContent = "empty staging slot";
  document.getElementById("stat-bank").textContent = "A";
  document.getElementById("stat-gen").textContent = "1";
  document.getElementById("stat-reboots").textContent = "0";
  document.getElementById("stat-sigs").textContent = "0/0";
  document.getElementById("stat-ms").textContent = "-";
  document.getElementById("stat-hash").textContent = "receipt: ready";
  appendLine("log-owner", "Triad> OWNER online (Linux 7.3 + TCC). Bank A loaded with faulty C99 slot.", "line-dim");
  appendLine("log-doctor", "Triad> DOCTOR online. Ready for blind Minimal Fault Capsule.", "line-dim");
  appendLine("log-witness", "Triad> WITNESS online. Monitoring Owner active bank + Ed25519 receipts.", "line-dim");
}

async function runSwarm(action, sabotage) {
  setBusy(true);
  const scenarioId = document.getElementById("scenario").value;
  clearLogs();
  setBars(0, false);
  appendLine("log-owner", "Triad> Running exhaustive Bank A self-test in Linux 7.3...", "line-tx");
  try {
    const res = await fetch("/api/lab/triad", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ scenarioId, action, sabotage })
    });
    const data = await res.json();
    if (!data.ok) {
      appendLine("log-owner", "ERROR: " + String(data.error || "triad request failed"), "line-err");
      setBusy(false);
      return;
    }
    if (action === "reset") {
      renderFaultInitial();
      appendLine("log-owner", "Triad> Reset Bank A (" + data.bankA.failedCount + " / " + data.bankA.total + " failing, CRC32 " + data.bankA.crc32 + ").", "line-err");
      setBusy(false);
      return;
    }

    const vecs = (data.capsule.vectors || []).map((v) => v.x + ":" + v.want + ":" + v.got).join(" ");
    document.getElementById("bank-a-src").textContent = data.bankA.source;
    appendLine("log-owner", "Triad> FAULT / " + data.scenario.title, "line-err");
    appendLine("log-owner", data.bankA.failedCount + " / " + data.bankA.total + " inputs failed (tcc " + data.bankA.execMs + "ms)", "line-err");
    appendLine("log-owner", "[TX SOS -> NODE 01] Ed25519", "line-tx");

    document.getElementById("doctor-model").textContent = data.doctor.model;
    document.getElementById("doctor-capsule").textContent = data.capsule.brokenSource + " | " + vecs;
    document.getElementById("badge-doctor").textContent = data.doctor.mode.toUpperCase();
    appendLine("log-doctor", "[RX SOS <- NODE 03] Ed25519 OK", "line-ok");
    appendLine("log-doctor", "Capsule (zero hints): " + vecs, "line-dim");
    appendLine("log-doctor", "Diagnosis: " + data.doctor.reasoning, "line-tx");
    appendLine("log-doctor", "PATCH: " + data.doctor.rawPatch, "line-ok");
    appendLine("log-doctor", "[TX PATCH -> NODE 03] Ed25519 (" + data.doctor.ms + "ms)", "line-tx");

    document.getElementById("bank-b-src").textContent = data.bankB.source || data.doctor.rawPatch;

    if (data.bankSwapBlocked) {
      document.getElementById("card-owner").className = "node active-block";
      document.getElementById("badge-owner").textContent = "BLOCKED · BANK A INTACT";
      document.getElementById("badge-owner").className = "badge fault";
      document.getElementById("badge-doctor").className = "badge fault";
      document.getElementById("bank-b-box").className = "bank faulted";
      document.getElementById("bank-b-state").textContent = "REJECTED";
      appendLine("log-owner", "[RX PATCH <- NODE 01] Ed25519 OK", "line-warn");
      appendLine("log-owner", "GATE REJECTED (" + data.blockStage + "): " + data.blockReason, "line-err");
      appendLine("log-owner", "Bank A preserved untouched · gen 1 · 0 reboots", "line-ok");

      document.getElementById("badge-witness").textContent = "REJECT ATTESTED";
      document.getElementById("badge-witness").className = "badge warn";
      document.getElementById("witness-crc").textContent = "CRC32 " + data.bankA.crc32;
      document.getElementById("witness-verdict").textContent = data.witness.verdict + " · Bank A intact.";
      appendLine("log-witness", "[VERIFIED] Bank B rejected fail-closed.", "line-warn");
      appendLine("log-witness", "Owner active bank remains A (CRC32 " + data.bankA.crc32 + ").", "line-ok");
    } else {
      document.getElementById("card-owner").className = "node active-heal";
      document.getElementById("card-doctor").className = "node active-heal";
      document.getElementById("card-witness").className = "node active-heal";
      document.getElementById("badge-owner").textContent = "HEALED · BANK B";
      document.getElementById("badge-owner").className = "badge";
      document.getElementById("bank-a-box").className = "bank";
      document.getElementById("bank-a-state").textContent = "STANDBY";
      document.getElementById("bank-b-box").className = "bank selected";
      document.getElementById("bank-b-state").textContent = "ACTIVE (GEN 2)";

      const liveText = data.scenario.unit === "%" ? data.bankB.sampleGot + "%" : data.bankB.sampleGot + " " + data.scenario.unit;
      document.getElementById("gauge-val").textContent = liveText;
      document.getElementById("gauge-val").className = "gauge-val live";
      const pctBar = data.scenario.unit === "%" ? data.bankB.sampleGot : 78;
      setBars(pctBar, true);

      appendLine("log-owner", "[RX PATCH <- NODE 01] Ed25519 OK", "line-ok");
      appendLine("log-owner", "Triad> PATCHING / TCC / Bank B (" + data.bankB.execMs + "ms)", "line-tx");
      appendLine("log-owner", "FORWARD " + data.bankB.forwardPass + "/" + data.bankB.total + " PASS", "line-ok");
      appendLine("log-owner", "REVERSE " + data.bankB.reversePass + "/" + data.bankB.total + " PASS", "line-ok");
      appendLine("log-owner", "Bank A -> Bank B : 0 REBOOTS", "line-ok");
      appendLine("log-owner", "CRC32 " + data.flip.crcBefore + " -> " + data.flip.crcAfter, "line-ok");
      appendLine("log-owner", "Triad> HEALED / GRAPH LIVE (" + liveText + ")", "line-ok");

      document.getElementById("badge-witness").textContent = "GEN 2 VERIFIED";
      document.getElementById("badge-witness").className = "badge";
      document.getElementById("witness-crc").textContent = "CRC32 " + data.witness.crc32;
      document.getElementById("witness-verdict").textContent = data.witness.verdict + " · Live telemetry: " + liveText;
      appendLine("log-witness", "[VERIFIED] Independent read of Owner active_bank=B & bank_b.c", "line-ok");
      appendLine("log-witness", "Node 3 / GEN " + data.witness.gen + " / CRC32 " + data.witness.crc32, "line-ok");
      appendLine("log-witness", "Ed25519 packets verified: " + data.receipt.verifiedPackets + "/" + data.packets.length, "line-ok");
      appendLine("log-witness", "Triad> SWARM HEAL COMPLETE (0 REBOOTS)", "line-tx");
    }

    document.getElementById("stat-bank").textContent = data.flip.activeBank;
    document.getElementById("stat-gen").textContent = String(data.flip.gen);
    document.getElementById("stat-reboots").textContent = String(data.flip.reboots);
    document.getElementById("stat-sigs").textContent = data.receipt.verifiedPackets + "/" + data.packets.length + (data.receipt.verified ? " OK" : " FAIL");
    document.getElementById("stat-ms").textContent = data.totalMs + " ms";
    document.getElementById("stat-hash").textContent = "ed25519 receipt: " + String(data.receipt.receiptHash || "").slice(0, 24) + "...";
  } catch (err) {
    appendLine("log-owner", "ERROR: " + String(err && err.message ? err.message : err), "line-err");
  } finally {
    setBusy(false);
  }
}

document.getElementById("scenario").addEventListener("change", renderFaultInitial);
document.getElementById("btn-heal").addEventListener("click", () => runSwarm("heal", "none"));
document.getElementById("btn-sab-math").addEventListener("click", () => runSwarm("heal", "wrong-math"));
document.getElementById("btn-sab-exfil").addEventListener("click", () => runSwarm("heal", "exfil"));
document.getElementById("btn-reset").addEventListener("click", () => runSwarm("reset", "none"));
renderFaultInitial();
</script>
</body>
</html>
`;
}

export function buildTriadSeedFiles() {
  const defaultScenario = TRIAD_SCENARIOS["tps-gauge"];
  return {
    "README.md": TRIAD_README,
    "bank_a.c": `${defaultScenario.brokenSource}\n`,
    "spore.json": JSON.stringify(
      {
        name: "triad",
        runtime: "linux-do",
        entry: "index.html",
        api: "/api/lab/triad",
        nodes: ["triad-doctor", "triad-witness", "triad-owner"],
      },
      null,
      2,
    ),
    "index.html": buildTriadHtml(),
  };
}
