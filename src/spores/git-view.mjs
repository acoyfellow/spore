import { blameLines } from './git-blame.mjs';
import { extractPackFromUploadPackResponse, readRefOid } from '../git-commit.mjs';
import { getGitEngineRepoStatus, fetchGitEngineRepoPack } from '../git-engine.mjs';
import { extractFilesFromCommit, unpackPackfile } from '../git-smart-http.mjs';
import { buildFileRoute } from '../../shared/canonical-route.mjs';

const fullOid = /^[a-f\d]{40}$/i;
const missing = { status: 404 };
const unavailable = { status: 503 };

function selectOid(status, ref) {
  if (ref === 'HEAD') {return status.headOid;}
  if (fullOid.test(ref)) {return ref.toLowerCase();}
  return readRefOid(status.refs, `refs/heads/${ref}`) || readRefOid(status.refs, `refs/tags/${ref}`);
}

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

export async function readGitView(env, authorizedBox, route) {
  const status = await getGitEngineRepoStatus(env, authorizedBox);
  if (!status.ok) {return status.status === 404 ? missing : unavailable;}
  if (!status.exists) {return missing;}
  let oid = selectOid(status, route.ref);
  if (!oid || !fullOid.test(oid)) {return missing;}
  const packed = await fetchGitEngineRepoPack(env, authorizedBox, oid);
  if (!packed.ok) {return packed.status === 404 ? missing : unavailable;}
  const pack = extractPackFromUploadPackResponse(packed.bytes);
  if (!pack) {return missing;}
  const objects = await unpackPackfile(pack);
  const obj = objects.get(oid);
  if (obj?.type === 'tag') {
    oid = /^object ([a-f0-9]{40})\n/.exec(new TextDecoder().decode(obj.content))?.[1];
  }
  if (objects.get(oid)?.type !== 'commit') {return missing;}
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
      try {return {status:200,oid,bytes,blame:blameLines(objects,oid,route.filePath,text,preview)};}
      catch {return unavailable;}
    }
  }
  return { status: 200, oid, bytes };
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
    editUrl: result.bytes ? buildFileRoute({ ...route, view: 'edit' }) : null,
    blameUrl: result.bytes ? buildFileRoute({ ...route, view: 'blame' }) : null,
  };
}
