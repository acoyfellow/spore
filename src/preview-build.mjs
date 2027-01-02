import { parse } from "es-module-lexer/js";
import { readWranglerConfig } from "./box-preview.mjs";
import { computeSiteBuildImprint } from "./deploy-cas.mjs";
import { hashSettings } from "./deploy-settings.mjs";
import { findStaleTestFiles, hashSources, loadPrebuiltFiles, readSiteSourcesHash, sha256Hex } from "./preview-prebuilt.mjs";
import { buildPreviewModuleGraph } from "./preview-modules.mjs";
import { BUNDLE_FILES, bundleSite } from "./site-bundle.mjs";
import { STYLE_FILES, compileSiteStyles } from "./site-styles.mjs";

export const BUILD_RECEIPT_SCHEMA = "spore.build-receipt.v1";
export const WORKER_FOLDER = "worker";
export const ASSETS_FOLDER = "assets";
const ENTRY = `${WORKER_FOLDER}/spore-entry.mjs`;
const IMPRINT_MODULE = "vendor/build-imprint.mjs";
const SITE_SSR = "vendor/site-ssr.mjs";
const COMMIT = /^[0-9a-f]{40}$/;
const COMMIT_PROBLEM = "Name the full Git commit to build: ?build&commit=<40 hex digits>";
const SITE_FILES = new Set(["site/index.html", "site/package.json", "site/vite.config.ts", "site/vite.ssr.config.ts"]);
export const RENDERER_TARGET = "site-ssr";
const SOURCE_WORKERS = new Map([
  [RENDERER_TARGET, {
    folder: "workers/site-ssr",
    aliases: new Map([["../../vendor/site-ssr.mjs", "site/src/entry-server.ts"], ["cloudterm", "site/src/ssr-cloudterm-stub.ts"]]),
  }],
]);
export const SITE_TARGET = "site";
const SITE_SCRIPT = "spore-site";
const SITE_PUBLIC = "site/public/";
const SITE_DIST = "site/dist/";
const encoder = new TextEncoder();
const toBytes = (value) => (typeof value === "string" ? encoder.encode(value) : new Uint8Array(value));
const isSiteFile = (path) => path.startsWith("site/src/") || path.startsWith("site/public/") || SITE_FILES.has(path);
export const hashSiteSources = (workspace) => computeSiteBuildImprint(new Map([...workspace].filter(([path]) => isSiteFile(path))));

function toModule(value) {
  if (typeof value === "string") {return { type: "ESModule", bytes: encoder.encode(value) };}
  if (value.js !== undefined) {return { type: "ESModule", bytes: encoder.encode(value.js) };}
  if (value.json !== undefined) {return { type: "ESModule", bytes: encoder.encode(`export default ${JSON.stringify(value.json)};\n`) };}
  if (value.text !== undefined) {return { type: "Text", bytes: encoder.encode(value.text) };}
  return value.wasm ? { type: "CompiledWasm", bytes: toBytes(value.wasm) } : { type: "Data", bytes: toBytes(value.data) };
}

function findMissingImport(files) {
  for (const [path, { type, bytes }] of files) {
    if (type !== "ESModule") {continue;}
    const [imports] = parse(new TextDecoder().decode(bytes));
    for (const { type: kind, specifier } of imports) {
      if (kind === "dynamic" || kind === "import-meta" || /^(?:node|cloudflare):/.test(specifier)) {continue;}
      const target = new URL(specifier, `https://build.internal/${path}`).pathname.slice(1);
      if (!/^\.{1,2}\//.test(specifier) || !files.has(decodeURIComponent(target))) {return `No such module "${specifier}" imported by ${path.slice(WORKER_FOLDER.length + 1)}`;}
    }
  }
  return "";
}

export function findUnresolvedImport({ modules }) {
  return findMissingImport(new Map(Object.entries(modules).map(([path, value]) => [`${WORKER_FOLDER}/${path}`, toModule(value)])));
}

async function createImprint({ workspace, config, prebuilt, assetRoot, commit, isSource }) {
  const site = await hashSiteSources(workspace);
  if (!isSource && site.sourceImprintSha !== readSiteSourcesHash(workspace)) {throw new Error(`${assetRoot || "The site"} was built from different source files. Rebuild it and update the pinned copy`);}
  const hash = async (path) => (prebuilt.has(path) ? sha256Hex(prebuilt.get(path)) : "");
  return {
    schema: "spore.build-imprint.v1",
    gitSha: commit,
    sourceImprintSha: site.sourceImprintSha,
    fileCount: site.fileCount,
    ssrSha256: isSource ? "" : await hash(SITE_SSR),
    distIndexSha256: await hash(`${assetRoot}index.html`),
    settings: await hashSettings(config),
    builtAt: "",
  };
}

const readAssetRoot = (config) => (config?.assets?.directory ? `${config.assets.directory.replace(/^\.\/|\/+$/g, "")}/` : "");

export async function selectSiteLoader({ workspace, config, site, loader }) {
  if (site === "source") {return loader;}
  if (site !== undefined && site !== null) {throw new Error("site can only be \"source\"");}
  const pinned = readSiteSourcesHash(workspace);
  if (!loader || !pinned || readAssetRoot(config) !== SITE_DIST) {return null;}
  const isCurrent = pinned === (await hashSiteSources(workspace)).sourceImprintSha && !(await findStaleTestFiles(workspace)).includes(SITE_SSR);
  return isCurrent ? null : loader;
}

export function readBuildTarget(workspace, name) {
  const target = SOURCE_WORKERS.get(name);
  const text = target && workspace.get(`${target.folder}/wrangler.jsonc`);
  if (!text) {throw new Error(`No such Worker to build: ${name}. Known: ${[SITE_TARGET, ...SOURCE_WORKERS.keys()].join(", ")}`);}
  const config = readWranglerConfig(new Map([["wrangler.jsonc", text]]));
  return { config: { ...config, main: `${target.folder}/${String(config?.main || "").replace(/^\.\//, "")}` }, aliases: target.aliases };
}

export async function buildDeployment({ workspace, config, bucket, commit, pinned = null, aliases = null, site = null }) {
  if (!COMMIT.test(String(commit))) {throw new Error(COMMIT_PROBLEM);}
  const main = String(config?.main || "").replace(/^\.\//, "");
  if (!workspace.has(main)) {throw new Error("wrangler.jsonc has no main file in this workspace");}
  const stale = await findStaleTestFiles(workspace);
  if (!aliases && !site && stale.length > 0) {throw new Error(`${stale.join(", ")} was built from different source files. Rebuild it and update the pinned copy`);}
  const prebuilt = new Map(pinned || await loadPrebuiltFiles(workspace, bucket, { tests: true }));
  const assetRoot = readAssetRoot(config);
  if (site) {
    if (assetRoot !== SITE_DIST) {throw new Error(`Only a Worker that serves ${SITE_DIST} can build its site from source`);}
    for (const path of prebuilt.keys()) {
      if (path.startsWith(assetRoot)) {prebuilt.delete(path);}
    }
    for (const [path, bytes] of site) {prebuilt.set(`${assetRoot}${path}`, bytes);}
  }
  const files = new Map();
  if (!aliases && prebuilt.has(IMPRINT_MODULE)) {
    const imprint = await createImprint({ workspace, config, prebuilt, assetRoot, commit, isSource: Boolean(site) });
    prebuilt.set(IMPRINT_MODULE, encoder.encode(`export const BUILD_IMPRINT = Object.freeze(${JSON.stringify(imprint, null, 2)});\n`));
    if (assetRoot) {files.set(`${ASSETS_FOLDER}/imprint.json`, { type: "Asset", bytes: encoder.encode(`${JSON.stringify(imprint, null, 2)}\n`) });}
  }
  const graph = await buildPreviewModuleGraph(workspace, main, { rules: config.rules, prebuilt, ...(aliases ? { aliases, includeComputed: false } : {}) });
  const used = stale.filter((path) => graph.sources.has(path));
  if (used.length > 0) {throw new Error(`${used.join(", ")} was built from different source files. Rebuild it and update the pinned copy`);}
  for (const [path, value] of Object.entries(graph.modules)) {files.set(`${WORKER_FOLDER}/${path}`, toModule(value));}
  const target = JSON.stringify(`./${graph.mainModule}`);
  files.set(ENTRY, { type: "ESModule", bytes: encoder.encode(`export * from ${target};\nexport { default } from ${target};\n`) });
  const missing = findMissingImport(files);
  if (missing) {throw new Error(missing);}
  if (assetRoot) {
    for (const [path, bytes] of [...prebuilt, ...workspace]) {
      if (path.startsWith(assetRoot)) {files.set(`${ASSETS_FOLDER}/${path.slice(assetRoot.length)}`, { type: "Asset", bytes: toBytes(bytes) });}
    }
  }
  const built = await summarizeBuild({ files, commit, script: String(config.name || ""), main: ENTRY });
  if (assetRoot) {built.summary.site = site ? "source" : "pinned";}
  return built;
}

export async function compileSite({ workspace, bucket, loader, bundle = bundleSite, compileStyles = compileSiteStyles }) {
  const css = await compileStyles({ workspace, tools: await loadPrebuiltFiles(workspace, bucket, { tools: STYLE_FILES }), loader });
  const style = `assets/index-${(await sha256Hex(encoder.encode(css))).slice(0, 8)}.css`;
  const built = await bundle({ workspace, tools: await loadPrebuiltFiles(workspace, bucket, { tools: BUNDLE_FILES }), styles: [style], loader });
  const shared = [...workspace].filter(([path]) => path.startsWith(SITE_PUBLIC)).map(([path, bytes]) => [path.slice(SITE_PUBLIC.length), bytes]);
  return new Map([...shared, [style, css], ...built].map(([path, bytes]) => [path, toBytes(bytes)]));
}

export async function buildSite({ workspace, bucket, commit, loader, ...steps }) {
  if (!COMMIT.test(String(commit))) {throw new Error(COMMIT_PROBLEM);}
  const site = await compileSite({ workspace, bucket, loader, ...steps });
  const files = new Map([...site].map(([path, bytes]) => [`${ASSETS_FOLDER}/${path}`, { type: "Asset", bytes }]));
  return summarizeBuild({ files, commit, script: SITE_SCRIPT, main: "" });
}

async function summarizeBuild({ files, commit, script, main }) {
  const { sources, sourcesSha256 } = await hashSources(new Map([...files].map(([path, { bytes }]) => [path, bytes])));
  const index = sources.split("\n").filter(Boolean).map((line) => {
    const path = line.slice(66);
    const { type, bytes } = files.get(path);
    return { path, type, bytes: bytes.byteLength, sha256: line.slice(0, 64) };
  });
  const summary = {
    ok: true,
    commit,
    script,
    main,
    modules: index.filter(({ type }) => type !== "Asset").length,
    assets: index.filter(({ type }) => type === "Asset").length,
    bytes: index.reduce((sum, { bytes }) => sum + bytes, 0),
    outputSha256: sourcesSha256,
  };
  return { summary, index, files };
}

export function streamDeployment({ signed, index, files }) {
  const parts = [encoder.encode(`${JSON.stringify({ ...signed, index })}\n`), ...index.map(({ path }) => files.get(path).bytes)].values();
  return new ReadableStream({
    pull(controller) {
      const { done, value } = parts.next();
      if (done) {
        controller.close();
      } else {
        controller.enqueue(value);
      }
    },
  });
}
