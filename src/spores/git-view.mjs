import { blameLines } from './git-blame.mjs';
import {historyPack,resolveRefOid} from './git-history.mjs';
import {getGitEngineRepoStatus} from '../git-engine.mjs';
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

export async function readGitView(env, authorizedBox, route) {
  const status = await getGitEngineRepoStatus(env, authorizedBox);
  if (!status.ok) {return status.status === 404 ? missing : unavailable;}
  if (!status.exists) {return missing;}
  const tip=resolveRefOid(status,route.ref);
  if (!tip) {return missing;}
  const history=await historyPack(env,authorizedBox,tip,status).catch(()=>undefined);
  if (!history) {return history===null ? missing : unavailable;}
  const {objects,sha:oid}=history;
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
    editUrl: content !== null ? buildFileRoute({ ...route, view: 'edit' }) : null,
    blameUrl: content !== null ? buildFileRoute({ ...route, view: 'blame' }) : null,
  };
}
