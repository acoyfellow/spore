import test from "node:test";
import assert from "node:assert/strict";
import { buildParentRepoSporeFiles, classifyIssueTriage } from "../src/branch-swarm.mjs";
import { BoxRegistryStore, getParentBoxNameFromRecord, isCowBranchRecord } from "../src/box-registry.mjs";

test("CoW child branches nest under parent Spore in BoxRegistryStore and detect likely-fixed issues", async () => {
  const store = new BoxRegistryStore(null);
  const identity = { authenticated: true, user: { sub: "u1", email: "dev@example.com", name: "Dev" } };
  await store.createBox({ name: "mcp", image: "mcp", visibility: "private", labTags: ["repo:cloudflare/mcp"], identity });
  await store.createBox({ name: "mcp--pr-486", image: "mcp", visibility: "private", labTags: ["cow:branch", "parent:mcp"], identity });
  await store.createBox({ name: "mcp--issue-226", image: "mcp", visibility: "private", labTags: ["cow:branch", "parent:mcp"], identity });

  assert.equal(isCowBranchRecord({ name: "mcp--pr-486", labTags: ["cow:branch", "parent:mcp"] }), true);
  assert.equal(getParentBoxNameFromRecord({ name: "mcp--pr-486", labTags: ["cow:branch", "parent:mcp"] }), "mcp");

  const topLevel = store.listForUser(identity);
  assert.equal(topLevel.length, 1);
  assert.equal(topLevel[0].name, "mcp");
  assert.equal(topLevel[0].branchCount, 2);

  const allWithBranches = store.listForUser(identity, { includeBranches: true });
  assert.equal(allWithBranches.length, 3);

  const issueRes = classifyIssueTriage(
    {
      number: 226,
      title: "Identity probes retry 429s",
      body: "Direct credentials retry 429",
      created_at: "2026-09-20T00:00:00Z",
      updated_at: "2026-09-24T00:00:00Z",
      labels: [],
      comments: 1,
    },
    {
      recentMergedPrs: [
        {
          number: 325,
          title: "fix(auth): don't retry rate-limited identity probes",
          mergedAt: "2026-10-22T10:58:52Z",
          refs: [226],
        },
      ],
    }
  );
  assert.equal(issueRes.verdict, "likely-fixed");
  assert.equal(issueRes.lane, "quick-win");
  assert.equal(issueRes.likelyFixedBy[0].pr, 325);

  const parentFiles = buildParentRepoSporeFiles({
    owner: "cloudflare",
    repo: "mcp",
    baseSha: "abc123def456",
    baseKey: "bases/cloudflare/mcp/abc123def456.json",
    board: { baseFileCount: 2483, summary: { totalBranches: 2, openPrs: 1, openIssues: 1, lanes: { "quick-win": 1 } }, items: [] },
    ownerHandle: "acoyfellow",
  });
  assert.equal(typeof parentFiles["README.md"], "string");
  assert.equal(typeof parentFiles["index.html"], "string");
  assert.equal(JSON.parse(parentFiles[".spore/github-origin.json"]).slug, "cloudflare/mcp");
});
