import { buildPackfile, buildWorkspaceGitObjects, pktLine } from "./git-smart-http.mjs";

const ENC = new TextEncoder();
const ZERO_OID = "0".repeat(40);
const SAFE_REPO_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;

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

export async function ensureArtifactsRepo(env, boxName, { description = "", defaultBranch = "main" } = {}) {
  if (!isArtifactsBound(env)) {
    return { ok: false, error: "ARTIFACTS binding is not configured." };
  }
  const repoName = toArtifactsRepoName(boxName);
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
    author: "Spore <spore@customer0.dev>",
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

export async function readArtifactsTreeFiles({ repo, ref = "main", maxFiles = 500, maxFileBytes = 2 * 1024 * 1024 }) {
  const commits = await repo.log({ ref, limit: 1 }).catch(() => []);
  if (!Array.isArray(commits) || commits.length === 0) {
    return { ok: true, headOid: "", commit: null, files: {} };
  }
  const head = commits[0];
  const rootTreeHash = String(head?.treeHash || "");
  if (!rootTreeHash) {
    return { ok: true, headOid: String(head?.hash || ""), commit: head, files: {} };
  }
  const files = {};
  let count = 0;

  async function walk(treeHash, prefix) {
    if (count >= maxFiles) {return;}
    const entries = await repo.readTree(treeHash).catch(() => null);
    if (!Array.isArray(entries)) {return;}
    for (const entry of entries) {
      if (count >= maxFiles) {break;}
      const name = String(entry?.name || "");
      if (!name || name === ".git" || name.includes("..")) {continue;}
      const rel = prefix ? `${prefix}/${name}` : name;
      if (entry.type === "tree") {
        await walk(entry.hash, rel);
      } else if (entry.type === "blob" || entry.type === "exec") {
        const blob = await repo.readBlob(entry.hash).catch(() => null);
        if (!blob) {continue;}
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (bytes.length > maxFileBytes) {continue;}
        files[rel] = bytes;
        count += 1;
      }
    }
  }

  await walk(rootTreeHash, "");
  return { ok: true, headOid: String(head.hash || ""), commit: head, files };
}

export async function proxyArtifactsGitHttp({
  env,
  boxName,
  action,
  request,
  url,
  isWrite,
  seedFileMap = null,
  onSyncWorkspace = null,
  fetchImpl = globalThis.fetch,
}) {
  const ensured = await ensureArtifactsRepo(env, boxName);
  if (!ensured.ok || !ensured.repo || !ensured.info?.remote) {
    return { ok: false, fallback: true, error: ensured.error || "Artifacts repo unavailable" };
  }
  const { repo, info, repoName } = ensured;
  const remoteBase = normalizeRemoteBase(info.remote);
  let tokenPlaintext = ensured.initialToken;
  if (!tokenPlaintext) {
    const tok = await repo.createToken(isWrite ? "write" : "read", 300).catch(() => null);
    tokenPlaintext = tok?.plaintext || "";
  }
  if (!tokenPlaintext) {
    return { ok: false, fallback: true, error: "Could not mint scoped Artifacts token" };
  }

  if (!isWrite && seedFileMap) {
    let writeToken = tokenPlaintext;
    if (!ensured.initialToken) {
      const wt = await repo.createToken("write", 120).catch(() => null);
      writeToken = wt?.plaintext || "";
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
    const synced = await readArtifactsTreeFiles({
      repo,
      ref: String(info.defaultBranch || "main"),
    }).catch(() => null);
    if (synced && synced.ok && synced.headOid) {
      await onSyncWorkspace(synced).catch(() => null);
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
  const sourceName = toArtifactsRepoName(sourceBox);
  const targetName = toArtifactsRepoName(targetBox);
  try {
    const sourceRepo = await env.ARTIFACTS.get(sourceName);
    await sourceRepo.info();
    const forked = await sourceRepo.fork(targetName, opts);
    return { ok: true, sourceName, targetName, remote: forked?.remote || "" };
  } catch (err) {
    return { ok: false, sourceName, targetName, error: String(err?.message || err) };
  }
}

export async function importRemoteToArtifacts(env, { url, branch, depth, boxName, description = "" }) {
  if (!isArtifactsBound(env)) {return { ok: false, skipped: true };}
  const repoName = toArtifactsRepoName(boxName);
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

export async function getArtifactsGitStatus(env, boxName, { ref, limit = 15 } = {}) {
  if (!isArtifactsBound(env)) {
    return { ok: true, backend: "workspace-snapshot", artifactsBound: false, exists: false, commits: [] };
  }
  const repoName = toArtifactsRepoName(boxName);
  try {
    const repo = await env.ARTIFACTS.get(repoName);
    const info = await repo.info();
    const commits = await repo
      .log({ ref: ref || info.defaultBranch || "main", limit: Math.max(1, Math.min(50, Number(limit || 15))) })
      .catch(() => []);
    return {
      ok: true,
      backend: "cloudflare-artifacts",
      artifactsBound: true,
      exists: true,
      repoName,
      defaultBranch: info.defaultBranch || "main",
      remote: info.remote || "",
      lastPushAt: info.lastPushAt || null,
      createdAt: info.createdAt || null,
      updatedAt: info.updatedAt || null,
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

export async function mintArtifactsGitToken(env, boxName, { scope = "write", ttl = 3600 } = {}) {
  const ensured = await ensureArtifactsRepo(env, boxName);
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
    token: tok.plaintext,
    expiresAt: tok.expiresAt,
  };
}
