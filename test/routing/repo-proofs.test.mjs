import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {ReceiptChainStore} from '../../src/receipt-chain.mjs';
import {readRepoProof} from '../../src/spores/repo-proofs.mjs';
import {loadRepoSectionData} from '../../src/spores/repo-sections.mjs';
import {parseRepoSection} from '../../shared/canonical-route.mjs';
import {renderSporeSsr} from '../../vendor/site-ssr.mjs';

test('repository proofs are read-only, box-local and checked against real signed SQLite entries',async t=>{
  const boxes = new Map();
  for (const owner of ['alice','bob']) {
    const db = new DatabaseSync(':memory:');
    t.after(()=>db.close());
    const sql = {exec:(q,...args)=>db.prepare(q).all(...args)};
    boxes.set(owner,{db,store:new ReceiptChainStore(sql)});
  }
  const env = {SPORE:{idFromName:n=>n,get:name=>({fetch:async req=>{
    assert.equal(req.method,'GET');
    const url = new URL(req.url);
    assert.equal(url.pathname,'/_repo-proof');
    assert.equal(url.searchParams.get('box'),name);
    const sql = {exec(q,...args){assert.match(q,/^SELECT /);return boxes.get(name).db.prepare(q).all(...args);}};
    return Response.json(await readRepoProof(sql,url.searchParams.get('hash')));
  }})}};
  const load = (box,hash)=>loadRepoSectionData({env,box,route:parseRepoSection(`/${box}/demo/proofs${hash?'/'+hash:''}`)});
  const {db,store} = boxes.get('alice');
  assert.deepEqual((await load('alice')).data.items,[]);
  assert.equal(db.prepare('SELECT count(*) n FROM receipt_keys').get().n,0);
  const input = {cmd:'private-fixture-text',beforeEntries:[],afterEntries:[],exitCode:3};
  const zero = await store.append(input);
  const r = await store.append(input);
  const hash = r.entryHash;
  assert.equal((await load('alice',zero.entryHash)).status,200);
  const list = (await load('alice')).data;
  assert.equal(list.items[0].id,hash);
  const proof = (await load('alice',hash)).data;
  assert.equal(proof.bundle.signature,r.signature);
  assert.equal(proof.bundle.exitCode,3);
  const ssr = await renderSporeSsr({pathname:proof.canonicalPath,bootPayload:{repoSection:proof}});
  assert.equal(ssr.failures,0);
  assert.ok(ssr.html.includes(`/alice/demo/runs/r1-${hash}/receipts`));
  assert.ok(!JSON.stringify(ssr).includes(input.cmd));
  assert.equal((await load('bob',hash)).status,404);
  for(const invalid of [hash.toUpperCase(),hash.slice(0,24),'x'.repeat(64)]) {assert.equal((await load('alice',invalid)).status,404);}
  for(const change of [{exitCode:0},{signature:'0'.repeat(128)}]) {
    db.prepare('UPDATE receipt_chain SET receipt_json=? WHERE idx=1').run(JSON.stringify({...r,...change}));
    assert.deepEqual(await load('alice',hash),{status:503,data:null});
  }
  db.prepare('UPDATE receipt_chain SET receipt_json=? WHERE idx=1').run(JSON.stringify(r));
  db.prepare('UPDATE receipt_chain SET entry_hash=? WHERE idx=0').run('0'.repeat(64));
  assert.deepEqual(await load('alice',hash),{status:503,data:null});
});
