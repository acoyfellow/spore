import { sha256Hex } from "./preview-prebuilt.mjs";

const BASE = "__spore_test__";
const REPO_URL = "file:///repo/";
const DATA_FOLDER = "__spore_generated__";
const DATA_URL = /^data:([^,]*),([^#]*)/s;
const JS_TYPE = /^(?:text|application)\/javascript$/i;
const SOURCE_EXT = /\.(?:mjs|js|jsx|ts|mts|tsx)$/i;
const encoder = new TextEncoder();

export const MAX_IMPORT_ROUNDS = 8;
export const TEST_IMPORT_PATHS = { hook: `${BASE}/imports.mjs`, table: `${BASE}/generated.mjs` };

export const TEST_IMPORTS_SOURCE = String.raw`import { createHash } from "node:crypto";
import { generated, modules } from "./generated.mjs";
const REPO_URL = "file:///repo/";
const MAX_BYTES = 8 * 1024 * 1024;
const needs = new Map();
let size = 0;
let started = false;

function relative(from, to) {
  return "../".repeat(from.split("/").length - 1) + to;
}

function findModule(url) {
  const isRepoFile = url.href.startsWith(REPO_URL);
  if (url.protocol === "file:" && !isRepoFile) {throw new Error("Importing files written during a test is not supported in Spore: " + url.href);}
  if (isRepoFile && !url.search && !url.hash) {
    const name = decodeURIComponent(url.pathname.slice(new URL(REPO_URL).pathname.length));
    if (!Object.hasOwn(modules, name)) {throw Object.assign(new Error("Cannot find module '" + url.href + "'"), { code: "ERR_MODULE_NOT_FOUND" });}
    return modules[name];
  }
  const id = createHash("sha256").update(url.href).digest("hex");
  if (Object.hasOwn(generated, id)) {
    if (generated[id].error) {throw new SyntaxError(generated[id].error);}
    return generated[id].key;
  }
  if (!started) {throw new Error("Spore can only import generated code inside a test, not while the test file loads");}
  if (!needs.has(id)) {
    size += url.href.length;
    if (size > MAX_BYTES) {throw new Error("The test imports too much generated code");}
    needs.set(id, url.href);
  }
  throw new Error("Spore compiles this generated module and runs the file again");
}

globalThis.__sporeImport = async (from, load, target, options) => {
  const specifier = String(target);
  const isPath = /^\.{0,2}\//.test(specifier);
  if (!/^(?:data|file):/i.test(specifier) && !specifier.startsWith("/") && !(isPath && /[?#]/.test(specifier))) {return load(specifier, options);}
  const key = findModule(new URL(specifier, from.url));
  if (options !== undefined) {throw new Error("Import options are not supported for " + specifier.slice(0, 80));}
  return load("./" + relative(from.key, key));
};

export const start = () => {started = true;};
export const listNeeds = () => [...needs.values()];
`;

function decodeDataUrl(href) {
  const [, type = "", body = ""] = DATA_URL.exec(href) || [];
  const [mime, ...parameters] = type.split(";").map((part) => part.trim());
  if (!JS_TYPE.test(mime)) {throw new Error(`Only JavaScript data: URLs can be imported in Spore tests, not "${mime.slice(0, 80)}"`);}
  const text = decodeURIComponent(body);
  return parameters.some((part) => part.toLowerCase() === "base64") ? Uint8Array.from(atob(text), (char) => char.charCodeAt(0)) : encoder.encode(text);
}

export function createGeneratedModules(repo) {
  const files = new Map();
  const urls = new Map();
  const requests = new Map();
  const locate = async (href) => {
    const id = await sha256Hex(encoder.encode(href));
    if (/^data:/i.test(href)) {return { id, key: `${DATA_FOLDER}/${id}.mjs`, read: () => decodeDataUrl(href) };}
    const name = href.startsWith(REPO_URL) ? decodeURIComponent(new URL(href).pathname.slice(new URL(REPO_URL).pathname.length)) : "";
    const read = () => {
      if (!repo.has(name) || !SOURCE_EXT.test(name)) {throw new Error(`Cannot find module '${href.slice(0, 300)}'`);}
      return repo.get(name);
    };
    return { id, key: name.replace(SOURCE_EXT, (extension) => `.${id.slice(0, 16)}${extension}`), read };
  };
  const add = async (href) => {
    const { id, key, read } = await locate(href);
    if (!requests.has(id)) {
      requests.set(id, { key });
      try {
        files.set(key, read());
        urls.set(key, href);
      } catch (error) {
        requests.set(id, { error: String(error?.message || error) });
      }
    }
    return requests.get(id);
  };
  const fail = (path, message) => {
    files.delete(path);
    for (const request of requests.values()) {
      if (request.key === path) {request.error = message.slice(0, 1000);}
    }
  };
  return {
    files,
    add,
    fail,
    rejectBrokenSource(message, keys) {
      const [, reason, location] = /Uncaught SyntaxError: ([^\n]*)\n\s+at (\S+?):\d/.exec(message) || [];
      const path = [...files.keys()].find((name) => keys[name] === location);
      if (path) {fail(path, reason);}
      return Boolean(path);
    },
    has: (path) => urls.has(path),
    isData: (path) => urls.has(path) && path.startsWith(`${DATA_FOLDER}/`),
    urlOf: (path) => urls.get(path),
    tableSource(modules) {
      const table = Object.fromEntries([...requests].map(([id, request]) => [id, request.error ? request : { key: modules[request.key] }]));
      return `export const generated = ${JSON.stringify(table)};\nexport const modules = ${JSON.stringify(modules)};\n`;
    },
  };
}
