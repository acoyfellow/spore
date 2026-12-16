import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {inspectPolicy,policyState,readPolicy,storePolicy} from '../../src/spores/pull-policy.mjs';

test('Rail policy is scoped to pull and full SHA; no implicit build or command success',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const sql={exec:(q,...args)=>db.prepare(q).all(...args)};
  const readonly={exec(q,...args){assert.ok(q.startsWith('SELECT '));return sql.exec(q,...args);}};
  const head='1'.repeat(40);
  assert.equal(readPolicy(readonly,1,head),null);
  for(const pending of [undefined,null,'0',-1,1,NaN]) {assert.equal(policyState(true,true,pending),'incomplete');}
  for(const [files,state] of [[{'app.js':'export default 1'},'passed'],[{'rail.json':'{'},'failed'],[{'rail.json':'{"maxLatencyMs":-10}'},'failed'],[{'rail.json':'{"checks":["npm test"]}'},'incomplete']]) {
    const result=await inspectPolicy(head,files);
    assert.equal(result.state,state);assert.ok(!JSON.stringify(result).includes('npm test'));
    storePolicy(sql,1,result);
    const saved=readPolicy(readonly,1,head);
    assert.ok(Date.parse(saved.checked));assert.deepEqual(saved,{...result,checked:saved.checked});
    assert.equal(readPolicy(readonly,2,head),null);
    assert.equal(readPolicy(readonly,1,head.slice(0,39)+'2'),null);
  }
});
