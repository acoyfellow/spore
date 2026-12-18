import languages from '../shared/language-lab.json' with {type:'json'};
import {normalizeWorkspacePath} from './core/primitives.mjs';

const baselines = {
  js: ['qjs',[]], py:['/opt/spore/micropython',['micropython']],lua:['/opt/spore/lua',['lua']],
};
export function languagePlan({path,action,expected,stdin=''}) {
  if(!['check','build','run','test','bench'].includes(action)) {throw new Error('Unknown action');}
  const file=normalizeWorkspacePath(path,{allowRoot:false,rejectEncodedTraversal:true});
  if(!/^\/[a-zA-Z0-9_./-]{1,240}$/.test(file)||stdin.length>4096|| (action==='test' && expected===undefined)) {throw new Error('Invalid path, stdin or missing test expectation');}
  const ext=file.split('.').at(-1);
  const lang=languages.find(l=>l.extension===ext);
  const target='/workspace'+file;
  if(lang?.id==='ultra') {
    if(action==='build') {return {language:'ultra',cmd:`/opt/spore/ultra build ${target} -o /tmp/spore-ultra-build`,warmBins:['ultra']};}
    const op=action==='check'?'check':'run';
    return {language:'ultra',cmd:`/opt/spore/ultra ${op} ${target}`,warmBins:['ultra']};
  }
  if(lang?.id==='zero' && action==='check') {
    return {language:'zero',cmd:`/opt/spore/zero verify-leaf --file ${target} --json`,warmBins:['zero']};
  }
  if(Object.hasOwn(baselines,ext)&&['run','test','bench'].includes(action)) {
    const [runner,warmBins]=baselines[ext];
    return {language:ext,cmd:`${runner} ${target}`,warmBins};
  }
  throw new Error(`Unsupported guest operation: ${action} ${ext}. ${lang?.detail||''}`);
}

export async function languageExec(input,execute){
  let plan;
  try {plan=languagePlan(input);} catch(e) {return {status:400,body:{ok:false,executed:false,error:e.message}};}
  const samples=[];
  const count=input.action==='bench'?5:1;
  if(count>1&&input.expected===undefined) {return {status:400,body:{ok:false,executed:false,error:'Bench requires expected stdout'}};}
  const {cmd,warmBins,language}=plan;
  // One isolated guest per Ultra benchmark. Rebooting the 64 MiB VM five times
  // in one request exceeded the production isolate memory ceiling.
  if(language==='ultra' && count>1) {
    const separator='\x1e';
    if(input.stdin||input.expected.includes(separator)) {return {status:400,body:{ok:false,executed:false,error:'Ultra bench requires no stdin and no record separators'}};}
    const batch=`for i in 1 2 3 4 5; do ${cmd} || exit 1; printf '\\036'; done`;
    const {status,body}=await execute({cmd:batch,warmBins,shadow:true,timeoutMs:15000});
    const base={language,action:'bench',target:'linux-arm64',timing:'single-guest-batch',batchMs:body?.execMs};
    if(status!==200||body?.blocked||body?.ok===false||body?.exitCode!==0) {
      return {status,body:{...base,ok:false,error:body?.error||body?.stderr||'Guest failed'}};
    }
    const parts=String(body.stdout??'').split(separator);
    if(parts.pop()!==''||parts.length!==count||parts.some(x=>x.replace(/\r?\n$/,'')!==input.expected)) {
      return {status,body:{...base,ok:false,executed:true,error:'Incomplete batch or output mismatch'}};
    }
    return {status,body:{...base,ok:true,executed:true,stdout:parts[0],samples:parts.map((_,i)=>({iteration:i+1,step:body.step}))}};
  }
  for(let i=0;i<count;i++) {
    const {status,body}=await execute({cmd,warmBins,stdin:input.stdin??'',shadow:true,timeoutMs:5000});
    const base={language,action:input.action,target:'linux-arm64',samples};
    if(status!==200||body?.blocked||body?.ok===false||body?.exitCode!==0) {
      return {status,body:{...base,ok:false,exitCode:body?.exitCode??null,error:body?.error||body?.stderr||body?.stdout||'Guest failed'}};
    }
    const stdout=String(body.stdout??'');
    if(language==='zero') {
      let verification;
      try {verification=JSON.parse(stdout);} catch {return {status:502,body:{...base,ok:false,executed:false,error:'Incomplete verifier response'}};}
      return {status,body:{...base,verification,executed:false,ok:verification.ok===true&&verification.code==='verified',verifyMs:body.execMs}};
    }
    if(input.action==='build') {return {status,body:{...base,ok:true,executed:false,stdout,buildMs:body.execMs,ephemeral:true}};}
    if(input.action==='check') {return {status,body:{...base,ok:true,executed:false,stdout,checkMs:body.execMs}};}
    if(input.expected!==undefined&&stdout.replace(/\r?\n$/,'')!==input.expected) {
      return {status,body:{...base,ok:false,executed:true,error:'Output mismatch',stdout}};
    }
    samples.push({execMs:body.execMs,step:body.step});
    if(i===count-1) {return {status,body:{...base,ok:true,executed:true,stdout}};}
  }
}
