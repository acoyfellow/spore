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
test('workspace route excludes reserved owners and unknown stages',()=>{
  for (const path of ['/api/demo/files','/leo/demo/missing','/leo/demo/files/more']) {assert.equal(parseWorkspace(path),null);}
});
