import {RailReleaseStore} from "../../src/rail-gate.mjs";
// Local-only integration entry. Use a new Wrangler persistence directory per run.
import worker from '../../src/index.mjs';
export {LinuxBox} from '../../src/index.mjs';
async function seed(env,owners,releaseFiles) {
  const registry = env.SPORE.get(env.SPORE.idFromName('__spore_registry__'));
  const email = 'maple@example.test';
  const post = async (path,data)=>{
    const res = await registry.fetch('https://spore.internal/_registry/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
    if(!res.ok) {throw new Error(path+' '+res.status+' '+await res.text());}
    return res.json();
  };
  const {profile} = await post('profile',{ensure:true,email,displayName:'Maple'});
  const identity = {authenticated:true,user:{email,sub:'local-maple'}};
  for(const name of ['garden','sapling','hidden']) {
    const labTags = name==='garden' ? [] : ['cow:branch','parent:garden'];
    const {box} = await post('create',{name,visibility:name==='hidden'?'private':'public',labTags,identity,image:'blank'});
    const stub = env.SPORE.get(env.SPORE.idFromName(box.doName));
    for (const [path,body] of Object.entries({'index.html':`<!doctype html><html><head></head><body><main>${name} preview</main></body></html>`,'note.txt':name+' content'})) {
      const res = await stub.fetch(`https://spore.internal/files/${path}?box=${encodeURIComponent(box.doName)}`,{method:'PUT',body});
      if(!res.ok) {throw new Error('seed '+res.status);}
      await res.body?.cancel();
    }
  }
  if (owners) {
    for(const handle of ['maple','cedar']) {
      const user={email:handle+'@example.test',sub:'dev:'+handle+'@example.test'};
      await post('profile',{ensure:true,email:user.email,displayName:handle});
      const {box}=await post('create',{name:'orchard',visibility:'private',sharedWith:handle==='cedar'?[email]:[],identity:{authenticated:true,user},image:'blank'});
      const stub=env.SPORE.get(env.SPORE.idFromName(box.doName));
      const written=await stub.fetch(`https://spore.internal/files/README.md?box=${encodeURIComponent(box.doName)}`,{method:'PUT',body:handle+' orchard content'});
      if(releaseFiles && handle==='maple') {
        const store=new RailReleaseStore();
        const live=store.promoteRelease({boxName:box.doName,fileMap:releaseFiles});
        const body=JSON.stringify({liveId:live.id,rows:store.memory.rows,nextId:store.memory.nextId});
        const saved=await stub.fetch(`https://spore.internal/files/.spore/rail-releases.json?box=${encodeURIComponent(box.doName)}`,{method:'PUT',body});
        if(!saved.ok) {throw new Error('rail fixture');}
        await saved.body?.cancel();
      }
      if(!written.ok) {throw new Error('orchard '+written.status);}
      await written.body?.cancel();
    }
  }
  return Response.json({owner:profile.handle});
}
export default {async fetch(req,env,ctx){
  const url = new URL(req.url);
  if(url.hostname!=='127.0.0.1') {return new Response(null,{status:404});}
  if(url.pathname==='/__fixture' && req.method==='POST') {return seed(env,url.searchParams.has('owners'),url.searchParams.has('live') ? await req.json() : null);}
  return worker.fetch(req,env,ctx);
}};
