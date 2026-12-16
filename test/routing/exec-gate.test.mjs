import assert from 'node:assert/strict';
import test from 'node:test';
import {checkExecutionGate} from '../../src/spores/exec-gate.mjs';
import {SEMGUARD_CHECK_CMD} from '../../src/semguard.mjs';

test('A failing or unavailable checker cannot produce a passed execution gate',async()=>{
  for(const [result,expected] of [
    [{exitCode:0,stdout:'{"passed":true}'},'passed'],
    [{exitCode:1,stdout:'{"passed":false,"violations":[{"rule":"layers"}]}'},'rejected'],
    [{exitCode:0,stdout:'{"passed":"false"}'},'rejected'],
    [{exitCode:0,stdout:'{"passed":true,"counts":{"errors":1}}'},'rejected'],
    [{exitCode:127,stdout:''},'unavailable'],
    [{exitCode:1,stdout:'{"passed":true}'},'unavailable'],
    [{exitCode:0,blocked:true,stdout:'{"passed":true}'},'unavailable'],
    [null,'unavailable']
  ]) {
    const {gate,report}=await checkExecutionGate(async(file,args,opts)=>{
      assert.equal(file,'/bin/sh');assert.deepEqual(args,['-c',SEMGUARD_CHECK_CMD]);assert.equal(opts.shadow,true);
      if(!result) {throw new Error('checker timeout');}
      return result;
    });
    assert.equal(gate,expected);assert.equal(report.passed,expected==='passed');
  }
});
