// Loopback only. Inert subscription addresses; no delivery, permission prompt or external mirror operation.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
const base='http://127.0.0.1:'+Number(process.env.ROUTING_TEST_PORT??8843);
assert.deepEqual(await (await fetch(base+'/__fixture?owners',{method:'POST',redirect:'error'})).json(),{owner:'maple'});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
const api=base+'/api/boxes/orchard/';
const watch=owner=>api+'subscribe?owner='+owner;
try {
  for(const width of [390,1280]) {
    const page=await browser.newPage({viewport:{width,height:840}});
    page.setDefaultTimeout(5000);
    const errors=[],seen=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(r.url().includes('/subscribe')) {seen.push(r.method()+' '+r.url());}});
    const client=page.request;
    assert.equal((await client.get(watch('maple'))).status(),404);
    assert.equal((await client.post(base+'/auth/dev-login',{data:{email:'maple@example.test'},maxRedirects:0})).status(),200);
    for(const kind of ['subscribe','trunk-sync']) {
      for(const suffix of ['','?owner=maple&owner=cedar']) {assert.equal((await client.get(api+kind+suffix)).status(),400);}
    }
    const data={endpoint:'https://push.example.test/fixture',events:['deploy']};
    assert.equal((await client.post(watch('missing'),{data})).status(),404);
    const check=async(owner,subscribed)=>{
      const res=await client.get(watch(owner));assert.equal(res.status(),200);
      assert.deepEqual(await res.json(),{ok:true,subscribed,subscriptions:subscribed?[data]:[]});
    };
    for(const owner of ['maple','cedar']) {
      await check(owner,false);
      const result=await client.post(watch(owner),{data});
      assert.deepEqual(await result.json(),{ok:true});await check(owner,true);
    }
    const open=async(owner,label)=>{
      const btn=page.locator('#btn-repo-subscribe');await btn.waitFor({state:'attached'});
      if(width===390) {await page.locator('#btn-repo-more').click();}
      const before=seen.length;
      await btn.click();
      await page.getByRole('button',{name:label,exact:true}).waitFor();
      assert.deepEqual(seen.slice(before),['GET '+watch(owner)]);
    };
    for(const owner of ['cedar','maple']) {
      await page.goto(base+'/'+owner+'/orchard');
      await open(owner,'Unsubscribe');
      const [del]=await Promise.all([page.waitForResponse(r=>r.request().method()==='DELETE'),page.locator('#btn-repo-subscribe-submit').click()]);
      assert.equal(del.url(),watch(owner));assert.equal(del.status(),200);
      await check(owner,false);
      if(owner==='cedar') {await check('maple',true);}
      await page.reload();await open(owner,'Enable push notifications');
    }
    assert.equal(seen.length,6);
    assert.equal((await client.get(api+'trunk-sync?owner=cedar')).status(),403);
    await page.goto(base+'/maple/orchard/settings');
    const [mirror]=await Promise.all([page.waitForResponse(r=>r.url().startsWith(api+'trunk-sync')),page.getByText('Git & Doors',{exact:true}).first().click()]);
    assert.equal(mirror.url(),api+'trunk-sync?owner=maple');assert.equal(mirror.status(),200);
    const result=await mirror.json();assert.equal(result.ownerHandle,'maple');assert.ok(result.workflowYaml.includes('/maple/orchard.git'));
    assert.deepEqual(errors,[]);console.log({width,seen,mirror:mirror.url(),errors});await page.close();
  }
} finally {await browser.close();}
