import { BUCKET_RUNTIME } from "./preview-bucket.mjs";
import { PREVIEW_OBJECTS_ENV } from "./preview-objects.mjs";

const PREVIEW_MAIN = "__spore_preview__/main.js";
const PREVIEW_RUNTIME = String.raw`${BUCKET_RUNTIME}
export function createPreviewAssets(files, notFound) {
  const find = (pathname) => {
    const clean = pathname.replace(/\/+$/, "");
    const path = [pathname, clean + ".html", clean + "/index.html"].find((candidate) => files.has(candidate));
    if (path) {return [files.get(path), 200];}
    if (notFound === "single-page-application" && files.has("/index.html")) {return [files.get("/index.html"), 200];}
    if (notFound === "404-page" && files.has("/404.html")) {return [files.get("/404.html"), 404];}
    return null;
  };
  return {
    async fetch(input, init) {
      const request = new Request(input, init);
      if (request.method !== "GET" && request.method !== "HEAD") {return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });}
      let { pathname } = new URL(request.url);
      try {
        pathname = decodeURIComponent(pathname);
      } catch {}
      const found = find(pathname);
      if (!found) {return new Response(null, { status: 404 });}
      const [[body, type], status] = found;
      const headers = { "content-type": type, "cache-control": "public, max-age=0, must-revalidate" };
      return new Response(request.method === "HEAD" ? null : body, { status, headers });
    },
  };
}

export function createPreviewNamespace(objects, className) {
  const makeId = (name, visible) => ({
    name: visible ? name : undefined,
    key: name,
    toString: () => [...new TextEncoder().encode(name)].map((byte) => byte.toString(16).padStart(2, "0")).join(""),
    equals: (other) => other?.key === name,
  });
  const fetchObject = async (id, request) => {
    if ((request.headers.get("upgrade") || "").toLowerCase() !== "websocket") {return objects.objectFetch(className, id.key, request);}
    const headers = new Headers(request.headers);
    headers.set("x-spore-preview-ticket", await objects.objectTicket(className, id.key));
    return objects.fetch(new Request(request, { headers }));
  };
  const get = (id) => new Proxy({}, {
    get(_target, property) {
      if (property === "id") {return id;}
      if (property === "name") {return id.name;}
      if (typeof property !== "string" || property === "then") {return undefined;}
      if (property === "fetch") {return (input, init) => fetchObject(id, new Request(input, init));}
      return (...args) => objects.objectCall(className, id.key, property, args);
    },
  });
  return {
    idFromName: (name) => makeId(String(name), true),
    newUniqueId: () => makeId("unique:" + crypto.randomUUID(), false),
    idFromString(hex) {
      if (!/^(?:[0-9a-f]{2})+$/.test(hex)) {throw new TypeError("Invalid Durable Object ID");}
      return makeId(new TextDecoder().decode(Uint8Array.from(hex.match(/../g), (pair) => parseInt(pair, 16))), false);
    },
    get,
    getByName: (name) => get(makeId(String(name), true)),
  };
}

export function createEnvExtender({ assets, objects, buckets = [], internal }) {
  return (env) => {
    const { [internal]: stub, ...rest } = env || {};
    if (assets) {rest[assets.binding] = assets.value;}
    if (stub) {
      for (const { binding, className } of objects) {rest[binding] = createPreviewNamespace(stub, className);}
      for (const { binding, bucket, seeds } of buckets) {rest[binding] = createPreviewBucket(stub, bucket, seeds);}
    }
    return rest;
  };
}

export function wrapPreviewWorker(worker, extend) {
  if (typeof worker === "function") {
    return class extends worker {
      constructor(ctx, env) {
        super(ctx, extend(env));
      }
    };
  }
  if (typeof worker?.fetch !== "function") {return worker;}
  return { fetch: (request, env, ctx) => worker.fetch(request, extend(env), ctx) };
}
`;
const MAX_ASSET_BYTES = 16 * 1024 * 1024;
const MAX_ASSET_FILES = 1000;

function toBuffer(content) {
  const view = typeof content === "string" ? new TextEncoder().encode(content) : content;
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength);
}

export function readAssetConfig(config) {
  const { binding, directory, not_found_handling: notFound } = config?.assets || {};
  if (typeof binding !== "string" || !/^[A-Za-z_$][\w$]*$/.test(binding) || typeof directory !== "string") {return null;}
  const parts = directory.split("/").filter((part) => part && part !== ".");
  if (parts.includes("..")) {return null;}
  return { binding, root: parts.length > 0 ? `${parts.join("/")}/` : "", notFound: String(notFound || "none") };
}

export function listAssetPaths(paths, assets) {
  return assets ? [...paths].filter((path) => path.startsWith(assets.root) && !path.split("/").some((part) => part.startsWith(".") || part === "node_modules")) : [];
}

function embedAssets(modules, files, assets, contentTypeFor) {
  const paths = listAssetPaths(files.keys(), assets);
  const imports = [];
  const entries = [];
  let total = 0;
  for (const [index, path] of paths.entries()) {
    const data = toBuffer(files.get(path));
    total += data.byteLength;
    if (total > MAX_ASSET_BYTES || index >= MAX_ASSET_FILES) {throw new Error(`No such module "${assets.root}": the preview assets are too large`);}
    modules[`__spore_preview__/asset-${index}.bin`] = { data };
    imports.push(`import a${index} from "./asset-${index}.bin";`);
    entries.push(`[${JSON.stringify(`/${path.slice(assets.root.length)}`)}, [a${index}, ${JSON.stringify(contentTypeFor(path))}]]`);
  }
  const value = `{ binding: ${JSON.stringify(assets?.binding)}, value: createPreviewAssets(new Map([${entries.join(", ")}]), ${JSON.stringify(assets?.notFound)}) }`;
  return { imports, value: entries.length > 0 ? value : "null" };
}

export function attachPreviewBindings(graph, files, { assets = null, objects = [], buckets = [] }, contentTypeFor) {
  const modules = { ...graph.modules };
  const embedded = embedAssets(modules, files, assets, contentTypeFor);
  if (embedded.imports.length === 0 && objects.length === 0 && buckets.length === 0) {return graph;}
  const main = JSON.stringify(`../${graph.mainModule}`);
  const classes = [...new Set(objects.map(({ className }) => className))];
  modules["__spore_preview__/runtime.js"] = PREVIEW_RUNTIME;
  modules[PREVIEW_MAIN] = [
    'import { createEnvExtender, createPreviewAssets, wrapPreviewWorker } from "./runtime.js";',
    `import * as user from ${main};`,
    `export * from ${main};`,
    ...embedded.imports,
    `const extend = createEnvExtender({ assets: ${embedded.value}, objects: ${JSON.stringify(objects)}, buckets: ${JSON.stringify(buckets)}, internal: ${JSON.stringify(PREVIEW_OBJECTS_ENV)} });`,
    ...classes.map((name, index) => `const c${index} = wrapPreviewWorker(user[${JSON.stringify(name)}], extend);
export { c${index} as ${name} };`),
    "export default wrapPreviewWorker(user.default, extend);",
  ].join("\n");
  return { mainModule: PREVIEW_MAIN, modules };
}
