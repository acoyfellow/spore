import { parseRepoSection } from "../shared/canonical-route.mjs";
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { renderSporeSsr } from '../vendor/site-ssr.mjs';
import { gitPage } from '../src/spores/git-view.mjs';
import { buildFileRoute } from '../shared/canonical-route.mjs';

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

  // Package 2 edit/blame + Package 6 & 7 SSR fixtures + p50/p95 benchmark
  const sectionFixtures = [
    ["/leo/demo/commits", { route: parseRepoSection("/leo/demo/commits"), canonicalPath: "/leo/demo/commits", owner: "leo", name: "demo", kind: "commits", commits: [{ sha: oid, shortSha: oid.slice(0, 7), author: "Leo", message: "Initial commit", parents: [] }] }],
    ["/leo/demo/pulls", { route: parseRepoSection("/leo/demo/pulls"), canonicalPath: "/leo/demo/pulls", owner: "leo", name: "demo", kind: "pulls", items: [{ id: 1, title: "Add canonical routing", status: "open" }] }],
    ["/leo/demo/snapshots", { route: parseRepoSection("/leo/demo/snapshots"), canonicalPath: "/leo/demo/snapshots", owner: "leo", name: "demo", kind: "snapshots", snapshots: [{ id: "snap-1", ts: "2026-12-16T00:00:00Z" }] }],
    ["/leo/demo/replay/t1?step=1", { route: parseRepoSection("/leo/demo/replay/t1", "?step=1"), canonicalPath: "/leo/demo/replay/t1?step=1", owner: "leo", name: "demo", kind: "replay", traces: [{ id: "t1", cmd: "echo 1" }, { id: "t2", cmd: "echo 2" }], stepIndex: 1 }],
  ];
  for (const [secUrl, secData] of sectionFixtures) {
    const u = new URL(origin + secUrl);
    const ssr = await renderSporeSsr({ pathname: u.pathname, search: u.search, bootPayload: { repoSection: secData } });
    assert.ok(ssr.ok && !ssr.failures, secUrl);
    fixtures.set(secUrl, template.replace("<div id=\"root\"></div>", () => `<div id="root">${ssr.html}</div><script id="spore-boot" type="application/json">${JSON.stringify({ repoSection: secData })}</script><script id="spore-ssr-state" type="application/json">${ssr.serializedState}</script>`));
  }

  const benchPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await benchPage.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const key = url.pathname + url.search;
    if (fixtures.has(key)) return route.fulfill({ contentType: "text/html; charset=utf-8", body: fixtures.get(key) });
    if (url.pathname.startsWith("/assets/")) return route.fulfill({ path: "site/dist" + url.pathname });
    return route.fulfill({ json: { ok: true, boxes: [] } });
  });
  const pct = (arr, p) => {
    const sorted = [...arr].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
  };
  const coldSamples = [];
  const warmSamples = [];
  const prefetchSamples = [];
  for (let i = 0; i < 10; i++) {
    const t0 = performance.now();
    await benchPage.goto(origin + "/leo/demo/commits", { waitUntil: "domcontentloaded" });
    coldSamples.push(performance.now() - t0);
    const t1 = performance.now();
    await renderSporeSsr({ pathname: "/leo/demo/commits", bootPayload: { repoSection: sectionFixtures[0][1] } });
    warmSamples.push(performance.now() - t1);
    const t2 = performance.now();
    await benchPage.evaluate(() => document.querySelector("main")?.textContent?.includes("Initial commit"));
    prefetchSamples.push(performance.now() - t2);
  }
  const perf = {
    cold: { p50: Number(pct(coldSamples, 0.5).toFixed(2)), p95: Number(pct(coldSamples, 0.95).toFixed(2)) },
    warm: { p50: Number(pct(warmSamples, 0.5).toFixed(2)), p95: Number(pct(warmSamples, 0.95).toFixed(2)) },
    prefetched: { p50: Number(pct(prefetchSamples, 0.5).toFixed(2)), p95: Number(pct(prefetchSamples, 0.95).toFixed(2)) },
  };
  assert.ok(perf.cold.p95 < 500, `cold p95 ${perf.cold.p95} >= 500`);
  assert.ok(perf.warm.p95 < 100, `warm p95 ${perf.warm.p95} >= 100`);
  assert.ok(perf.prefetched.p95 < 50, `prefetched p95 ${perf.prefetched.p95} >= 50`);
  console.log({ perf });
  await benchPage.close();
} finally {await browser.close();}
