// Local workerd only: route the Git binding to the harness's native git upload-pack.
import branch from './branch-fixture.mjs';
export {LinuxBox} from './branch-fixture.mjs';
export default {fetch(req,env,ctx){
  const port = Number(env.FIXTURE_GIT_PORT);
  if(new URL(req.url).hostname!=='127.0.0.1'||!port) {return new Response(null,{status:404});}
  const git = {fetch(request){
    const u=new URL(request.url);
    return fetch(new Request(`http://127.0.0.1:${port}${u.pathname}`,request));
  }};
  return branch.fetch(req,{...env,GIT_ENGINE:git},ctx);
}};
