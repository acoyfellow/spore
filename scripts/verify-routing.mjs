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
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
  for (const width of [390,1280]) {
    const page = await browser.newPage({viewport:{width,height:800},serviceWorkers:'block'});
    const errors = [], reads = [];
    let scripts = 0;
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*', async request => {
      const path = new URL(request.request().url()).pathname;
      if (fixtures.has(path)) {return request.fulfill({contentType:'text/html',body:fixtures.get(path)});}
      if (/^\/assets\/[\w.-]+$/.test(path)) {
        if (path.endsWith('.js')) {scripts++;}
        return request.fulfill({path:`site/dist${path}`});
      }
      if (/^\/api\/(files|boxes|exec|repo)/.test(path)) {reads.push(path);}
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
    assert.deepEqual(errors,[]);
    assert.deepEqual(reads,[]);
    assert.ok(scripts>0);
    console.log({width,fixture:'git SSR → browser',scripts,errors,reads});
    await page.close();
  }
} finally {await browser.close();}
