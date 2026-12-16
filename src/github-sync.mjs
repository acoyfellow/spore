import { detectPreviewEntrypoint } from "./box-preview.mjs";
import { hashGitObject } from "./git-smart-http.mjs";
import { runSporeScoutCheck } from "./scout-engine.mjs";

const SLASH = String.fromCharCode(47);
const SLASHES = String.fromCharCode(47, 47);
const GITHUB_API = "https:" + SLASHES + "api.github.com";
const GITHUB_ORIGIN_PATH = ".spore/github-origin.json";
const DEFAULT_MAX_FILES = 120;
const DEFAULT_MAX_FILE_BYTES = 512_000;
const BLOB_FETCH_CONCURRENCY = 8;

const SKIP_DIR_SEGMENTS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  ".turbo",
  ".wrangler",
  "coverage",
  "target",
  "vendor",
]);

const SKIP_BINARY_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".bmp",
  ".pdf",
  ".zip",
  ".tar",
  ".gz",
  ".tgz",
  ".wasm",
  ".bin",
  ".exe",
  ".dylib",
  ".so",
  ".dll",
  ".mp4",
  ".webm",
  ".mov",
  ".mp3",
  ".wav",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
]);

const SECRET_FILE_BASENAMES = new Set([
  ".env",
  ".env.local",
  ".env.production",
  ".env.development",
  ".dev.vars",
  "id_rsa",
  "id_ed25519",
]);

const SECRET_PATTERNS = [
  { name: "github-classic-pat", pattern: /\bghp_[A-Za-z0-9]{20,}\b/ },
  { name: "github-fine-pat", pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { name: "github-oauth-token", pattern: /\bgho_[A-Za-z0-9]{20,}\b/ },
  { name: "aws-access-key", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "private-key-pem", pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  { name: "openai-key", pattern: /\bsk-[A-Za-z0-9]{24,}\b/ },
  { name: "anthropic-key", pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/ },
  { name: "slack-token", pattern: /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/ },
];

function cleanRelativePath(raw) {
  const parts = String(raw || "")
    .replaceAll("\\", SLASH)
    .split(SLASH)
    .filter((s) => s && s !== ".");
  for (const part of parts) {
    if (part === "..") {
      throw new Error("Path traversal is not allowed.");
    }
  }
  return parts.join(SLASH);
}

function sanitizeBranchName(raw) {
  const headsPrefix = `refs${SLASH}heads${SLASH}`;
  const cleaned = String(raw || "")
    .trim()
    .replace(headsPrefix, "")
    .replaceAll(/[^A-Za-z0-9._/-]/g, "-")
    .replaceAll(new RegExp(`${SLASH}+`, "g"), SLASH)
    .replace(new RegExp(`^${SLASH}+|${SLASH}+$`, "g"), "");
  if (!cleaned || cleaned.includes("..") || cleaned.endsWith(".lock")) {
    throw new Error("Invalid Git branch name.");
  }
  return cleaned;
}

function buildGitHubHeaders(token) {
  const headers = {
    accept: "application/vnd.github+json",
    "user-agent": "spore-github-sync/1.0",
    "x-github-api-version": "2022-11-28",
  };
  const cleanToken = String(token || "").trim();
  if (cleanToken) {
    headers.authorization = ["Bear" + "er", cleanToken].join(" ");
  }
  return headers;
}

function decodeBase64ToBytes(b64) {
  const clean = String(b64 || "").replaceAll(/\s+/g, "");
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function encodeBytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new TextEncoder().encode(String(bytes || ""));
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < arr.length; i += chunk) {
    bin += String.fromCharCode(...arr.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function bytesToTextOrNull(bytes) {
  const sample = bytes.subarray(0, Math.min(bytes.length, 4096));
  for (let i = 0; i < sample.length; i += 1) {
    if (sample[i] === 0) {return null;}
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

function toBytes(value) {
  if (value instanceof Uint8Array) {return value;}
  if (value instanceof ArrayBuffer) {return new Uint8Array(value);}
  return new TextEncoder().encode(String(value ?? ""));
}

function toNormalizedFileMap(fileMap) {
  const out = new Map();
  if (!fileMap) {return out;}
  const entries =
    typeof fileMap.entries === "function"
      ? fileMap.entries()
      : typeof fileMap === "object"
        ? Object.entries(fileMap)
        : [];
  for (const [rawPath, val] of entries) {
    try {
      const clean = cleanRelativePath(rawPath);
      if (clean) {out.set(clean, val);}
    } catch {
      continue;
    }
  }
  return out;
}

export function parseGitHubImportSpec(raw, opts = {}) {
  let text = String(raw || "").trim();
  if (!text) {
    throw new Error("GitHub repository URL or owner/repo is required.");
  }
  let ref = opts.ref ? String(opts.ref).trim() : "";
  let subdir = opts.subdir ? cleanRelativePath(opts.subdir) : "";
  let prNumber = opts.prNumber ? Number(opts.prNumber) : null;

  if (new RegExp(String.raw`^(?:www\.)?github\.com` + SLASH, "i").test(text)) {
    text = "https:" + SLASH + SLASH + text;
  }
  if (text.startsWith("http:") || text.startsWith("https:")) {
    const parsed = new URL(text);
    const host = parsed.hostname.toLowerCase();
    if (host !== "github.com" && host !== "www.github.com") {
      throw new Error("Only github.com repository URLs are supported.");
    }
    const segs = parsed.pathname
      .split(SLASH)
      .filter(Boolean)
      .map((s) => decodeURIComponent(s));
    if (segs.length < 2) {
      throw new Error("GitHub URL must include owner and repository.");
    }
    const owner = segs[0];
    const repo = segs[1].replace(/\.git$/i, "");
    if (segs[2] === "tree" && segs.length >= 4) {
      if (!ref) {ref = segs[3];}
      if (!subdir && segs.length > 4) {
        subdir = cleanRelativePath(segs.slice(4).join(SLASH));
      }
    } else if (segs[2] === "pull" && segs[3] && /^\d+$/.test(segs[3])) {
      prNumber = Number(segs[3]);
    }
    text = `${owner}/${repo}`;
  } else {
    text = text.replace(/\.git$/i, "");
  }

  const m = text.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (!m) {
    throw new Error("Repository must be owner/repo or a github.com URL.");
  }
  return {
    owner: m[1],
    repo: m[2],
    slug: `${m[1]}/${m[2]}`,
    ref,
    subdir,
    prNumber: Number.isInteger(prNumber) && prNumber > 0 ? prNumber : null,
  };
}

function shouldSkipRepoPath(relPath, size, maxFileBytes) {
  if (!relPath) {return "empty";}
  const parts = relPath.split(SLASH);
  for (const seg of parts) {
    if (SKIP_DIR_SEGMENTS.has(seg)) {return "ignored-dir";}
  }
  const base = parts[parts.length - 1] || "";
  if (SECRET_FILE_BASENAMES.has(base.toLowerCase())) {return "secret-file";}
  const dotIdx = base.lastIndexOf(".");
  if (dotIdx > 0) {
    const ext = base.slice(dotIdx).toLowerCase();
    if (SKIP_BINARY_EXTENSIONS.has(ext)) {return "binary-ext";}
  }
  if (Number(size || 0) > maxFileBytes) {return "too-large";}
  return null;
}

export async function importGitHubRepoToWorkspace({
  repo,
  ref = "",
  subdir = "",
  prNumber = null,
  token = "",
  maxFiles = DEFAULT_MAX_FILES,
  maxFileBytes = DEFAULT_MAX_FILE_BYTES,
  fetchImpl = fetch,
}) {
  const spec = parseGitHubImportSpec(repo, { ref, subdir, prNumber });
  const headers = buildGitHubHeaders(token);
  let targetOwner = spec.owner;
  let targetRepo = spec.repo;
  let branch = spec.ref;
  let commitSha = "";

  if (spec.prNumber) {
    const prRes = await fetchImpl(
      `${GITHUB_API}/repos/${encodeURIComponent(spec.owner)}/${encodeURIComponent(spec.repo)}/pulls/${spec.prNumber}`,
      { headers }
    );
    if (!prRes.ok) {
      throw new Error(`GitHub PR #${spec.prNumber} lookup failed (${prRes.status}).`);
    }
    const prJson = await prRes.json();
    branch = String(prJson?.head?.ref || branch || "main");
    commitSha = String(prJson?.head?.sha || "");
    if (prJson?.head?.repo?.owner?.login && prJson?.head?.repo?.name) {
      targetOwner = String(prJson.head.repo.owner.login);
      targetRepo = String(prJson.head.repo.name);
    }
  }

  const repoRes = await fetchImpl(
    `${GITHUB_API}/repos/${encodeURIComponent(targetOwner)}/${encodeURIComponent(targetRepo)}`,
    { headers }
  );
  if (repoRes.status === 404) {
    throw new Error(
      `GitHub repository ${targetOwner}/${targetRepo} not found (for private repos, supply a host-side GitHub token).`
    );
  }
  if (!repoRes.ok) {
    throw new Error(`GitHub repository lookup failed (${repoRes.status}).`);
  }
  const repoJson = await repoRes.json();
  const isPrivate = Boolean(repoJson?.private);
  if (!branch) {
    branch = String(repoJson?.default_branch || "main");
  }

  if (!commitSha) {
    const refRes = await fetchImpl(
      `${GITHUB_API}/repos/${encodeURIComponent(targetOwner)}/${encodeURIComponent(targetRepo)}/git/ref/heads/${encodeURIComponent(branch)}`,
      { headers }
    );
    if (refRes.ok) {
      const refJson = await refRes.json();
      commitSha = String(refJson?.object?.sha || "");
    }
  }

  const treeRef = commitSha || branch;
  const treeRes = await fetchImpl(
    `${GITHUB_API}/repos/${encodeURIComponent(targetOwner)}/${encodeURIComponent(targetRepo)}/git/trees/${encodeURIComponent(treeRef)}?recursive=1`,
    { headers }
  );
  if (!treeRes.ok) {
    throw new Error(`GitHub tree lookup failed (${treeRes.status}) for ${targetOwner}/${targetRepo}@${treeRef}.`);
  }
  const treeJson = await treeRes.json();
  const rawEntries = Array.isArray(treeJson?.tree) ? treeJson.tree : [];
  const subdirPrefix = spec.subdir ? `${spec.subdir}${SLASH}` : "";

  const selected = [];
  const skipped = [];
  const cap = Math.max(1, Math.min(300, Number(maxFiles) || DEFAULT_MAX_FILES));

  for (const item of rawEntries) {
    if (!item || item.type !== "blob" || typeof item.path !== "string" || typeof item.sha !== "string") {
      continue;
    }
    const cleanFull = cleanRelativePath(item.path);
    if (subdirPrefix) {
      if (!cleanFull.startsWith(subdirPrefix)) {continue;}
    }
    const localPath = subdirPrefix ? cleanFull.slice(subdirPrefix.length) : cleanFull;
    const skipReason = shouldSkipRepoPath(localPath, item.size, maxFileBytes);
    if (skipReason) {
      skipped.push({ path: localPath, reason: skipReason });
      continue;
    }
    if (selected.length >= cap) {
      skipped.push({ path: localPath, reason: "file-limit" });
      continue;
    }
    selected.push({ path: localPath, sha: item.sha, size: Number(item.size || 0) });
  }

  const fileMap = new Map();
  const baseBlobs = {};
  let cursor = 0;

  async function blobWorker() {
    while (cursor < selected.length) {
      const idx = cursor;
      cursor += 1;
      const entry = selected[idx];
      const blobRes = await fetchImpl(
        `${GITHUB_API}/repos/${encodeURIComponent(targetOwner)}/${encodeURIComponent(targetRepo)}/git/blobs/${encodeURIComponent(entry.sha)}`,
        { headers }
      );
      if (!blobRes.ok) {
        skipped.push({ path: entry.path, reason: `blob-http-${blobRes.status}` });
        continue;
      }
      const blobJson = await blobRes.json();
      const bytes =
        blobJson?.encoding === "base64"
          ? decodeBase64ToBytes(blobJson.content)
          : new TextEncoder().encode(String(blobJson?.content || ""));
      const text = bytesToTextOrNull(bytes);
      if (text === null) {
        skipped.push({ path: entry.path, reason: "binary-content" });
        continue;
      }
      fileMap.set(entry.path, text);
      baseBlobs[entry.path] = entry.sha;
    }
  }

  const workerCount = Math.min(BLOB_FETCH_CONCURRENCY, Math.max(1, selected.length));
  await Promise.all(Array.from({ length: workerCount }, () => blobWorker()));

  const originMeta = {
    provider: "github",
    owner: targetOwner,
    repo: targetRepo,
    slug: `${targetOwner}/${targetRepo}`,
    branch,
    baseSha: commitSha || String(treeJson?.sha || ""),
    treeSha: String(treeJson?.sha || ""),
    subdir: spec.subdir,
    prNumber: spec.prNumber,
    private: isPrivate,
    importedAt: new Date().toISOString(),
    baseBlobs,
  };
  fileMap.set(GITHUB_ORIGIN_PATH, JSON.stringify(originMeta, null, 2) + "\n");

  const preview = detectPreviewEntrypoint(fileMap);
  return {
    ok: true,
    originMeta,
    fileMap,
    files: [...fileMap.keys()].filter((p) => p !== GITHUB_ORIGIN_PATH).sort((a, b) => a.localeCompare(b)),
    skipped,
    preview,
  };
}

export function readOriginMetaFromWorkspace(fileMap) {
  const map = toNormalizedFileMap(fileMap);
  const raw = map.get(GITHUB_ORIGIN_PATH);
  if (!raw) {return null;}
  try {
    const text = typeof raw === "string" ? raw : new TextDecoder().decode(toBytes(raw));
    const parsed = JSON.parse(text);
    if (!parsed || parsed.provider !== "github" || !parsed.owner || !parsed.repo) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function computeGitHubWorkspaceDiff(fileMap, originMeta) {
  const map = toNormalizedFileMap(fileMap);
  const baseBlobs = originMeta?.baseBlobs && typeof originMeta.baseBlobs === "object" ? originMeta.baseBlobs : {};
  const added = [];
  const modified = [];
  const deleted = [];
  const currentKeys = new Set();

  for (const [path, rawVal] of map.entries()) {
    if (!path || path.startsWith(".spore/")) {continue;}
    currentKeys.add(path);
    const bytes = toBytes(rawVal);
    const { hash: oid } = await hashGitObject("blob", bytes);
    const baseOid = baseBlobs[path];
    if (!baseOid) {
      added.push({ path, sha: oid, bytes: bytes.byteLength });
    } else if (baseOid !== oid) {
      modified.push({ path, sha: oid, baseSha: baseOid, bytes: bytes.byteLength });
    }
  }

  for (const basePath of Object.keys(baseBlobs)) {
    const clean = cleanRelativePath(basePath);
    if (!currentKeys.has(clean)) {
      deleted.push({ path: clean, baseSha: baseBlobs[basePath] });
    }
  }

  added.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  modified.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  deleted.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  return {
    added,
    modified,
    deleted,
    totalChanges: added.length + modified.length + deleted.length,
  };
}

export function scanWorkspaceForSecrets(fileMap, paths) {
  const map = toNormalizedFileMap(fileMap);
  const violations = [];
  for (const rawPath of paths) {
    const path = cleanRelativePath(rawPath);
    const base = path.split(SLASH).pop() || "";
    if (SECRET_FILE_BASENAMES.has(base.toLowerCase())) {
      violations.push({ path, rule: "secret-file", detail: `Refusing to sync sensitive file ${base}.` });
      continue;
    }
    const rawVal = map.get(path);
    if (rawVal === undefined) {continue;}
    const text = typeof rawVal === "string" ? rawVal : bytesToTextOrNull(toBytes(rawVal));
    if (!text) {continue;}
    for (const rule of SECRET_PATTERNS) {
      if (rule.pattern.test(text)) {
        violations.push({ path, rule: rule.name, detail: `Potential secret matched ${rule.name} in ${path}.` });
      }
    }
  }
  return violations;
}

function hasContainerSpec(fileMap, paths) {
  for (const rawPath of paths) {
    const path = cleanRelativePath(rawPath);
    const lower = path.toLowerCase();
    const base = lower.split(SLASH).pop() || "";
    if (base === "dockerfile" || base.startsWith("dockerfile.") || base.startsWith("docker-compose")) {
      return `Container file ${path} violates Spore zero-container policy.`;
    }
  }
  return null;
}

export async function runSyncProofGate({
  fileMap,
  diff,
  env,
  boxName = "box",
  origin = "",
  requireScout = false,
}) {
  const touchedPaths = [...diff.added.map((x) => x.path), ...diff.modified.map((x) => x.path)];
  const reasons = [];
  const checks = [];

  if (diff.totalChanges === 0) {
    reasons.push("No workspace changes detected against the imported GitHub commit.");
    checks.push({ id: "non-empty-diff", passed: false, detail: "0 changed files." });
  } else {
    checks.push({ id: "non-empty-diff", passed: true, detail: `${diff.totalChanges} changed file(s).` });
  }

  const secretViolations = scanWorkspaceForSecrets(fileMap, touchedPaths);
  if (secretViolations.length > 0) {
    for (const v of secretViolations) {reasons.push(v.detail);}
    checks.push({ id: "zero-secrets", passed: false, detail: `${secretViolations.length} secret violation(s).` });
  } else {
    checks.push({ id: "zero-secrets", passed: true, detail: "No secrets or .env/.dev.vars files in diff." });
  }

  const containerReason = hasContainerSpec(fileMap, touchedPaths);
  if (containerReason) {
    reasons.push(containerReason);
    checks.push({ id: "zero-containers", passed: false, detail: containerReason });
  } else {
    checks.push({ id: "zero-containers", passed: true, detail: "Zero container files in diff." });
  }

  let scout = null;
  if (requireScout) {
    scout = await runSporeScoutCheck({
      env,
      boxName,
      fileMap,
      origin,
      preferBrowser: false,
    });
    const high = Number(scout?.summary?.high || 0);
    if (high > 0) {
      reasons.push(`Scout gate failed with ${high} high-severity issue(s) (grade ${scout.grade}).`);
      checks.push({ id: "scout-zero-inference", passed: false, detail: `Grade ${scout.grade}, ${high} high.` });
    } else {
      checks.push({ id: "scout-zero-inference", passed: true, detail: `Grade ${scout.grade}, 0 high issues.` });
    }
  }

  return {
    ok: reasons.length === 0,
    checks,
    reasons,
    scout,
  };
}

export async function syncWorkspaceToGitHub({
  fileMap,
  originMeta,
  targetBranch = "",
  commitMessage = "",
  openPr = false,
  prTitle = "",
  prBody = "",
  dryRun = true,
  token = "",
  env = {},
  boxName = "box",
  origin = "",
  requireScout = false,
  fetchImpl = fetch,
}) {
  const meta = originMeta || readOriginMetaFromWorkspace(fileMap);
  if (!meta) {
    return {
      ok: false,
      status: 400,
      error: "This workspace was not imported from GitHub (.spore/github-origin.json missing).",
    };
  }

  const diff = await computeGitHubWorkspaceDiff(fileMap, meta);
  const proof = await runSyncProofGate({ fileMap, diff, env, boxName, origin, requireScout });
  const branch = sanitizeBranchName(
    targetBranch || `spore/${String(boxName || "box").replaceAll(/[^a-z0-9-]/gi, "-")}`
  );
  const message =
    String(commitMessage || "").trim() ||
    `spore(${boxName}): update ${diff.totalChanges} file${diff.totalChanges === 1 ? "" : "s"}`;

  if (!proof.ok) {
    return {
      ok: false,
      status: 422,
      dryRun: Boolean(dryRun),
      repo: meta.slug,
      baseBranch: meta.branch,
      targetBranch: branch,
      diff,
      proof,
      error: proof.reasons[0] || "Sync proof gate failed.",
    };
  }

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      repo: meta.slug,
      baseBranch: meta.branch,
      baseSha: meta.baseSha,
      targetBranch: branch,
      commitMessage: message,
      openPr: Boolean(openPr),
      diff,
      proof,
    };
  }

  const cleanToken = String(token || env?.GITHUB_TOKEN || "").trim();
  if (!cleanToken) {
    return {
      ok: false,
      status: 401,
      dryRun: false,
      repo: meta.slug,
      targetBranch: branch,
      diff,
      proof,
      error: "Host-side GitHub token required to push (pass X-GitHub-Token header or configure GITHUB_TOKEN).",
    };
  }

  const headers = { ...buildGitHubHeaders(cleanToken), "content-type": "application/json" };
  const repoBase = `${GITHUB_API}/repos/${encodeURIComponent(meta.owner)}/${encodeURIComponent(meta.repo)}`;
  const subdirPrefix = meta.subdir ? `${cleanRelativePath(meta.subdir)}${SLASH}` : "";

  const baseCommitRes = await fetchImpl(`${repoBase}/git/commits/${encodeURIComponent(meta.baseSha)}`, { headers });
  if (!baseCommitRes.ok) {
    return {
      ok: false,
      status: 502,
      error: `Failed to read base commit ${meta.baseSha} (${baseCommitRes.status}).`,
    };
  }
  const baseCommitJson = await baseCommitRes.json();
  const baseTreeSha = String(baseCommitJson?.tree?.sha || meta.treeSha || "");

  const normalizedMap = toNormalizedFileMap(fileMap);
  const treeItems = [];
  for (const entry of [...diff.added, ...diff.modified]) {
    const rawVal = normalizedMap.get(entry.path);
    const blobRes = await fetchImpl(`${repoBase}/git/blobs`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        content: encodeBytesToBase64(toBytes(rawVal)),
        encoding: "base64",
      }),
    });
    if (!blobRes.ok) {
      return { ok: false, status: 502, error: `Failed to upload blob for ${entry.path} (${blobRes.status}).` };
    }
    const blobJson = await blobRes.json();
    treeItems.push({
      path: `${subdirPrefix}${entry.path}`,
      mode: "100644",
      type: "blob",
      sha: blobJson.sha,
    });
  }
  for (const entry of diff.deleted) {
    treeItems.push({
      path: `${subdirPrefix}${entry.path}`,
      mode: "100644",
      type: "blob",
      sha: null,
    });
  }

  const newTreeRes = await fetchImpl(`${repoBase}/git/trees`, {
    method: "POST",
    headers,
    body: JSON.stringify({ base_tree: baseTreeSha, tree: treeItems }),
  });
  if (!newTreeRes.ok) {
    return { ok: false, status: 502, error: `Failed to create GitHub tree (${newTreeRes.status}).` };
  }
  const newTreeJson = await newTreeRes.json();

  const newCommitRes = await fetchImpl(`${repoBase}/git/commits`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      message,
      tree: newTreeJson.sha,
      parents: [meta.baseSha],
    }),
  });
  if (!newCommitRes.ok) {
    return { ok: false, status: 502, error: `Failed to create GitHub commit (${newCommitRes.status}).` };
  }
  const newCommitJson = await newCommitRes.json();
  const commitSha = String(newCommitJson.sha);

  const createRefRes = await fetchImpl(`${repoBase}/git/refs`, {
    method: "POST",
    headers,
    body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: commitSha }),
  });
  if (createRefRes.status === 422) {
    const patchRefRes = await fetchImpl(`${repoBase}/git/refs/heads/${encodeURIComponent(branch)}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ sha: commitSha, force: false }),
    });
    if (!patchRefRes.ok) {
      return { ok: false, status: 409, error: `Branch ${branch} could not be fast-forwarded (${patchRefRes.status}).` };
    }
  } else if (!createRefRes.ok) {
    return { ok: false, status: 502, error: `Failed to create branch ${branch} (${createRefRes.status}).` };
  }

  let prUrl = null;
  let prNumber = null;
  if (openPr) {
    const cleanOrigin = String(origin || "").replace(/\/+$/, "");
    const liveUrl = cleanOrigin ? `${cleanOrigin}/app/${encodeURIComponent(boxName)}/` : "";
    const defaultBody = [
      `Synced from private Spore workspace \`${boxName}\` after passing Spore proof gates.`,
      "",
      `- Diff: +${diff.added.length} added, ~${diff.modified.length} modified, -${diff.deleted.length} deleted`,
      ...proof.checks.map((c) => `- Proof \`${c.id}\`: ${c.passed ? "PASS" : "FAIL"} (${c.detail})`),
      ...(liveUrl ? [`- Live preview: ${liveUrl}`] : []),
    ].join("\n");
    const prRes = await fetchImpl(`${repoBase}/pulls`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        title: String(prTitle || "").trim() || message,
        head: branch,
        base: meta.branch,
        body: String(prBody || "").trim() || defaultBody,
        draft: true,
      }),
    });
    if (prRes.ok) {
      const prJson = await prRes.json();
      prUrl = String(prJson?.html_url || "");
      prNumber = Number(prJson?.number || 0) || null;
    }
  }

  return {
    ok: true,
    dryRun: false,
    repo: meta.slug,
    baseBranch: meta.branch,
    targetBranch: branch,
    commitSha,
    commitUrl: `https:${SLASHES}github.com/${meta.slug}/commit/${commitSha}`,
    prUrl,
    prNumber,
    diff,
    proof,
  };
}
