import {initTraceHistory} from "../../src/spores/trace-history.mjs";
import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { ReceiptChainStore } from '../../src/receipt-chain.mjs';
import { readRunHistory } from '../../src/spores/run-history.mjs';
import { parseRepoSection,repoSectionPath } from '../../shared/canonical-route.mjs';
import { loadRepoSectionData } from '../../src/spores/repo-sections.mjs';
import { renderSporeSsr } from '../../vendor/site-ssr.mjs';

test('durable run tabs use exact SQLite signed receipts without generating keys or executing on GET',async t=>{
  const db = new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const sql = {exec(query,...args){const stmt=db.prepare(query);return stmt.all(...args);}};
  const store = new ReceiptChainStore(sql);
  initTraceHistory(sql);
  assert.deepEqual(readRunHistory(sql,null),{runs:[]});
  assert.equal(sql.exec('SELECT * FROM receipt_keys').length,0);
  const receipt = await store.append({cmd:'private-fixture-text',exitCode:7,beforeEntries:[],afterEntries:[],kernelSummary:{execs:[{pid:11,path:'private-fixture-path'}],records:9}});
  const id = `r0-${receipt.entryHash}`;
  for(let i=0;i<61;i++) {await store.append({cmd:'later',exitCode:0,beforeEntries:[],afterEntries:[]});}
  assert.equal(readRunHistory(sql,null).runs.length,60);
  const readonly = {exec(q,...args){assert.match(q,/^SELECT /);return sql.exec(q,...args);}};
  const env = {SPORE:{idFromName:n=>n,get:box=>({fetch:async req=>{
    assert.equal(box,'authorized-demo');
    const u = new URL(req.url);
    assert.equal(req.method,'GET');
    assert.equal(u.pathname,'/_run-history');
    return Response.json(readRunHistory(readonly,u.searchParams.get('id')));
  }})}};
  const read = async path=>{
    const url = new URL('/leo/demo/'+path,'http://localhost');
    const route = parseRepoSection(url.pathname,url.search);
    assert.equal(repoSectionPath(route),url.pathname+url.search);
    return loadRepoSectionData({env,box:'authorized-demo',route});
  };
  for(const [suffix,expected] of [['','exitCode'],['/logs','process'],['/receipts',receipt.signature]]) {
    const pathname = `/leo/demo/runs/${id}${suffix}`;
    const {data,status} = await read('runs/'+id+suffix);
    assert.equal(status,200);
    assert.ok(!JSON.stringify(data).includes('private-fixture'));
    const rendered = await renderSporeSsr({pathname,bootPayload:{repoSection:data}});
    assert.equal(rendered.failures,0);
    assert.ok(rendered.html.includes(expected));
    assert.ok(rendered.html.includes(`/runs/${id}/logs`));
  }
  const replay = await read(`replay/${id}?step=2`);
  assert.equal(replay.data.traces[2].exitCode,7);
  assert.equal((await read(`replay/${id}?step=3`)).status,404);
  assert.equal((await read(`runs/r1-${receipt.entryHash}`)).status,404);
  for (const suffix of ['/bad','/logs/extra','/receipts/extra']) {assert.equal(parseRepoSection(`/leo/demo/runs/${id}${suffix}`),null);}
});
