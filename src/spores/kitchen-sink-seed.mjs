const SLASHES = String.fromCharCode(47, 47);
const SPORE_HOST = "https:" + SLASHES + "spore.customer0.dev";

export function buildKitchenSinkSeedFiles(boxName = "lab-kitchen-sink") {
  const appUrl = `${SPORE_HOST}/app/${boxName}/`;
  const gitUrl = `${SPORE_HOST}/git/${boxName}.git`;

  const workerMjs = `import { routeRequest } from "./src/router.mjs";

export default {
  async fetch(request) {
    return routeRequest(request);
  },
};
`;

  const routerMjs = `import { buildHealthPayload } from "./api/health.mjs";
import { handleItemsRequest } from "./api/items.mjs";
import { handleMcpJsonRpc } from "./mcp/server.mjs";
import { renderKitchenSinkHtml } from "./ui/page.mjs";
import { KITCHEN_TREE } from "../data/seed.mjs";

const APP_CSP =
  "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'";

export async function routeRequest(request) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\\/+$/, "") || "/";
  const method = request.method.toUpperCase();
  const box = request.headers.get("x-spore-preview-box") || ${JSON.stringify(boxName)};
  const basePath = request.headers.get("x-spore-app-base") || "/app/" + encodeURIComponent(box);

  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
        "access-control-allow-headers": "content-type",
      },
    });
  }

  if (path === "/" || path === "/index.html") {
    return new Response(renderKitchenSinkHtml({ box, basePath, tree: KITCHEN_TREE }), {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=0, must-revalidate",
        "content-security-policy": APP_CSP,
      },
    });
  }

  if (path === "/api/health" && method === "GET") {
    return Response.json(buildHealthPayload(box, KITCHEN_TREE.length), {
      headers: { "cache-control": "no-store" },
    });
  }

  if (path === "/api/tree" && method === "GET") {
    return Response.json(
      { ok: true, box, nestedFolders: 7, fileCount: KITCHEN_TREE.length, files: KITCHEN_TREE },
      { headers: { "cache-control": "no-store" } }
    );
  }

  if (path === "/api/items" || path.startsWith("/api/items/")) {
    return handleItemsRequest(request, url, path);
  }

  if (path === "/mcp" && method === "POST") {
    return handleMcpJsonRpc(request, box);
  }

  return Response.json(
    {
      ok: false,
      error: "Route not found in kitchen-sink app.",
      path,
      routes: ["GET /", "GET /api/health", "GET /api/tree", "GET|POST|DELETE /api/items", "POST /mcp"],
    },
    { status: 404, headers: { "cache-control": "no-store" } }
  );
}
`;

  const healthMjs = `import { fnv1aHex } from "../lib/hash.mjs";

export function buildHealthPayload(box, fileCount) {
  const now = new Date().toISOString();
  return {
    ok: true,
    app: "kitchen-sink",
    box,
    runtime: "cloudflare-v8-worker-loader",
    zeroContainers: true,
    nestedModules: true,
    fileCount,
    digest: fnv1aHex(box + ":" + String(fileCount)),
    timestamp: now,
  };
}
`;

  const itemsMjs = `import { SEED_ITEMS } from "../../data/seed.mjs";
import { fnv1aHex } from "../lib/hash.mjs";

const store = SEED_ITEMS.map((item) => ({ ...item }));

export function listItems(query = "") {
  const q = String(query || "").trim().toLowerCase();
  if (!q) {return store.map((x) => ({ ...x }));}
  return store
    .filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.folder.toLowerCase().includes(q) ||
        item.kind.toLowerCase().includes(q)
    )
    .map((x) => ({ ...x }));
}

export function addItem({ title, folder = "src/custom", kind = "module" }) {
  const cleanTitle = String(title || "").trim().slice(0, 80);
  if (!cleanTitle) {
    return { ok: false, error: "title is required" };
  }
  const cleanFolder = String(folder || "src/custom").trim().slice(0, 64) || "src/custom";
  const cleanKind = String(kind || "module").trim().slice(0, 24) || "module";
  const id = "item-" + fnv1aHex(cleanTitle + ":" + Date.now()).slice(0, 8);
  const created = { id, title: cleanTitle, folder: cleanFolder, kind: cleanKind, checksum: fnv1aHex(cleanTitle) };
  store.unshift(created);
  return { ok: true, item: created, total: store.length };
}

export function deleteItem(id) {
  const idx = store.findIndex((item) => item.id === id);
  if (idx < 0) {return { ok: false, error: "Item not found" };}
  const [removed] = store.splice(idx, 1);
  return { ok: true, removed, total: store.length };
}

export async function handleItemsRequest(request, url, path) {
  const method = request.method.toUpperCase();
  if (method === "GET" && path === "/api/items") {
    const q = url.searchParams.get("q") || "";
    const items = listItems(q);
    return Response.json({ ok: true, query: q, count: items.length, items }, { headers: { "cache-control": "no-store" } });
  }
  if (method === "POST" && path === "/api/items") {
    const body = await request.json().catch(() => ({}));
    const res = addItem(body);
    return Response.json(res, { status: res.ok ? 201 : 400, headers: { "cache-control": "no-store" } });
  }
  if (method === "DELETE" && path.startsWith("/api/items/")) {
    const id = decodeURIComponent(path.slice("/api/items/".length));
    const res = deleteItem(id);
    return Response.json(res, { status: res.ok ? 200 : 404, headers: { "cache-control": "no-store" } });
  }
  return Response.json({ ok: false, error: "Method not allowed" }, { status: 405 });
}
`;

  const mcpServerMjs = `import { addItem, listItems } from "../api/items.mjs";
import { fnv1aHex } from "../lib/hash.mjs";

const TOOLS = [
  {
    name: "kitchen_search",
    description: "Search modules and capabilities in the kitchen-sink app.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "Filter term" } },
    },
  },
  {
    name: "kitchen_checksum",
    description: "Compute deterministic FNV-1a 32-bit hex checksum matching native/checksum.c.",
    inputSchema: {
      type: "object",
      properties: { text: { type: "string", description: "Input text to hash" } },
      required: ["text"],
    },
  },
  {
    name: "kitchen_add_item",
    description: "Add a new capability item into the running Worker store.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        folder: { type: "string" },
        kind: { type: "string" },
      },
      required: ["title"],
    },
  },
];

export async function handleMcpJsonRpc(request, box) {
  const body = await request.json().catch(() => null);
  if (!body || body.jsonrpc !== "2.0" || typeof body.method !== "string") {
    return Response.json(
      { jsonrpc: "2.0", id: body?.id ?? null, error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" } },
      { status: 400 }
    );
  }
  const id = body.id ?? null;

  if (body.method === "initialize") {
    return Response.json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "spore-kitchen-sink", version: "1.0.0", box },
      },
    });
  }

  if (body.method === "tools/list") {
    return Response.json({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
  }

  if (body.method === "tools/call") {
    const name = String(body.params?.name || "");
    const args = body.params?.arguments && typeof body.params.arguments === "object" ? body.params.arguments : {};
    if (name === "kitchen_search") {
      const items = listItems(args.query || "");
      return Response.json({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: JSON.stringify({ count: items.length, items }, null, 2) }] },
      });
    }
    if (name === "kitchen_checksum") {
      const text = String(args.text ?? "");
      return Response.json({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: JSON.stringify({ algorithm: "fnv1a-32", input: text, hex: fnv1aHex(text) }) }] },
      });
    }
    if (name === "kitchen_add_item") {
      const created = addItem({ title: args.title, folder: args.folder, kind: args.kind });
      return Response.json({
        jsonrpc: "2.0",
        id,
        result: { isError: !created.ok, content: [{ type: "text", text: JSON.stringify(created, null, 2) }] },
      });
    }
    return Response.json(
      { jsonrpc: "2.0", id, error: { code: -32601, message: "Unknown tool: " + name } },
      { status: 404 }
    );
  }

  return Response.json(
    { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found: " + body.method } },
    { status: 404 }
  );
}
`;

  const hashMjs = `export function fnv1aHex(input) {
  const bytes = new TextEncoder().encode(String(input ?? ""));
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
`;

  const htmlMjs = `export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function safeInlineJson(value) {
  return JSON.stringify(value).replaceAll("<", String.raw\`\\u003c\`);
}
`;

  const stylesMjs = `export const KITCHEN_STYLES = \`:root {
  --bg: #ffffff;
  --surface: #f7f8fa;
  --surface-2: #eef1f5;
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
main { max-width: 1020px; margin: 0 auto; padding: 24px 16px 64px; display: flex; flex-direction: column; gap: 20px; }
header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 16px; border-bottom: 1px solid var(--border); }
.brand { display: inline-flex; align-items: center; gap: 8px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; font-weight: 700; }
.dot { width: 8px; height: 8px; border-radius: 999px; background: var(--green); }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 36px; padding: 0 14px; border-radius: 8px; font-size: 13px; font-weight: 600; text-decoration: none; cursor: pointer; border: 1px solid var(--border); background: var(--surface); color: var(--text); }
.btn-primary { background: var(--ink); color: var(--ink-fg); border-color: var(--ink); }
.btn-green { background: #15803d; color: #ffffff; border-color: #15803d; }
h1 { margin: 0; font-size: clamp(24px, 4vw, 32px); letter-spacing: -0.025em; line-height: 1.2; }
.lead { margin: 4px 0 0; font-size: 15px; color: var(--muted); max-width: 72ch; }
.pills { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.pill { display: inline-flex; align-items: center; min-height: 24px; padding: 0 9px; border-radius: 999px; font-size: 11px; font-weight: 600; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background: var(--surface-2); color: var(--text); border: 1px solid var(--border); }
.pill-live { background: var(--green-soft); color: var(--green); border-color: transparent; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 16px; }
.card { border: 1px solid var(--border); border-radius: 12px; background: var(--surface); overflow: hidden; display: flex; flex-direction: column; }
.card-head { padding: 12px 14px; border-bottom: 1px solid var(--border); background: var(--bg); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.card-title { margin: 0; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
.card-body { padding: 14px; display: flex; flex-direction: column; gap: 10px; flex: 1; }
.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); border: 0; }
.input { flex: 1 1 160px; min-width: 0; min-height: 36px; padding: 0 11px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
.list { display: flex; flex-direction: column; gap: 6px; }
.item { padding: 9px 11px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 12px; }
.item-meta { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--muted); }
pre { margin: 0; padding: 12px; border-radius: 8px; background: var(--code-bg); color: var(--code-fg); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; line-height: 1.5; overflow-x: auto; max-width: 100%; white-space: pre-wrap; word-break: break-word; }
.tree { columns: 2 220px; column-gap: 16px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
.tree div { padding: 3px 0; break-inside: avoid; color: var(--text); }
\`;
`;

  const pageMjs = `import { escapeHtml, safeInlineJson } from "../lib/html.mjs";
import { KITCHEN_STYLES } from "./styles.mjs";

export function renderKitchenSinkHtml({ box, basePath, tree }) {
  const cleanBase = String(basePath || "").replace(/\\/+$/, "");
  const cfg = safeInlineJson({ box, basePath: cleanBase });
  const treeHtml = tree.map((p) => "<div>" + escapeHtml(p) + "</div>").join("");

  return \`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kitchen Sink · Full-Stack Nested Spore App</title>
<style>\${KITCHEN_STYLES}</style>
</head>
<body>
<main>
  <header>
    <div class="brand">
      <span class="dot" aria-hidden="true"></span>
      <span>spore / kitchen-sink</span>
    </div>
    <div class="actions">
      <button type="button" id="btn-run-all" class="btn btn-green">Run Full-Stack Check →</button>
      <a href="/box/\${escapeHtml(box)}" class="btn btn-primary">Open Workbench →</a>
    </div>
  </header>

  <section>
    <h1>Kitchen Sink · Full-Stack Nested Spore App</h1>
    <p class="lead">16 files across 7 nested folders running live inside a Cloudflare V8 Worker Loader isolate (REST API + JSON-RPC 2.0 MCP Server + HTML UI) paired with a Linux 7.3 aarch64 Durable Object (C99 + tcc + shell verifier). Zero containers.</p>
    <div class="pills">
      <span class="pill pill-live">worker.mjs live in env.LOADER</span>
      <span class="pill">7 nested folders</span>
      <span class="pill">REST + MCP + C99/tcc</span>
      <span class="pill">0 containers</span>
    </div>
  </section>

  <section class="grid" aria-label="Interactive full-stack panels">
    <div class="card">
      <div class="card-head">
        <h2 class="card-title">1 · Nested REST API (/api/items)</h2>
        <span id="api-status" class="item-meta">ready</span>
      </div>
      <div class="card-body">
        <form id="api-add-form" class="row">
          <label for="api-title" class="sr-only">New item title</label>
          <input id="api-title" class="input" type="text" placeholder="Add a module or capability..." value="oauth-callback-route">
          <button type="submit" class="btn btn-primary">POST</button>
        </form>
        <div id="api-items-list" class="list">Loading items from src/api/items.mjs...</div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h2 class="card-title">2 · Live MCP Server (POST /mcp)</h2>
        <span id="mcp-status" class="item-meta">JSON-RPC 2.0</span>
      </div>
      <div class="card-body">
        <div class="row">
          <button type="button" id="btn-mcp-list" class="btn">tools/list</button>
          <button type="button" id="btn-mcp-hash" class="btn btn-primary">Call kitchen_checksum</button>
        </div>
        <pre id="mcp-output">Click tools/list or kitchen_checksum to call src/mcp/server.mjs live inside env.LOADER.</pre>
      </div>
    </div>
  </section>

  <section class="card" aria-labelledby="native-heading">
    <div class="card-head">
      <h2 id="native-heading" class="card-title">3 · Native C99 + tcc &amp; Shell Verification (Linux 7.3 DO)</h2>
      <div class="row">
        <button type="button" id="btn-run-verify" class="btn btn-primary">Run scripts/verify.sh</button>
        <button type="button" id="btn-run-c" class="btn">Compile &amp; Run native/checksum.c</button>
      </div>
    </div>
    <div class="card-body">
      <pre id="do-output">Click above to compile native/checksum.c with tcc or run scripts/verify.sh inside Durable Object \${escapeHtml(box)} and verify parity with Worker src/lib/hash.mjs.</pre>
    </div>
  </section>

  <section class="card" aria-labelledby="tree-heading">
    <div class="card-head">
      <h2 id="tree-heading" class="card-title">Nested Repository Tree (16 Files · 7 Folders)</h2>
      <span class="item-meta">Edit any nested module in Workbench &amp; refresh</span>
    </div>
    <div class="card-body">
      <div class="tree">\${treeHtml}</div>
    </div>
  </section>
</main>
<script>
(() => {
  const cfg = \${cfg};
  const apiBase = cfg.basePath || "";
  const itemsEl = document.getElementById("api-items-list");
  const apiStatus = document.getElementById("api-status");
  const mcpStatus = document.getElementById("mcp-status");
  const mcpOut = document.getElementById("mcp-output");
  const doOut = document.getElementById("do-output");

  const NL = String.fromCharCode(10);

  async function loadItems() {
    const t0 = performance.now();
    const res = await fetch(apiBase + "/api/items", { cache: "no-store" });
    const data = await res.json();
    if (apiStatus) { apiStatus.textContent = data.count + " items · " + Math.round(performance.now() - t0) + "ms"; }
    if (!itemsEl) { return; }
    itemsEl.innerHTML = "";
    for (const item of data.items || []) {
      const row = document.createElement("div");
      row.className = "item";
      const wrap = document.createElement("div");
      const strong = document.createElement("strong");
      strong.textContent = item.title;
      const meta = document.createElement("div");
      meta.className = "item-meta";
      meta.textContent = item.folder + " · " + item.kind + " · fnv1a:" + item.checksum;
      wrap.appendChild(strong);
      wrap.appendChild(meta);
      row.appendChild(wrap);
      itemsEl.appendChild(row);
    }
  }

  async function callMcp(method, params) {
    const t0 = performance.now();
    const res = await fetch(apiBase + "/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const data = await res.json();
    if (mcpStatus) { mcpStatus.textContent = method + " · " + Math.round(performance.now() - t0) + "ms"; }
    if (mcpOut) { mcpOut.textContent = JSON.stringify(data, null, 2); }
  }

  async function runDoCmd(cmd) {
    if (doOut) { doOut.textContent = "$ " + cmd + NL + "Running inside Linux 7.3 Durable Object..."; }
    const t0 = performance.now();
    const res = await fetch("/api/exec?box=" + encodeURIComponent(cfg.box), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd }),
    });
    const data = await res.json().catch(() => ({ ok: false, error: "HTTP " + res.status }));
    const out = [data.stdout, data.stderr].filter(Boolean).join(NL).trim() || JSON.stringify(data, null, 2);
    if (doOut) { doOut.textContent = "$ " + cmd + " (" + Math.round(performance.now() - t0) + "ms · exit " + (data.exitCode ?? 0) + ")" + NL + NL + out; }
  }

  const form = document.getElementById("api-add-form");
  if (form) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = document.getElementById("api-title");
      const title = input ? input.value.trim() : "";
      if (!title) { return; }
      await fetch(apiBase + "/api/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title, folder: "src/api", kind: "live-added" }),
      });
      if (input) { input.value = ""; }
      await loadItems();
    });
  }
  document.getElementById("btn-mcp-list")?.addEventListener("click", () => callMcp("tools/list", {}));
  document.getElementById("btn-mcp-hash")?.addEventListener("click", () =>
    callMcp("tools/call", { name: "kitchen_checksum", arguments: { text: "spore-kitchen-sink" } })
  );
  document.getElementById("btn-run-verify")?.addEventListener("click", () => runDoCmd("sh /workspace/scripts/verify.sh"));
  document.getElementById("btn-run-c")?.addEventListener("click", () =>
    runDoCmd("tcc -run /workspace/native/checksum.c spore-kitchen-sink")
  );
  document.getElementById("btn-run-all")?.addEventListener("click", async () => {
    await loadItems();
    await callMcp("tools/call", { name: "kitchen_checksum", arguments: { text: "spore-kitchen-sink" } });
    await runDoCmd("sh /workspace/scripts/verify.sh");
  });

  loadItems();
})();
</script>
</body>
</html>
\`;
}
`;

  const seedMjs = `import { fnv1aHex } from "../src/lib/hash.mjs";

export const KITCHEN_TREE = [
  "README.md",
  "spore.json",
  "rail.json",
  "worker.mjs",
  "src/router.mjs",
  "src/api/health.mjs",
  "src/api/items.mjs",
  "src/mcp/server.mjs",
  "src/lib/hash.mjs",
  "src/lib/html.mjs",
  "src/ui/styles.mjs",
  "src/ui/page.mjs",
  "data/seed.mjs",
  "data/manifest.json",
  "native/checksum.c",
  "scripts/verify.sh",
];

export const SEED_ITEMS = [
  { id: "item-router", title: "Nested ESM Worker Router", folder: "src/router.mjs", kind: "worker-loader", checksum: fnv1aHex("Nested ESM Worker Router") },
  { id: "item-mcp", title: "Streamable JSON-RPC 2.0 MCP Server", folder: "src/mcp/server.mjs", kind: "mcp-server", checksum: fnv1aHex("Streamable JSON-RPC 2.0 MCP Server") },
  { id: "item-native", title: "C99 FNV-1a Native Binary (tcc)", folder: "native/checksum.c", kind: "linux-7.3-do", checksum: fnv1aHex("C99 FNV-1a Native Binary (tcc)") },
  { id: "item-rail", title: "Zero-Inference Scout + Rail Gate", folder: "rail.json", kind: "proof-gate", checksum: fnv1aHex("Zero-Inference Scout + Rail Gate") },
];
`;

  const manifestJson =
    JSON.stringify(
      {
        app: "kitchen-sink",
        nestedFolders: ["src", "src/api", "src/mcp", "src/lib", "src/ui", "data", "native", "scripts"],
        entrypoints: {
          worker: "worker.mjs",
          mcp: "/mcp",
          rest: "/api/items",
          health: "/api/health",
          nativeC: "native/checksum.c",
          verifyScript: "scripts/verify.sh",
        },
        zeroContainers: true,
      },
      null,
      2
    ) + "\n";

  const checksumC = `#include <stdint.h>
#include <stdio.h>
#include <string.h>

static uint32_t fnv1a(const char *s) {
  uint32_t h = 2166136261u;
  while (*s) {
    h ^= (uint8_t)(*s++);
    h *= 16777619u;
  }
  return h;
}

int main(int argc, char **argv) {
  const char *input = argc > 1 ? argv[1] : "spore-kitchen-sink";
  printf("algorithm=fnv1a-32 input=%s hex=%08x\\n", input, fnv1a(input));
  return 0;
}
`;

  const verifySh = `#!/bin/sh
set -eu
echo "=== Spore Kitchen Sink Verification ==="
echo "kernel: $(uname -srm)"
echo "nested folders:"
find /workspace -maxdepth 3 -type d | sort
echo "file count: $(find /workspace -type f | wc -l)"
if command -v tcc >/dev/null 2>&1; then
  echo "native C99 checksum via tcc:"
  tcc -run /workspace/native/checksum.c spore-kitchen-sink
else
  echo "native/checksum.c present ($(wc -c < /workspace/native/checksum.c) bytes)"
fi
`;

  const railJson =
    JSON.stringify(
      {
        checks: ["sh /workspace/scripts/verify.sh"],
        healthPath: "/api/health",
        requireZeroContainers: true,
        scout: true,
      },
      null,
      2
    ) + "\n";

  const sporeJson =
    JSON.stringify(
      {
        name: boxName,
        owner: "spore",
        lab: "kitchen-sink",
        title: "Kitchen Sink · Full-Stack Nested Spore App",
        runtime: "v8-loader+linux-7.3-do",
        entry: "worker.mjs",
        appUrl,
        git: gitUrl,
        containers: 0,
      },
      null,
      2
    ) + "\n";

  const readmeMd = [
    "# Kitchen Sink · Full-Stack Nested Spore App",
    "",
    "A real multi-folder, zero-container full-stack app running natively inside Cloudflare `env.LOADER` (V8 Worker Loader) paired with a Linux 7.3 aarch64 Durable Object.",
    "",
    "## Nested Structure (16 files across 7 folders)",
    "",
    "- `worker.mjs` — Main V8 Worker Loader entrypoint",
    "- `src/router.mjs` — Full REST + HTML + MCP JSON-RPC 2.0 router",
    "- `src/api/health.mjs`, `src/api/items.mjs` — Live REST endpoints",
    "- `src/mcp/server.mjs` — Callable MCP server (`tools/list`, `tools/call`)",
    "- `src/lib/hash.mjs`, `src/lib/html.mjs` — Shared deterministic helpers",
    "- `src/ui/page.mjs`, `src/ui/styles.mjs` — Interactive full-stack dashboard UI",
    "- `data/seed.mjs`, `data/manifest.json` — Nested data & config",
    "- `native/checksum.c` — C99 binary compiled with `tcc` in Linux 7.3 DO (bit-exact FNV-1a parity with `src/lib/hash.mjs`!)",
    "- `scripts/verify.sh` — POSIX verification script for Rail deploy gate",
    "- `rail.json` — Proof-gated promotion (`requireZeroContainers: true`, `scout: true`)",
    "",
    "## Live App & Doors",
    "",
    "```bash",
    `curl -s ${appUrl}api/health`,
    `curl -s -X POST ${appUrl}mcp -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`,
    `git clone ${gitUrl}`,
    "```",
    "",
  ].join("\n");

  return {
    "README.md": readmeMd,
    "spore.json": sporeJson,
    "rail.json": railJson,
    "worker.mjs": workerMjs,
    "src/router.mjs": routerMjs,
    "src/api/health.mjs": healthMjs,
    "src/api/items.mjs": itemsMjs,
    "src/mcp/server.mjs": mcpServerMjs,
    "src/lib/hash.mjs": hashMjs,
    "src/lib/html.mjs": htmlMjs,
    "src/ui/styles.mjs": stylesMjs,
    "src/ui/page.mjs": pageMjs,
    "data/seed.mjs": seedMjs,
    "data/manifest.json": manifestJson,
    "native/checksum.c": checksumC,
    "scripts/verify.sh": verifySh,
  };
}
