// Local branch fixture: the signed-in user owns one orchard and shares another.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
const base='http://127.0.0.1:'+Number(process.env.ROUTING_TEST_PORT??8835);
assert.deepEqual(await (await fetch(base+'/__fixture?owners',{method:'POST',redirect:'error'})).json(),{owner:'maple'});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
  for(const width of [390,1280]) {
    const page=await browser.newPage({viewport:{width,height:850},serviceWorkers:'block'});
    page.setDefaultTimeout(5500);
    const errors=[],requests=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{
      const u=new URL(r.url());
      if(u.origin!==base||!u.pathname.startsWith('/api/')) {return;}
      if(u.searchParams.get('box')==='orchard'||u.pathname.startsWith('/api/boxes/orchard')) {requests.push(u.pathname+u.search);}
    });
    const res=await page.request.post(base+'/auth/dev-login',{data:{email:'maple@example.test'},maxRedirects:0});
    assert.equal(res.status(),200);
    const list=await (await page.request.get(base+'/api/boxes')).json();
    const orchards=list.boxes.filter(b=>b.name==='orchard');
    assert.deepEqual(orchards.map(b=>b.ownerHandle).sort(),['cedar','maple']);
    assert.equal(orchards.find(b=>b.ownerHandle==='cedar').canManage,false);
    const check=async owner=>{
      await page.waitForURL(base+'/'+owner+'/orchard');
      const shell=page.locator('[data-spore-shell="orchard"]');
      await shell.locator('.sp-shell-owner').filter({hasText:owner}).first().waitFor();
      await shell.getByText(owner+' orchard content',{exact:false}).first().waitFor();
      assert.ok(!((await shell.innerText()).includes((owner==='cedar'?'maple':'cedar')+' orchard content')));
    };
    await page.goto(base+'/');
    const doc=await page.evaluate(()=>performance.timeOrigin);
    for(const owner of ['cedar','maple']) {
      await page.locator(`a[href="/${owner}/orchard"]`).first().click();
      await check(owner);
      assert.equal(await page.evaluate(()=>performance.timeOrigin),doc);
      await page.goBack();await page.waitForURL(base+'/');
    }
    await page.goForward();await check('maple');
    await page.reload();await check('maple');
    await page.goto(base+'/cedar/orchard');await check('cedar');
    assert.deepEqual(errors,[]);
    for(const url of requests) {assert.ok(['cedar','maple'].includes(new URL(url,base).searchParams.get('owner')),url);}
    for(const owner of ['cedar','maple']) {assert.ok(requests.includes('/api/boxes/orchard?owner='+owner),requests.join(','));}
    const endpoint=base+'/api/boxes/orchard';
    const metadata=async owner=>(await (await page.request.get(endpoint+'?owner='+owner)).json()).box;
    const before=await metadata('cedar');
    assert.equal(before.canManage,false);
    const mine=await metadata('maple');
    for(const [query,status] of [['',400],['?owner=',400],['?owner=maple&owner=cedar',400],['?owner=birch',404],['?owner=cedar',403]]) {
      const denied=await page.request.patch(endpoint+query,{data:{labTags:['untouched']},maxRedirects:0});
      assert.equal(denied.status(),status,query);
    }
    assert.deepEqual(await metadata('maple'),mine);
    assert.deepEqual(await metadata('cedar'),before);
    await page.goto(base+'/maple/orchard/settings');
    const toggle=page.locator('#btn-modal-toggle-visibility');
    await toggle.waitFor();
    const writes=[];
    page.on('request',r=>{if(r.method()==='PATCH'||r.method()==='DELETE'||r.url().includes('/api/reset')) {writes.push(r.method()+' '+r.url());}});
    const checkedPatch=async action=>{
      const [response]=await Promise.all([page.waitForResponse(r=>r.request().method()==='PATCH'),action()]);
      assert.equal(response.url(),endpoint+'?owner=maple');
      assert.equal(response.status(),200);
      const {box}=await response.json();
      assert.equal(box.id,mine.id);assert.equal(box.ownerHandle,'maple');
      return box;
    };
    for(const visibility of ['public','private']) {
      await page.getByRole('button',{name:'Make '+visibility,exact:true}).waitFor();
      assert.equal((await checkedPatch(()=>toggle.click())).visibility,visibility);
      assert.equal((await metadata('maple')).visibility,visibility);
      assert.deepEqual(await metadata('cedar'),before);
    }
    const dialog=page.waitForEvent('dialog');
    const click=page.locator('#btn-modal-delete-spore').click();
    const confirm=await dialog;assert.ok(confirm.message().includes('maple/orchard'));await confirm.dismiss();await click;
    await page.getByText('Collaborators',{exact:true}).first().click();
    const email=`fixture${width}@example.test`;
    await page.getByPlaceholder('teammate@company.com').fill(email);
    const updated=await checkedPatch(()=>page.getByRole('button',{name:'Invite',exact:true}).click());
    assert.ok(updated.sharedWith.includes(email));
    await page.reload();await toggle.waitFor();
    assert.equal(await toggle.innerText(),'Make public');
    await page.goto(base+'/cedar/orchard/settings');
    await page.getByText('General',{exact:true}).first().waitFor();
    assert.equal(await toggle.count(),0);
    assert.equal(await page.locator('#btn-modal-delete-spore').count(),0);
    assert.deepEqual(await metadata('cedar'),before);
    await page.goto(base+'/maple?tab=repositories&q=orchard');
    const row=page.locator('article').filter({has:page.locator('a[href="/maple/orchard"]')});
    for(const visibility of ['public','private']) {
      const result=await checkedPatch(()=>row.getByRole('button',{name:'Make '+visibility,exact:true}).click());
      assert.equal(result.visibility,visibility);
      assert.equal((await metadata('maple')).visibility,visibility);
      assert.deepEqual(await metadata('cedar'),before);
    }
    assert.deepEqual(writes,Array(5).fill('PATCH '+endpoint+'?owner=maple'));
    assert.deepEqual(errors,[]);console.log({width,writes});
    console.log({width,errors,requests});await page.close();
  }
} finally {await browser.close();}
