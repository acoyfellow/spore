import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFileRoute, parseFileRoute, parseCanonicalRepoBlobRoute } from '../../src/spores/canonical-route.mjs';

for (const view of ['tree', 'blob', 'edit', 'raw', 'blame']) {
  test(`${view} keeps owner, slash ref and nested Unicode path`, () => {
    const route = {owner:'leo',name:'demo',view,ref:'feat/δ%2F',filePath:'docs/a..b/雪 #1?.md'};
    const path = buildFileRoute(route);
    assert.equal(path, `/leo/demo/${view}/feat%2F%CE%B4%252F/docs/a..b/%E9%9B%AA%20%231%3F.md`);
    assert.deepEqual(parseFileRoute(path), route);
  });
}
test('tree root and permanent file links', () => {
  const root = '/leo/demo/tree/topic%2Fone';
  assert.equal(buildFileRoute(parseFileRoute(root)),root);
  const sha = 'b'.repeat(40);
  assert.equal(parseCanonicalRepoBlobRoute(`/leo/demo/blob/${sha}/app.js`).ref,sha);
});
test('invalid URLs return null instead of crashing or changing path', () => {
  for (const suffix of ['main','bad%/file','a%2F%2Fb/file','main/a//b','main/a%2Fb','main/%2e%2e/file','main/a%00b']) {
    assert.equal(parseFileRoute(`/leo/demo/blob/${suffix}`),null);
  }
  for (const prefix of ['apps','previews','live','app','api','repo']) {
    assert.equal(parseFileRoute(`/${prefix}/demo/blob/main/a`),null);
  }
});
