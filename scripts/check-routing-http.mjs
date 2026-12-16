import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

function ssrBody(html) {
  const root = html.indexOf('<div id="root">');
  assert.ok(root >= 0,'missing root');
  const a = html.indexOf('<script id="spore-boot"',root);
  const b = html.indexOf('<script id="spore-ssr-state"',root);
  assert.ok(b > root,'missing serialized SSR state');
  return html.slice(root,a < 0 ? b : Math.min(a,b));
}
const base = 'http://127.0.0.1:' + Number(process.env.ROUTING_TEST_PORT ?? 8788);
for (const path of ['/app/demo/', '/_/demo/', '/u/leo', '/repo/demo', '/box/demo', '/preview/demo/', '/git/demo.git/info/refs', '/leo/demo?file=README.md','/leo/demo/files','/apps/leo/demo/','/previews/leo/demo/demo--br-sun/','/live/leo/demo/']) {
  const response = await fetch(base + path, {redirect:'manual'});
  assert.equal(response.status,404,path);
  assert.equal(response.headers.get('location'),null);
  await response.body?.cancel();
  console.log(path,response.status);
}
const sections = [
  ['issues','issues'],['pulls','pulls'],['pulls/new','New pull request'],['compare','Compare revisions'],
  ['snapshots','Durable Snapshots'],['runs','runs'],['traces','traces'],['proofs','Proofs'],['replay','Replay ('],['releases','releases'],
];
for (const [path, marker] of [[ '/acoyfellow/spore/files','data-spore-stage'],['/acoyfellow/spore/branches','shell-branches-page'],['/acoyfellow?tab=repositories','profile-repo-search'],
  ['/acoyfellow/spore/terminal','btn-shell-terminal-close'],['/acoyfellow/spore/settings','shell-command-modal'],
  ['/acoyfellow/spore/preview','src="/apps/acoyfellow/spore/'],['/spore/gui','data-spore-stage'],
  ...sections.map(([suffix,title])=>['/acoyfellow/spore/'+suffix,title])]) {
  const response = await fetch(base + path, {redirect:'manual'});
  assert.equal(response.status,200,path);
  assert.equal(response.headers.get('x-spore-ssr'),'hit');
  const body = ssrBody(await response.text());
  assert.ok(body.includes(marker),path+' missing '+marker);
  console.log(path,response.status,marker);
}
for (const [path,status] of [
  ['/api/files?box=spore&owner=acoyfellow',200],['/api/files?box=spore&owner=leo',404],
  ['/leo/spore/issues',404],['/acoyfellow/spore/issues/99',404],['/acoyfellow/spore/traces/missing',404],
  ['/acoyfellow/spore/runs/missing',404],['/acoyfellow/spore/replay/missing',404],['/acoyfellow/spore/snapshots/99',404],
  ['/acoyfellow/spore/issues/invalid',404],
]) {
  const res = await fetch(base+path,{redirect:'manual'});
  assert.equal(res.status,status,path);
  await res.body?.cancel();
  console.log(path,status);
}
const file = base+'/api/files/routing-test-'+crypto.randomUUID()+'.txt?box=spore&owner=';
for (const [owner,status] of [['acoyfellow',401],['leo',404],['',404],['leo&owner=acoyfellow',404]]) {
  const res = await fetch(file+owner,{method:'PUT',body:'local fixture',redirect:'manual'});
  assert.equal(res.status,status,owner);
  await res.body?.cancel();
  console.log('local denied PUT',owner,status);
}
const absent = await fetch(file+'acoyfellow');
assert.equal(absent.status,404);
await absent.body?.cancel();
if (process.env.CHROMIUM_PATH) {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try {
    for (const width of [390,1280]) {
      const page = await browser.newPage({viewport:{width,height:800}});
      const errors = [], unexpected = [];
      page.setDefaultTimeout(4000);
      page.on('pageerror',err=>errors.push(err.message));
      await page.route('**/*',route=>{
        const req = route.request(), u = new URL(req.url());
        if (u.origin !== base) {return route.abort();}
        if (req.method() !== 'GET' || (u.pathname.startsWith('/api/') && u.pathname !== '/api/version')) {unexpected.push(req.method()+' '+u.pathname);}
        return route.continue();
      });
      const check = async ([suffix,title])=>{
        await page.locator('main h1').filter({hasText:title}).first().waitFor();
        assert.equal(page.url(),base+'/acoyfellow/spore/'+suffix);
      };
      for (const item of sections) {
        await page.goto(base+'/acoyfellow/spore/'+item[0]);
        await check(item);
        await page.reload();
        await check(item);
        await page.getByRole('navigation',{name:'Repository sections'}).getByText(item[0]==='issues'?'Pulls':'Issues',{exact:true}).click();
        const other = sections[item[0]==='issues'?1:0];
        await check(other);
        await page.goBack();
        await check(item);
        await page.goForward();
        await check(other);
      }
      const preview = base+'/apps/acoyfellow/spore/';
      const iframe = await page.evaluateHandle(url=>{
        const frame = document.createElement('iframe');
        frame.src = url;
        document.body.append(frame);
        return frame;
      },preview);
      const frame = await iframe.asElement().contentFrame();
      await frame.waitForURL(preview);
      await frame.getByText('clone this box',{exact:true}).waitFor();
      assert.equal(await frame.evaluate(()=>self.origin),'null');
      assert.equal(await iframe.evaluate(el=>el.contentDocument === null),true);
      const direct = await page.goto(preview+'?scout=0');
      assert.equal(direct.status(),200);
      assert.equal(await page.evaluate(()=>self.origin),'null');
      await page.getByText('clone this box',{exact:true}).waitFor();
      console.log(width,'opaque preview in frame and direct navigation');
      assert.deepEqual(errors,[]);
      assert.deepEqual(unexpected,[]);
      console.log({width,sections:sections.length,errors,unexpected});
      await page.close();
    }
  } finally {await browser.close();}
}
const manifest = await (await fetch(base+'/api/boxes/spore/preview?owner=acoyfellow')).json();
assert.equal(manifest.previewUrl,base+'/apps/acoyfellow/spore/');
assert.equal(manifest.gitCloneUrl,base+'/acoyfellow/spore.git');
const socketPath = '/apps/acoyfellow/spore/@vite/ws';
assert.equal((await fetch(base+socketPath)).status,426);
assert.equal((await fetch(base+'/apps/leo/spore/@vite/ws')).status,404);
const hello = await new Promise((resolve,reject)=>{
  const socket = new WebSocket(base.replace('http:', 'ws:')+socketPath);
  const deadline = setTimeout(()=>{socket.close();reject(new Error('HMR connection timed out'));},4000);
  socket.onmessage = event=>{clearTimeout(deadline);socket.close();resolve(JSON.parse(event.data));};
  socket.onerror = ()=>{clearTimeout(deadline);reject(new Error('HMR connection failed'));};
});
assert.equal(hello.type,'connected');
assert.equal(hello.engine,'spore-vite-hmr');
assert.equal(hello.box,'spore');
console.log('Scoped preview manifest and HMR handshake passed');
