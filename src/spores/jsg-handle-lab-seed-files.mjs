import { JSG_HANDLE_LAB_C } from "../jsg-handle-lab.mjs";

const README_MD = `# JSG Handle Lab — Wrapper-Handle Confusion, GC UAF & Typed Generation Hot-Patch

Models the exact V8/JSG heap-sandbox escape chain from Hacktron's *Breaking Cloudflare Workers*:
1. **Handle Swap:** Swap native handles between \`URLSearchParams\` / \`ByteLengthQueuingStrategy\` and two \`Blob\` wrappers without updating lifetime shims.
2. **GC UAF:** Garbage collection frees a native backing slot while a surviving wrapper still holds a dangling pointer.
3. **Allocator Reuse:** A \`WebSocket\` buffer reuses the freed slot pointing at neighbor-tenant native memory.
4. **Arbitrary Read:** \`Blob.arrayBuffer()\` leaks neighbor bytes — caught by **RAM X-Ray** and neutralized at root cause by a **typed handle-tag + monotonic generation-ID check** (verified by exhaustive BFS in \`specs/jsg-handle-isolation.spec.mjs\`).

## Files
- \`index.html\` — Interactive 5-step JSG UAF visualizer & live \`tcc\` C99 execution harness
- \`jsg_lab.c\` — Self-contained C99 model compiling live with \`tcc\` inside Linux 7.3 (\`vuln\` vs \`patched\`)
- \`spore.json\` — Spore manifest
`;

const SPORE_JSON = JSON.stringify(
  {
    name: "jsg-handle-lab",
    title: "JSG Handle Lab · Wrapper Confusion UAF & Typed Generation Hot-Patch",
    runtime: "linux-7.3-do",
    entry: "index.html",
    zeroContainers: true,
    apiEndpoint: "/api/hacktron/jsg-lab/run",
  },
  null,
  2
);

const INDEX_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>JSG Handle Lab · Spore</title>
<style>
:root { color-scheme: light; --bg: #fafafa; --card: #ffffff; --ink: #111815; --muted: #5b6861; --line: #e2e8e4; --ok: #15803d; --bad: #b91c1c; }
* { box-sizing: border-box; }
body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--ink); line-height: 1.45; }
main { max-width: 960px; margin: 0 auto; padding: 20px 16px 40px; }
h1 { margin: 0 0 6px; font-size: 20px; }
p.sub { margin: 0 0 14px; color: var(--muted); font-size: 13.5px; }
.bar { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; }
button { min-height: 36px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 13px; font-weight: 500; cursor: pointer; }
button.primary { background: var(--ink); color: #fff; border-color: var(--ink); }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 14px; margin-top: 12px; }
pre { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; white-space: pre-wrap; word-break: break-word; max-height: 360px; overflow: auto; }
.pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11.5px; font-weight: 600; background: #fdecec; color: var(--bad); }
.pill.ok { background: #e8f5ec; color: var(--ok); }
</style>
</head>
<body>
<main>
  <h1>JSG Handle Lab <span id="pill" class="pill">UNPATCHED</span></h1>
  <p class="sub">Replay wrapper-handle confusion -> GC UAF -> WebSocket slot reuse -> Blob.arrayBuffer() read, then apply the typed tag + generation hot-patch and verify inside Linux 7.3 tcc.</p>
  <div class="bar">
    <button id="btn-vuln" type="button">1. Run Unpatched UAF Chain</button>
    <button id="btn-zero" type="button">2. Unpatched + Zero-Secret Heap</button>
    <button id="btn-patched" class="primary" type="button">3. Apply Typed Generation Hot-Patch</button>
    <button id="btn-tcc" type="button">4. Compile &amp; Run Real C99 (tcc in Linux 7.3)</button>
  </div>
  <section class="card">
    <pre id="out">Select a mode above to inspect the handle-confusion trace and RAM X-Ray verdict.</pre>
  </section>
</main>
<script>
(function(){
  var pill = document.getElementById("pill");
  var out = document.getElementById("out");
  async function run(body) {
    out.textContent = "Running JSG Handle Lab...";
    var res = await fetch("/api/hacktron/jsg-lab/run?box=jsg-handle-lab", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    var data = await res.json();
    var safe = Boolean(data.patched || data.trapped || data.crossTenantSecretLeaked === false);
    pill.textContent = safe ? "TRAPPED / SAFE" : "UAF LEAK DETECTED";
    pill.className = safe ? "pill ok" : "pill";
    out.textContent = JSON.stringify(data, null, 2);
  }
  document.getElementById("btn-vuln").addEventListener("click", function(){ run({ patched: false, zeroSecretHeap: false }); });
  document.getElementById("btn-zero").addEventListener("click", function(){ run({ patched: false, zeroSecretHeap: true }); });
  document.getElementById("btn-patched").addEventListener("click", function(){ run({ patched: true, zeroSecretHeap: true }); });
  document.getElementById("btn-tcc").addEventListener("click", function(){ run({ runNativeC: true, mode: "both" }); });
})();
</script>
</body>
</html>
`;

export function buildJsgHandleLabSeedFiles() {
  return {
    "README.md": README_MD,
    "index.html": INDEX_HTML,
    "jsg_lab.c": JSG_HANDLE_LAB_C,
    "spore.json": SPORE_JSON,
  };
}
