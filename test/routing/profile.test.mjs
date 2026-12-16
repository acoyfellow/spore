import { test } from 'node:test';
import assert from 'node:assert/strict';
import { profilePath, profileQuery } from '../../src/spores/canonical-route.mjs';

test('81 profile query combinations preserve search and use canonical defaults',()=>{
  for (const tab of ['overview','repositories','starred']) {
    for (const sort of ['updated','stars','name']) {
      for (const visibilityFilter of ['all','private','public']) {
        for (const query of ['', 'C++ & 雪', 'a/b #1']) {
          const view = {tab,sort,visibilityFilter,query};
          const url = new URL(profilePath('leo',view),'https://example.org');
          assert.deepEqual(profileQuery(url.search),view);
        }
      }
    }
  }
  assert.equal(profilePath('leo',profileQuery('?tab=unknown&visibility=admin&sort=x')), '/leo');
});
