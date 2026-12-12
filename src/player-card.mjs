const SLASH = String.fromCharCode(47);
const HTTPS_PREFIX = ["https:", "", ""].join(SLASH);

function escapeHtml(raw) {
  return String(raw || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeJsString(raw) {
  return JSON.stringify(String(raw || "")).replaceAll("<", String.raw`\u003c`);
}

export function buildEmbedFrameHeaders(extra = {}) {
  return {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": "frame-ancestors *",
    "referrer-policy": "strict-origin-when-cross-origin",
    "cache-control": "public, max-age=30",
    ...extra,
  };
}

export function renderSporeEmbedTerminalHtml({
  origin,
  boxName,
  title,
  subtitle = "",
  repoUrl,
}) {
  const base = String(origin || `${HTTPS_PREFIX}spore.customer0.dev`).replace(/\/+$/, "");
  const safeBox = escapeHtml(boxName);
  const safeTitle = escapeHtml(title || boxName);
  const safeSubtitle = escapeHtml(subtitle || "Live Linux 7.3 terminal on Spore");
  const fullRepoUrl = repoUrl && repoUrl.startsWith("http") ? repoUrl : `${base}${repoUrl || `/repo/${encodeURIComponent(boxName)}`}`;
  const ptyPath = `/ws/pty?box=${encodeURIComponent(boxName)}&cols=96&rows=28`;
  const execPath = `/api/exec?box=${encodeURIComponent(boxName)}`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${safeTitle} · Spore Terminal Embed</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;padding:0;width:100%;height:100%;background:#070b08;color:#e5ece6;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;overflow:hidden}
  .shell{display:flex;flex-direction:column;height:100vh;width:100vw}
  .bar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;border-bottom:1px solid #1b271e;background:#0c120d;font-size:12px}
  .left{display:flex;align-items:center;gap:8px;min-width:0}
  .dot{width:8px;height:8px;border-radius:999px;background:#4ade80;box-shadow:0 0 8px rgba(74,222,128,0.65);flex-shrink:0}
  .title{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .mode{font-size:10px;padding:2px 7px;border-radius:999px;border:1px solid rgba(74,222,128,0.32);color:#86efac;background:rgba(21,128,61,0.18)}
  .out{flex:1;margin:0;padding:12px 14px;overflow:auto;font-size:12px;line-height:1.5;color:#d6e3d8;background:#070b08;white-space:pre-wrap;word-break:break-word}
  .prompt-row{display:flex;align-items:center;gap:8px;padding:8px 14px;border-top:1px solid #1b271e;background:#0a0f0b}
  .ps1{color:#4ade80;font-weight:600;user-select:none}
  .cmd{flex:1;border:0;outline:0;background:transparent;color:#eef7ef;font:inherit;font-size:12px}
  .btn{border:1px solid #1f2d22;background:#111a14;color:#d6e3d8;border-radius:6px;padding:4px 9px;font:inherit;font-size:11px;cursor:pointer}
  .btn:hover{border-color:#4ade80;color:#fff}
  .open{color:#86efac;text-decoration:none;font-size:11px}
</style>
</head>
<body>
<div class="shell" data-spore-embed-terminal="1" data-box="${safeBox}" data-pty-path="${escapeHtml(ptyPath)}">
  <div class="bar">
    <div class="left">
      <span class="dot"></span>
      <span class="title">${safeTitle}</span>
      <span class="mode" id="term-mode">CONNECTING</span>
    </div>
    <a class="open" href="${escapeHtml(fullRepoUrl)}" target="_blank" rel="noopener noreferrer">Open in Spore ↗</a>
  </div>
  <pre class="out" id="term-out">${safeSubtitle}\n$ </pre>
  <form class="prompt-row" id="term-form">
    <span class="ps1">$</span>
    <input class="cmd" id="term-input" type="text" autocomplete="off" spellcheck="false" placeholder="uname -a" aria-label="Shell command" />
    <button class="btn" type="submit">Run</button>
  </form>
</div>
<script>
(function(){
  var out = document.getElementById("term-out");
  var modeEl = document.getElementById("term-mode");
  var form = document.getElementById("term-form");
  var input = document.getElementById("term-input");
  var ptyPath = ${escapeJsString(ptyPath)};
  var execPath = ${escapeJsString(execPath)};
  var ws = null;
  var ptyReady = false;
  function append(text) {
    out.textContent += text;
    out.scrollTop = out.scrollHeight;
  }
  function connectPty() {
    try {
      var proto = location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(proto + String.fromCharCode(47, 47) + location.host + ptyPath);
      ws.onopen = function() {
        ptyReady = true;
        modeEl.textContent = "LIVE PTY";
      };
      ws.onmessage = function(ev) {
        if (typeof ev.data === "string") {
          append(ev.data);
        }
      };
      ws.onerror = function() {
        ptyReady = false;
        modeEl.textContent = "EXEC FALLBACK";
      };
      ws.onclose = function() {
        ptyReady = false;
        modeEl.textContent = "EXEC FALLBACK";
      };
    } catch (_e) {
      ptyReady = false;
      modeEl.textContent = "EXEC FALLBACK";
    }
  }
  connectPty();
  form.addEventListener("submit", function(ev) {
    ev.preventDefault();
    var cmd = (input.value || "").trim();
    if (!cmd) return;
    input.value = "";
    if (ptyReady && ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: "input", data: cmd + "\n" }));
      return;
    }
    append(cmd + "\n");
    fetch(execPath, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd: cmd, shadow: true })
    }).then(function(r) { return r.json(); }).then(function(d) {
      if (d && d.stdout) append(d.stdout);
      if (d && d.stderr) append(d.stderr);
      if (d && !d.ok && d.error) append(d.error + "\n");
      append("$ ");
    }).catch(function(err) {
      append(String(err) + "\n$ ");
    });
  });
})();
</script>
</body>
</html>`;
}

export function renderSporeEmbedPlayerHtml({
  origin,
  boxName,
  title,
  subtitle = "",
  repoUrl,
  appUrl,
  hasWebPreview = false,
  isUnclaimed = false,
  sourceUrl = "",
  headOid = "",
  fileNames = [],
}) {
  const base = String(origin || `${HTTPS_PREFIX}spore.customer0.dev`).replace(/\/+$/, "");
  const safeTitle = escapeHtml(title || boxName);
  const safeSubtitle = escapeHtml(subtitle || "Live edge computer on Spore");
  const fullRepoUrl = repoUrl && repoUrl.startsWith("http") ? repoUrl : `${base}${repoUrl || "/"}`;
  const fullAppUrl = appUrl && appUrl.startsWith("http") ? appUrl : `${base}${appUrl || `/app/${encodeURIComponent(boxName)}/`}`;
  const shortSha = headOid ? String(headOid).slice(0, 7) : "";
  const badgeText = isUnclaimed ? `UNCLAIMED${shortSha ? ` · ${shortSha}` : ""}` : "LIVE SPORE";
  const safeBadge = escapeHtml(badgeText);

  if (hasWebPreview) {
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${safeTitle} · Spore Live Player</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#070b08;color:#eef2ee;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif}
  iframe{position:fixed;inset:0;width:100%;height:100%;border:0;background:#070b08}
  .pill{position:fixed;right:12px;bottom:12px;z-index:20;display:inline-flex;align-items:center;gap:8px;padding:6px 11px;border-radius:999px;background:rgba(7,11,8,0.82);backdrop-filter:blur(8px);border:1px solid rgba(132,255,78,0.28);color:#eef2ee;text-decoration:none;font-size:12px;font-weight:500;line-height:1;box-shadow:0 6px 20px rgba(0,0,0,0.45);transition:transform 140ms ease,border-color 140ms ease}
  .pill:hover{transform:translateY(-1px);border-color:rgba(132,255,78,0.7)}
  .dot{width:7px;height:7px;border-radius:999px;background:#4ade80;box-shadow:0 0 8px #4ade80}
  .tag{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;color:#a3e635;letter-spacing:0.04em}
  .open{color:#9ca3af;font-size:11px}
</style>
</head>
<body>
<iframe src="${escapeHtml(fullAppUrl)}" title="${safeTitle}" sandbox="allow-scripts allow-forms allow-popups" allow="fullscreen; autoplay" referrerpolicy="no-referrer"></iframe>
<a class="pill" href="${escapeHtml(fullRepoUrl)}" target="_blank" rel="noopener noreferrer">
  <span class="dot"></span>
  <span>${safeTitle}</span>
  <span class="tag">${safeBadge}</span>
  <span class="open">Open in Spore ↗</span>
</a>
</body>
</html>`;
  }

  const shownFiles = (Array.isArray(fileNames) ? fileNames : [])
    .filter((f) => f && !f.startsWith(".spore-"))
    .slice(0, 10);
  const initialFile =
    shownFiles.find((f) => /^readme/i.test(f)) ||
    shownFiles.find((f) => /\.(ts|tsx|js|mjs|py|rs|go|c|sh|json)$/i.test(f)) ||
    shownFiles[0] ||
    "";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${safeTitle} · Spore Live Player</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;padding:0;width:100%;height:100%;background:#090d0a;color:#e5ece6;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;overflow:hidden}
  .wrap{display:flex;flex-direction:column;height:100vh;width:100vw}
  .top{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-bottom:1px solid #1b271e;background:#0c120d}
  .brand{display:flex;align-items:center;gap:10px;min-width:0}
  .dot{width:9px;height:9px;border-radius:999px;background:#4ade80;box-shadow:0 0 10px rgba(74,222,128,0.65);flex-shrink:0}
  .title{font-weight:600;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .badge{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;padding:2px 7px;border-radius:999px;border:1px solid rgba(74,222,128,0.3);color:#86efac;background:rgba(21,128,61,0.18);flex-shrink:0}
  .sub{padding:8px 16px;font-size:12px;color:#98a89b;border-bottom:1px solid #151f18;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .tabs{display:flex;align-items:center;gap:6px;padding:8px 16px;overflow-x:auto;border-bottom:1px solid #151f18;background:#0a0f0b}
  .tab{border:1px solid #1f2d22;background:#101712;color:#b8c7bb;border-radius:7px;padding:4px 9px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;cursor:pointer;white-space:nowrap}
  .tab.active{border-color:#4ade80;color:#eef7ef;background:#142519}
  pre{flex:1;margin:0;padding:14px 16px;overflow:auto;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;line-height:1.55;color:#d6e3d8;background:#070b08;white-space:pre-wrap;word-break:break-word}
  .foot{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 16px;border-top:1px solid #1b271e;background:#0c120d;font-size:12px;color:#8ea192}
  .cta{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:8px;background:#15803d;color:#fff;text-decoration:none;font-weight:600;font-size:12px}
  .cta:hover{background:#16a34a}
</style>
</head>
<body>
<div class="wrap">
  <div class="top">
    <div class="brand">
      <span class="dot"></span>
      <span class="title">${safeTitle}</span>
      <span class="badge">${safeBadge}</span>
    </div>
    <a class="cta" href="${escapeHtml(fullRepoUrl)}" target="_blank" rel="noopener noreferrer">Open live Spore ↗</a>
  </div>
  <div class="sub">${safeSubtitle}${sourceUrl ? ` · ${escapeHtml(sourceUrl)}` : ""}</div>
  <div class="tabs" id="tabs"></div>
  <pre id="viewer">Loading workspace files…</pre>
  <div class="foot">
    <span>Interactive Spore preview · read-only</span>
    <span>${shownFiles.length} files</span>
  </div>
</div>
<script>
const BOX = ${escapeJsString(boxName)};
const FILES = ${JSON.stringify(shownFiles)};
let current = ${escapeJsString(initialFile)};
const tabsEl = document.getElementById("tabs");
const viewerEl = document.getElementById("viewer");
async function loadFile(path) {
  current = path;
  renderTabs();
  if (!path) { viewerEl.textContent = "No files to preview."; return; }
  viewerEl.textContent = "Loading " + path + "…";
  try {
    const res = await fetch("/api/files/" + encodeURIComponent(path) + "?box=" + encodeURIComponent(BOX));
    if (!res.ok) { viewerEl.textContent = "Could not load " + path; return; }
    const txt = await res.text();
    viewerEl.textContent = txt.slice(0, 24000);
  } catch {
    viewerEl.textContent = "Failed to load " + path;
  }
}
function renderTabs() {
  tabsEl.textContent = "";
  for (const name of FILES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = name === current ? "tab active" : "tab";
    btn.textContent = name;
    btn.onclick = () => loadFile(name);
    tabsEl.appendChild(btn);
  }
}
renderTabs();
loadFile(current);
</script>
</body>
</html>`;
}

export function renderNotFoundPage({
  origin,
  pathname,
  status = 404,
  title = "",
  subtitle = "",
  owner = "",
  repo = "",
  renderHeadMetaFn = null,
}) {
  const base = String(origin || `${HTTPS_PREFIX}spore.customer0.dev`).replace(/\/+$/, "");
  const safePath = escapeHtml(pathname || "/");
  const pageTitle = title || (owner && repo ? `No Spore at /${owner}/${repo}` : "Page not found");
  const pageSubtitle =
    subtitle || "It doesn't exist, or you need to sign in to see it.";
  const headMeta =
    typeof renderHeadMetaFn === "function"
      ? renderHeadMetaFn(base, {
          title: `${pageTitle} · Spore`,
          description: pageSubtitle,
          path: pathname || "/",
          robots: "noindex, nofollow",
        })
      : `<title>${escapeHtml(pageTitle)} · Spore</title>`;

  const showSuggestions = Boolean(owner && repo && !owner.includes(".") && status === 404);
  const suggestionsHtml = showSuggestions
    ? `<div class="suggest">
        <div class="suggest-label">Looking for an external Git repository?</div>
        <div class="suggest-links">
          <a class="chip" href="/github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}">github.com/${escapeHtml(owner)}/${escapeHtml(repo)} →</a>
          <a class="chip" href="/gitlab.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}">gitlab.com/${escapeHtml(owner)}/${escapeHtml(repo)} →</a>
          <a class="chip" href="/codeberg.org/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}">codeberg.org/${escapeHtml(owner)}/${escapeHtml(repo)} →</a>
        </div>
      </div>`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
${headMeta}
<script>
  try {
    const saved = localStorage.getItem("spore-theme");
    const prefersDark = matchMedia("(prefers-color-scheme: dark)").matches;
    if (saved === "dark" || (!saved && prefersDark)) document.documentElement.classList.add("dark");
  } catch {}
</script>
<style>
  :root{--bg:#f8faf7;--card:#ffffff;--line:#e4e8e2;--ink:#111713;--muted:#5c6860;--accent:#15803d;--accent-soft:#ecfdf3;--chip:#f2f5f1}
  .dark{--bg:#070b08;--card:#0e1410;--line:#1d2820;--ink:#edf2ee;--muted:#8fa094;--accent:#4ade80;--accent-soft:rgba(74,222,128,0.12);--chip:#131c15}
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;background:var(--bg);color:var(--ink);font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;display:flex;flex-direction:column}
  header{height:54px;padding:0 24px;border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;background:var(--card)}
  .brand{display:inline-flex;align-items:center;gap:8px;color:var(--ink);text-decoration:none;font-weight:600;font-size:15px}
  .nav{display:flex;align-items:center;gap:14px;font-size:13px}
  .nav a{color:var(--muted);text-decoration:none}
  .nav a:hover{color:var(--ink)}
  main{flex:1;display:flex;align-items:center;justify-content:center;padding:32px 20px}
  .card{width:100%;max-width:560px;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:28px;display:flex;flex-direction:column;gap:18px}
  .code{display:inline-flex;align-items:center;gap:6px;width:fit-content;padding:3px 9px;border-radius:999px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;background:var(--chip);color:var(--muted);border:1px solid var(--line)}
  h1{margin:0;font-size:22px;line-height:1.25;letter-spacing:-0.02em}
  p{margin:0;font-size:14px;line-height:1.6;color:var(--muted)}
  .import-box{display:flex;flex-direction:column;gap:8px;padding-top:8px;border-top:1px solid var(--line)}
  .import-label{font-size:12px;font-weight:600;color:var(--ink)}
  .row{display:flex;gap:8px}
  input{flex:1;min-width:0;height:38px;padding:0 12px;border-radius:9px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12.5px}
  button{height:38px;padding:0 14px;border-radius:9px;border:0;background:var(--accent);color:#fff;font-weight:600;font-size:13px;cursor:pointer;white-space:nowrap}
  .dark button{color:#052e16}
  .suggest{display:flex;flex-direction:column;gap:8px}
  .suggest-label{font-size:12px;color:var(--muted)}
  .suggest-links{display:flex;flex-wrap:wrap;gap:6px}
  .chip{display:inline-flex;align-items:center;padding:5px 10px;border-radius:8px;background:var(--chip);border:1px solid var(--line);color:var(--ink);text-decoration:none;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px}
  .chip:hover{border-color:var(--accent)}
  .actions{display:flex;align-items:center;gap:12px;padding-top:4px;font-size:13px}
  .actions a{color:var(--accent);text-decoration:none;font-weight:500}
  .err-msg{font-size:12px;color:#ef4444;display:none}
</style>
</head>
<body>
<header>
  <a class="brand" href="/">spore</a>
  <nav class="nav">
    <a href="/explore">Explore</a>
    <a href="/docs">Docs</a>
  </nav>
</header>
<main>
  <section class="card" aria-label="Not found">
    <span class="code">HTTP ${Number(status)} · ${safePath}</span>
    <div>
      <h1>${escapeHtml(pageTitle)}</h1>
      <p style="margin-top:8px">${escapeHtml(pageSubtitle)}</p>
    </div>
    ${suggestionsHtml}
    <form class="import-box" id="open-git-form">
      <label class="import-label" for="git-url-input">Open any public Git repository live</label>
      <div class="row">
        <input id="git-url-input" type="text" placeholder="github.com/owner/repo or gitlab.com/group/repo" autocomplete="off" spellcheck="false">
        <button type="submit">Boot live →</button>
      </div>
      <div class="err-msg" id="git-url-err"></div>
    </form>
    <div class="actions">
      <a href="/explore">Explore Spores</a>
      <a href="/">← Home</a>
    </div>
  </section>
</main>
<script>
document.getElementById("open-git-form").addEventListener("submit", function (ev) {
  ev.preventDefault();
  const raw = String(document.getElementById("git-url-input").value || "").trim();
  const errEl = document.getElementById("git-url-err");
  if (!raw) return;
  const schemeSep = String.fromCharCode(47, 47);
  let cleaned = raw.replace(new RegExp("^https?:" + schemeSep, "i"), "").replace(/^git@([^:]+):/i, "$1/").replace(/\\.git$/i, "").replace(/^\\/+|\\/+$/g, "");
  const first = cleaned.split("/")[0] || "";
  if (!first.includes(".") || cleaned.split("/").length < 2) {
    errEl.textContent = "Include the Git host, e.g. github.com/owner/repo or gitlab.com/group/repo.";
    errEl.style.display = "block";
    return;
  }
  window.location.href = "/" + cleaned;
});
</script>
</body>
</html>`;
}
