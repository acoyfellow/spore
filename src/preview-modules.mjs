import { parse } from "es-module-lexer/js";
import { transform } from "sucrase";

export const PREVIEW_COMPILER_VERSION = "module-graph-1";

const SOURCE_EXT = /\.(js|mjs|ts|mts|tsx|jsx)$/i;
const TYPED_EXT = /\.(ts|mts|tsx|jsx)$/i;
const DECLARATION_EXT = /\.d\.(ts|mts|cts)$/i;
const TEXT_EXT = /\.(txt|html|sql)$/i;
const DATA_EXT = /\.bin$/i;
const WASM_EXT = /\.wasm$/i;
const RESOLVE_EXTENSIONS = [".ts", ".tsx", ".mts", ".js", ".mjs", ".jsx", ".json"];
const JS_TO_TYPED = { ".js": [".ts", ".tsx"], ".mjs": [".mts"], ".jsx": [".tsx"] };

function decode(bytes) {
  return typeof bytes === "string" ? bytes : new TextDecoder().decode(bytes || new Uint8Array(0));
}

function toArrayBuffer(bytes) {
  const view = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength);
}

function joinPath(importer, specifier) {
  const parts = specifier.startsWith("/") ? [] : importer.split("/").slice(0, -1);
  for (const part of specifier.split("/")) {
    if (!part || part === ".") {continue;}
    if (part === "..") {
      if (parts.length === 0) {return "";}
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  return parts.join("/");
}

function relativePath(importer, target) {
  const from = importer.split("/").slice(0, -1);
  const to = target.split("/");
  let shared = 0;
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) {shared += 1;}
  const up = from.length - shared;
  return `${up === 0 ? "./" : "../".repeat(up)}${to.slice(shared).join("/")}`;
}

export function resolvePreviewImport(workspace, importer, specifier) {
  const spec = String(specifier || "");
  if (!/^\.{0,2}\//.test(spec) && spec !== "." && spec !== "..") {return "";}
  const path = joinPath(importer, spec.replace(/\?.*$/, ""));
  if (path && workspace.has(path)) {return path;}
  const ext = /\.(?:js|mjs|jsx)$/i.exec(path)?.[0]?.toLowerCase() || "";
  const base = ext ? path.slice(0, -ext.length) : path;
  const candidates = [
    ...(JS_TO_TYPED[ext] || []).map((next) => `${base}${next}`),
    ...(path ? RESOLVE_EXTENSIONS.map((next) => `${path}${next}`) : []),
    ...RESOLVE_EXTENSIONS.map((next) => (path ? `${path}/index${next}` : `index${next}`)),
  ];
  return candidates.find((candidate) => workspace.has(candidate)) || "";
}

export function previewModuleKey(workspace, path) {
  if (!TYPED_EXT.test(path)) {return path;}
  const key = path.replace(TYPED_EXT, ".js");
  return workspace.has(key) ? `${path}.js` : key;
}

export function compilePreviewSource(path, text) {
  if (!TYPED_EXT.test(path)) {return text;}
  const lower = path.toLowerCase();
  const transforms = [];
  if (!lower.endsWith(".jsx")) {transforms.push("typescript");}
  if (lower.endsWith("x")) {transforms.push("jsx");}
  return transform(text, {
    transforms,
    disableESTransforms: true,
    jsxRuntime: "automatic",
    production: true,
  }).code;
}

function linkSource(workspace, path, code) {
  const [imports] = parse(code);
  const deps = [];
  let computed = false;
  let out = "";
  let cursor = 0;
  for (const entry of imports) {
    if (entry.type === "import-meta") {continue;}
    const raw = code.slice(entry.start, entry.end);
    if (typeof entry.specifier !== "string" || (raw.startsWith("`") && raw.includes("${"))) {
      computed = true;
      continue;
    }
    const target = resolvePreviewImport(workspace, path, entry.specifier);
    if (!target) {continue;}
    deps.push(target);
    const quote = /^["'`]/.test(raw) ? raw[0] : "";
    const next = relativePath(path, previewModuleKey(workspace, target));
    out += `${code.slice(cursor, entry.start)}${quote}${next}${quote}`;
    cursor = entry.end;
  }
  return { code: out + code.slice(cursor), deps, computed };
}

function loadPreviewModule(workspace, path) {
  const bytes = workspace.get(path);
  if (SOURCE_EXT.test(path)) {
    try {
      const linked = linkSource(workspace, path, compilePreviewSource(path, decode(bytes)));
      const value = /\.js$/i.test(path) ? linked.code : { js: linked.code };
      return { value, deps: linked.deps, computed: linked.computed };
    } catch (error) {
      throw new Error(`Cannot compile ${path}: ${error?.message || error}`, { cause: error });
    }
  }
  if (/\.json$/i.test(path)) {
    try {
      return { value: { json: JSON.parse(decode(bytes)) }, deps: [], computed: false };
    } catch (error) {
      throw new Error(`Cannot parse ${path}: ${error?.message || error}`, { cause: error });
    }
  }
  if (TEXT_EXT.test(path)) {return { value: { text: decode(bytes) }, deps: [], computed: false };}
  if (DATA_EXT.test(path)) {return { value: { data: toArrayBuffer(bytes) }, deps: [], computed: false };}
  if (WASM_EXT.test(path)) {return { value: { wasm: toArrayBuffer(bytes) }, deps: [], computed: false };}
  return null;
}

export function buildPreviewModuleGraph(workspace, entryPath) {
  const modules = {};
  const seen = new Set([entryPath]);
  const queue = [{ path: entryPath, optional: false }];
  let widened = false;
  for (let index = 0; index < queue.length; index += 1) {
    const { path, optional } = queue[index];
    let loaded = null;
    try {
      loaded = loadPreviewModule(workspace, path);
    } catch (error) {
      if (!optional) {throw error;}
    }
    if (!loaded) {continue;}
    modules[previewModuleKey(workspace, path)] = loaded.value;
    for (const dep of loaded.deps) {
      if (seen.has(dep)) {continue;}
      seen.add(dep);
      queue.push({ path: dep, optional });
    }
    if (loaded.computed && !widened) {
      widened = true;
      for (const candidate of workspace.keys()) {
        if (seen.has(candidate) || !SOURCE_EXT.test(candidate) || DECLARATION_EXT.test(candidate)) {continue;}
        seen.add(candidate);
        queue.push({ path: candidate, optional: true });
      }
    }
  }
  return { mainModule: previewModuleKey(workspace, entryPath), modules };
}
