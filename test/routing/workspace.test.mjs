import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWorkspace, workspacePath } from '../../shared/canonical-route.mjs';
import { renderSporeSsr } from '../../vendor/site-ssr.mjs';

for (const workspace of ['files','preview','branches','terminal','settings']) {
  test(`workspace ${workspace} SSR and navigation`,async()=>{
    const pathname = workspacePath('leo','demo',workspace);
    assert.equal(pathname,`/leo/demo/${workspace}`);
    const route = parseWorkspace(pathname);
    assert.equal(route.owner,'leo');
    assert.equal(route.workspace,workspace);
    const bootPayload = {auth:{loaded:true,authenticated:false,user:null},repo:{ok:true,box:'demo',files:[]}};
    const result = await renderSporeSsr({pathname,bootPayload});
    assert.equal(result.failures,0);
    const shell=JSON.parse(result.serializedState)["/SporeApp"]?.shell;
    assert.equal(shell?.activeBox,"demo",pathname+" must serialize owner workspace state");
    assert.equal(shell.terminal.open,workspace==="terminal");
    assert.equal(shell.stage.kind,workspace==="preview"?"display":workspace==="branches"?"branches":"files");
    assert.match(result.html,/href="\/leo\/demo\/branches"/);
    assert.equal(result.html.includes('shell-branches-page'),workspace === 'branches');
    assert.equal(result.html.includes('src="/apps/leo/demo/'),workspace === 'preview');
    assert.ok(!result.html.includes('shell-branches-modal'));
  });
}
test('repo header omits a public visibility label and keeps the tab strip to navigation',async()=>{
  const pathname = workspacePath('leo','demo','branches');
  const auth = {loaded:true,authenticated:false,user:null};
  const {html} = await renderSporeSsr({pathname,bootPayload:{auth,repo:{ok:true,box:'demo',files:[]}}});
  const subnav = html.slice(html.indexOf('aria-label="Repository views"'),html.indexOf('id="repo-actions"'));
  assert.ok(!html.includes('data-visibility'));
  assert.ok(!html.includes('>Public<'));
  assert.equal(subnav.match(/<a /g).length,3);
  assert.ok(!subnav.includes('target="_blank"'));
  assert.match(html,/id="btn-shell-open-app"[^>]*href="\/apps\/leo\/demo/);
});
test('branches page renders no filters or forms before branches are known',async()=>{
  const pathname = workspacePath('leo','demo','branches');
  const bootPayload = {auth:{loaded:true,authenticated:false,user:null},repo:{ok:true,box:'demo',files:[]}};
  const {html} = await renderSporeSsr({pathname,bootPayload});
  for (const id of ['branches-page-intro','branches-page-toolbar','branches-actions-drawer','btn-branches-toggle-actions']) {
    assert.match(html,new RegExp(`<[a-z]+[^>]*id="${id}"[^>]*hidden`),id);
  }
});
test('workspace route excludes reserved owners and unknown stages',()=>{
  for (const path of ['/api/demo/files','/leo/demo/missing','/leo/demo/files/more']) {assert.equal(parseWorkspace(path),null);}
});
