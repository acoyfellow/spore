import { parseWasmHex, runWasmViaLoader, runWasmWithHostIO } from './wasm-fast-tier.mjs';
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
  if(file.endsWith('.wasm.hex')) {
    const packed='/tmp/spore-zero.wasm';
    const packCmd=`/opt/spore/zero pack --file ${target} --out ${packed} >/dev/null`;
    const verifyCmd=`/opt/spore/zero verify-wasm-leaf --wasm ${packed} --json`;
    if(action==='build') {return {language:'zero-wasm',cmd:`/opt/spore/zero pack --file ${target} --out ${packed}`,warmBins:['zero']};}
    if(action==='check') {return {language:'zero-wasm',cmd:`${packCmd} && ${verifyCmd}`,warmBins:['zero']};}
    return {language:'zero-wasm',prepareCmd:`${packCmd} && ${verifyCmd} >/dev/null`,cmd:`/opt/spore/zero trace --wasm ${packed} --json`,warmBins:['zero']};
  }
  if(ext==='wasm') {
    const verifyCmd=`/opt/spore/zero verify-wasm-leaf --wasm ${target} --json`;
    if(action==='check') {return {language:'zero-wasm',cmd:verifyCmd,warmBins:['zero']};}
    if(['run','test','bench'].includes(action)) {
      return {language:'zero-wasm',prepareCmd:`${verifyCmd} >/dev/null`,cmd:`/opt/spore/zero trace --wasm ${target} --json`,warmBins:['zero']};
    }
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

function parseZeroTrace(raw) {
  const trace=JSON.parse(raw);
  if(trace?.ok!==true || trace?.status!=='returned') {
    throw new Error(trace?.detail || trace?.reason || trace?.code || 'Zero trace did not return cleanly');
  }
  const stdout=(trace.values||[]).map(v=>v?.dec ?? v?.hex ?? '').join(' ');
  return {trace,stdout};
}

export async function languageExec(input,execute,readFile,opts={}){
  let plan;
  try {plan=languagePlan(input);} catch(e) {return {status:400,body:{ok:false,executed:false,error:e.message}};}
  const samples=[];
  const count=input.action==='bench'?5:1;
  if(count>1&&input.expected===undefined) {return {status:400,body:{ok:false,executed:false,error:'Bench requires expected stdout'}};}
  const {cmd,prepareCmd,warmBins,language}=plan;
  if (language==='zero-wasm' && typeof readFile==='function' && ['run','test','bench'].includes(input.action) && !input.stdin) {
    try {
      const filePath = normalizeWorkspacePath(input.path, {allowRoot:false, rejectEncodedTraversal:true});
      const raw = await readFile(filePath);
      if (raw !== null && raw !== undefined) {
        const bytes = filePath.endsWith('.wasm.hex')
          ? parseWasmHex(typeof raw === 'string' ? raw : new TextDecoder().decode(raw))
          : (raw instanceof Uint8Array ? raw : new Uint8Array(raw));
        const fastSamples = [];
        let lastStdout = '';
        let supported = true;
        const hostFilesObj = {};
        const hostFilesMap = new Map();
        const hostPaths = Array.isArray(input.hostFiles) && input.hostFiles.length ? input.hostFiles : ['/hello.txt'];
        for (const hp of hostPaths) {
          const norm = normalizeWorkspacePath(String(hp), { allowRoot: false, rejectEncodedTraversal: true });
          const content = await readFile(norm).catch(() => null);
          if (content !== null && content !== undefined) {
            const u8 = content instanceof Uint8Array ? content : new TextEncoder().encode(String(content));
            hostFilesMap.set(norm, u8);
            hostFilesObj[norm] = new TextDecoder().decode(u8);
          }
        }
        for (let i = 0; i < count; i++) {
          const r = opts?.loader
            ? await runWasmViaLoader(bytes, { loader: opts.loader, files: hostFilesObj })
            : await runWasmWithHostIO(bytes, { files: hostFilesMap });
          if (!r.supported) { supported = false; break; }
          fastSamples.push(r.execMs);
          lastStdout = r.stdout;
        }
        if (supported) {
          if (input.expected !== undefined && lastStdout !== input.expected) {
            return {status:200,body:{ok:false,executed:true,tier:'fast-wasm',bootMs:0,stdout:lastStdout,expected:input.expected,error:`Expected ${JSON.stringify(input.expected)}, got ${JSON.stringify(lastStdout)}`}};
          }
          return {status:200,body:{ok:true,executed:true,tier:'fast-wasm',bootMs:0,execMs:fastSamples[0],samples:count>1?fastSamples:undefined,stdout:lastStdout}};
        }
      }
    } catch {
      // Fall through to full Linux guest /opt/spore/zero on any non-leaf or parse edge case.
    }
  }
  // One isolated guest per Ultra or Zero wasm32 benchmark. Rebooting the 64 MiB VM
  // five times in one request exceeds the production isolate memory ceiling.
  if((language==='ultra'||language==='zero-wasm') && count>1) {
    const separator='\x1e';
    if(input.stdin||input.expected.includes(separator)) {return {status:400,body:{ok:false,executed:false,error:`${language} bench requires no stdin and no record separators`}};}
    const loop=`for i in 1 2 3 4 5; do ${cmd} || exit 1; printf '\\036'; done`;
    const batch=prepareCmd ? `${prepareCmd} && ${loop}` : loop;
    const {status,body}=await execute({cmd:batch,warmBins,shadow:true,timeoutMs:15000});
    const base={language,action:'bench',target:language==='zero-wasm'?'wasm32-core':'linux-arm64',timing:'single-guest-batch',batchMs:body?.execMs};
    if(status!==200||body?.blocked||body?.ok===false||body?.exitCode!==0) {
      return {status,body:{...base,ok:false,error:body?.error||body?.stderr||'Guest failed'}};
    }
    const parts=String(body.stdout??'').split(separator);
    if(parts.pop()!==''||parts.length!==count) {
      return {status,body:{...base,ok:false,executed:true,error:'Incomplete batch or output mismatch'}};
    }
    if(language==='zero-wasm') {
      const parsed=[];
      try {
        for(const frame of parts) {parsed.push(parseZeroTrace(frame));}
      } catch(e) {
        return {status:502,body:{...base,ok:false,executed:true,error:e.message}};
      }
      if(parsed.some(p=>p.stdout!==input.expected)) {
        return {status,body:{...base,ok:false,executed:true,error:'Output mismatch',stdout:parsed[0].stdout}};
      }
      return {status,body:{...base,ok:true,executed:true,stdout:parsed[0].stdout,steps:parsed[0].trace.steps,fuelConsumed:parsed[0].trace.fuelConsumed,samples:parsed.map((_,i)=>({iteration:i+1,step:body.step}))}};
    }
    if(parts.some(x=>x.replace(/\r?\n$/,'')!==input.expected)) {
      return {status,body:{...base,ok:false,executed:true,error:'Incomplete batch or output mismatch'}};
    }
    return {status,body:{...base,ok:true,executed:true,stdout:parts[0],samples:parts.map((_,i)=>({iteration:i+1,step:body.step}))}};
  }
  for(let i=0;i<count;i++) {
    const fullCmd=prepareCmd ? `${prepareCmd} && ${cmd}` : cmd;
    const {status,body}=await execute({cmd:fullCmd,warmBins,stdin:input.stdin??'',shadow:true,timeoutMs:5000});
    const base={language,action:input.action,target:language==='zero-wasm'?'wasm32-core':'linux-arm64',samples};
    if(status!==200||body?.blocked||body?.ok===false||body?.exitCode!==0) {
      return {status,body:{...base,ok:false,exitCode:body?.exitCode??null,error:body?.error||body?.stderr||body?.stdout||'Guest failed'}};
    }
    const stdout=String(body.stdout??'');
    if(language==='zero') {
      let verification;
      try {verification=JSON.parse(stdout);} catch {return {status:502,body:{...base,ok:false,executed:false,error:'Incomplete verifier response'}};}
      return {status,body:{...base,verification,executed:false,ok:verification.ok===true&&verification.code==='verified',verifyMs:body.execMs}};
    }
    if(language==='zero-wasm') {
      if(input.action==='build') {return {status,body:{...base,ok:true,executed:false,stdout,buildMs:body.execMs,ephemeral:true}};}
      if(input.action==='check') {
        let verification;
        try {verification=JSON.parse(stdout);} catch {return {status:502,body:{...base,ok:false,executed:false,error:'Incomplete verifier response'}};}
        return {status,body:{...base,verification,executed:false,ok:verification.ok===true&&verification.code==='verified',verifyMs:body.execMs}};
      }
      let parsed;
      try {parsed=parseZeroTrace(stdout);} catch(e) {
        return {status:400,body:{...base,ok:false,executed:true,error:e.message}};
      }
      if(input.expected!==undefined&&parsed.stdout!==input.expected) {
        return {status,body:{...base,ok:false,executed:true,error:'Output mismatch',stdout:parsed.stdout}};
      }
      samples.push({execMs:body.execMs,step:body.step});
      return {status,body:{...base,ok:true,executed:true,stdout:parsed.stdout,steps:parsed.trace.steps,fuelConsumed:parsed.trace.fuelConsumed}};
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
