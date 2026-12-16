// Run after site:build. All dev servers and fixture writes stay on loopback.
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {accessSync,closeSync,constants,mkdirSync,mkdtempSync,openSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright-core';
const env={...process.env,CHROMIUM_PATH:process.env.CHROMIUM_PATH||chromium.executablePath(),
  CLOUDFLARE_ACCOUNT_ID:'29db7c74093386544fed8046ef083a4b',WRANGLER_SEND_METRICS:'false',CI:'1'};
accessSync(env.CHROMIUM_PATH,constants.X_OK);
const head=()=>execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
mkdirSync('.git/mission',{recursive:true});
const dir=mkdtempSync('.git/mission/matrix-');
const receipts={sha:head(),checks:[]};
console.log(dir,receipts.sha);
const active=new Set(),used=new Set();
async function freePort(){
  for(;;){
    const server=createServer();server.listen(0,'127.0.0.1');await once(server,'listening');
    const {port}=server.address();server.close();await once(server,'close');
    if(!used.has(port)){used.add(port);return port;}
  }
}
function signal(proc,sig){
  if(!proc.pid){return;}
  try {process.kill(-proc.pid,sig);} catch(e){if(e.code!=='ESRCH'){throw e;}}
}
for(const sig of ['SIGTERM','SIGINT']){process.once(sig,()=>{
  for(const child of active){signal(child,'SIGTERM');}
  process.exit(sig==='SIGINT'?130:143);
});}
function launch(label,bin,args,vars){
  const file=`${dir}/${label}.log`,fd=openSync(file,'wx');
  const child=spawn(bin,args,{env:{...env,...vars},detached:true,stdio:['ignore',fd,fd]});
  closeSync(fd);active.add(child);
  const exited=once(child,'exit').then(([code,reason])=>({code,reason}),e=>({code:null,reason:e.message}));
  return {child,file,exited};
}
async function stop({child,exited}){
  signal(child,'SIGTERM');
  await Promise.race([exited,delay(3000,null,{ref:false})]);
  signal(child,'SIGKILL');active.delete(child);
}
async function ready(proc,port){
  const deadline=Date.now()+90000;
  while(Date.now()<deadline){
    if(proc.child.exitCode!==null||proc.child.signalCode||!proc.child.pid){break;}
    if(readFileSync(proc.file,'utf8').includes(`Ready on http://127.0.0.1:${port}`)){return;}
    await delay(150);
  }
  throw new Error('No Wrangler readiness: '+proc.file+'\n'+readFileSync(proc.file,'utf8').slice(-750));
}
async function run(label,entry){
  const started=Date.now(),procs=[];
  const result={label,ok:false};
  const start=(...args)=>{const p=launch(...args);procs.push(p);return p;};
  try {
    const vars={};
    if(entry){
      const port=await freePort();vars.ROUTING_TEST_PORT=String(port);
      const args=['dev',...(entry==='default'?[]:[`test/workerd/${entry}-fixture.mjs`]),'--local','--ip','127.0.0.1','--port',String(port),'--inspector-port','0','--persist-to',`${dir}/${label}-storage`,'--show-interactive-dev-session=false'];
      if(entry==='git'){vars.FIXTURE_GIT_PORT=String(await freePort());args.push('--var','FIXTURE_GIT_PORT:'+vars.FIXTURE_GIT_PORT);}
      await ready(start(label+'-dev','node_modules/.bin/wrangler',args,vars),port);
      if(label==='measure-profile-routing'){
        vars.BASELINE_PORT=String(await freePort());
        await ready(start('baseline','bash',['scripts/serve-routing-baseline.sh'],vars),vars.BASELINE_PORT);
      }
    }
    const check=start(label,process.execPath,[`scripts/${label}.mjs`],vars);
    const outcome=await Promise.race([check.exited,delay(240000,{code:null,reason:'timeout'},{ref:false})]);
    Object.assign(result,outcome);
    const log=readFileSync(check.file);
    result.sha256=createHash('sha256').update(log).digest('hex');
    if(outcome.code!==0){throw new Error(log.toString().slice(-1200));}
    if(procs.slice(0,-1).some(p=>p.child.exitCode!==null||p.child.signalCode)){throw new Error('Worker exited early');}
    result.ok=true;
  } catch(e){result.error=e.message;process.exitCode=1;}
  finally {
    await Promise.all(procs.map(stop));
    result.ms=Date.now()-started;receipts.checks.push(result);
    writeFileSync(dir+'/receipt.json',JSON.stringify(receipts,null,2));console.log(JSON.stringify(result));
  }
}
for(const [label,entry] of [['check-routing-hydration'],['check-routing-http','default'],['check-vite-routing','vite'],
  ['check-branch-routing','branch'],['check-pwa-routing','branch'],['check-profile-intent','branch'],['check-owner-routing','branch'],['check-watch-routing','branch'],['check-workspace-drafts','branch'],['check-private-routing','branch'],
  ['check-section-routing','section'],['check-git-routing','git'],['measure-profile-routing','branch']]){
  await run(label,entry);
}
if(head()!==receipts.sha){throw new Error('HEAD changed during verification');}
