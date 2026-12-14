const README_MD = `# Peach Claims Demo — Agent Preview Protocol & 4 KB Lazy SDK

Inspired by PeachSim's Durable Object runtime and agent-native CLI:

1. **Navigation State:** Live structured route, modal stack, and focus state exposed via \`window.__SPORE_PREVIEW_AGENT__.getNavigationState()\`.
2. **Animation Settling Awareness:** Deterministic \`waitSettled()\` tracks \`document.getAnimations()\`, CSS transitions, and in-flight fetches so coding agents never race transitions.
3. **Falsifiable UI Claims:** Machine-checkable claims (\`route_is\`, \`animations_settled\`, \`no_horizontal_overflow\`, \`min_touch_target\`, \`zero_console_errors\`, \`ram_clean\`) gate branch promotion from \`building\` to \`ready_for_human\`.
4. **4 KB Function-Level Lazy SDK Pager:** Mounts a 16 MiB virtual SDK in <1 ms with zero eager download and pages only the exact 4 KB chunks touched by called symbols.

## Files
- \`index.html\` — Interactive mobile/web preview frame with live Claims & Lazy SDK HUD
- \`claims.json\` — Declarative branch promotion claims contract
- \`spore.json\` — Spore manifest
`;

const CLAIMS_JSON = JSON.stringify(
  {
    requireSettled: true,
    requireRamClean: true,
    claims: [
      { kind: "route_is", route: "/" },
      { kind: "animations_settled" },
      { kind: "no_horizontal_overflow", maxPx: 1 },
      { kind: "min_touch_target", minPx: 24 },
      { kind: "text_present", text: "Peach Claims" },
      { kind: "zero_console_errors" },
      { kind: "zero_duplicate_fetches" },
      { kind: "ram_clean" },
    ],
  },
  null,
  2
);

const SPORE_JSON = JSON.stringify(
  {
    name: "peach-claims-demo",
    title: "Peach Claims · Agent Preview & 4 KB Lazy SDK",
    runtime: "vite-preview-do",
    entry: "index.html",
    zeroContainers: true,
    goldenPath: "preview-claims-lazy-sdk",
  },
  null,
  2
);

const INDEX_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Peach Claims · Spore Agent Preview</title>
<style>
:root { color-scheme: light; --bg: #f6f8f7; --card: #ffffff; --ink: #111815; --muted: #58655e; --line: #dde5e0; --accent: #15803d; }
* { box-sizing: border-box; }
body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--ink); }
.shell { max-width: 860px; margin: 0 auto; padding: 20px 16px 40px; display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; }
.phone { background: var(--card); border: 1px solid var(--line); border-radius: 22px; padding: 16px; box-shadow: 0 8px 24px rgba(0,0,0,0.06); }
.panel { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 16px; }
h1 { margin: 0 0 6px; font-size: 18px; }
p { margin: 0 0 12px; color: var(--muted); font-size: 13px; }
nav { display: flex; gap: 6px; margin-bottom: 12px; }
button { min-height: 36px; min-width: 36px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 13px; font-weight: 500; cursor: pointer; }
button.active, button.primary { background: var(--ink); color: #fff; border-color: var(--ink); }
.screen { min-height: 120px; padding: 12px; border-radius: 12px; background: #f2f6f3; transition: transform 180ms ease, opacity 180ms ease; }
.screen.animating { transform: translateY(6px); opacity: 0.7; }
pre { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; white-space: pre-wrap; word-break: break-word; max-height: 240px; overflow: auto; }
.badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; background: #e8f5ec; color: var(--accent); }
</style>
</head>
<body>
<main class="shell">
  <section class="phone">
    <h1>Peach Claims <span id="gate-badge" class="badge">SETTLED</span></h1>
    <p>Deterministic navigation, animation settling, and machine-checkable UI claims.</p>
    <nav aria-label="Device routes">
      <button type="button" data-route="/" class="active">Home</button>
      <button type="button" data-route="/wallet">Wallet</button>
      <button type="button" data-route="/claims">Claims</button>
    </nav>
    <div id="screen" class="screen">
      <strong id="screen-title">Home Screen</strong>
      <p id="screen-body">Zero containers. Live Durable Object preview with agent-native claims.</p>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;">
      <button id="btn-run-claims" class="primary" type="button">Verify Claims</button>
      <button id="btn-lazy-sdk" type="button">Bench 4 KB Lazy SDK</button>
    </div>
  </section>
  <section class="panel">
    <h1>Agent Telemetry</h1>
    <p>Reads <code>window.__SPORE_PREVIEW_AGENT__</code> + <code>/api/lazy-sdk/bench</code>.</p>
    <pre id="hud">Initializing preview bridge...</pre>
  </section>
</main>
<script>
(function(){
  var screen = document.getElementById("screen");
  var screenTitle = document.getElementById("screen-title");
  var screenBody = document.getElementById("screen-body");
  var hud = document.getElementById("hud");
  var badge = document.getElementById("gate-badge");
  var routes = {
    "/": { title: "Home Screen", body: "Zero containers. Live Durable Object preview with agent-native claims." },
    "/wallet": { title: "Wallet Screen", body: "Simulated mobile flow with deterministic animation settling." },
    "/claims": { title: "Claims Gate", body: "Branch promotes building -> ready_for_human only when settled and RAM-clean." }
  };

  function navigate(route) {
    location.hash = "#" + route;
    var info = routes[route] || routes["/"];
    screen.classList.add("animating");
    badge.textContent = "ANIMATING";
    screenTitle.textContent = info.title;
    screenBody.textContent = info.body;
    var btns = document.querySelectorAll("nav button");
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle("active", btns[i].getAttribute("data-route") === route);
    }
    window.setTimeout(function(){
      screen.classList.remove("animating");
      badge.textContent = "SETTLED";
      refreshHud();
    }, 180);
  }

  function refreshHud() {
    if (!window.__SPORE_PREVIEW_AGENT__) {
      hud.textContent = "Waiting for __SPORE_PREVIEW_AGENT__...";
      return;
    }
    var res = window.__SPORE_PREVIEW_AGENT__.evaluateClaims([
      { kind: "animations_settled" },
      { kind: "no_horizontal_overflow", maxPx: 1 },
      { kind: "min_touch_target", minPx: 24 },
      { kind: "text_present", text: "Peach Claims" },
      { kind: "zero_console_errors" },
      { kind: "ram_clean" }
    ]);
    hud.textContent = JSON.stringify(res, null, 2);
  }

  var navBtns = document.querySelectorAll("nav button");
  for (var i = 0; i < navBtns.length; i++) {
    navBtns[i].addEventListener("click", function(ev){
      navigate(ev.currentTarget.getAttribute("data-route"));
    });
  }

  document.getElementById("btn-run-claims").addEventListener("click", async function(){
    if (window.__SPORE_PREVIEW_AGENT__) {
      await window.__SPORE_PREVIEW_AGENT__.waitSettled({ timeoutMs: 1000, quietMs: 40 });
    }
    refreshHud();
  });

  document.getElementById("btn-lazy-sdk").addEventListener("click", async function(){
    var res = await fetch("/api/lazy-sdk/bench", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ callCount: 8 })
    });
    var data = await res.json();
    hud.textContent = JSON.stringify(data, null, 2);
  });

  window.setTimeout(refreshHud, 50);
})();
</script>
</body>
</html>
`;

export function buildPeachClaimsSeedFiles() {
  return {
    "README.md": README_MD,
    "index.html": INDEX_HTML,
    "claims.json": CLAIMS_JSON,
    "spore.json": SPORE_JSON,
  };
}
