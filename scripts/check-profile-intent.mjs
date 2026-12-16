// Requires local branch-fixture.mjs only. No injected prefetch rules.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
const origin='http://127.0.0.1:'+Number(process.env.ROUTING_TEST_PORT??8832);
const profile=origin+'/maple';
assert.deepEqual(await (await fetch(origin+'/__fixture',{method:'POST',redirect:'error'})).json(),{owner:'maple'});
const html=await (await fetch(profile)).text();
const assets=[...html.matchAll(/href="(\/assets\/index-[\w-]{8}\.(?:js|css))"/g)].map(m=>m[1]);
assert.equal(assets.length,2);
for(const path of [...assets,'/sw.js','/maple','/assets/index-notanid.js']) {
  const r=await fetch(origin+path);
  assert.equal(/immutable/.test(r.headers.get('cache-control')??''),assets.includes(path),path);
  await r.body?.cancel();
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
  for(const width of [390,1280]) {
    const page=await browser.newPage({viewport:{width,height:900}});
    page.setDefaultTimeout(4500);
    const requests=[],errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(r.url()===profile) {requests.push(r.method()+' '+r.resourceType());}});
    const open=async()=>{
      await page.goto(profile+'/garden/issues');
      return page.locator('a[href="/maple"]').first();
    };
    const link=await open();
    await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
    const rules=page.locator('script[type="speculationrules"]');
    await link.focus();await link.blur();
    await page.waitForTimeout(180);
    assert.equal(await rules.count(),0);
    assert.deepEqual(requests,[]);
    const prefetched=page.waitForResponse(r=>r.url()===profile && r.status()===200);
    if(width===390) {await link.focus();} else {await link.hover();}
    await (await prefetched).finished();
    assert.equal(await rules.count(),1);
    await link.click();await page.waitForURL(profile);
    await page.locator('a[href="/maple/garden"]').first().waitFor();
    assert.equal(await page.evaluate(()=>performance.getEntriesByType('navigation')[0].deliveryType),'navigational-prefetch');
    assert.deepEqual(requests,['GET prefetch','GET document']);
    const tab=page.locator('[data-profile-tab="repositories"]');
    await tab.click();await page.waitForURL('**/maple?tab=repositories');
    assert.equal(await tab.getAttribute('aria-selected'),'true');
    const login=await page.request.post(origin+'/auth/dev-login',{data:{email:'maple@example.test'},maxRedirects:0});
    assert.equal(login.status(),200);
    const signed=await open();await signed.focus();await page.waitForTimeout(200);
    assert.equal(await rules.count(),0);
    assert.deepEqual(requests,['GET prefetch','GET document']);assert.deepEqual(errors,[]);
    console.log({width,serviceWorker:true,requests,errors,assets,authenticatedPrefetch:false});
    await page.close();
  }
} finally {await browser.close();}
