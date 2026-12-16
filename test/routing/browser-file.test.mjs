import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { parseCanonicalRepoBlobRoute } from '../../shared/canonical-route.mjs';

const bundle = await build({
  entryPoints: ['site/src/app/routing.ts'], bundle: true, write: false, format: 'esm', platform: 'node',
  alias: { cloudterm: './site/src/ssr-cloudterm-stub.ts' },
});
const { parseRoute, syncRepoFileUrl } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);

test('client and Worker decode the same ref and path, ignoring a conflicting query', () => {
  const path = '/acoyfellow/spore/blob/ui%2Fprofile/a%20b/%23file.ts';
  const client = parseRoute(path, '?file=other', null);
  const worker = parseCanonicalRepoBlobRoute(path);
  assert.equal(client.ref, 'ui/profile');
  assert.equal(client.ref, worker.ref);
  assert.equal(client.filePath, worker.filePath);
  assert.equal(client.owner, worker.owner);
  assert.equal(client.box, worker.name);
  assert.equal(parseRoute('/acoyfellow/spore/blob/%zz/app','',null).page, 'notFound');
});

test('file selection keeps a ref only in its own repo; otherwise uses HEAD', () => {
  const urls = [];
  globalThis.window = { location: new URL('https://example.test/leo/demo/blob/feat%2Fx/file') };
  globalThis.document = { title: '' };
  globalThis.history = { pushState: (_, title, url) => urls.push(url) };
  try {
    syncRepoFileUrl(null,'demo','unowned');
    syncRepoFileUrl('   ','demo','unowned');
    syncRepoFileUrl('host.example/user','ext--demo','remote.md');
    syncRepoFileUrl(' LeO ', 'demo', 'dir/#file');
    syncRepoFileUrl('leo', 'demo', null);
    syncRepoFileUrl('other', 'demo', 'file');
    assert.deepEqual(urls, ['/leo/demo/blob/feat%2Fx/dir/%23file', '/leo/demo/tree/feat%2Fx', '/other/demo/blob/HEAD/file']);
  } finally {
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.history;
  }
});

test('retired paths never become a repository or a file selection',()=>{
  for (const path of ['/box/demo','/repo/demo','/u/leo','/app/demo/','/_/demo/','/preview/demo/','/git/demo.git/info/refs']) {
    assert.equal(parseRoute(path,'',null).page,'notFound');
  }
  assert.equal(parseRoute('/leo/demo','?file=README.md',null).page,'notFound');
  assert.equal(parseRoute('/acoyfellow/demo','?box=other',null).box,'demo');
  assert.equal(parseRoute('/leo/demo/preview','',null).workspace,'preview');
});
