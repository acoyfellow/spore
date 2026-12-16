// Isolated loopback registry, two different orchards, one shared reader.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
const base='http://127.0.0.1:'+Number(process.env.ROUTING_TEST_PORT??8862);
assert.deepEqual(await (await fetch(base+'/__fixture?owners',{method:'POST',redirect:'error'})).json(),{owner:'maple'});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
const endpoint=base+'/api/boxes/orchard';
const login=async(owner)=>{
  const ctx=await browser.newContext();
  assert.equal((await ctx.request.post(base+'/auth/dev-login',{data:{email:owner+'@example.test'},maxRedirects:0})).status(),200);
  return ctx;
};
try {
  const maple=await login('maple'),cedar=await login('cedar');
  const read=async path=>(await maple.request.get(base+path)).json();
  const stars=async(owner)=>{
    const {box}=await read('/api/boxes/orchard?owner='+owner);
    assert.equal(box.ownerHandle,owner);return [box.stars,box.starred];
  };
  const favorites=async()=> (await read('/api/profiles/maple')).starredBoxes.map(b=>b.ownerHandle+'/'+b.name).sort();
  const anon=async()=> (await (await fetch(base+'/api/profiles/maple')).json()).starredBoxes.map(b=>b.ownerHandle+'/'+b.name).sort();
  const visibility=async value=>{
    for(const [owner,ctx] of [['cedar',cedar],['maple',maple]]) {
      const r=await ctx.request.patch(endpoint+'?owner='+owner,{data:{visibility:value},maxRedirects:0});
      assert.equal(r.status(),200);assert.equal((await r.json()).box.visibility,value);
    }
  };
  assert.equal((await fetch(endpoint+'/star?owner=maple',{method:'POST'})).status,401);
  for(const [ctx,query,status] of [[cedar,'?owner=maple',404],[maple,'?owner=birch',404],[maple,'',400],[maple,'?owner=maple&owner=cedar',400]]) {
    assert.equal((await ctx.request.post(endpoint+'/star'+query,{maxRedirects:0})).status(),status);
  }
  for(const width of [390,1280]) {
    const page=await maple.newPage();await page.setViewportSize({width,height:850});page.setDefaultTimeout(5500);
    const errors=[],writes=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(r.method()!=='GET'){writes.push(r.method()+' '+r.url());}});
    const toggle=async(button,owner,on)=>{
      const url=endpoint+'/star?owner='+owner;
      const [response]=await Promise.all([page.waitForResponse(url),button.click()]);
      assert.equal(response.status(),200);assert.equal((await response.json()).starred,on);
    };
    await page.goto(base+'/cedar/orchard');
    if(width===390){await page.locator('#btn-repo-more').click();}
    await toggle(page.locator('#btn-shell-star'),'cedar',true);
    assert.deepEqual(await stars('maple'),[0,false]);assert.deepEqual(await stars('cedar'),[1,true]);
    assert.deepEqual(await favorites(),['cedar/orchard']);assert.deepEqual(await anon(),[]);
    await page.goto(base+'/maple?tab=repositories&q=orchard');
    await toggle(page.getByRole('button',{name:'Star maple/orchard',exact:true}),'maple',true);
    await page.locator('[data-profile-tab=starred]').click();
    const both=async()=>{
      for(const owner of ['maple','cedar']) {await page.getByRole('button',{name:'Unstar '+owner+'/orchard',exact:true}).waitFor();}
    };
    await both();await page.reload();await both();
    await page.locator('#btn-preview-public').click();
    await page.locator('#profile-public-preview-banner').waitFor();
    assert.equal(await page.locator('a[href$="/orchard"]').count(),0);
    await page.locator('#btn-exit-public-preview').click();await both();
    await page.goto(base+'/maple?tab=repositories');await page.goBack();await both();await page.goForward();
    assert.deepEqual(await favorites(),['cedar/orchard','maple/orchard']);assert.deepEqual(await anon(),[]);
    await visibility('public');
    assert.deepEqual(await anon(),['cedar/orchard','maple/orchard']);
    const feed=async()=> (await read('/api/feed?q=orchard')).items.filter(b=>b.name==='orchard').map(b=>[b.ownerHandle,b.stars,b.starredByViewer]).sort();
    assert.deepEqual(await feed(),[['cedar',1,true],['maple',1,true]]);
    await page.goto(base+'/maple?tab=starred');await both();
    await toggle(page.getByRole('button',{name:'Unstar cedar/orchard',exact:true}),'cedar',false);
    await page.locator('a[href="/cedar/orchard"]').first().waitFor({state:'detached'});
    assert.deepEqual(await feed(),[['cedar',0,false],['maple',1,true]]);
    await toggle(page.getByRole('button',{name:'Unstar maple/orchard',exact:true}),'maple',false);
    assert.deepEqual(await favorites(),[]);
    assert.deepEqual(writes,['cedar','maple','cedar','maple'].map(owner=>'POST '+endpoint+'/star?owner='+owner));
    assert.deepEqual(errors,[]);console.log({width,writes,errors});await page.close();await visibility('private');
  }
  const catalog='/api/boxes/lab-memfs';
  for(const expected of [true,false]) {
    const r=await maple.request.post(base+catalog+'/star?owner=spore',{maxRedirects:0});
    assert.equal(r.status(),200);assert.equal((await r.json()).starred,expected);
    const {box}=await read(catalog+'?owner=spore');
    assert.equal(box.starred,expected);assert.equal(box.stars,Number(expected));
    assert.deepEqual(await favorites(),expected?['spore/lab-memfs']:[]);
  }
  console.log({catalog:'spore/lab-memfs',roundTrip:true});
} finally {await browser.close();}
