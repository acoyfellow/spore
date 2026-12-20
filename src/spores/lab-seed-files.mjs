import { MARIO_FREEZE_DSL, MARIO_POLICY_DSL, buildMarioVmCSource } from "./mario-vm.mjs";
import { buildKitchenSinkSeedFiles } from "./kitchen-sink-seed.mjs";
import { buildBloodSeedFiles } from "./blood-seed-files.mjs";
import { buildGhostSeedFiles } from "./ghost-seed-files.mjs";
import { buildJudgeSeedFiles } from "./judge-seed-files.mjs";
import { buildRamXraySeedFiles } from "./ram-xray-seed-files.mjs";
import { buildPeachClaimsSeedFiles } from "./peach-claims-seed-files.mjs";
import { buildTriadSeedFiles } from "./triad-seed-files.mjs";
import { buildWasmAirgapSeedFiles } from "./wasm-airgap-seed-files.mjs";
import { buildZeroSecretBrokerSeedFiles } from "./zero-secret-broker-seed-files.mjs";
import { buildJsgHandleLabSeedFiles } from "./jsg-handle-lab-seed-files.mjs";
import { buildNdayPatchRadarSeedFiles } from "./nday-patch-radar-seed-files.mjs";
import { buildSporeNetSeedFiles } from "./sporenet-seed-files.mjs";
import {
  buildAmnesiaSeedFiles,
  buildCrucibleAppSeedFiles,
  buildDamSeedFiles,
  buildPipeSeedFiles,
  buildZswapSeedFiles,
} from "./crucible-spores.mjs";
import { SPLAT_PRESETS } from "./splat.mjs";
import { PHYSICS_SIM_C } from "./universes.mjs";
import canonicalDescriptions from "../../shared/spore-descriptions.json" with { type: "json" };
import { SPORES } from "../spores.mjs";

const SLASH = String.fromCharCode(47);
const SPORE_HOST = ["https:", "", "spore.customer0.dev"].join(SLASH);

const EXTRA_LAB_META = {
  mailfs: {
    title: "MailFS · Email as Plan 9 Files",
    summary: "Read, filter, compose, and archive email threads as plain files under /mnt/mail inside a zero-container Linux Durable Object.",
    runtime: "linux-7.3-do+plan9",
    tools: ["/mnt/mail", "plan9", "durable-object"],
    starters: ["sh /workspace/run.sh", "ls -la /workspace", "cat /workspace/spore.json"],
  },
  mariovm: {
    title: "Mario Zero-Dep Bytecode VM",
    summary: "Compile a tiny policy DSL to MVM1 bytecode, run it inside a single-file C99 VM compiled with tcc in Linux 7.3, freeze mid-YIELD, and trap infinite loops at exact gas limits.",
    runtime: "linux-7.3-do+tcc",
    tools: ["MVM1", "C99+tcc", "deterministic gas"],
    starters: ["ls -la /workspace", "cat /workspace/policy.mario", "head -n 30 /workspace/mario_vm.c"],
  },
  splat: {
    title: "Gaussian Splat 3D + tcc PLY",
    summary: "Edit C99 in the browser, compile inside Linux 7.3 with tcc to emit /workspace/scene.ply, and hot-reload a live 3D Gaussian point cloud.",
    runtime: "linux-7.3-do+tcc",
    tools: ["Three.js", "tcc", "scene.ply"],
    starters: ["ls -la /workspace", "head -n 30 /workspace/scene.c", "cat /workspace/spore.json"],
  },
  universes: {
    title: "Universes 3D · tcc Physics + RAM Fork",
    summary: "Compile physics.c inside Durable Object A, fork a live RAM snapshot into sibling DO B with altered gravity, and measure divergence frame by frame.",
    runtime: "linux-7.3-do+tcc",
    tools: ["RAM fork", "physics.c", "divergence"],
    starters: ["ls -la /workspace", "head -n 30 /workspace/physics.c", "cat /workspace/spore.json"],
  },
  aigw: {
    title: "R2 Artifact Cache & tcc Compile",
    summary: "Compiles job.c inside Linux 7.3 with tcc, caches the static aarch64 binary in R2 by SHA-256 content hash, and serves warm hits in sub-millisecond time.",
    runtime: "linux-7.3-do+r2",
    tools: ["R2 CAS", "tcc", "aarch64"],
    starters: ["cat /workspace/job.c", "cat /workspace/spore.json", "ls -la /workspace"],
  },
  circuit: {
    title: "Marionette · Circuit Box",
    summary: "Deterministic Float32 circuit box with bit-exact fork/rewind, SAT policy verification, and zero-container execution.",
    runtime: "circuit-box-f32",
    tools: ["Float32", "bit-exact", "fork/rewind"],
    starters: ["cat /workspace/circuit.mjs", "cat /workspace/spore.json", "ls -la /workspace"],
  },
  "policy-circuit": {
    title: "Marionette · SAT Policy Circuit",
    summary: "Formally prove information-flow non-interference over a live circuit box before a single byte crosses egress.",
    runtime: "circuit-box-f32",
    tools: ["SAT proof", "IFC", "non-interference"],
    starters: ["cat /workspace/circuit.mjs", "cat /workspace/spore.json", "ls -la /workspace"],
  },
  divergence: {
    title: "Marionette · Divergence Oracle",
    summary: "Binary-search two forked circuit executions to pinpoint the exact first tick and wire where outputs diverge.",
    runtime: "circuit-box-f32",
    tools: ["first-divergence", "binary-search", "deterministic"],
    starters: ["cat /workspace/circuit.mjs", "cat /workspace/spore.json", "ls -la /workspace"],
  },
  "heist-os": {
    title: "Heist OS · Kernel IFC Capture-the-Flag",
    summary: "Try to exfiltrate a secret file past Spore's kernel-level information-flow taint lattice and Sundog Warden.",
    runtime: "linux-7.3-do+warden",
    tools: ["IFC taint", "kw_warden", "EPERM"],
    starters: ["sh /workspace/run.sh", "cat /workspace/spore.json", "ls -la /workspace"],
  },
  world3d: {
    title: "World 3D · Live Kernel Telemetry Stage",
    summary: "Interactive 3D scene driven by live Durable Object state, zero containers, and real-time workspace telemetry.",
    runtime: "linux-7.3-do+webgl",
    tools: ["Three.js", "Durable Object", "live state"],
    starters: ["sh /workspace/run.sh", "cat /workspace/spore.json", "ls -la /workspace"],
  },
  kernel3d: {
    title: "Kernel 3D · Syscall Topology Visualizer",
    summary: "Visualize live Linux 7.3 aarch64 syscall activity and VFS mounts across a single Durable Object.",
    runtime: "linux-7.3-do+webgl",
    tools: ["Linux 7.3", "syscalls", "VFS"],
    starters: ["sh /workspace/run.sh", "uname -a", "ls -la /workspace"],
  },
  swarm3d: {
    title: "Swarm 3D · Multi-DO Topology",
    summary: "Watch sibling Durable Object micro-VMs fork, coordinate over Plan 9 /mnt/swarm, and converge in real time.",
    runtime: "linux-7.3-do+swarm",
    tools: ["/mnt/swarm", "multi-DO", "fork"],
    starters: ["sh /workspace/run.sh", "cat /workspace/spore.json", "ls -la /workspace"],
  },
  engram: {
    title: "Engram · R2-Streamed Sparse Memory in /mnt/ai",
    summary: "Query R2-streamed sparse n-gram embedding tables through a bounded 2-4 MiB hot-page LRU in /mnt/ai using a native C99 tcc client.",
    runtime: "linux-7.3-do+tcc+plan9",
    tools: ["/mnt/ai/engram", "R2 range", "tcc C99", "2-4 MiB LRU"],
    starters: ["sh /workspace/run.sh", "cat /mnt/ai/engram/stats", "cat /mnt/ai/status"],
  },
};

function normalizeLabId(boxName) {
  const raw = String(boxName || "").trim().toLowerCase();
  if (!raw.startsWith("lab-")) {return "";}
  return raw.slice(4);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function resolveLabCatalogMeta(labId) {
  const canonical = canonicalDescriptions[labId] || "";
  const extra = EXTRA_LAB_META[labId];
  const fromSpore = SPORES.find((s) => s.id === labId || s.name === labId);
  if (extra) {
    return {
      title: extra.title,
      summary: canonical || extra.summary,
      runtime: extra.runtime,
      tools: extra.tools,
      starters: extra.starters,
    };
  }
  if (fromSpore) {
    return {
      title: `${fromSpore.name} · ${fromSpore.verb}`,
      summary: canonical || fromSpore.tagline || fromSpore.verb,
      runtime: "linux-7.3-do",
      tools: Array.isArray(fromSpore.tools) ? fromSpore.tools : ["Linux 7.3", "Durable Object"],
      starters:
        Array.isArray(fromSpore.starters) && fromSpore.starters.length > 0
          ? ["sh /workspace/run.sh", ...fromSpore.starters.slice(0, 2)]
          : ["sh /workspace/run.sh", "ls -la /workspace", "cat /workspace/spore.json"],
    };
  }
  return {
    title: `spore / ${labId}`,
    summary:
      canonical ||
      `Live zero-container Durable Object repository for ${labId}. Inspect files, run commands live, or open the full Workbench.`,
    runtime: "linux-7.3-do",
    tools: ["Linux 7.3", "Durable Object", "zero containers"],
    starters: ["sh /workspace/run.sh", "ls -la /workspace", "cat /workspace/spore.json"],
  };
}

function buildGenericReadme(boxName, labId, title, summary, files) {
  const fileList = files.map((f) => `- \`${f}\``).join("\n");
  return [
    `# ${title}`,
    "",
    summary,
    "",
    "## Files",
    "",
    fileList,
    "",
    "## Front doors",
    "",
    "```bash",
    `git clone ${SPORE_HOST}/git/${boxName}.git`,
    `curl -X POST ${SPORE_HOST}/api/lab/${labId}`,
    "```",
    "",
  ].join("\n");
}

function buildManifestJson(boxName, labId, title, runtime, entry) {
  return (
    JSON.stringify(
      {
        name: boxName,
        owner: "spore",
        lab: labId,
        title,
        runtime,
        entry,
        endpoint: `/api/lab/${labId}`,
        app: `${SPORE_HOST}/app/${boxName}/`,
        git: `${SPORE_HOST}/git/${boxName}.git`,
        containers: 0,
      },
      null,
      2
    ) + "\n"
  );
}

export function buildLabPreviewHtml({ boxName, labId, title, summary, runtime, entry, files, tools, starters }) {
  const safeFiles = Array.isArray(files) ? files : ["README.md", "spore.json"];
  const safeTools = Array.isArray(tools) && tools.length > 0 ? tools : ["Durable Object", "zero containers"];
  const safeStarters =
    Array.isArray(starters) && starters.length > 0
      ? starters
      : ["sh /workspace/run.sh", "ls -la /workspace", "cat /workspace/spore.json"];
  const defaultCmd = safeStarters[0];
  const initialFile = safeFiles.includes(entry) ? entry : safeFiles[0] || "README.md";
  const workbenchHref = `/spore/${encodeURIComponent(labId)}`;
  const cloneCmd = `git clone ${SPORE_HOST}/git/${boxName}.git`;
  const configJson = JSON.stringify({
    boxName,
    labId,
    files: safeFiles,
    initialFile,
    defaultCmd,
  }).replaceAll("<", String.raw`\u003c`);

  const toolBadges = safeTools
    .slice(0, 4)
    .map((t) => `<span class="pill">${escapeHtml(t)}</span>`)
    .join("");

  const starterButtons = safeStarters
    .slice(0, 4)
    .map(
      (cmd, idx) =>
        `<button type="button" class="chip" data-cmd="${escapeHtml(cmd)}" data-idx="${idx}">${escapeHtml(cmd)}</button>`
    )
    .join("");

  const fileTabs = safeFiles
    .filter((f) => f !== "index.html")
    .concat(["index.html"])
    .filter((v, i, a) => a.indexOf(v) === i)
    .map(
      (f) =>
        `<button type="button" class="tab${f === initialFile ? " active" : ""}" data-file="${escapeHtml(f)}">${escapeHtml(f)}</button>`
    )
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)} · Spore Live Preview</title>
<style>
:root {
  --bg: #ffffff;
  --surface: #f7f8fa;
  --surface-2: #eff1f5;
  --border: #e2e5ec;
  --text: #111318;
  --muted: #4b5563;
  --green: #15803d;
  --green-soft: #ecfdf5;
  --ink: #111318;
  --ink-fg: #ffffff;
  --code-bg: #0f1318;
  --code-fg: #e6edf3;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0a0b0e;
    --surface: #12151b;
    --surface-2: #191d26;
    --border: #252b36;
    --text: #f3f4f6;
    --muted: #9ca3af;
    --green: #22c55e;
    --green-soft: rgba(34, 197, 94, 0.14);
    --ink: #f3f4f6;
    --ink-fg: #0a0b0e;
    --code-bg: #07090c;
    --code-fg: #e6edf3;
  }
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; max-width: 100%; overflow-x: hidden; background: var(--bg); color: var(--text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; line-height: 1.5; }
main { max-width: 960px; margin: 0 auto; padding: 24px 16px 56px; display: flex; flex-direction: column; gap: 20px; }
header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 16px; border-bottom: 1px solid var(--border); }
.brand { display: inline-flex; align-items: center; gap: 8px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; font-weight: 600; color: var(--text); }
.dot { width: 8px; height: 8px; border-radius: 999px; background: var(--green); flex-shrink: 0; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 36px; padding: 0 14px; border-radius: 8px; font-size: 13px; font-weight: 600; text-decoration: none; cursor: pointer; border: 1px solid var(--border); background: var(--surface); color: var(--text); }
.btn-primary { background: var(--ink); color: var(--ink-fg); border-color: var(--ink); }
.btn-green { background: #15803d; color: #ffffff; border-color: #15803d; }
.hero { display: flex; flex-direction: column; gap: 10px; }
h1 { margin: 0; font-size: clamp(22px, 4vw, 30px); letter-spacing: -0.02em; line-height: 1.2; }
.summary { margin: 0; font-size: 15px; color: var(--muted); max-width: 68ch; }
.pills { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }
.pill { display: inline-flex; align-items: center; min-height: 24px; padding: 0 9px; border-radius: 999px; font-size: 11px; font-weight: 600; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background: var(--surface-2); color: var(--text); border: 1px solid var(--border); }
.pill-live { background: var(--green-soft); color: var(--green); border-color: transparent; }
.card { border: 1px solid var(--border); border-radius: 12px; background: var(--surface); overflow: hidden; }
.card-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 14px; border-bottom: 1px solid var(--border); background: var(--bg); }
.card-title { margin: 0; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
.card-body { padding: 14px; display: flex; flex-direction: column; gap: 12px; }
.cmd-form { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); border: 0; }
.cmd-input { flex: 1 1 220px; min-width: 0; min-height: 36px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { min-height: 28px; padding: 0 10px; border-radius: 6px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; cursor: pointer; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chip:hover { border-color: var(--green); }
pre { margin: 0; padding: 14px; border-radius: 8px; background: var(--code-bg); color: var(--code-fg); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; line-height: 1.55; overflow-x: auto; max-width: 100%; white-space: pre-wrap; word-break: break-word; }
.tabs { display: flex; flex-wrap: wrap; gap: 6px; }
.tab { min-height: 30px; padding: 0 10px; border-radius: 6px; border: 1px solid var(--border); background: var(--surface); color: var(--muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; cursor: pointer; }
.tab.active { background: var(--ink); color: var(--ink-fg); border-color: var(--ink); }
.meta-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.doors { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }
.door { padding: 12px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); display: flex; flex-direction: column; gap: 4px; }
.door-k { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }
.door-v { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: var(--text); word-break: break-all; }
</style>
</head>
<body>
<main>
  <header>
    <div class="brand">
      <span class="dot" aria-hidden="true"></span>
      <span>spore / ${escapeHtml(labId)}</span>
    </div>
    <div class="actions">
      <button type="button" id="btn-run-live" class="btn btn-green">Run Live →</button>
      <a href="${escapeHtml(workbenchHref)}" class="btn btn-primary">Open Workbench →</a>
    </div>
  </header>

  <section class="hero">
    <h1>${escapeHtml(title)}</h1>
    <p class="summary">${escapeHtml(summary)}</p>
    <div class="pills">
      <span class="pill pill-live">live preview</span>
      <span class="pill">${escapeHtml(runtime)}</span>
      <span class="pill">0 containers</span>
      ${toolBadges}
    </div>
  </section>

  <section class="card" aria-labelledby="runner-heading">
    <div class="card-head">
      <h2 id="runner-heading" class="card-title">Live Durable Object Runner</h2>
      <span id="run-status" class="meta-row">ready · box ${escapeHtml(boxName)}</span>
    </div>
    <div class="card-body">
      <form id="cmd-form" class="cmd-form">
        <label for="cmd-input" class="sr-only">Shell command to run inside ${escapeHtml(boxName)}</label>
        <input id="cmd-input" class="cmd-input" type="text" value="${escapeHtml(defaultCmd)}" autocomplete="off" spellcheck="false">
        <button type="submit" class="btn btn-primary">Execute</button>
      </form>
      <div class="chips" id="starter-chips">${starterButtons}</div>
      <pre id="run-output">Click "Run Live" or choose a command above to execute inside Durable Object ${escapeHtml(boxName)}.</pre>
    </div>
  </section>

  <section class="card" aria-labelledby="files-heading">
    <div class="card-head">
      <h2 id="files-heading" class="card-title">Live Workspace Files (Editable in Workbench)</h2>
      <div class="tabs" id="file-tabs">${fileTabs}</div>
    </div>
    <div class="card-body">
      <div class="meta-row">
        <span id="active-file-label">${escapeHtml(initialFile)}</span>
        <span>Edit index.html in Workbench to customize this preview</span>
      </div>
      <pre id="file-viewer">Loading ${escapeHtml(initialFile)}...</pre>
    </div>
  </section>

  <section class="doors" aria-label="Spore front doors">
    <div class="door">
      <span class="door-k">Git Smart HTTP</span>
      <span class="door-v">${escapeHtml(cloneCmd)}</span>
    </div>
    <div class="door">
      <span class="door-k">HTTP Exec API</span>
      <span class="door-v">POST /api/exec?box=${escapeHtml(boxName)}</span>
    </div>
    <div class="door">
      <span class="door-k">MCP Server</span>
      <span class="door-v">POST /mcp?box=${escapeHtml(boxName)}</span>
    </div>
  </section>
</main>
<script>
(() => {
  const cfg = ${configJson};
  const outEl = document.getElementById("run-output");
  const statusEl = document.getElementById("run-status");
  const cmdInput = document.getElementById("cmd-input");
  const cmdForm = document.getElementById("cmd-form");
  const runBtn = document.getElementById("btn-run-live");
  const chipsEl = document.getElementById("starter-chips");
  const tabsEl = document.getElementById("file-tabs");
  const viewerEl = document.getElementById("file-viewer");
  const fileLabelEl = document.getElementById("active-file-label");

  async function runCmd(command) {
    const cmd = String(command || "").trim();
    if (!cmd) { return; }
    if (cmdInput) { cmdInput.value = cmd; }
    if (statusEl) { statusEl.textContent = "running..."; }
    if (outEl) { outEl.textContent = "$ " + cmd + "\\nRunning inside Durable Object " + cfg.boxName + "..."; }
    const t0 = performance.now();
    try {
      const res = await fetch("/api/exec?box=" + encodeURIComponent(cfg.boxName), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd }),
      });
      const ms = Math.round(performance.now() - t0);
      const data = await res.json().catch(() => ({ ok: false, error: "HTTP " + res.status }));
      const stdout = typeof data.stdout === "string" ? data.stdout : "";
      const stderr = typeof data.stderr === "string" ? data.stderr : "";
      const exitCode = Number.isFinite(data.exitCode) ? data.exitCode : (res.ok ? 0 : 1);
      const combined = [stdout, stderr].filter(Boolean).join("\\n").trim() || JSON.stringify(data, null, 2);
      if (statusEl) { statusEl.textContent = "exit " + exitCode + " · " + ms + "ms"; }
      if (outEl) { outEl.textContent = "$ " + cmd + "\\n\\n" + combined; }
    } catch (err) {
      if (statusEl) { statusEl.textContent = "error"; }
      if (outEl) { outEl.textContent = String(err && err.message ? err.message : err); }
    }
  }

  async function loadFile(name) {
    if (!name || !viewerEl) { return; }
    if (fileLabelEl) { fileLabelEl.textContent = name; }
    if (tabsEl) {
      for (const btn of tabsEl.querySelectorAll(".tab")) {
        btn.classList.toggle("active", btn.getAttribute("data-file") === name);
      }
    }
    viewerEl.textContent = "Loading " + name + "...";
    try {
      const res = await fetch("./" + encodeURI(name), { cache: "no-store" });
      if (!res.ok) {
        viewerEl.textContent = "Could not load " + name + " (HTTP " + res.status + ").";
        return;
      }
      const txt = await res.text();
      viewerEl.textContent = txt.length > 16000 ? txt.slice(0, 16000) + "\\n\\n... (truncated in preview)" : txt;
    } catch (err) {
      viewerEl.textContent = String(err && err.message ? err.message : err);
    }
  }

  if (cmdForm) {
    cmdForm.addEventListener("submit", (e) => {
      e.preventDefault();
      runCmd(cmdInput ? cmdInput.value : cfg.defaultCmd);
    });
  }
  if (runBtn) {
    runBtn.addEventListener("click", () => runCmd(cmdInput ? cmdInput.value : cfg.defaultCmd));
  }
  if (chipsEl) {
    chipsEl.addEventListener("click", (e) => {
      const btn = e.target && e.target.closest ? e.target.closest("[data-cmd]") : null;
      if (btn) { runCmd(btn.getAttribute("data-cmd")); }
    });
  }
  if (tabsEl) {
    tabsEl.addEventListener("click", (e) => {
      const btn = e.target && e.target.closest ? e.target.closest("[data-file]") : null;
      if (btn) { loadFile(btn.getAttribute("data-file")); }
    });
  }
  loadFile(cfg.initialFile);
})();
</script>
</body>
</html>
`;
}

function buildStarterViteFiles(boxName) {
  const indexHtml = [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '  <meta charset="utf-8" />',
    '  <meta name="viewport" content="width=device-width,initial-scale=1" />',
    "  <title>Spore Vite HMR Starter</title>",
    "</head>",
    "<body>",
    '  <main id="app" class="shell"></main>',
    '  <script type="module" src="/src/main.ts"></script>',
    "</body>",
    "</html>",
    "",
  ].join("\n");
  const styleCss = [
    ":root { --accent: #38bdf8; --surface: #111827; --bg: #0b0e14; }",
    "body { margin: 0; font-family: system-ui, sans-serif; background: var(--bg); color: #e5e7eb; }",
    ".shell { max-width: 720px; margin: 40px auto; padding: 24px; }",
    ".card { border: 1px solid #1f2937; border-radius: 14px; padding: 22px; background: var(--surface); display: flex; flex-direction: column; gap: 12px; }",
    ".badge { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-family: ui-monospace, monospace; background: #1e293b; color: var(--accent); width: fit-content; }",
    ".row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }",
    "button { padding: 8px 14px; border-radius: 8px; border: 1px solid var(--accent); background: #0f172a; color: #f8fafc; cursor: pointer; font-weight: 600; }",
    "pre { margin: 0; padding: 10px 12px; border-radius: 8px; background: #020617; color: #a5f3fc; font-size: 12px; overflow-x: auto; }",
    "",
  ].join("\n");
  const greetingTs = [
    "export const GREETING_TITLE: string = \"Vite Dev + Live HMR on Spore\";",
    "export const GREETING_SUBTITLE: string = \"Edit src/greeting.ts or src/style.css — this page hot-updates via WebSocket without resetting your counter state.\";",
    "export const RUNTIME_BADGE: string = \"spore-vite-hmr · 0 containers\";",
    "",
  ].join("\n");
  const serverTs = [
    "export default {",
    "  async fetch(request: Request): Promise<Response> {",
    "    const url = new URL(request.url);",
    "    return Response.json({",
    "      ok: true,",
    "      route: url.pathname,",
    "      message: \"Hello from compiled server.ts\",",
    "      runtime: \"Cloudflare-Dynamic-Worker\",",
    "      timestamp: new Date().toISOString(),",
    "    });",
    "  },",
    "};",
    "",
  ].join("\n");
  const mainTs = [
    'import "./style.css";',
    'import * as greeting from "./greeting.ts";',
    "",
    "const hot = import.meta.hot;",
    "const hotData = hot ? hot.data : {};",
    "if (typeof hotData.count !== \"number\") { hotData.count = 0; }",
    "if (typeof hotData.hmrSwaps !== \"number\") { hotData.hmrSwaps = 0; }",
    "if (typeof hotData.serverReply !== \"string\") { hotData.serverReply = \"Click Ping server.ts API to invoke the Dynamic Worker backend.\"; }",
    "let currentGreeting = greeting;",
    "const root = document.getElementById(\"app\");",
    "",
    "function render(): void {",
    "  if (!root) { return; }",
    "  root.innerHTML = `<section class=\"card\"><span class=\"badge\" id=\"hmr-badge\">${currentGreeting.RUNTIME_BADGE} · swaps: ${hotData.hmrSwaps}</span><h1 id=\"hmr-title\">${currentGreeting.GREETING_TITLE}</h1><p id=\"hmr-subtitle\">${currentGreeting.GREETING_SUBTITLE}</p><div class=\"row\"><button id=\"btn-inc\" type=\"button\">State counter: ${hotData.count}</button><button id=\"btn-api\" type=\"button\">Ping server.ts API</button></div><pre id=\"server-out\">${hotData.serverReply}</pre></section>`;",
    "  const inc = document.getElementById(\"btn-inc\");",
    "  if (inc) {",
    "    inc.addEventListener(\"click\", () => {",
    "      hotData.count += 1;",
    "      render();",
    "    });",
    "  }",
    "  const apiBtn = document.getElementById(\"btn-api\");",
    "  if (apiBtn) {",
    "    apiBtn.addEventListener(\"click\", async () => {",
    "      const res = await fetch(\"./api/hello\");",
    "      const data = await res.json();",
    "      hotData.serverReply = JSON.stringify(data, null, 2);",
    "      render();",
    "    });",
    "  }",
    "}",
    "",
    "render();",
    "",
    "if (hot) {",
    "  hot.accept(\"./greeting.ts\", (nextMod) => {",
    "    if (nextMod) {",
    "      currentGreeting = nextMod;",
    "      hotData.hmrSwaps += 1;",
    "      render();",
    "    }",
    "  });",
    "}",
    "",
  ].join("\n");
  const viteConfig = [
    'export default { root: ".", server: { hmr: true }, build: { outDir: "dist", target: "es2022" } };',
    "",
  ].join("\n");
  const pkgJson = JSON.stringify(
    {
      name: boxName,
      private: true,
      type: "module",
      scripts: { dev: "vite", build: "vite build", typecheck: "tsc --noEmit" },
      dependencies: {},
      devDependencies: { vite: "^8.3.5", typescript: "^5.8.0" },
    },
    null,
    2
  ) + "\n";
  const readme = [
    `# ${boxName} · Live Vite Dev + HMR + Full-Stack server.ts`,
    "",
    "Zero-container Vite dev server with live WebSocket HMR (`/@vite/client` + `import.meta.hot`), TypeScript compilation via `env.VITE` + `tsc-rs`, and Dynamic Worker backend execution for `server.ts`.",
    "",
    "## Try Live HMR",
    "1. Open the live preview at `/app/starter-vite/` and click **State counter** a few times.",
    "2. Edit `src/greeting.ts` or `src/style.css` and save.",
    "3. Watch the heading and styles hot-swap over `/ws/hmr` **without resetting the counter or reloading the page**.",
    "4. Click **Ping server.ts API** to call `./api/hello` inside a fresh Cloudflare Dynamic Worker (`env.LOADER`).",
    "",
  ].join("\n");
  return {
    "README.md": readme,
    "index.html": indexHtml,
    "src/main.ts": mainTs,
    "src/greeting.ts": greetingTs,
    "src/style.css": styleCss,
    "server.ts": serverTs,
    "vite.config.ts": viteConfig,
    "package.json": pkgJson,
    "spore.json": buildManifestJson(boxName, "starter-vite", "Starter Vite HMR + server.ts", "vite-hmr", "index.html"),
  };
}

export function buildLabSeedFiles(boxName) {
  const cleanName = String(boxName || "").trim().toLowerCase();
  if (cleanName === "starter-vite") {
    return buildStarterViteFiles("starter-vite");
  }
  if (cleanName === "blood") {
    return buildBloodSeedFiles();
  }
  if (cleanName === "ghost") {
    return buildGhostSeedFiles();
  }
  if (cleanName === "dam") {
    return buildDamSeedFiles();
  }
  if (cleanName === "pipe") {
    return buildPipeSeedFiles();
  }
  if (cleanName === "amnesia") {
    return buildAmnesiaSeedFiles();
  }
  if (cleanName === "zswap") {
    return buildZswapSeedFiles();
  }
  if (cleanName === "judge") {
    return buildJudgeSeedFiles();
  }
  if (cleanName === "crucible") {
    return buildCrucibleAppSeedFiles();
  }
  if (cleanName === "ram-xray-arena") {
    return buildRamXraySeedFiles();
  }
  if (cleanName === "peach-claims-demo") {
    return buildPeachClaimsSeedFiles();
  }
  if (cleanName === "triad") {
    return buildTriadSeedFiles();
  }
  if (cleanName === "wasm-airgap-sandbox") {
    return buildWasmAirgapSeedFiles();
  }
  if (cleanName === "zero-secret-broker") {
    return buildZeroSecretBrokerSeedFiles();
  }
  if (cleanName === "jsg-handle-lab") {
    return buildJsgHandleLabSeedFiles();
  }
  if (cleanName === "nday-patch-radar") {
    return buildNdayPatchRadarSeedFiles();
  }
  if (cleanName === "sporenet") {
    return buildSporeNetSeedFiles();
  }
  const labId = normalizeLabId(boxName);
  if (!labId) {return null;}
  if (labId === "kitchen-sink") {
    return buildKitchenSinkSeedFiles(boxName);
  }
  const meta = resolveLabCatalogMeta(labId);

  if (labId === "polyglot") {
    const workerMjs = [
      "export default {",
      "  async fetch(request, env) {",
      "    const url = new URL(request.url);",
      '    if (url.pathname === "/health") {',
      '      return Response.json({ ok: true, spore: "lab-polyglot", runtimes: 13, bloodTools: 5, libcfBound: Boolean(env?.LIBCF) });',
      "    }",
      '    if (url.pathname === "/ping" && request.method === "POST") {',
      "      const body = await request.json().catch(() => ({}));",
      '      const lang = String(body.lang || "sh");',
      '      return Response.json({ ok: true, lang, backend: "worker.mjs", endpoint: "/api/lab/polyglot/ping" });',
      "    }",
      "    return Response.json({",
      "      ok: true,",
      '      spore: "lab-polyglot",',
      '      routes: ["GET /health", "POST /ping", "POST /api/lab/polyglot/ping", "POST /api/lab/polyglot/blood-bench", "POST /api/lab/libcf-gains"],',
      "    });",
      "  },",
      "};",
      "",
    ].join("\n");
    const benchSh = [
      "#!/bin/sh",
      "set -eu",
      'echo "=== BusyBox sh ==="',
      'echo "hello from busybox sh"',
      'echo "=== QuickJS ==="',
      "qjs /workspace/hello.js",
      'echo "=== SQLite 3 ==="',
      "sqlite3 :memory: < /workspace/hello.sql",
      'echo "=== Blood CLI Suite (bgrep / bfd / bdu / bjq / bawk) ==="',
      "sh /workspace/blood_bench.sh versions",
      'echo "=== Plan 9 /mnt/libcf C++23 Wasm SIMD128 ==="',
      "cat /mnt/libcf/status",
      'printf "hello from lab-polyglot" > /mnt/libcf/digest && cat /mnt/libcf/digest.out',
      "",
    ].join("\n");
    const bloodBenchSh = [
      "#!/bin/sh",
      "set -eu",
      'MODE="${1:-all}"',
      "",
      "ensure_corpus() {",
      "  if [ -f /workspace/blood_bench/ready.txt ]; then return 0; fi",
      "  rm -rf /workspace/blood_bench && mkdir -p /workspace/blood_bench/src /workspace/blood_bench/cfg",
      "  qjs --std -e '",
      'const regions = ["sjc","ewr","lhr","fra","nrt","sin"];',
      "const statuses = [200,200,200,201,204,404,500];",
      "for (let d = 0; d < 8; d++) {",
      '  os.mkdir("/workspace/blood_bench/src/mod" + d);',
      "  for (let f = 0; f < 5; f++) {",
      String.raw`    let body = "module mod" + d + "_f" + f + "\n";`,
      "    for (let r = 0; r < 24; r++) {",
      String.raw`      body += "effect Log" + r + " { op emit(msg: String) -> Unit }\n";`,
      String.raw`      body += "struct Packet" + d + "_" + f + "_" + r + " { id: u64, bytes: u32 }\n";`,
      String.raw`      body += "fn handle_" + d + "_" + f + "_" + r + "(x: u64) -> u64 / {Log" + r + "} { x + " + (r + 1) + " }\n";`,
      "    }",
      '    const fd = std.open("/workspace/blood_bench/src/mod" + d + "/file" + f + ".blood", "w");',
      "    fd.puts(body); fd.close();",
      "  }",
      "}",
      "for (let c = 0; c < 24; c++) {",
      '  const fd = std.open("/workspace/blood_bench/cfg/svc" + c + ".json", "w");',
      String.raw`  fd.puts(JSON.stringify({ id: c, region: regions[c % regions.length], retries: (c % 4) + 1 }) + "\n");`,
      "  fd.close();",
      "}",
      'const nd = std.open("/workspace/blood_bench/sample.ndjson", "w");',
      'const csv = std.open("/workspace/blood_bench/data.csv", "w");',
      String.raw`csv.puts("id,region,status,ms,bytes\n");`,
      "for (let i = 0; i < 2000; i++) {",
      "  const region = regions[i % regions.length];",
      "  const status = statuses[i % statuses.length];",
      "  const ms = ((i * 37) % 180) + 5;",
      "  const bytes = ((i * 131) % 4096) + 64;",
      String.raw`  nd.puts(JSON.stringify({ id: i + 1, region, status, ms, ok: status < 400 }) + "\n");`,
      String.raw`  csv.puts((i + 1) + "," + region + "," + status + "," + ms + "," + bytes + "\n");`,
      "}",
      "nd.close(); csv.close();",
      String.raw`const done = std.open("/workspace/blood_bench/ready.txt", "w"); done.puts("ok\n"); done.close();`,
      "'",
      "}",
      "",
      "run_versions() {",
      "  for b in bgrep bfd bdu bjq bawk; do",
      '    printf "%s: " "$b"',
      '    /opt/spore/"$b" --version',
      "  done",
      "}",
      "",
      "run_bgrep() {",
      '  echo "bgrep literal fn: $(/opt/spore/bgrep -c \'fn \' /workspace/blood_bench/src | awk -F: \'{s+=$NF} END{print s}\') (rg: $(/opt/spore/rg -c \'fn \' /workspace/blood_bench/src | awk -F: \'{s+=$NF} END{print s}\'))"',
      '  echo "bgrep -l effect:  $(/opt/spore/bgrep -l \'effect \' /workspace/blood_bench/src | sort | wc -l | tr -d \' \') (rg: $(/opt/spore/rg -l \'effect \' /workspace/blood_bench/src | sort | wc -l | tr -d \' \'))"',
      '  echo "bgrep 3-way alt:  $(/opt/spore/bgrep \'fn |struct |effect \' /workspace/blood_bench/src | wc -l | tr -d \' \') (rg: $(/opt/spore/rg \'fn |struct |effect \' /workspace/blood_bench/src | wc -l | tr -d \' \'))"',
      '  echo "bgrep --files:    $(/opt/spore/bgrep --files /workspace/blood_bench | wc -l | tr -d \' \') (rg: $(/opt/spore/rg --files /workspace/blood_bench | wc -l | tr -d \' \'))"',
      "}",
      "",
      "run_bfd() {",
      '  echo "bfd walk:         $(/opt/spore/bfd -H -I \'\' /workspace/blood_bench | wc -l | tr -d \' \') (find: $(find /workspace/blood_bench -mindepth 1 | wc -l | tr -d \' \'))"',
      '  echo "bfd -e blood:     $(/opt/spore/bfd -H -I -e blood \'\' /workspace/blood_bench | wc -l | tr -d \' \') (find: $(find /workspace/blood_bench -name \'*.blood\' | wc -l | tr -d \' \'))"',
      '  echo "bfd -t d dirs:    $(/opt/spore/bfd -H -I -t d \'\' /workspace/blood_bench | wc -l | tr -d \' \') (find: $(find /workspace/blood_bench -mindepth 1 -type d | wc -l | tr -d \' \'))"',
      "}",
      "",
      "run_bdu() {",
      '  echo "bdu --json bytes: $(/opt/spore/bdu --no-tui --json /workspace/blood_bench | /opt/spore/bjq \'.total_bytes\')"',
      "  /opt/spore/bdu --no-tui --by-ext /workspace/blood_bench | head -n 5",
      "}",
      "",
      "run_bjq() {",
      '  echo "bjq select>=400:  $(/opt/spore/bjq -c \'select(.status >= 400)\' /workspace/blood_bench/sample.ndjson | wc -l | tr -d \' \') (jq: $(jq -c \'select(.status >= 400)\' /workspace/blood_bench/sample.ndjson | wc -l | tr -d \' \'))"',
      '  echo "bjq -s sum(ms):   $(/opt/spore/bjq -s \'map(select(.status == 200) | .ms) | add\' /workspace/blood_bench/sample.ndjson) (jq: $(jq -s \'map(select(.status == 200) | .ms) | add\' /workspace/blood_bench/sample.ndjson))"',
      '  echo "bjq group_by:     $(/opt/spore/bjq -s -c \'group_by(.region) | map({r:.[0].region,n:length})\' /workspace/blood_bench/sample.ndjson)"',
      '  echo "bjq test() regex: $(/opt/spore/bjq -c \'select(.region | test("^(sjc|ewr)$"))\' /workspace/blood_bench/sample.ndjson | wc -l | tr -d \' \') (jq: $(jq -c \'select(.region | test("^(sjc|ewr)$"))\' /workspace/blood_bench/sample.ndjson | wc -l | tr -d \' \'))"',
      "}",
      "",
      "run_bawk() {",
      '  echo "bawk CSV sum $4:  $(/opt/spore/bawk -F, \'NR>1{s+=$4} END{print s}\' /workspace/blood_bench/data.csv) (awk: $(awk -F, \'NR>1{s+=$4} END{print s}\' /workspace/blood_bench/data.csv))"',
      '  echo "bawk status=200:  $(/opt/spore/bawk -F, \'/"status":200/{c+=1} END{print c}\' /workspace/blood_bench/sample.ndjson) (awk: $(awk -F, \'/"status":200/{c+=1} END{print c}\' /workspace/blood_bench/sample.ndjson))"',
      '  echo "bawk gsub() hits: $(/opt/spore/bawk \'{n+=gsub(/sjc/,"SJC")} END{print n}\' /workspace/blood_bench/data.csv) (awk: $(awk \'{n+=gsub(/sjc/,"SJC")} END{print n}\' /workspace/blood_bench/data.csv))"',
      "}",
      "",
      'case "$MODE" in',
      "  versions) run_versions ;;",
      "  bgrep) ensure_corpus && run_bgrep ;;",
      "  bfd) ensure_corpus && run_bfd ;;",
      "  bdu) ensure_corpus && run_bdu ;;",
      "  bjq) ensure_corpus && run_bjq ;;",
      "  bawk) ensure_corpus && run_bawk ;;",
      "  all|*) run_versions && ensure_corpus && run_bgrep && run_bfd && run_bdu && run_bjq && run_bawk ;;",
      "esac",
      "",
    ].join("\n");
    const helloBlood = [
      "module hello_polyglot",
      "",
      "effect Log {",
      "  op emit(msg: String) -> Unit",
      "}",
      "",
      "struct Probe {",
      "  tool: String,",
      "  unsafe_blocks: u32,",
      "}",
      "",
      "fn summarize(p: Probe) -> String / {Log} {",
      "  perform Log.emit(p.tool)",
      '  "zero-unsafe blood running natively on Linux 7.3 aarch64"',
      "}",
      "",
    ].join("\n");
    const pipeSh = [
      "#!/bin/sh",
      "set -eu",
      "rm -f /workspace/polyglot.db",
      'sqlite3 /workspace/polyglot.db "CREATE TABLE pipe_events(id INTEGER PRIMARY KEY AUTOINCREMENT, item TEXT, doubled INT, rs_hash TEXT, go_len INT);"',
      "/opt/spore/micropython /workspace/hello.py | /opt/spore/lua /workspace/hello.lua | qjs /workspace/hello.js",
      "",
    ].join("\n");
    const libcfCoprocSh = [
      "#!/bin/sh",
      "set -eu",
      "cat /mnt/libcf/status",
      'printf "spore-polyglot-proof" > /mnt/libcf/digest && cat /mnt/libcf/digest.out',
      "printf '{\"query\":[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],\"vectors\":[[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],[0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0]],\"topK\":2}' > /mnt/libcf/search && cat /mnt/libcf/search.out",
      "",
    ].join("\n");
    const helloC = [
      "#include <stdio.h>",
      "int main(void) {",
      String.raw`  printf("hello from TinyCC ARM64 C99\n");`,
      "  return 0;",
      "}",
      "",
    ].join("\n");
    const helloJs = 'console.log("hello from quickjs " + JSON.stringify({ ok: true }));\n';
    const helloPy = 'for x in ["alpha:10", "beta:25", "gamma:40"]:\n    print(x)\n';
    const helloLua = 'for line in io.lines() do\n  local k, v = line:match("([^:]+):(%d+)")\n  if k then print(k .. "," .. tostring(tonumber(v) * 2)) end\nend\n';
    const helloSql = 'SELECT "hello from sqlite " || sqlite_version();\n';
    const fileList = [
      "README.md",
      "worker.mjs",
      "bench.sh",
      "blood_bench.sh",
      "pipe.sh",
      "libcf_coproc.sh",
      "hello.blood",
      "hello.c",
      "hello.js",
      "hello.py",
      "hello.lua",
      "hello.sql",
      "index.html",
      "spore.json",
    ];
    const bloodReadmeSection = [
      "",
      "## Blood CLI Suite (`bgrep`, `bfd`, `bdu`, `bjq`, `bawk`)",
      "",
      "Five memory-safe systems CLIs written end-to-end in **Blood** (`zero unsafe`, refinement types, typed effects, no GC) run natively on Linux 7.3 `aarch64` via lazy R2 binaries (`/opt/spore/*`) and a 3-file Debian 12 `glibc 2.36` overlay.",
      "",
      "| Tool | Baseline | Workloads in `blood_bench.sh` & `/api/lab/polyglot/blood-bench` |",
      "| :--- | :--- | :--- |",
      "| `bgrep` | `rg` | literal `'fn '` count, `-l 'effect '`, 3-way alternation, `--files` |",
      "| `bfd` | `find` | full tree walk, `-e blood`, `-t d` directories |",
      "| `bdu` | `du` | `--json` byte-exact total, `--by-ext` breakdown |",
      "| `bjq` | `jq` | NDJSON `select(.status >= 400)`, `-s` slurp sum, `group_by(.region)`, pure-Blood `test()` regex |",
      "| `bawk` | `awk` | CSV column `$4` sum, regex `status==200`, associative array group, `gsub()` rewrite |",
      "",
      "```sh",
      "sh /workspace/blood_bench.sh all",
      "sh /workspace/blood_bench.sh bgrep",
      "sh /workspace/blood_bench.sh bfd",
      "sh /workspace/blood_bench.sh bdu",
      "sh /workspace/blood_bench.sh bjq",
      "sh /workspace/blood_bench.sh bawk",
      "```",
      "",
      "Or trigger all 17 parity-verified head-to-head workloads from the **Preview** tab or `POST /api/lab/polyglot/blood-bench`.",
      "",
    ].join("\n");
    return {
      "worker.mjs": workerMjs,
      "bench.sh": benchSh,
      "blood_bench.sh": bloodBenchSh,
      "pipe.sh": pipeSh,
      "libcf_coproc.sh": libcfCoprocSh,
      "hello.blood": helloBlood,
      "hello.c": helloC,
      "hello.js": helloJs,
      "hello.py": helloPy,
      "hello.lua": helloLua,
      "hello.sql": helloSql,
      "spore.json": buildManifestJson(boxName, labId, meta.title, "linux-7.3-do+blood+libcf-simd128", "worker.mjs"),
      "README.md": `${buildGenericReadme(boxName, labId, meta.title, meta.summary, fileList)}${bloodReadmeSection}`,
      "index.html": buildLabPreviewHtml({
        boxName,
        labId,
        title: meta.title,
        summary: meta.summary,
        runtime: "linux-7.3-do+blood+libcf-simd128",
        entry: "worker.mjs",
        files: fileList,
        tools: meta.tools,
        starters: ["sh /workspace/blood_bench.sh all", "sh /workspace/bench.sh", "sh /workspace/libcf_coproc.sh", "cat /mnt/libcf/status"],
      }),
    };
  }

  if (labId === "mariovm") {
    const fileList = ["README.md", "index.html", "mario_vm.c", "policy.mario", "freeze.mario", "spore.json"];
    const files = {
      "mario_vm.c": buildMarioVmCSource(),
      "policy.mario": `${MARIO_POLICY_DSL}\n`,
      "freeze.mario": `${MARIO_FREEZE_DSL}\n`,
      "spore.json": buildManifestJson(boxName, labId, meta.title, meta.runtime, "mario_vm.c"),
      "README.md": buildGenericReadme(boxName, labId, meta.title, meta.summary, fileList),
      "index.html": buildLabPreviewHtml({
        boxName,
        labId,
        title: meta.title,
        summary: meta.summary,
        runtime: meta.runtime,
        entry: "policy.mario",
        files: fileList,
        tools: meta.tools,
        starters: meta.starters,
      }),
    };
    return files;
  }

  if (labId === "splat") {
    const fileList = ["README.md", "index.html", "scene.c", "spore.json"];
    return {
      "scene.c": SPLAT_PRESETS["torus-knot"],
      "spore.json": buildManifestJson(boxName, labId, meta.title, meta.runtime, "scene.c"),
      "README.md": buildGenericReadme(boxName, labId, meta.title, meta.summary, fileList),
      "index.html": buildLabPreviewHtml({
        boxName,
        labId,
        title: meta.title,
        summary: meta.summary,
        runtime: meta.runtime,
        entry: "scene.c",
        files: fileList,
        tools: meta.tools,
        starters: meta.starters,
      }),
    };
  }

  if (labId === "universes") {
    const fileList = ["README.md", "index.html", "physics.c", "spore.json"];
    return {
      "physics.c": PHYSICS_SIM_C,
      "spore.json": buildManifestJson(boxName, labId, meta.title, meta.runtime, "physics.c"),
      "README.md": buildGenericReadme(boxName, labId, meta.title, meta.summary, fileList),
      "index.html": buildLabPreviewHtml({
        boxName,
        labId,
        title: meta.title,
        summary: meta.summary,
        runtime: meta.runtime,
        entry: "physics.c",
        files: fileList,
        tools: meta.tools,
        starters: meta.starters,
      }),
    };
  }

  if (labId === "engram") {
    const engramClientC = "#include <stdio.h>\n#include <string.h>\n\nstatic int write_text(const char *path, const char *text) {\n  FILE *f = fopen(path, \"w\");\n  if (!f) return -1;\n  fputs(text, f);\n  fclose(f);\n  return 0;\n}\n\nstatic void dump_file(const char *label, const char *path) {\n  FILE *f = fopen(path, \"r\");\n  if (!f) {\n    printf(\"%s: unavailable\\n\", label);\n    return;\n  }\n  char buf[4096];\n  size_t n = fread(buf, 1, sizeof(buf) - 1, f);\n  buf[n] = 0;\n  fclose(f);\n  printf(\"=== %s ===\\n%s\\n\", label, buf);\n}\n\nint main(int argc, char **argv) {\n  const char *query = (argc > 1 && argv[1][0]) ? argv[1] : \"zero container durable object engram lookup\";\n  if (write_text(\"/mnt/ai/engram/query\", query) != 0) {\n    fprintf(stderr, \"failed to write /mnt/ai/engram/query\\n\");\n    return 1;\n  }\n  dump_file(\"engram_result\", \"/mnt/ai/engram/result.1.json\");\n  dump_file(\"engram_stats\", \"/mnt/ai/engram/stats\");\n  return 0;\n}\n";
    const runSh = [
      "#!/bin/sh",
      "set -eu",
      "tcc -static -o /workspace/engram_client /workspace/engram_client.c",
      '/workspace/engram_client "${1:-zero container durable object engram lookup}"',
      "cat /mnt/ai/status",
      "",
    ].join("\n");
    const fileList = ["README.md", "engram_client.c", "run.sh", "index.html", "spore.json"];
    const engramHtml = [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
      "<title>Engram · Sparse N-Gram Page LRU in /mnt/ai</title>",
      "<style>",
      ":root{color-scheme:light dark;--bg:#0a0d0b;--panel:#111714;--border:#233128;--fg:#edf3ef;--muted:#93a59a;--accent:#34d399;--mono:ui-monospace,SFMono-Regular,Menlo,monospace}",
      "@media(prefers-color-scheme:light){:root{--bg:#f8faf9;--panel:#fff;--border:#dce5df;--fg:#0f1712;--muted:#4d5f54;--accent:#047857}}",
      "*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 system-ui,-apple-system,sans-serif;padding:24px}",
      ".wrap{max-width:920px;margin:0 auto;display:grid;gap:16px}",
      ".card{background:var(--panel);border:1px solid var(--border);border-radius:12px;padding:18px}",
      "h1{margin:0 0 6px;font-size:20px;letter-spacing:-.02em}p{margin:0;color:var(--muted)}",
      ".row{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}",
      "input{flex:1;min-width:220px;padding:9px 12px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--fg);font:13px var(--mono)}",
      "button{padding:9px 14px;border-radius:8px;border:1px solid var(--border);background:var(--accent);color:#04110b;font-weight:600;cursor:pointer}",
      "button.sec{background:transparent;color:var(--fg)}",
      ".stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px}",
      ".stat{background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:12px}",
      ".stat b{display:block;font:600 18px var(--mono);margin-top:4px;color:var(--accent)}",
      "pre{margin:0;padding:14px;border-radius:8px;background:var(--bg);border:1px solid var(--border);font:12px/1.55 var(--mono);overflow:auto;max-height:360px;white-space:pre-wrap}",
      "</style></head><body><main class=\"wrap\">",
      '<section class="card"><h1>Engram · R2-Streamed Sparse N-Gram Memory (/mnt/ai/engram)</h1>',
      "<p>Compiles /workspace/engram_client.c inside Linux 7.3 with tcc -static, writes your query to /mnt/ai/engram/query, and reads hot-page LRU telemetry from /mnt/ai/engram/stats.</p>",
      '<div class="row"><input id="q" value="zero container durable object engram lookup" aria-label="Engram query"><button id="run" type="button">Query /mnt/ai/engram</button><button id="statsBtn" type="button" class="sec">Read LRU stats</button></div>',
      "</section>",
      '<section class="stats"><div class="stat">Status<b id="s-status">Ready</b></div><div class="stat">Cache Budget<b>2-4 MiB LRU</b></div><div class="stat">Last Latency<b id="s-ms">-</b></div><div class="stat">Mount Path<b>/mnt/ai/engram</b></div></section>',
      '<section class="card"><pre id="out">Click "Query /mnt/ai/engram" to compile engram_client.c with tcc and query the Plan 9 /mnt/ai/engram mount live.</pre></section>',
      "</main><script>",
      "const out=document.getElementById('out');const msEl=document.getElementById('s-ms');const stEl=document.getElementById('s-status');",
      "async function execCmd(cmd){stEl.textContent='Running...';const t0=performance.now();const r=await fetch('/api/exec',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({cmd})});const d=await r.json();msEl.textContent=Math.round(performance.now()-t0)+' ms';stEl.textContent=d.ok?'OK':'Error';out.textContent=d.stdout||d.stderr||JSON.stringify(d,null,2);}",
      "document.getElementById('run').addEventListener('click',()=>execCmd('sh /workspace/run.sh'));",
      "document.getElementById('statsBtn').addEventListener('click',()=>execCmd('cat /mnt/ai/engram/stats'));",
      "</script></body></html>",
    ].join("\n");
    return {
      "engram_client.c": engramClientC,
      "run.sh": runSh,
      "spore.json": buildManifestJson(boxName, labId, meta.title, meta.runtime, "engram_client.c"),
      "README.md": buildGenericReadme(boxName, labId, meta.title, meta.summary, fileList),
      "index.html": engramHtml,
    };
  }

  if (labId === "aigw") {
    const jobC = [
      "#include <stdio.h>",
      "",
      "int main(void) {",
      "  int sum = 0;",
      "  for (int i = 1; i <= 100; i++) sum += i;",
      String.raw`  printf("aigw-artifact sum=%d\n", sum);`,
      "  return 0;",
      "}",
      "",
    ].join("\n");
    const fileList = ["README.md", "index.html", "job.c", "spore.json"];
    return {
      "job.c": jobC,
      "spore.json": buildManifestJson(boxName, labId, meta.title, meta.runtime, "job.c"),
      "README.md": buildGenericReadme(boxName, labId, meta.title, meta.summary, fileList),
      "index.html": buildLabPreviewHtml({
        boxName,
        labId,
        title: meta.title,
        summary: meta.summary,
        runtime: meta.runtime,
        entry: "job.c",
        files: fileList,
        tools: meta.tools,
        starters: meta.starters,
      }),
    };
  }

  if (labId === "circuit" || labId === "policy-circuit" || labId === "divergence") {
    const circuitJs = [
      "export function evaluateCircuit(inputs) {",
      "  const secret = Number(inputs.secret ?? 0);",
      "  const query = Number(inputs.query ?? 0);",
      "  const allowed = Math.max(0, Math.min(1, query));",
      "  return { egress: allowed, secretTainted: secret > 0 };",
      "}",
      "",
    ].join("\n");
    const fileList = ["README.md", "index.html", "circuit.mjs", "spore.json"];
    return {
      "circuit.mjs": circuitJs,
      "spore.json": buildManifestJson(boxName, labId, meta.title, meta.runtime, "circuit.mjs"),
      "README.md": buildGenericReadme(boxName, labId, meta.title, meta.summary, fileList),
      "index.html": buildLabPreviewHtml({
        boxName,
        labId,
        title: meta.title,
        summary: meta.summary,
        runtime: meta.runtime,
        entry: "circuit.mjs",
        files: fileList,
        tools: meta.tools,
        starters: meta.starters,
      }),
    };
  }

  const runSh = [
    "#!/bin/sh",
    "set -eu",
    `echo "spore=${boxName}"`,
    `echo "title=${meta.title.replaceAll('"', "")}"`,
    "uname -a",
    "ls -la /workspace",
    "",
  ].join("\n");
  const fileList = ["README.md", "index.html", "run.sh", "spore.json"];
  return {
    "run.sh": runSh,
    "spore.json": buildManifestJson(boxName, labId, meta.title, meta.runtime, "run.sh"),
    "README.md": buildGenericReadme(boxName, labId, meta.title, meta.summary, fileList),
    "index.html": buildLabPreviewHtml({
      boxName,
      labId,
      title: meta.title,
      summary: meta.summary,
      runtime: meta.runtime,
      entry: "run.sh",
      files: fileList,
      tools: meta.tools,
      starters: meta.starters,
    }),
  };
}
