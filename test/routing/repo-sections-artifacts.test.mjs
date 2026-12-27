import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRepoSectionData } from '../../src/spores/repo-sections.mjs';
import { resolveArtifactsRepoName } from '../../src/artifacts-git.mjs';

test('loadRepoSectionData resolves commits, commit detail, and compare from Cloudflare Artifacts', async () => {
  const repoId = 'repo-leasehold-99';
  const expectedName = await resolveArtifactsRepoName({ boxName: 'u-1234--leasehold', repoId });
  const c1 = '1'.repeat(40);
  const c2 = '2'.repeat(40);
  const t1 = 'a'.repeat(40);
  const t2 = 'b'.repeat(40);
  const b1 = 'c'.repeat(40);
  const b2 = 'd'.repeat(40);

  const commits = [
    { hash: c2, treeHash: t2, parents: [c1], author: { name: 'Jordan', email: 'acoyfellow@customer0.dev' }, message: 'Add policy lease' },
    { hash: c1, treeHash: t1, parents: [], author: { name: 'Jordan', email: 'acoyfellow@customer0.dev' }, message: 'Initial commit' },
  ];
  const trees = {
    [t1]: [{ name: 'README.md', type: 'blob', hash: b1 }],
    [t2]: [{ name: 'README.md', type: 'blob', hash: b2 }],
  };
  const blobs = {
    [b1]: new TextEncoder().encode('# v1\n'),
    [b2]: new TextEncoder().encode('# v2\n'),
  };

  const env = {
    ARTIFACTS: {
      async get(name) {
        if (name !== expectedName) {throw new Error('NOT_FOUND');}
        return {
          async info() { return { defaultBranch: 'main' }; },
          async log({ ref, limit = 30 }) {
            if (ref === 'main' || ref === c2) {return commits.slice(0, limit);}
            if (ref === c1) {return [commits[1]];}
            return [];
          },
          async readTree(hash) { return trees[hash] || []; },
          async readBlob(hash) { return new Response(blobs[hash]); },
        };
      },
      async create() { throw new Error('unexpected'); },
    },
  };

  const list = await loadRepoSectionData({
    env,
    box: 'u-1234--leasehold',
    repoId,
    route: { kind: 'commits', owner: 'acoyfellow', name: 'leasehold', ref: 'HEAD' },
  });
  assert.equal(list.status, 200);
  assert.equal(list.data.commits.length, 2);
  assert.equal(list.data.commits[0].sha, c2);

  const detail = await loadRepoSectionData({
    env,
    box: 'u-1234--leasehold',
    repoId,
    route: { kind: 'commit', owner: 'acoyfellow', name: 'leasehold', sha: c2.slice(0, 7) },
  });
  assert.equal(detail.status, 200);
  assert.equal(detail.data.commit.sha, c2);
  assert.equal(detail.data.commit.changed.length, 1);
  assert.equal(detail.data.commit.changed[0].path, 'README.md');

  const cmp = await loadRepoSectionData({
    env,
    box: 'u-1234--leasehold',
    repoId,
    route: { kind: 'compare', owner: 'acoyfellow', name: 'leasehold', base: c1, head: 'main' },
  });
  assert.equal(cmp.status, 200);
  assert.equal(cmp.data.commits.length, 1);
  assert.equal(cmp.data.changed[0].path, 'README.md');
});
