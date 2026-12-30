import { buildPackfile, buildWorkspaceGitObjects, pktLine } from "./git-smart-http.mjs";
import { readArtifactsBranchSnapshot } from "./artifacts-sdk.mjs";

const ENC = new TextEncoder();
const ZERO_OID = "0".repeat(40);
const SAFE_REPO_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;

export async function repoKey(id) {
  if (typeof id !== "string" || !id || !id.isWellFormed() || /[\s\p{Cc}]/u.test(id)) {
    throw new TypeError("Invalid repository identity");
  }
  const hash = await crypto.subtle.digest("SHA-256", ENC.encode(id));
  return "spore-" + Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function resolveArtifactsRepoName({ boxName, repoId } = {}) {
  if (typeof repoId === "string" && repoId.trim()) {
    return repoKey(repoId.trim());
  }
  return toArtifactsRepoName(boxName);
}

export function isArtifactsBound(env) {
  return Boolean(
    env?.ARTIFACTS &&
      typeof env.ARTIFACTS.get === "function" &&
      typeof env.ARTIFACTS.create === "function"
  );
}

export function toArtifactsRepoName(rawBox) {
  const raw = String(rawBox || "")
    .trim()
    .replace(/\.git$/i, "");
  const cleaned = raw
    .replaceAll(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^[^a-zA-Z0-9]+/, "")
    .slice(0, 100);
  if (cleaned && SAFE_REPO_RE.test(cleaned)) {return cleaned;}
  return "spore-repo";
}

function buildArtifactsBasicAuth(token) {
  return `Basic ${btoa(`x-access-token:${String(token || "")}`)}`;
}

function normalizeRemoteBase(remote) {
  return String(remote || "").trim().replace(/\/+$/, "");
}

function toPlainFileEntries(fileMap) {
  if (!fileMap) {return {};}
  const entries = fileMap instanceof Map ? Array.from(fileMap.entries()) : Object.entries(fileMap);
  const out = {};
  for (const [k, v] of entries) {
    const clean = String(k || "").replace(/^\/+/, "");
    if (!clean || clean.startsWith(".git/")) {continue;}
    if (v instanceof Uint8Array) {
      out[clean] = v;
    } else if (typeof v === "string") {
      out[clean] = ENC.encode(v);
    }
  }
  return out;
}

function isNotFoundError(err) {
  if (!err) {return false;}
  const code = String(err?.code || "").toUpperCase();
  const msg = String(err?.message || err || "").toLowerCase();
  return code === "NOT_FOUND" || msg.includes("not_found") || msg.includes("not found") || msg.includes("404");
}

export async function ensureArtifactsRepo(env, boxName, { description = "", defaultBranch = "main", repoId = "" } = {}) {
  if (!isArtifactsBound(env)) {
    return { ok: false, error: "ARTIFACTS binding is not configured." };
  }
  const repoName = await resolveArtifactsRepoName({ boxName, repoId });
  try {
    const repo = await env.ARTIFACTS.get(repoName);
    const info = await repo.info();
    return { ok: true, created: false, repoName, repo, info, initialToken: null };
  } catch (err) {
    if (!isNotFoundError(err)) {
      return { ok: false, repoName, error: String(err?.message || err) };
    }
  }
  try {
    const created = await env.ARTIFACTS.create(repoName, {
      description: String(description || `Spore repository ${repoName}`).slice(0, 240),
      setDefaultBranch: String(defaultBranch || "main"),
    });
    const repo = await env.ARTIFACTS.get(repoName);
    const info = await repo.info().catch(() => ({
      id: created?.id || repoName,
      name: created?.name || repoName,
      defaultBranch: created?.defaultBranch || defaultBranch || "main",
      remote: created?.remote || "",
      description: created?.description || description || "",
    }));
    const tokenPlaintext =
      typeof created?.token === "string"
        ? created.token
        : typeof created?.token?.plaintext === "string"
          ? created.token.plaintext
          : typeof created?.token?.token === "string"
            ? created.token.token
            : null;
    return { ok: true, created: true, repoName, repo, info, initialToken: tokenPlaintext };
  } catch (err) {
    const repo = await env.ARTIFACTS.get(repoName).catch(() => null);
    if (repo) {
      const info = await repo.info().catch(() => null);
      if (info) {
        return { ok: true, created: false, repoName, repo, info, initialToken: null };
      }
    }
    return { ok: false, repoName, error: String(err?.message || err) };
  }
}

export async function seedArtifactsRepoFromFiles({
  repo,
  info,
  token,
  fileMap,
  fetchImpl = globalThis.fetch,
}) {
  const files = toPlainFileEntries(fileMap);
  const paths = Object.keys(files);
  if (paths.length === 0) {return { seeded: false, reason: "empty" };}
  const remoteBase = normalizeRemoteBase(info?.remote);
  if (!remoteBase || !token) {return { seeded: false, reason: "missing-remote" };}

  const existingLog = await repo.log({ limit: 1 }).catch(() => []);
  if (Array.isArray(existingLog) && existingLog.length > 0) {
    return { seeded: false, reason: "non-empty", headOid: existingLog[0].hash };
  }

  const branch = String(info?.defaultBranch || "main");
  const built = await buildWorkspaceGitObjects(files, {
    message: "Initial Spore workspace snapshot",
    author: "Spore",
    email: "spore@customer0.dev",
  });
  const packBytes = await buildPackfile(built.objects);
  const cmdHeader = ENC.encode(`${pktLine(`${ZERO_OID} ${built.headOid} refs/heads/${branch}\0report-status\n`)}0000`);
  const body = new Uint8Array(cmdHeader.length + packBytes.length);
  body.set(cmdHeader, 0);
  body.set(packBytes, cmdHeader.length);

  const headers = new Headers();
  headers.set("authorization", buildArtifactsBasicAuth(token));
  headers.set("content-type", "application/x-git-receive-pack-request");
  const res = await fetchImpl(`${remoteBase}/git-receive-pack`, {
    method: "POST",
    headers,
    body,
  });
  return { seeded: res.ok, status: res.status, headOid: built.headOid, fileCount: paths.length };
}


export async function readArtifactsTreePaths({ repo, ref = "main", maxFiles = 10000 }) {
  if (typeof repo?.readTreeAtPath === "function") {
    const entriesOut = [];
    let cursor = undefined;
    let truncated = false;
    let okFast = false;
    for (let page = 0; page < 20 && entriesOut.length < maxFiles; page += 1) {
      const listing = await repo.readTreeAtPath({
        ref,
        path: "",
        recursive: true,
        limit: Math.min(1000, maxFiles - entriesOut.length),
        ...(cursor ? { cursor } : {}),
      }).catch(() => null);
      if (!listing || !Array.isArray(listing.entries)) {break;}
      okFast = true;
      for (const entry of listing.entries) {
        if (entriesOut.length >= maxFiles) {
          truncated = true;
          break;
        }
        const rel = String(entry?.path || "").replace(/^\/+/, "");
        if (!rel || rel === ".git" || rel.startsWith(".git/") || rel.includes("..")) {continue;}
        if (entry.type === "blob" || entry.type === "exec") {
          entriesOut.push({
            path: rel,
            hash: String(entry.hash || ""),
            size: Number(entry.size || 0),
          });
        }
      }
      if (!listing.cursor || !listing.truncated) {
        truncated = truncated || Boolean(listing.truncated);
        break;
      }
      cursor = listing.cursor;
    }
    if (okFast && entriesOut.length > 0) {
      return { ok: true, headOid: "", commit: null, entries: entriesOut, truncated };
    }
  }
  const commits = await repo.log({ ref, limit: 1 }).catch(() => []);
  if (!Array.isArray(commits) || commits.length === 0) {
    return { ok: true, headOid: "", commit: null, entries: [] };
  }
  const head = commits[0];
  const rootTreeHash = String(head?.treeHash || "");
  if (!rootTreeHash) {return { ok: false, headOid: "", commit: head, entries: [] };}
  const entriesOut = [];
  let truncated = false;

  async function walk(treeHash, prefix) {
    if (entriesOut.length >= maxFiles) {
      truncated = true;
      return;
    }
    const list = await repo.readTree(treeHash).catch(() => null);
    if (!Array.isArray(list)) {return;}
    const subdirs = [];
    for (const entry of list) {
      if (entriesOut.length >= maxFiles) {
        truncated = true;
        return;
      }
      const name = String(entry?.name || "");
      if (!name || name === ".git" || name.includes("..")) {continue;}
      const rel = prefix ? `${prefix}/${name}` : name;
      if (entry.type === "tree") {
        subdirs.push([entry.hash, rel]);
      } else if (entry.type === "blob" || entry.type === "exec") {
        entriesOut.push({
          path: rel,
          hash: String(entry.hash || ""),
          size: Number(entry.size || 0),
        });
      }
    }
    for (let i = 0; i < subdirs.length && !truncated; i += 8) {
      await Promise.all(subdirs.slice(i, i + 8).map(([h, p]) => walk(h, p)));
    }
  }

  await walk(rootTreeHash, "");
  return { ok: true, headOid: String(head.hash || ""), commit: head, entries: entriesOut, truncated };
}

export async function readArtifactsFileBlob({ repo, ref = "main", path = "", maxFileBytes = 10 * 1024 * 1024 }) {
  const cleanPath = String(path || "").replace(/^\/+/, "");
  if (!cleanPath || cleanPath.includes("..")) {return null;}
  if (typeof repo?.readFile === "function") {
    const directBlob = await repo.readFile({ ref, path: cleanPath }).catch(() => null);
    if (directBlob) {
      const directBytes = new Uint8Array(await directBlob.arrayBuffer());
      if (directBytes.length <= maxFileBytes) {return directBytes;}
      return null;
    }
  }
  const segments = cleanPath.split("/").filter(Boolean);
  if (segments.length === 0) {return null;}
  const commits = await repo.log({ ref, limit: 1 }).catch(() => []);
  if (!Array.isArray(commits) || commits.length === 0) {return null;}
  let curHash = String(commits[0]?.treeHash || "");
  if (!curHash) {return null;}
  for (let i = 0; i < segments.length - 1; i += 1) {
    const list = await repo.readTree(curHash).catch(() => null);
    if (!Array.isArray(list)) {return null;}
    const match = list.find((e) => e && e.name === segments[i] && e.type === "tree");
    if (!match?.hash) {return null;}
    curHash = match.hash;
  }
  const leafList = await repo.readTree(curHash).catch(() => null);
  if (!Array.isArray(leafList)) {return null;}
  const leafName = segments[segments.length - 1];
  const entry = leafList.find((e) => e && e.name === leafName && (e.type === "blob" || e.type === "exec"));
  if (!entry?.hash) {return null;}
  const blob = await repo.readBlob(entry.hash).catch(() => null);
  if (!blob) {return null;}
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes.length > maxFileBytes) {return null;}
  return bytes;
}

export async function readArtifactsTreeFiles({ repo, ref = "main", maxFiles = 500, maxFileBytes = 2 * 1024 * 1024, skipOversized = false, concurrency = 16 }) {
  const commits = await repo.log({ ref, limit: 1 }).catch(() => []);
  if (!Array.isArray(commits) || commits.length === 0) {
    return { ok: true, headOid: "", commit: null, files: {} };
  }
  const head = commits[0];
  const rootTreeHash = String(head?.treeHash || "");
  if (!rootTreeHash) {
    throw new Error("Missing root tree");
  }
  const blobTasks = [];

  async function walk(treeHash, prefix) {
    if (blobTasks.length >= maxFiles) {throw new Error("Incomplete tree");}
    const entries = await repo.readTree(treeHash).catch(() => null);
    if (!Array.isArray(entries)) {throw new Error("Incomplete tree");}
    for (const entry of entries) {
      if (blobTasks.length >= maxFiles) {throw new Error("Tree exceeds file limit");}
      const name = String(entry?.name || "");
      if (!name || name === ".git" || name.includes("..")) {throw new Error("Incomplete file");}
      const rel = prefix ? `${prefix}/${name}` : name;
      if (entry.type === "tree") {
        await walk(entry.hash, rel);
      } else if (entry.type === "blob" || entry.type === "exec") {
        blobTasks.push({ rel, hash: entry.hash });
      } else {throw new Error("Unsupported tree entry");}
    }
  }

  await walk(rootTreeHash, "");
  const files = Object.create(null);
  const step = Math.max(1, Math.min(32, Number(concurrency) || 16));
  for (let i = 0; i < blobTasks.length; i += step) {
    const chunk = blobTasks.slice(i, i + step);
    const results = await Promise.all(
      chunk.map(async (item) => {
        const blob = await repo.readBlob(item.hash).catch(() => null);
        if (!blob) {throw new Error("Incomplete file");}
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (bytes.length > maxFileBytes) {
          if (skipOversized) {return null;}
          throw new Error("Incomplete file");
        }
        return { rel: item.rel, bytes };
      })
    );
    for (const r of results) {
      if (r) {files[r.rel] = r.bytes;}
    }
  }
  return { ok: true, headOid: String(head.hash || ""), commit: head, files };
}

export async function proxyArtifactsGitHttp({
  env,
  boxName,
  repoId = "",
  action,
  request,
  url,
  isWrite,
  refUpdates = null,
  seedFileMap = null,
  onSyncWorkspace = null,
  fetchImpl = globalThis.fetch,
}) {
  const ensured = await ensureArtifactsRepo(env, boxName, { repoId });
  if (!ensured.ok || !ensured.repo || !ensured.info?.remote) {
    return { ok: false, fallback: true, error: ensured.error || "Artifacts repo unavailable" };
  }
  const { repo, info, repoName } = ensured;
  const remoteBase = normalizeRemoteBase(info.remote);
  let tokenPlaintext = ensured.initialToken;
  if (!tokenPlaintext) {
    const tok = await repo.createToken(isWrite ? "write" : "read", 300).catch(() => null);
    tokenPlaintext = tok?.token || tok?.plaintext || "";
  }
  if (!tokenPlaintext) {
    return { ok: false, fallback: true, error: "Could not mint scoped Artifacts token" };
  }

  if (!isWrite && seedFileMap) {
    let writeToken = tokenPlaintext;
    if (!ensured.initialToken) {
      const wt = await repo.createToken("write", 120).catch(() => null);
      writeToken = wt?.token || wt?.plaintext || "";
    }
    if (writeToken) {
      await seedArtifactsRepoFromFiles({ repo, info, token: writeToken, fileMap: seedFileMap, fetchImpl }).catch(() => null);
    }
  }

  const targetUrl = `${remoteBase}/${action}${url.search || ""}`;
  const upstreamHeaders = new Headers();
  upstreamHeaders.set("authorization", buildArtifactsBasicAuth(tokenPlaintext));
  const contentType = request.headers.get("content-type");
  if (contentType) {upstreamHeaders.set("content-type", contentType);}
  const gitProto = request.headers.get("git-protocol");
  if (gitProto) {upstreamHeaders.set("git-protocol", gitProto);}
  const accept = request.headers.get("accept");
  if (accept) {upstreamHeaders.set("accept", accept);}
  const contentEncoding = request.headers.get("content-encoding");
  if (contentEncoding) {upstreamHeaders.set("content-encoding", contentEncoding);}

  const init = {
    method: request.method,
    headers: upstreamHeaders,
  };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = await request.arrayBuffer();
  }

  const upstreamRes = await fetchImpl(targetUrl, init);
  const resHeaders = new Headers();
  const resType = upstreamRes.headers.get("content-type");
  if (resType) {resHeaders.set("content-type", resType);}
  resHeaders.set("cache-control", "no-store");
  resHeaders.set("x-spore-git-backend", "cloudflare-artifacts");
  resHeaders.set("x-spore-artifacts-repo", repoName);

  const responseBytes = await upstreamRes.arrayBuffer();

  if (action === "git-receive-pack" && upstreamRes.ok && typeof onSyncWorkspace === "function") {
    const defaultBranch = String(info.defaultBranch || "main");
    const defaultRef = `refs/heads/${defaultBranch}`;
    const updates = Array.isArray(refUpdates) ? refUpdates : [];
    const touchedDefault = updates.length === 0 || updates.some((u) => u?.ref === defaultRef);
    const reportText = new TextDecoder().decode(responseBytes);
    const pushFailed = reportText.includes("unpack ") && !reportText.includes("unpack ok");
    const refRejected = reportText.includes(`ng ${defaultRef}`);
    if (touchedDefault && !pushFailed && !refRejected) {
      if (onSyncWorkspace.length === 0 || typeof onSyncWorkspace.deferred === "boolean") {
        await onSyncWorkspace({ defaultBranch, updatedRefs: updates, repoName }).catch(() => null);
      } else {
        const synced = await readArtifactsTreeFiles({
          repo,
          ref: defaultBranch,
          maxFiles: 1000,
          maxFileBytes: 1500 * 1024,
          skipOversized: true,
        }).catch(() => null);
        if (synced && synced.ok && synced.headOid) {
          await onSyncWorkspace({ ...synced, defaultBranch, updatedRefs: updates }).catch(() => null);
        }
      }
    }
  }

  return {
    ok: true,
    repoName,
    response: new Response(responseBytes, {
      status: upstreamRes.status,
      headers: resHeaders,
    }),
  };
}

export async function forkArtifactsRepo(env, sourceBox, targetBox, opts = {}) {
  if (!isArtifactsBound(env)) {return { ok: false, skipped: true };}
  const { sourceRepoId = "", targetRepoId = "", ...forkOpts } = opts || {};
  const sourceName = await resolveArtifactsRepoName({ boxName: sourceBox, repoId: sourceRepoId });
  const targetName = await resolveArtifactsRepoName({ boxName: targetBox, repoId: targetRepoId });
  try {
    const sourceRepo = await env.ARTIFACTS.get(sourceName);
    await sourceRepo.info();
    const forked = await sourceRepo.fork(targetName, forkOpts);
    return { ok: true, sourceName, targetName, remote: forked?.remote || "" };
  } catch (err) {
    return { ok: false, sourceName, targetName, error: String(err?.message || err) };
  }
}

export async function importRemoteToArtifacts(env, { url, branch, depth, boxName, repoId = "", description = "" }) {
  if (!isArtifactsBound(env)) {return { ok: false, skipped: true };}
  const repoName = await resolveArtifactsRepoName({ boxName, repoId });
  try {
    const imported = await env.ARTIFACTS.import({
      source: {
        url: String(url),
        ...(branch ? { branch: String(branch) } : {}),
        ...(typeof depth === "number" && depth > 0 ? { depth } : {}),
      },
      target: {
        name: repoName,
        opts: { description: String(description || `Imported into Spore ${repoName}`).slice(0, 240) },
      },
    });
    return {
      ok: true,
      repoName,
      remote: imported?.remote || "",
      defaultBranch: imported?.defaultBranch || branch || "main",
    };
  } catch (err) {
    return { ok: false, repoName, error: String(err?.message || err) };
  }
}

export async function getArtifactsGitStatus(env, boxName, { ref, limit = 15, repoId = "" } = {}) {
  if (!isArtifactsBound(env)) {
    return { ok: true, backend: "workspace-snapshot", artifactsBound: false, exists: false, commits: [] };
  }
  const repoName = await resolveArtifactsRepoName({ boxName, repoId });
  try {
    const repo = await env.ARTIFACTS.get(repoName);
    const info = await repo.info();
    const sdkSnapshot = await readArtifactsBranchSnapshot({
      binding: env.ARTIFACTS,
      repoName,
      branch: ref,
      limit,
    }).catch(() => null);
    const commits = sdkSnapshot?.ok
      ? sdkSnapshot.commits
      : await repo
          .log({ ref: ref || info.defaultBranch || "main", limit: Math.max(1, Math.min(50, Number(limit || 15))) })
          .catch(() => []);
    return {
      ok: true,
      backend: "cloudflare-artifacts",
      artifactsBound: true,
      sdkUsed: Boolean(sdkSnapshot?.ok),
      exists: true,
      repoName,
      defaultBranch: sdkSnapshot?.ok ? sdkSnapshot.defaultBranch || info.defaultBranch || "main" : info.defaultBranch || "main",
      remote: info.remote || "",
      lastPushAt: info.lastPushAt || null,
      createdAt: info.createdAt || null,
      updatedAt: info.updatedAt || null,
      ...(sdkSnapshot?.ok ? { branches: sdkSnapshot.branches, tags: sdkSnapshot.tags, headOid: sdkSnapshot.headOid } : {}),
      commits: Array.isArray(commits)
        ? commits.map((c) => ({
            hash: c.hash,
            treeHash: c.treeHash,
            message: c.message,
            author: c.author,
            parents: c.parents || [],
            authoredAt: c.authoredAt,
            committedAt: c.committedAt,
          }))
        : [],
    };
  } catch (err) {
    if (isNotFoundError(err)) {
      return {
        ok: true,
        backend: "cloudflare-artifacts",
        artifactsBound: true,
        exists: false,
        repoName,
        commits: [],
      };
    }
    return {
      ok: false,
      backend: "cloudflare-artifacts",
      artifactsBound: true,
      repoName,
      error: String(err?.message || err),
    };
  }
}

export async function mintArtifactsGitToken(env, boxName, { scope = "write", ttl = 3600, repoId = "" } = {}) {
  const ensured = await ensureArtifactsRepo(env, boxName, { repoId });
  if (!ensured.ok || !ensured.repo) {
    return { ok: false, error: ensured.error || "Artifacts repo unavailable" };
  }
  const cleanScope = scope === "read" ? "read" : "write";
  const clampedTtl = Math.max(60, Math.min(86400 * 30, Math.floor(Number(ttl || 3600))));
  const tok = await ensured.repo.createToken(cleanScope, clampedTtl);
  return {
    ok: true,
    repoName: ensured.repoName,
    remote: ensured.info?.remote || "",
    scope: tok.scope || cleanScope,
    id: tok.id,
    token: tok.token || tok.plaintext,
    expiresAt: tok.expiresAt,
  };
}


export async function commitWorkspaceFilesToArtifacts({
  env,
  boxName,
  repoId = "",
  fileMap,
  message = "Spore board update",
  author = "Spore",
  email = "spore@customer0.dev",
  branch = "main",
  fetchImpl = globalThis.fetch,
}) {
  if (!isArtifactsBound(env)) {return { ok: false, reason: "unbound" };}
  const ensured = await ensureArtifactsRepo(env, boxName, { repoId, defaultBranch: branch });
  if (!ensured.ok || !ensured.repo) {return { ok: false, reason: ensured.error || "ensure-failed" };}
  const remoteBase = normalizeRemoteBase(ensured.info?.remote);
  const minted = await mintArtifactsGitToken(env, boxName, { scope: "write", ttl: 300, repoId }).catch(() => null);
  const token = minted?.token || "";
  if (!remoteBase || !token) {return { ok: false, reason: "missing-remote-or-token" };}
  const files = toPlainFileEntries(fileMap);
  if (Object.keys(files).length === 0) {return { ok: false, reason: "empty" };}
  const targetBranch = String(branch || ensured.info?.defaultBranch || "main");
  const existingLog = await ensured.repo.log({ ref: targetBranch, limit: 1 }).catch(() => []);
  const oldOid = Array.isArray(existingLog) && existingLog[0]?.hash ? String(existingLog[0].hash) : ZERO_OID;
  const built = await buildWorkspaceGitObjects(files, {
    message,
    author,
    email,
    ...(oldOid !== ZERO_OID ? { parent: oldOid } : {}),
  });
  const packBytes = await buildPackfile(built.objects);
  const cmdHeader = ENC.encode(`${pktLine(`${oldOid} ${built.headOid} refs/heads/${targetBranch}\0report-status\n`)}0000`);
  const body = new Uint8Array(cmdHeader.length + packBytes.length);
  body.set(cmdHeader, 0);
  body.set(packBytes, cmdHeader.length);
  const headers = new Headers();
  headers.set("authorization", buildArtifactsBasicAuth(token));
  headers.set("content-type", "application/x-git-receive-pack-request");
  const res = await fetchImpl(`${remoteBase}/git-receive-pack`, {
    method: "POST",
    headers,
    body,
  });
  if (!res.ok) {
    return { ok: false, status: res.status, reason: "receive-pack-failed" };
  }
  return { ok: true, commitSha: built.headOid, shortSha: built.headOid.slice(0, 7), branch: targetBranch };
}
