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
    console.log({width,errors,requests});await page.close();
  }
} finally {await browser.close();}
