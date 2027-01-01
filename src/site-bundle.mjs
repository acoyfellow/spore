import { parse } from "es-module-lexer/js";
import { decode, runBuildTool, toWasm } from "./build-isolate.mjs";
import { buildPreviewModuleGraph } from "./preview-modules.mjs";
import { resolvePackageExport } from "./preview-packages.mjs";

export const ESBUILD_WASM = "node_modules/esbuild-wasm/esbuild.wasm";
export const ESBUILD_API = "node_modules/esbuild-wasm/esm/browser.min.js";
export const EFFECT_SOURCES = "site/node_modules/effect.sources.json";
export const BUNDLE_FILES = [ESBUILD_WASM, ESBUILD_API, EFFECT_SOURCES];
const ENTRY = "site/src/main.ts";
const PAGE = "site/index.html";
const SCRIPT_TAG = '<script type="module" src="/src/main.ts"></script>\n';
const EFFECT = /^effect(?:\/|$)/;
const NAMED = /^(import|export)\s*\{([^}]*)\}\s*from\b/;
const NAMESPACE = /^import\s*\*\s*as\s+([\w$]+)\s+from\b/;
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
        if (Object.hasOwn(external, path)) {return { path: external[path], external: true, sideEffects: false };}
        if (path.startsWith("/") && Object.hasOwn(files, path)) {return { path, namespace: "spore", sideEffects: false };}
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

export async function runBundler({ loader, tools, input, run = runBuildTool }) {
  const output = await run({ loader, name: "bundle", main: BUNDLER, modules: { "esbuild.js": decode(tools.get(ESBUILD_API)), "esbuild.wasm": toWasm(tools.get(ESBUILD_WASM)) }, input });
  const paths = Object.keys(output?.files || {});
  if (paths.length === 0 || !paths.every((path) => OUTPUT_PATH.test(path) && output.chunks[path])) {throw new Error("The bundler returned an invalid result");}
  return output;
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

function findNamespaces(source) {
  const locals = new Map([...source.matchAll(/^import \* as ([\w$]+) from "\.\/([^"]+)";$/gm)].map(([, name, file]) => [name, file]));
  const exported = [...source.matchAll(/^export \{([^}]*)\};$/gm)].flatMap(([, list]) => list.split(",").map((part) => part.trim().split(/\s+as\s+/)));
  return new Map(exported.filter(([local]) => locals.has(local)).map(([local, name = local]) => [name, locals.get(local)]));
}

function findMembers(code, local) {
  const names = new Set();
  const uses = code.matchAll(new RegExp(String.raw`(?<![\w$]|(?<!\.\.)\.)${local.replaceAll("$", String.raw`\$`)}(?![\w$])(?:\s*\.\s*([A-Za-z_$][\w$]*))?`, "g"));
  for (const [, name = "*"] of uses) {names.add(name);}
  return names;
}

function findTarget({ manifest, modules }, specifier) {
  const target = String(resolvePackageExport(manifest, `.${specifier.slice("effect".length)}`) || "").replace(/^\.\//, "");
  if (modules[target] === undefined) {throw new Error(`No such module "${specifier}" in the pinned effect sources`);}
  return target;
}

function linkStatement(sources, specifier, statement, body) {
  const target = findTarget(sources, specifier);
  const from = (path) => JSON.stringify(`/effect/${path}`);
  const named = NAMED.exec(statement);
  if (!named) {
    const local = NAMESPACE.exec(statement)?.[1];
    return { code: statement.replace(/(["'])effect(?:\/[^"']*)?\1/, () => from(target)), uses: [[target, local ? findMembers(body, local) : ["*"]]] };
  }
  const folder = target.slice(0, target.lastIndexOf("/") + 1);
  const members = findNamespaces(sources.modules[target]);
  const lines = [];
  const uses = [];
  for (const part of named[2].split(",").map((text) => text.trim()).filter(Boolean)) {
    const [name, local = name] = part.split(/\s+as\s+/);
    const path = members.has(name) ? `${folder}${members.get(name)}` : target;
    lines.push(`${named[1]} ${members.has(name) ? `* as ${local}` : `{ ${part} }`} from ${from(path)}`);
    uses.push([path, members.has(name) ? (named[1] === "import" ? findMembers(body, local) : ["*"]) : [name]]);
  }
  return { code: lines.join("; "), uses };
}

export function linkEffect(code, used, readSources) {
  const [imports] = parse(code);
  const found = imports.filter(({ specifier }) => typeof specifier === "string" && EFFECT.test(specifier)).toReversed();
  const body = found.reduce((text, { importStart, importEnd }) => text.slice(0, importStart) + text.slice(importEnd), code);
  let linked = code;
  for (const { specifier, importStart, importEnd } of found) {
    const { code: statement, uses } = linkStatement(readSources(), specifier, code.slice(importStart, importEnd), body);
    linked = linked.slice(0, importStart) + statement + linked.slice(importEnd);
    for (const [path, names] of uses) {used.set(path, new Set([used.get(path) || [], names].flatMap((list) => Array.from(list))));}
  }
  return linked;
}

export function listExports(modules, path, seen = new Set()) {
  if (seen.has(path) || modules[path] === undefined) {return [];}
  seen.add(path);
  const [, exported] = parse(modules[path]);
  const nested = [...modules[path].matchAll(/^export \* from "(\.[^"]+)";?$/gm)].flatMap(([, specifier]) => listExports(modules, new URL(specifier, `https://build.internal/${path}`).pathname.slice(1), seen));
  return [...new Set([...exported.map(({ name }) => name).filter(Boolean), ...nested.filter((name) => name !== "default")])];
}

export function groupEffect({ modules, groups }) {
  const entries = {};
  const links = {};
  const taken = new Set();
  for (const [group, used] of Object.entries(groups)) {
    const lines = [];
    for (const path of [...used.keys()].sort((a, b) => (a < b ? -1 : 1))) {
      const wanted = used.get(path);
      const names = listExports(modules, path).filter((name) => (wanted.has(name) || (wanted.has("*") && name !== "default")) && !taken.has(`${path} ${name}`)).sort((a, b) => (a < b ? -1 : 1));
      const aliases = names.map((name) => [name, `e${taken.add(`${path} ${name}`).size}`]);
      links[`/effect/${path}`] ??= "";
      if (aliases.length === 0) {continue;}
      lines.push(`export { ${aliases.map(([name, alias]) => `${name} as ${alias}`).join(", ")} } from "./effect/${path}";\n`);
      links[`/effect/${path}`] += `export { ${aliases.map(([name, alias]) => `${alias} as ${name}`).join(", ")} } from "${group}";\n`;
    }
    if (lines.length > 0) {entries[`${group}.js`] = lines.join("");}
  }
  return { entries, links };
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

function findFirstLoad(modules, entry) {
  const found = new Set([entry]);
  for (const path of found) {
    const code = typeof modules[path] === "string" ? modules[path] : modules[path]?.js;
    if (code === undefined) {continue;}
    for (const { type, specifier } of parse(code)[0]) {
      if (type !== "dynamic" && typeof specifier === "string" && /^\.{1,2}\//.test(specifier)) {found.add(decodeURIComponent(new URL(specifier, `https://build.internal/${path}`).pathname.slice(1)));}
    }
  }
  return found;
}

async function bundleEffect({ modules, groups, bundler }) {
  const { entries, links } = groupEffect({ modules, groups });
  const output = await bundler({ files: selectReachable(modules, entries), external: {}, entries: Object.fromEntries(Object.keys(entries).map((path) => [path.slice(0, -3), path])) });
  return { ...output, links, external: Object.fromEntries(Object.entries(output.chunks).filter(([, { entry }]) => entry).map(([path, { entry }]) => [entry.slice(0, -3), `./${path.slice("assets/".length)}`])) };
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
  const firstLoad = findFirstLoad(graph.modules, graph.mainModule);
  const groups = { "effect": new Map(), "effect-lazy": new Map() };
  let sources;
  const readSources = () => (sources ??= readEffectSources(workspace, tools));
  const files = Object.fromEntries(Object.entries(graph.modules).map(([path, value]) => {
    const code = typeof value === "string" ? value : value.js;
    return [path, code === undefined ? value.text ?? JSON.stringify(value.json) : linkEffect(code, groups[firstLoad.has(path) ? "effect" : "effect-lazy"], readSources)];
  }));
  const effect = sources ? await bundleEffect({ modules: sources.modules, groups, bundler }) : { files: {}, chunks: {}, external: {}, links: {} };
  const site = await bundler({ files: { ...files, ...effect.links }, external: effect.external, entries: { index: graph.mainModule } });
  const chunks = { ...effect.chunks, ...site.chunks };
  const entry = Object.keys(site.chunks).find((path) => site.chunks[path].entry === graph.mainModule);
  if (!entry) {throw new Error("The bundler returned no entry file");}
  const page = createPage(decode(workspace.get(PAGE)), { entry, preloads: findPreloads(chunks, entry), styles });
  return new Map([...Object.entries({ ...effect.files, ...site.files }), ["index.html", page]]);
}
