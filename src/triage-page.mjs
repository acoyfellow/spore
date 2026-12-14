const SLASH = String.fromCharCode(47);

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function renderTriageBoardHtml({ defaultRepo = "cloudflare/mcp" } = {}) {
  const safeRepo = escapeHtml(defaultRepo || "cloudflare/mcp");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
<title>Spore · 10K-Branch PR &amp; Issue Triage Control Plane</title>
<style>
:root {
  --bg: #fafafa;
  --surface: #ffffff;
  --recessed: #f4f4f5;
  --border: #e4e4e7;
  --text: #18181b;
  --muted: #52525b;
  --accent: #15803d;
  --accent-bg: #f0fdf4;
  --accent-border: #bbf7d0;
  --warn: #b45309;
  --warn-bg: #fffbeb;
  --danger: #b91c1c;
  --danger-bg: #fef2f2;
  --ink: #18181b;
  --ink-fg: #ffffff;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0a0b0e;
    --surface: #12151b;
    --recessed: #191d26;
    --border: #252b36;
    --text: #f3f4f6;
    --muted: #9ca3af;
    --accent: #22c55e;
    --accent-bg: rgba(34, 197, 94, 0.14);
    --accent-border: rgba(34, 197, 94, 0.35);
    --warn: #fbbf24;
    --warn-bg: rgba(251, 191, 36, 0.12);
    --danger: #f87171;
    --danger-bg: rgba(248, 113, 113, 0.12);
    --ink: #f3f4f6;
    --ink-fg: #0a0b0e;
  }
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; max-width: 100%; overflow-x: hidden; background: var(--bg); color: var(--text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; line-height: 1.5; }
a { color: inherit; }
:root { --safe-t: env(safe-area-inset-top, 0px); --safe-b: env(safe-area-inset-bottom, 0px); --safe-l: env(safe-area-inset-left, 0px); --safe-r: env(safe-area-inset-right, 0px); --pwa-t: 0px; --pwa-b: 0px; --pwa-x: 0px; }
@media (display-mode: standalone), (display-mode: fullscreen) { :root { --pwa-t: 12px; --pwa-b: 18px; --pwa-x: 8px; } }
.nav { min-height: 52px; border-bottom: 1px solid var(--border); background: var(--surface); display: flex; align-items: center; justify-content: space-between; padding: calc(var(--safe-t) + var(--pwa-t) + 10px) max(20px, calc(var(--safe-r) + var(--pwa-x) + 12px)) 10px max(20px, calc(var(--safe-l) + var(--pwa-x) + 12px)); gap: 12px; position: sticky; top: 0; z-index: 20; }
.brand { display: inline-flex; align-items: center; gap: 10px; min-height: 28px; font-weight: 700; font-size: 14px; text-decoration: none; }
.dot { width: 9px; height: 9px; border-radius: 999px; background: var(--accent); }
.nav-links { display: flex; align-items: center; gap: 12px; font-size: 13px; color: var(--muted); }
.nav-links a { display: inline-flex; align-items: center; min-height: 28px; padding: 0 4px; text-decoration: none; font-weight: 500; }
.nav-links a:hover { color: var(--text); }
main { max-width: 1180px; margin: 0 auto; padding: 24px max(16px, calc(var(--safe-r) + var(--pwa-x) + 8px)) calc(72px + var(--safe-b) + var(--pwa-b)) max(16px, calc(var(--safe-l) + var(--pwa-x) + 8px)); display: flex; flex-direction: column; gap: 18px; }
.hero { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 16px; }
h1 { margin: 0; font-size: clamp(22px, 3.2vw, 30px); letter-spacing: -0.025em; line-height: 1.2; }
.lead { margin: 6px 0 0; font-size: 14px; color: var(--muted); max-width: 72ch; }
.sync-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 12px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface); }
.input { min-height: 38px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; min-width: 0; }
.input-repo { flex: 1 1 220px; }
.input-token { flex: 1 1 200px; }
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 38px; padding: 0 14px; border-radius: 8px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font-size: 13px; font-weight: 600; cursor: pointer; text-decoration: none; white-space: nowrap; }
.btn:hover { background: var(--recessed); }
.btn:disabled { opacity: 0.55; cursor: not-allowed; }
.btn-primary { background: var(--ink); color: var(--ink-fg); border-color: var(--ink); }
.btn-primary:hover { opacity: 0.9; background: var(--ink); }
.btn-sm { min-height: 30px; padding: 0 10px; font-size: 12px; border-radius: 7px; }
.kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
.kpi { padding: 12px 14px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); display: flex; flex-direction: column; gap: 2px; }
.kpi-label { font-size: 11px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }
.kpi-val { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; }
.kpi-sub { font-size: 11px; color: var(--muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.filters { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
.tabs { display: flex; flex-wrap: wrap; gap: 6px; }
.tab { min-height: 32px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--border); background: var(--surface); color: var(--muted); font-size: 12px; font-weight: 600; cursor: pointer; }
.tab[aria-pressed="true"] { background: var(--accent-bg); color: var(--accent); border-color: var(--accent-border); }
.board { border: 1px solid var(--border); border-radius: 12px; background: var(--surface); overflow: hidden; }
.board-status { padding: 10px 14px; border-bottom: 1px solid var(--border); background: var(--bg); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: var(--muted); display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; }
.rows { display: flex; flex-direction: column; }
.row { padding: 12px 14px; border-bottom: 1px solid var(--border); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
.row:last-child { border-bottom: 0; }
.row-main { flex: 1 1 380px; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.row-top { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
.row-title { font-size: 14px; font-weight: 600; color: var(--text); word-break: break-word; }
.row-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--muted); }
.pill { display: inline-flex; align-items: center; min-height: 22px; padding: 0 8px; border-radius: 999px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; font-weight: 600; border: 1px solid var(--border); background: var(--recessed); color: var(--text); }
.pill-pr { background: var(--accent-bg); color: var(--accent); border-color: var(--accent-border); }
.pill-risk { background: var(--danger-bg); color: var(--danger); border-color: transparent; }
.pill-warn { background: var(--warn-bg); color: var(--warn); border-color: transparent; }
.row-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; shrink: 0; }
.empty { padding: 36px 16px; text-align: center; color: var(--muted); font-size: 13px; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); border: 0; }
</style>
</head>
<body>
<nav class="nav" aria-label="Primary navigation">
  <a class="brand" href="/"><span class="dot"></span><span>Spore</span><span style="color:var(--muted);font-weight:500;">/ Triage Swarm</span></a>
  <div class="nav-links">
    <a href="/explore">Explore</a>
    <a href="/docs">Docs</a>
    <a id="nav-profile-link" href="/account">Account</a>
    <a href="/new">New Spore</a>
  </div>
</nav>
<main>
  <section class="hero">
    <div>
      <h1>Copy-on-Write Branch Swarm &amp; PR/Issue Triage</h1>
      <p class="lead">One shared R2 base snapshot + N hibernating Durable Object branch overlays (0 containers, 0 duplicated base bytes). Every open PR and issue registers into your account as a real Spore with an isolated Workbench, live <code>/app/:branch/</code> runtime, and zero-inference proof receipt.</p>
    </div>
    <div id="auth-owner-pill" class="pill">Checking session…</div>
  </section>

  <form id="triage-sync-form" class="sync-bar" aria-label="Sync GitHub repository">
    <label for="input-repo" class="sr-only">GitHub repository (owner/repo)</label>
    <input id="input-repo" class="input input-repo" value="${safeRepo}" placeholder="cloudflare/mcp" />
    <label for="input-visibility" class="sr-only">Branch visibility</label>
    <select id="input-visibility" class="input" style="max-width:130px;min-width:110px;">
      <option value="private" selected>Private</option>
      <option value="public">Public</option>
    </select>
    <label for="input-token" class="sr-only">Optional GitHub token (in-memory only)</label>
    <input id="input-token" class="input input-token" type="password" placeholder="Optional GitHub token (5,000 req/hr)" autocomplete="off" />
    <button type="submit" id="btn-sync-swarm" class="btn btn-primary">Sync All Open PRs &amp; Issues →</button>
  </form>

  <section class="kpis" aria-label="Swarm metrics">
    <div class="kpi"><span class="kpi-label">Live CoW Branches</span><span id="kpi-total" class="kpi-val">—</span><span id="kpi-base" class="kpi-sub">base: —</span></div>
    <div class="kpi"><span class="kpi-label">Open PRs</span><span id="kpi-prs" class="kpi-val">—</span><span class="kpi-sub">isolated overlays</span></div>
    <div class="kpi"><span class="kpi-label">Open Issues</span><span id="kpi-issues" class="kpi-val">—</span><span class="kpi-sub">repro &amp; fix sandboxes</span></div>
    <div class="kpi"><span class="kpi-label">PR ↔ Issue Links</span><span id="kpi-linked" class="kpi-val">—</span><span class="kpi-sub">auto cross-referenced</span></div>
    <div class="kpi"><span class="kpi-label">Base Duplication</span><span class="kpi-val">0 B</span><span id="kpi-files" class="kpi-sub">shared R2 base tree</span></div>
  </section>

  <section class="filters" aria-label="Filter branches">
    <div class="tabs" role="group" aria-label="Branch filters">
      <button type="button" class="tab" data-filter="all" aria-pressed="true">All</button>
      <button type="button" class="tab" data-filter="pr" aria-pressed="false">Open PRs</button>
      <button type="button" class="tab" data-filter="issue" aria-pressed="false">Open Issues</button>
      <button type="button" class="tab" data-verdict="security-review" aria-pressed="false">Security Review</button>
      <button type="button" class="tab" data-verdict="ready-for-review" aria-pressed="false">Ready for Review</button>
      <button type="button" class="tab" data-verdict="needs-repro" aria-pressed="false">Needs Repro</button>
      <button type="button" class="tab" data-verdict="linked-pr-exists" aria-pressed="false">Has Linked PR</button>
    </div>
    <label for="input-search" class="sr-only">Filter branches by title, number, author, or tag</label>
    <input id="input-search" class="input" placeholder="Search #number, title, author, tag…" />
  </section>

  <section class="board" aria-label="Triage branch list">
    <div class="board-status">
      <span id="board-summary">Loading board…</span>
      <span id="board-timing"></span>
    </div>
    <div id="board-rows" class="rows">
      <div class="empty">Loading live Copy-on-Write branches…</div>
    </div>
  </section>
</main>
<script>
(() => {
  const repoInput = document.getElementById("input-repo");
  const visibilityInput = document.getElementById("input-visibility");
  const tokenInput = document.getElementById("input-token");
  const searchInput = document.getElementById("input-search");
  const syncBtn = document.getElementById("btn-sync-swarm");
  const rowsEl = document.getElementById("board-rows");
  const summaryEl = document.getElementById("board-summary");
  const timingEl = document.getElementById("board-timing");
  const authPill = document.getElementById("auth-owner-pill");
  const navProfileLink = document.getElementById("nav-profile-link");

  let board = null;
  let signedInHandle = "";
  let kindFilter = "all";
  let verdictFilter = "";

  async function loadSession() {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (!res.ok) { return; }
      const d = await res.json();
      if (d && d.authenticated) {
        const handle = d.user?.handle || d.profile?.handle || d.handle || (d.user?.email ? String(d.user.email).split("@")[0] : "");
        signedInHandle = handle;
        if (authPill) {
          authPill.className = "pill pill-pr";
          authPill.textContent = handle ? ("Syncing into @" + handle) : "Signed in";
        }
        if (navProfileLink && handle) {
          navProfileLink.href = "/" + encodeURIComponent(handle);
          navProfileLink.textContent = "@" + handle;
        }
      } else if (authPill) {
        authPill.textContent = "Not signed in — sign in to register under @handle";
      }
    } catch {}
  }

  function setText(id, val) {
    const el = document.getElementById(id);
    if (el) { el.textContent = String(val); }
  }

  function renderBoard() {
    if (!board || !Array.isArray(board.items)) {
      if (rowsEl) { rowsEl.innerHTML = ""; const d = document.createElement("div"); d.className = "empty"; d.textContent = "No branches synced yet for " + (repoInput?.value || "cloudflare/mcp") + ". Click Sync All Open PRs & Issues → above."; rowsEl.appendChild(d); }
      return;
    }
    const s = board.summary || {};
    setText("kpi-total", s.totalBranches ?? board.items.length);
    setText("kpi-prs", s.openPrs ?? 0);
    setText("kpi-issues", s.openIssues ?? 0);
    setText("kpi-linked", s.linkedIssues ?? 0);
    setText("kpi-base", "base: " + String(board.baseSha || "").slice(0, 10));
    setText("kpi-files", Number(board.baseFileCount || 0).toLocaleString("en-US") + " base files in R2");

    const q = (searchInput?.value || "").trim().toLowerCase();
    const visible = board.items.filter((it) => {
      if (kindFilter !== "all" && it.kind !== kindFilter) { return false; }
      if (verdictFilter && it.verdict !== verdictFilter) { return false; }
      if (q) {
        const hay = (it.number + " " + it.title + " " + it.box + " " + it.author + " " + (it.tags || []).join(" ") + " " + (it.labels || []).join(" ")).toLowerCase();
        if (!hay.includes(q)) { return false; }
      }
      return true;
    });

    if (summaryEl) {
      summaryEl.textContent = board.repo + " · showing " + visible.length + " of " + board.items.length + " live branches (synced " + String(board.syncedAt || "").slice(0, 19).replace("T", " ") + " UTC)";
    }
    if (timingEl) {
      const ownerTag = board.ownerHandle ? (" · @" + board.ownerHandle) : "";
      timingEl.textContent = "materialized: " + (s.materializedCount ?? 0) + "/" + board.items.length + (s.registeredCount ? (" · registered: " + s.registeredCount) : "") + ownerTag + " · " + (board.durationMs ?? 0) + "ms";
    }

    if (!rowsEl) { return; }
    rowsEl.innerHTML = "";
    if (visible.length === 0) {
      const d = document.createElement("div");
      d.className = "empty";
      d.textContent = "No branches match the active filter.";
      rowsEl.appendChild(d);
      return;
    }

    for (const item of visible) {
      const row = document.createElement("div");
      row.className = "row";

      const main = document.createElement("div");
      main.className = "row-main";

      const top = document.createElement("div");
      top.className = "row-top";

      const kindPill = document.createElement("span");
      kindPill.className = item.kind === "pr" ? "pill pill-pr" : "pill";
      kindPill.textContent = (item.kind === "pr" ? "PR #" : "Issue #") + item.number;
      top.appendChild(kindPill);

      const vPill = document.createElement("span");
      vPill.className = item.risk === "high" ? "pill pill-risk" : item.verdict === "needs-repro" ? "pill pill-warn" : "pill";
      vPill.textContent = item.verdict + " · " + item.score;
      top.appendChild(vPill);

      const title = document.createElement("span");
      title.className = "row-title";
      title.textContent = item.title;
      top.appendChild(title);

      const meta = document.createElement("div");
      meta.className = "row-meta";
      const parts = [
        "branch: " + item.box,
        "@" + (item.author || "unknown"),
        "proof: " + String(item.proofHash || "").slice(0, 10),
      ];
      if (item.linkedNumbers && item.linkedNumbers.length > 0) {
        parts.push("linked: " + item.linkedNumbers.map((n) => "#" + n).join(", "));
      }
      if (item.tags && item.tags.length > 0) {
        parts.push("tags: " + item.tags.join(", "));
      }
      meta.textContent = parts.join(" · ");

      main.appendChild(top);
      main.appendChild(meta);

      const actions = document.createElement("div");
      actions.className = "row-actions";

      const wb = document.createElement("a");
      wb.className = "btn btn-sm btn-primary";
      const targetHandle = item.ownerHandle || board.ownerHandle || signedInHandle || "spore";
      wb.href = "/" + encodeURIComponent(targetHandle) + "/" + encodeURIComponent(item.box);
      wb.textContent = "Workbench";
      actions.appendChild(wb);

      const app = document.createElement("a");
      app.className = "btn btn-sm";
      app.href = "/app/" + encodeURIComponent(item.box) + "/";
      app.target = "_blank";
      app.rel = "noopener noreferrer";
      app.textContent = "Live App ↗";
      actions.appendChild(app);

      const scoutBtn = document.createElement("button");
      scoutBtn.type = "button";
      scoutBtn.className = "btn btn-sm";
      scoutBtn.textContent = "Scout";
      scoutBtn.addEventListener("click", async () => {
        scoutBtn.disabled = true;
        scoutBtn.textContent = "Scanning…";
        try {
          const r = await fetch("/api/boxes/" + encodeURIComponent(item.box) + "/scout", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ refresh: true }),
          });
          const d = await r.json();
          scoutBtn.textContent = "Scout " + (d.scoutGrade || d.grade || "?");
          if (d.reportUrl) {
            window.open(d.reportUrl, "_blank", "noopener,noreferrer");
          }
        } catch {
          scoutBtn.textContent = "Scout err";
        } finally {
          scoutBtn.disabled = false;
        }
      });
      actions.appendChild(scoutBtn);

      const gh = document.createElement("a");
      gh.className = "btn btn-sm";
      gh.href = item.htmlUrl;
      gh.target = "_blank";
      gh.rel = "noopener noreferrer";
      gh.textContent = "GitHub ↗";
      actions.appendChild(gh);

      row.appendChild(main);
      row.appendChild(actions);
      rowsEl.appendChild(row);
    }
  }

  async function loadBoard() {
    const repo = (repoInput?.value || "cloudflare/mcp").trim();
    if (summaryEl) { summaryEl.textContent = "Loading " + repo + " triage board…"; }
    try {
      const res = await fetch("/api/github/triage/board?repo=" + encodeURIComponent(repo), { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok) {
          board = data;
          renderBoard();
          return;
        }
      }
      board = null;
      renderBoard();
    } catch {
      board = null;
      renderBoard();
    }
  }

  async function syncBoard(ev) {
    if (ev) { ev.preventDefault(); }
    const repo = (repoInput?.value || "cloudflare/mcp").trim();
    const visibility = (visibilityInput?.value || "private").trim();
    const token = (tokenInput?.value || "").trim();
    if (syncBtn) { syncBtn.disabled = true; syncBtn.textContent = "Spawning CoW branches…"; }
    if (summaryEl) { summaryEl.textContent = "Syncing base snapshot to R2 and materializing all open PR & Issue branches for " + repo + (signedInHandle ? (" under @" + signedInHandle) : "") + "…"; }
    try {
      const headers = { "content-type": "application/json" };
      if (token) { headers["x-github-token"] = token; }
      const res = await fetch("/api/github/triage/sync", {
        method: "POST",
        headers,
        body: JSON.stringify({ repo, mode: "all", limit: 100, visibility, materializeBranches: true }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (summaryEl) { summaryEl.textContent = "Sync failed: " + (data.error || ("HTTP " + res.status)); }
      } else {
        board = data;
        renderBoard();
      }
    } catch (err) {
      if (summaryEl) { summaryEl.textContent = "Sync error: " + String(err); }
    } finally {
      if (syncBtn) { syncBtn.disabled = false; syncBtn.textContent = "Sync All Open PRs & Issues →"; }
    }
  }

  document.getElementById("triage-sync-form")?.addEventListener("submit", syncBoard);
  searchInput?.addEventListener("input", renderBoard);
  for (const btn of Array.from(document.querySelectorAll(".tab"))) {
    btn.addEventListener("click", () => {
      for (const b of Array.from(document.querySelectorAll(".tab"))) { b.setAttribute("aria-pressed", "false"); }
      btn.setAttribute("aria-pressed", "true");
      kindFilter = btn.getAttribute("data-filter") || "all";
      verdictFilter = btn.getAttribute("data-verdict") || "";
      renderBoard();
    });
  }

  loadSession();
  loadBoard();
})();
<${SLASH}script>
</body>
</html>
`;
}
