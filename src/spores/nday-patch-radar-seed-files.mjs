const README_MD = `# N-Day Patch Radar — Continuous Upstream Commit-to-Repro & Signed Patch-Gap Receipts

Agentic exploit pipelines now turn public upstream V8/JSG/kernel fix commits into working remote n-days in **~11 hours** — far faster than multi-week release trains.

## What Runs Live Here
1. **Deterministic Security Commit Classifier:** Scores upstream commits across \`v8/v8\`, \`cloudflare/workerd\`, \`unkernel\`, \`busybox\`, and \`tcc\` with zero LLM in the trust path.
2. **Patch-Gap Exposure Calculator:** Compares \`upstreamFixedAt\` against deployed runtime \`builtAt\` and flags \`HOTFIX_NOW\` whenever the gap approaches the 11-hour weaponization threshold.
3. **Isolated Shadow Probe:** Optionally runs non-weaponized invariant probes inside a \`shadow: true\` Linux 7.3 Durable Object.
4. **Ed25519 Signed Patch-Gap Receipt:** Emits a canonical-JSON, tamper-evident Ed25519 receipt verifiable offline.

## Files
- \`index.html\` — Live N-Day Patch Radar scanner & receipt verifier UI
- \`feed.json\` — Built-in Hacktron timeline & Spore runtime commit feed
- \`spore.json\` — Spore manifest
`;

const FEED_JSON = JSON.stringify(
  [
    {
      id: "v8-cve-2026-85046",
      repo: "v8/v8",
      cve: "CVE-2026-85046",
      title: "Fix Array.prototype.sort elements-kind type confusion under custom comparator",
      authoredAt: "2026-08-07T10:00:00.000Z",
    },
    {
      id: "v8-cve-2026-87491",
      repo: "v8/v8",
      cve: "CVE-2026-87491",
      title: "Harden WasmGetOwnProperty against V8 heap sandbox pointer corruption",
      authoredAt: "2026-08-11T14:00:00.000Z",
    },
    {
      id: "workerd-jsg-wrapper-handle",
      repo: "cloudflare/workerd",
      cve: "WORKERD-JSG-UAF",
      title: "Enforce typed handle tag and generation check on JSG wrapper handle resolution to stop UAF",
      authoredAt: "2026-08-18T18:00:00.000Z",
    },
  ],
  null,
  2
);

const SPORE_JSON = JSON.stringify(
  {
    name: "nday-patch-radar",
    title: "N-Day Patch Radar · Upstream Commit-to-Repro & Signed Receipts",
    runtime: "linux-7.3-do",
    entry: "index.html",
    zeroContainers: true,
    apiEndpoint: "/api/hacktron/nday-radar/scan",
  },
  null,
  2
);

const INDEX_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>N-Day Patch Radar · Spore</title>
<style>
:root { color-scheme: light; --bg: #fafafa; --card: #ffffff; --ink: #111815; --muted: #5b6861; --line: #e2e8e4; --warn: #b45309; }
* { box-sizing: border-box; }
body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--ink); line-height: 1.45; }
main { max-width: 960px; margin: 0 auto; padding: 20px 16px 40px; }
h1 { margin: 0 0 6px; font-size: 20px; }
p.sub { margin: 0 0 14px; color: var(--muted); font-size: 13.5px; }
.bar { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; }
button { min-height: 36px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 13px; font-weight: 500; cursor: pointer; }
button.primary { background: var(--ink); color: #fff; border-color: var(--ink); }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 14px; margin-top: 12px; }
pre { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; white-space: pre-wrap; word-break: break-word; max-height: 380px; overflow: auto; }
.pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11.5px; font-weight: 600; background: #fef3c7; color: var(--warn); }
</style>
</head>
<body>
<main>
  <h1>N-Day Patch Radar <span class="pill">ED25519 SIGNED RECEIPTS</span></h1>
  <p class="sub">Scan upstream V8/workerd/unkernel security-shaped commits against deployed build timestamps and mint verifiable Patch-Gap Receipts.</p>
  <div class="bar">
    <button id="btn-scan" class="primary" type="button">Scan Hacktron Timeline (Unpatched Build)</button>
    <button id="btn-patched" type="button">Scan Against Patched Build</button>
    <button id="btn-live" type="button">Scan + Run Live Shadow DO Probes</button>
  </div>
  <section class="card">
    <pre id="out">Click Scan to mint signed Ed25519 Patch-Gap Receipts.</pre>
  </section>
</main>
<script>
(function(){
  var out = document.getElementById("out");
  async function scan(body) {
    out.textContent = "Scanning upstream commits and signing Ed25519 Patch-Gap Receipts...";
    var res = await fetch("/api/hacktron/nday-radar/scan?box=nday-patch-radar", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    out.textContent = JSON.stringify(await res.json(), null, 2);
  }
  document.getElementById("btn-scan").addEventListener("click", function(){
    scan({ deployedRuntime: { name: "workers-v8-m151", version: "151.0.7922", builtAt: "2026-08-01T00:00:00.000Z" }, nowIso: "2026-08-18T12:00:00.000Z" });
  });
  document.getElementById("btn-patched").addEventListener("click", function(){
    scan({ deployedRuntime: { name: "workers-v8-m153", version: "153.0.8100", builtAt: "2026-12-16T00:00:00.000Z" }, nowIso: "2026-12-18T12:00:00.000Z" });
  });
  document.getElementById("btn-live").addEventListener("click", function(){
    scan({ runShadowProbes: true, deployedRuntime: { name: "spore-workerd", version: "1.20261127.1", builtAt: "2026-08-01T00:00:00.000Z" }, nowIso: "2026-08-18T12:00:00.000Z" });
  });
})();
</script>
</body>
</html>
`;

export function buildNdayPatchRadarSeedFiles() {
  return {
    "README.md": README_MD,
    "index.html": INDEX_HTML,
    "feed.json": FEED_JSON,
    "spore.json": SPORE_JSON,
  };
}
