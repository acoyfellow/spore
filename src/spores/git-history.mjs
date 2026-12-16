import {extractPackFromUploadPackResponse,readRefOid} from '../git-commit.mjs';
import {fetchGitEngineRepoPack} from '../git-engine.mjs';
import {unpackPackfile} from '../git-smart-http.mjs';

const FULL=/^[0-9a-f]{40}$/i;
const SHORT=/^[0-9a-f]{7,39}$/i;
const decoder=new TextDecoder('utf-8',{ignoreBOM:true});

export function peel(objects,oid,depth=0) {
  const obj=objects.get(oid);
  if (!obj) {throw new Error('Incomplete Git pack');}
  if (obj.type==='commit') {return oid;}
  if (obj.type!=='tag') {return null;}
  if (depth>=16) {throw new Error('Too many nested Git tags');}
  const match=/^object ([0-9a-f]{40})\ntype (commit|tree|blob|tag)\n/.exec(decoder.decode(obj.content.subarray(0,64)));
  if (!match || objects.get(match[1])?.type!==match[2]) {throw new Error('Invalid tag target');}
  return peel(objects,match[1],depth+1);
}

// Do not depend on which extra (possibly unreachable) objects the engine packs.
export function uniqueCommit(objects,tips,prefix) {
  const queue=new Set(tips.map(oid=>peel(objects,oid)).filter(Boolean));
  let found=null;
  for (const sha of queue) {
    if (queue.size>20000) {throw new Error('Oversized Git history');}
    const obj=objects.get(sha);
    if (obj?.type!=='commit') {throw new Error('Incomplete Git history');}
    if (sha.startsWith(prefix)) {
      if (found) {return null;}
      found=sha;
    }
    const header=decoder.decode(obj.content).split('\n\n',1)[0];
    for(const line of header.split('\n')) {
      if (!line.startsWith('parent ')) {continue;}
      const parent=line.slice(7);
      if (!FULL.test(parent)) {throw new Error('Invalid commit parent');}
      queue.add(parent);
    }
  }
  return found;
}

function advertisedTips(status) {
  const tips=new Set();
  if (status.headOid) {tips.add(status.headOid.toLowerCase());}
  for (const entry of status.refs) {
    const name=typeof entry==='string' ? entry.trim().split(/\s+/)[1] : entry?.refname || entry?.name || entry?.ref;
    if (!name?.startsWith('refs/heads/') && !name?.startsWith('refs/tags/')) {continue;}
    const oid=readRefOid([entry],name);
    if (!FULL.test(oid)) {throw new Error('Invalid advertised ref');}
    tips.add(oid.toLowerCase());
    if (tips.size>256) {throw new Error('Too many distinct Git tips for abbreviation');}
  }
  return [...tips];
}

export function resolveRefOid(status,ref) {
  if (ref==='HEAD') {return status.headOid?.toLowerCase() || null;}
  if (FULL.test(ref)) {return ref.toLowerCase();}
  const named=readRefOid(status.refs,`refs/heads/${ref}`) || readRefOid(status.refs,`refs/tags/${ref}`);
  return named ? named.toLowerCase() : SHORT.test(ref) ? ref.toLowerCase() : null;
}

// null = absent or ambiguous; undefined = incomplete evidence / unavailable.
export async function historyPack(env,box,oid,status) {
  const result=await historyPacks(env,box,[oid],status);
  return result && result[0];
}

// Comparisons share one pack so common history is transferred and unpacked once.
export async function historyPacks(env,box,oids,status) {
  if (oids.some(oid=>!SHORT.test(oid) && !FULL.test(oid))) {return null;}
  const tips=oids.some(oid=>SHORT.test(oid)) ? advertisedTips(status) : [];
  const wants=[...new Set([...tips,...oids.filter(oid=>FULL.test(oid))])];
  if (!wants.length) {return null;}
  if (wants.length>256) {return undefined;}
  const packed=await fetchGitEngineRepoPack(env,box,wants);
  if (!packed.ok) {return !tips.length && packed.status===404 ? null : undefined;}
  const pack=extractPackFromUploadPackResponse(packed.bytes);
  if (!pack) {return undefined;}
  const objects=await unpackPackfile(pack);
  const result=[];
  for(const oid of oids) {
    if (FULL.test(oid) && !objects.has(oid)) {return null;}
    const sha=SHORT.test(oid) ? uniqueCommit(objects,tips,oid) : peel(objects,oid);
    if (!sha) {return null;}
    result.push({objects,sha});
  }
  return result;
}
