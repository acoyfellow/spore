// Authorized local fixtures only. Private module dependencies must not need credentials in the guest.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
const base='http://127.0.0.1:'+Number(process.env.ROUTING_TEST_PORT??8837);
assert.deepEqual(await (await fetch(base+'/__fixture?owners',{method:'POST',redirect:'error'})).json(),{owner:'maple'});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
  const ctx=await browser.newContext();
  assert.equal((await ctx.request.post(base+'/auth/dev-login',{data:{email:'maple@example.test'},maxRedirects:0})).status(),200);
  const mounts=[['orchard','/apps/maple/orchard/','/maple/orchard/preview','js'],['hidden','/previews/maple/garden/hidden/','/maple/garden/branches/hidden/preview','ts']];
  for(const [box,mount,,ext] of mounts) {
    const files={
      'index.html':`<!doctype html><html><head><link rel="stylesheet" href="./style.css"></head><body><main>loading</main><script type="module" src="./src/main.${ext}"></script></body></html>`,
      'style.css':'main{color:rgb(11,22,33)}',
      [`src/main.${ext}`]:`// import './unused.js';\nimport {label} from './label.${ext}?lang=en#ok';\nconst node=document.querySelector('main');node.textContent=label;`,
      [`src/label.${ext}`]:`export const label${ext==='ts'?': string':''} = '${box} private 雪 </script>';`,
      'unused.js':`export const unused='not part of preview';`
    };
    if(box==='orchard') {
      const liveFiles={...files,'src/label.js':"export const label='private release';"};
      const seeded=await ctx.request.post(base+'/__fixture?owners&live',{data:liveFiles,maxRedirects:0});assert.equal(seeded.status(),200);
    }
    for(const [path,data] of Object.entries(files)) {
      const r=await ctx.request.put(base+'/api/files/'+path+'?box='+box+'&owner=maple',{data,maxRedirects:0});assert.ok(r.ok(),path+' '+r.status());
    }
    for(const path of [mount,mount+'src/main.'+ext]) {assert.equal((await fetch(base+path,{redirect:'error'})).status,404);}
  }
  const outsider=await browser.newContext();
  assert.equal((await outsider.request.post(base+'/auth/dev-login',{data:{email:'cedar@example.test'},maxRedirects:0})).status(),200);
  // Cedar owns a private repo of the same name, shared with Maple (not vice versa).
  const shared='/apps/cedar/orchard/';
  const sharedFile=await outsider.request.put(base+'/api/files/index.html?box=orchard&owner=cedar',{data:'<!doctype html><html><body><main>Shared cedar garden</main></body></html>',maxRedirects:0});
  assert.ok(sharedFile.ok());
  const denied=[...mounts.flatMap(([,mount,workspace,ext])=>[mount,mount+'src/main.'+ext,workspace]),'/live/maple/orchard/','/live/maple/orchard/src/main.js'];
  for(const width of [390,1280]) {
    const other=await outsider.newPage();await other.setViewportSize({width,height:820});
    for(const path of denied) {
      const r=await other.goto(base+path);
      assert.equal(r.status(),404,path);
      const body=await r.text();
      for(const marker of ['private 雪','private release','maple orchard content','hidden content']) {assert.ok(!body.includes(marker),path);}
    }
    await other.close();
    console.log({width,signedInDenials:denied.length});
    const page=await ctx.newPage();await page.setViewportSize({width,height:820});page.setDefaultTimeout(4500);
    const errors=[];
    page.on('request',r=>{if(r.url().includes('/__rail_events')) {errors.push('unexpected private event stream');}});
    page.on('websocket',socket=>{if(/__rail_ws|@vite\/ws/.test(socket.url())) {errors.push('unexpected private socket');}});
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',r=>{if(r.url().includes('/maple/')&&r.status()>=400) {errors.push(r.status()+' '+new URL(r.url()).pathname);}});
    for(const [box,mount,workspace] of mounts) {
      const check=async frame=>{
        const main=frame.locator('main');
        await frame.getByText(box+' private 雪 </script>',{exact:true}).waitFor();
        assert.equal(await main.evaluate(el=>getComputedStyle(el).color),'rgb(11, 22, 33)');
        assert.equal(await main.evaluate(()=>self.origin),'null');
      };
      const response=await page.goto(base+mount+'?scout=0');
      assert.equal(response.status(),200);
      assert.equal(response.headers()['cache-control'],'private, no-store');
      assert.ok(!(await response.text()).includes('not part of preview'));
      await check(page);await page.reload();await check(page);
      await page.goto(base+workspace);
      const selector=`iframe[src^="${mount}"]`;
      await check(page.frameLocator(selector));
      assert.ok(await page.locator(selector).evaluate(el=>el.contentDocument===null));
      await page.goBack();await check(page);await page.goForward();await check(page.frameLocator(selector));
      console.log({width,box,mount,errors});
    }
    const sharedResponse=await page.goto(base+shared);
    assert.equal(sharedResponse.status(),200);
    await page.getByText('Shared cedar garden',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>self.origin),'null');
    const live=base+'/live/maple/orchard/';
    assert.equal((await fetch(live)).status,404);
    const release=await page.goto(live);assert.equal(release.status(),200);
    await page.getByText('private release',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>self.origin),'null');
    assert.ok(release.headers()['x-spore-rail-release']);
    assert.ok(!(await release.text()).includes('data-spore-rail-live'));
    console.log({width,release:release.headers()['x-spore-rail-release'],errors});
    assert.deepEqual(errors,[]);await page.close();
  }
  // Never fall back to private source URLs or a partial bundle on missing dependencies.
  const write=await ctx.request.put(base+'/api/files/src/main.js?box=orchard&owner=maple',{data:"import './missing.js';",maxRedirects:0});
  assert.ok(write.ok());
  const failed=await ctx.request.get(base+'/apps/maple/orchard/');
  assert.equal(failed.status(),422);
  assert.equal(await failed.text(),'Private preview dependency unavailable');
} finally {await browser.close();}
