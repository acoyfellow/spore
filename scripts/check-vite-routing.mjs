// Run against wrangler dev test/workerd/vite-fixture.mjs --local with isolated persistence.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
const base = 'http://127.0.0.1:'+Number(process.env.ROUTING_TEST_PORT ?? 8821);
const write = async query=>{
  const res = await fetch(base+'/__fixture'+query,{method:'POST',redirect:'error'});
  assert.equal(res.status,200);
  assert.equal((await res.json()).written.length,query ? 1 : 4);
};
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
  for(const path of ['/live/spore/__rail_ws','/live/spore/__rail_events','/live/leo/spore/__rail_ws','/live/leo/spore/__rail_events']) {
    const res = await fetch(base+path,{redirect:'manual'});
    await res.body?.cancel();
    assert.equal(res.status,404,path);
  }
  for (const width of [390,1280]) {
    await write('');
    const page = await browser.newPage({viewport:{width,height:800}});
    page.setDefaultTimeout(4500);
    const errors = [], modules = [];
    page.on('pageerror',err=>errors.push(err.message));
    page.on('console',msg=>{if(msg.type()==='error'){console.error(msg.text().slice(0,280));}});
    const mount = '/apps/acoyfellow/spore/';
    await page.route('**/*',route=>{
      const url = new URL(route.request().url());
      if(url.origin!==base || !url.pathname.startsWith(mount)) {errors.push(url.pathname);return route.abort();}
      modules.push(url.pathname+url.search);
      return route.continue();
    });
    await page.goto(base+mount+'?scout=0');
    assert.equal(await page.evaluate(()=>self.origin),'null');
    await page.waitForFunction(()=>window.__SPORE_HMR__?.connected && document.querySelector('main').textContent==='first');
    const start = await page.evaluate(()=>performance.timeOrigin);
    const color = ()=>page.locator('main').evaluate(el=>getComputedStyle(el).color);
    assert.equal(await color(),'rgb(10, 20, 30)');
    await write('?module');
    await page.waitForFunction(()=>document.querySelector('main').textContent==='second' && window.__SPORE_HMR__.hmrCount===1);
    await write('?style');
    await page.waitForFunction(()=>window.__SPORE_HMR__.hmrCount===2);
    assert.equal(await color(),'rgb(80, 90, 100)');
    assert.equal(await page.evaluate(()=>performance.timeOrigin),start);
    const imports = modules.filter(path=>path.startsWith(mount+'src/message.ts'));
    assert.equal(imports.length,2);
    const query = new URL(imports[1],base).searchParams;
    assert.equal(query.get('lang'),'en');
    assert.equal(query.getAll('t').length,1);
    assert.ok(Number(query.get('t'))>0);
    assert.deepEqual(errors,[]);
    console.log({width,modules,errors,updates:2});
    await page.close();
    const seeded = await fetch(base+'/__fixture?live',{method:'POST',redirect:'error'});
    assert.equal((await seeded.json()).ok,true);
    const live = '/live/acoyfellow/spore/';
    const release = await browser.newPage({viewport:{width,height:800}});
    release.setDefaultTimeout(4500);
    release.on('pageerror',err=>errors.push(err.message));
    await release.route('**/*',route=>{
      const u = new URL(route.request().url());
      if(u.origin!==base || !u.pathname.startsWith(live)) {errors.push(u.pathname);return route.abort();}
      return route.continue();
    });
    const connected = release.waitForEvent('websocket').then(async socket=>{
      assert.equal(new URL(socket.url()).pathname,live+'__rail_ws');
      return JSON.parse((await socket.waitForEvent('framereceived',{timeout:4000})).payload);
    });
    const [response,hello] = await Promise.all([release.goto(base+live),connected]);
    assert.equal(hello.type,'rail');
    assert.equal(hello.releaseId,response.headers()['x-spore-rail-release']);
    assert.equal(await release.evaluate(()=>self.origin),'null');
    await release.getByText('first',{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    console.log({width,live,release:hello.releaseId,errors});
    await release.close();
  }
} finally {await browser.close();}
