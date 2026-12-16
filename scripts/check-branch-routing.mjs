// Requires wrangler dev test/workerd/branch-fixture.mjs --local and isolated persistence.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
const base = 'http://127.0.0.1:'+Number(process.env.ROUTING_TEST_PORT ?? 8823);
const seed = await fetch(base+'/__fixture',{method:'POST',redirect:'error'});
assert.deepEqual(await seed.json(),{owner:'maple'});
const parent = '/maple/garden/branches', child = parent+'/sapling', preview = '/previews/maple/garden/sapling/';
for(const path of [parent+'/hidden/files','/previews/maple/garden/hidden/','/previews/maple/sapling/garden/','/previews/other/garden/sapling/','/other/garden/branches/sapling/files']) {
  const res = await fetch(base+path,{redirect:'manual'});
  assert.equal(res.status,404,path);
  assert.ok(!(await res.text()).includes('hidden content'));
}
const list = '/api/boxes/garden/branches?owner=maple';
const data = await (await fetch(base+list)).json();
assert.equal(data.ownerHandle,'maple');
assert.deepEqual(data.items.map(it=>it.box),['sapling']);
assert.equal(data.items[0].appUrl,base+preview);
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
  for(const width of [390,1280]) {
    const page = await browser.newPage({viewport:{width,height:800}});
    page.setDefaultTimeout(4500);
    const errors = [], requests = [], terminals = [], events = [];
    page.on('websocket',socket=>{
      const url = new URL(socket.url());
      if(url.pathname==='/ws/events') {events.push(url);}
      if(url.pathname==='/ws/pty') {terminals.push(socket);}
    });
    page.on('pageerror',err=>errors.push(err.message));
    page.on("request",req=>{const u = new URL(req.url());requests.push(u.pathname+u.search);});
    await page.route('**/*',route=>{
      const req = route.request(), u = new URL(req.url());
      if(u.origin!==base) {return route.abort();}
      if(req.method()!=='GET') {errors.push(req.method()+' '+u.pathname);}
      return route.continue();
    });
    await page.goto(base+parent);
    await page.locator(`#shell-branches-page a[href="${child}"]`).click();
    await page.waitForURL(base+child);
    const link = path=>page.locator(`a[href="${path}"]`).first();
    await link(child+'/preview').click();
    const frame = page.frameLocator(`iframe[src^="${preview}"]`);
    const content = frame.getByText('sapling preview',{exact:true});
    await content.waitFor();
    const stamp = await content.evaluate(()=>performance.timeOrigin);
    await link(child+'/files').click();
    await page.getByText('note.txt',{exact:true}).first().waitFor();
    await page.goBack();
    await content.waitFor();
    assert.equal(await content.evaluate(()=>performance.timeOrigin),stamp);
    await page.goForward();
    await page.getByText('note.txt',{exact:true}).first().waitFor();
    assert.equal(page.url(),base+child+'/files');
    assert.equal(requests.filter(p=>p.startsWith(preview)).length,1);
    assert.equal(requests.filter(p=>p===list).length,1);
    assert.equal(terminals.length,0);
    await page.getByText('note.txt',{exact:true}).first().click();
    const editor = page.locator('#spore-code-editor');
    await editor.waitFor();
    assert.equal(await editor.inputValue(),'sapling content');
    assert.equal(page.url(),base+child+'/files');
    const draft = 'local draft line\n'.repeat(130);
    await editor.fill(draft);
    const scroll = page.locator('.sp-code-scroll');
    const top = await scroll.evaluate(el=>{el.scrollTop=190;return el.scrollTop;});
    assert.ok(top>0,'editor must scroll');
    const handle = await editor.elementHandle();
    await link(child+'/preview').click();
    await content.waitFor();
    await link(child+'/files').click();
    await editor.waitFor();
    assert.equal(await handle.evaluate(el=>el.isConnected),true);
    assert.equal(await editor.inputValue(),draft);
    assert.equal(await scroll.evaluate(el=>el.scrollTop),top);
    const ready = page.waitForEvent('websocket',socket=>new URL(socket.url()).pathname==='/ws/pty').then(socket=>socket.waitForEvent('framereceived',{timeout:12000,predicate:frame=>typeof frame.payload==='string' && JSON.parse(frame.payload).type==='ready'}));
    await page.locator('#btn-shell-terminal-toggle').click();
    await ready;
    assert.equal(page.url(),base+child+'/terminal');
    await link(child+'/preview').click();
    await content.waitFor();
    await page.goBack();
    await page.locator('#btn-shell-terminal-close').waitFor();
    assert.equal(terminals.length,1);
    assert.equal(terminals[0].isClosed(),false);
    for(const url of [...events,new URL(terminals[0].url())]) {assert.equal(url.searchParams.get('owner'),'maple');}
    assert.equal(await editor.inputValue(),draft);
    console.log({width,top,terminal:'ready and retained',events:events.length});
    await page.locator('#btn-shell-terminal-close').click();
    await page.reload();
    await page.getByText('note.txt',{exact:true}).first().waitFor();
    await link(parent).click();
    await page.locator(`#shell-branches-page a[href="${child}"]`).waitFor();
    for (const path of requests) {
      const u = new URL(path,base);
      if (/^\/api\/boxes\/(garden|sapling)(\/git|\/branches)?$/.test(u.pathname)) {assert.equal(u.searchParams.get('owner'),'maple',path);}
    }
    assert.equal(requests.filter(p=>p.includes('/subscribe') || p.startsWith('/api/boxes/garden/git')).length,0);
    assert.equal(requests.filter(p=>p.startsWith('/api/files/note.txt')).length,1);
    assert.deepEqual(errors,[]);
    console.log({width,errors,requests:requests.filter(p=>p.startsWith('/api/')||p.startsWith(preview))});
    await page.close();
  }
} finally {await browser.close();}
