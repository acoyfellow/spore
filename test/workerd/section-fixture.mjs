import {DEFAULT_SEMGUARD_PROJECT,VIOLATING_DOMAIN_RS} from "../../src/semguard.mjs";
// Local-only workerd entry. Create one real execution and snapshot per explicit seed.
import branch from './branch-fixture.mjs';
export {LinuxBox} from './branch-fixture.mjs';
async function fixture(env,write,gated=false) {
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
  if(gated) {
    for(const [path,body] of Object.entries(DEFAULT_SEMGUARD_PROJECT)) {
      const written=await stub.fetch(`https://spore.internal/files/${path}?box=${encodeURIComponent(box)}`,{method:'PUT',body});
      if(!written.ok) {throw new Error('Cannot seed local gate fixture: '+path);}
      await written.body?.cancel();
    }
    const read=async()=>{
      const response=await stub.fetch(`https://spore.internal/files/src/domain.rs?box=${encodeURIComponent(box)}`);
      if(!response.ok) {throw new Error('Missing domain fixture');}
      return response.text();
    };
    const original=await read();
    const clean=gated==='clean';
    const domain=clean ? DEFAULT_SEMGUARD_PROJECT['src/domain.rs'].replace('order-','label-') : VIOLATING_DOMAIN_RS;
    const attempt=await call('exec',{cmd:`cat <<'EOF' > /workspace/src/domain.rs\n${domain}EOF`,semguardGate:true});
    const history=await call('history?limit=2');
    const {traces}=await call('_trace-history');
    const trace=traces.findLast(t=>t.kind==='exec');
    const id=`r${attempt.receipt?.index}-${attempt.receipt?.entryHash}`;
    const {item}=await call('_run-history?id='+id);
    return Response.json({matchesEdit:await read()===domain,rules:attempt.semguard?.violations.map(v=>v.rule),counts:attempt.semguard?.counts,id,trace,outcome:item?.outcome,logs:item?.logs.length,exitCode:attempt.exitCode,
      committed:attempt.committed,rolledBack:attempt.rolledBack,gateVerdict:attempt.gateVerdict,
      restored:original===DEFAULT_SEMGUARD_PROJECT['src/domain.rs'] && await read()===original,
      step:attempt.step,attemptedStep:attempt.attemptedStep,
      history:history.history.map(({step,kind,diff})=>({step,kind,modified:diff.modified}))});
  }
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
  if(url.pathname==='/__gate' && req.method==='POST') {return fixture(env,false,url.searchParams.has('clean')?'clean':'reject');}
  if (url.pathname==='/__sections') {return fixture(env,req.method==='POST');}
  return branch.fetch(req,env,ctx);
}};
