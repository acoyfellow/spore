import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readGitView } from '../../src/spores/git-view.mjs';

const cwd = mkdtempSync(join(tmpdir(), 'route-fixture-'));
after(() => rmSync(cwd, { recursive: true, force: true }));
const git = (...args) => execFileSync('git', ['-c','user.name=Test','-c','user.email=test@example.org','-c','commit.gpgsign=false',...args], {cwd}).toString().trim();
git('init','-q','-b','trunk');
mkdirSync(join(cwd, 'docs'));
const save = (text) => {
  writeFileSync(join(cwd, 'docs/a #.md'), text);
  git('add','.'); git('commit','-qm',text);
  return git('rev-parse','HEAD');
};
const old = save('original');
save('branch');
git('tag','v1');
git('branch','feature/docs');
writeFileSync(join(cwd,'img'), Buffer.from([0,255,10]));
const latest = save('new');
const env = { GIT_ENGINE: { async fetch(req) {
  const path = new URL(req.url).pathname;
  if (path === '/repo/testbox/status') {
    const refs = git('show-ref').split('\n').map(line => {
      const [oid,refname] = line.split(' ');
      return {oid,refname};
    });
    return Response.json({ok:true,exists:true,refs,headOid:latest});
  }
  assert.equal(path,'/repo/testbox/git-upload-pack');
  return new Response(execFileSync('git',['upload-pack','--stateless-rpc','.'],{cwd,input:await req.text(),stdio:['pipe','pipe','pipe']}));
} } };
const read = (ref,view='blob',filePath='docs/a #.md') => readGitView(env,'testbox',{owner:'leo',name:'demo',ref,view,filePath});
for (const ref of [old,'feature/docs','v1','trunk','HEAD']) {
  test(`Git pack resolves ${ref} without reading the working tree`,async()=>{
    const r = await read(ref);
    const current = ['trunk','HEAD'].includes(ref);
    assert.equal(r.oid,current ? latest : ref === old ? old : git('rev-parse','v1'));
    assert.equal(new TextDecoder().decode(r.bytes),current ? 'new' : ref === old ? 'original' : 'branch');
  });
}
test('directory links preserve exact ref and encoded names',async()=>{
  assert.deepEqual((await read('feature/docs','tree','docs')).entries,[{name:'a #.md',view:'blob',href:'/leo/demo/blob/feature%2Fdocs/docs/a%20%23.md'}]);
  assert.deepEqual((await read('HEAD','tree','')).entries.map(e=>e.name),['docs','img']);
});
test('binary bytes round trip; wrong types, missing files and unknown refs return 404',async()=>{
  assert.deepEqual([...(await read('HEAD','raw','img')).bytes],[0,255,10]);
  for(const r of [await read('absent'),await read('HEAD','blob','docs'),await read('HEAD','tree','img'),await read('v1','raw','img')]) {assert.equal(r.status,404);}
});

test('same-name repos are scoped to the requested profile, never a global lookup', async () => {
  const { findProfileRepo } = await import('../../src/spores/route-owner.mjs');
  const registry = { findForOwnerAndName: (email, name) => name === 'demo' && ['one','two','acoyfellow@customer0.dev'].includes(email) ? email : null };
  for (const email of ['one','two']) {
    assert.equal(findProfileRepo(registry, { handle: email, email }, 'demo'),email);
  }
  assert.equal(findProfileRepo(registry, null, 'demo'),null);
  assert.equal(findProfileRepo(registry, {handle:'other',email:'none'}, 'demo'),null);
  assert.equal(findProfileRepo(registry, {handle:'acoyfellow',email:'none'}, 'demo'),'acoyfellow@customer0.dev');
});

test('snapshot text keeps empty files, excludes binary, malformed and oversized content, and pins downloads', async () => {
  const { gitPage } = await import('../../src/spores/git-view.mjs');
  const route = { owner:'leo',name:'demo',ref:'feature/docs',view:'blob',filePath:'docs/a #.md' };
  const page = bytes => gitPage(route, { oid:old,bytes });
  assert.equal(page(new Uint8Array()).content,'');
  assert.ok(page(new Uint8Array()).editUrl);
  assert.equal(page(new Uint8Array(131072).fill(65)).content.length,131072);
  for (const bytes of [Uint8Array.of(0),Uint8Array.of(255),new Uint8Array(131073).fill(65)]) {
    assert.equal(page(bytes).content,null);
    assert.equal(page(bytes).editUrl,null);assert.equal(page(bytes).blameUrl,null);
    assert.equal(page(bytes).download,`/leo/demo/raw/${old}/docs/a%20%23.md`);
  }
});

test('blame on a slash branch agrees with git blame across insert, edit, delete and merge',async()=>{
  const path = 'docs/a #.md';
  git('checkout','-qb','topic/annotate');
  save('alpha\nremove\n雪\nomega\n');
  git('branch','side');
  save('start\nalpha\n雪\nomega\n');
  git('checkout','-q','side');
  save('alpha\nremove\n雪\nomega\nlast\n');
  git('checkout','-q','topic/annotate');
  git('merge','--no-edit','side');
  const expected = git('blame','--line-porcelain','HEAD','--',path).split('\n').filter(s=>/^[a-f0-9]{40} /.test(s)).map(s=>s.slice(0,40));
  assert.equal(new Set(expected).size,3);
  const result = await read('topic/annotate','blame');
  assert.deepEqual(result.blame.map(row=>row.sha),expected);
  assert.deepEqual(result.blame.map(row=>row.text),['start','alpha','雪','omega','last']);
  const {gitPage} = await import('../../src/spores/git-view.mjs');
  const route = {owner:'leo',name:'demo',ref:'topic/annotate',view:'blame',filePath:path};
  const {renderSporeSsr} = await import('../../vendor/site-ssr.mjs');
  const rendered = await renderSporeSsr({pathname:'/leo/demo/blame/topic%2Fannotate/docs/a%20%23.md',bootPayload:{gitPage:gitPage(route,result)}});
  assert.equal(rendered.failures,0);
  for (const hash of expected) {assert.ok(rendered.html.includes(`/leo/demo/commit/${hash}`));}
});

test('compare and pull tabs agree with native Git across diverged branches',async()=>{
  const {parseRepoSection} = await import('../../shared/canonical-route.mjs');
  const {loadRepoSectionData} = await import('../../src/spores/repo-sections.mjs');
  const {renderSporeSsr} = await import('../../vendor/site-ssr.mjs');
  git('checkout','-qb','review/base',latest);
  writeFileSync(join(cwd,'base-only'),'not in head');
  save('base revision');
  git('checkout','-qb','review/head',latest);
  git('rm','-q','img');
  save('first change');
  writeFileSync(join(cwd,'extra'),'added');
  save('second change');
  const baseRef = 'review/base',headRef = 'review/head';
  const range = `${baseRef}...${headRef}`;
  const expected = git('rev-list',`${baseRef}..${headRef}`).split('\n').sort();
  const paths = git('diff','--name-only',range).split('\n');
  const fixture = {...env,SPORE:{idFromName:n=>n,get:()=>({fetch:req=>{
    assert.equal(req.method,'GET');
    if(new URL(req.url).pathname==='/_pull-policy') {return Promise.resolve(Response.json({policy:null}));}
    return Promise.resolve(Response.json({items:[{id:1,baseRef,headRef,title:'Review'}]}));
  }})}};
  for (const [suffix,marker] of [['compare/review%2Fbase...review%2Fhead','Changed files (3)'],['pulls/1/files','Changed files (3)'],['pulls/1/commits','Head-only commits (2)'],['pulls/1/checks','Paths edited on both sides: 1']]) {
    const pathname = `/leo/demo/${suffix}`;
    const route = parseRepoSection(pathname);
    const {status,data} = await loadRepoSectionData({env:fixture,box:'testbox',route});
    assert.equal(status,200);
    assert.equal(data.mergeBase,git('merge-base',baseRef,headRef));
    assert.deepEqual(data.commits.map(c=>c.sha).sort(),expected);
    assert.deepEqual(data.changed.map(f=>f.path),paths);
    assert.deepEqual(data.overlap,['docs/a #.md']);
    const rendered = await renderSporeSsr({pathname,bootPayload:{repoSection:data}});
    assert.equal(rendered.failures,0);
    assert.ok(rendered.html.includes(marker),suffix);
    if (suffix.endsWith('files')) {assert.ok(rendered.html.includes(`/blob/${latest}/img`));}
  }
  const route = parseRepoSection('/leo/demo/compare/absent...HEAD');
  assert.equal((await loadRepoSectionData({env,box:'testbox',route})).status,404);
});

test('commit routes distinguish missing ref, abbreviated SHA, annotated tag and offline engine',async()=>{
  const {loadRepoSectionData} = await import('../../src/spores/repo-sections.mjs');
  const {parseRepoSection} = await import('../../shared/canonical-route.mjs');
  const load = (suffix,bindings=env)=>loadRepoSectionData({env:bindings,box:'testbox',route:parseRepoSection(`/leo/demo/${suffix}`)});
  git('tag','-a','release/v2','-m','annotated',latest);
  assert.equal((await load('commits/release%2Fv2')).data.commits[0].sha,latest);
  assert.equal((await load('commits/missing')).status,404);
  assert.equal((await load('commit/'+old.slice(0,9))).data.commit.sha,old);
  for (const path of ['commits','commit/'+latest]) {assert.equal((await load(path,{})).status,503);}
});
