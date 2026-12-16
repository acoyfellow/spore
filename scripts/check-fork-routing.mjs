// Isolated loopback registry, two different orchards, one shared reader.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
const base='http://127.0.0.1:'+Number(process.env.ROUTING_TEST_PORT??8866);
assert.deepEqual(await (await fetch(base+'/__fixture?owners',{method:'POST',redirect:'error'})).json(),{owner:'maple'});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
const login=async(owner)=>{
  const ctx=await browser.newContext();
  assert.equal((await ctx.request.post(base+'/auth/dev-login',{data:{email:owner+'@example.test'},maxRedirects:0})).status(),200);
  return ctx;
};
try {
  const maple=await login('maple'),cedar=await login('cedar');
  const read=async path=>(await maple.request.get(base+path)).json();
  const api=base+'/api/fork?box=orchard';
  const content=async(box,owner='maple')=>(await maple.request.get(`${base}/api/files/README.md?box=${box}&owner=${owner}`)).text();
  const meta=async(box,owner='maple')=>(await read(`/api/boxes/${box}?owner=${owner}`)).box;
  assert.equal((await fetch(api+'&owner=maple',{method:'POST'})).status,401);
  for(const [ctx,q,data,status] of [
    [cedar,'&owner=maple',{to:'denied'},404],[maple,'&owner=birch',{to:'unknown'},404],
    [maple,'',{to:'absent'},400],[maple,'&owner=cedar&owner=maple',{to:'bad'},400],
    [maple,'&owner=cedar',{targets:[{box:'unused'},{box:'orchard'}]},409],
    [maple,'&owner=cedar',{targets:[{box:'dup'},{box:'dup'}]},400]]) {
    const r=await ctx.request.post(api+q,{data});assert.equal(r.status(),status,await r.text());
  }
  assert.equal((await maple.request.get(base+'/api/boxes/unused?owner=maple')).status(),404);
  for(const width of [390,1280]) {
    const page=await maple.newPage();await page.setViewportSize({width,height:850});page.setDefaultTimeout(6500);
    const errors=[],writes=[],target='copy-'+width;
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(r.method()!=='GET'){writes.push(r.method()+' '+r.url());}});
    await page.goto(base+'/cedar/orchard');
    if(width===390){await page.locator('#btn-repo-more').click();}
    await page.locator('#btn-shell-fork').click();
    await page.locator('#input-shell-fork-name').fill(target);
    const [r]=await Promise.all([page.waitForResponse(api+'&owner=cedar'),page.locator('#btn-shell-fork-confirm').click({timeout:3500})]);
    assert.equal(r.status(),200,await r.text());
    const dst=base+'/maple/'+target;
    await page.waitForURL(dst);await page.reload();
    assert.equal(await content(target),'cedar orchard content');
    const box=await meta(target);assert.equal(box.visibility,'private');assert.equal(box.forkedFrom,'cedar/orchard');
    await page.goBack();await page.waitForURL(base+'/cedar/orchard');await page.goForward();await page.waitForURL(dst);
    assert.deepEqual(errors,[]);assert.deepEqual(writes,['POST '+api+'&owner=cedar']);
    console.log({width,writes,target,origin:box.forkedFrom,errors});await page.close();
  }
  assert.equal((await meta('orchard','cedar')).forks,2);assert.equal((await meta('orchard')).forks,0);
  const race=await Promise.all([1,2].map(()=>maple.request.post(api+'&owner=maple',{data:{to:'same'}})));
  assert.deepEqual(race.map(r=>r.status()).sort(),[200,409]);assert.equal(await content('same'),'maple orchard content');
  assert.equal((await meta('orchard')).forks,1);assert.equal(await content('orchard'),'maple orchard content');
  assert.equal(await content('orchard','cedar'),'cedar orchard content');
  console.log('same target race 200/409; sources unchanged');
  // Actual registered forks are measured only in this isolated signed-in fixture.
  const targets=Array.from({length:5},(_,i)=>({box:`batch-${i}`,cmd:`cat /workspace/README.md && echo :${i}`}));
  const start=performance.now();
  const response=await maple.request.post(api+'&owner=cedar',{data:{targets},timeout:90000});
  const wallMs=Math.round(performance.now()-start);
  assert.equal(response.status(),200,await response.text());
  const {forks}=await response.json();assert.equal(forks.length,5);
  for(const [i,fork] of forks.entries()) {
    assert.equal(fork.box,targets[i].box);assert.equal(fork.imported.ok,true);
    assert.equal(fork.exec.exitCode,0);assert.equal(fork.exec.stdout.trim(),`cedar orchard content:${i}`);
    assert.equal(await content(fork.box),'cedar orchard content');
    assert.equal((await meta(fork.box)).forkedFrom,'cedar/orchard');
  }
  assert.equal((await meta('orchard','cedar')).forks,7);
  const again=await maple.request.post(api+'&owner=maple',{data:{targets}});
  assert.equal(again.status(),409);assert.equal(await content('batch-0'),'cedar orchard content');
  assert.equal((await meta('orchard')).forks,1);
  console.log({signedInForkAndExec:forks.length,wallMs,existingRejected:again.status()});
  // Preserve actual MCP write/exec coverage without asking public discovery for writes.
  const rpc=async(name,args)=>{
    const r=await maple.request.post(base+'/mcp?box=batch-0&owner=maple',{data:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}}});
    assert.equal(r.status(),200);const {result}=await r.json();assert.equal(result?.isError,false,JSON.stringify(result));return result;
  };
  await rpc('write_file',{path:'/sum.txt',content:'42\n'});
  const ran=await rpc('exec',{cmd:'cat /workspace/sum.txt'});
  assert.match(ran.content[0].text,/42/);
  const sum=await maple.request.get(base+'/api/files/sum.txt?box=batch-0&owner=maple');
  assert.equal(await sum.text(),'42\n');assert.equal(await content('orchard','cedar'),'cedar orchard content');
  console.log('signed-in MCP write and exec readback');
  const forkRpc=async (query,to,compact=false)=>{
    const op={name:'fork',arguments:{to,cmd:'cat /workspace/README.md'}};
    const params=compact?{name:'call_tool',arguments:op}:op;
    const res=await maple.request.post(base+'/mcp?box=orchard'+query,{data:{jsonrpc:'2.0',id:2,method:'tools/call',params}});
    return {status:res.status(),...await res.json()};
  };
  assert.equal((await forkRpc('&owner=maple&owner=cedar','bad')).status,400);
  assert.equal((await forkRpc('&owner=cedar','denied-reader')).status,403);
  assert.equal((await forkRpc('','missing-owner')).result.isError,true);
  assert.equal((await forkRpc('&owner=maple','batch-0',true)).result.isError,true);
  assert.equal(await content('batch-0'),'cedar orchard content');
  for(const compact of [false,true]) {
    const to=compact?'compact-copy':'full-copy';
    const {result}=await forkRpc('&owner=maple',to,compact);
    assert.equal(result.isError,false,JSON.stringify(result));
    const body=result.structuredContent;
    assert.equal(body.target,to);assert.equal(body.ownerHandle,'maple');
    assert.equal(body.forks[0].exec.stdout,'maple orchard content');
    assert.equal(await content(to),'maple orchard content');
    const dest=await meta(to);assert.equal(dest.visibility,'private');assert.equal(dest.forkedFrom,'maple/orchard');
  }
  assert.equal((await meta('orchard')).forks,3);assert.equal((await meta('orchard','cedar')).forks,7);
  console.log('MCP full and compact private forks, exact counts 3/7, existing target unchanged');
} finally {await browser.close();}
