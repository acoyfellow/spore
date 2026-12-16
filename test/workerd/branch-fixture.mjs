// Local-only integration entry. Use a new Wrangler persistence directory per run.
import worker from '../../src/index.mjs';
export {LinuxBox} from '../../src/index.mjs';
async function seed(env) {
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
  return Response.json({owner:profile.handle});
}
export default {async fetch(req,env,ctx){
  const url = new URL(req.url);
  if(url.hostname!=='127.0.0.1') {return new Response(null,{status:404});}
  if(url.pathname==='/__fixture' && req.method==='POST') {return seed(env);}
  return worker.fetch(req,env,ctx);
}};
