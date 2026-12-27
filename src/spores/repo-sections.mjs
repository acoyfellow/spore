import {inspectPolicy} from "./pull-policy.mjs";
import { getGitEngineRepoStatus } from "../git-engine.mjs";
import { isArtifactsBound, readArtifactsTreeFiles, resolveArtifactsRepoName } from "../artifacts-git.mjs";
import {historyPack,historyPacks,resolveRefOid} from "./git-history.mjs";
import { extractFilesFromCommit } from "../git-smart-http.mjs";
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


function formatArtifactsAuthor(author) {
  if (!author) {return "";}
  if (typeof author === "string") {return author;}
  const name = String(author.name || "").trim();
  const email = String(author.email || "").trim();
  return name && email ? `${name} <${email}>` : name || email;
}

async function openArtifactsRepo(env, box, repoId = "") {
  if (!isArtifactsBound(env)) {return null;}
  const repoName = await resolveArtifactsRepoName({ boxName: box, repoId });
  const repo = await env.ARTIFACTS.get(repoName).catch(() => null);
  if (!repo) {return null;}
  const info = await repo.info().catch(() => null);
  const defaultBranch = String(info?.defaultBranch || "main");
  return { repo, defaultBranch };
}

async function readArtifactsCommitList(env, box, ref = "HEAD", limit = 30, repoId = "") {
  const opened = await openArtifactsRepo(env, box, repoId);
  if (!opened) {return null;}
  const resolvedRef = ref === "HEAD" ? opened.defaultBranch : ref;
  const rows = await opened.repo.log({ ref: resolvedRef, limit }).catch(() => null);
  if (!Array.isArray(rows) || rows.length === 0) {return null;}
  return rows.map((c) => {
    const sha = String(c?.hash || "").toLowerCase();
    return {
      sha,
      shortSha: sha.slice(0, 7),
      author: formatArtifactsAuthor(c?.author),
      message: String(c?.message || "").trim(),
      parents: Array.isArray(c?.parents) ? c.parents.map(String) : [],
    };
  });
}

async function readArtifactsCommitDetail(env, box, sha, repoId = "") {
  if (typeof sha !== "string" || !/^[a-f0-9]{7,40}$/i.test(sha)) {return null;}
  const opened = await openArtifactsRepo(env, box, repoId);
  if (!opened) {return null;}
  let rows = await opened.repo.log({ ref: sha.toLowerCase(), limit: 1 }).catch(() => null);
  if (!Array.isArray(rows) || rows.length === 0) {
    const recent = await opened.repo.log({ ref: opened.defaultBranch, limit: 100 }).catch(() => null);
    const match = Array.isArray(recent)
      ? recent.find((c) => String(c?.hash || "").toLowerCase().startsWith(sha.toLowerCase()))
      : null;
    rows = match ? [match] : null;
  }
  if (!Array.isArray(rows) || rows.length === 0) {return null;}
  const head = rows[0];
  const oid = String(head?.hash || "").toLowerCase();
  if (!oid) {return null;}
  const parents = Array.isArray(head?.parents) ? head.parents.map(String) : [];
  const curSnap = await readArtifactsTreeFiles({ repo: opened.repo, ref: oid, maxFiles: 500 }).catch(() => null);
  const parentSnap = parents[0]
    ? await readArtifactsTreeFiles({ repo: opened.repo, ref: parents[0], maxFiles: 500 }).catch(() => null)
    : { ok: true, files: {} };
  const changed = curSnap?.ok ? changedFiles(parentSnap?.files || {}, curSnap.files || {}) : [];
  return {
    sha: oid,
    shortSha: oid.slice(0, 7),
    tree: String(head?.treeHash || ""),
    parents,
    author: formatArtifactsAuthor(head?.author),
    message: String(head?.message || "").trim(),
    changed,
  };
}

async function compareArtifactsRefs(env, box, base, baseRef, headRef, repoId = "") {
  const opened = await openArtifactsRepo(env, box, repoId);
  if (!opened) {return null;}
  const leftRef = baseRef === "HEAD" ? opened.defaultBranch : baseRef;
  const rightRef = headRef === "HEAD" ? opened.defaultBranch : headRef;
  const [leftLog, rightLog] = await Promise.all([
    opened.repo.log({ ref: leftRef, limit: 1 }).catch(() => null),
    opened.repo.log({ ref: rightRef, limit: 40 }).catch(() => null),
  ]);
  if (!Array.isArray(leftLog) || !leftLog.length || !Array.isArray(rightLog) || !rightLog.length) {
    return null;
  }
  const baseOid = String(leftLog[0]?.hash || "").toLowerCase();
  const headOid = String(rightLog[0]?.hash || "").toLowerCase();
  if (!baseOid || !headOid) {return null;}
  const [leftSnap, rightSnap] = await Promise.all([
    readArtifactsTreeFiles({ repo: opened.repo, ref: baseOid, maxFiles: 500 }).catch(() => null),
    readArtifactsTreeFiles({ repo: opened.repo, ref: headOid, maxFiles: 500 }).catch(() => null),
  ]);
  const changed = leftSnap?.ok && rightSnap?.ok ? changedFiles(leftSnap.files || {}, rightSnap.files || {}) : [];
  const commits = [];
  for (const c of rightLog) {
    const sha = String(c?.hash || "").toLowerCase();
    if (sha === baseOid) {break;}
    commits.push({
      sha,
      shortSha: sha.slice(0, 7),
      author: formatArtifactsAuthor(c?.author),
      message: String(c?.message || "").trim(),
      parents: Array.isArray(c?.parents) ? c.parents.map(String) : [],
    });
  }
  return {
    status: 200,
    data: { ...base, baseOid, headOid, mergeBase: baseOid, commits, changed, overlap: [] },
  };
}

async function readGitCommitList(env, box, ref = "HEAD", limit = 30, repoId = "") {
  const art = await readArtifactsCommitList(env, box, ref, limit, repoId).catch(() => null);
  if (art) {return art;}
  const status = await getGitEngineRepoStatus(env,box);
  if (!status.ok) {
    if (status.status === 404) {return null;}
    throw new Error('Git status unavailable');
  }
  if (!status.exists) {return null;}
  const startOid = resolveRefOid(status,ref);
  if (!startOid) {return ref === 'HEAD' && !status.refs.length ? [] : null;}
  const history = await historyPack(env,box,startOid,status);
  if (history === null) {return null;}
  if (!history) {throw new Error('History unavailable');}
  const {objects,sha} = history;
  const commits = [];
  const seen = new Set();
  let cur = sha;
  while (cur && !seen.has(cur) && commits.length < limit) {
    seen.add(cur);
    const obj = objects.get(cur);
    if (!obj || obj.type !== 'commit') {throw new Error('Incomplete history');}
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

async function readGitCommitDetail(env, box, sha, repoId = "") {
  const art = await readArtifactsCommitDetail(env, box, sha, repoId).catch(() => null);
  if (art) {return art;}
  const status = await getGitEngineRepoStatus(env,box);
  if (!status.ok && status.status !== 404) {throw new Error('Git status unavailable');}
  if (!status.exists) {return null;}
  if (typeof sha!=='string' || !/^[a-f0-9]{7,40}$/i.test(sha)) {return null;}
  const history=await historyPack(env,box,sha.toLowerCase(),status);
  if (history === null) {return null;}
  if (!history) {throw new Error('History unavailable');}
  const {objects}=history;
  sha=history.sha;
  const obj = objects.get(sha);
  if (obj?.type !== 'commit') {return null;}
  const parsed = parseCommitObject(obj.content);
  const files = extractFilesFromCommit(objects, sha.toLowerCase());
  const parentFiles = parsed.parents[0]
    ? extractFilesFromCommit(objects, parsed.parents[0])
    : {};
  const changed = changedFiles(parentFiles,files);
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

export async function loadRepoSectionData({ env, box, route, repoId = "" }) {
  const { kind, owner, name } = route;
  const base = {
    route,
    canonicalPath: repoSectionPath(route),
    owner,
    name,
    kind,
  };

  if (kind === "commits") {
    const commits = await readGitCommitList(env, box, route.ref, 40, repoId).catch(()=>undefined);
    if (!commits) {return {status:commits === null ? 404 : 503,data:null};}
    return { status: 200, data: { ...base, commits } };
  }
  if (kind === "commit") {
    const commit = await readGitCommitDetail(env, box, route.sha, repoId).catch(()=>undefined);
    if (commit === undefined) {return {status:503,data:null};}
    if (!commit) {return { status: 404, data: null };}
    return { status: 200, data: { ...base, commit, canonicalPath:repoSectionPath({...route,sha:commit.sha}) } };
  }
  if (kind === "compare") {
    if (!route.head) {return {status:200,data:base};}
    return compareRefs(env,box,base,route.base,route.head,repoId);
  }
  if (kind === "pulls" || kind === "pull_new" || kind === "pull") {
    const collab = await readDoJson(env, box, `/collab?box=${encodeURIComponent(box)}&kind=pull${route.id ? "&id="+encodeURIComponent(route.id) : ""}`);
    if (!Array.isArray(collab?.items)) {return {status:503,data:null};}
    const items = collab.items;
    if (kind === "pull") {
      const item = items.find((it) => String(it.id) === String(route.id));
      if (!item) {return { status: 404, data: null };}
      if (route.tab !== 'overview') {return compareRefs(env,box,{...base,item},item.baseRef,item.headRef,repoId);}
      return { status: 200, data: { ...base, item } };
    }
    return { status: 200, data: { ...base, items } };
  }
  if (kind === "issues" || kind === "issue") {
    const collab = await readDoJson(env, box, `/collab?box=${encodeURIComponent(box)}&kind=issue${route.id ? "&id="+encodeURIComponent(route.id) : ""}`);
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
    const collab = await readDoJson(env, box, `/collab?box=${encodeURIComponent(box)}&kind=release${route.tag ? "&tag="+encodeURIComponent(route.tag) : ""}`);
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
    return {status:200,data:item ? {...base,item} : {...base,snapshots}};
  }
  if (kind === 'runs' || (kind === 'replay' && /^r\d+-[0-9a-f]{64}$/.test(route.id))) {
    const result = await readDoJson(env,box,`/_run-history?box=${encodeURIComponent(box)}&id=${encodeURIComponent(route.id ?? '')}`);
    if (!result) {return {status:503,data:null};}
    if (!route.id) {return Array.isArray(result.runs) ? {status:200,data:{...base,runs:result.runs}} : {status:503,data:null};}
    const item = result.item;
    if (!item || item.id !== route.id) {return {status:404,data:null};}
    if (kind === 'replay') {
      const stepIndex = route.step ?? 0;
      if (stepIndex >= item.logs.length) {return {status:404,data:null};}
      return {status:200,data:{...base,traces:item.logs,stepIndex}};
    }
    const {index,ts,exitCode} = item;
    const detail = route.tab === 'logs' ? {logs:item.logs} : route.tab === 'receipts' ? item.receipt : {index,ts,exitCode};
    return {status:200,data:{...base,item:detail,outcome:item.outcome ?? null}};
  }
  if (["traces","replay"].includes(kind)) {
    const result = await readDoJson(env,box,`/_trace-history?box=${encodeURIComponent(box)}&mode=${kind}&id=${encodeURIComponent(route.id ?? "")}`);
    if (!Array.isArray(result?.traces)) {return {status:503,data:null};}
    // Keep command shapes, actor metadata and internal box identifiers out of SSR.
    const rows = result.traces.map(t => ({id:t.id,...(t.gate ? {gate:t.gate} : {}),...(t.receiptRun ? {receiptRun:t.receiptRun} : {}),kind:t.kind,run_id:t.run_id,
      ts:t.ts,seq_no:t.seq_no,verdict:t.verdict,exit_code:t.exit_code,wall_ms:t.wall_ms,syscall_count:t.syscall_count}));
    if (kind === 'traces') {
      if (!route.id) {return {status:200,data:{...base,traces:rows.slice(-60).reverse()}};}
      const item = rows.find(row=>row.id===route.id);
      return item ? {status:200,data:{...base,item}} : {status:404,data:null};
    }
    const traces = !route.id ? rows : rows.filter(row=>/^\d+$/.test(route.id)
      ? row.id===route.id && ["exec","run"].includes(row.kind) : row.run_id===route.id);
    if (route.id && !traces.length) {return {status:404,data:null};}
    const stepIndex = route.step ?? null;
    if (stepIndex !== null && stepIndex >= traces.length) {return {status:404,data:null};}
    return {status:200,data:{...base,traces,stepIndex}};
  }
  if (kind === "proofs") {
    const query = new URLSearchParams({box});
    if (route.id) {query.set('hash',route.id);}
    const proof = await readDoJson(env,box,`/_repo-proof?${query}`);
    if (!proof || proof.invalid) {return {status:503,data:null};}
    if (!route.id) {
      return Array.isArray(proof.items) ? {status:200,data:{...base,items:proof.items}} : {status:503,data:null};
    }
    if (proof.bundle?.entryHash !== route.id) {return {status:404,data:null};}
    return {status:200,data:{...base,bundle:proof.bundle}};
  }

  return { status: 404, data: null };
}

function changedFiles(parentFiles,files) {
  const changed = [];
  const allPaths = new Set([...Object.keys(parentFiles), ...Object.keys(files)]);
  for (const path of [...allPaths].sort()) {
    const before = Object.hasOwn(parentFiles,path) ? parentFiles[path] : null;
    const after = Object.hasOwn(files,path) ? files[path] : null;
    if (!before && after) {changed.push({ path, status: "added", size: after.length });}
    else if (before && !after) {changed.push({ path, status: "deleted", size: before.length });}
    else if (before && after && (before.length !== after.length || before.some((byte,i)=>byte !== after[i]))) {
      changed.push({ path, status: "modified", size: after.length });
    }
  }
  return changed;
}

function bases(left,right) {
  const common = new Set([...left.keys()].filter(s=>right.has(s)));
  for (const sha of [...common]) {
    for (const parent of left.get(sha).parents) {common.delete(parent);}
  }
  return [...common].sort((a,b)=>a.localeCompare(b));
}

function ancestry(objects, tip) {
  const graph = new Map();
  const queue = [tip];
  for (const sha of queue) {
    if (graph.has(sha)) {continue;}
    const object = objects.get(sha);
    if (object?.type !== 'commit' || graph.size >= 20000) {throw new Error('Incomplete or oversized Git history');}
    const {parents,message,author} = parseCommitObject(object.content);
    graph.set(sha,{sha,shortSha:sha.slice(0,7),parents,message,author});
    for (const parent of parents) {queue.push(parent);}
  }
  return graph;
}

export async function runPullPolicy(env,box,pull,expected) {
  if (typeof expected!=='string' || !FULL_OID.test(expected)) {return 400;}
  const collab=await readDoJson(env,box,`/collab?box=${encodeURIComponent(box)}&kind=pull&id=${pull}`);
  if (!Array.isArray(collab?.items)) {return 503;}
  const item=collab.items.find(i=>String(i.id)===pull);
  if (!item?.headRef) {return 404;}
  const status=await getGitEngineRepoStatus(env,box);
  if (!status.ok) {return status.status===404 ? 404 : 503;}
  const oid=resolveRefOid(status,item.headRef);
  if (!oid) {return 404;}
  const head=await historyPack(env,box,oid,status);
  if (!head) {return head===null ? 404 : 503;}
  if (head.sha!==expected) {return 409;}
  const report=await inspectPolicy(head.sha,extractFilesFromCommit(head.objects,head.sha));
  const stub=env.SPORE.get(env.SPORE.idFromName(box));
  const saved=await stub.fetch(new Request(`${INTERNAL_ORIGIN}/_pull-policy?box=${encodeURIComponent(box)}&pull=${pull}`,{
    method:'POST',body:JSON.stringify(report),
  }));
  return saved.status===201 ? 201 : 503;
}

async function compareRefs(env,box,base,baseRef,headRef,repoId="") {
  const art = await compareArtifactsRefs(env, box, base, baseRef, headRef, repoId).catch(() => null);
  if (art) {return art;}
  const missing = {status:404,data:null};
  const unavailable = {status:503,data:null};
  if (!baseRef || !headRef) {return missing;}
  try {
    const status = await getGitEngineRepoStatus(env,box);
    if (!status.ok) {return status.status === 404 ? missing : unavailable;}
    const a = resolveRefOid(status,baseRef), b = resolveRefOid(status,headRef);
    if (!a || !b) {return missing;}
    const pair=await historyPacks(env,box,[a,b],status);
    if (!pair) {return pair===null ? missing : unavailable;}
    const [left,right]=pair;
    const baseOid = left.sha, headOid = right.sha;
    if (base.route.kind==='pull' && base.route.tab==='checks') {
      const stored=await readDoJson(env,box,`/_pull-policy?box=${encodeURIComponent(box)}&pull=${base.route.id}&sha=${headOid}`);
      if (!stored || !Object.hasOwn(stored,'policy') || (stored.policy && stored.policy.headOid!==headOid)) {return unavailable;}
      base={...base,policy:stored.policy};
    }
    const l = ancestry(left.objects,baseOid), r = ancestry(right.objects,headOid);
    const common = bases(l,r);
    if (common.length !== 1) {return {status:200,data:{...base,baseOid,headOid,comparisonError:common.length ? 'Multiple merge bases; select an explicit ancestor.' : 'These refs have no shared history.'}};}
    const mergeBase = common[0];
    const commits = [...r.values()].filter(c=>!l.has(c.sha));
    const original = extractFilesFromCommit(right.objects,mergeBase);
    const head = extractFilesFromCommit(right.objects,headOid);
    const changed = changedFiles(original,head);
    const basePaths = new Set(changedFiles(original,extractFilesFromCommit(left.objects,baseOid)).map(f=>f.path));
    const overlap = changed.filter(f=>basePaths.has(f.path)).map(f=>f.path);
    return {status:200,data:{...base,baseOid,headOid,mergeBase,commits,changed,overlap}};
  } catch {return unavailable;}
}
