import test from 'node:test';
import assert from 'node:assert/strict';
import {plan,completeMatrix} from '../../scripts/routing-plan.mjs';

test('routing evidence requires every distinct stage, in order, with successful exits and digests',()=>{
  const rows=plan.map(([label])=>({label,ok:true,code:0,sha256:'f'.repeat(64)}));
  assert.equal(rows.length,16);
  assert.ok(rows.some(x=>x.label==='check-fork-routing'));
  assert.ok(completeMatrix(rows));
  for(const patch of [{ok:false},{code:1},{sha256:'bad'},{label:rows[1].label}]) {
    assert.equal(completeMatrix([{...rows[0],...patch},...rows.slice(1)]),false);
  }
  assert.equal(completeMatrix(rows.slice(0,-1)),false);
  assert.equal(completeMatrix([...rows,rows[0]]),false);
});
