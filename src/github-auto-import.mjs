import { sanitizeRegistryBoxName } from "./core/primitives.mjs";
import { sanitizeLocalEjectFiles } from "./eject.mjs";
import { ejectGitHubIntoGitEngine, hasGitEngine } from "./git-engine.mjs";

const SLASH = String.fromCharCode(47);
const HTTPS_PREFIX = ["https:", "", ""].join(SLASH);
const INTERNAL_ORIGIN = ["https:", "", "spore.internal"].join(SLASH);
const CODELOAD_ORIGIN = `${HTTPS_PREFIX}codeload.github.com`;
const GITHUB_ORIGIN = `${HTTPS_PREFIX}github.com`;
const DEFAULT_TEMP_TTL_MS = 24 * 60 * 60 * 1000;
const GITHUB_SEGMENT_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const GITHUB_OWNER_RE = /^[a-z0-9](?:[a-z0-9-]{0,38})$/i;
const GITHUB_REF_RE = /^[a-z0-9][a-z0-9._/-]{0,127}$/i;
const GH_BOX_PREFIX = "gh--";
const DECODER = new TextDecoder("utf-8", { fatal: false });

export function isValidGitHubOwnerRepo(owner, repo) {
  const o = String(owner || "").trim();
  const r = String(repo || "").trim().replace(/\.git$/i, "");
  if (!GITHUB_OWNER_RE.test(o) || !GITHUB_SEGMENT_RE.test(r)) {
    return false;
  }
  if (r === "." || r === ".." || r.includes("..")) {
    return false;
  }
  return true;
}

export function buildGitHubImportBoxName(owner, repo) {
  const cleanOwner = String(owner || "")
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9-]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, 22);
  const cleanRepo = String(repo || "")
    .trim()
    .replace(/\.git$/i, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9._-]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, 34);
  if (!cleanOwner || !cleanRepo) {
    return "";
  }
  return sanitizeRegistryBoxName(`${GH_BOX_PREFIX}${cleanOwner}--${cleanRepo}`);
}

export function isGitHubImportBoxName(name) {
  const raw = String(name || "").trim().toLowerCase();
  if (!raw.startsWith(GH_BOX_PREFIX) || raw.length > 63) {
    return false;
  }
  const rest = raw.slice(GH_BOX_PREFIX.length);
  const sep = rest.indexOf("--");
  if (sep <= 0 || sep >= rest.length - 2) {
    return false;
  }
  const owner = rest.slice(0, sep);
  const repo = rest.slice(sep + 2);
  return /^[a-z0-9][a-z0-9-]{0,38}$/.test(owner) && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(repo);
}

export function parseGitHubUrlShortcut(pathname) {
  const clean = String(pathname || "").replace(/\/+$/, "");
  const match = /^\/github\.com\/([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9][a-z0-9._-]{0,63})(?:\/tree\/([^/?#]+))?/i.exec(clean);
  if (!match) {
    return null;
  }
  const owner = match[1].toLowerCase();
  const repo = match[2].replace(/\.git$/i, "");
  const ref = match[3] ? decodeURIComponent(match[3]) : "";
  if (!isValidGitHubOwnerRepo(owner, repo)) {
    return null;
  }
  if (ref && !GITHUB_REF_RE.test(ref)) {
    return null;
  }
  return { owner, repo, ref };
}

function readTarString(bytes, offset, length) {
  let end = offset;
  const limit = Math.min(bytes.length, offset + length);
  while (end < limit && bytes[end] !== 0) {
    end += 1;
  }
  return DECODER.decode(bytes.subarray(offset, end));
}

function readTarOctal(bytes, offset, length) {
  const raw = readTarString(bytes, offset, length).trim().replaceAll(/\0/g, "");
  if (!raw) {
    return 0;
  }
  const parsed = Number.parseInt(raw, 8);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function parsePaxPath(paxText) {
  let idx = 0;
  while (idx < paxText.length) {
    const sp = paxText.indexOf(" ", idx);
    if (sp === -1) {
      break;
    }
    const len = Number.parseInt(paxText.slice(idx, sp), 10);
    if (!Number.isFinite(len) || len <= 0) {
      break;
    }
    const record = paxText.slice(sp + 1, idx + len).replace(/\n$/, "");
    if (record.startsWith("path=")) {
      return record.slice("path=".length);
    }
    idx += len;
  }
  return "";
}

function isProbablyBinary(slice) {
  const probeLen = Math.min(slice.length, 4096);
  for (let i = 0; i < probeLen; i += 1) {
    if (slice[i] === 0) {
      return true;
    }
  }
  return false;
}

export function parseTarArchive(tarBytes, { maxFiles = 200, maxFileBytes = 256 * 1024, maxTotalBytes = 4 * 1024 * 1024 } = {}) {
  const bytes = tarBytes instanceof Uint8Array ? tarBytes : new Uint8Array(tarBytes);
  const files = {};
  const skipped = [];
  let offset = 0;
  let totalBytes = 0;
  let fileCount = 0;
  let nextLongPath = "";

  while (offset + 512 <= bytes.length) {
    let allZero = true;
    for (let i = 0; i < 512; i += 1) {
      if (bytes[offset + i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) {
      break;
    }
    const name = readTarString(bytes, offset, 100);
    const size = readTarOctal(bytes, offset + 124, 12);
    const typeFlag = String.fromCharCode(bytes[offset + 156] || 48);
    const prefix = readTarString(bytes, offset + 345, 155);
    const dataStart = offset + 512;
    const dataEnd = Math.min(bytes.length, dataStart + size);
    const paddedBlocks = Math.ceil(size / 512) * 512;
    offset = dataStart + paddedBlocks;

    if (typeFlag === "L") {
      nextLongPath = DECODER.decode(bytes.subarray(dataStart, dataEnd)).replaceAll(/\0+$/g, "");
      continue;
    }
    if (typeFlag === "x") {
      const paxPath = parsePaxPath(DECODER.decode(bytes.subarray(dataStart, dataEnd)));
      if (paxPath) {
        nextLongPath = paxPath;
      }
      continue;
    }
    if (typeFlag === "g") {
      continue;
    }
    const rawPath = nextLongPath || (prefix ? `${prefix}/${name}` : name);
    nextLongPath = "";
    if (typeFlag !== "0" && typeFlag !== "\0") {
      continue;
    }
    const parts = rawPath.replace(/^\/+/, "").split(SLASH).filter(Boolean);
    if (parts.length <= 1) {
      continue;
    }
    const relPath = parts.slice(1).join(SLASH);
    if (!relPath || relPath.startsWith(".git/") || relPath.startsWith("node_modules/")) {
      skipped.push({ path: relPath || rawPath, reason: "ignored-path" });
      continue;
    }
    if (size > maxFileBytes) {
      skipped.push({ path: relPath, reason: "too-large" });
      continue;
    }
    if (fileCount >= maxFiles || totalBytes + size > maxTotalBytes) {
      skipped.push({ path: relPath, reason: "budget-cap" });
      continue;
    }
    const slice = bytes.subarray(dataStart, dataEnd);
    if (isProbablyBinary(slice)) {
      skipped.push({ path: relPath, reason: "binary" });
      continue;
    }
    files[relPath] = DECODER.decode(slice);
    fileCount += 1;
    totalBytes += size;
  }

  return { files, skipped, fileCount, totalBytes };
}

async function gunzipBytes(gzipped) {
  const stream = new Blob([gzipped]).stream().pipeThrough(new DecompressionStream("gzip"));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

export async function fetchGitHubTarballFiles({
  owner,
  repo,
  ref = "",
  maxFiles = 200,
  maxFileBytes = 256 * 1024,
  maxTotalBytes = 4 * 1024 * 1024,
  fetchImpl = fetch,
} = {}) {
  if (!isValidGitHubOwnerRepo(owner, repo)) {
    return { ok: false, status: 400, error: "Invalid GitHub owner or repository name." };
  }
  const cleanOwner = String(owner).trim();
  const cleanRepo = String(repo).trim().replace(/\.git$/i, "");
  const cleanRef = String(ref || "").trim();
  if (cleanRef && !GITHUB_REF_RE.test(cleanRef)) {
    return { ok: false, status: 400, error: "Invalid Git reference." };
  }
  const refPath = cleanRef ? cleanRef.split(SLASH).map(encodeURIComponent).join(SLASH) : "HEAD";
  const tarballUrl = `${CODELOAD_ORIGIN}/${encodeURIComponent(cleanOwner)}/${encodeURIComponent(cleanRepo)}/tar.gz/${refPath}`;
  const res = await fetchImpl(tarballUrl, {
    headers: {
      accept: "application/x-gzip, application/octet-stream",
      "user-agent": "spore-auto-import/1.0",
    },
    redirect: "follow",
  });
  if (!res.ok) {
    return {
      ok: false,
      status: res.status === 404 ? 404 : 502,
      error: res.status === 404
        ? `Public GitHub repository ${cleanOwner}/${cleanRepo} not found.`
        : `GitHub archive fetch failed (HTTP ${res.status}).`,
    };
  }
  const gzBytes = new Uint8Array(await res.arrayBuffer());
  if (gzBytes.byteLength > 12 * 1024 * 1024) {
    return {
      ok: false,
      status: 413,
      error: "Repository archive exceeds the 12 MB temporary import limit.",
    };
  }
  const tarBytes = await gunzipBytes(gzBytes);
  const parsed = parseTarArchive(tarBytes, { maxFiles, maxFileBytes, maxTotalBytes });
  const sanitized = sanitizeLocalEjectFiles(parsed.files, { maxFiles, maxFileBytes });
  const fileCount = Object.keys(sanitized.files).length;
  return {
    ok: true,
    status: 200,
    owner: cleanOwner,
    repo: cleanRepo,
    ref: cleanRef || "HEAD",
    sourceUrl: `${GITHUB_ORIGIN}/${cleanOwner}/${cleanRepo}`,
    files: sanitized.files,
    fileCount,
    skippedCount: parsed.skipped.length + sanitized.skipped.length,
    totalBytes: parsed.totalBytes,
  };
}

async function writeFilesInBatches({ stub, boxName, files, concurrency = 12 }) {
  const entries = Object.entries(files || {});
  let written = 0;
  for (let i = 0; i < entries.length; i += concurrency) {
    const slice = entries.slice(i, i + concurrency);
    const results = await Promise.all(
      slice.map(async ([relPath, content]) => {
        const encoded = relPath.split(SLASH).filter(Boolean).map(encodeURIComponent).join(SLASH);
        const res = await stub.fetch(
          new Request(`${INTERNAL_ORIGIN}/files/${encoded}?box=${encodeURIComponent(boxName)}`, {
            method: "PUT",
            headers: { "content-type": "text/plain; charset=utf-8", "x-spore-box": boxName },
            body: String(content ?? ""),
          }),
        );
        return res.ok ? 1 : 0;
      }),
    );
    for (const count of results) {
      written += count;
    }
  }
  return written;
}

export async function autoImportGitHubRepo({
  env,
  owner,
  repo,
  ref = "",
  force = false,
  ttlMs = DEFAULT_TEMP_TTL_MS,
  fetchImpl = fetch,
  ctx = null,
} = {}) {
  if (!isValidGitHubOwnerRepo(owner, repo)) {
    return { ok: false, status: 400, error: "Invalid GitHub owner or repository." };
  }
  const cleanOwner = String(owner).trim().toLowerCase();
  const cleanRepo = String(repo).trim().replace(/\.git$/i, "");
  const cleanRef = String(ref || "").trim();
  const boxName = buildGitHubImportBoxName(cleanOwner, cleanRepo);
  if (!boxName || !env?.SPORE) {
    return { ok: false, status: 500, error: "Spore Durable Object binding is unavailable." };
  }
  const stub = env.SPORE.get(env.SPORE.idFromName(boxName));

  if (!force) {
    try {
      const existingRes = await stub.fetch(
        new Request(`${INTERNAL_ORIGIN}/files/.spore-import.json?box=${encodeURIComponent(boxName)}`),
      );
      if (existingRes.ok) {
        const meta = await existingRes.json().catch(() => null);
        const expiresMs = meta?.expiresAt ? Date.parse(meta.expiresAt) : 0;
        const refMatches = !cleanRef || meta?.ref === cleanRef;
        if (meta && meta.kind === "github-temp" && expiresMs > Date.now() && refMatches) {
          return {
            ok: true,
            status: 200,
            cached: true,
            temporary: true,
            boxName,
            owner: meta.owner || cleanOwner,
            repo: meta.repo || cleanRepo,
            ref: meta.ref || "HEAD",
            sourceUrl: meta.sourceUrl || `${GITHUB_ORIGIN}/${cleanOwner}/${cleanRepo}`,
            fileCount: Number(meta.fileCount || 0),
            skippedCount: Number(meta.skippedCount || 0),
            totalBytes: Number(meta.totalBytes || 0),
            importedAt: meta.importedAt,
            expiresAt: meta.expiresAt,
          };
        }
      }
    } catch {}
  }

  const fetched = await fetchGitHubTarballFiles({
    owner: cleanOwner,
    repo: cleanRepo,
    ref: cleanRef,
    fetchImpl,
  });
  if (!fetched.ok) {
    return fetched;
  }

  if (force) {
    await stub
      .fetch(new Request(`${INTERNAL_ORIGIN}/reset?box=${encodeURIComponent(boxName)}&wipe=1`, { method: "POST" }))
      .catch(() => {});
  }

  const writtenCount = await writeFilesInBatches({ stub, boxName, files: fetched.files });
  const nowMs = Date.now();
  const importedAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + Math.max(60_000, Number(ttlMs) || DEFAULT_TEMP_TTL_MS)).toISOString();
  const meta = {
    v: 1,
    kind: "github-temp",
    temporary: true,
    owner: cleanOwner,
    repo: cleanRepo,
    ref: fetched.ref,
    boxName,
    sourceUrl: fetched.sourceUrl,
    fileCount: writtenCount,
    skippedCount: fetched.skippedCount,
    totalBytes: fetched.totalBytes,
    importedAt,
    expiresAt,
  };
  await stub.fetch(
    new Request(`${INTERNAL_ORIGIN}/files/.spore-import.json?box=${encodeURIComponent(boxName)}`, {
      method: "PUT",
      headers: { "content-type": "application/json", "x-spore-box": boxName },
      body: JSON.stringify(meta, null, 2),
    }),
  );

  if (hasGitEngine(env)) {
    const gitCloneTask = ejectGitHubIntoGitEngine(env, {
      owner: cleanOwner,
      repo: cleanRepo,
      boxName,
      ref: cleanRef,
    }).catch(() => {});
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(gitCloneTask);
    }
  }

  return {
    ok: true,
    status: 200,
    cached: false,
    temporary: true,
    boxName,
    owner: cleanOwner,
    repo: cleanRepo,
    ref: fetched.ref,
    sourceUrl: fetched.sourceUrl,
    fileCount: writtenCount,
    skippedCount: fetched.skippedCount,
    totalBytes: fetched.totalBytes,
    importedAt,
    expiresAt,
  };
}
