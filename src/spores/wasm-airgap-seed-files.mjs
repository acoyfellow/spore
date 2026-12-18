const README_MD = `# Wasm Airgap Sandbox — No-JIT Wasm-QuickJS vs Raw V8/JSG

Runs untrusted agent JavaScript inside **QuickJS inside static \`unkernel.wasm\`** (\`jit: false\`, 64 MiB linear memory, \`shadow: true\` isolated guest reset) instead of raw V8 + JSG.

## Why This Matters
- **Zero V8 JIT exposure:** Untrusted JS never reaches V8 Maglev/TurboFan or V8 built-in \`Array.prototype.sort\` type-confusion paths (\`CVE-2026-85046\`).
- **Zero workerd JSG exposure:** Guest JS never allocates C++ JSG wrappers (\`URLSearchParams\`, \`ByteLengthQueuingStrategy\`, \`Blob\`, \`WebSocket\`).
- **Dynamic Wasm stays disabled:** Static pre-compiled \`unkernel.wasm\` only — runtime \`WebAssembly.Module\` stays blocked (\`CVE-2026-87491\`).
- **Zero Containers:** Runs inside a Cloudflare Durable Object with \`kw_warden\` + \`Page-IFC\` armed synchronously.

## Files
- \`index.html\` — Live Wasm-QuickJS Airgap executor & Hacktron V8/JSG probe verifier
- \`agent_payload.js\` — Benign agent computation executed in QuickJS inside Linux 7.3
- \`jsg_probe.js\` — Safe probe confirming V8/JSG/WebAssembly host surfaces are absent inside guest QuickJS
- \`spore.json\` — Spore manifest
`;

const AGENT_PAYLOAD_JS = `const items = [42, 7, 19, 3, 99, 12];
items.sort((a, b) => a - b);
console.log(JSON.stringify({
  engine: "quickjs-in-unkernel-wasm",
  sorted: items,
  hasWebAssembly: typeof WebAssembly !== "undefined",
  hasURLSearchParams: typeof URLSearchParams !== "undefined",
  hasBlob: typeof Blob !== "undefined"
}));
`;

const JSG_PROBE_JS = `const arr = [3, 1, 2];
arr.sort((a, b) => a - b);
const probes = {
  v8SortExecutedInQuickJS: arr.join(",") === "1,2,3",
  webAssemblyExposed: typeof WebAssembly !== "undefined",
  urlSearchParamsExposed: typeof URLSearchParams !== "undefined",
  byteLengthStrategyExposed: typeof ByteLengthQueuingStrategy !== "undefined",
  blobExposed: typeof Blob !== "undefined",
  webSocketExposed: typeof WebSocket !== "undefined"
};
console.log(JSON.stringify(probes));
`;

const SPORE_JSON = JSON.stringify(
  {
    name: "wasm-airgap-sandbox",
    title: "Wasm Airgap Sandbox · No-JIT QuickJS in unkernel.wasm",
    runtime: "linux-7.3-do",
    entry: "index.html",
    zeroContainers: true,
    apiEndpoint: "/api/hacktron/airgap/exec",
  },
  null,
  2
);

const INDEX_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Wasm Airgap Sandbox · Spore</title>
<style>
:root { color-scheme: light; --bg: #fafafa; --card: #ffffff; --ink: #111815; --muted: #5b6861; --line: #e2e8e4; --ok: #15803d; --bad: #b91c1c; }
* { box-sizing: border-box; }
body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--ink); line-height: 1.45; }
main { max-width: 960px; margin: 0 auto; padding: 20px 16px 40px; }
h1 { margin: 0 0 6px; font-size: 20px; }
p.sub { margin: 0 0 14px; color: var(--muted); font-size: 13.5px; }
textarea { width: 100%; min-height: 140px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; padding: 10px; border: 1px solid var(--line); border-radius: 10px; background: var(--card); }
.bar { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; }
button { min-height: 36px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 13px; font-weight: 500; cursor: pointer; }
button.primary { background: var(--ink); color: #fff; border-color: var(--ink); }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 14px; margin-top: 12px; }
pre { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; white-space: pre-wrap; word-break: break-word; max-height: 320px; overflow: auto; }
.pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11.5px; font-weight: 600; background: #e8f5ec; color: var(--ok); }
</style>
</head>
<body>
<main>
  <h1>Wasm Airgap Sandbox <span id="pill" class="pill">ZERO V8 JIT · ZERO JSG</span></h1>
  <p class="sub">Execute untrusted agent JavaScript inside QuickJS running on static no-JIT unkernel.wasm with isolated shadow RAM reset.</p>
  <textarea id="code">${JSG_PROBE_JS.replace(/</g, "&lt;")}</textarea>
  <div class="bar">
    <button id="btn-run" class="primary" type="button">Run Inside Wasm-QuickJS Airgap</button>
    <button id="btn-probe" type="button">Load V8/JSG/Wasm Surface Probe</button>
    <button id="btn-benign" type="button">Load Agent Compute Payload</button>
  </div>
  <section class="card">
    <pre id="out">Click Run to execute inside live Linux 7.3 QuickJS Wasm airgap.</pre>
  </section>
</main>
<script>
(function(){
  var codeEl = document.getElementById("code");
  var outEl = document.getElementById("out");
  var probeSrc = ${JSON.stringify(JSG_PROBE_JS)};
  var benignSrc = ${JSON.stringify(AGENT_PAYLOAD_JS)};
  async function runCode() {
    outEl.textContent = "Executing inside static unkernel.wasm QuickJS...";
    var res = await fetch("/api/hacktron/airgap/exec?box=wasm-airgap-sandbox", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: codeEl.value })
    });
    var data = await res.json();
    outEl.textContent = JSON.stringify(data, null, 2);
  }
  document.getElementById("btn-run").addEventListener("click", runCode);
  document.getElementById("btn-probe").addEventListener("click", function(){ codeEl.value = probeSrc; });
  document.getElementById("btn-benign").addEventListener("click", function(){ codeEl.value = benignSrc; });
})();
</script>
</body>
</html>
`;

export function buildWasmAirgapSeedFiles() {
  return {
    "README.md": README_MD,
    "index.html": INDEX_HTML,
    "agent_payload.js": AGENT_PAYLOAD_JS,
    "jsg_probe.js": JSG_PROBE_JS,
    "spore.json": SPORE_JSON,
  };
}
