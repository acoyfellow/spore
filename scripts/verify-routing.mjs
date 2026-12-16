// Run on a clean checkout. All dev servers and fixture writes stay on loopback.
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {accessSync,closeSync,constants,mkdirSync,mkdtempSync,openSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright-core';
const env={...process.env,CHROMIUM_PATH:process.env.CHROMIUM_PATH||chromium.executablePath(),
  CLOUDFLARE_ACCOUNT_ID:'29db7c74093386544fed8046ef083a4b',WRANGLER_SEND_METRICS:'false',CI:'1'};
accessSync(env.CHROMIUM_PATH,constants.X_OK);
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
function cleanHead(expected) {
  const sha=git('rev-parse','HEAD');
  if(expected && sha!==expected) {throw new Error('HEAD changed during verification');}
  if(git('status','--porcelain','--untracked-files=normal')) {throw new Error('Routing verification requires a clean checkout including untracked sources');}
  return sha;
}
const sha=cleanHead();
mkdirSync('.git/mission',{recursive:true});
const dir=mkdtempSync('.git/mission/matrix-');
const receipts={sha,tree:git('rev-parse','HEAD^{tree}'),complete:false,checks:[]};
const persist=()=>writeFileSync(dir+'/receipt.json',JSON.stringify(receipts,null,2));
const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
function artifacts(){
  const files=[];
  function walk(root){
    for(const entry of readdirSync(root,{withFileTypes:true})) {
      const path=root+'/'+entry.name;
      if(entry.isDirectory()) {walk(path);}
      else if(entry.isFile()) {files.push(path);}
      else {throw new Error('Unexpected build artifact: '+path);}
    }
  }
  walk('site/dist');walk('vendor');
  for(const required of ['site/dist/index.html','vendor/site-ssr.mjs']) {
    if(!files.includes(required)) {throw new Error('Missing build artifact: '+required);}
  }
  return Object.fromEntries(files.sort().map(file=>[file,digest(file)]));
}
console.log(dir,receipts.sha);
persist();
// Rebuild instead of accepting a potentially stale ignored site bundle.
const buildLog=dir+'/site-build.log';
const buildFd=openSync(buildLog,'wx');
try {
  execFileSync('npm',['run','site:build'],{env,stdio:['ignore',buildFd,buildFd],timeout:180000});
} finally {closeSync(buildFd);}
cleanHead(sha);
receipts.build={command:'npm run site:build',code:0,sha256:digest(buildLog),files:artifacts()};
persist();
function assertUnchanged(){
  cleanHead(sha);
  if(digest(buildLog)!==receipts.build.sha256) {throw new Error('Build log changed');}
  if(JSON.stringify(artifacts())!==JSON.stringify(receipts.build.files)) {throw new Error('Build artifacts changed during verification');}
}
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
    persist();console.log(JSON.stringify(result));
  }
}
for(const [label,entry] of [['check-routing-hydration'],['check-routing-http','default'],['check-vite-routing','vite'],
  ['check-branch-routing','branch'],['check-pwa-routing','branch'],['check-profile-intent','branch'],['check-profile-history','branch'],['check-owner-routing','branch'],['check-social-routing','branch'],['check-fork-routing','branch'],['check-watch-routing','branch'],['check-workspace-drafts','branch'],['check-private-routing','branch'],
  ['check-section-routing','section'],['check-git-routing','git'],['measure-profile-routing','branch']]){
  assertUnchanged();
  await run(label,entry);
}
assertUnchanged();
for(const check of receipts.checks){
  if(check.sha256 && digest(`${dir}/${check.label}.log`)!==check.sha256) {throw new Error('Log changed: '+check.label);}
}
receipts.complete=receipts.checks.length===15 && receipts.checks.every(c=>c.ok && c.code===0 && c.sha256);
persist();
if(!receipts.complete) {process.exitCode=1;}
