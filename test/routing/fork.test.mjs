import test from 'node:test';
import assert from 'node:assert/strict';
import {forkNames} from '../../src/spores/fork.mjs';
import {forkWorkspace} from '../../src/mcp.mjs';

test('fork names are exact, unique and never silently normalized',()=>{
  assert.deepEqual(forkNames([{box:'copy_1.0'},{box:'x'.repeat(48)}]),['copy_1.0','x'.repeat(48)]);
  for(const names of [[],['dup','dup'],['a-'],['a.git'],['a/b'],['a b'],['ABC'],['x'.repeat(49)],Array.from({length:11},(_,i)=>String(i))]) {
    assert.equal(forkNames(names.map(box=>({box}))),null);
  }
  assert.equal(forkNames(Array(1)),null);
});

test('rejected or incomplete imports never fall through to a second command request',async()=>{
  for(const [status,payload] of [[400,{ok:false}],[200,{ok:false}],[200,{ok:true,step:1}]]) {
    const calls=[];
    const env={SPORE:{idFromName:n=>n,get:name=>({fetch(req){
      calls.push([name,new URL(req.url).pathname,req.headers.get('x-spore-box')]);
      return name==='source'?Response.json({entries:[],step:1}):Response.json(payload,{status});
    }})}};
    await assert.rejects(forkWorkspace(env,'source',[{box:'target',cmd:'pwd',fresh:true}]),/import failed|Missing fork command/);
    assert.deepEqual(calls,[['source','/_export','source'],['target','/_import','target']]);
  }
});
