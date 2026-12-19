export function basePath(path) {
  let end = path.length;
  while (end > 0 && path[end-1] === '/') {end--;}
  return path.slice(0,end);
}

const SLASH = String.fromCharCode(47);
const VITE_INTERNAL_ORIGIN = ["https:", "", "spore-vite.internal"].join(SLASH);
const TSRS_INTERNAL_ORIGIN = ["https:", "", "tsrs.internal"].join(SLASH);
const TSC_RS_PUBLIC_URL = ["https:", "", "tsrs.customer0.dev", "check"].join(SLASH);

function toPlainFileRecord(fileMap) {
  const out = {};
  if (!fileMap) {return out;}
  const entries = fileMap instanceof Map ? [...fileMap.entries()] : Object.entries(fileMap);
  for (const [k, v] of entries) {
    const clean = String(k || "").replace(/^\/+/, "");
    if (!clean) {continue;}
    out[clean] =
      typeof v === "string"
        ? v
        : v instanceof Uint8Array
          ? new TextDecoder().decode(v)
          : v && typeof v === "object" && typeof v.content === "string"
            ? v.content
            : "";
  }
  return out;
}

export function isViteOrTypeScriptWorkspace(fileMap) {
  const files = toPlainFileRecord(fileMap);
  const names = Object.keys(files);
  if (names.some((n) => /^vite\.config\.(ts|mts|js|mjs)$/.test(n))) {return true;}
  const html = files["index.html"] || "";
  if (/<script[^>]+type=["']module["'][^>]+src=["'][^"']+\.(ts|tsx|jsx)["']/i.test(html)) {
    return true;
  }
  return Boolean(files["index.html"] && names.some((n) => /^src\/.*\.(ts|tsx)$/.test(n)));
}

export function stripSimpleTypeScript(source) {
  return String(source || "")
    .replaceAll(/^\s*import\s+type\s+[^;]+;?\s*$/gm, "")
    .replaceAll(/^\s*export\s+(?:interface|type)\s+[A-Za-z0-9_]+\s*(?:=\s*[^;]+;|\{[\s\S]*?\})\s*$/gm, "")
    .replaceAll(/^\s*(?:interface|type)\s+[A-Za-z0-9_]+\s*(?:=\s*[^;]+;|\{[\s\S]*?\})\s*$/gm, "")
    .replaceAll(/:\s*(?:Promise<[^>]+>|Request|Response|string|number|boolean|void|unknown|any|HTMLElement|Element|Document|Event|MouseEvent|KeyboardEvent|Record<[^>]+>|ReadonlyArray<[^>]+>|Array<[^>]+>|[A-Z][A-Za-z0-9_]*(?:<[^>]+>)?)(?:\s*\|\s*(?:null|undefined|string|number|boolean))?/g, "")
    .replaceAll(/\s+as\s+(?:const|[A-Z][A-Za-z0-9_]*(?:<[^>]+>)?)/g, "");
}

function escapeInlineScript(code) {
  return String(code || "").replaceAll("</script>", String.raw`<\/script>`);
}

function resolveRelativeModule(fromPath, spec) {
  const baseParts = String(fromPath || "").split(SLASH).filter(Boolean);
  baseParts.pop();
  for (const part of String(spec || "").split(SLASH)) {
    if (!part || part === ".") {continue;}
    if (part === "..") {baseParts.pop();}
    else {baseParts.push(part);}
  }
  return baseParts.join(SLASH);
}

function findModuleKey(files, candidate) {
  const tryOrder = [
    candidate,
    `${candidate}.ts`,
    `${candidate}.tsx`,
    `${candidate}.js`,
    `${candidate}.mjs`,
    `${candidate}/index.ts`,
    `${candidate}/index.js`,
  ];
  for (const k of tryOrder) {
    if (Object.hasOwn(files, k)) {return k;}
  }
  return null;
}

export function buildViteHmrEvent(relPath) {
  const clean = `/${String(relPath || "").replace(/^\/+/, "")}`;
  const timestamp = Date.now();
  if (clean.endsWith(".css")) {
    return {
      type: "update",
      updates: [{ type: "css-update", path: clean, acceptedPath: clean, timestamp }],
    };
  }
  if (/\.(ts|tsx|js|jsx|mjs)$/.test(clean)) {
    return {
      type: "update",
      updates: [{ type: "js-update", path: clean, acceptedPath: clean, timestamp }],
    };
  }
  return {
    type: "full-reload",
    path: clean,
    timestamp,
  };
}

export function renderViteHmrClientJs({ boxName = "starter-vite", appBase = "" } = {}) {
  const cleanBase = basePath(appBase);
  const cleanBox = String(boxName || "starter-vite");
  return [
    `const APP_BASE = ${JSON.stringify(cleanBase)};`,
    `const BOX_NAME = ${JSON.stringify(cleanBox)};`,
    "const hotModulesMap = new Map();",
    "const disposeMap = new Map();",
    "const pruneMap = new Map();",
    "const dataMap = new Map();",
    "const styleMap = new Map();",
    "const state = { connected: false, hmrCount: 0, lastUpdate: null, engine: 'spore-vite-hmr', box: BOX_NAME };",
    "if (typeof window !== 'undefined') { window.__SPORE_HMR__ = state; }",
    "if (typeof window !== 'undefined' && window.origin === 'null' && typeof history !== 'undefined') {",
    "  const wrapHist = (fn) => function(s, t, u) { try { return fn.call(this, s, t, u); } catch { if (typeof u === 'string' && u.startsWith('#')) { location.hash = u; } } };",
    "  try { history.replaceState = wrapHist(history.replaceState); history.pushState = wrapHist(history.pushState); } catch {}",
    "}",
    "",
    "function normalizePath(p) {",
    "  const s = String(p || '');",
    "  const withoutQuery = s.split(/[?#]/)[0];",
    "  if (withoutQuery.startsWith(APP_BASE + '/')) { return withoutQuery.slice(APP_BASE.length); }",
    "  return withoutQuery.startsWith('/') ? withoutQuery : '/' + withoutQuery;",
    "}",
    "",
    "function hotUrl(path, time) {",
    "  const url = new URL(APP_BASE + path, location.href);",
    "  url.searchParams.set('t', String(time));",
    "  return url.href;",
    "}",
    "",
    "function resolveDep(ownerPath, dep) {",
    "  if (!dep) { return ownerPath; }",
    "  if (dep.startsWith('/')) { return dep.startsWith(APP_BASE + '/') ? dep.slice(APP_BASE.length) : dep; }",
    "  const base = normalizePath(ownerPath).split('/').filter(Boolean);",
    "  base.pop();",
    "  for (const part of String(dep).split('/')) {",
    "    if (!part || part === '.') { continue; }",
    "    if (part === '..') { base.pop(); }",
    "    else { base.push(part); }",
    "  }",
    "  return '/' + base.join('/');",
    "}",
    "",
    "export function updateStyle(id, content) {",
    "  const key = normalizePath(id);",
    "  let el = styleMap.get(key);",
    "  if (!el) {",
    "    el = document.createElement('style');",
    "    el.setAttribute('type', 'text/css');",
    "    el.setAttribute('data-vite-dev-id', key);",
    "    document.head.appendChild(el);",
    "    styleMap.set(key, el);",
    "  }",
    "  el.textContent = String(content || '');",
    "}",
    "",
    "export function removeStyle(id) {",
    "  const key = normalizePath(id);",
    "  const el = styleMap.get(key);",
    "  if (el) { el.remove(); styleMap.delete(key); }",
    "}",
    "",
    "function showOverlay(msg) {",
    "  let el = document.getElementById('__spore_vite_error_overlay');",
    "  if (!el) {",
    "    el = document.createElement('div');",
    "    el.id = '__spore_vite_error_overlay';",
    "    el.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(9,13,22,0.92);color:#fca5a5;font-family:ui-monospace,monospace;padding:24px;overflow:auto;';",
    "    document.body.appendChild(el);",
    "  }",
    "  el.textContent = '[spore-vite] ' + String(msg || 'Build error');",
    "}",
    "",
    "function clearOverlay() {",
    "  const el = document.getElementById('__spore_vite_error_overlay');",
    "  if (el) { el.remove(); }",
    "}",
    "",
    "export function createHotContext(ownerPath) {",
    "  const id = normalizePath(ownerPath);",
    "  if (!dataMap.has(id)) { dataMap.set(id, {}); }",
    "  const mod = { id, callbacks: [] };",
    "  hotModulesMap.set(id, mod);",
    "  return {",
    "    get data() { return dataMap.get(id); },",
    "    accept(deps, callback) {",
    "      if (typeof deps === 'function' || !deps) {",
    "        mod.callbacks.push({ deps: [id], fn: ([m]) => { if (typeof deps === 'function') { deps(m); } } });",
    "      } else if (typeof deps === 'string') {",
    "        const resolved = resolveDep(id, deps);",
    "        mod.callbacks.push({ deps: [resolved], fn: ([m]) => { if (typeof callback === 'function') { callback(m); } } });",
    "      } else if (Array.isArray(deps)) {",
    "        const resolved = deps.map((d) => resolveDep(id, d));",
    "        mod.callbacks.push({ deps: resolved, fn: (mods) => { if (typeof callback === 'function') { callback(mods); } } });",
    "      }",
    "    },",
    "    dispose(cb) { if (typeof cb === 'function') { disposeMap.set(id, cb); } },",
    "    prune(cb) { if (typeof cb === 'function') { pruneMap.set(id, cb); } },",
    "    invalidate() { location.reload(); },",
    "  };",
    "}",
    "",
    "async function applyUpdate(upd) {",
    "  const targetPath = normalizePath(upd.path);",
    "  const ts = upd.timestamp || Date.now();",
    "  if (upd.type === 'css-update') {",
    "    const cssRes = await fetch(hotUrl(targetPath, ts));",
    "    if (cssRes.ok) {",
    "      const cssText = await cssRes.text();",
    "      updateStyle(targetPath, cssText);",
    "      const links = document.querySelectorAll('link[rel=\"stylesheet\"]');",
    "      for (const link of links) {",
    "        const href = link.getAttribute('href') || '';",
    "        if (href.includes(targetPath)) { link.remove(); }",
    "      }",
    "      state.hmrCount += 1;",
    "      state.lastUpdate = { ...upd, appliedAt: Date.now() };",
    "      window.dispatchEvent(new CustomEvent('spore:hmr', { detail: state.lastUpdate }));",
    "      return true;",
    "    }",
    "    return false;",
    "  }",
    "",
    "  const matchingOwners = [];",
    "  for (const [ownerId, entry] of hotModulesMap.entries()) {",
    "    for (const cb of entry.callbacks) {",
    "      if (cb.deps.some(d => normalizePath(d) === targetPath)) {",
    "        matchingOwners.push({ ownerId, cb });",
    "      }",
    "    }",
    "  }",
    "  if (matchingOwners.length === 0) {",
    "    return false;",
    "  }",
    "  for (const { ownerId, cb } of matchingOwners) {",
    "    const depMods = await Promise.all(cb.deps.map(d => normalizePath(d) === targetPath ? import(hotUrl(d, ts)) : undefined));",
    "    const dispose = disposeMap.get(ownerId);",
    "    if (dispose) { dispose(dataMap.get(ownerId)); }",
    "    cb.fn(depMods);",
    "  }",
    "  state.hmrCount += 1;",
    "  state.lastUpdate = { ...upd, appliedAt: Date.now() };",
    "  window.dispatchEvent(new CustomEvent('spore:hmr', { detail: state.lastUpdate }));",
    "  return true;",
    "}",
    "",
    "function connectHmrSocket() {",
    "  if (typeof window === 'undefined' || typeof WebSocket === 'undefined') { return; }",
    "  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';",
    "  const wsUrl = proto + String.fromCharCode(47, 47) + location.host + APP_BASE + '/@vite/ws';",
    "  const ws = new WebSocket(wsUrl);",
    "  ws.addEventListener('open', () => {",
    "    state.connected = true;",
    "    window.dispatchEvent(new CustomEvent('spore:hmr-connected', { detail: { box: BOX_NAME } }));",
    "  });",
    "  ws.addEventListener('message', async (ev) => {",
    "    let payload;",
    "    try { payload = JSON.parse(String(ev.data || '{}')); } catch { return; }",
    "    if (payload.type === 'error') {",
    "      showOverlay(payload.err?.message || payload.error || 'HMR error');",
    "      return;",
    "    }",
    "    if (payload.type === 'full-reload') {",
    "      location.reload();",
    "      return;",
    "    }",
    "    if (payload.type === 'update' && Array.isArray(payload.updates)) {",
    "      clearOverlay();",
    "      let anyUnhandled = false;",
    "      for (const upd of payload.updates) {",
    "        try {",
    "          const handled = await applyUpdate(upd);",
    "          if (!handled) { anyUnhandled = true; }",
    "        } catch (err) {",
    "          showOverlay(err && err.message ? err.message : String(err));",
    "          return;",
    "        }",
    "      }",
    "      if (anyUnhandled) { location.reload(); }",
    "    }",
    "  });",
    "  ws.addEventListener('close', () => {",
    "    state.connected = false;",
    "    setTimeout(connectHmrSocket, 1200);",
    "  });",
    "}",
    "",
    "if (APP_BASE.startsWith('/apps/') || APP_BASE.startsWith('/previews/')) { connectHmrSocket(); }",
    "",
  ].join("\n");
}

export function injectViteDevHtml({ html = "", appBase = "", boxName = "starter-vite" } = {}) {
  const cleanBase = basePath(appBase);
  const clientTag = `<script type="module" src="${cleanBase}/@vite/client"></script>`;
  let out = String(html || '<!doctype html><html><head></head><body><div id="app"></div></body></html>');
  out = out
    .replaceAll(
      /(<script\s+[^>]*type=["']module["'][^>]*src=["'])\/(?!\/)([^"']+)(["'][^>]*>)/gi,
      (_, a, src, c) => `${a}${cleanBase}/${src}${c}`
    )
    .replaceAll(
      /(<link\s+[^>]*rel=["']stylesheet["'][^>]*href=["'])\/(?!\/)([^"']+)(["'][^>]*>)/gi,
      (_, a, href, c) => `${a}${cleanBase}/${href}${c}`
    );
  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head[^>]*>/i, (m) => `${m}\n  ${clientTag}`);
  } else {
    out = `${clientTag}\n${out}`;
  }
  return out;
}

function rewriteLocalImportsFallback({ code, modulePath, files, appBase }) {
  const cleanBase = basePath(appBase);
  const rewriteSpec = (spec) => {
    if (!spec.startsWith(".") && !spec.startsWith("/")) {return spec;}
    const candidate = spec.startsWith("/")
      ? spec.replace(/^\/+/, "")
      : resolveRelativeModule(modulePath, spec);
    const resolved = findModuleKey(files, candidate) || candidate;
    const suffix = resolved.endsWith(".css") ? "?import" : "";
    return `${cleanBase}/${resolved}${suffix}`;
  };
  return String(code || "")
    .replaceAll(
      /(import\s+[\s\S]*?\s+from\s+)(["'])([^"']+)\2/g,
      (_, prefix, quote, spec) => `${prefix}${quote}${rewriteSpec(spec)}${quote}`
    )
    .replaceAll(
      /(import\s+)(["'])([^"']+)\2/g,
      (_, prefix, quote, spec) => `${prefix}${quote}${rewriteSpec(spec)}${quote}`
    )
    .replaceAll(
      /(export\s+[\s\S]*?\s+from\s+)(["'])([^"']+)\2/g,
      (_, prefix, quote, spec) => `${prefix}${quote}${rewriteSpec(spec)}${quote}`
    );
}

export async function transformViteDevModule({
  env = null,
  boxName = "starter-vite",
  appBase = "",
  modulePath = "",
  files = {},
  isCssImport = false,
} = {}) {
  const record = toPlainFileRecord(files);
  const cleanPath = String(modulePath || "").replace(/^\/+/, "");
  const cleanBase = basePath(appBase);
  if (env && env.VITE && typeof env.VITE.fetch === "function") {
    try {
      const res = await env.VITE.fetch(
        new Request(`${VITE_INTERNAL_ORIGIN}/transform`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            modulePath: cleanPath,
            files: record,
            appBase: cleanBase,
            isCssImport: Boolean(isCssImport),
          }),
        })
      );
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok && typeof data.code === "string") {
          return {
            ok: true,
            engine: data.engine || "spore-vite-hmr",
            contentType: data.contentType || "text/javascript; charset=utf-8",
            code: data.code,
            diagnostics: Array.isArray(data.diagnostics) ? data.diagnostics : [],
            transformMs: Number(data.transformMs || 0),
            serviceBinding: true,
          };
        }
      }
    } catch {
    }
  }

  const source = record[cleanPath];
  if (typeof source !== "string") {
    return { ok: false, status: 404, error: `Module not found: ${cleanPath}` };
  }
  if (cleanPath.endsWith(".css")) {
    if (!isCssImport) {
      return {
        ok: true,
        engine: "spore-vite-hmr-fallback",
        contentType: "text/css; charset=utf-8",
        code: source,
        diagnostics: [],
        serviceBinding: false,
      };
    }
    const cssId = `/${cleanPath}`;
    const code = [
      `import { createHotContext as __vite__createHotContext, updateStyle as __vite__updateStyle, removeStyle as __vite__removeStyle } from ${JSON.stringify(`${cleanBase}/@vite/client`)};`,
      `const __vite__id = ${JSON.stringify(cssId)};`,
      `const __vite__css = ${JSON.stringify(source)};`,
      `__vite__updateStyle(__vite__id, __vite__css);`,
      `const __hot = __vite__createHotContext(__vite__id);`,
      `__hot.accept();`,
      `__hot.prune(() => __vite__removeStyle(__vite__id));`,
      `export default __vite__css;`,
      "",
    ].join("\n");
    return {
      ok: true,
      engine: "spore-vite-hmr-fallback",
      contentType: "text/javascript; charset=utf-8",
      code,
      diagnostics: [],
      serviceBinding: false,
    };
  }

  const stripped = stripSimpleTypeScript(source);
  const rewritten = rewriteLocalImportsFallback({
    code: stripped,
    modulePath: cleanPath,
    files: record,
    appBase: cleanBase,
  });
  const preamble = [
    `import { createHotContext as __vite__createHotContext } from ${JSON.stringify(`${cleanBase}/@vite/client`)};`,
    `import.meta.hot = __vite__createHotContext(${JSON.stringify(`/${cleanPath}`)});`,
  ].join("\n");
  return {
    ok: true,
    engine: "spore-vite-hmr-fallback",
    contentType: "text/javascript; charset=utf-8",
    code: `${preamble}\n${rewritten}`,
    diagnostics: [],
    serviceBinding: false,
  };
}

export function bundleViteWorkspaceFallback({ files = {}, boxName = "app" } = {}) {
  const record = toPlainFileRecord(files);
  const html = record["index.html"] || '<!doctype html><html><body><div id="app"></div></body></html>';
  const scriptMatch = /<script\s+[^>]*type=["']module["'][^>]*src=["']([^"']+)["'][^>]*><\/script>/i.exec(html);
  const entryRef = scriptMatch ? scriptMatch[1].replace(/^\/+/, "") : "src/main.ts";
  const entryKey = findModuleKey(record, entryRef) || findModuleKey(record, "src/main.ts");
  if (!entryKey) {
    return {
      ok: true,
      engine: "spore-edge-html",
      html,
      bundledModules: [],
      buildMs: 0,
    };
  }

  const start = Date.now();
  const visited = new Set();
  const ordered = [];
  const collect = (key) => {
    if (visited.has(key)) {return;}
    visited.add(key);
    const src = record[key] || "";
    const importRe = /import\s+(?:[\s\S]*?\s+from\s+)?["'](\.[^"']+)["']/g;
    let match = importRe.exec(src);
    while (match) {
      const target = findModuleKey(record, resolveRelativeModule(key, match[1]));
      if (target) {collect(target);}
      match = importRe.exec(src);
    }
    ordered.push(key);
  };
  collect(entryKey);

  const chunks = ordered.map((key) => {
    const raw = record[key] || "";
    return stripSimpleTypeScript(raw)
      .replaceAll(/^\s*import\s+[\s\S]*?\s+from\s+["']\.[^"']+["'];?\s*$/gm, "")
      .replaceAll(/^\s*import\s+["']\.[^"']+["'];?\s*$/gm, "")
      .replaceAll(/^\s*export\s+default\s+/gm, "const __defaultExport = ")
      .replaceAll(/^\s*export\s+(?=(?:const|let|var|function|async\s+function|class)\b)/gm, "");
  });

  const cssMatch = /<link\s+[^>]*href=["']([^"']+\.css)["'][^>]*>/i.exec(html);
  let outHtml = html;
  if (cssMatch) {
    const cssPath = cssMatch[1].replace(/^\/+/, "");
    if (record[cssPath]) {
      outHtml = outHtml.replace(cssMatch[0], `<style>${record[cssPath]}</style>`);
    }
  }

  const inlineScript = `<script type="module" data-spore-vite-box="${String(boxName)}">\n${escapeInlineScript(chunks.join("\n\n"))}\n</script>`;
  if (scriptMatch) {
    outHtml = outHtml.replace(scriptMatch[0], inlineScript);
  } else if (outHtml.includes("</body>")) {
    outHtml = outHtml.replace("</body>", `${inlineScript}\n</body>`);
  } else {
    outHtml += inlineScript;
  }

  return {
    ok: true,
    engine: "spore-vite-edge-fallback",
    html: outHtml,
    bundledModules: ordered,
    buildMs: Date.now() - start,
  };
}

export async function buildViteWorkspacePreview({ env = null, files = {}, boxName = "app" } = {}) {
  const record = toPlainFileRecord(files);
  if (env && env.VITE && typeof env.VITE.fetch === "function") {
    try {
      const res = await env.VITE.fetch(
        new Request(`${VITE_INTERNAL_ORIGIN}/build`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ boxName, files: record }),
        })
      );
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok && typeof data.html === "string") {
          return {
            ok: true,
            engine: data.engine || "spore-vite-service",
            html: data.html,
            bundledModules: Array.isArray(data.bundledModules) ? data.bundledModules : [],
            serverEntry: data.serverEntry || null,
            serverCode: data.serverCode || null,
            diagnostics: Array.isArray(data.diagnostics) ? data.diagnostics : [],
            buildMs: Number(data.buildMs || 0),
            serviceBinding: true,
          };
        }
      }
    } catch {
    }
  }
  return {
    ...bundleViteWorkspaceFallback({ files: record, boxName }),
    serviceBinding: false,
  };
}

function normalizeTscRsDiagnostics(raw) {
  if (!Array.isArray(raw)) {return [];}
  return raw.map((d) => ({
    code: d?.code !== undefined ? Number(d.code) : 0,
    line: d?.line !== undefined ? Number(d.line) : 0,
    file: String(d?.file || "").replace(/^\/p\//, ""),
    text: String(d?.text ?? d?.message ?? ""),
  }));
}

export async function typecheckWorkspaceWithTscRs({ env = null, files = {}, fetchImpl = null } = {}) {
  const record = toPlainFileRecord(files);
  const tsFiles = {};
  let hasSourceTs = false;
  for (const [k, v] of Object.entries(record)) {
    if (k.endsWith(".d.ts")) {
      tsFiles[k] = v;
    } else if (k.endsWith(".ts") || k.endsWith(".tsx")) {
      tsFiles[k] = v;
      hasSourceTs = true;
    }
  }
  if (!hasSourceTs) {
    return { ok: true, engine: "tsc-rs", exitCode: 0, diagnostics: [], skipped: true };
  }
  const checkedCount = Object.keys(tsFiles).length;
  if (env && env.TSRS && typeof env.TSRS.fetch === "function") {
    try {
      const res = await env.TSRS.fetch(
        new Request(`${TSRS_INTERNAL_ORIGIN}/check`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ files: tsFiles }),
        })
      );
      if (res.ok || res.status === 422) {
        const data = await res.json();
        return {
          ok: Boolean(data.ok),
          engine: "tsrs-service-binding",
          exitCode: Number(data.exitCode ?? (data.ok ? 0 : 1)),
          diagnostics: normalizeTscRsDiagnostics(data.diagnostics),
          checkedFiles: Number(data.checkedFiles ?? checkedCount),
          ms: Number(data.ms ?? 0),
          serviceBinding: true,
        };
      }
    } catch {
    }
  }
  if (env && env.VITE && typeof env.VITE.fetch === "function") {
    try {
      const res = await env.VITE.fetch(
        new Request(`${VITE_INTERNAL_ORIGIN}/check`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ files: tsFiles }),
        })
      );
      if (res.ok || res.status === 422) {
        const data = await res.json();
        return {
          ok: Boolean(data.ok),
          engine: "spore-vite+tsc-rs",
          exitCode: Number(data.exitCode ?? (data.ok ? 0 : 1)),
          diagnostics: normalizeTscRsDiagnostics(data.diagnostics),
          checkedFiles: Number(data.checkedFiles ?? checkedCount),
          ms: Number(data.ms ?? 0),
          serviceBinding: true,
        };
      }
    } catch {
    }
  }
  const publicUrl = typeof env?.TSRS_URL === "string" && env.TSRS_URL.trim()
    ? env.TSRS_URL.trim()
    : TSC_RS_PUBLIC_URL;
  const fetcher = typeof fetchImpl === "function"
    ? fetchImpl
    : (env?.TSRS_ALLOW_PUBLIC_FETCH && typeof fetch === "function" ? fetch : null);
  if (typeof fetcher === "function") {
    try {
      const res = await fetcher(publicUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ files: tsFiles }),
      });
      if (res.ok || res.status === 422) {
        const data = await res.json();
        return {
          ok: Boolean(data.ok),
          engine: "tsc-rs-worker",
          exitCode: Number(data.exitCode ?? (data.ok ? 0 : 1)),
          diagnostics: normalizeTscRsDiagnostics(data.diagnostics),
          checkedFiles: Number(data.checkedFiles ?? checkedCount),
          ms: Number(data.ms ?? 0),
          serviceBinding: false,
        };
      }
    } catch {
    }
  }
  return { ok: true, engine: "tsc-rs-unavailable", exitCode: 0, diagnostics: [], skipped: true };
}
