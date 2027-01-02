import { parse } from "es-module-lexer/js";
import { fetchGitHubPackage, parseGitHubPackage } from "./preview-git-package.mjs";

const REGISTRY_HOST = "registry.npmjs.org";
const CONDITIONS = new Set(["workerd", "worker", "browser", "import", "module", "default"]);
const KEPT_FILE = /\.(?:js|mjs|json|wasm)$/i;
const BLOCK = 512;
export const PACKAGE_LIMITS = Object.freeze({
  packages: 64,
  tarballBytes: 4 * 1024 * 1024,
  scannedBytes: 32 * 1024 * 1024,
  keptBytes: 8 * 1024 * 1024,
  timeoutMs: 15_000,
});

function decode(bytes) {
  return new TextDecoder().decode(bytes);
}

function readField(header, start, length) {
  const text = decode(header.subarray(start, start + length));
  const end = text.indexOf("\0");
  return end === -1 ? text : text.slice(0, end);
}

function createByteReader(stream) {
  const reader = stream.getReader();
  let chunk = new Uint8Array(0);
  let offset = 0;
  const consume = async (size, onBytes) => {
    let left = size;
    while (left > 0) {
      if (offset === chunk.byteLength) {
        const next = await reader.read();
        if (next.done) {return false;}
        chunk = next.value;
        offset = 0;
        continue;
      }
      const take = Math.min(left, chunk.byteLength - offset);
      onBytes?.(chunk.subarray(offset, offset + take), size - left);
      offset += take;
      left -= take;
    }
    return true;
  };
  return {
    async read(size) {
      const out = new Uint8Array(size);
      return (await consume(size, (bytes, at) => out.set(bytes, at))) ? out : null;
    },
    skip: (size) => consume(size),
    cancel: () => reader.cancel().catch(() => {}),
  };
}

function readPaxPath(bytes) {
  let at = 0;
  let path = "";
  while (at < bytes.length) {
    const space = bytes.indexOf(32, at);
    const size = space === -1 ? 0 : Number(decode(bytes.subarray(at, space)));
    if (!Number.isInteger(size) || size <= 0) {break;}
    const record = decode(bytes.subarray(space + 1, at + size - 1));
    if (record.startsWith("path=")) {path = record.slice(5);}
    at += size;
  }
  return path;
}

function packageRelativePath(name) {
  const parts = String(name).split("/").slice(1);
  if (parts.length === 0 || parts.some((part) => !part || part === "." || part === "..")) {return "";}
  return parts.join("/");
}

export async function unpackPackageTarball(tarball, limits = PACKAGE_LIMITS) {
  const reader = createByteReader(new Blob([tarball]).stream().pipeThrough(new DecompressionStream("gzip")));
  const files = new Map();
  let scanned = 0;
  let kept = 0;
  let nextName = "";
  try {
    while (true) {
      const header = await reader.read(BLOCK);
      if (!header || header.every((byte) => byte === 0)) {return { files, bytes: kept };}
      const size = Number.parseInt(readField(header, 124, 12).trim() || "0", 8);
      if (!Number.isSafeInteger(size) || size < 0) {throw new Error("package archive is malformed");}
      const padding = (BLOCK - (size % BLOCK)) % BLOCK;
      scanned += BLOCK + size + padding;
      if (scanned > limits.scannedBytes) {throw new Error("package archive is too large");}
      const type = String.fromCharCode(header[156]);
      const prefix = readField(header, 257, 5) === "ustar" ? readField(header, 345, 155) : "";
      const name = nextName || [prefix, readField(header, 0, 100)].filter(Boolean).join("/");
      const isMeta = type === "x" || type === "L";
      const path = type === "0" || type === "\0" ? packageRelativePath(name) : "";
      if (!isMeta && !(path && KEPT_FILE.test(path))) {
        if (!(await reader.skip(size + padding))) {throw new Error("package archive is truncated");}
        if (type !== "g") {nextName = "";}
        continue;
      }
      kept += isMeta ? 0 : size;
      if (kept > limits.keptBytes || (isMeta && size > 65_536)) {throw new Error("package archive is too large");}
      const body = await reader.read(size);
      if (!body || !(await reader.skip(padding))) {throw new Error("package archive is truncated");}
      if (isMeta) {
        nextName = type === "x" ? readPaxPath(body) || nextName : readField(body, 0, body.length);
      } else {
        files.set(path, body);
        nextName = "";
      }
    }
  } finally {
    await reader.cancel();
  }
}

function pickTarget(value) {
  if (typeof value === "string") {return value;}
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = pickTarget(item);
      if (found) {return found;}
    }
    return "";
  }
  if (!value || typeof value !== "object") {return "";}
  for (const [condition, target] of Object.entries(value)) {
    if (!CONDITIONS.has(condition)) {continue;}
    if (target === null) {return "";}
    const found = pickTarget(target);
    if (found) {return found;}
  }
  return "";
}

function matchTargetMap(map, key) {
  if (Object.hasOwn(map, key)) {return pickTarget(map[key]);}
  const patterns = Object.keys(map)
    .filter((pattern) => pattern.includes("*"))
    .sort((a, b) => b.indexOf("*") - a.indexOf("*"));
  for (const pattern of patterns) {
    const [head, tail] = pattern.split("*");
    if (key.length >= pattern.length && key.startsWith(head) && key.endsWith(tail)) {
      return pickTarget(map[pattern]).replaceAll("*", key.slice(head.length, key.length - tail.length));
    }
  }
  return "";
}

export function resolvePackageExport(manifest, subpath) {
  const { exports } = manifest;
  if (exports !== undefined && exports !== null) {
    const isMap = typeof exports === "object" && !Array.isArray(exports) && Object.keys(exports).some((key) => key.startsWith("."));
    return matchTargetMap(isMap ? exports : { ".": exports }, subpath);
  }
  if (subpath !== ".") {return subpath;}
  return [manifest.module, manifest.main, "./index.js"].find((entry) => typeof entry === "string" && entry) || "";
}

function splitSpecifier(specifier) {
  const match = /^((?:@[a-z0-9~._-]+\/)?[a-z0-9~_-][a-z0-9~._-]*)(\/.+)?$/i.exec(specifier);
  return match ? { name: match[1], subpath: match[2] ? `.${match[2]}` : "." } : null;
}

function ancestorsOf(importer) {
  const parts = importer.split("/").slice(0, -1);
  const out = [];
  for (let length = parts.length; length >= 0; length -= 1) {
    if (parts[length - 1] !== "node_modules") {out.push(parts.slice(0, length).join("/"));}
  }
  return out;
}

function readJson(files, path) {
  const bytes = files.get(path);
  if (!bytes) {return null;}
  try {
    return JSON.parse(typeof bytes === "string" ? bytes : decode(bytes));
  } catch {
    return null;
  }
}

function checkRegistryUrl(raw) {
  let url;
  try {
    url = new URL(String(raw || ""));
  } catch {
    throw new Error("lockfile has no registry tarball URL");
  }
  if (url.protocol !== "https:" || url.host !== REGISTRY_HOST || url.username || url.password || !url.pathname.endsWith(".tgz")) {
    throw new Error(`only ${REGISTRY_HOST} tarballs and github.com packages pinned to a full commit are allowed`);
  }
  return `${url.origin}${url.pathname}`;
}

async function readLimited(response, limit) {
  if (Number(response.headers.get("content-length") || 0) > limit) {
    await response.body?.cancel();
    throw new Error("package tarball is too large");
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) {break;}
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error("package tarball is too large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

async function verifyIntegrity(bytes, integrity) {
  const expected = String(integrity || "").split(/\s+/).filter((entry) => entry.startsWith("sha512-"));
  if (expected.length === 0) {throw new Error("lockfile has no sha512 integrity");}
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-512", bytes));
  const actual = `sha512-${btoa(String.fromCharCode(...digest))}`;
  if (!expected.includes(actual)) {throw new Error("package tarball does not match the lockfile integrity");}
}

function isCommonJs(files, path, manifest) {
  if (/\.cjs$/i.test(path)) {return true;}
  if (!/\.js$/i.test(path) || manifest.type === "module") {return false;}
  const [, , , hasModuleSyntax] = parse(decode(files.get(path)));
  return !hasModuleSyntax;
}

export function createPackageResolver({ files, fetchPackage = (url, init) => fetch(url, init), limits = PACKAGE_LIMITS }) {
  const lock = readJson(files, "package-lock.json")?.packages || {};
  const installs = new Map();
  const unresolved = new Map();
  let keptBytes = 0;
  let deadline = null;

  const startDeadline = () => {
    deadline ||= AbortSignal.timeout(limits.timeoutMs);
    return deadline;
  };

  const fetchRegistryPackage = async (entry, remaining) => {
    const url = checkRegistryUrl(entry.resolved);
    if (!String(entry.integrity || "").includes("sha512-")) {throw new Error("lockfile has no sha512 integrity");}
    const response = await fetchPackage(url, { redirect: "manual", signal: startDeadline() });
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel();
      throw new Error(`registry returned HTTP ${response.status}`);
    }
    const tarball = await readLimited(response, limits.tarballBytes);
    await verifyIntegrity(tarball, entry.integrity);
    return unpackPackageTarball(tarball, remaining);
  };

  const install = async (root) => {
    if (files.has(`${root}/package.json`)) {return;}
    const entry = lock[root];
    if (installs.size >= limits.packages) {throw new Error(`more than ${limits.packages} packages`);}
    const github = parseGitHubPackage(entry.resolved);
    const remaining = { ...limits, keptBytes: limits.keptBytes - keptBytes };
    const unpacked = github
      ? await fetchGitHubPackage(github, { fetchPackage, signal: startDeadline(), limits: remaining, keep: KEPT_FILE })
      : await fetchRegistryPackage(entry, remaining);
    if (!unpacked.files.has("package.json")) {throw new Error("package has no package.json");}
    keptBytes += unpacked.bytes;
    for (const [path, bytes] of unpacked.files) {files.set(`${root}/${path}`, bytes);}
  };

  const locate = (importer, name) => {
    for (const dir of ancestorsOf(importer)) {
      const root = `${dir ? `${dir}/` : ""}node_modules/${name}`;
      if (files.has(`${root}/package.json`)) {return root;}
      const entry = Object.hasOwn(lock, root) ? lock[root] : null;
      if (entry?.link && files.has(`${entry.resolved}/package.json`)) {return entry.resolved;}
      if (entry && !entry.link) {return root;}
    }
    return "";
  };

  const finish = (root, target) => {
    const manifest = readJson(files, `${root}/package.json`) || {};
    const clean = String(target || "").replace(/^\.\//, "");
    if (!clean || clean.split("/").includes("..")) {throw new Error("package does not export this path");}
    const path = [`${root}/${clean}`, `${root}/${clean}.js`, `${root}/${clean}/index.js`].find((candidate) => files.has(candidate));
    if (!path) {throw new Error("package file is missing");}
    if (isCommonJs(files, path, manifest)) {throw new Error("CommonJS packages are not supported");}
    return path;
  };

  const resolveOrThrow = async (importer, specifier) => {
    if (specifier.startsWith("#")) {
      const dir = ancestorsOf(importer).find((candidate) => files.has(`${candidate ? `${candidate}/` : ""}package.json`));
      const manifest = dir ? readJson(files, `${dir}/package.json`) : null;
      const target = manifest?.imports ? matchTargetMap(manifest.imports, specifier) : "";
      if (!target.startsWith("./")) {throw new Error("private import is not supported");}
      return finish(dir, target);
    }
    const parsed = splitSpecifier(specifier);
    if (!parsed) {throw new Error("not a package name");}
    const root = locate(importer, parsed.name);
    if (!root) {throw new Error("not in package-lock.json");}
    if (!installs.has(root)) {installs.set(root, install(root));}
    await installs.get(root);
    return finish(root, resolvePackageExport(readJson(files, `${root}/package.json`) || {}, parsed.subpath));
  };

  return {
    unresolved,
    async resolve(importer, specifier) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(specifier)) {return "";}
      try {
        return await resolveOrThrow(importer, specifier);
      } catch (error) {
        unresolved.set(specifier, String(error?.message || error));
        return "";
      }
    },
  };
}
