// Local branch fixture only. Never mutate a live profile.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
const base='http://127.0.0.1:'+Number(process.env.ROUTING_TEST_PORT??8860);
assert.equal((await fetch(base+'/__fixture?owners',{method:'POST',redirect:'error'})).status,200);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
const query='?tab=repositories&q=orchard&sort=name&visibility=private';
async function login(ctx,email){
  const r=await ctx.request.post(base+'/auth/dev-login',{data:{email},maxRedirects:0});assert.equal(r.status(),200);
}
try {
  const fresh=await browser.newContext();
  await login(fresh,'apps@example.test');
  // Anonymous lookup before /auth/me: account exists already and didn't take the apps mount.
  assert.equal((await (await fetch(base+'/api/profiles/apps-2')).json()).profile.handle,'apps-2');
  assert.equal((await (await fresh.request.get(base+'/api/auth/me')).json()).user.handle,'apps-2');
  await fresh.close();
  let before='maple';
  for(const width of [390,1280]) {
    const after='red-maple-'+width;
    const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
    await login(ctx,'maple@example.test');
    const page=await ctx.newPage();page.setDefaultTimeout(5000);
    const errors=[],reads=[],writes=[];
    page.on('pageerror',e=>errors.push(e.message));page.on('websocket',s=>errors.push(s.url()));
    page.on('request',r=>{
      const path=new URL(r.url()).pathname;
      if(r.method()!=='GET') {writes.push(r.method()+' '+path);}
      else if(path.startsWith('/api/') && path!=='/api/version') {reads.push(path);}
    });
    const check=async(handle)=>{
      await page.waitForURL(base+'/'+handle+query);
      await page.locator(`a[href="/${handle}/orchard"]`).first().waitFor();
      assert.equal(await page.locator('#profile-repo-search').inputValue(),'orchard');
      assert.equal(await page.locator('#profile-repo-sort').inputValue(),'name');
      assert.equal(await page.locator('#profile-repo-type').inputValue(),'private');
      assert.equal(await page.title(),`Repositories · @${handle} · Spore`);
    };
    const own=async(handle)=>{
      if(width===390){await page.locator('#btn-box-switcher').click();await page.getByRole('button',{name:'maple@example.test',exact:true}).click();}
      else {await page.locator(`a[href="/${handle}"]`).filter({hasText:'@'+handle}).first().click();}
    };
    const history=()=>page.evaluate(()=>window.history.length);
    await page.goto(base+'/'+before+query);await check(before);
    const n=await history();await own(before);await check(before);assert.equal(await history(),n);
    await page.locator('#btn-edit-profile').click();
    for(const [handle,status] of [['cedar',409],['apps',400],[after,200]]) {
      await page.locator('#profile-edit-handle').fill(handle);
      const [r]=await Promise.all([page.waitForResponse(r=>r.url()===base+'/api/profile'),page.locator('#btn-profile-save').click()]);
      assert.equal(r.status(),status);
      if(status!==200){assert.equal(page.url(),base+'/'+before+query);}
    }
    await check(after);assert.equal(await history(),n);
    assert.equal(await page.locator(`a[href="/${before}/orchard"]`).count(),0);
    assert.equal((await ctx.request.get(base+'/'+before,{maxRedirects:0})).status(),404);
    assert.equal((await (await ctx.request.get(base+'/api/profiles/'+before)).json()).found,false);
    assert.equal((await (await ctx.request.get(base+'/api/auth/me')).json()).user.handle,after);
    await page.reload();await check(after);
    await page.locator('[data-profile-tab=starred]').click();await page.waitForURL('**/'+after+'?tab=starred*');
    await page.goBack();await check(after);await page.goForward();await page.waitForURL('**/'+after+'?tab=starred*');
    assert.deepEqual(reads,[]);assert.deepEqual(writes,Array(3).fill('PUT /api/profile'));
    await page.goto(base+'/cedar?tab=repositories&q=orchard');
    await page.locator('#profile-repo-search').waitFor();
    let release;
    const hold=new Promise(resolve=>{release=resolve;});
    const pending=base+'/api/profiles/'+after;
    await page.route(pending,async route=>{const response=await route.fetch();await hold;await route.fulfill({response});},{times:1});
    await Promise.all([page.waitForRequest(pending),own(after)]);
    await page.waitForURL(base+'/'+after);await page.getByText(`Loading @${after}…`,{exact:true}).waitFor();
    assert.equal(await page.locator('#profile-repo-search').count(),0);
    await page.goBack();await page.locator('#profile-repo-search').waitFor();
    const done=page.waitForResponse(pending);release();await done;
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
    assert.equal(await page.locator('#profile-repo-search').inputValue(),'orchard');
    assert.equal(await page.locator('#btn-edit-profile').count(),0);
    assert.equal(await page.title(),'Repositories · @cedar · Spore');
    await page.goForward();await page.locator('#btn-edit-profile').waitFor();
    assert.equal(page.url(),base+'/'+after);
    assert.deepEqual(errors,[]);
    assert.deepEqual(reads,['/api/profiles/'+after,'/api/profiles/cedar','/api/profiles/'+after]);
    console.log({width,before,after,reads,writes,errors});before=after;await ctx.close();
  }
} finally {await browser.close();}
