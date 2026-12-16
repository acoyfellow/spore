import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {BoxTracer} from '../../src/trace.mjs';
import {readTraceHistory,traceSequence} from '../../src/spores/trace-history.mjs';

test('archive preserves exact redacted execution and replay groups beyond eviction and rehydration',t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const sql={exec(query,...args){const rows=db.prepare(query).all(...args);rows.toArray=()=>[...rows];return rows;}};
  const tracer=new BoxTracer({sql});
  const prefix='a'.repeat(40);
  const receipt={index:4,entryHash:'b'.repeat(64)};
  const exec=tracer.record('exec',{cmd:'private-cmd /private-path',actor:'private-actor',receipt,verdict:'rolled_back',runId:prefix+'1'});
  for(let i=0;i<350;i++) {tracer.record('file_write',{runId:prefix+'2'});}
  const restarted=new BoxTracer({sql});
  assert.equal(restarted.list(300).length,120);
  assert.equal(sql.exec('SELECT COUNT(*) AS n FROM __spore_traces__ WHERE seq=1')[0].n,0);
  assert.equal(restarted.record('snapshot',{runId:prefix+'1'}).seq_no,352);
  const readonly={exec(q,...args){assert.ok(q.startsWith('SELECT '));return sql.exec(q,...args);}};
  const read=(id,replay)=>readTraceHistory(readonly,id,replay).traces;
  assert.equal(read(null).length,60);
  const [first]=read('1');assert.equal(first.seq_no,exec.seq_no);assert.equal(first.verdict,'rolled_back');
  assert.equal(first.receiptRun,`r4-${receipt.entryHash}`);
  assert.deepEqual(read(prefix+'1',true).map(r=>r.seq_no),[1,352]);
  assert.throws(()=>read(prefix+'2',true),RangeError);
  assert.deepEqual(read(prefix,true),[]);
  for(const id of ['01','0','-1','1e0','1.0','+1','1 ','9007199254740992']) {
    assert.equal(traceSequence(id),null);assert.deepEqual(read(id),[]);
  }
  assert.equal(traceSequence('9007199254740991'),Number.MAX_SAFE_INTEGER);
  assert.equal(traceSequence(1),null);
  const raw=sql.exec('SELECT detail FROM trace_history WHERE seq=1')[0].detail;
  assert.doesNotMatch(raw,/private-|argv|box_id|actor/);
  assert.equal(sql.exec('SELECT count(*) AS n FROM trace_history')[0].n,352);
});
