import { parse } from "es-module-lexer/js";
import { buildPreviewModuleGraph } from "./preview-modules.mjs";
import { resolvePackageExport } from "./preview-packages.mjs";

export const ESBUILD_WASM = "node_modules/esbuild-wasm/esbuild.wasm";
export const ESBUILD_API = "node_modules/esbuild-wasm/esm/browser.min.js";
export const EFFECT_SOURCES = "site/node_modules/effect.sources.json";
const ENTRY = "site/src/main.ts";
const PAGE = "site/index.html";
const SCRIPT_TAG = '<script type="module" src="/src/main.ts"></script>\n';
const EFFECT = /^effect(?:\/|$)/;
const CPU_LIMIT_MS = 15_000;
const TIMEOUT_MS = 25_000;
const OUTPUT_PATH = /^assets\/[\w.-]+\.js$/;
const BUNDLER = String.raw`
import wasm from "./esbuild.wasm";
import { build, initialize } from "./esbuild.js";

function createFiles({ files, external }) {
  return {
    name: "spore-files",
    setup(plugin) {
      plugin.onResolve({ filter: /.*/ }, ({ path, importer, kind }) => {
        if (kind === "entry-point") {return { path, namespace: "spore" };}
        if (Object.hasOwn(external, path)) {return { path: external[path], external: true };}
        if (!/^\.{1,2}\//.test(path)) {return { errors: [{ text: 'No such module "' + path + '" imported by ' + importer }] };}
        const target = decodeURIComponent(new URL(path, "https://build.internal/" + importer).pathname.slice(1));
        return { path: target, namespace: "spore", sideEffects: target.startsWith("effect/") ? false : undefined };
      });
      plugin.onLoad({ filter: /.*/, namespace: "spore" }, ({ path }) => {
        if (path.endsWith(".css")) {return { contents: "", loader: "js" };}
        if (!Object.hasOwn(files, path)) {return { errors: [{ text: "No such module " + path }] };}
        return { contents: files[path], loader: path.endsWith(".json") ? "json" : "js" };
      });
    },
  };
}

async function bundle(request) {
  const input = await request.json();
  await initialize({ wasmModule: wasm, worker: false });
  const result = await build({
    entryPoints: input.entries,
    bundle: true,
    splitting: true,
    format: "esm",
    minify: true,
    legalComments: "none",
    target: "es2022",
    outdir: "/out",
    entryNames: "assets/[name]-[hash]",
    chunkNames: "assets/[name]-[hash]",
    write: false,
    metafile: true,
    logLevel: "silent",
    plugins: [createFiles(input)],
  });
  const strip = (path) => path.replace(/^\/?out\//, "");
  return {
    files: Object.fromEntries(result.outputFiles.map(({ path, text }) => [strip(path), text])),
    chunks: Object.fromEntries(Object.entries(result.metafile.outputs).map(([path, { entryPoint, imports }]) => [strip(path), {
      entry: entryPoint ? entryPoint.replace(/^spore:/, "") : "",
      imports: imports.filter(({ kind }) => kind === "import-statement").map((item) => (item.external ? "assets/" + item.path.slice(2) : strip(item.path))),
    }])),
  };
}

export default {
  async fetch(request) {
    try {
      return Response.json(await bundle(request));
    } catch (error) {
      return Response.json({ error: String(error?.errors?.[0]?.text || error?.message || error) });
    }
  },
};
`;

const decode = (value) => (typeof value === "string" ? value : new TextDecoder().decode(value));
const toBuffer = (bytes) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

export async function runBundler({ loader, tools, input, compatibilityDate = "2026-11-01", timeoutMs = TIMEOUT_MS }) {
  const worker = loader.get(`spore-bundle-${crypto.randomUUID()}`, () => ({
    compatibilityDate,
    mainModule: "bundler.js",
    modules: { "bundler.js": BUNDLER, "esbuild.js": decode(tools.get(ESBUILD_API)), "esbuild.wasm": { wasm: toBuffer(tools.get(ESBUILD_WASM)) } },
    env: {},
    globalOutbound: null,
    limits: { cpuMs: CPU_LIMIT_MS },
  }));
  let timer;
  const expired = new Promise((_resolve, reject) => {timer = setTimeout(() => reject(new Error(`The bundler did not finish within ${timeoutMs} ms`)), timeoutMs);});
  try {
    const output = await Promise.race([worker.getEntrypoint().fetch("https://build.internal/", { method: "POST", body: JSON.stringify(input) }).then((response) => response.json()), expired]);
    if (output?.error) {throw new Error(output.error);}
    const paths = Object.keys(output?.files || {});
    if (paths.length === 0 || !paths.every((path) => OUTPUT_PATH.test(path) && output.chunks[path])) {throw new Error("The bundler returned an invalid result");}
    return output;
  } finally {
    clearTimeout(timer);
  }
}

const readSiteLock = (workspace) => JSON.parse(decode(workspace.get("site/package-lock.json") || "{}"));

function readEffectSources(workspace, tools) {
  const sources = JSON.parse(decode(tools.get(EFFECT_SOURCES)));
  if (!sources.integrity || sources.integrity !== readSiteLock(workspace).packages?.["node_modules/effect"]?.integrity) {throw new Error("The pinned effect sources are not the version in site/package-lock.json");}
  return sources;
}

function withSiteLock(workspace) {
  const lock = readSiteLock(workspace);
  const packages = Object.fromEntries(Object.entries(lock.packages || {}).filter(([path]) => path).map(([path, entry]) => [`site/${path}`, entry]));
  return new Map([...workspace, ["package-lock.json", JSON.stringify({ packages })]]);
}

function readImportedNames(statement) {
  const named = /^(?:import|export)\s*\{([^}]*)\}\s*from\b/.exec(statement);
  return named ? named[1].split(",").map((part) => part.trim().split(/\s+as\s+/)[0]).filter(Boolean) : ["*"];
}

export function findEffectImports(modules) {
  const used = new Map();
  for (const value of Object.values(modules)) {
    const code = typeof value === "string" ? value : value.js;
    if (code === undefined) {continue;}
    const [imports] = parse(code);
    for (const entry of imports) {
      if (typeof entry.specifier !== "string" || !EFFECT.test(entry.specifier)) {continue;}
      const names = used.get(entry.specifier) || new Set();
      for (const name of entry.type === "dynamic" ? ["*"] : readImportedNames(code.slice(entry.importStart, entry.importEnd))) {names.add(name);}
      used.set(entry.specifier, names);
    }
  }
  return used;
}

function findNamespaces(source) {
  const locals = new Map([...source.matchAll(/^import \* as ([\w$]+) from "\.\/([^"]+)";$/gm)].map(([, name, file]) => [name, file]));
  const exported = [...source.matchAll(/^export \{([^}]*)\};$/gm)].flatMap(([, list]) => list.split(",").map((part) => part.trim().split(/\s+as\s+/)));
  return new Map(exported.filter(([local]) => locals.has(local)).map(([local, name = local]) => [name, locals.get(local)]));
}

export function createEffectEntry({ manifest, modules }, specifier, names) {
  const subpath = `.${specifier.slice("effect".length)}`;
  const target = String(resolvePackageExport(manifest, subpath) || "").replace(/^\.\//, "");
  const source = modules[target];
  if (source === undefined) {throw new Error(`No such module "${specifier}" in the pinned effect sources`);}
  if (names.has("*")) {return `export * from "./effect/${target}";\n`;}
  const folder = target.slice(0, target.lastIndexOf("/") + 1);
  const members = findNamespaces(source);
  return [...names].sort((a, b) => (a < b ? -1 : 1)).map((name) => (members.has(name) ? `export * as ${name} from "./effect/${folder}${members.get(name)}";\n` : `export { ${name} } from "./effect/${target}";\n`)).join("");
}

function selectReachable(modules, entries) {
  const files = { ...entries };
  const queue = Object.keys(entries);
  for (const path of queue) {
    const [imports] = parse(files[path]);
    for (const { specifier } of imports) {
      if (typeof specifier !== "string" || !/^\.{1,2}\//.test(specifier)) {continue;}
      const target = new URL(specifier, `https://build.internal/${path}`).pathname.slice(1);
      const source = modules[target.slice("effect/".length)];
      if (Object.hasOwn(files, target) || source === undefined) {continue;}
      files[target] = source;
      queue.push(target);
    }
  }
  return files;
}

async function bundleEffect({ sources, used, bundler }) {
  const specifiers = [...used.keys()].sort((a, b) => (a < b ? -1 : 1));
  const nameOf = (specifier) => specifier.replace(/\W+/g, "-");
  const entries = Object.fromEntries(specifiers.map((specifier) => [`${nameOf(specifier)}.js`, createEffectEntry(sources, specifier, used.get(specifier))]));
  const output = await bundler({ files: selectReachable(sources.modules, entries), external: {}, entries: Object.fromEntries(Object.keys(entries).map((path) => [path.slice(0, -3), path])) });
  const paths = new Map(Object.entries(output.chunks).filter(([, { entry }]) => entry).map(([path, { entry }]) => [entry, path]));
  return { ...output, external: Object.fromEntries(specifiers.map((specifier) => [specifier, `./${paths.get(`${nameOf(specifier)}.js`).slice("assets/".length)}`])) };
}

function findPreloads(chunks, entry) {
  const found = new Set([entry]);
  for (const path of found) {
    for (const next of chunks[path]?.imports || []) {found.add(next);}
  }
  found.delete(entry);
  return [...found];
}

export function createPage(html, { entry, preloads, styles }) {
  if (html.split(SCRIPT_TAG).length !== 2 || !html.includes("</head>")) {throw new Error(`${PAGE} must load /src/main.ts with one module script`);}
  const tags = [
    `<script type="module" crossorigin src="/${entry}"></script>`,
    ...preloads.map((path) => `<link rel="modulepreload" crossorigin href="/${path}">`),
    ...styles.map((path) => `<link rel="stylesheet" crossorigin href="/${path}">`),
  ];
  return html.replace(SCRIPT_TAG, () => "").replace("</head>", () => `${tags.map((tag) => `  ${tag}\n`).join("")}</head>`);
}

export async function bundleSite({ workspace, tools, styles, loader, fetchPackage, run = runBundler }) {
  if (!workspace.has(ENTRY) || !workspace.has(PAGE)) {throw new Error(`This workspace has no ${ENTRY} and ${PAGE}`);}
  const bundler = (input) => run({ loader, tools, input });
  const graph = await buildPreviewModuleGraph(withSiteLock(workspace), ENTRY, { fetchPackage, includeComputed: false, isExternal: (specifier) => EFFECT.test(specifier) });
  const used = findEffectImports(graph.modules);
  const effect = used.size > 0 ? await bundleEffect({ sources: readEffectSources(workspace, tools), used, bundler }) : { files: {}, chunks: {}, external: {} };
  const files = Object.fromEntries(Object.entries(graph.modules).map(([path, value]) => [path, typeof value === "string" ? value : value.js ?? value.text ?? JSON.stringify(value.json)]));
  const site = await bundler({ files, external: effect.external, entries: { index: graph.mainModule } });
  const chunks = { ...effect.chunks, ...site.chunks };
  const entry = Object.keys(site.chunks).find((path) => site.chunks[path].entry === graph.mainModule);
  if (!entry) {throw new Error("The bundler returned no entry file");}
  const page = createPage(decode(workspace.get(PAGE)), { entry, preloads: findPreloads(chunks, entry), styles });
  return new Map([...Object.entries({ ...effect.files, ...site.files }), ["index.html", page]]);
}
