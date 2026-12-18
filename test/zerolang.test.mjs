import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSporeBinsFs} from '../src/bin-lazy-fs.mjs';
import {ZERO, ZERO_VERIFY} from '../src/zerolang.mjs';
import {getSporeById} from '../src/spores.mjs';
import {runPolyglotPing,POLYGLOT_LANGUAGES} from '../src/polyglot.mjs';

test('Zero rejects corrupt downloads and does not cache failures',async()=>{
 let n=0;
 const fs=createSporeBinsFs({fetchImpl:async url=>{assert.ok(url.endsWith(`/v${ZERO.version}/${ZERO.asset}`));return new Response(new Uint8Array(n++ ? ZERO.size : 1));}});
 assert.equal(fs.getattr('zero').size,ZERO.size);assert.equal(n,0);
 await assert.rejects(fs.open('zero'),/size mismatch/);
 await assert.rejects(fs.open('zero'),/checksum mismatch/);
 assert.equal(n,2);
});
test('Zero is discoverable but verifier cost is not execution time',async()=>{
 assert.ok(getSporeById('zero').starters.includes(ZERO_VERIFY));
 assert.ok(!POLYGLOT_LANGUAGES.some(l=>l.id==='zero'));
 let input;
 const env={SPORE:{idFromName:n=>n,get:()=>({fetch:async req=>{input=await req.json();return Response.json({exitCode:0,stdout:'ok'});}})}};
 const r=await runPolyglotPing({env,langId:'zero'});
 assert.equal(input.cmd,ZERO_VERIFY);assert.deepEqual(input.warmBins,['zero']);assert.equal(r.phase,'verify');assert.equal(r.executed,false);
});

test('all four languages have editor and discovery metadata',async()=>{
 const {detectLanguage,tokenizeSource}=await import('../site/src/spores/syntax.ts');
 for(const id of ['zero','ultra','blood','rattle']) {
   const {language}=getSporeById(id);
   assert.equal(detectLanguage('main.'+language.extension).id,id==='zero'?'hex':id);
 }
 const source='fn f() requires { true } ensures { true } {}';
 const tokens=tokenizeSource('main.rt',source);
 assert.equal(tokens.map(t=>t.text).join(''),source);
 assert.ok(tokens.some(t=>t.kind==='kw' && t.text==='requires'));
});

test('unsupported targets never fall through to a successful shell sample',async()=>{
 for(const langId of ['ultra','rattle','typo']){
   const r=await runPolyglotPing({env:{},langId});
   assert.equal(r.ok,false);assert.equal(r.executed,false);
   assert.equal(r.code,langId==='typo'?'UNKNOWN_LANGUAGE':'RUNNER_UNAVAILABLE');
 }
});
