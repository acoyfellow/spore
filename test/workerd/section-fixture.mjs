// Local-only workerd entry. Create one real execution and snapshot per explicit seed.
import branch from './branch-fixture.mjs';
export {LinuxBox} from './branch-fixture.mjs';
async function fixture(env,write) {
  const registry = env.SPORE.get(env.SPORE.idFromName('__spore_registry__'));
  const info = await registry.fetch('https://spore.internal/_registry/get',{method:'POST',body:JSON.stringify({name:'garden',routeOwner:'maple'})}).then(r=>r.json());
  const box = info.box.doName;
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const call = async (path,data)=>{
    const url = new URL('https://spore.internal/'+path);
    url.searchParams.set('box',box);
    const response = await stub.fetch(url.href,data ? {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)} : {});
    if(!response.ok) {throw new Error(`${path}: ${response.status}`);}
    return response.json();
  };
  if(write) {
    const run = await call('exec',{cmd:'uname -s -m'});
    if(run.exitCode!==0 || !run.receipt || !run.stdout.includes('Linux')) {throw new Error('Missing real Linux execution receipt');}
    const snap = await call('snapshot/save',{windowMiB:1});
    if(!snap.ok) {throw new Error('Capture failed');}
  }
  const {runs} = await call('_run-history');
  const {traces} = await call('traces');
  const {generations} = await call('snapshot/list');
  const {items} = await call('collab');
  return Response.json({runs:runs.map(r=>r.id),traces:traces.map(t=>[t.seq_no,t.kind]),snapshots:generations.map(g=>[g.generation,g.memorySha256]),items:items.map(i=>i.id)});
}
export default {async fetch(req,env,ctx){
  const url = new URL(req.url);
  if(url.hostname!=='127.0.0.1') {return new Response(null,{status:404});}
  if (url.pathname==='/__sections') {return fixture(env,req.method==='POST');}
  return branch.fetch(req,env,ctx);
}};
