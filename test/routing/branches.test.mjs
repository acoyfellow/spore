import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewPath, branchPath, parseBranchPath } from '../../shared/canonical-route.mjs';
import { resolveBranchRoute } from '../../src/spores/route-owner.mjs';
import { makeBranchBoxName } from '../../src/branch-swarm.mjs';
import { renderSporeSsr } from '../../vendor/site-ssr.mjs';

const id = makeBranchBoxName('demo','branch','sun');
const root = branchPath('leo','demo',id);
const preview = previewPath('leo','demo',id);
const route = parseBranchPath(root);

test('preview and branch paths share a registered child id',()=>{
  assert.equal(root,'/leo/demo/branches/demo--br-sun');
  assert.equal(preview,'/previews/leo/demo/demo--br-sun/');
  assert.deepEqual(route,{kind:'branch',name:id,parent:'demo',owner:'leo',workspace:'files'});
  assert.deepEqual(parseBranchPath(preview+'assets/a%20b.js'),{kind:'previews',owner:'leo',parent:'demo',name:id,subpath:'/assets/a%20b.js'});
  for(const invalid of [root+'/bogus',root+'/preview/more',preview.slice(0,-1),'/previews/api/demo/id/','/leo/demo/branches/demo',root+'%2Fmore']) {
    assert.equal(parseBranchPath(invalid),null);
  }
});

test('branch lookup requires two authorized targets and declared parentage',async()=>{
  const parent = {ok:true,box:'parent-do'};
  const child = {ok:true,box:'child-do',record:{name:id,labTags:['cow:branch','parent:demo']}};
  const lookup = async (name,owner) => owner !== 'leo' ? null : name === 'demo' ? parent : child;
  assert.equal(await resolveBranchRoute(route,lookup),child);
  assert.equal((await resolveBranchRoute({...route,owner:'other'},lookup)).status,404);
  assert.equal((await resolveBranchRoute(route,async name=>name === 'demo' ? parent : null)).status,404);
  for(const labTags of [[],['cow:branch'],['parent:demo'],['cow:branch','parent:other'],['cow:branch','parent:demo','parent:other']]) {
    child.record.labTags = labTags;
    assert.equal((await resolveBranchRoute(route,lookup)).status,404);
  }
});

for(const stage of ['','files','preview','terminal']) {
  test(`branch SSR ${stage || 'overview'} uses child workspace links`,async()=>{
    const pathname = branchPath('leo','demo',id,stage);
    const bootPayload = {auth:{loaded:true,authenticated:false,user:null},repo:{ok:true,box:id,files:[]}};
    const result = await renderSporeSsr({pathname,bootPayload});
    assert.equal(result.failures,0);
    const shell=JSON.parse(result.serializedState)["/SporeApp"]?.shell;
    assert.equal(shell?.activeBox,id,pathname+" must serialize branch state");
    assert.equal(shell.terminal.open,stage==="terminal");
    assert.ok(result.html.includes(`href="${root}/files"`));
    assert.ok(result.html.includes(`href="${root}/preview"`));
    assert.equal(result.html.includes(`src="${preview}?`),stage === 'preview');
    assert.ok(!result.html.includes('src="/apps/leo/demo/'));
  });
}
