import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { renderSporeSsr } from '../vendor/site-ssr.mjs';
import { gitPage } from '../src/spores/git-view.mjs';
import { buildFileRoute } from '../src/spores/canonical-route.mjs';

const template = readFileSync('site/dist/index.html', 'utf8');
const origin = 'http://localhost';
const oid = 'a'.repeat(40);
const bytes = new TextEncoder().encode('Earlier revision · 雪\nsecond\nthird');
const blob = { owner:'leo', name:'demo', ref:'topic/docs', view:'blob', filePath:'docs/a #.md' };
const tree = { ...blob, view:'tree', filePath:'docs' };
const fixtures = new Map();
for (const [route, result] of [[blob, {oid,bytes}], [tree, {oid, entries:[{name:'a #.md',view:'blob',href:buildFileRoute(blob)}]}]]) {
  const pathname = buildFileRoute(route);
  const bootPayload = {gitPage:gitPage(route,result)};
  const ssr = await renderSporeSsr({pathname,bootPayload});
  assert.ok(ssr.ok && !ssr.failures);
  assert.ok(ssr.html.includes(route.view === 'tree' ? 'a #.md' : 'Earlier revision'));
  fixtures.set(pathname,template.replace('<div id="root"></div>',()=>`<div id="root">${ssr.html}</div><script id="spore-boot" type="application/json">${JSON.stringify(bootPayload)}</script><script id="spore-ssr-state" type="application/json">${ssr.serializedState}</script>`));
}
const search = '?tab=repositories&q=alpha&sort=name&visibility=public';
const profile = {profile:{handle:'leo',displayName:'Leo'}, boxes:['alpha','beta'].map(name=>({name,ownerHandle:'leo',image:'blank',visibility:'public',description:name+' projects'})),starredBoxes:[]};
const payload = {auth:{loaded:true,authenticated:false,user:null},profile};
const rendered = await renderSporeSsr({pathname:'/leo',search,bootPayload:payload});
assert.ok(rendered.ok && !rendered.failures);
assert.ok(rendered.html.includes('alpha projects') && !rendered.html.includes('beta projects'));
async function profileHtml(query) {
  const ssr = await renderSporeSsr({pathname:'/leo',search:query,bootPayload:payload});
  return template.replace('<div id="root"></div>',()=>`<div id="root">${ssr.html}</div><script id="spore-boot" type="application/json">${JSON.stringify(payload)}</script><script id="spore-ssr-state" type="application/json">${ssr.serializedState}</script>`);
}
const repoBoot = {auth:payload.auth,repo:{ok:true,box:'demo',files:[]}};
for (const view of ['files','branches','preview','branches/demo--br-sun','branches/demo--br-sun/preview']) {
  const pathname = '/leo/demo/'+view;
  const workspaceBoot = view.startsWith("branches/") ? {...repoBoot,repo:{...repoBoot.repo,box:"demo--br-sun"}} : repoBoot;
  const ssr = await renderSporeSsr({pathname,bootPayload:workspaceBoot});
  fixtures.set(pathname,template.replace('<div id="root"></div>',()=>`<div id="root">${ssr.html}</div><script id="spore-boot" type="application/json">${JSON.stringify(workspaceBoot)}</script><script id="spore-ssr-state" type="application/json">${ssr.serializedState}</script>`));
}
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
  for (const width of [390,1280]) {
    const page = await browser.newPage({viewport:{width,height:800},serviceWorkers:'block'});
    const errors = [], reads = [];
    let scripts = 0, branches = 0, previews = 0;
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*', async request => {
      const path = new URL(request.request().url()).pathname;
      if (path === '/api/boxes/demo/branches') {
        branches++;
        return request.fulfill({json:{ok:true,ownerHandle:'leo',totalBranches:1,items:[{box:'demo--br-sun',kind:'branch',title:'Sunrise',lane:'active',number:0,score:50}]}});
      }
      if (path === '/previews/leo/demo/demo--br-sun/') {
        return request.fulfill({contentType:'text/html',body:'<p>Sunrise preview</p>'});
      }
      if (path === '/apps/leo/demo/') {
        previews++;
        return request.fulfill({contentType:'text/html',body:'<p>Preview</p>'});
      }
      if (path === '/leo') {return request.fulfill({contentType:'text/html',body:await profileHtml(new URL(request.request().url()).search)});}
      if (fixtures.has(path)) {return request.fulfill({contentType:'text/html',body:fixtures.get(path)});}
      if (/^\/assets\/[\w.-]+$/.test(path)) {
        if (path.endsWith('.js')) {scripts++;}
        return request.fulfill({path:`site/dist${path}`});
      }
      if (/^\/api\/(files|boxes|exec|repo|profile)/.test(path)) {reads.push(path);}
      return request.abort();
    });
    await page.goto(origin+buildFileRoute(tree));
    await page.getByText('a #.md',{exact:true}).click({timeout:3000});
    await page.reload();
    await page.waitForLoadState('networkidle');
    assert.equal(await page.locator('pre').textContent({timeout:2000}), 'Earlier revision · 雪\nsecond\nthird');
    assert.equal(await page.locator('body').evaluate(el=>el.scrollWidth),width);
    await page.goBack();
    assert.equal(page.url(),origin+buildFileRoute(tree));
    await page.goForward();
    assert.equal(page.url(),origin+buildFileRoute(blob));
    await page.goto(origin+buildFileRoute(blob)+'#L2-L3');
    await page.waitForFunction(() => window.getSelection()?.toString() === 'second\nthird',null,{timeout:3000});
    assert.match(await page.title(), /topic\/docs/);
    page.setDefaultTimeout(2500);
    await page.goto(origin+'/leo'+search);
    await page.waitForLoadState('networkidle');
    const input = page.locator('#profile-repo-search');
    assert.equal(await input.inputValue(),'alpha');
    await input.fill('beta');
    await page.waitForURL('**/leo?tab=repositories&q=beta&sort=name&visibility=public');
    await page.locator('#profile-repo-sort').selectOption('stars');
    await page.waitForURL('**/leo?tab=repositories&q=beta&sort=stars&visibility=public');
    await page.locator('[data-profile-tab=starred]').click();
    await page.waitForURL('**/leo?tab=starred&q=beta&sort=stars&visibility=public');
    await page.goBack();
    assert.equal(await input.inputValue(),'beta');
    await page.goBack();
    await page.waitForFunction(()=>document.querySelector('#profile-repo-sort')?.value === 'name');
    await page.goForward();
    await page.waitForFunction(()=>document.querySelector('#profile-repo-sort')?.value === 'stars');
    await page.reload();
    await page.waitForLoadState('networkidle');
    assert.equal(await input.inputValue(),'beta');
    assert.equal(await page.locator('#profile-repo-sort').inputValue(),'stars');
    assert.equal(await page.getByText('beta projects',{exact:true}).count(),1);
    assert.deepEqual(reads,[]);
    await page.goto(origin+'/leo/demo/files');
    await page.waitForLoadState('networkidle');
    assert.equal(branches,0);
    assert.equal(previews,0);
    await page.locator('#btn-shell-subnav-preview').click();
    await page.waitForURL('**/leo/demo/preview');
    await page.locator('#btn-shell-branches').click();
    await page.waitForURL('**/leo/demo/branches');
    await page.locator('#branches-page-list a').first().waitFor();
    assert.equal(branches,1);
    const childPath = '/leo/demo/branches/demo--br-sun';
    assert.equal(await page.locator('#branches-page-list a').first().getAttribute('href'),childPath);
    await page.goBack();
    await page.locator('iframe[title="Live app for demo"]').waitFor();
    assert.equal(previews,1);
    assert.deepEqual(errors,[]);
    assert.deepEqual(reads.sort(),["/api/boxes/demo","/api/boxes/demo/git","/api/boxes/demo/subscribe"]);
    await page.goto(origin+childPath);
    await page.waitForLoadState('networkidle');
    await page.locator('#btn-shell-subnav-preview').click();
    await page.waitForURL(origin+childPath+'/preview');
    await page.frameLocator('iframe[title="Live app for demo--br-sun"]').getByText('Sunrise preview').waitFor();
    await page.reload();
    await page.frameLocator('iframe[title="Live app for demo--br-sun"]').getByText('Sunrise preview').waitFor();
    await page.goBack();
    assert.equal(page.url(),origin+childPath);
    assert.deepEqual(errors,[]);
    assert.ok(scripts>0);
    console.log({width,fixture:'git, profile, workspace',previews,branches,scripts,errors,reads});
    await page.close();
  }
} finally {await browser.close();}
