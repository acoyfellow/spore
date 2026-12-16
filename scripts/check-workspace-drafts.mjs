import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
const base='http://127.0.0.1:'+Number(process.env.ROUTING_TEST_PORT??8836);
const files=base+'/maple/orchard/files';
const api=base+'/api/files/README.md?box=orchard&owner=maple';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
  for(const width of [390,1280]) {
    assert.deepEqual(await (await fetch(base+'/__fixture?owners',{method:'POST',redirect:'error'})).json(),{owner:'maple'});
    const page=await browser.newPage({viewport:{width,height:850},serviceWorkers:'block'});
    page.setDefaultTimeout(5000);
    const editor=page.locator('#spore-code-editor'),save=page.locator('#btn-shell-save-file');
    const errors=[],writes=[],reads=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(r.method()==='GET' && r.url().includes('box=orchard&owner=maple')) {reads.push(r.url());}if(r.method()!=='GET') {writes.push(r.method()+' '+r.url());}});
    const open=async(path,name,text)=>{
      if(page.url()===path) {await page.reload();}else {await page.goto(path);}
      await page.getByText(name,{exact:true}).first().click();
      await editor.waitFor();assert.equal(await editor.inputValue(),text);
      assert.equal(page.url(),path);
    };
    const child=base+'/maple/garden/branches/sapling/files';
    await open(child,'note.txt','sapling content');
    await editor.fill('unsigned edit');
    await save.click();await page.getByText('Failed to save note.txt',{exact:true}).waitFor();
    await open(child,'note.txt','unsigned edit');
    assert.deepEqual(writes,['PUT '+base+'/api/files/note.txt?box=sapling&owner=maple']);
    const login=async email=>{
      const response=await page.request.post(base+'/auth/dev-login',{data:{email},maxRedirects:0});
      assert.equal(response.status(),200);
    };
    await login('maple@example.test');
    await open(child,'note.txt','sapling content');
    await open(files,'README.md','maple orchard content');
    await editor.fill('draft A');
    await open(base+'/cedar/orchard/files','README.md','cedar orchard content');
    await editor.fill('draft B');
    await open(files,'README.md','draft A');
    assert.equal(writes.length,1);
    const changed=await page.request.put(api,{data:'new workspace base'});
    assert.equal(changed.status(),200);
    await open(files,'README.md','draft A');
    assert.ok(await save.isDisabled());assert.equal(await editor.isEditable(),false);
    await open(files,"README.md","draft A");
    assert.ok(await save.isDisabled());assert.equal(await editor.isEditable(),false);
    await page.locator('#accept-workspace-draft').click();
    assert.ok(await editor.isEditable());assert.equal(writes.length,1);
    const gate=Promise.withResolvers();
    await page.route(api,async route=>{
      if(route.request().method()==='PUT') {await gate.promise;}
      return route.continue();
    });
    reads.length=0;
    const sent=page.waitForRequest(r=>r.method()==='PUT'&&r.url()===api);
    await save.click();await sent;
    await editor.fill('later edit');gate.resolve();
    await page.waitForFunction(()=>document.querySelector('#btn-shell-save-file')?.disabled===false);
    assert.equal(await (await page.request.get(api)).text(),'draft A');
    await open(files,'README.md','later edit');
    await save.click();await page.locator('#shell-file-saved-pill').waitFor({state:'attached'});
    await open(files,'README.md','later edit');
    assert.equal(await save.count(),0);
    assert.equal(await (await page.request.get(api)).text(),'later edit');
    for(const endpoint of ['files','history']) {
      assert.equal(reads.filter(url=>url===base+'/api/'+endpoint+'?box=orchard&owner=maple').length,2,reads.join(','));
    }
    await open(base+'/cedar/orchard/files','README.md','draft B');
    await login('cedar@example.test');
    await open(base+'/cedar/orchard/files','README.md','cedar orchard content');
    await login('maple@example.test');
    await open(base+'/cedar/orchard/files','README.md','draft B');
    if(await page.locator('#btn-shell-revert-file').isVisible()) {await page.locator('#btn-shell-revert-file').click();}
    else {await page.locator('#btn-code-view-menu').click();await page.locator('#btn-menu-revert-file').click();}
    await open(base+'/cedar/orchard/files','README.md','cedar orchard content');
    assert.deepEqual(writes.slice(1),['PUT '+api,'PUT '+api]);
    assert.deepEqual(errors,[]);
    console.log({width,writes,errors});await page.close();
  }
} finally {await browser.close();}
