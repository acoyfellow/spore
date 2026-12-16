// Isolated Wrangler dev test/workerd/section-fixture.mjs only. No live destinations.
import assert from 'node:assert/strict';
import {chromium,request} from 'playwright-core';
import {ssrBody} from './ssr-body.mjs';
const base='http://127.0.0.1:'+Number(process.env.ROUTING_TEST_PORT ?? 8826);
const repo=base+'/maple/garden/';
const seed=await fetch(base+'/__fixture',{method:'POST',redirect:'error'});
assert.deepEqual(await seed.json(),{owner:'maple'});
const api=base+'/api/collab/maple/garden';
const client=await request.newContext();
const denied=await client.post(api,{data:{kind:'issue',title:'Denied'},maxRedirects:0});
assert.equal(denied.status(),401);
const login=await client.post(base+'/auth/dev-login',{data:{email:'maple@example.test'},maxRedirects:0});
assert.equal(login.status(),200);
async function create(kind,title,fields={}) {
  const res=await client.post(api,{data:{kind,title,body:'Description of '+title,...fields},maxRedirects:0});
  assert.equal(res.status(),201,kind);
  return (await res.json()).id;
}
const issue=await create('issue','Green leaves');
const pull=await create('pull','Autumn leaves',{baseRef:'trunk',headRef:'feature/maple'});
const tag='season/'+issue;
await create('release','Spring release',{tag});
await client.dispose();
const state=async method=>{
  const res=await fetch(base+'/__sections',{method,redirect:'error'});
  assert.equal(res.status,200);
  return res.json();
};
const before=await state('POST');
const run=before.runs[0], hash=run.split('-')[1];
const trace=before.traces.findLast(([,kind])=>kind==='exec')[0];
const [gen,digest]=before.snapshots.at(-1);
assert.match(digest,/^[a-f0-9]{64}$/);
const cases=[['issues','Green leaves'],['issues/'+issue,'Description of Green leaves'],['pulls','Autumn leaves'],['pulls/'+pull,'Description of Autumn leaves'],['releases','Spring release'],['releases/'+encodeURIComponent(tag),'Description of Spring release'],['snapshots','Generation '+gen],['snapshots/'+gen,digest],['runs','Run #'+run.slice(1,run.indexOf('-'))],['runs/'+run,'exitCode'],['runs/'+run+'/logs','exitCode'],['runs/'+run+'/receipts',hash],['proofs',hash.slice(0,12)],['proofs/'+hash,'Ed25519 signature'],['traces','exec'],['traces/'+trace,'exec'],['replay/'+trace+'?step=0','exec'],['replay/'+run+'?step=0','Step 1 /']];
for(const [path,text] of cases) {
  const res=await fetch(repo+path,{redirect:'error'});
  assert.equal(res.status,200,path);
  const html=await res.text();
  assert.ok(ssrBody(html).includes(text),path+' missing SSR '+text);
  assert.ok(!html.includes('argv_shape_preview'),path+' unexpected command metadata');
}
for(const path of ['replay/'+run+'?step=9999','issues/'+pull,'pulls/'+issue,'proofs/'+hash.slice(0,24)]) {
  assert.equal((await fetch(repo+path)).status,404,path);
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
  for(const width of [390,1280]) {
    const page=await browser.newPage({viewport:{width,height:800},serviceWorkers:'block'});
    page.setDefaultTimeout(4500);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('websocket',ws=>errors.push(ws.url()));
    await page.route('**/*',route=>{
      const req=route.request(), u=new URL(req.url());
      if(u.origin!==base) {return route.abort();}
      if(req.method()!=='GET'||(u.pathname.startsWith('/api/')&&u.pathname!=='/api/version')) {errors.push(req.method()+' '+u.pathname);return route.abort();}
      return route.continue();
    });
    const check=async ([path,text])=>{
      assert.equal(page.url(),repo+path);
      await page.locator('main').filter({hasText:text}).waitFor();
      await page.waitForLoadState("load");
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path+' overflows');
    };
    for(const item of cases) {
      await page.goto(repo+item[0]);await check(item);
      await page.reload();await check(item);
      const other=item===cases[0]?cases[2]:cases[0];
      await page.getByRole('navigation',{name:'Repository sections'}).getByText(other===cases[0]?'Issues':'Pulls',{exact:true}).click();
      await check(other);
      await page.goBack();await check(item);
      await page.goForward();await check(other);
    }
    assert.deepEqual(errors,[]);
    console.log({width,views:cases.length,errors});
    await page.close();
  }
} finally {await browser.close();}
assert.deepEqual(await state('GET'),before,'inspection changed recorded state');
console.log({run,trace,gen,digest,stateUnchanged:true});
