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
  assert.equal(page(new Uint8Array(131072).fill(65)).content.length,131072);
  for (const bytes of [Uint8Array.of(0),Uint8Array.of(255),new Uint8Array(131073).fill(65)]) {
    assert.equal(page(bytes).content,null);
    assert.equal(page(bytes).download,`/leo/demo/raw/${old}/docs/a%20%23.md`);
  }
});
