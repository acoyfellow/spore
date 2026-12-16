import {test} from 'node:test';
import assert from 'node:assert/strict';
import {peel,uniqueCommit,resolveRefOid,historyPack} from '../../src/spores/git-history.mjs';
const bytes=text=>new TextEncoder().encode(text);
const id=n=>n.toString(16).padStart(40,'0');
const commit=parent=>({type:'commit',content:bytes((parent ? `parent ${parent}` : '')+'\n\nmessage')});
const tag=(oid,type)=>({type:'tag',content:bytes(`object ${oid}\ntype ${type}\ntag nested\n`)});

test('exactly 16 nested tags, reject malformed or incorrectly typed targets',()=>{
  const objects=new Map([[id(1),commit()]]);
  for(let n=2;n<=18;n++) {objects.set(id(n),tag(id(n-1),n===2?'commit':'tag'));}
  assert.equal(peel(objects,id(17)),id(1));
  assert.throws(()=>peel(objects,id(18)),/nested/);
  objects.set(id(2),tag(id(1),'tree'));
  assert.throws(()=>peel(objects,id(2)),/Invalid/);
  objects.set(id(2),tag(id(1)+' ','commit'));
  assert.throws(()=>peel(objects,id(2)),/Invalid/);
  objects.set(id(2),{type:'tree'});
  assert.equal(peel(objects,id(2)),null);
});

test('commit prefix search ignores dangling pack entries, deduplicates ancestors, rejects ambiguity and incomplete history',()=>{
  const a='abcdef0'+'1'.repeat(33),b='abcdef0'+'2'.repeat(33);
  const objects=new Map([[id(1),commit(a)],[id(2),commit(a)],[a,commit()],[b,commit()]]);
  assert.equal(uniqueCommit(objects,[id(1),id(2)],'abcdef0'),a);
  assert.equal(uniqueCommit(objects,[id(1),b],'abcdef0'),null);
  assert.equal(uniqueCommit(objects,[id(1),b],'abcdef02'),b);
  assert.throws(()=>uniqueCommit(objects,[id(3)],'abcdef0'),/Incomplete/);
  objects.delete(a);
  assert.throws(()=>uniqueCommit(objects,[id(1)],'abcdef0'),/Incomplete/);
});

test('named refs win over hexadecimal abbreviations; excessive fanout fails before pack request',async()=>{
  const refs=[`${id(1)} refs/heads/abcdef0`,{ref:'refs/tags/abcdef0',target:id(2)}];
  assert.equal(resolveRefOid({refs},'abcdef0'),id(1));
  const status={refs:Array.from({length:257},(_,i)=>({refname:'refs/heads/'+i,oid:id(i+1)}))};
  await assert.rejects(historyPack({},'demo','abcdef0',status),/distinct Git tips/);
});
