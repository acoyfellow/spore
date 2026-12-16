import { getGitEngineRepoStatus, fetchGitEngineRepoPack } from "../git-engine.mjs";
import { extractPackFromUploadPackResponse, readRefOid } from "../git-commit.mjs";
import { unpackPackfile, extractFilesFromCommit } from "../git-smart-http.mjs";
import { repoSectionPath } from "../../shared/canonical-route.mjs";

const INTERNAL_ORIGIN = ["https:", "", "spore.internal"].join("/");
const FULL_OID = /^[a-f\d]{40}$/i;

function parseCommitObject(bytes) {
  const text = new TextDecoder().decode(bytes);
  const sep = text.indexOf("\n\n");
  const header = sep >= 0 ? text.slice(0, sep) : text;
  const message = sep >= 0 ? text.slice(sep + 2).trim() : "";
  const parents = [];
  let tree = "";
  let author = "";
  for (const line of header.split("\n")) {
    if (line.startsWith("tree ")) {tree = line.slice(5).trim();}
    else if (line.startsWith("parent ")) {parents.push(line.slice(7).trim());}
    else if (line.startsWith("author ")) {author = line.slice(7).trim();}
  }
  return { tree, parents, author, message };
}

function resolveRefOid(status, ref) {
  if (!ref || ref === "HEAD") {return status.headOid || null;}
  if (FULL_OID.test(ref)) {return ref.toLowerCase();}
  return (
    readRefOid(status.refs, `refs/heads/${ref}`) ||
    readRefOid(status.refs, `refs/tags/${ref}`) ||
    null
  );
}

async function readGitCommitList(env, box, ref = "HEAD", limit = 30) {
  const status = await getGitEngineRepoStatus(env, box).catch(() => ({ ok: false }));
  if (!status?.ok || !status.exists) {return [];}
  const startOid = resolveRefOid(status, ref);
  if (!startOid) {return [];}
  const packed = await fetchGitEngineRepoPack(env, box, startOid).catch(() => ({ ok: false }));
  if (!packed?.ok) {return [];}
  const pack = extractPackFromUploadPackResponse(packed.bytes);
  if (!pack) {return [];}
  const objects = await unpackPackfile(pack);
  const commits = [];
  const seen = new Set();
  let cur = startOid;
  while (cur && !seen.has(cur) && commits.length < limit) {
    seen.add(cur);
    const obj = objects.get(cur);
    if (!obj || obj.type !== "commit") {break;}
    const parsed = parseCommitObject(obj.content);
    commits.push({
      sha: cur,
      shortSha: cur.slice(0, 7),
      author: parsed.author,
      message: parsed.message,
      parents: parsed.parents,
    });
    cur = parsed.parents[0] || "";
  }
  return commits;
}

async function readGitCommitDetail(env, box, sha) {
  const status = await getGitEngineRepoStatus(env, box).catch(() => ({ ok: false }));
  if (!status?.ok || !status.exists) {return null;}
  const packed = await fetchGitEngineRepoPack(env, box, sha).catch(() => ({ ok: false }));
  if (!packed?.ok) {return null;}
  const pack = extractPackFromUploadPackResponse(packed.bytes);
  if (!pack) {return null;}
  const objects = await unpackPackfile(pack);
  const obj = objects.get(sha.toLowerCase());
  if (!obj || obj.type !== "commit") {return null;}
  const parsed = parseCommitObject(obj.content);
  const files = extractFilesFromCommit(objects, sha.toLowerCase());
  const parentFiles = parsed.parents[0] && objects.get(parsed.parents[0])?.type === "commit"
    ? extractFilesFromCommit(objects, parsed.parents[0])
    : {};
  const changed = [];
  const allPaths = new Set([...Object.keys(parentFiles), ...Object.keys(files)]);
  for (const path of [...allPaths].sort()) {
    const before = parentFiles[path];
    const after = files[path];
    if (!before && after) {changed.push({ path, status: "added", size: after.length });}
    else if (before && !after) {changed.push({ path, status: "deleted", size: before.length });}
    else if (before && after && (before.length !== after.length || Buffer.compare(Buffer.from(before), Buffer.from(after)) !== 0)) {
      changed.push({ path, status: "modified", size: after.length });
    }
  }
  return {
    sha: sha.toLowerCase(),
    shortSha: sha.slice(0, 7),
    ...parsed,
    changed,
  };
}

async function readDoJson(env, box, path) {
  if (!env?.SPORE) {return null;}
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const res = await stub.fetch(new Request(`${INTERNAL_ORIGIN}${path}`)).catch(() => null);
  if (!res || !res.ok) {return null;}
  return res.json().catch(() => null);
}

export async function loadRepoSectionData({ env, box, route, loadProofBundle }) {
  const { kind, owner, name } = route;
  const base = {
    route,
    canonicalPath: repoSectionPath(route),
    owner,
    name,
    kind,
  };

  if (kind === "commits") {
    const commits = await readGitCommitList(env, box, route.ref, 40);
    return { status: 200, data: { ...base, commits } };
  }
  if (kind === "commit") {
    const commit = await readGitCommitDetail(env, box, route.sha);
    if (!commit) {return { status: 404, data: null };}
    return { status: 200, data: { ...base, commit } };
  }
  if (kind === "compare") {
    const status = await getGitEngineRepoStatus(env, box).catch(() => ({ ok: false }));
    const baseOid = status?.ok ? resolveRefOid(status, route.base) : null;
    const headOid = status?.ok ? resolveRefOid(status, route.head) : null;
    const commits = headOid ? await readGitCommitList(env, box, route.head, 20) : [];
    return {
      status: 200,
      data: { ...base, baseOid, headOid, commits },
    };
  }
  if (kind === "pulls" || kind === "pull_new" || kind === "pull") {
    const collab = await readDoJson(env, box, `/collab?box=${encodeURIComponent(box)}&kind=pull`);
    if (!Array.isArray(collab?.items)) {return {status:503,data:null};}
    const items = collab.items;
    if (kind === "pull") {
      const item = items.find((it) => String(it.id) === String(route.id));
      if (!item) {return { status: 404, data: null };}
      return { status: 200, data: { ...base, item } };
    }
    return { status: 200, data: { ...base, items } };
  }
  if (kind === "issues" || kind === "issue") {
    const collab = await readDoJson(env, box, `/collab?box=${encodeURIComponent(box)}&kind=issue`);
    if (!Array.isArray(collab?.items)) {return {status:503,data:null};}
    const items = collab.items;
    if (kind === "issue") {
      const item = items.find((it) => String(it.id) === String(route.id));
      if (!item) {return { status: 404, data: null };}
      return { status: 200, data: { ...base, item } };
    }
    return { status: 200, data: { ...base, items } };
  }
  if (kind === "releases" || kind === "release") {
    const collab = await readDoJson(env, box, `/collab?box=${encodeURIComponent(box)}&kind=release`);
    if (!Array.isArray(collab?.items)) {return {status:503,data:null};}
    const items = collab.items;
    if (kind === "release") {
      const item = items.find((it) => String(it.tag || it.id) === String(route.tag));
      if (!item) {return { status: 404, data: null };}
      return { status: 200, data: { ...base, item } };
    }
    return { status: 200, data: { ...base, items } };
  }
  if (kind === "snapshots") {
    const snap = await readDoJson(env, box, `/snapshot/list?box=${encodeURIComponent(box)}`);
    if (!Array.isArray(snap?.generations)) {return {status:503,data:null};}
    const snapshots = snap.generations.map(({generation,totalBytes,memorySha256,pageCount,createdAt}) => ({id:String(generation),totalBytes,memorySha256,pageCount,createdAt}));
    const item = snapshots.find(row => row.id === route.id);
    if (route.id && !item) {return {status:404,data:null};}
    return {status:200,data:{...base,snapshots,item}};
  }
  if (["traces","replay","runs"].includes(kind)) {
    const result = await readDoJson(env,box,`/traces?box=${encodeURIComponent(box)}&limit=120`);
    if (!Array.isArray(result?.traces)) {return {status:503,data:null};}
    const rows = result.traces.map(t => ({...t,id:String(t.id ?? t.seq_no ?? t.ts)}));
    const groups = new Map();
    for (const row of rows) {
      if (!row.run_id && !["exec","run"].includes(row.kind) && !row.cmd && !row.command) {continue;}
      const id = String(row.run_id || row.id);
      if (!groups.has(id)) {groups.set(id,[]);}
      groups.get(id).push(row);
    }
    const runs = [...groups].map(([id,events]) => ({...events[0],id,events}));
    const item = (kind === 'traces' ? rows : runs).find(row => row.id === route.id);
    if (route.id && !item) {return {status:404,data:null};}
    const traces = kind === 'replay' && item ? item.events : rows;
    const stepIndex = route.step ?? null;
    if (stepIndex !== null && stepIndex >= traces.length) {return {status:404,data:null};}
    return {status:200,data:{...base,item,traces,runs,stepIndex}};
  }
  if (kind === "proofs") {
    if (route.id && typeof loadProofBundle === "function") {
      const bundle = await loadProofBundle(env, route.id).catch(() => null);
      if (!bundle || bundle.box !== box) {return { status: 404, data: null };}
      return { status: 200, data: { ...base, bundle } };
    }
    const collab = await readDoJson(env, box, `/collab?box=${encodeURIComponent(box)}&kind=proof`);
    if (!Array.isArray(collab?.items)) {return {status:503,data:null};}
    const items = collab.items;
    return { status: 200, data: { ...base, items } };
  }

  return { status: 404, data: null };
}
