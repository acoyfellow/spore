import { parse } from "es-module-lexer/js";
import { transform } from "sucrase";
import { createPackageResolver } from "./preview-packages.mjs";

export const PREVIEW_COMPILER_VERSION = "module-graph-9";

const SOURCE_EXT = /\.(js|mjs|ts|mts|tsx|jsx)$/i;
const TYPED_EXT = /\.(ts|mts|tsx|jsx)$/i;
const DECLARATION_EXT = /\.d\.(ts|mts|cts)$/i;
const TEXT_EXT = /\.(txt|html|sql)$/i;
const DATA_EXT = /\.bin$/i;
const WASM_EXT = /\.wasm$/i;
const MODULE_TYPES = new Set(["ESModule", "Text", "Data", "CompiledWasm"]);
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

function globToRegExp(glob) {
  const source = String(glob)
    .replace(/[.+^${}()|[\]\\]/g, String.raw`\$&`)
    .replace(/\*\*\/|\*\*|\*|\?/g, (token) => ({ "**/": "(?:.*/)?", "**": ".*", "*": "[^/]*", "?": "[^/]" })[token]);
  return new RegExp(`^${source}$`);
}

export function compilePreviewRules(rules) {
  if (!Array.isArray(rules)) {return [];}
  return rules.slice(0, 32).flatMap((rule) => {
    const globs = Array.isArray(rule?.globs) ? rule.globs.filter((glob) => typeof glob === "string" && glob.length <= 200) : [];
    if (!MODULE_TYPES.has(rule?.type) || globs.length === 0) {return [];}
    return [{ type: rule.type, patterns: globs.slice(0, 32).map(globToRegExp) }];
  });
}

function moduleType(rules, path) {
  const rule = rules.find(({ patterns }) => patterns.some((pattern) => pattern.test(path)));
  if (rule) {return rule.type;}
  if (SOURCE_EXT.test(path)) {return "ESModule";}
  if (TEXT_EXT.test(path)) {return "Text";}
  if (DATA_EXT.test(path)) {return "Data";}
  return WASM_EXT.test(path) ? "CompiledWasm" : "";
}

const IMPORT_META_FIELD = /^\.(url|dirname|filename)\b/;

function importMetaValue(root, path, field) {
  const file = `${root}/${path}`;
  if (field === "dirname") {return file.slice(0, file.lastIndexOf("/"));}
  return field === "url" ? new URL(`file://${file.split("/").map(encodeURIComponent).join("/")}`).href : file;
}

function hookDynamicImport({ files, generated, root }, path, code, { importStart, dynamicStart }) {
  const url = generated.isData(path) ? "data:," : importMetaValue(root, path, "url");
  return { text: `globalThis.__sporeImport(${JSON.stringify({ key: previewModuleKey(files, path), url })}, (target, options) => import(target, options), `, start: importStart, end: dynamicStart + 1 };
}

async function resolveTarget({ files, packages, aliases, generated }, path, specifier, isPath) {
  if (aliases.has(specifier)) {return aliases.get(specifier);}
  if (generated && /^data:/i.test(specifier)) {
    const added = await generated.add(new URL(specifier).href);
    if (added.error) {throw new Error(added.error);}
    files.set(added.key, generated.files.get(added.key));
    return added.key;
  }
  if (generated?.isData(path)) {
    if (isPath) {throw new Error(`A data: module cannot import "${specifier}"`);}
    return "";
  }
  return isPath ? resolvePreviewImport(files, path, specifier) : packages.resolve(path, specifier);
}

async function linkSource(context, path, code) {
  const { files, packages, generated, root } = context;
  const [imports] = parse(code);
  const deps = [];
  let computed = false;
  let out = "";
  let cursor = 0;
  for (const entry of imports) {
    if (entry.type === "import-meta") {
      const field = root ? IMPORT_META_FIELD.exec(code.slice(entry.end, entry.end + 12)) : null;
      if (field) {
        const value = generated?.has(path) && field[1] === "url" ? generated.urlOf(path) : importMetaValue(root, path, field[1]);
        out += `${code.slice(cursor, entry.start)}${JSON.stringify(value)}`;
        cursor = entry.end + field[0].length;
      }
      continue;
    }
    const raw = code.slice(entry.start, entry.end);
    const isComputed = typeof entry.specifier !== "string" || (raw.startsWith("`") && raw.includes("${"));
    if (isComputed || (generated && entry.type === "dynamic" && /^(?:data|file):|^\.{0,2}\/.*[?#]/i.test(entry.specifier))) {
      computed = true;
      if (generated && entry.phase === null && !path.split("/").includes("node_modules")) {
        const hook = hookDynamicImport(context, path, code, entry);
        out += `${code.slice(cursor, hook.start)}${hook.text}`;
        cursor = hook.end;
      }
      continue;
    }
    const { specifier } = entry;
    if (context.isExternal(specifier)) {continue;}
    const isPath = /^\.{0,2}\//.test(specifier) || specifier === "." || specifier === "..";
    const target = await resolveTarget(context, path, specifier, isPath);
    if (!target) {
      const reason = packages.unresolved.get(specifier);
      if (reason && !/^["'`]/.test(raw) && !files.has(specifier)) {
        throw new Error(`No such module "${specifier}" imported by ${path}: ${reason}`);
      }
      continue;
    }
    deps.push(target);
    const quote = /^["'`]/.test(raw) ? raw[0] : "";
    const next = relativePath(path, previewModuleKey(files, target));
    out += `${code.slice(cursor, entry.start)}${quote}${next}${quote}`;
    cursor = entry.end;
    if (entry.attributesStart >= 0 && /\.json$/i.test(target)) {
      out += entry.type === "dynamic" ? ")" : code[entry.end];
      cursor = entry.importEnd;
    }
  }
  return { code: out + code.slice(cursor), deps, computed };
}

async function loadPreviewModule(context, path) {
  const bytes = context.files.get(path);
  const type = moduleType(context.rules, path);
  if (type === "ESModule") {
    let code;
    try {
      code = compilePreviewSource(path, decode(bytes));
      parse(code);
    } catch (error) {
      throw new Error(`Cannot compile ${path}: ${error?.message || error}`, { cause: error });
    }
    const linked = await linkSource(context, path, code);
    const value = /\.js$/i.test(path) ? linked.code : { js: linked.code };
    return { value, deps: linked.deps, computed: linked.computed };
  }
  const plain = (value) => ({ value, deps: [], computed: false });
  if (type === "Text") {return plain({ text: decode(bytes) });}
  if (type === "Data") {return plain({ data: toArrayBuffer(bytes) });}
  if (type === "CompiledWasm") {return plain({ wasm: toArrayBuffer(bytes) });}
  if (/\.json$/i.test(path)) {
    try {
      return plain({ json: JSON.parse(decode(bytes)) });
    } catch (error) {
      throw new Error(`Cannot parse ${path}: ${error?.message || error}`, { cause: error });
    }
  }
  return null;
}

export async function buildPreviewModuleGraph(workspace, entryPath, { rules, fetchPackage, limits, prebuilt = new Map(), aliases = new Map(), root = "", generated = null, includeComputed = true, isExternal = () => false } = {}) {
  const files = new Map([...prebuilt, ...workspace, ...(generated?.files || [])]);
  const context = { files, aliases, root, generated, isExternal, rules: compilePreviewRules(rules), packages: createPackageResolver({ files, fetchPackage, limits }) };
  const modules = {};
  const sources = new Map();
  const entries = [...(generated?.files.keys() || [])];
  const seen = new Set([entryPath, ...entries]);
  const queue = [{ path: entryPath, optional: false }, ...entries.map((path) => ({ path, optional: true }))];
  let computed = false;
  let widened = false;
  for (let index = 0; index < queue.length || (computed && !widened); index += 1) {
    if (index === queue.length) {
      widened = true;
      for (const candidate of workspace.keys()) {
        if (seen.has(candidate) || !SOURCE_EXT.test(candidate) || DECLARATION_EXT.test(candidate)) {continue;}
        seen.add(candidate);
        queue.push({ path: candidate, optional: true });
      }
      if (index === queue.length) {break;}
    }
    const { path, optional } = queue[index];
    let loaded = null;
    try {
      loaded = await loadPreviewModule(context, path);
    } catch (error) {
      if (!optional) {throw error;}
      if (generated?.has(path)) {generated.fail(path, String(error?.message || error));}
    }
    if (!loaded) {continue;}
    modules[previewModuleKey(files, path)] = loaded.value;
    sources.set(path, files.get(path));
    for (const dep of loaded.deps) {
      if (seen.has(dep)) {continue;}
      seen.add(dep);
      queue.push({ path: dep, optional });
    }
    computed ||= includeComputed && loaded.computed && workspace.has(path);
  }
  const keys = Object.fromEntries([...sources.keys()].map((path) => [path, previewModuleKey(files, path)]));
  return { mainModule: keys[entryPath], modules, sources, keys };
}
