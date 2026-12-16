import assert from 'node:assert/strict';
const base = 'http://127.0.0.1:8788';
for (const path of ['/app/demo/', '/_/demo/', '/u/leo', '/repo/demo', '/box/demo', '/preview/demo/', '/git/demo.git/info/refs', '/leo/demo?file=README.md','/leo/demo/files','/apps/leo/demo/','/previews/leo/demo/demo--br-sun/','/live/leo/demo/']) {
  const response = await fetch(base + path, {redirect:'manual'});
  assert.equal(response.status,404,path);
  assert.equal(response.headers.get('location'),null);
  await response.body?.cancel();
  console.log(path,response.status);
}
for (const [path, marker] of [['/acoyfellow/spore/files','data-spore-stage'],['/acoyfellow/spore/branches','shell-branches-page'],['/acoyfellow?tab=repositories','profile-repo-search']]) {
  const response = await fetch(base + path, {redirect:'manual'});
  assert.equal(response.status,200,path);
  assert.equal(response.headers.get('x-spore-ssr'),'hit');
  assert.ok((await response.text()).split('<script id="spore-ssr-state"')[0].includes(marker),marker);
  console.log(path,response.status,marker);
}
