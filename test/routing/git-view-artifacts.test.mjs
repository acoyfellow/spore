import assert from 'node:assert/strict';
import test from 'node:test';
import { readGitView } from '../../src/spores/git-view.mjs';
import { resolveArtifactsRepoName } from '../../src/artifacts-git.mjs';

function makeArtifactsEnv(expectedRepoName) {
  const headOid = 'a'.repeat(40);
  const rootTree = '1'.repeat(40);
  const docsTree = '2'.repeat(40);
  const readmeBlob = '3'.repeat(40);
  const guideBlob = '4'.repeat(40);

  const trees = {
    [rootTree]: [
      { name: 'README.md', type: 'blob', hash: readmeBlob },
      { name: 'docs', type: 'tree', hash: docsTree },
    ],
    [docsTree]: [
      { name: 'guide.md', type: 'blob', hash: guideBlob },
    ],
  };
  const blobs = {
    [readmeBlob]: new TextEncoder().encode('# Bloodshot Films\n'),
    [guideBlob]: new TextEncoder().encode('Nested guide\n'),
  };

  const repo = {
    async info() {
      return { defaultBranch: 'main' };
    },
    async log({ ref }) {
      if (ref === 'main' || ref === headOid) {
        return [{ hash: headOid, treeHash: rootTree }];
      }
      return [];
    },
    async readTree(hash) {
      return trees[hash] || null;
    },
    async readBlob(hash) {
      const bytes = blobs[hash];
      return bytes ? new Response(bytes) : null;
    },
  };

  return {
    ARTIFACTS: {
      async get(name) {
        if (name !== expectedRepoName) {throw new Error('NOT_FOUND');}
        return repo;
      },
      async create() {
        throw new Error('unexpected create');
      },
    },
  };
}

test('readGitView resolves HEAD, nested blobs, trees, and 404s from Cloudflare Artifacts', async () => {
  const repoId = 'repo-bloodshot-123';
  const expectedName = await resolveArtifactsRepoName({ boxName: 'u-1234--bloodshot-films', repoId });
  const env = makeArtifactsEnv(expectedName);

  const readme = await readGitView(
    env,
    'u-1234--bloodshot-films',
    { owner: 'acoyfellow', name: 'bloodshot-films', view: 'blob', ref: 'HEAD', filePath: 'README.md' },
    { repoId }
  );
  assert.equal(readme.status, 200);
  assert.equal(readme.oid, 'a'.repeat(40));
  assert.equal(new TextDecoder().decode(readme.bytes), '# Bloodshot Films\n');

  const nested = await readGitView(
    env,
    'u-1234--bloodshot-films',
    { owner: 'acoyfellow', name: 'bloodshot-films', view: 'blob', ref: 'main', filePath: 'docs/guide.md' },
    { repoId }
  );
  assert.equal(nested.status, 200);
  assert.equal(new TextDecoder().decode(nested.bytes), 'Nested guide\n');

  const tree = await readGitView(
    env,
    'u-1234--bloodshot-films',
    { owner: 'acoyfellow', name: 'bloodshot-films', view: 'tree', ref: 'HEAD', filePath: '' },
    { repoId }
  );
  assert.equal(tree.status, 200);
  assert.deepEqual(
    tree.entries.map((e) => [e.view, e.name]),
    [['tree', 'docs'], ['blob', 'README.md']]
  );

  const absent = await readGitView(
    env,
    'u-1234--bloodshot-films',
    { owner: 'acoyfellow', name: 'bloodshot-films', view: 'blob', ref: 'HEAD', filePath: 'nope.md' },
    { repoId }
  );
  assert.equal(absent.status, 404);
});

test('readGitView falls back to DO workspace for HEAD/main files and ignores unknown refs', async () => {
  const env = {
    SPORE: {
      idFromName(name) {
        return name;
      },
      get() {
        return {
          async fetch(req) {
            const url = new URL(req.url);
            if (url.pathname === '/files/README.md') {
              return new Response('Workspace README\n', { status: 200 });
            }
            return new Response('Not found', { status: 404 });
          },
        };
      },
    },
  };

  const ok = await readGitView(env, 'u-1234--scratch', {
    owner: 'acoyfellow',
    name: 'scratch',
    view: 'blob',
    ref: 'HEAD',
    filePath: 'README.md',
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.oid, 'HEAD');
  assert.equal(new TextDecoder().decode(ok.bytes), 'Workspace README\n');

  const otherRef = await readGitView(env, 'u-1234--scratch', {
    owner: 'acoyfellow',
    name: 'scratch',
    view: 'blob',
    ref: 'v1.0',
    filePath: 'README.md',
  });
  assert.equal(otherRef.status, 404);
});
