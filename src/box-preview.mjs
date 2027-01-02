import { gitClonePath, mountPath } from "../shared/canonical-route.mjs";
import { isUntouchedBlankScaffold } from "./spores/runtime-seed-files.mjs";
import { readBucketBindings } from "./preview-bucket.mjs";
import { PREVIEW_OBJECTS_ENV, readObjectBindings } from "./preview-objects.mjs";
import { attachPreviewBindings, readAssetConfig } from "./preview-assets.mjs";
import { cspAllowsInlineScript, readPreflight, rebasePreviewHtml } from "./preview-urls.mjs";
import { loadPinnedFiles } from "./preview-pin-pack.mjs";
import { readBucketSeeds, readScratchSecrets } from "./preview-prebuilt.mjs";
import { createPreviewCodeCache } from "./preview-code-cache.mjs";
import { PREVIEW_COMPILER_VERSION, buildPreviewModuleGraph } from "./preview-modules.mjs";
import {
  basePath,
  injectViteDevHtml,
  isViteOrTypeScriptWorkspace,
  renderViteHmrClientJs,
  stripSimpleTypeScript,
  transformViteDevModule,
} from "./vite-bridge.mjs";

const PREVIEW_CODE_CACHE = createPreviewCodeCache();
export const PREVIEW_COMPATIBILITY_DATE = "2026-11-01";
export const CF_PREVIEW_CMD = "npx cf@1.0.0-beta.20 previews deploy";

const SLASH = String.fromCharCode(47);
const URL_SCHEME = "https:" + SLASH + SLASH;
const DEFAULT_ORIGIN = URL_SCHEME + "spore.customer0.dev";
const PREVIEW_HOST = "preview.spore.internal";
const PREVIEW_META_ROUTE = "/__spore/preview.json";
const MAX_EMBED_BYTES = 1_048_576;

const WORKER_ENTRY_CANDIDATES = [
  "worker.js",
  "worker.mjs",
  "worker.ts",
  "worker.mts",
  "src/worker.js",
  "src/worker.mjs",
  "src/worker.ts",
  "src/worker.mts",
  "src/index.js",
  "src/index.mjs",
  "src/index.ts",
  "src/index.mts",
  "index.js",
  "index.mjs",
  "index.ts",
  "index.mts",
];
const STATIC_ENTRY_CANDIDATES = ["index.html", "public/index.html"];
const MODULE_EXTENSIONS = [".js", ".mjs", ".ts", ".mts", ".tsx", ".jsx", ".json"];
const MISSING_BINDING_ERROR = /Cannot read properties of undefined \(reading '(?:get|put|list|fetch|getByName|idFromName|prepare|run|send|match|connect)'\)/;
const PREVIEW_HTML_CSP =
  "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: https:; style-src 'self' 'unsafe-inline' https:; img-src 'self' data: blob: https:; font-src 'self' data: https:; connect-src 'self' wss: https:; frame-src 'self' data: blob: https:; object-src 'none'; base-uri 'self'";

const CONTENT_TYPES = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  xml: "application/xml; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  ico: "image/x-icon",
  wasm: "application/wasm",
  woff: "font/woff",
  woff2: "font/woff2",
  map: "application/json; charset=utf-8",
};

function readCustomViewSpec(workspace) {
  const raw = workspace.get("spore.json");
  if (!raw) {return null;}
  try {
    const parsed = JSON.parse(toText(raw));
    const view = typeof parsed?.view === "string" ? parsed.view.trim() : "";
    if (!view) {return null;}
    if (view.toLowerCase().startsWith(URL_SCHEME)) {
      return { mode: "external-view", entryPath: view };
    }
    const clean = normalizePath(view);
    if (!clean || !workspace.has(clean)) {return null;}
    if (/\.(js|mjs|ts|mts)$/i.test(clean)) {return { mode: "worker-js", entryPath: clean };}
    if (/\.html?$/i.test(clean)) {return { mode: "static-html", entryPath: clean };}
    if (/\.(md|markdown|txt)$/i.test(clean)) {return { mode: "markdown-docs", entryPath: clean };}
    return null;
  } catch {
    return null;
  }
}

function isWorkerModuleEntry(raw) {
  const text = toText(raw);
  const hasDefaultExport = /\bexport\s+default\b/.test(text) || /\bexport\s*\{[^}]*\bas\s+default\b/.test(text);
  if (hasDefaultExport) {return true;}
  const looksLikeBrowserWebWorker = /\b(?:self\.)?onmessage\s*=|\bself\.addEventListener\s*\(\s*["']message["']|\bpostMessage\s*\(|\bimportScripts\s*\(/.test(text);
  return !looksLikeBrowserWebWorker;
}


export function readWranglerConfig(workspace) {
  for (const cfgName of ["wrangler.jsonc", "wrangler.json"]) {
    const raw = workspace.get(cfgName);
    if (!raw) {continue;}
    try {
      const jsoncRe = new RegExp(
        `"(?:\\\\.|[^"\\\\])*"|${SLASH}\\*[\\s\\S]*?\\*${SLASH}|${SLASH}${SLASH}[^\\n]*`,
        "g"
      );
      const stripped = toText(raw)
        .replace(jsoncRe, (m) => (m.startsWith("\"") ? m : ""))
        .replace(/,\s*([}\]])/g, "$1");
      const parsed = JSON.parse(stripped);
      if (parsed && typeof parsed === "object") {return parsed;}
    } catch {}
  }
  return null;
}

function readWranglerMainEntry(workspace) {
  const config = readWranglerConfig(workspace);
  const main = typeof config?.main === "string" ? normalizePath(config.main) : "";
  return main && workspace.has(main) && /\.(js|mjs|ts|mts|tsx|jsx)$/i.test(main) ? main : "";
}

function findDeclaredAsset(workspace, subpath) {
  const directory = readWranglerConfig(workspace)?.assets?.directory;
  if (typeof directory !== "string") {return "";}
  const root = normalizePath(directory);
  const rel = normalizePath(subpath);
  const base = [root, rel].filter(Boolean).join("/");
  const candidates = [rel ? base : "", rel ? `${base}.html` : "", base ? `${base}/index.html` : "index.html"];
  return candidates.find((path) => path && workspace.has(path)) || "";
}

export function detectPreviewEntrypoint(fileMap) {
  const workspace = normalizeWorkspace(fileMap);
  const customView = readCustomViewSpec(workspace);
  if (customView) {return customView;}
  const wranglerMain = readWranglerMainEntry(workspace);
  if (wranglerMain && isWorkerModuleEntry(workspace.get(wranglerMain))) {
    return { mode: "worker-js", entryPath: wranglerMain };
  }
  for (const candidate of WORKER_ENTRY_CANDIDATES) {
    if (workspace.has(candidate) && isWorkerModuleEntry(workspace.get(candidate))) {
      return { mode: "worker-js", entryPath: candidate };
    }
  }
  if (isUntouchedBlankScaffold(workspace)) {
    return { mode: "directory", entryPath: null };
  }
  for (const candidate of STATIC_ENTRY_CANDIDATES) {
    if (workspace.has(candidate)) {return { mode: "static-html", entryPath: candidate };}
  }
  return { mode: "directory", entryPath: null };
}

export function buildPreviewCfConfig(boxName, entryPath) {
  const name = previewWorkerName(boxName);
  const cleanEntry = normalizePath(entryPath);
  const main = isModulePath(cleanEntry) ? cleanEntry : "worker.js";
  return [
    'import { defineConfig } from "cf/config";',
    `import * as entrypoint from ${JSON.stringify(`./${main}`)} with { type: "cf-worker" };`,
    "",
    "export default defineConfig({",
    "  worker: {",
    `    name: ${JSON.stringify(name)},`,
    "    entrypoint,",
    `    compatibilityDate: ${JSON.stringify(PREVIEW_COMPATIBILITY_DATE)},`,
    "    workersDev: true,",
    "    observability: { enabled: true },",
    "  },",
    "});",
    "",
  ].join("\n");
}

export function buildPreviewWorkerSource({ boxName, fileMap, mode, entryPath, origin = DEFAULT_ORIGIN }) {
  const workspace = normalizeWorkspace(fileMap);
  const detected = mode && entryPath ? { mode, entryPath } : detectPreviewEntrypoint(workspace);
  if (detected.mode === "worker-js") {return toText(workspace.get(detected.entryPath));}
  const routes = buildPreviewRoutes({
    workspace,
    mode: detected.mode,
    entryPath: detected.entryPath,
    boxName,
    origin,
  });
  return buildRouteWorkerSource(routes);
}

export function buildBoxPreviewManifest({ boxName, owner, fileMap, origin = DEFAULT_ORIGIN }) {
  const workspace = normalizeWorkspace(fileMap);
  const { mode, entryPath } = detectPreviewEntrypoint(workspace);
  const box = String(boxName || "box");
  const base = trimOrigin(origin);
  return {
    ok: true,
    box,
    mode,
    entryPath,
    previewUrl: owner ? base + mountPath(owner,box) : null,
    gitCloneUrl: owner ? base + gitClonePath(owner,box) : null,
    cfConfigTs: buildPreviewCfConfig(box, entryPath),
    cfPreviewCmd: CF_PREVIEW_CMD,
    zeroContainers: true,
  };
}

export async function serveBoxLivePreview({
  env,
  boxName,
  fileMap,
  request,
  subpath = "/",
  origin = DEFAULT_ORIGIN,
  owner = "",
  appBase = "",
  isolateScope = "",
  visitorScope = "",
  createObjects = null,
  readSecrets,
  startObjects = null,
  waitUntil = null,
  timing = null,
}) {
  const workspace = normalizeWorkspace(fileMap);
  const box = String(boxName || "box");
  const { mode, entryPath } = detectPreviewEntrypoint(workspace);
  const previewHeaders = {
    "Access-Control-Allow-Origin": "*",
    "X-Spore-Preview-Box": box,
    "X-Spore-Preview-Mode": mode,
    "X-Spore-Zero-Containers": "1",
  };
  if (appBase) {
    previewHeaders["X-Spore-App-Base"] = String(appBase);
  }
  const loader = env?.LOADER;
  const method = String(request?.method || "GET").toUpperCase();

  const preflight = mode === "worker-js" && appBase ? readPreflight(request) : null;
  if (preflight) {return new Response(null, { status: 204, headers: { ...previewHeaders, ...preflight } });}

  if (mode === "worker-js") {
    if (!loader || typeof loader.get !== "function") {
      return previewJson(previewHeaders, 503, {
        ok: false,
        box,
        mode,
        entryPath,
        error: "env.LOADER (worker_loaders) is not bound, so this worker-js preview cannot execute.",
        zeroContainers: true,
      });
    }
    return runWorkerPreviewInLoader({
      loader,
      prebuiltBucket: env?.SPORE_BINS,
      createObjects,
      box,
      workspace,
      entryPath,
      subpath,
      request,
      method,
      previewHeaders,
      origin,
      owner,
      appBase,
      isolateScope,
      visitorScope,
      readSecrets,
      startObjects,
      waitUntil,
      timing,
    });
  }

  if (mode === "static-html" && isViteOrTypeScriptWorkspace(workspace)) {
    const key = normalizeRoute(subpath);
    const resolvedBase = basePath(appBase);
    const moduleCacheControl = box.startsWith("ext--") ? "public, max-age=300" : "no-store";

    if (key === "/@vite/client") {
      const clientJs = renderViteHmrClientJs({ boxName: box, appBase: resolvedBase });
      return new Response(method === "HEAD" ? null : clientJs, {
        status: 200,
        headers: {
          ...previewHeaders,
          "X-Spore-Preview-Mode": "vite-hmr",
          "X-Spore-Vite-Engine": "spore-vite-hmr",
          "Content-Type": "text/javascript; charset=utf-8",
          "Cache-Control": moduleCacheControl,
        },
      });
    }

    if (key.startsWith("/api/") && (workspace.has("server.ts") || workspace.has("src/server.ts"))) {
      const serverEntry = workspace.has("server.ts") ? "server.ts" : "src/server.ts";
      if (loader && typeof loader.get === "function") {
        const compiled = stripSimpleTypeScript(toText(workspace.get(serverEntry)));
        const serverWorkspace = new Map(workspace);
        serverWorkspace.set("__compiled_server.mjs", new TextEncoder().encode(compiled));
        return runWorkerPreviewInLoader({
          loader,
          box,
          workspace: serverWorkspace,
          entryPath: "__compiled_server.mjs",
          subpath: key,
          request,
          method,
          previewHeaders: {
            ...previewHeaders,
            "X-Spore-Preview-Mode": "vite-hmr-server",
          },
        });
      }
    }

    if (key === "/" || key === "/index.html") {
      const rawHtml = toText(workspace.get(entryPath || "index.html"));
      const devHtml = injectViteDevHtml({ html: rawHtml, appBase: resolvedBase, boxName: box });
      return new Response(method === "HEAD" ? null : devHtml, {
        status: 200,
        headers: {
          ...previewHeaders,
          "X-Spore-Preview-Mode": "vite-hmr",
          "X-Spore-Vite-Engine": "spore-vite-hmr",
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy": PREVIEW_HTML_CSP,
          "Cache-Control": "no-store",
        },
      });
    }

    const relMod = key.replace(/^\/+/, "");
    if (workspace.has(relMod) && /\.(ts|tsx|jsx|js|mjs|css)$/.test(relMod)) {
      const reqUrl = request?.url ? new URL(request.url) : null;
      const isCssImport = Boolean(reqUrl && reqUrl.searchParams.has("import"));
      const transformed = await transformViteDevModule({
        env,
        boxName: box,
        appBase: resolvedBase,
        modulePath: relMod,
        files: workspace,
        isCssImport,
      });
      if (transformed.ok && typeof transformed.code === "string") {
        return new Response(method === "HEAD" ? null : transformed.code, {
          status: 200,
          headers: {
            ...previewHeaders,
            "X-Spore-Preview-Mode": "vite-hmr",
            "X-Spore-Vite-Engine": String(transformed.engine || "spore-vite-hmr"),
            "Content-Type": String(transformed.contentType || "text/javascript; charset=utf-8"),
            "Cache-Control": moduleCacheControl,
          },
        });
      }
    }
  }

  const routes = buildPreviewRoutes({ workspace, mode, entryPath, boxName: box, origin, owner, appBase });
  return serveRoute({ routes, subpath, method, previewHeaders, box, mode });
}

function buildPreviewRoutes({ workspace, mode, entryPath, boxName, origin, owner, appBase }) {
  const routes = {};
  const files = [...workspace.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const ordered = [entryPath, ...files].filter((path, index, all) => {
    return Boolean(path) && workspace.has(path) && all.indexOf(path) === index;
  });
  const entryDir = entryPath && entryPath.endsWith("/index.html") ? entryPath.slice(0, -"/index.html".length) : "";

  routes[PREVIEW_META_ROUTE] = jsonRoute({
    ok: true,
    box: String(boxName || "box"),
    mode,
    entryPath,
    files,
    zeroContainers: true,
  });

  for (const path of ordered) {
    const bytes = workspace.get(path);
    if (bytes.length > MAX_EMBED_BYTES) {continue;}
    const relatives = [path];
    if (entryDir && path.startsWith(entryDir + "/")) {relatives.push(path.slice(entryDir.length + 1));}
    const route = assetRoute(path, bytes);
    for (const relative of relatives) {
      for (const alias of routeAliases(relative)) {
        if (!(alias in routes)) {routes[alias] = route;}
      }
    }
  }

  if (mode === "static-html" && workspace.has(entryPath)) {
    routes["/"] = assetRoute(entryPath, workspace.get(entryPath));
  }
  if (mode === "markdown-docs" && entryPath && workspace.has(entryPath)) {
    routes["/"] = htmlRoute(renderMarkdownDocsPreviewHtml({ boxName, workspace, entryPath, origin, owner }));
  }
  if (mode === "external-view" && entryPath) {
    routes["/"] = htmlRoute(renderExternalViewPreviewHtml({ boxName, workspace, targetUrl: entryPath, origin }));
  }
  if (mode === "directory") {
    routes["/"] = htmlRoute(renderDirectoryPreviewHtml({ boxName, workspace, origin, owner, appBase }));
  }
  return routes;
}

function serveRoute({ routes, subpath, method, previewHeaders, box, mode }) {
  const key = normalizeRoute(subpath);
  const route = routes[key];
  if (!route) {
    return previewJson(previewHeaders, 404, {
      ok: false,
      box,
      mode,
      error: "Not found in box preview.",
      path: key,
      zeroContainers: true,
    });
  }
  const bytes = fromBase64(route.b64);
  const headers = new Headers(route.headers);
  for (const [name, value] of Object.entries(previewHeaders)) {headers.set(name, value);}
  if (method === "HEAD") {
    headers.set("content-length", String(bytes.length));
    return new Response(null, { status: route.status, headers });
  }
  return new Response(bytes, { status: route.status, headers });
}

async function hashPreviewWorkspace(isolateScope, entryPath, workspace) {
  const parts = [new TextEncoder().encode(`${PREVIEW_COMPILER_VERSION}\0${String(isolateScope || "")}\0${String(entryPath || "")}\0`)];
  const entries = [...workspace.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const enc = new TextEncoder();
  for (const [k, v] of entries) {
    parts.push(enc.encode(`${k}\0`));
    if (v instanceof Uint8Array) {
      parts.push(v);
    } else {
      parts.push(enc.encode(String(v || "")));
    }
    parts.push(new Uint8Array([0]));
  }
  let total = 0;
  for (const p of parts) {total += p.byteLength;}
  const buf = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    buf.set(p, off);
    off += p.byteLength;
  }
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
  let hex = "";
  for (let i = 0; i < 12; i++) {hex += digest[i].toString(16).padStart(2, "0");}
  return hex;
}

async function buildSharedPreviewCode({ workspace, entryPath, prebuiltBucket, hasObjects, waitUntil, timing }) {
  const config = readWranglerConfig(workspace);
  const prebuilt = await loadPinnedFiles(workspace, prebuiltBucket, { waitUntil, timing });
  const graph = await buildPreviewModuleGraph(workspace, entryPath, { rules: config?.rules, prebuilt });
  const seeds = readBucketSeeds(workspace);
  const bindings = { assets: readAssetConfig(config), objects: hasObjects ? readObjectBindings(config) : [], buckets: hasObjects ? readBucketBindings(config).map((item) => ({ ...item, seeds: seeds.get(item.binding) || [] })) : [] };
  const { mainModule, modules } = attachPreviewBindings(graph, new Map([...prebuilt, ...workspace]), bindings, contentTypeFor);
  return { mainModule, modules, vars: config?.vars, secretNames: hasObjects ? readScratchSecrets(workspace) : [] };
}

async function buildPreviewWorkerCode({ codeKey, readWorkspace, entryPath, prebuiltBucket, objects, readSecrets = (names) => objects.secretValues(names), startObjects = null, waitUntil = null, timing = null }) {
  timing?.mark("wait");
  let code = PREVIEW_CODE_CACHE.get(codeKey);
  if (!code) {
    const workspace = await readWorkspace();
    timing?.mark("files");
    if (objects && readScratchSecrets(workspace).length > 0) {startObjects?.({ isBuilt: false });}
    code = await buildSharedPreviewCode({ workspace, entryPath, prebuiltBucket, hasObjects: Boolean(objects), waitUntil, timing });
    PREVIEW_CODE_CACHE.set(codeKey, code);
  }
  const { mainModule, modules, vars, secretNames } = code;
  timing?.mark("build");
  if (secretNames.length > 0) {startObjects?.({ isBuilt: true });}
  const secrets = secretNames.length > 0 ? await readSecrets(secretNames) : {};
  timing?.mark("secrets");
  if (timing) {timing.usesObjectHost = secretNames.length > 0;}
  return {
    compatibilityDate: PREVIEW_COMPATIBILITY_DATE,
    mainModule,
    modules,
    globalOutbound: null,
    env: { ...vars, ...secrets, ...(objects ? { [PREVIEW_OBJECTS_ENV]: objects } : {}) },
  };
}

function readTargetCodeKey(target) {
  const suffix = `${previewVisitorSuffix(target.visitor)}-do`;
  const isExpected = target.isolateId.startsWith(previewIsolatePrefix(target.scope)) && target.isolateId.endsWith(suffix);
  return isExpected ? previewCodeKey(target.scope, target.entryPath, target.isolateId.slice(previewIsolatePrefix(target.scope).length, -suffix.length), true) : "";
}

export function findPreviewObjectCode(target) {
  return PREVIEW_CODE_CACHE.get(readTargetCodeKey(target));
}

export function storePreviewObjectCode(target, code) {
  const codeKey = readTargetCodeKey(target);
  if (codeKey) {PREVIEW_CODE_CACHE.set(codeKey, code);}
}

export function loadPreviewObjectWorker({ env, target, readFileMap, objects, readSecrets, waitUntil = null, timing = null }) {
  const codeKey = readTargetCodeKey(target);
  const readWorkspace = async () => {
    const workspace = normalizeWorkspace(await readFileMap(target.scope));
    if (!codeKey || previewCodeKey(target.scope, target.entryPath, await hashPreviewWorkspace(target.scope, target.entryPath, workspace), true) !== codeKey) {
      throw new Error("The preview code changed; reload the page");
    }
    return workspace;
  };
  return env.LOADER.get(target.isolateId, () => buildPreviewWorkerCode({ codeKey, readWorkspace, entryPath: target.entryPath, prebuiltBucket: env.SPORE_BINS, objects, readSecrets, waitUntil, timing }));
}

function previewCodeKey(scope, entryPath, contentHash, hasObjects) {
  return JSON.stringify([String(scope || ""), String(entryPath || ""), contentHash, hasObjects]);
}

function previewIsolatePrefix(scope) {
  return `spore-preview-${slugify(scope, 24)}-`;
}

function previewVisitorSuffix(visitor) {
  const clean = String(visitor || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
  return clean ? `-v-${clean}` : "";
}

async function runWorkerPreviewInLoader({
  loader,
  prebuiltBucket,
  createObjects,
  box,
  workspace,
  entryPath,
  subpath,
  request,
  method,
  previewHeaders,
  origin = DEFAULT_ORIGIN,
  owner = "",
  appBase = "",
  isolateScope = "",
  visitorScope = "",
  readSecrets,
  startObjects = null,
  waitUntil = null,
  timing = null,
}) {
  const scopeLabel = isolateScope || box;
  const contentHash = await hashPreviewWorkspace(scopeLabel, entryPath, workspace);
  const config = readWranglerConfig(workspace);
  const hasObjects = Boolean(createObjects) && readObjectBindings(config).length + readBucketBindings(config).length > 0;
  const visitorKey = String(visitorScope || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
  const isolateId = `${previewIsolatePrefix(scopeLabel)}${contentHash}${previewVisitorSuffix(visitorKey)}${hasObjects ? "-do" : ""}`;
  const isRead = method === "GET" || method === "HEAD";
  const serveDeclaredAsset = (reason) => {
    const path = findDeclaredAsset(workspace, subpath);
    if (!path) {return null;}
    const routes = { [normalizeRoute(subpath)]: assetRoute(path, workspace.get(path)) };
    const headers = { ...previewHeaders, "X-Spore-Preview-Fallback": reason };
    return serveRoute({ routes, subpath, method, previewHeaders: headers, box, mode: "worker-js" });
  };
  const serveDocument = (fallback, detail) => {
    const staticEntry = STATIC_ENTRY_CANDIDATES.find((candidate) => workspace.has(candidate)) || null;
    const fallbackMode = staticEntry ? "static-html" : workspace.has("README.md") ? "markdown-docs" : "directory";
    const fallbackEntry = staticEntry || (fallbackMode === "markdown-docs" ? "README.md" : null);
    const fallbackHeaders = {
      ...previewHeaders,
      "X-Spore-Preview-Mode": fallbackMode,
      "X-Spore-Preview-Fallback": fallback,
      "X-Spore-Preview-Reason": detail.replace(/[^\x20-\x7e]+/g, " ").slice(0, 240),
    };
    const routes = buildPreviewRoutes({
      workspace,
      mode: fallbackMode,
      entryPath: fallbackEntry,
      boxName: box,
      origin,
      owner,
      appBase,
    });
    return serveRoute({ routes, subpath, method, previewHeaders: fallbackHeaders, box, mode: fallbackMode });
  };
  const hasDocument = STATIC_ENTRY_CANDIDATES.some((candidate) => workspace.has(candidate)) || workspace.has("README.md");
  const isRoot = normalizeRoute(subpath) === "/";
  try {
    const target = { scope: scopeLabel, visitor: visitorKey, entryPath, isolateId };
    const worker = loader.get(isolateId, () => buildPreviewWorkerCode({
      codeKey: previewCodeKey(scopeLabel, entryPath, contentHash, hasObjects),
      readWorkspace: () => workspace,
      entryPath,
      prebuiltBucket,
      waitUntil,
      timing,
      readSecrets,
      startObjects: startObjects && ((state) => startObjects(target, state)),
      objects: hasObjects ? createObjects(target) : null,
    }));
    const entrypoint = worker.getEntrypoint();
    const headers = new Headers();
    const inbound = request?.headers;
    if (inbound) {
      const source = inbound instanceof Headers ? inbound : new Headers(inbound);
      source.forEach((value, name) => {
        if (["accept","accept-language","content-type","if-none-match","if-modified-since","range","user-agent","upgrade","connection","sec-websocket-protocol","sec-websocket-version","sec-websocket-key"].includes(name)) {
          headers.set(name, value);
        }
      });
    }
    for (const [name, value] of Object.entries(previewHeaders)) {headers.set(name, value);}

    let body;
    if (method !== "GET" && method !== "HEAD" && request && typeof request.arrayBuffer === "function") {
      body = await request.arrayBuffer();
    }

    let querySearch = "";
    try {
      if (request?.url) {querySearch = new URL(request.url).search || "";}
    } catch {
      querySearch = "";
    }
    const forwardMethod = method === "HEAD" ? "GET" : method;
    const forwarded = new Request(URL_SCHEME + PREVIEW_HOST + normalizeRoute(subpath) + querySearch, {
      method: forwardMethod,
      headers,
      body,
    });
    const response = await entrypoint.fetch(forwarded);
    if (timing?.stages.build !== undefined) {timing.mark("run");}
    if (response.status === 404 && isRead) {
      const asset = serveDeclaredAsset("worker-not-found");
      if (asset) {return asset;}
      if (isRoot && hasDocument) {
        await response.body?.cancel();
        return serveDocument("worker-not-found", "The Worker returned 404 for /");
      }
    }
    const output = mergePreviewHeaders(response, previewHeaders);
    if (method === "HEAD") {
      await output.body?.cancel();
      return new Response(null, { status: output.status, statusText: output.statusText, headers: output.headers });
    }
    if (!appBase || !isRead || !/^text\/html\b/i.test(output.headers.get("content-type") || "")) {return output;}
    for (const name of ["content-length", "etag"]) {output.headers.delete(name);}
    const inlineScript = cspAllowsInlineScript(output.headers.get("content-security-policy"));
    const rebased = method === "HEAD" || !output.body ? null : rebasePreviewHtml(await output.text(), appBase, { inlineScript });
    return new Response(rebased, { status: output.status, statusText: output.statusText, headers: output.headers });
  } catch (error) {
    const errMessage = String(error?.message || error);
    const missingBinding = isRead && MISSING_BINDING_ERROR.test(errMessage);
    if (missingBinding) {
      const asset = serveDeclaredAsset("worker-binding-missing");
      if (asset) {return asset;}
    }
    if (
      /no such module\s+"[^"]+"/i.test(errMessage) ||
      (missingBinding && hasDocument && isRoot) ||
      (isRead && isRoot && /Exported value's prototype chain does not end in Object|does not implement fetch/i.test(errMessage))
    ) {
      const reason = missingBinding
        ? "worker-binding-missing"
        : /Exported value's prototype chain does not end in Object|does not implement fetch/i.test(errMessage)
          ? "worker-no-fetch"
          : "worker-module-unresolved";
      return serveDocument(reason, errMessage);
    }
    return previewJson(previewHeaders, 502, {
      ok: false,
      box,
      mode: "worker-js",
      entryPath,
      isolateId,
      error: errMessage,
      zeroContainers: true,
    });
  }
}

function buildRouteWorkerSource(routes) {
  return [
    `const ROUTES = ${JSON.stringify(routes)};`,
    "",
    "function decodeBase64(value) {",
    "  const binary = atob(value);",
    "  const bytes = new Uint8Array(binary.length);",
    "  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);",
    "  return bytes;",
    "}",
    "",
    "function routeKey(pathname) {",
    '  const segments = String(pathname || "/").split("/").filter((part) => part.length > 0);',
    '  return "/" + segments.join("/");',
    "}",
    "",
    "export default {",
    "  async fetch(request) {",
    "    const url = new URL(request.url);",
    "    const key = routeKey(url.pathname);",
    "    const route = ROUTES[key];",
    "    if (!route) {",
    '      return new Response(JSON.stringify({ ok: false, error: "Not found in box preview.", path: key }), {',
    "        status: 404,",
    '        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },',
    "      });",
    "    }",
    "    const headers = new Headers(route.headers);",
    '    if (request.method === "HEAD") {',
    '      headers.set("content-length", String(atob(route.b64).length));',
    "      return new Response(null, { status: route.status, headers });",
    "    }",
    "    return new Response(decodeBase64(route.b64), { status: route.status, headers });",
    "  },",
    "};",
    "",
  ].join("\n");
}

function renderInlineMarkdown(line) {
  let out = escapeHtml(line);
  out = out.replace(/\`([^\`]+)\`/g, "<code>$1</code>");
  const boldRe = new RegExp(String.raw`\*\*([^*]+)\*\*`, "g");
  out = out.replace(boldRe, "<strong>$1</strong>");
  const linkRe = new RegExp(String.raw`\[([^\]]+)\]\((https?:` + SLASH + SLASH + String.raw`[^)\s]+)\)`, "g");
  out = out.replace(linkRe, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  return out;
}

function renderSimpleMarkdownHtml(markdown) {
  const lines = String(markdown || "").replaceAll("\r\n", "\n").split("\n");
  const html = [];
  let inCode = false;
  let codeLines = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      html.push("</ul>");
      inList = false;
    }
  };

  for (const raw of lines) {
    if (raw.trim().startsWith("```")) {
      closeList();
      if (inCode) {
        html.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(raw);
      continue;
    }
    const trimmed = raw.trim();
    if (!trimmed) {
      closeList();
      continue;
    }
    const heading = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      closeList();
      const level = heading[1].length;
      html.push(`<h${level} class="md-h${level}">${renderInlineMarkdown(heading[2])}</h${level}>`);
      continue;
    }
    const listItem = trimmed.match(/^[-*]\s+(.+)$/);
    if (listItem) {
      if (!inList) {
        html.push("<ul>");
        inList = true;
      }
      html.push(`<li>${renderInlineMarkdown(listItem[1])}</li>`);
      continue;
    }
    if (trimmed.startsWith("> ")) {
      closeList();
      html.push(`<blockquote>${renderInlineMarkdown(trimmed.slice(2))}</blockquote>`);
      continue;
    }
    closeList();
    html.push(`<p>${renderInlineMarkdown(trimmed)}</p>`);
  }
  if (inCode && codeLines.length) {
    html.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
  }
  closeList();
  return html.join("\n");
}

function findPrimaryDocsFile(workspace) {
  for (const candidate of ["README.md", "readme.md", "docs/index.md", "docs/README.md"]) {
    if (workspace.has(candidate)) {return candidate;}
  }
  return null;
}

const DOCS_VIEW_CSS = `
:root { color-scheme: dark; }
* { box-sizing: border-box; }
body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #070b08; color: #ecfdf2; overflow-x: hidden; line-height: 1.65; }
main { max-width: 840px; width: 100%; margin: 0 auto; padding: 36px 20px 64px; }
.badges { display: flex; gap: 8px; flex-wrap: wrap; margin: 12px 0 24px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.badge { border: 1px solid #1e3024; background: #0b120d; padding: 4px 8px; font-size: 11px; color: #84ff4e; }
.md-card { border: 1px solid #1e3024; background: #0b120d; border-radius: 10px; padding: 24px 28px; margin-bottom: 28px; }
.md-card h1, .md-h1 { font-size: 24px; margin: 0 0 12px; color: #ecfdf2; }
.md-card h2, .md-h2 { font-size: 17px; margin: 24px 0 8px; color: #ecfdf2; border-bottom: 1px solid #16241b; padding-bottom: 4px; }
.md-card h3, .md-h3 { font-size: 15px; margin: 18px 0 6px; color: #d7ffe4; }
.md-card p { color: #b7cdb9; font-size: 14px; margin: 0 0 12px; }
.md-card ul { margin: 0 0 14px; padding-left: 20px; color: #b7cdb9; font-size: 14px; }
.md-card li { margin: 4px 0; }
.md-card blockquote { margin: 12px 0; padding: 8px 14px; border-left: 3px solid #84ff4e; background: #0e1812; color: #d7ffe4; font-size: 13px; }
.md-card a { color: #84ff4e; text-decoration: underline; }
code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background: #122017; padding: 2px 5px; border-radius: 4px; font-size: 12px; color: #d7ffe4; overflow-wrap: anywhere; }
pre { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background: #070b08; border: 1px solid #1e3024; border-radius: 6px; padding: 12px; overflow-x: auto; max-width: 100%; font-size: 12px; color: #d7ffe4; }
pre code { background: transparent; padding: 0; }
.table-wrap { width: 100%; overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid #16241b; }
th { color: #9db8a4; font-weight: 500; }
td.n { text-align: right; color: #9db8a4; white-space: nowrap; }
.muted { color: #9db8a4; font-size: 13px; }
h2.sec { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; text-transform: uppercase; letter-spacing: .08em; color: #9db8a4; margin: 28px 0 8px; }
`;

function renderMarkdownDocsPreviewHtml({ boxName, workspace, entryPath, origin, owner }) {
  const box = String(boxName || "box");
  const base = trimOrigin(origin);
  const cloneUrl = owner ? base + gitClonePath(owner,box) : "";
  const rendered = renderSimpleMarkdownHtml(toText(workspace.get(entryPath)));
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>spore docs view · ${escapeHtml(box)}</title>
<style>${DOCS_VIEW_CSS}</style>
</head>
<body>
<main>
<div class="badges">
<span class="badge">view: ${escapeHtml(entryPath)}</span>
<span class="badge">mode: markdown-docs</span>
<span class="badge">zero containers</span>
</div>
<article class="md-card">${rendered}</article>
<p class="muted">Customized via <code>spore.json</code> (<code>"view": "${escapeHtml(entryPath)}"</code>).${cloneUrl ? ` Clone with <code>git clone ${escapeHtml(cloneUrl)}</code>.` : ""}</p>
</main>
</body>
</html>`;
}

function renderExternalViewPreviewHtml({ boxName, targetUrl }) {
  const box = String(boxName || "box");
  const safeUrl = escapeHtml(targetUrl);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>spore view · ${escapeHtml(box)}</title>
<style>${DOCS_VIEW_CSS}</style>
</head>
<body>
<main>
<div class="badges">
<span class="badge">view: external docs</span>
<span class="badge">mode: external-view</span>
</div>
<div class="md-card">
<h1 class="md-h1">${escapeHtml(box)}</h1>
<p>This Spore points its View page to <a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${safeUrl}</a> via <code>spore.json</code>.</p>
<p><a href="${safeUrl}" target="_blank" rel="noopener noreferrer">Open public docs ↗</a></p>
</div>
</main>
</body>
</html>`;
}

function renderDirectoryPreviewHtml({ boxName, workspace, origin, owner, appBase }) {
  const box = String(boxName || "box");
  const base = trimOrigin(origin);
  const cloneUrl = owner ? base + gitClonePath(owner,box) : "";
  const previewUrl = appBase ? base + basePath(appBase) + "/" : owner ? base + mountPath(owner,box) : "";
  if (workspace.size === 0 || isUntouchedBlankScaffold(workspace)) {
    const pushUrl = cloneUrl || `${base}/git/${encodeURIComponent(box)}.git`;
    const repoUrl = owner ? `${base}/${encodeURIComponent(owner)}/${encodeURIComponent(box)}` : base;
    return [
      "<!doctype html>",
      "<html lang=\"en\">",
      "<head>",
      "<meta charset=\"utf-8\" />",
      "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\" />",
      `<title>${escapeHtml(box)} · empty spore</title>`,
      "<style>",
      ":root{color-scheme:dark light;--bg:#0a0b0d;--card:#111317;--line:#22262e;--fg:#f4f4f5;--mut:#9ca3af;--acc:#22c55e;--code:#0d1117}",
      "@media(prefers-color-scheme:light){:root{--bg:#f8f9fa;--card:#ffffff;--line:#e5e7eb;--fg:#111827;--mut:#6b7280;--acc:#15803d;--code:#f3f4f6}}",
      "body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--fg);font:14px/1.6 system-ui,-apple-system,sans-serif}",
      "main{width:100%;max-width:640px;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:28px}",
      ".badge{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;border:1px solid var(--line);font:11px/1.2 ui-monospace,monospace;color:var(--mut);text-transform:uppercase;letter-spacing:.04em}",
      "h1{margin:14px 0 6px;font-size:20px;font-weight:600;letter-spacing:-.01em}",
      "p{margin:0 0 18px;color:var(--mut)}",
      "pre{margin:8px 0 16px;padding:12px 14px;border-radius:10px;background:var(--code);border:1px solid var(--line);font:12px/1.55 ui-monospace,monospace;overflow-x:auto}",
      "a{color:var(--acc);text-decoration:none;font-weight:500}",
      "a:hover{text-decoration:underline}",
      "</style>",
      "</head>",
      "<body>",
      "<main>",
      `<span class="badge">empty spore · nothing deployed yet</span> <span class="badge">${workspace.size} files</span>`,
      `<h1>${escapeHtml(box)} has no app yet</h1>`,
      "<p>This box workspace is empty. Push code via Git or add files in the repository to render a live preview here.</p>",
      "<div><strong>Push from local Git</strong></div>",
      `<pre>git remote add origin ${escapeHtml(pushUrl)}\ngit push -u origin main</pre>`,
      "<div><strong>Clone</strong></div>",
      `<pre>git clone ${escapeHtml(pushUrl)}</pre>`,
      `<p style="margin:0"><a href="${escapeHtml(repoUrl)}" target="_top">Open repository</a></p>`,
      "</main>",
      "</body>",
      "</html>",
    ].join("\n");
  }
  const files = [...workspace.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const docsFile = findPrimaryDocsFile(workspace);
  const docsBlock = docsFile
    ? `<article class="md-card">${renderSimpleMarkdownHtml(toText(workspace.get(docsFile)))}</article>`
    : "";
  const rows = files
    .map((path) => {
      const size = workspace.get(path).length;
      return `<tr><td><code>${escapeHtml(path)}</code></td><td class="n">${size} B</td><td class="n">${escapeHtml(
        contentTypeFor(path)
      )}</td></tr>`;
    })
    .join("");
  const body = files.length === 0 ? `<tr><td colspan="3" class="muted">This box workspace is empty.</td></tr>` : rows;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>spore preview · ${escapeHtml(box)}</title>
<style>${DOCS_VIEW_CSS}</style>
</head>
<body>
<main>
<h1 style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 20px; margin: 0 0 8px;">spore box preview · ${escapeHtml(box)}</h1>
<p class="muted">${docsFile ? `Showing <code>${escapeHtml(docsFile)}</code> as the View page (customize via <code>"view"</code> in <code>spore.json</code>).` : `This workspace has no <code>worker.js</code> and no <code>index.html</code>, so spore renders the box directory.`} Everything runs with zero Cloudflare Containers.</p>
<div class="badges">
<span class="badge">mode: directory</span>
${docsFile ? `<span class="badge">docs: ${escapeHtml(docsFile)}</span>` : ""}
<span class="badge">zero containers</span>
<span class="badge">${files.length} file${files.length === 1 ? "" : "s"}</span>
</div>
${docsBlock}
<h2 class="sec">workspace files</h2>
<div class="table-wrap"><table><thead><tr><th>path</th><th class="n">size</th><th class="n">type</th></tr></thead><tbody>${body}</tbody></table></div>
${cloneUrl ? `<h2>clone this box</h2>
<pre>git clone ${escapeHtml(cloneUrl)}</pre>` : ""}
<h2>deploy this preview yourself</h2>
<pre>${escapeHtml(CF_PREVIEW_CMD)}</pre>
<p>spore emits a typed <code>cloudflare.config.ts</code> for this box, so the same preview ships to your own Cloudflare account.</p>
${previewUrl ? `<h2>live preview url</h2>
<pre>${escapeHtml(previewUrl)}</pre>` : ""}
</main>
</body>
</html>
`;
}

function assetRoute(path, bytes) {
  const ctype = contentTypeFor(path);
  const isHtml = ctype.startsWith("text/html");
  const headers = isHtml
    ? {
        "content-type": ctype,
        "cache-control": "public, max-age=0, must-revalidate",
        "content-security-policy": PREVIEW_HTML_CSP,
      }
    : { "content-type": ctype, "cache-control": "no-store" };
  return {
    status: 200,
    headers,
    b64: toBase64(bytes),
  };
}

function htmlRoute(html) {
  return {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=0, must-revalidate",
      "content-security-policy": PREVIEW_HTML_CSP,
    },
    b64: toBase64(new TextEncoder().encode(html)),
  };
}

function jsonRoute(value) {
  return {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    b64: toBase64(new TextEncoder().encode(JSON.stringify(value))),
  };
}

function previewJson(previewHeaders, status, value) {
  const headers = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  for (const [name, headerValue] of Object.entries(previewHeaders)) {headers.set(name, headerValue);}
  return new Response(JSON.stringify(value), { status, headers });
}

function mergePreviewHeaders(response, previewHeaders) {
  const headers = new Headers(response.headers);
  for (const key of ["set-cookie","clear-site-data","service-worker-allowed"]) {headers.delete(key);}
  for (const [name, value] of Object.entries(previewHeaders)) {headers.set(name, value);}
  if (!headers.has("cache-control")) {headers.set("cache-control", "no-store");}
  const status = response.status;
  if (status === 101 && response.webSocket) {return new Response(null,{status,headers,webSocket:response.webSocket});}
  const hasBody = status !== 204 && status !== 304 && response.body !== null;
  return new Response(hasBody ? response.body : null, { status, statusText: response.statusText, headers });
}

function routeAliases(path) {
  const aliases = new Set(["/" + path]);
  if (path === "index.html" || path.endsWith("/index.html")) {
    const dir = path === "index.html" ? "" : path.slice(0, -"/index.html".length);
    aliases.add(dir ? "/" + dir : "/");
    aliases.add(dir ? "/" + dir + "/" : "/");
  }
  if (path.endsWith(".html")) {aliases.add("/" + path.slice(0, -".html".length));}
  return [...aliases];
}

function normalizeRoute(subpath) {
  const clean = normalizePath(subpath);
  return "/" + clean;
}

function normalizePath(path) {
  const segments = [];
  for (const raw of String(path === undefined || path === null ? "" : path).split("/")) {
    const segment = raw.trim();
    if (!segment || segment === "." || segment === "..") {continue;}
    segments.push(segment);
  }
  return segments.join("/");
}

export function normalizeWorkspace(fileMap) {
  const workspace = new Map();
  if (fileMap instanceof Map) {
    for (const [path, content] of fileMap) {
      const key = normalizePath(path);
      if (key) {workspace.set(key, toBytes(content));}
    }
    return workspace;
  }
  if (fileMap && typeof fileMap === "object") {
    for (const path of Object.keys(fileMap)) {
      const key = normalizePath(path);
      if (key) {workspace.set(key, toBytes(fileMap[path]));}
    }
  }
  return workspace;
}

function toBytes(value) {
  if (value instanceof Uint8Array) {return value;}
  if (value instanceof ArrayBuffer) {return new Uint8Array(value);}
  if (ArrayBuffer.isView(value)) {return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);}
  if (typeof value === "string") {return new TextEncoder().encode(value);}
  if (value === undefined || value === null) {return new Uint8Array(0);}
  return new TextEncoder().encode(String(value));
}

function toText(bytes) {
  return new TextDecoder().decode(bytes || new Uint8Array(0));
}

function toBase64(bytes) {
  let binary = "";
  const chunk = 0x80_00;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

function fromBase64(value) {
  const binary = atob(String(value || ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) {bytes[index] = binary.charCodeAt(index);}
  return bytes;
}

export function contentTypeFor(path) {
  const lower = String(path).toLowerCase();
  const dot = lower.lastIndexOf(".");
  const extension = dot >= 0 ? lower.slice(dot + 1) : "";
  return CONTENT_TYPES[extension] || "application/octet-stream";
}

function isModulePath(path) {
  const lower = String(path).toLowerCase();
  return MODULE_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

function trimOrigin(origin) {
  let value = String(origin === undefined || origin === null ? "" : origin).trim();
  while (value.endsWith(SLASH)) {value = value.slice(0, -1);}
  return value || DEFAULT_ORIGIN;
}

function previewWorkerName(boxName) {
  return `spore-preview-${slugify(boxName, 48)}`;
}

function slugify(value, max) {
  const out = [];
  let pendingDash = false;
  for (const character of String(value === undefined || value === null ? "" : value).toLowerCase()) {
    const isAlphaNumeric = (character >= "a" && character <= "z") || (character >= "0" && character <= "9");
    if (isAlphaNumeric) {
      out.push(character);
      pendingDash = false;
    } else if (!pendingDash && out.length > 0) {
      out.push("-");
      pendingDash = true;
    }
  }
  let slug = out.join("");
  while (slug.endsWith("-")) {slug = slug.slice(0, -1);}
  return slug.slice(0, max) || "box";
}

function escapeHtml(value) {
  return String(value === undefined || value === null ? "" : value)
    .split("&")
    .join("&amp;")
    .split("<")
    .join("&lt;")
    .split(">")
    .join("&gt;")
    .split('"')
    .join("&quot;")
    .split("'")
    .join("&#39;");
}
