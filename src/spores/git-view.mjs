import { blameLines } from './git-blame.mjs';
import {historyPack,resolveRefOid} from './git-history.mjs';
import {getGitEngineRepoStatus} from '../git-engine.mjs';
import {isArtifactsBound,resolveArtifactsRepoName} from '../artifacts-git.mjs';
import {extractFilesFromCommit} from '../git-smart-http.mjs';
import { buildFileRoute } from '../../shared/canonical-route.mjs';

const missing = { status: 404 };
const unavailable = { status: 503 };

function directory(files, route) {
  const prefix = route.filePath ? `${route.filePath}/` : '';
  const entries = new Map();
  for (const path of Object.keys(files)) {
    if (!path.startsWith(prefix)) {continue;}
    const relative = path.slice(prefix.length);
    const name = relative.split('/', 1)[0];
    if (entries.has(name)) {continue;}
    const view = relative === name ? 'blob' : 'tree';
    const href = buildFileRoute({ ...route, view, filePath: prefix + name });
    entries.set(name, { name, view, href });
  }
  return [...entries.values()].sort((a, b) => b.view.localeCompare(a.view) || a.name.localeCompare(b.name));
}

async function readArtifactsGitView(env, authorizedBox, route, repoId = '') {
  if (!isArtifactsBound(env)) {return null;}
  const repoName = await resolveArtifactsRepoName({ boxName: authorizedBox, repoId });
  const repo = await env.ARTIFACTS.get(repoName).catch(() => null);
  if (!repo) {return null;}
  const info = await repo.info().catch(() => null);
  const defaultBranch = String(info?.defaultBranch || 'main');
  const resolvedRef = route.ref === 'HEAD' ? defaultBranch : route.ref;
  const commits = await repo.log({ ref: resolvedRef, limit: 1 }).catch(() => null);
  if (!Array.isArray(commits) || commits.length === 0) {return null;}
  const head = commits[0];
  const oid = String(head?.hash || '');
  const rootTreeHash = String(head?.treeHash || '');
  if (!oid || !rootTreeHash) {return null;}

  const segments = route.filePath ? route.filePath.split('/').filter(Boolean) : [];
  if (route.view === 'tree') {
    let curHash = rootTreeHash;
    for (const seg of segments) {
      const list = await repo.readTree(curHash).catch(() => null);
      if (!Array.isArray(list)) {return missing;}
      const match = list.find((e) => e && e.name === seg && e.type === 'tree');
      if (!match?.hash) {return missing;}
      curHash = match.hash;
    }
    const list = await repo.readTree(curHash).catch(() => null);
    if (!Array.isArray(list)) {return missing;}
    const prefix = route.filePath ? `${route.filePath}/` : '';
    const entries = list
      .filter((e) => e && e.name && e.name !== '.git' && (e.type === 'tree' || e.type === 'blob' || e.type === 'exec'))
      .map((e) => {
        const view = e.type === 'tree' ? 'tree' : 'blob';
        return {
          name: String(e.name),
          view,
          href: buildFileRoute({ ...route, view, filePath: prefix + String(e.name) }),
        };
      })
      .sort((a, b) => b.view.localeCompare(a.view) || a.name.localeCompare(b.name));
    return entries.length || !route.filePath ? { status: 200, oid, entries } : missing;
  }

  if (!segments.length) {return missing;}
  let curHash = rootTreeHash;
  for (let i = 0; i < segments.length - 1; i += 1) {
    const list = await repo.readTree(curHash).catch(() => null);
    if (!Array.isArray(list)) {return missing;}
    const match = list.find((e) => e && e.name === segments[i] && e.type === 'tree');
    if (!match?.hash) {return missing;}
    curHash = match.hash;
  }
  const leafList = await repo.readTree(curHash).catch(() => null);
  if (!Array.isArray(leafList)) {return missing;}
  const leafName = segments[segments.length - 1];
  const entry = leafList.find((e) => e && e.name === leafName && (e.type === 'blob' || e.type === 'exec'));
  if (!entry?.hash) {return missing;}
  const blob = await repo.readBlob(entry.hash).catch(() => null);
  if (!blob) {return unavailable;}
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { status: 200, oid, bytes };
}

async function readWorkspaceFallbackView(env, authorizedBox, route, repoId = '') {
  if (!env?.SPORE || typeof env.SPORE.idFromName !== 'function' || typeof env.SPORE.get !== 'function') {
    return null;
  }
  if (route.ref !== 'HEAD' && route.ref !== 'main') {return null;}
  if (route.view === 'blame') {return null;}
  const stub = env.SPORE.get(env.SPORE.idFromName(authorizedBox));
  const repoIdParam = repoId ? `&repoId=${encodeURIComponent(repoId)}` : '';
  if (route.view === 'tree') {
    const res = await stub.fetch(
      new Request(`https://spore.internal/files?box=${encodeURIComponent(authorizedBox)}${repoIdParam}`)
    ).catch(() => null);
    if (!res?.ok) {return null;}
    const data = await res.json().catch(() => null);
    const list = Array.isArray(data?.files) ? data.files : [];
    const fileMap = Object.create(null);
    for (const item of list) {
      const p = typeof item === 'string' ? item : String(item?.path || '');
      if (p) {fileMap[p.replace(/^\/+/, '')] = true;}
    }
    const entries = directory(fileMap, route);
    return entries.length || !route.filePath ? { status: 200, oid: route.ref, entries } : missing;
  }
  if (!route.filePath) {return missing;}
  const encodedPath = route.filePath.split('/').map(encodeURIComponent).join('/');
  const res = await stub.fetch(
    new Request(`https://spore.internal/files/${encodedPath}?box=${encodeURIComponent(authorizedBox)}${repoIdParam}`)
  ).catch(() => null);
  if (!res?.ok) {return null;}
  const bytes = new Uint8Array(await res.arrayBuffer());
  return { status: 200, oid: route.ref, bytes };
}

export async function readGitView(env, authorizedBox, route, { repoId = '' } = {}) {
  const artifactsResult = await readArtifactsGitView(env, authorizedBox, route, repoId).catch(() => null);
  if (artifactsResult && artifactsResult.status === 200 && route.view !== 'blame') {
    return artifactsResult;
  }
  const status = await getGitEngineRepoStatus(env, authorizedBox);
  if (status.ok && status.exists) {
    const tip = resolveRefOid(status, route.ref);
    if (tip) {
      const history = await historyPack(env, authorizedBox, tip, status).catch(() => undefined);
      if (!history) {return history === null ? missing : unavailable;}
      const { objects, sha: oid } = history;
      const files = extractFilesFromCommit(objects, oid);
      if (route.view === 'tree') {
        const entries = directory(files, route);
        return entries.length || !route.filePath ? { status: 200, oid, entries } : missing;
      }
      if (!Object.hasOwn(files, route.filePath)) {return missing;}
      const bytes = files[route.filePath];
      if (route.view === 'blame') {
        const text = preview(bytes);
        if (text !== null) {
          try {return { status: 200, oid, bytes, blame: blameLines(objects, oid, route.filePath, text, preview) };}
          catch {return unavailable;}
        }
      }
      return { status: 200, oid, bytes };
    }
  }
  if (artifactsResult && artifactsResult.status === 200) {
    return artifactsResult;
  }
  const workspaceResult = await readWorkspaceFallbackView(env, authorizedBox, route, repoId).catch(() => null);
  if (workspaceResult) {
    return workspaceResult;
  }
  if (!status.ok && status.available && status.status !== 404) {
    return unavailable;
  }
  return missing;
}

function preview(bytes) {
  if (bytes.length > 131072 || bytes.includes(0)) {return null;}
  try {return new TextDecoder('utf-8', { fatal: true }).decode(bytes);}
  catch {return null;}
}

export function gitPage(route, result) {
  const parentPath = route.filePath.split('/').slice(0, -1).join('/');
  const content = result.bytes ? preview(result.bytes) : null;
  const blame = result.blame ?? null;
  return {
    route, oid: result.oid,
    entries: result.entries ?? null,
    content,
    blame,
    size: result.bytes?.length ?? 0,
    parent: buildFileRoute({ ...route, view: 'tree', filePath: parentPath }),
    permanent: buildFileRoute({ ...route, ref: result.oid }),
    download: result.bytes ? buildFileRoute({ ...route, view: 'raw', ref: result.oid }) : null,
    blobUrl: result.bytes ? buildFileRoute({ ...route, view: 'blob' }) : null,
    editUrl: content !== null ? buildFileRoute({ ...route, view: 'edit' }) : null,
    blameUrl: content !== null ? buildFileRoute({ ...route, view: 'blame' }) : null,
  };
}
