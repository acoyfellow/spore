import test from 'node:test';
import assert from 'node:assert/strict';
import {languageExec,languagePlan} from '../src/language-exec.mjs';
import {classifyMcpToolAction} from '../src/mcp.mjs';

test('language_exec requires exec access and accepts only valid workspace paths',()=>{
  assert.equal(classifyMcpToolAction('language_exec'),'exec');
  for(const path of ['../a.py','x;echo.js','$(id).lua','/x/../a.hex','x%2fy.py','a.js\n','a.bin']) {
    assert.throws(()=>languagePlan({path,action:'run'}));
  }
});
test('zero cannot claim execution or succeed with incomplete output',async()=>{
  assert.throws(()=>languagePlan({path:'a.hex',action:'run'}));
  for(const stdout of ['{','{}','{"ok":true,"code":"verified"}']) {
    const {body}=await languageExec({path:'sum.hex',action:'check'},async req=>{
      assert.equal(req.cmd,'/opt/spore/zero verify-leaf --file /workspace/sum.hex --json');
      assert.equal(req.shadow,true);
      return {status:200,body:{exitCode:0,stdout}};
    });
    assert.equal(body.executed,false);assert.equal(body.ok,stdout.length>2);
  }
});
test('bench checks every sample and stops on first mismatch',async()=>{
  for(const limit of [2,6]) {
    let i=0;
    const {body}=await languageExec({path:'/sum.js',expected:'294',action:'bench'},async req=>{
      assert.equal(req.shadow,true);
      return {status:200,body:{exitCode:0,stdout:++i<limit?'294\n':'295\n',execMs:7}};
    });
    assert.equal(body.ok,limit===6);assert.equal(i,Math.min(5,limit));assert.equal(body.samples.length,limit-1);
  }
});
test('Ultra routes named source into the pinned compiler, with separate check, build and JIT steps',()=>{
  for(const action of ['check','build','run','test','bench']) {
    const p=languagePlan({path:'src/main.ultra',action,expected:'42'});
    assert.deepEqual(p.warmBins,['ultra']);
    assert.equal(p.cmd,`/opt/spore/ultra ${['check','build'].includes(action)?action:'run'} /workspace/src/main.ultra${action==='build'?' -o /tmp/spore-ultra-build':''}`);
  }
});
test('Ultra bench validates all five frames in one shadow guest and reports aggregate time only',async()=>{
  const good='hello\n\x1e'.repeat(5);
  for(const stdout of [good,good.slice(0,-1),good.replace('hello','bye'),good+good]) {
    let calls=0;
    const {body}=await languageExec({path:'main.ultra',action:'bench',expected:'hello'},async req=>{
      assert.equal(req.shadow,true);assert.match(req.cmd,/for i in 1 2 3 4 5/);calls++;
      return {status:200,body:{exitCode:0,stdout,execMs:67}};
    });
    assert.equal(calls,1);assert.equal(body.ok,stdout===good);assert.equal(body.batchMs,67);
    if(body.ok){assert.equal(body.samples.length,5);assert.equal(body.samples[0].execMs,undefined);}
  }
});

test('Zero wasm.hex packs, verifies, traces and benches in one shadow guest', async () => {
  const traceJson = JSON.stringify({
    ok: true, code: 'traced', status: 'returned', exportName: 'main',
    values: [{ type: 'i32', hex: '0x00000126', dec: '294' }], steps: 6, fuelConsumed: 6,
  });

  const chk = await languageExec({ path: 'sum-wasm.wasm.hex', action: 'check' }, async req => {
    assert.match(req.cmd, /zero pack --file \/workspace\/sum-wasm\.wasm\.hex/);
    assert.match(req.cmd, /zero verify-wasm-leaf --wasm \/tmp\/spore-zero\.wasm --json/);
    assert.deepEqual(req.warmBins, ['zero']);
    return { status: 200, body: { exitCode: 0, stdout: JSON.stringify({ ok: true, code: 'verified' }), execMs: 4 } };
  });
  assert.equal(chk.body.ok, true);
  assert.equal(chk.body.executed, false);
  assert.equal(chk.body.language, 'zero-wasm');

  const tst = await languageExec({ path: 'sum-wasm.wasm.hex', action: 'test', expected: '294' }, async req => {
    assert.match(req.cmd, /zero trace --wasm \/tmp\/spore-zero\.wasm --json/);
    return { status: 200, body: { exitCode: 0, stdout: traceJson, execMs: 3, step: 7 } };
  });
  assert.equal(tst.body.ok, true);
  assert.equal(tst.body.executed, true);
  assert.equal(tst.body.stdout, '294');
  assert.equal(tst.body.steps, 6);

  const goodBatch = `${traceJson}\x1e`.repeat(5);
  let calls = 0;
  const bnc = await languageExec({ path: 'sum-wasm.wasm.hex', action: 'bench', expected: '294' }, async req => {
    calls++;
    assert.match(req.cmd, /for i in 1 2 3 4 5/);
    assert.match(req.cmd, /zero trace --wasm \/tmp\/spore-zero\.wasm --json/);
    return { status: 200, body: { exitCode: 0, stdout: goodBatch, execMs: 12, step: 8 } };
  });
  assert.equal(calls, 1);
  assert.equal(bnc.body.ok, true);
  assert.equal(bnc.body.batchMs, 12);
  assert.equal(bnc.body.samples.length, 5);
  assert.equal(bnc.body.stdout, '294');

  const mismatch = await languageExec({ path: 'sum-wasm.wasm.hex', action: 'test', expected: '999' }, async () => {
    return { status: 200, body: { exitCode: 0, stdout: traceJson, execMs: 2, step: 9 } };
  });
  assert.equal(mismatch.body.ok, false);
  assert.equal(mismatch.body.error, 'Output mismatch');
});
