// Local browser integration. Requires isolated test/workerd/branch-fixture.mjs.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
const base='http://127.0.0.1:'+Number(process.env.ROUTING_TEST_PORT ?? 8825);
const seed=await fetch(base+'/__fixture',{method:'POST',redirect:'error'});
assert.deepEqual(await seed.json(),{owner:'maple'});
const profile='/maple?tab=repositories&q=garden&sort=name';
const html=await (await fetch(base+profile)).text();
assert.ok(html.includes(`href="/auth/login?next=${encodeURIComponent(profile)}"`),'SSR sign-in return');
const manifest=await (await fetch(base+'/manifest.webmanifest')).json();
assert.equal(manifest.scope,'/');
assert.equal(manifest.display,'standalone');
assert.deepEqual(manifest.shortcuts.map(item=>item.url).sort(),["/demo","/docs","/explore","/new"]);
for(const {url} of manifest.shortcuts) {
  assert.ok(url.startsWith('/') && !url.startsWith('//'));
  const res=await fetch(base+url,{redirect:'manual'});
  assert.equal(res.status,200,url);
  await res.body?.cancel();
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
  for(const width of [390,1280]) {
    const context=await browser.newContext({viewport:{width,height:800}});
    const page=await context.newPage();
    page.setDefaultTimeout(7000);
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    const path=profile+'#L4-L9';
    await page.goto(base+path);
    await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
    await page.waitForFunction(()=>document.querySelector('#btn-header-signin')?.href.includes('%23L4-L9'));
    const signin=page.locator('#btn-header-signin');
    const login=new URL(await signin.getAttribute('href'),base);
    assert.equal(login.origin,base);
    assert.equal(login.pathname,'/auth/login');
    assert.deepEqual(login.searchParams.getAll('next'),[path]);
    await page.goto(login.href);
    assert.equal(await page.locator('input[name=next]').inputValue(),path);
    await page.locator('input[name=email]').fill('visitor@example.test');
    await page.getByRole('button',{name:/Continue locally/}).click();
    await page.waitForURL(base+path);
    const route='/maple/garden/branches/sapling/files?mode=test#note';
    await page.goto(base+route);
    await page.getByText('note.txt',{exact:true}).first().waitFor();
    const stored=await page.evaluate(async()=>{
      const cache=await caches.open('spore-pwa-v3');
      return (await cache.keys()).map(req=>new URL(req.url).pathname);
    });
    assert.ok(stored.includes('/manifest.webmanifest'));
    for(const key of stored) {assert.match(key,/^\/(assets\/|fonts\/|brand\/|icon-|favicon\.|apple-touch-icon\.|manifest\.webmanifest$)/);}
    await context.setOffline(true);
    const offline=await page.reload();
    assert.equal(offline.status(),503);
    assert.ok(offline.fromServiceWorker());
    assert.equal(page.url(),base+route);
    await page.getByRole('heading',{name:"You're offline"}).waitFor();
    assert.equal(await page.locator('#spore-boot').count(),0);
    await context.setOffline(false);
    await page.getByRole('button',{name:'Try again'}).click();
    await page.getByText('note.txt',{exact:true}).first().waitFor();
    assert.equal(page.url(),base+route);
    assert.deepEqual(errors,[]);
    console.log({width,shortcuts:manifest.shortcuts.length,cached:stored.length,returnPath:path,offline:offline.status(),retry:route,errors});
    await context.close();
  }
} finally {await browser.close();}
