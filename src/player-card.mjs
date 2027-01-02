import { detectPreviewEntrypoint } from "./box-preview.mjs";
import { isViteOrTypeScriptWorkspace } from "./vite-bridge.mjs";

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

export function selectPreviewRootEntries(entries) {
  const files = entries.filter((entry) => entry?.kind === "file" && typeof entry.path === "string");
  const paths = new Map(files.map((entry) => [entry.path.replace(/^\/+/, ""), entry]));
  if (paths.has(".spore/cow-base.json")) {return entries;}
  const names = new Map(Array.from(paths.keys(), (name) => [name, " "]));
  const { mode, entryPath } = detectPreviewEntrypoint(names);
  if (mode !== "static-html" || !paths.has(entryPath) || isViteOrTypeScriptWorkspace(names)) {return entries;}
  return [paths.get(entryPath)];
}

export function selectPreviewEntries(entries, { subpath = "/", method = "GET" } = {}) {
  const upperMethod = String(method || "GET").toUpperCase();
  if (upperMethod !== "GET" && upperMethod !== "HEAD") {return entries;}
  const normalizedSubpath = String(subpath || "/");
  if (normalizedSubpath === "/") {return selectPreviewRootEntries(entries);}
  const files = entries.filter((entry) => entry?.kind === "file" && typeof entry.path === "string");
  const paths = new Map(files.map((entry) => [entry.path.replace(/^\/+/, ""), entry]));
  if (paths.has(".spore/cow-base.json")) {return entries;}
  const names = new Map(Array.from(paths.keys(), (name) => [name, " "]));
  const { mode, entryPath } = detectPreviewEntrypoint(names);
  if (mode !== "static-html" || !paths.has(entryPath) || isViteOrTypeScriptWorkspace(names)) {return entries;}
  const cleanRel = normalizedSubpath.replace(/^\/+/, "");
  if (!cleanRel) {return [paths.get(entryPath)];}
  if (paths.has(cleanRel)) {return [paths.get(cleanRel)];}
  if (entryPath.startsWith("public/") && paths.has(`public/${cleanRel}`)) {
    return [paths.get(`public/${cleanRel}`)];
  }
  return [];
}

export function buildNamesOnlyWorkspaceMap(entries) {
  const files = entries.filter((entry) => entry?.kind === "file" && typeof entry.path === "string");
  const out = new Map();
  for (const entry of files) {
    const clean = entry.path.replace(/^\/+/, "");
    if (!clean) {continue;}
    if (clean === ".spore/cow-base.json") {return null;}
    if (clean.startsWith(".spore/")) {continue;}
    out.set(clean, " ");
  }
  return out;
}

export async function readEmbedListing(stub, box) {
  const response = await stub.fetch(new Request(`https://spore.internal/files?box=${encodeURIComponent(box)}`));
  if (!response.ok) {throw new Error("Workspace listing unavailable");}
  const { files } = await response.json();
  if (!Array.isArray(files)) {throw new Error("Invalid workspace listing");}
  const fileNames = files
    .filter((entry) => entry?.kind === "file" && typeof entry.path === "string")
    .map((entry) => entry.path.replace(/^\/+/, ""))
    .filter((path) => path && !path.startsWith(".spore/") && !path.startsWith(".spore-"));
  const hasWebPreview = fileNames.some((name) => name === "index.html" || name === "public/index.html");
  return { fileNames, hasWebPreview };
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
<main>
<iframe src="${escapeHtml(fullAppUrl)}" title="${safeTitle}" sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation allow-downloads allow-modals allow-pointer-lock" allow="microphone *; camera *; fullscreen *; autoplay *; clipboard-read *; clipboard-write *" referrerpolicy="no-referrer"></iframe>
<a class="pill" href="${escapeHtml(fullRepoUrl)}" target="_blank" rel="noopener noreferrer">
  <span class="dot"></span>
  <span>${safeTitle}</span>
  <span class="tag">${safeBadge}</span>
  <span class="open">Open in Spore ↗</span>
</a>
</main>
</body>
</html>`;
  }

  if (!fileNames.length) {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle} · Spore</title>
<style>
body{margin:0;background:#07100d;color:#f4faf6;font:clamp(14px,2.5vw,24px)/1.45 system-ui}
main{min-height:100vh;box-sizing:border-box;display:grid;align-content:center;justify-items:start;padding:6vw;gap:1em}
h1,p{margin:0;overflow-wrap:anywhere}p{max-width:48ch;color:#b9cabe}a{color:#83ff72}img{width:2em}
</style></head><body><main><img src="/favicon.svg" alt="Spore"><h1>${safeTitle}</h1>
<p>${subtitle ? safeSubtitle : "No files to preview yet."}</p>
<a href="${escapeHtml(fullRepoUrl)}" target="_blank" rel="noopener noreferrer">Open in Spore ↗</a></main></body></html>`;
  }

  const initialFile =
    fileNames.find((f) => /^readme(?:\.|$)/i.test(f)) ||
    fileNames.find((f) => /\.(ts|tsx|js|mjs|py|rs|go|c|sh|json)$/i.test(f)) ||
    fileNames[0] ||
    "";
  const shownFiles = initialFile ? [initialFile, ...fileNames.filter((name) => name !== initialFile).slice(0, 9)] : [];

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
  .tab{border:1px solid #1f2d22;background:#101712;color:#b8c7bb;border-radius:7px;min-height:28px;padding:4px 9px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;cursor:pointer;white-space:nowrap}
  .tab.active{border-color:#4ade80;color:#eef7ef;background:#142519}
  pre{flex:1;margin:0;padding:14px 16px;overflow:auto;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;line-height:1.55;color:#d6e3d8;background:#070b08;white-space:pre-wrap;word-break:break-word}
  .foot{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 16px;border-top:1px solid #1b271e;background:#0c120d;font-size:12px;color:#8ea192}
  .cta{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:8px;background:#15803d;color:#fff;text-decoration:none;font-weight:600;font-size:12px}
  .cta:hover{background:#16a34a}
</style>
</head>
<body>
<main class="wrap">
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
    <span>${fileNames.length} files</span>
  </div>
</main>
<script>
const BOX = ${escapeJsString(boxName)};
const FILES = ${JSON.stringify(shownFiles).replaceAll("<", String.raw`\u003c`)};
let current = ${escapeJsString(initialFile)};
const tabsEl = document.getElementById("tabs");
const viewerEl = document.getElementById("viewer");
async function loadFile(path) {
  current = path;
  renderTabs();
  if (!path) { viewerEl.textContent = "Open this Spore to explore the repository."; return; }
  viewerEl.textContent = "Loading " + path + "…";
  try {
    const res = await fetch("/api/files/" + path.split("/").map(encodeURIComponent).join("/") + "?box=" + encodeURIComponent(BOX));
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

export function notFoundDetails({ pathname = "/", status = 404, title, subtitle, owner, repo }) {
  const hosts = owner && repo && !owner.includes(".") && status === 404
    ? ["github.com", "gitlab.com", "codeberg.org"]
    : [];
  return {
    pathname,
    status,
    title: title || (owner && repo ? `No Spore at /${owner}/${repo}` : "Page not found"),
    subtitle: subtitle || "It doesn't exist, or you need to sign in to see it.",
    suggestions: hosts.map((host) => `/${host}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`),
  };
}

export function renderNotFoundContent({ title, subtitle, suggestions, status, pathname }) {
  const links = suggestions.map((path) => `<p><a href="${escapeHtml(path)}">${escapeHtml(path.slice(1))}</a></p>`).join("");
  return `<main><p>HTTP ${Number(status)} · ${escapeHtml(pathname)}</p><h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(subtitle)}</p>${links}<a href="/explore">Explore Spores</a> · <a href="/">Home</a></main>`;
}

export function renderNotFoundPage(options) {
  const details = notFoundDetails(options);
  const { title, subtitle, pathname } = details;
  const meta = options.renderHeadMetaFn?.(options.origin, {
    title: `${title} · Spore`, description: subtitle, path: pathname, robots: "noindex, nofollow",
  }) || `<title>${escapeHtml(title)} · Spore</title>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">${meta}</head>
<body>${renderNotFoundContent(details)}</body></html>`;
}
