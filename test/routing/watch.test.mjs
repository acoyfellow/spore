import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxRegistryStore,handleRegistryCrewAndPushRoute} from '../../src/box-registry.mjs';
import {PushSubscriptionStore} from '../../src/push-notifications.mjs';
import {watchTopic} from '../../src/spores/route-owner.mjs';

test('Registry dispatch uses registered handle, scoped topic and current readers only',async t=>{
  const registry=new BoxRegistryStore();
  const push=new PushSubscriptionStore();
  const services={boxRegistry:registry,pushSubscriptions:push,communityStore:{getProfileByEmail:email=>({handle:email.split('@')[0]+'-profile'})}};
  const sent=[];
  t.mock.method(globalThis,'fetch',async (endpoint,opts)=>{
    sent.push([endpoint,JSON.parse(opts.body).url]);return new Response(null,{status:201});
  });
  const dispatch=async body=>{
    const url=new URL('https://spore.internal/_registry/push/dispatch');
    const request=new Request(url,{method:'POST',body:JSON.stringify({...body,eventType:'deploy',url:'/wrong'})});
    const response=await handleRegistryCrewAndPushRoute({pathname:url.pathname,request,url,services});
    return response.json();
  };
  for (const doName of ['',null,'UPPER','has space','orchard']) {assert.equal(watchTopic({name:'orchard',doName}),null);}
  for(const owner of ['maple','cedar']) {
    const box=`u-${owner}--orchard`;
    registry.mem.set(box,{doName:box,name:'orchard',ownerEmail:owner+'@example.test',visibility:'private',sharedWith:['guest@example.test']});
    for (const who of ['guest','other']) {
      assert.ok(push.subscribe({box,ownerEmail:who+'@example.test',endpoint:`https://push.example.test/${owner}/${who}`}).ok);
    }
  }
  assert.equal((await dispatch({box:'orchard'})).sent,0);
  const args={box:'orchard',repositoryEmail:'maple@example.test'};
  assert.equal((await dispatch(args)).sent,1);
  registry.mem.get('u-maple--orchard').sharedWith=[];
  assert.equal((await dispatch(args)).sent,0);
  assert.equal((await dispatch({doName:'u-cedar--orchard'})).sent,1);
  assert.deepEqual(sent,[['https://push.example.test/maple/guest','/maple-profile/orchard'],['https://push.example.test/cedar/guest','/cedar-profile/orchard']]);
});
