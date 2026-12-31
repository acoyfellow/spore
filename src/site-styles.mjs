import { decode, runBuildTool, toWasm } from "./build-isolate.mjs";

export const LIGHTNING_WASM = "node_modules/lightningcss-wasm/lightningcss_node.wasm";
export const STYLE_TOOLS = "site/node_modules/tailwindcss.tools.json";
export const STYLE_FILES = [LIGHTNING_WASM, STYLE_TOOLS];
const SITE = "site/";
const ENTRY = "site/src/app.css";
const STYLE = /\.css$/;
const UNSCANNED = /(?:^|\/)(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$|\.(?:png|jpe?g|webp|gif|ico|avif|mp4|webm|mp3|wav|ogg|woff2?|ttf|otf|eot|pdf|zip|gz|wasm)$/i;
const BEFORE = /[\s"'`\0.}>]/;
const AFTER = /[\s"'`\0\]{=<\\]/;
const START = /[a-z\d@!*[-]/;
const STOP = /[\s"'`\0\\{}<>=;,$|)\]?~^]/;
const VARIABLE = /--[\w-]+/g;
const PROPERTY = /^\[[\w-]+:[^:]/;
const CLOSERS = { "[": "]", "(": ")", "{": "}" };
const COMPILER = String.raw`
import wasm from "./lightningcss.wasm";
import { Features, compile, init, transform } from "./tools.js";

const version = (major, minor = 0) => (major << 16) | (minor << 8);
const TAILWIND = {
  drafts: { customMedia: true },
  nonStandard: { deepSelectorCombinator: true },
  include: Features.Nesting | Features.MediaQueries,
  exclude: Features.LogicalProperties | Features.DirSelector | Features.LightDark,
  targets: { safari: version(16, 4), ios_saf: version(16, 4), firefox: version(128), chrome: version(111) },
  errorRecovery: true,
};
const BASELINE = { targets: { chrome: version(111), edge: version(111), firefox: version(114), safari: version(16, 4), ios_saf: version(16, 4) } };

async function compileStyles({ entry, stylesheets, candidates }) {
  const used = [entry];
  const loadStylesheet = async (id, base) => {
    const path = Object.hasOwn(stylesheets, id) ? id : decodeURIComponent(new URL(id, "https://build.internal/" + base + "/").pathname.slice(1));
    if (!Object.hasOwn(stylesheets, path)) {throw new Error('No such stylesheet "' + id + '"');}
    used.push(path);
    return { path, base: path.slice(0, path.lastIndexOf("/")), content: stylesheets[path] };
  };
  const loadModule = async (id) => {throw new Error('Tailwind plugins and configs are not supported: "' + id + '"');};
  const compiler = await compile(stylesheets[entry], { base: entry.slice(0, entry.lastIndexOf("/")), loadStylesheet, loadModule });
  if (compiler.root !== null || compiler.sources.length > 0) {throw new Error("@source is not supported");}
  await init(Promise.resolve(wasm));
  const minify = (code, options) => transform({ filename: "input.css", code, minify: true, ...options }).code;
  const first = minify(minify(new TextEncoder().encode(compiler.build(candidates)), TAILWIND), TAILWIND);
  const optimized = new TextDecoder().decode(first).replaceAll("@media not (", "@media not all and (");
  return { css: new TextDecoder().decode(minify(new TextEncoder().encode(optimized), BASELINE)) + "\n", used };
}

export default {
  async fetch(request) {
    try {
      return Response.json(await compileStyles(await request.json()));
    } catch (error) {
      return Response.json({ error: String(error?.message || error) });
    }
  },
};
`;

function skipBrackets(text, start) {
  const open = [];
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (/\s/.test(char)) {return -1;}
    if (char === "\\") {index += 1;} else if (CLOSERS[char]) {open.push(CLOSERS[char]);} else if (char === open.at(-1)) {open.pop();}
    if (open.length === 0) {return index + 1;}
  }
  return -1;
}

function findEnd(text, start) {
  let index = start;
  while (index < text.length && !STOP.test(text[index])) {
    index = text[index] === "[" || text[index] === "(" ? skipBrackets(text, index) : index + 1;
    if (index === -1) {return -1;}
  }
  return index;
}

export function findCandidates(source, path = "") {
  const text = path.endsWith(".svelte") ? source.replaceAll(/(?<=\s)class:/g, " ") : source;
  const found = new Set([...text.matchAll(VARIABLE)].map(([name]) => name));
  if (STYLE.test(path)) {return found;}
  for (let start = 0; start < text.length; start += 1) {
    if (!START.test(text[start]) || (start > 0 && !BEFORE.test(text[start - 1]))) {continue;}
    const end = findEnd(text, start);
    if (end <= start || (end < text.length && !AFTER.test(text[end]))) {continue;}
    const name = text.slice(start, text[end - 1] === ":" ? end - 1 : end);
    if (!name.startsWith("[") || PROPERTY.test(name) || name[skipBrackets(name, 0)] === ":") {found.add(name);}
  }
  return found;
}

function readStyleTools(workspace, tools) {
  const pinned = JSON.parse(decode(tools.get(STYLE_TOOLS)));
  const { packages = {} } = JSON.parse(decode(workspace.get("site/package-lock.json") || "{}"));
  const stale = Object.entries(pinned.integrity).find(([path, integrity]) => packages[path]?.integrity !== integrity);
  if (stale) {throw new Error(`The pinned style tools do not match ${stale[0]} in site/package-lock.json`);}
  return pinned;
}

export async function compileSiteStyles({ workspace, tools, loader, run = runBuildTool }) {
  if (!workspace.has(ENTRY)) {throw new Error(`This workspace has no ${ENTRY}`);}
  const { script, stylesheets: packaged } = readStyleTools(workspace, tools);
  const candidates = new Set();
  const local = {};
  for (const [path, value] of workspace) {
    if (!path.startsWith(SITE) || UNSCANNED.test(path)) {continue;}
    const text = decode(value);
    if (STYLE.test(path)) {local[path] = text;}
    for (const name of findCandidates(text, path)) {candidates.add(name);}
  }
  const { css, used } = await run({
    loader,
    name: "styles",
    main: COMPILER,
    modules: { "tools.js": script, "lightningcss.wasm": toWasm(tools.get(LIGHTNING_WASM)) },
    input: { entry: ENTRY, stylesheets: { ...local, ...packaged }, candidates: [...candidates] },
  });
  if (typeof css !== "string" || !Array.isArray(used)) {throw new Error("The style compiler returned an invalid result");}
  const ignored = Object.keys(local).find((path) => path.startsWith("site/src/") && !used.includes(path));
  if (ignored) {throw new Error(`${ignored} is not imported by ${ENTRY}`);}
  const relative = /url\(\s*["']?(?!\/|#|data:|https?:)([^"')]+)/.exec(css);
  if (relative) {throw new Error(`Relative stylesheet URLs are not supported: ${relative[1]}`);}
  return css;
}
