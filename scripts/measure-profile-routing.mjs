// Compare two locally built Workers running test/workerd/branch-fixture.mjs.
// Cold = fresh browser context, NOT a recycled Worker or a cold machine.
// Explicit speculation rules exercise browser capabilities, not product hover coverage.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
const count=Number(process.env.ROUTING_SAMPLES??20);
assert.ok(Number.isInteger(count)&&count>0);
const p95=s=>[...s].sort((a,b)=>a-b)[Math.ceil(.95*s.length)-1];
const targets={baseline:Number(process.env.BASELINE_PORT??8831),candidate:Number(process.env.ROUTING_TEST_PORT??8832)};
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
const samples=[];
function instrument(){
  // Mark both the server-rendered link and any replacement during hydration.
  new MutationObserver(()=>{
    const a=document.querySelector('#root a[href="/maple/garden"]:not([elementtiming])');
    if(a) {a.setAttribute('elementtiming','garden');}
  }).observe(document,{childList:true,subtree:true});
  new PerformanceObserver(list=>{
    for(const e of list.getEntries()) {
      if(e.identifier==='garden' && e.name==='text-paint' && e.intersectionRect.width>0 && e.intersectionRect.height>0 && e.renderTime>0) {
        window.gardenPaint??=e.renderTime;
      }
    }
  }).observe({type:'element',buffered:true});
}
async function sample(build,width,i){
  const origin='http://127.0.0.1:'+targets[build],url=origin+'/maple';
  const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
  page.setDefaultTimeout(4500);
  const errors=[],api=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/api/')) {api.push(r.method()+' '+new URL(r.url()).pathname);}});
  await page.addInitScript(instrument);
  for(const mode of ['cold','warm','prefetch']) {
    api.length=0;
    if(mode==='prefetch') {
      // Finish the source document's deferred version read before measuring
      // the destination. Otherwise it can be counted against either page.
      const ready=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/version');
      await page.goto(url+'?tab=repositories');
      await (await ready).finished();
      const response=page.waitForResponse(r=>r.url()===url && r.status()===200);
      await page.evaluate(()=>{
        const s=document.createElement('script');s.type='speculationrules';
        s.textContent=JSON.stringify({prefetch:[{source:'list',urls:['/maple']}]});document.head.append(s);
      });
      await (await response).finished();
      api.length=0;
      await Promise.all([page.waitForURL(url),page.evaluate(()=>location.assign('/maple'))]);
    } else {assert.equal((await page.goto(url)).status(),200);}
    await page.waitForFunction(()=>window.gardenPaint>0);
    if(!api.includes("GET /api/version")) {await page.waitForRequest(r=>new URL(r.url()).pathname==="/api/version");}
    const row=await page.evaluate(()=>{
      const n=performance.getEntriesByType('navigation')[0];
      return {ms:window.gardenPaint,delivery:n.deliveryType,ttfb:n.responseStart,bytes:n.transferSize,text:document.querySelector('#root a[href="/maple/garden"]')?.innerText};
    });
    assert.equal(row.text,'garden');assert.deepEqual(errors,[]);
    assert.equal(row.delivery==='navigational-prefetch',mode==='prefetch',JSON.stringify(row));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
    const record={build,width,i,mode,...row,api:[...api]};samples.push(record);console.log(JSON.stringify(record));
    if(build==='candidate') {assert.deepEqual(api,['GET /api/version'],JSON.stringify(record));}
  }
  await page.close();
}
try {
  for(const port of Object.values(targets)) {
    const r=await fetch('http://127.0.0.1:'+port+'/__fixture',{method:'POST',redirect:'error'});
    assert.deepEqual(await r.json(),{owner:'maple'});
  }
  const summary=[];
  for(const width of [390,1280]) {
    for(let i=0;i<count;i++) {
      const order=Object.keys(targets);if(i%2) {order.reverse();}
      for(const build of order) {await sample(build,width,i);}
    }
    for(const build of Object.keys(targets)) {
      for(const [mode,limit] of Object.entries({cold:500,warm:100,prefetch:50})) {
        const rows=samples.filter(r=>r.width===width&&r.build===build&&r.mode===mode);
        assert.equal(rows.length,count);
        const ms=p95(rows.map(r=>r.ms));
        summary.push({build,width,mode,count,p95:ms,limit,pass:ms<limit});
      }
    }
  }
  console.log(JSON.stringify({summary}));
  if(count<20||summary.some(r=>r.build==='candidate'&&!r.pass)) {process.exitCode=1;}
} finally {await browser.close();}
