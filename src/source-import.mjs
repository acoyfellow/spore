import { sanitizeRegistryBoxName, sha256Hex } from "./core/primitives.mjs";
import { sanitizeLocalEjectFiles } from "./eject.mjs";
import {
  extractFilesFromCommit,
  parsePktLines,
  PKT_FLUSH,
  pktLine,
  unpackPackfile,
} from "./git-smart-http.mjs";

const SLASH = String.fromCharCode(47);
const HTTPS_PREFIX = ["https:", "", ""].join(SLASH);
const INTERNAL_ORIGIN = ["https:", "", "spore.internal"].join(SLASH);
export const EXTERNAL_PREVIEW_TTL_MS = 24 * 60 * 60 * 1000;
export const CLAIM_CHALLENGE_TTL_MS = 60 * 60 * 1000;
export const NEGATIVE_NOT_FOUND_TTL_MS = 60 * 1000;
export const NEGATIVE_UNREACHABLE_TTL_MS = 15 * 1000;
export const MAX_PREVIEW_PACK_BYTES = 24 * 1024 * 1024;
const MAX_REDIRECT_HOPS = 3;
const GIT_USER_AGENT = "git/2.45.0 spore-import/2.0";
const DECODER = new TextDecoder("utf-8", { fatal: false });
const BASE32_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
const VALID_HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const PATH_SEGMENT_RE = /^[A-Za-z0-9._~+-]{1,128}$/;
const EXT_BOX_RE = /^ext--[0-9a-f]{16}$/;
const STATIC_ROOT_FILES = new Set([
  "robots.txt",
  "sitemap.xml",
  "openapi.json",
  "llms.txt",
  "manifest.webmanifest",
  "favicon.svg",
  "favicon.ico",
  "favicon-32x32.png",
  "favicon-16x16.png",
  "apple-touch-icon.png",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-192.png",
  "icon-maskable-512.png",
  "og.png",
  "og.mp4",
  "sw.js",
]);
const BLOCKED_HOST_SUFFIXES = [".local", ".localhost", ".internal", ".arpa", ".lan", ".home"];
const BLOCKED_EXACT_HOSTS = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
]);

const PROBE_CACHE = new Map();

export function clearExternalProbeCache() {
  PROBE_CACHE.clear();
}

export function isExternalPreviewBoxName(name) {
  return EXT_BOX_RE.test(String(name || "").trim().toLowerCase());
}

export function validateExternalGitHost(rawHost) {
  const host = String(rawHost || "").trim().toLowerCase();
  if (!host || host.length > 253) {
    return { ok: false, error: "Host is required." };
  }
  if (host.includes("@") || host.includes(":") || host.includes("[") || host.includes("]")) {
    return { ok: false, error: "Credentials, custom ports, and IPv6 literals are not allowed." };
  }
  if (IPV4_RE.test(host)) {
    return { ok: false, error: "IP literal hosts are blocked." };
  }
  if (BLOCKED_EXACT_HOSTS.has(host) || BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) {
    return { ok: false, error: "Private or local hosts are blocked." };
  }
  if (!VALID_HOST_RE.test(host)) {
    return { ok: false, error: "Invalid external Git hostname." };
  }
  return { ok: true, host };
}

export function parseExternalGitRoute(pathname, opts = {}) {
  const selfHost = String(opts.selfHost || "spore.customer0.dev").trim().toLowerCase();
  const raw = String(pathname || "");
  if (!raw.startsWith(SLASH)) {
    return null;
  }
  const trimmed = raw.replace(/^\/+|\/+$/g, "");
  if (!trimmed) {
    return null;
  }
  const parts = trimmed.split(SLASH);
  const first = decodeURIComponent(parts[0] || "").trim().toLowerCase();
  if (!first.includes(".") || STATIC_ROOT_FILES.has(first)) {
    return null;
  }
  const hostCheck = validateExternalGitHost(first);
  if (!hostCheck.ok) {
    return { ok: false, status: 400, code: "BLOCKED_HOST", error: hostCheck.error, host: first };
  }
  const restRaw = parts.slice(1);
  if (restRaw.length === 0) {
    return { ok: false, status: 400, code: "MISSING_REPO_PATH", error: "Include a repository path after the host.", host: hostCheck.host };
  }
  let sepIdx = restRaw.indexOf("-");
  if (sepIdx === -1) {
    sepIdx = restRaw.length;
  }
  const repoRawSegments = restRaw.slice(0, sepIdx);
  const uiSubSegments = sepIdx < restRaw.length ? restRaw.slice(sepIdx + 1) : [];
  if (repoRawSegments.length === 0) {
    return { ok: false, status: 400, code: "MISSING_REPO_PATH", error: "Repository path is empty.", host: hostCheck.host };
  }
  const decodedSegments = [];
  for (let i = 0; i < repoRawSegments.length; i++) {
    let seg;
    try {
      seg = decodeURIComponent(repoRawSegments[i]);
    } catch {
      return { ok: false, status: 400, code: "INVALID_PATH", error: "Malformed URL encoding.", host: hostCheck.host };
    }
    if (seg === "." || seg === ".." || seg.includes("..") || !PATH_SEGMENT_RE.test(seg)) {
      return { ok: false, status: 400, code: "INVALID_PATH", error: "Invalid repository path segment.", host: hostCheck.host };
    }
    decodedSegments.push(seg);
  }
  const lastIdx = decodedSegments.length - 1;
  const hadGitSuffix = decodedSegments[lastIdx].toLowerCase().endsWith(".git");
  const cleanSegments = [...decodedSegments];
  if (hadGitSuffix && cleanSegments[lastIdx].length > 4) {
    cleanSegments[lastIdx] = cleanSegments[lastIdx].slice(0, -4);
  }
  if (hostCheck.host === selfHost) {
    return {
      ok: true,
      selfRedirect: `${SLASH}${cleanSegments.map(encodeURIComponent).join(SLASH)}`,
      host: hostCheck.host,
      repoPath: cleanSegments.join(SLASH),
    };
  }
  const repoPath = cleanSegments.join(SLASH);
  const canonicalPath = `${SLASH}${hostCheck.host}${SLASH}${cleanSegments.map(encodeURIComponent).join(SLASH)}`;
  const canonicalUrl = `${HTTPS_PREFIX}${hostCheck.host}${SLASH}${repoPath}`;
  const cloneUrl = `${canonicalUrl}.git`;
  const ownerSegment = cleanSegments.length >= 2 ? cleanSegments.slice(0, -1).join(SLASH) : hostCheck.host;
  const repoName = cleanSegments[cleanSegments.length - 1];
  const needsCanonicalRedirect = hadGitSuffix || parts[0] !== hostCheck.host || raw.endsWith(SLASH);
  return {
    ok: true,
    host: hostCheck.host,
    repoPath,
    ownerSegment,
    repoName,
    canonicalPath,
    canonicalUrl,
    cloneUrl,
    uiSubpath: uiSubSegments.join(SLASH),
    needsCanonicalRedirect,
  };
}

export function normalizeExternalGitInput(rawInput, selfHost = "spore.customer0.dev") {
  const text = String(rawInput || "").trim();
  if (!text) {
    return { ok: false, error: "Enter a public Git URL (e.g. https://github.com/owner/repo or gitlab.com/group/repo)." };
  }
  const HTTP_PREFIX = ["http:", "", ""].join(SLASH);
  const lowerText = text.toLowerCase();
  let candidatePath;
  const sshMatch = /^git@([^:]+):(.+)$/i.exec(text);
  if (sshMatch) {
    candidatePath = `${SLASH}${sshMatch[1].trim()}${SLASH}${sshMatch[2].replace(/^\/+/, "")}`;
  } else if (lowerText.startsWith(HTTPS_PREFIX) || lowerText.startsWith(HTTP_PREFIX)) {
    if (lowerText.startsWith(HTTP_PREFIX)) {
      return { ok: false, error: "Only HTTPS Git repositories are supported." };
    }
    try {
      const parsed = new URL(text);
      if (parsed.username || parsed.password) {
        return { ok: false, error: "Authenticated URLs with embedded credentials are not allowed." };
      }
      if (parsed.port) {
        return { ok: false, error: "Custom ports are not allowed." };
      }
      candidatePath = `${SLASH}${parsed.hostname.toLowerCase()}${parsed.pathname}`;
    } catch {
      return { ok: false, error: "Could not parse Git URL." };
    }
  } else {
    candidatePath = text.startsWith(SLASH) ? text : `${SLASH}${text}`;
  }
  const route = parseExternalGitRoute(candidatePath, { selfHost });
  if (!route) {
    return { ok: false, error: "Include the Git host (for example github.com/owner/repo or gitlab.com/group/repo)." };
  }
  if (!route.ok) {
    return { ok: false, error: route.error };
  }
  return { ok: true, ...route };
}

export async function buildExternalBoxName(canonicalUrl) {
  const hash = await sha256Hex(`ext:${String(canonicalUrl || "").trim()}`);
  return sanitizeRegistryBoxName(`ext--${hash.slice(0, 16)}`);
}

export function generateClaimNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let bits = 0;
  let value = 0;
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out.slice(0, 26);
}

export function buildClaimTagRef(nonce) {
  return `refs/tags/spore-claim-${String(nonce || "").trim()}`;
}

export function parseSmartHttpRefAdvertisement(rawBytes) {
  const parsed = parsePktLines(rawBytes);
  const packets = Array.isArray(parsed?.lines) ? parsed.lines : [];
  const refs = new Map();
  const symrefs = new Map();
  const capabilities = new Set();
  let headOid = "";
  let firstRefParsed = false;
  for (const pkt of packets) {
    if (!pkt || typeof pkt.text !== "string") {
      continue;
    }
    const line = pkt.text.replace(/\r?\n$/, "");
    if (!line || line.startsWith("#")) {
      continue;
    }
    let refPart = line;
    if (!firstRefParsed) {
      const nulIdx = line.indexOf("\0");
      if (nulIdx !== -1) {
        refPart = line.slice(0, nulIdx);
        const capText = line.slice(nulIdx + 1).trim();
        for (const token of capText.split(/\s+/)) {
          if (!token) {
            continue;
          }
          capabilities.add(token);
          if (token.startsWith("symref=")) {
            const pair = token.slice("symref=".length);
            const colon = pair.indexOf(":");
            if (colon > 0) {
              symrefs.set(pair.slice(0, colon), pair.slice(colon + 1));
            }
          }
        }
      }
      firstRefParsed = true;
    }
    const space = refPart.indexOf(" ");
    if (space !== 40) {
      continue;
    }
    const oid = refPart.slice(0, 40).toLowerCase();
    const refName = refPart.slice(41).trim();
    if (!/^[0-9a-f]{40}$/.test(oid) || !refName) {
      continue;
    }
    refs.set(refName, oid);
    if (refName === "HEAD") {
      headOid = oid;
    }
  }
  const headRef = symrefs.get("HEAD") || (refs.has("refs/heads/main") ? "refs/heads/main" : refs.has("refs/heads/master") ? "refs/heads/master" : "");
  if (!headOid && headRef && refs.has(headRef)) {
    headOid = refs.get(headRef);
  }
  if (!headOid) {
    for (const [name, oid] of refs.entries()) {
      if (name.startsWith("refs/heads/")) {
        headOid = oid;
        break;
      }
    }
  }
  const defaultBranch = headRef.startsWith("refs/heads/") ? headRef.slice("refs/heads/".length) : "main";
  return { refs, symrefs, capabilities, headRef, headOid, defaultBranch };
}

async function fetchSafeExternal(urlString, init = {}, opts = {}) {
  const allowRedirects = opts.followRedirects !== false;
  const fetchFn = opts.fetchFn || fetch;
  let currentUrl = urlString;
  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    let parsed;
    try {
      parsed = new URL(currentUrl);
    } catch {
      return { ok: false, status: 400, code: "INVALID_URL", error: "Invalid upstream URL." };
    }
    if (parsed.protocol !== "https:") {
      return { ok: false, status: 400, code: "BLOCKED_SCHEME", error: "Only HTTPS upstream URLs are allowed." };
    }
    const hostCheck = validateExternalGitHost(parsed.hostname);
    if (!hostCheck.ok) {
      return { ok: false, status: 400, code: "BLOCKED_HOST", error: hostCheck.error };
    }
    let res;
    try {
      res = await fetchFn(currentUrl, { ...init, redirect: "manual" });
    } catch (err) {
      return { ok: false, status: 502, code: "UPSTREAM_UNREACHABLE", error: String(err?.message || "Could not reach upstream Git host.") };
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location") || "";
      if (!allowRedirects) {
        return {
          ok: false,
          status: 409,
          code: "UPSTREAM_REDIRECT",
          error: "Repository redirected to a different URL. Import the canonical URL directly.",
          redirectTo: location,
        };
      }
      if (!location || hop === MAX_REDIRECT_HOPS) {
        return { ok: false, status: 502, code: "TOO_MANY_REDIRECTS", error: "Too many redirects from upstream Git host." };
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }
    return { ok: true, response: res, finalUrl: currentUrl };
  }
  return { ok: false, status: 502, code: "TOO_MANY_REDIRECTS", error: "Too many redirects from upstream Git host." };
}

export async function probeExternalGitRepo(canonicalUrl, opts = {}) {
  const cleanUrl = String(canonicalUrl || "").replace(/\/+$/, "").replace(/\.git$/i, "");
  const bypassCache = Boolean(opts.bypassCache) || opts.followRedirects === false;
  const now = opts.now ?? Date.now();
  if (!bypassCache && PROBE_CACHE.has(cleanUrl)) {
    const cached = PROBE_CACHE.get(cleanUrl);
    if (cached && cached.expiresAt > now) {
      return { ...cached.result, cached: true };
    }
    PROBE_CACHE.delete(cleanUrl);
  }
  const candidates = [`${cleanUrl}.git/info/refs?service=git-upload-pack`, `${cleanUrl}/info/refs?service=git-upload-pack`];
  let lastFailure = null;
  for (let i = 0; i < candidates.length; i++) {
    const target = candidates[i];
    const fetched = await fetchSafeExternal(
      target,
      {
        method: "GET",
        headers: {
          "user-agent": GIT_USER_AGENT,
          accept: "application/x-git-upload-pack-advertisement, */*",
        },
      },
      opts
    );
    if (!fetched.ok) {
      if (fetched.code === "UPSTREAM_REDIRECT" && opts.followRedirects === false) {
        return fetched;
      }
      lastFailure = fetched;
      if (fetched.status === 400) {
        return fetched;
      }
      continue;
    }
    const res = fetched.response;
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      lastFailure = {
        ok: false,
        status: 404,
        code: "UPSTREAM_NOT_FOUND",
        error: "Repository is not reachable as a public Git repository.",
      };
      if (i === 0 && res.status === 404) {
        continue;
      }
      break;
    }
    if (!res.ok) {
      lastFailure = {
        ok: false,
        status: 502,
        code: "UPSTREAM_ERROR",
        error: `Upstream Git host returned HTTP ${res.status}.`,
      };
      break;
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    const parsed = parseSmartHttpRefAdvertisement(bytes);
    if (parsed.refs.size === 0 || !parsed.headOid) {
      lastFailure = {
        ok: false,
        status: 404,
        code: "EMPTY_OR_NOT_GIT",
        error: "Endpoint did not advertise a Git Smart HTTP repository.",
      };
      continue;
    }
    const uploadBase = fetched.finalUrl.replace(/\/info\/refs\?.*$/, "");
    const result = {
      ok: true,
      status: 200,
      canonicalUrl: cleanUrl,
      uploadBase,
      headRef: parsed.headRef,
      headOid: parsed.headOid,
      defaultBranch: parsed.defaultBranch,
      refs: parsed.refs,
      capabilities: parsed.capabilities,
      refCount: parsed.refs.size,
    };
    if (!bypassCache) {
      PROBE_CACHE.set(cleanUrl, { result, expiresAt: now + NEGATIVE_NOT_FOUND_TTL_MS });
    }
    return result;
  }
  const failure = lastFailure || {
    ok: false,
    status: 502,
    code: "UPSTREAM_UNREACHABLE",
    error: "Could not reach upstream Git host.",
  };
  if (!bypassCache) {
    const ttl = failure.status === 404 ? NEGATIVE_NOT_FOUND_TTL_MS : NEGATIVE_UNREACHABLE_TTL_MS;
    PROBE_CACHE.set(cleanUrl, { result: failure, expiresAt: now + ttl });
  }
  return failure;
}

function findPackMagic(bytes) {
  for (let i = 0; i + 4 <= bytes.length; i++) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x41 && bytes[i + 2] === 0x43 && bytes[i + 3] === 0x4b) {
      return i;
    }
  }
  return -1;
}

export function extractPackBytesFromUploadPackResponse(responseBytes) {
  const bytes = responseBytes instanceof Uint8Array ? responseBytes : new Uint8Array(responseBytes);
  const sidebandChunks = [];
  let offset = 0;
  let sawSidebandPack = false;
  while (offset + 4 <= bytes.length) {
    const lenHex = DECODER.decode(bytes.subarray(offset, offset + 4));
    if (lenHex === PKT_FLUSH) {
      offset += 4;
      continue;
    }
    if (!/^[0-9a-f]{4}$/i.test(lenHex)) {
      break;
    }
    const len = Number.parseInt(lenHex, 16);
    if (len < 4 || offset + len > bytes.length) {
      break;
    }
    const payload = bytes.subarray(offset + 4, offset + len);
    offset += len;
    if (payload.length > 0 && payload[0] === 1) {
      sawSidebandPack = true;
      sidebandChunks.push(payload.subarray(1));
    }
  }
  if (sawSidebandPack && sidebandChunks.length > 0) {
    const total = sidebandChunks.reduce((sum, c) => sum + c.length, 0);
    const merged = new Uint8Array(total);
    let pos = 0;
    for (const chunk of sidebandChunks) {
      merged.set(chunk, pos);
      pos += chunk.length;
    }
    const idx = findPackMagic(merged);
    return idx >= 0 ? merged.subarray(idx) : merged;
  }
  const directIdx = findPackMagic(bytes);
  if (directIdx >= 0) {
    return bytes.subarray(directIdx);
  }
  return null;
}

export function extractRepoDescription(fileMap) {
  if (!fileMap || typeof fileMap !== "object") {
    return "";
  }
  const pkgRaw = fileMap["package.json"];
  if (typeof pkgRaw === "string" && pkgRaw.length < 64_000) {
    try {
      const pkg = JSON.parse(pkgRaw);
      if (typeof pkg?.description === "string" && pkg.description.trim()) {
        return pkg.description.trim().slice(0, 200);
      }
    } catch {}
  }
  const readmeKey = Object.keys(fileMap).find((k) => /^readme(?:\.md|\.txt)?$/i.test(k));
  if (readmeKey && typeof fileMap[readmeKey] === "string") {
    const lines = fileMap[readmeKey]
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#") && !line.startsWith("!") && !line.startsWith("[!") && !line.startsWith("<") && !line.startsWith("```"));
    if (lines[0]) {
      return lines[0].replaceAll(/[*_`]/g, "").slice(0, 200);
    }
  }
  return "";
}

export async function cloneExternalGitFiles(canonicalUrl, opts = {}) {
  const probe = await probeExternalGitRepo(canonicalUrl, { ...opts, bypassCache: Boolean(opts.force) });
  if (!probe.ok) {
    return probe;
  }
  let targetOid = probe.headOid;
  let targetBranch = probe.defaultBranch;
  if (opts.ref) {
    const cleanRef = String(opts.ref).trim();
    const matchOid =
      probe.refs.get(cleanRef) ||
      probe.refs.get(`refs/heads/${cleanRef}`) ||
      probe.refs.get(`refs/tags/${cleanRef}`) ||
      (/^[0-9a-f]{40}$/i.test(cleanRef) ? cleanRef.toLowerCase() : "");
    if (!matchOid) {
      return { ok: false, status: 404, code: "REF_NOT_FOUND", error: `Ref "${cleanRef}" was not found on upstream.` };
    }
    targetOid = matchOid;
    targetBranch = cleanRef.startsWith("refs/heads/")
      ? cleanRef.slice("refs/heads/".length)
      : cleanRef.startsWith("refs/tags/")
        ? cleanRef.slice("refs/tags/".length)
        : cleanRef;
  }
  const caps = [];
  if (probe.capabilities.has("ofs-delta")) {
    caps.push("ofs-delta");
  }
  if (probe.capabilities.has("no-progress")) {
    caps.push("no-progress");
  }
  const wantLine = caps.length > 0 ? `want ${targetOid} ${caps.join(" ")}\n` : `want ${targetOid}\n`;
  const reqBody = `${pktLine(wantLine)}${pktLine("deepen 1\n")}${PKT_FLUSH}${pktLine("done\n")}`;
  const fetched = await fetchSafeExternal(
    `${probe.uploadBase}/git-upload-pack`,
    {
      method: "POST",
      headers: {
        "user-agent": GIT_USER_AGENT,
        "content-type": "application/x-git-upload-pack-request",
        accept: "application/x-git-upload-pack-result",
      },
      body: reqBody,
    },
    opts
  );
  if (!fetched.ok) {
    return fetched;
  }
  const res = fetched.response;
  if (!res.ok) {
    return {
      ok: false,
      status: res.status === 404 || res.status === 401 || res.status === 403 ? 404 : 502,
      code: "UPLOAD_PACK_FAILED",
      error: `Upstream git-upload-pack returned HTTP ${res.status}.`,
    };
  }
  const rawBytes = new Uint8Array(await res.arrayBuffer());
  if (rawBytes.byteLength > MAX_PREVIEW_PACK_BYTES) {
    return { ok: false, status: 413, code: "REPO_TOO_LARGE", error: "Repository pack exceeds the 24 MB instant preview cap." };
  }
  const packBytes = extractPackBytesFromUploadPackResponse(rawBytes);
  if (!packBytes || packBytes.byteLength < 32) {
    return { ok: false, status: 502, code: "INVALID_PACKFILE", error: "Upstream did not return a valid Git packfile." };
  }
  let objects;
  try {
    objects = await unpackPackfile(packBytes);
  } catch (err) {
    return { ok: false, status: 502, code: "PACK_UNPACK_FAILED", error: String(err?.message || "Failed to unpack Git packfile.") };
  }
  let extracted;
  try {
    extracted = extractFilesFromCommit(objects, targetOid);
  } catch (err) {
    return { ok: false, status: 502, code: "TREE_EXTRACT_FAILED", error: String(err?.message || "Failed to extract commit tree.") };
  }
  const textFiles = {};
  for (const [filePath, value] of Object.entries(extracted || {})) {
    if (typeof value === "string") {
      textFiles[filePath] = value;
    } else if (value instanceof Uint8Array) {
      let binary = false;
      const checkLen = Math.min(value.length, 4096);
      for (let i = 0; i < checkLen; i++) {
        if (value[i] === 0) {
          binary = true;
          break;
        }
      }
      if (!binary) {
        textFiles[filePath] = DECODER.decode(value);
      }
    }
  }
  const sanitized = sanitizeLocalEjectFiles(textFiles);
  const safeFiles = sanitized?.files && typeof sanitized.files === "object" ? sanitized.files : null;
  if (!safeFiles || Object.keys(safeFiles).length === 0) {
    return { ok: false, status: 422, code: "NO_TEXT_FILES", error: "Repository contains no readable workspace files." };
  }
  const fileNames = Object.keys(safeFiles);
  const encoder = new TextEncoder();
  let totalBytes = 0;
  for (const name of fileNames) {
    totalBytes += encoder.encode(safeFiles[name]).byteLength;
  }
  if (fileNames.length > 500 || totalBytes > 16 * 1024 * 1024) {
    return { ok: false, status: 413, code: "FILE_CAP_EXCEEDED", error: "Repository exceeds instant preview file limits." };
  }
  const description = extractRepoDescription(safeFiles);
  const hasWebPreview = Boolean(
    safeFiles["index.html"] ||
      safeFiles["public/index.html"] ||
      safeFiles["vite.config.ts"] ||
      safeFiles["vite.config.js"]
  );
  return {
    ok: true,
    status: 200,
    canonicalUrl: probe.canonicalUrl,
    headOid: targetOid,
    headRef: probe.headRef,
    defaultBranch: targetBranch,
    files: safeFiles,
    fileCount: fileNames.length,
    totalBytes,
    description,
    hasWebPreview,
  };
}

async function readDoJsonFile(env, boxName, filePath) {
  if (!env?.SPORE) {
    return null;
  }
  try {
    const stub = env.SPORE.get(env.SPORE.idFromName(boxName));
    const res = await stub.fetch(
      new Request(`${INTERNAL_ORIGIN}/files/${encodeURIComponent(filePath)}?box=${encodeURIComponent(boxName)}`, {
        method: "GET",
      })
    );
    if (!res.ok) {
      return null;
    }
    return JSON.parse(await res.text());
  } catch {
    return null;
  }
}

async function writeDoFile(env, boxName, filePath, content) {
  const stub = env.SPORE.get(env.SPORE.idFromName(boxName));
  return stub.fetch(
    new Request(`${INTERNAL_ORIGIN}/files/${encodeURIComponent(filePath)}?box=${encodeURIComponent(boxName)}`, {
      method: "PUT",
      headers: { "content-type": "text/plain; charset=utf-8" },
      body: content,
    })
  );
}

export async function readExternalPreviewMeta(env, boxName) {
  const meta = await readDoJsonFile(env, boxName, ".spore-import.json");
  if (!meta || meta.kind !== "unclaimed-external") {
    return null;
  }
  const expiresMs = Date.parse(String(meta.expiresAt || ""));
  const expired = !Number.isFinite(expiresMs) || expiresMs <= Date.now();
  return { ...meta, expired };
}

export async function importExternalGitRepo({ env, route, ref = "", force = false, fetchFn = null }) {
  if (!route || !route.ok || !route.canonicalUrl) {
    return { ok: false, status: 400, error: route?.error || "Invalid external Git URL." };
  }
  if (!env?.SPORE) {
    return { ok: false, status: 503, error: "SPORE Durable Object binding is unavailable." };
  }
  const boxName = await buildExternalBoxName(route.canonicalUrl);
  const now = Date.now();
  if (!force) {
    const existing = await readExternalPreviewMeta(env, boxName);
    if (existing && !existing.expired && (!ref || existing.defaultBranch === ref)) {
      return {
        ok: true,
        cached: true,
        status: 200,
        kind: "unclaimed-external",
        readOnly: true,
        boxName,
        host: route.host,
        repoPath: route.repoPath,
        ownerSegment: route.ownerSegment,
        repoName: route.repoName,
        canonicalPath: route.canonicalPath,
        canonicalUrl: route.canonicalUrl,
        cloneUrl: route.cloneUrl,
        headOid: existing.headOid || "",
        defaultBranch: existing.defaultBranch || "main",
        fileCount: Number(existing.fileCount || 0),
        totalBytes: Number(existing.totalBytes || 0),
        description: existing.description || "",
        hasWebPreview: Boolean(existing.hasWebPreview),
        importedAt: existing.importedAt,
        expiresAt: existing.expiresAt,
      };
    }
  }
  const cloned = await cloneExternalGitFiles(route.canonicalUrl, { ref, force, fetchFn: fetchFn || undefined });
  if (!cloned.ok) {
    return cloned;
  }
  const importedAt = new Date(now).toISOString();
  const expiresAt = new Date(now + EXTERNAL_PREVIEW_TTL_MS).toISOString();
  const importMeta = {
    kind: "unclaimed-external",
    readOnly: true,
    boxName,
    host: route.host,
    repoPath: route.repoPath,
    ownerSegment: route.ownerSegment,
    repoName: route.repoName,
    canonicalPath: route.canonicalPath,
    canonicalUrl: route.canonicalUrl,
    cloneUrl: route.cloneUrl,
    headOid: cloned.headOid,
    defaultBranch: cloned.defaultBranch,
    fileCount: cloned.fileCount,
    totalBytes: cloned.totalBytes,
    description: cloned.description,
    hasWebPreview: cloned.hasWebPreview,
    importedAt,
    expiresAt,
    upstreamSync: "none",
  };
  const stub = env.SPORE.get(env.SPORE.idFromName(boxName));
  await stub.fetch(
    new Request(`${INTERNAL_ORIGIN}/reset?box=${encodeURIComponent(boxName)}&wipe=1`, { method: "POST" })
  );
  const allEntries = Object.entries({
    ...cloned.files,
    ".spore-import.json": JSON.stringify(importMeta, null, 2),
  });
  for (let i = 0; i < allEntries.length; i += 12) {
    const batch = allEntries.slice(i, i + 12);
    await Promise.all(
      batch.map(([filePath, content]) =>
        stub.fetch(
          new Request(`${INTERNAL_ORIGIN}/files/${encodeURIComponent(filePath)}?box=${encodeURIComponent(boxName)}`, {
            method: "PUT",
            headers: { "content-type": "text/plain; charset=utf-8" },
            body: content,
          })
        )
      )
    );
  }
  return { ok: true, cached: false, status: 200, ...importMeta };
}

export async function startExternalClaim({ env, route, identity, ownerHandle, targetName = "" }) {
  if (!identity?.authenticated || !identity?.user?.sub) {
    return { ok: false, status: 401, code: "AUTH_REQUIRED", error: "Sign in to Spore before claiming a repository." };
  }
  if (!route || !route.ok || !route.canonicalUrl) {
    return { ok: false, status: 400, code: "INVALID_SOURCE", error: route?.error || "Invalid external Git repository." };
  }
  const boxName = await buildExternalBoxName(route.canonicalUrl);
  const existing = await readExternalPreviewMeta(env, boxName);
  const nonce = generateClaimNonce();
  const tagRef = buildClaimTagRef(nonce);
  const now = Date.now();
  const expiresAt = new Date(now + CLAIM_CHALLENGE_TTL_MS).toISOString();
  const desiredName = sanitizeRegistryBoxName(targetName || route.repoName || "claimed-spore");
  const challenge = {
    nonce,
    tagRef,
    userSub: String(identity.user.sub),
    userEmail: String(identity.user.email || "").toLowerCase(),
    ownerHandle: String(ownerHandle || "").toLowerCase(),
    canonicalUrl: route.canonicalUrl,
    host: route.host,
    repoPath: route.repoPath,
    previewBoxName: boxName,
    headOid: existing?.headOid || "",
    targetName: desiredName,
    issuedAt: new Date(now).toISOString(),
    expiresAt,
    redeemed: false,
  };
  await writeDoFile(env, boxName, `.spore-claim-${nonce}.json`, JSON.stringify(challenge, null, 2));
  return {
    ok: true,
    status: 200,
    nonce,
    tagRef,
    canonicalUrl: route.canonicalUrl,
    targetName: desiredName,
    expiresAt,
    pushCommand: `git push origin HEAD:${tagRef}`,
    cleanupCommand: `git push origin :${tagRef}`,
  };
}

export async function verifyExternalClaim({ env, route, identity, nonce, fetchFn = null, registerBox = null }) {
  if (!identity?.authenticated || !identity?.user?.sub) {
    return { ok: false, status: 401, code: "AUTH_REQUIRED", error: "Sign in to Spore to verify a claim." };
  }
  if (!route || !route.ok || !route.canonicalUrl) {
    return { ok: false, status: 400, code: "INVALID_SOURCE", error: route?.error || "Invalid external Git repository." };
  }
  const cleanNonce = String(nonce || "").trim().toLowerCase();
  if (!/^[a-z2-7]{16,32}$/.test(cleanNonce)) {
    return { ok: false, status: 400, code: "INVALID_NONCE", error: "Invalid claim challenge nonce." };
  }
  const previewBoxName = await buildExternalBoxName(route.canonicalUrl);
  const challengePath = `.spore-claim-${cleanNonce}.json`;
  const challenge = await readDoJsonFile(env, previewBoxName, challengePath);
  if (!challenge) {
    return { ok: false, status: 404, code: "CHALLENGE_NOT_FOUND", error: "Claim challenge not found." };
  }
  if (challenge.redeemed) {
    return { ok: false, status: 409, code: "CHALLENGE_REDEEMED", error: "This claim challenge has already been used." };
  }
  if (Date.parse(String(challenge.expiresAt || "")) <= Date.now()) {
    return { ok: false, status: 410, code: "CHALLENGE_EXPIRED", error: "Claim challenge expired. Start a new claim." };
  }
  if (String(challenge.userSub) !== String(identity.user.sub)) {
    return { ok: false, status: 403, code: "CHALLENGE_OWNER_MISMATCH", error: "Claim challenge belongs to a different Spore user." };
  }
  if (String(challenge.canonicalUrl) !== String(route.canonicalUrl)) {
    return { ok: false, status: 400, code: "CHALLENGE_SOURCE_MISMATCH", error: "Claim challenge does not match this repository URL." };
  }
  const expectedTagRef = buildClaimTagRef(cleanNonce);
  const probe = await probeExternalGitRepo(route.canonicalUrl, {
    followRedirects: false,
    bypassCache: true,
    fetchFn: fetchFn || undefined,
  });
  if (!probe.ok) {
    return probe;
  }
  const matchedOid = probe.refs.get(expectedTagRef);
  if (!matchedOid) {
    return {
      ok: false,
      status: 422,
      code: "CLAIM_TAG_NOT_FOUND",
      error: `Tag ${expectedTagRef} was not found on ${route.canonicalUrl}. Push the tag and retry.`,
      expectedTagRef,
    };
  }
  await writeDoFile(
    env,
    previewBoxName,
    challengePath,
    JSON.stringify({ ...challenge, redeemed: true, redeemedAt: new Date().toISOString() }, null, 2)
  );
  const cloned = await cloneExternalGitFiles(route.canonicalUrl, { force: true, fetchFn: fetchFn || undefined });
  if (!cloned.ok) {
    return cloned;
  }
  let targetBoxName = challenge.targetName;
  let targetDoName = targetBoxName;
  if (typeof registerBox === "function") {
    const reg = await registerBox({
      name: targetBoxName,
      description: cloned.description || `Claimed from ${route.host}/${route.repoPath}`,
      labTags: [`claimed:${route.host}`],
    });
    if (!reg?.ok) {
      return { ok: false, status: reg?.status || 409, code: "TARGET_REGISTER_FAILED", error: reg?.error || "Could not create target Spore." };
    }
    targetBoxName = reg.box?.name || targetBoxName;
    targetDoName = reg.box?.doName || targetBoxName;
  }
  const provenance = {
    kind: "verified-claim",
    verifiedSource: route.canonicalUrl,
    host: route.host,
    repoPath: route.repoPath,
    verifiedHeadOid: matchedOid,
    claimRef: expectedTagRef,
    verifiedAt: new Date().toISOString(),
    upstreamSync: "none",
  };
  const targetStub = env.SPORE.get(env.SPORE.idFromName(targetDoName));
  const entries = Object.entries({
    ...cloned.files,
    ".spore-provenance.json": JSON.stringify(provenance, null, 2),
  });
  for (let i = 0; i < entries.length; i += 12) {
    const batch = entries.slice(i, i + 12);
    await Promise.all(
      batch.map(([filePath, content]) =>
        targetStub.fetch(
          new Request(`${INTERNAL_ORIGIN}/files/${encodeURIComponent(filePath)}?box=${encodeURIComponent(targetDoName)}`, {
            method: "PUT",
            headers: { "content-type": "text/plain; charset=utf-8" },
            body: content,
          })
        )
      )
    );
  }
  return {
    ok: true,
    status: 200,
    boxName: targetBoxName,
    doName: targetDoName,
    ownerHandle: challenge.ownerHandle,
    repoUrl: challenge.ownerHandle ? `/${encodeURIComponent(challenge.ownerHandle)}/${encodeURIComponent(targetBoxName)}` : `/repo/${encodeURIComponent(targetBoxName)}`,
    verifiedSource: route.canonicalUrl,
    verifiedHeadOid: matchedOid,
    claimRef: expectedTagRef,
    cleanupCommand: `git push origin :${expectedTagRef}`,
    upstreamSync: "none",
  };
}
