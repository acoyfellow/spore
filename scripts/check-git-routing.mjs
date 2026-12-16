// Local-only: wrangler dev test/workerd/git-fixture.mjs --local --var FIXTURE_GIT_PORT:8830
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {nativeGit} from './native-git-fixture.mjs';
import {ssrBody} from './ssr-body.mjs';
const base='http://127.0.0.1:'+Number(process.env.ROUTING_TEST_PORT ?? 8828);
const repo=base+'/maple/garden/';
const gitPath=file=>file.split('/').map(encodeURIComponent).join('/');
const {server,filename,original,feature,trunk,calls}=await nativeGit(Number(process.env.FIXTURE_GIT_PORT ?? 8830));
const file=gitPath('docs/'+filename),ref='feature%2Fdocs',blob=`blob/${ref}/${file}`;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
  assert.equal((await fetch(base+'/__fixture',{method:'POST',redirect:'error'})).status,200);
  const ctx=await browser.newContext();
  const login=await ctx.request.post(base+'/auth/dev-login',{data:{email:'maple@example.test'},maxRedirects:0});
  assert.equal(login.status(),200);
  const pull=await ctx.request.post(base+'/api/collab/maple/garden',{data:{kind:'pull',title:'Leaf changes',baseRef:'trunk',headRef:'feature/docs'},maxRedirects:0});
  assert.equal(pull.status(),201);
  const pr='pulls/'+(await pull.json()).id;
  const cases=[['tree/'+ref,'docs/'],['tree/'+ref+'/docs',filename],[blob+'#L2-L3','feature line'],['blob/v1/'+file,'original'],['blob/'+trunk+'/'+file,'trunk line'],['blob/HEAD/image.bin','3 bytes'],['blob/HEAD/large.txt','131073 bytes'],['blame/'+ref+'/'+file+'#L1-L2',original.slice(0,7)],['edit/'+ref+'/'+file,'Save to workspace'],['commits/'+ref,'Change leaves'],['commit/'+feature,'Change leaves'],['compare/trunk...'+ref,'Changed files (2)'],[pr+'/files',filename],[pr+'/commits','Change leaves'],[pr+'/checks','Shared ancestor: '+original]];
  for(const [path,text] of cases) {
    const before=calls.length;
    const res=await fetch(repo+path,{redirect:'error'});
    assert.equal(res.status,200,path);
    const html=ssrBody(await res.text());
    assert.ok(html.includes(text),path+' SSR '+text);
    const expected=path.startsWith('compare/')||path.startsWith(pr+'/')?3:2;
    assert.equal(calls.length-before,expected,path+' Git requests');
    if(path==='commit/'+feature) {assert.ok(html.includes(`/blob/${original}/old.txt`));}
  }
  const raw=await fetch(repo+'raw/HEAD/image.bin');
  assert.deepEqual([...new Uint8Array(await raw.arrayBuffer())],[0,255,10]);
  assert.equal(raw.headers.get('content-disposition'),'attachment');
  const untouched=calls.length;
  for(const path of ['/other/garden/'+blob,'/maple/hidden/'+blob]) {assert.equal((await fetch(base+path)).status,404);}
  assert.equal(calls.length,untouched,'unrelated repository accessed Git');
  for(const path of ['blob/no-such-ref/'+file,'blob/HEAD/missing','tree/HEAD/image.bin','commit/'+'0'.repeat(40),'commits/'+'0'.repeat(40),'compare/trunk...'+'0'.repeat(40)]) {assert.equal((await fetch(repo+path)).status,404,path);}
  for(const width of [390,1280]) {
    const page=await ctx.newPage();await page.setViewportSize({width,height:800});page.setDefaultTimeout(5000);
    const errors=[],writes=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('websocket',s=>errors.push(s.url()));
    page.on('request',req=>{
      const u=new URL(req.url());
      if(req.method()==='PUT') {writes.push(req.url());}
      else if(req.method()!=='GET'||(u.pathname.startsWith('/api/')&&u.pathname!=='/api/version')) {errors.push(req.method()+' '+u.pathname);}
    });
    const check=async ([path,text])=>{
      assert.equal(page.url(),repo+path);
      await page.locator('main').filter({hasText:text}).waitFor();
      await page.waitForLoadState('load');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path+' overflows');
      if(path.startsWith('blame/')) {await page.waitForFunction(()=>document.querySelectorAll('tr[class*=amber]').length===2);}
      if(path.includes('#L2')) {await page.waitForFunction(()=>getSelection()?.toString()==='feature line\nlast line');}
    };
    for(const item of cases) {
      await page.goto(repo+item[0]);await check(item);
      await page.reload();await check(item);
      const other=item===cases[0]?cases[1]:cases[0];
      await page.goto(repo+other[0]);await check(other);
      await page.goBack();await check(item);
      await page.goForward();await check(other);
    }
    assert.deepEqual(writes,[]);
    await page.goto(repo+'edit/'+ref+'/'+file);
    const editor=page.locator('#git-edit-draft');
    const draft='Workspace draft '+width;
    await editor.fill(draft);
    await page.reload();
    await page.waitForFunction(text=>document.querySelector('#git-edit-draft')?.value===text,draft);
    await page.locator('#save-draft').click();
    await page.getByText('Saved to workspace. Git history unchanged.',{exact:true}).waitFor();
    const expected=base+'/api/files/'+file+'?box=garden&owner=maple';
    assert.deepEqual(writes,[expected]);
    assert.equal(await (await ctx.request.get(expected)).text(),draft);
    assert.equal(await (await fetch(repo+'raw/'+ref+'/'+file)).text(),'root line\nfeature line\nlast line\n');
    assert.deepEqual(errors,[]);
    console.log({width,views:cases.length,errors,writes:writes.length});
    await page.close();
  }
  console.log({original,feature,trunk,gitRequests:calls.length});
} finally {server.close();await browser.close();}
