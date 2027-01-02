import { acknowledgeFetch, readFetchRequest } from "./git-fetch-negotiation.mjs";
import { pktLine } from "./git-smart-http.mjs";
import { createNewObjectsPack, createPackResponse } from "./git-new-objects.mjs";
import { removeDuplicateObjects } from "./git-pack-dedupe.mjs";
import { indexPack, PACK_READER_LIMITS, readUploadPackStream } from "./git-pack-reader.mjs";

const SLASH = String.fromCharCode(47);
const ENGINE_ORIGIN = ["https:", "", "git-engine.internal"].join(SLASH);

export function hasGitEngine(env) {
  return Boolean(env?.GIT_ENGINE && typeof env.GIT_ENGINE.fetch === "function");
}

function encodeRepoPath(boxName, suffix) {
  return `${ENGINE_ORIGIN}/repo/${encodeURIComponent(String(boxName || "").trim())}/${suffix}`;
}

export async function getGitEngineHealth(env) {
  if (!hasGitEngine(env)) {
    return { ok: true, bound: false, persistent: false, engine: "fallback-js" };
  }
  try {
    const res = await env.GIT_ENGINE.fetch(new Request(`${ENGINE_ORIGIN}/health`, { method: "GET" }));
    if (!res.ok) {
      return { ok: false, bound: true, status: res.status, error: "git-engine health check failed" };
    }
    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(data?.ok),
      bound: true,
      persistent: Boolean(data?.persistent),
      worker: String(data?.worker || "spore-git"),
      engine: String(data?.engine || "wasm-git"),
    };
  } catch (err) {
    return { ok: false, bound: true, error: String(err?.message || "git-engine unreachable") };
  }
}

const REPACK_TIMEOUT_MS = 30_000;
const REPACK_WAIT_MS = 60_000;
const REPACK_POLL_MS = 50;
const MAX_READY_PACKS = 64;
const readyPacks = new Set();
let activeRepack = null;

function rememberReadyPack(key) {
  readyPacks.add(key);
  if (readyPacks.size > MAX_READY_PACKS) {readyPacks.delete(readyPacks.values().next().value);}
}

async function startRepack(key, canTrim) {
  const giveUpAt = Date.now() + REPACK_WAIT_MS;
  while (canTrim || !readyPacks.has(key)) {
    if (!activeRepack || Date.now() >= activeRepack.until) {
      const repack = { until: Date.now() + REPACK_TIMEOUT_MS };
      activeRepack = repack;
      return () => {if (activeRepack === repack) {activeRepack = null;}};
    }
    if (Date.now() >= giveUpAt) {return null;}
    await new Promise((resolve) => {setTimeout(resolve, REPACK_POLL_MS);});
  }
  return null;
}

async function buildFetchPack(full, negotiation) {
  const index = await indexPack(full);
  const trimmed = negotiation.canTrim ? await createNewObjectsPack(full, negotiation, undefined, index) : null;
  if (trimmed) {return { pack: trimmed, kind: "new" };}
  const pack = removeDuplicateObjects(full, index.entries());
  return { pack, kind: pack === full ? "full" : "unique" };
}

async function fetchRepacked(env, boxName, negotiation) {
  if (!negotiation?.canRepack) {return null;}
  const { exists, packBytes, objects, headOid, repackCount } = await getGitEngineRepoStatus(env, boxName);
  if (!exists || packBytes > PACK_READER_LIMITS.packBytes || objects > PACK_READER_LIMITS.objects) {return null;}
  const key = JSON.stringify([boxName, headOid, objects, packBytes, repackCount, negotiation.wants.toSorted()]);
  const release = await startRepack(key, negotiation.canTrim);
  if (!release) {return null;}
  try {
    const full = await fetchGitEnginePackStream(env, boxName, negotiation.wants, Math.ceil(packBytes * 1.1));
    const { pack, kind } = await buildFetchPack(full, negotiation).catch((error) => {
      rememberReadyPack(key);
      throw error;
    });
    if (kind === "full") {rememberReadyPack(key);}
    if (kind === "new") {release();}
    const response = createPackResponse(pack, { isOpen: negotiation.isOpen, onEnd: release });
    response.headers.set("x-spore-git-pack", kind);
    return response;
  } catch {
    release();
    return null;
  }
}

export async function proxyGitEngineSmartHttp({ env, boxName, action, request, url, isWrite }) {
  if (!hasGitEngine(env)) {
    return { ok: false, fallback: true };
  }
  const targetUrl = `${encodeRepoPath(boxName, action)}${url.search || ""}`;
  const headers = new Headers();
  for (const key of ["content-type", "accept", "git-protocol", "content-encoding", "user-agent"]) {
    const val = request.headers.get(key);
    if (val) {
      headers.set(key, val);
    }
  }
  headers.set("x-original-origin", url.origin);
  try {
    const init = {
      method: request.method,
      headers,
    };
    if (request.method !== "GET" && request.method !== "HEAD") {
      init.body = request.body;
    }
    let negotiation = null;
    if (action === "git-upload-pack" && request.body && /(?:^|:)version=2(?:$|:)/.test(request.headers.get("git-protocol") || "")) {
      try {
        negotiation = await readFetchRequest(request);
      } catch (error) {
        return { ok: true, response: new Response(`${error?.message || error}\n`, { status: error instanceof RangeError ? 413 : 400, headers: { "cache-control": "no-store" } }) };
      }
      init.body = negotiation.body;
    }
    let upstream = await fetchRepacked(env, boxName, negotiation);
    if (!upstream) {
      const answer = await env.GIT_ENGINE.fetch(new Request(targetUrl, init));
      upstream = negotiation ? await acknowledgeFetch(answer, negotiation) : answer;
    }
    if (!isWrite && upstream.status === 404) {
      return { ok: false, fallback: true };
    }
    const outHeaders = new Headers(upstream.headers);
    outHeaders.set("x-spore-git-engine", "wasm-persistent");
    outHeaders.set("cache-control", "no-store");
    return {
      ok: true,
      response: new Response(upstream.body, {
        status: upstream.status,
        headers: outHeaders,
      }),
    };
  } catch (err) {
    return { ok: false, fallback: !isWrite, error: String(err?.message || "git-engine proxy failed") };
  }
}

export async function getGitEngineRepoStatus(env, boxName) {
  if (!hasGitEngine(env)) {
    return { ok: false, available: false, exists: false };
  }
  try {
    const res = await env.GIT_ENGINE.fetch(
      new Request(encodeRepoPath(boxName, "status"), { method: "GET" })
    );
    if (!res.ok) {
      return { ok: false, available: true, exists: false, status: res.status };
    }
    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(data?.ok),
      available: true,
      exists: Boolean(data?.exists),
      name: String(data?.name || boxName),
      persistent: Boolean(data?.persistent),
      deleted: Boolean(data?.deleted),
      upstreamSync: String(data?.upstreamSync || "none"),
      headRef: data?.headRef ? String(data.headRef) : null,
      headOid: data?.headOid ? String(data.headOid) : null,
      refs: Array.isArray(data?.refs) ? data.refs : [],
      objects: Number(data?.objects || 0),
      packBytes: Number(data?.packBytes || 0),
      repackCount: Number(data?.repackCount || 0),
      refusedExpiryAlarms: Number(data?.refusedExpiryAlarms || 0),
      engine: String(data?.engine || "wasm-git"),
    };
  } catch (err) {
    return { ok: false, available: true, exists: false, error: String(err?.message || "status failed") };
  }
}

export async function repackGitEngineRepo(env, boxName, origin = ENGINE_ORIGIN) {
  if (!hasGitEngine(env)) {
    return { ok: false, status: 503, error: "GIT_ENGINE service binding is not configured." };
  }
  try {
    const res = await env.GIT_ENGINE.fetch(
      new Request(encodeRepoPath(boxName, "repack"), {
        method: "POST",
        headers: { "x-original-origin": origin },
      })
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        status: res.status || 500,
        error: String(data?.error || "repack failed"),
      };
    }
    return {
      ok: true,
      status: 200,
      name: String(data.name || boxName),
      persistent: Boolean(data.persistent),
      deleted: Boolean(data.deleted),
      objects: Number(data.objects || 0),
      beforeBytes: Number(data.beforeBytes || 0),
      afterBytes: Number(data.afterBytes || 0),
      savedBytes: Number(data.savedBytes || 0),
      repackCount: Number(data.repackCount || 0),
      elapsedMs: Number(data.elapsedMs || 0),
      engine: String(data.engine || "wasm-git"),
    };
  } catch (err) {
    return { ok: false, status: 502, error: String(err?.message || "repack request failed") };
  }
}

export async function ejectGitHubIntoGitEngine(
  env,
  boxName,
  { owner, repo, token = "", origin = ENGINE_ORIGIN }
) {
  if (!hasGitEngine(env)) {
    return { ok: false, available: false };
  }
  try {
    const res = await env.GIT_ENGINE.fetch(
      new Request(encodeRepoPath(boxName, "eject-github"), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-original-origin": origin,
        },
        body: JSON.stringify({ owner, repo, token }),
      })
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        available: true,
        status: res.status || 502,
        error: String(data?.error || "git history eject failed"),
      };
    }
    return {
      ok: true,
      available: true,
      persistent: Boolean(data.persistent),
      deleted: Boolean(data.deleted),
      upstreamSync: String(data.upstreamSync || "none"),
      source: String(data.source || `${owner}/${repo}`),
      headRef: data.headRef ? String(data.headRef) : null,
      headOid: data.headOid ? String(data.headOid) : null,
      refsCount: Array.isArray(data.refs) ? data.refs.length : 0,
      objects: Number(data.objects || 0),
      inputBytes: Number(data.inputBytes || 0),
      packBytes: Number(data.packBytes || 0),
      elapsedMs: Number(data.elapsedMs || 0),
      engine: String(data.engine || "wasm-git"),
    };
  } catch (err) {
    return { ok: false, available: true, error: String(err?.message || "git history eject failed") };
  }
}

export async function fetchGitEngineRepoPack(env, boxName, wantOid) {
  if (!hasGitEngine(env)) {
    return { ok: false, status: 503, error: "GIT_ENGINE service binding is not configured." };
  }
  const wants = Array.isArray(wantOid) ? wantOid : [wantOid];
  if (!wants.length || wants.length > 256 || wants.some(oid => typeof oid !== 'string' || !/^[a-f0-9]{40}$/i.test(oid))) {
    return {ok:false,status:400,error:'Invalid Git object request'};
  }
  const wantLine = wants.map(oid => `0032want ${oid.toLowerCase()}\n`).join('');
  const res = await env.GIT_ENGINE.fetch(
    new Request(encodeRepoPath(boxName, "git-upload-pack"), {
      method: "POST",
      headers: { "content-type": "application/x-git-upload-pack-request" },
      body: `${wantLine}00000009done\n`,
    })
  );
  if (!res.ok) {
    return { ok: false, status: res.status, error: `git engine upload-pack failed (${res.status})` };
  }
  return { ok: true, status: 200, bytes: new Uint8Array(await res.arrayBuffer()) };
}

export async function fetchGitEnginePackStream(env, boxName, wantOids, expectedBytes = 0) {
  const wants = [wantOids].flat().map((oid) => pktLine(`want ${oid}\n`)).join("");
  const res = await env.GIT_ENGINE.fetch(
    new Request(encodeRepoPath(boxName, "git-upload-pack"), {
      method: "POST",
      headers: { "content-type": "application/x-git-upload-pack-request" },
      body: `${wants}00000009done\n`,
    })
  );
  if (!res.ok || !res.body) {throw new Error(`git engine upload-pack failed (${res.status})`);}
  return readUploadPackStream(res, PACK_READER_LIMITS.packBytes, expectedBytes);
}

export async function pushGitEngineReceivePack(env, boxName, body, origin = ENGINE_ORIGIN) {
  if (!hasGitEngine(env)) {
    return { ok: false, status: 503, error: "GIT_ENGINE service binding is not configured." };
  }
  const res = await env.GIT_ENGINE.fetch(
    new Request(encodeRepoPath(boxName, "git-receive-pack"), {
      method: "POST",
      headers: {
        "content-type": "application/x-git-receive-pack-request",
        "x-original-origin": origin,
      },
      body,
    })
  );
  return { ok: res.ok, status: res.status, bytes: new Uint8Array(await res.arrayBuffer()) };
}

export async function deleteGitEngineRepo(env, boxName) {
  const cleanName = String(boxName || "").trim();
  if (!cleanName) {
    return { ok: false, available: hasGitEngine(env), deleted: false, verifiedClean: false, error: "boxName is required." };
  }
  if (!hasGitEngine(env)) {
    return { ok: true, available: false, deleted: false, verifiedClean: true, skipped: true };
  }
  try {
    const res = await env.GIT_ENGINE.fetch(
      new Request(`${ENGINE_ORIGIN}/repo/${encodeURIComponent(cleanName)}`, {
        method: "DELETE",
      })
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        available: true,
        status: res.status || 502,
        deleted: false,
        verifiedClean: false,
        error: String(data?.error || `git engine delete failed (${res.status})`),
      };
    }
    return {
      ok: true,
      available: true,
      status: 200,
      name: String(data.name || cleanName),
      deleted: Boolean(data.deleted),
      existed: Boolean(data.existed),
      previousObjects: Number(data.previousObjects || 0),
      previousPackBytes: Number(data.previousPackBytes || 0),
      verifiedClean: Boolean(data.verifiedClean),
      engine: String(data.engine || "wasm-git"),
    };
  } catch (err) {
    return {
      ok: false,
      available: true,
      deleted: false,
      verifiedClean: false,
      error: String(err?.message || "git engine delete request failed"),
    };
  }
}
