import test from 'node:test';
import assert from 'node:assert/strict';
import {forkNames,validReservation,forkBatch} from '../../src/spores/fork.mjs';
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

test('reservations bind each command by index and exclude source and other owners',()=>{
  const valid=boxes=>validReservation(['a','b'],boxes,'u','u--src');
  assert.ok(valid(['u--a','u--b']));
  for(const bad of [null,[],['u--a'],Array(2),['u--b','u--a'],['v--a','u--b'],['u--a','u--a'],['u--a','u--b','u--c']]) {assert.equal(valid(bad),false);}
  assert.equal(validReservation(['a'],['u--a'],'u','u--a'),false);
});

test('export precedes reservation and every partial result remains attributable without retries',async()=>{
  const calls=[],recorded=[];
  const input={source:'src',sourceDo:'u--src',prefix:'u',targets:['a','b','c'].map(box=>({box,cmd:box})),
    load:async()=>({step:2,entries:[]}),
    reserve:async names=>{calls.push('reserve');return {status:201,data:{ownerHandle:'maple',boxes:names.map(n=>'u--'+n)}};},
    copy:async (source,bundle,item)=>{calls.push(item.box+':'+item.cmd);if(item.cmd==='b'){throw Error('import');}return {box:item.box};},
    record:async box=>{recorded.push(box);if(box==='u--c'){throw Error('record');}},
  };
  await assert.rejects(forkBatch({...input,load:async()=>{throw Error('export');}}),/export/);
  assert.deepEqual(calls,[]);
  const {status,body}=await forkBatch(input);
  assert.equal(status,503);assert.equal(body.ok,false);assert.equal(body.target,undefined);
  assert.deepEqual(body.forks,[{box:'a',state:'imported'},{box:'b',state:'import-unconfirmed'},{box:'c',state:'imported-record-unconfirmed'}]);
  assert.deepEqual(calls,['reserve','u--a:a','u--b:b','u--c:c']);assert.deepEqual(recorded,['u--a','u--c']);
});
