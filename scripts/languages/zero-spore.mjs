// A user-invoked Linux evaluator, never a public Worker endpoint.
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {evaluateZero} from './zero.mjs';
const [boxUrl,path,action='test',input='',expected]=process.argv.slice(2);
const url=new URL(boxUrl);
const local=url.hostname==='127.0.0.1'&&url.protocol==='http:';
if((!local&&url.origin!==['https:','','spore.customer0.dev'].join('/'))||url.pathname!=='/mcp'||!url.searchParams.get('box')||!url.searchParams.get('owner')||url.username||url.password) {throw new Error('Expected a box-specific Spore MCP URL');}
if(!path?.endsWith('.hex')) {throw new Error('Expected workspace leaf path');}
const headers={'content-type':'application/json'};
if(local&&process.env.SPORE_DEV_COOKIE) {headers.cookie=process.env.SPORE_DEV_COOKIE;}
if(!local&&process.env.SPORE_MCP_TOKEN) {headers.authorization=`Bearer ${process.env.SPORE_MCP_TOKEN}`;}
const res=await fetch(url,{method:'POST',headers,redirect:'error',signal:AbortSignal.timeout(30000),body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'language_exec',arguments:{path,action:'check'}}})});
const {result}=await res.json();
const receipt=result?.structuredContent;
const leaf=receipt?.verification?.leaf;
if(!res.ok||result?.isError||!receipt?.ok||receipt.language!=='zero'||receipt.executed!==false||!leaf?.sha256||!(/^[a-f0-9 ]{2,384}$/i).test(leaf.hex)) {throw new Error('Spore verification failed');}
const dir=mkdtempSync(join(tmpdir(),'spore-zero-'));
try {
  const file=join(dir,'leaf.hex');
  writeFileSync(file,leaf.hex);
  const check=evaluateZero(file,{action:'check'});
  if(check.digest!==leaf.sha256) {throw new Error('ARM64 and x64 verifier digests disagree');}
  const execution=evaluateZero(file,{action,input,expected,repeat:5});
  console.log(JSON.stringify({path,armVerifyMs:receipt.verifyMs,...execution}));
} finally {rmSync(dir,{recursive:true,force:true});}
