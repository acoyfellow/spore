import { readFileSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const pins = {
  zero:'163157e831984df62d3690da4a25bdd789a3ddd3797da9fbf669ca565401544d',
  'guest-exec':'91321435e0225ecb2f82d0b2e8203d2fafd9850e53675d50fe4f4cf152b993a3',
};
export function evaluateZero(file, {dir=process.env.ZERO_DIR, input='', action='run', repeat=1, expected}={}) {
  if(process.platform!=='linux'||process.arch!=='x64'||!dir) {throw new Error('Set ZERO_DIR to the pinned linux-x64 v0.14.0 tools');}
  if(!['check','run','test','bench'].includes(action)||!Number.isInteger(repeat)||repeat<1||repeat>20||! /^(?:[\da-f]{2}){0,4096}$/i.test(input)) {throw new Error('Invalid action, repeats or input hex');}
  if(['test','bench'].includes(action)&&! /^-?\d+$/.test(String(expected))) {throw new Error('Expected decimal result required');}
  const root=realpathSync(dir);
  for(const [name,hash] of Object.entries(pins)) {
    const path=realpathSync(join(root,name));
    if(dirname(path)!==root||createHash('sha256').update(readFileSync(path)).digest('hex')!==hash) {throw new Error(`Unexpected ${name} digest or location`);}
  }
  function call(args){
    const r=spawnSync(join(root,'zero'),[...args,'--json'],{encoding:'utf8',timeout:10000,env:{PATH:'/usr/bin:/bin',LANG:'C'}});
    if(r.error) {throw r.error;}
    const body=JSON.parse(r.stdout||r.stderr);
    if(r.status!==0||!body.ok) {throw new Error(JSON.stringify(body).slice(0,1200));}
    return body;
  }
  const v=call(['verify-leaf','--file',realpathSync(file)]);
  const hex=v.leaf.hex.replaceAll(' ','');
  if(v.code!=='verified'||! /^(?:[a-f0-9]{2}){1,128}$/i.test(hex)) {throw new Error('No verified leaf');}
  const proof={language:'zero',version:'0.14.0',target:'linux-x64',digest:v.leaf.sha256,bytes:v.leaf.bytes,verified:true};
  if(action==='check') {return {...proof,ok:true,executed:false};}
  const wallUs=[];let result;
  for(let i=0;i<(action==='bench'?repeat:1);i++) {
    const r=call(['run-leaf','--code-hex',hex,...(input?['--stdin-hex',input]:[]),'--timings']);
    if(!r.verified||r.outcome!=='returned'||!r.isolation?.seccomp||!r.isolation.namespaces||!r.isolation.required) {throw new Error('Guest execution or isolation failed');}
    result=r.resultDec;
    if(expected!==undefined&&result!==String(expected)) {throw new Error(`Expected ${expected}, got ${result}`);}
    wallUs.push(r.wallUs);
  }
  return {...proof,ok:true,executed:true,result,wallUs};
}
if(process.argv[1]===fileURLToPath(import.meta.url)) {
  const [file,action,input,expected,n]=process.argv.slice(2);
  console.log(JSON.stringify(evaluateZero(file,{action,input,expected,repeat:Number(n??5)})));
}
