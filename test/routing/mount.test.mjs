import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMount, mountPath, parseGitRoute } from '../../shared/canonical-route.mjs';
import { serveBoxLivePreview } from '../../src/box-preview.mjs';

for (const kind of ['apps','live']) {
  test(`${kind} scopes by owner and preserves raw app paths`, () => {
    const root = mountPath('leo','demo',kind);
    assert.deepEqual(parseMount(root),{kind,owner:'leo',name:'demo',subpath:'/'});
    assert.equal(parseMount(root+'assets/a%20b//c').subpath,'/assets/a%20b//c');
    assert.notEqual(root,mountPath('acoyfellow','demo',kind));
  });
}
test('unscoped mounts, old spellings and reserved handles are not apps',()=>{
  for (const p of ['/app/demo/','/_/demo/','/live/demo/','/preview/demo/','/apps/api/demo/','/apps/leo/demo','/apps/leo//']) {
    assert.equal(parseMount(p),null);
  }
});
test('Git uses only owner/repo.git and known smart HTTP actions',()=>{
  for (const action of ['info/refs','git-upload-pack','git-receive-pack']) {
    assert.deepEqual(parseGitRoute(`/leo/demo.git/${action}`),{owner:'leo',name:'demo',action});
  }
  for (const path of ['/git/demo.git/info/refs','/leo/demo/info/refs','/leo/demo.git/index.html']) {assert.equal(parseGitRoute(path),null);}
});
test('nested Worker app receives POST method, query, body and scoped mount',async()=>{
  const request = new Request('https://example.org/apps/leo/demo/nested/query?x=1',{method:'POST',body:'value'});
  const {owner,name,subpath} = parseMount(new URL(request.url).pathname);
  const appBase = mountPath(owner,name).slice(0,-1);
  const entry = {async fetch(req){const u = new URL(req.url);return Response.json([u.pathname,u.search,req.method,await req.text(),req.headers.get('X-Spore-App-Base')]);}};
  const env = {LOADER:{get:()=>({getEntrypoint:()=>entry})}};
  const result = await serveBoxLivePreview({env,boxName:name,appBase,subpath,request,fileMap:{'worker.js':'export default {}'}});
  assert.deepEqual(await result.json(),['/nested/query','?x=1','POST','value','/apps/leo/demo']);
});

test('preview forwards app data without forwarding host identity or setting host state',async()=>{
  const request = new Request('https://example.org/apps/leo/demo/echo',{headers:{'content-type':'application/json','x-spore-actor':'fixture','cookie':'fixture=a',authorization:'fixture'}});
  const entry = {fetch(req){return Response.json([...req.headers.keys()],{headers:{'set-cookie':'fixture=b','clear-site-data':'"cache"'}});}};
  const env = {LOADER:{get:()=>({getEntrypoint:()=>entry})}};
  const res = await serveBoxLivePreview({env,boxName:'demo',appBase:'/apps/leo/demo',request,fileMap:{'worker.js':'export default {}'}});
  assert.equal(res.status,200);
  const keys = await res.json();
  assert.ok(keys.includes('content-type'));
  for (const name of ['cookie','authorization','x-spore-actor']) {assert.ok(!keys.includes(name));}
  for (const name of ['set-cookie','clear-site-data']) {assert.equal(res.headers.get(name),null);}
});

test('directory preview retains exact branch or live mount; Vite base preserves interior separators',async()=>{
  const {basePath} = await import('../../src/vite-bridge.mjs');
  assert.equal(basePath('/a//b///'),'/a//b');
  for(const appBase of ['/previews/team/repo/child','/live/team/child']) {
    const res = await serveBoxLivePreview({env:{},owner:'team',boxName:'child',origin:'https://example.org',appBase,fileMap:{'doc.txt':'ok'}});
    const html = await res.text();
    assert.ok(html.includes(`https://example.org${appBase}/`));
    assert.ok(html.includes('https://example.org/team/child.git'));
  }
});

test('opaque origin policy preserves guest CSP and content, including SVG',async()=>{
  const {isolatePreview} = await import('../../src/spores/preview-policy.mjs');
  const res = isolatePreview(new Response('<svg/>',{headers:{'Content-Type':'image/svg+xml','Content-Security-Policy':"default-src 'none'",'Cache-Control':'public'}}));
  assert.equal(res.headers.get('Content-Security-Policy'),"default-src 'none', sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation allow-downloads allow-modals allow-pointer-lock");
  assert.equal(res.headers.get('X-Content-Type-Options'),'nosniff');
  assert.equal(res.headers.get('Cache-Control'),'private, no-store');
  assert.equal(res.headers.get('Content-Type'),'image/svg+xml');
  assert.equal(await res.text(),'<svg/>');
  const pubRes = isolatePreview(new Response('<html/>',{headers:{'Content-Type':'text/html'}}), { isPublic: true });
  assert.equal(pubRes.headers.get('Cache-Control'),'public, max-age=0, must-revalidate');
  assert.equal(pubRes.headers.get('Content-Security-Policy'),'sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation allow-downloads allow-modals allow-pointer-lock');
});

test('diff preview links require resolved owners and a real branch relation',async()=>{
  const {diffPreviewLinks} = await import('../../src/spores/route-owner.mjs');
  const base = {ok:true,ownerHandle:'alice',record:{name:'demo'}};
  const head = {ok:true,ownerHandle:'bob',record:{name:'other',labTags:['cow:branch','parent:demo']}};
  assert.deepEqual(await diffPreviewLinks(base,head),{basePreviewUrl:'/apps/alice/demo/',headPreviewUrl:'/apps/bob/other/'});
  head.ownerHandle = 'alice';
  assert.equal((await diffPreviewLinks(base,head)).headPreviewUrl,'/previews/alice/demo/other/');
  head.record.labTags = [];
  assert.equal((await diffPreviewLinks(base,head)).headPreviewUrl,'/apps/alice/other/');
  head.ownerHandle = '';
  assert.equal((await diffPreviewLinks(base,head)).headPreviewUrl,null);
});
