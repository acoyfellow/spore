import test from 'node:test';
import assert from 'node:assert/strict';
import {createSeededDoSqlite} from '../helpers/do-sqlite.mjs';
import {RegistryServices} from '../../src/box-registry.mjs';
import {cleanupBoxReferencesInRegistry} from '../../src/account-delete.mjs';
import {socialKey} from '../../src/spores/social-key.mjs';

test('scoped favorites survive rename, ignore bare rows and isolate same-name cleanup',async()=>{
  const services=new RegistryServices({storage:{sql:createSeededDoSqlite().sql}});
  const store=services.communityStore;
  const userEmail='guest@example.test';
  const records=[];
  for(const owner of ['maple','cedar']) {
    const email=owner+'@example.test';
    store.upsertProfile({email,handle:owner});
    const identity={authenticated:true,user:{email,sub:owner}};
    const {record}=await services.boxRegistry.createBox({name:'orchard',identity,visibility:'public'});
    records.push(record);
  }
  const [a,b]=records.map(socialKey);
  const feed=()=>store.buildFeed({publicBoxes:records,viewerEmail:userEmail}).items.map(i=>[i.ownerHandle,i.stars]).sort();
  store.toggleStar({boxName:'orchard',userEmail});
  assert.deepEqual(feed(),[['cedar',0],['maple',0]]);
  store.toggleStar({boxName:a,userEmail});
  store.upsertProfile({email:'maple@example.test',handle:'oak'});
  assert.deepEqual(feed(),[['cedar',0],['oak',1]]);
  store.toggleStar({boxName:b,userEmail});
  assert.equal(cleanupBoxReferencesInRegistry({services,doName:records[0].doName}).deleted.stars,1);
  assert.deepEqual(feed(),[['cedar',1],['oak',0]]);
  assert.equal(store.getBoxSocialStats('orchard').stars,1);
});

test('long scoped favorites stay distinct; invalid catalog segments rejected',()=>{
  const store=new RegistryServices({storage:{sql:createSeededDoSqlite().sql}}).communityStore;
  const key=suffix=>socialKey({ownerHandle:'a'.repeat(32),name:'b'.repeat(47)+suffix});
  store.toggleStar({boxName:key('x'),userEmail:'reader@example.test'});
  assert.equal(store.getBoxSocialStats(key('x')).stars,1);
  assert.equal(store.getBoxSocialStats(key('y')).stars,0);
  assert.throws(()=>socialKey({name:'orchard'}),TypeError);
  assert.throws(()=>socialKey({name:'orchard',ownerHandle:'cedar/maple'}),TypeError);
});
