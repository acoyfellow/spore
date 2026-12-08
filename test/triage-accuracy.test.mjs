import test from "node:test";
import assert from "node:assert/strict";
import { classifyIssueTriage, classifyPrTriage } from "../src/branch-swarm.mjs";

test("triage accuracy: no generic OAuth false positives, docs PRs are not security-review, real conflicts and CI failures are surfaced", () => {
  const nowMs = Date.parse("2026-12-09T00:00:00Z");

  const issue329 = classifyIssueTriage(
    {
      number: 329,
      title: "ChatGPT Web OAuth fails: Client metadata is temporarily unavailable (503)",
      body: "OAuth authorization flow returns 503 when fetching client metadata document",
      created_at: "2026-11-01T00:00:00Z",
      updated_at: "2026-12-08T00:00:00Z",
      labels: [],
      comments: 4,
    },
    {
      nowMs,
      recentMergedPrs: [
        {
          number: 426,
          title: "fix(auth): tell people what to do when a sign-in link was already used",
          mergedAt: "2026-12-08T10:51:26Z",
          refs: [],
          symbols: new Set(["signin_link_reused"]),
        },
      ],
    }
  );
  assert.equal(issue329.verdict, "security-triage");
  assert.equal(issue329.lane, "p0-bug");
  assert.equal(issue329.likelyFixedBy.length, 0);

  const docsPr = classifyPrTriage(
    {
      number: 432,
      title: "chore: add a pull request template",
      body: "Reminds contributors to review OAuth permissions and tokens",
      updated_at: "2026-12-01T00:00:00Z",
      labels: [],
      draft: false,
    },
    {
      nowMs,
      changedFiles: [{ filename: ".github/PULL_REQUEST_TEMPLATE.md", patch: "+Check OAuth token scopes" }],
    }
  );
  assert.equal(docsPr.touchesSecurity, false);
  assert.equal(docsPr.isDocsOnly, true);
  assert.equal(docsPr.verdict, "ready-for-review");
  assert.equal(docsPr.lane, "quick-win");

  const dirtyPr = classifyPrTriage(
    {
      number: 415,
      title: "feat(auth): custom scope mapper",
      updated_at: "2026-12-02T00:00:00Z",
      labels: [],
      draft: false,
    },
    {
      nowMs,
      changedFiles: [{ filename: "src/auth/scopes.ts", patch: "+export const x = 1;" }],
      mergeable: false,
      mergeableState: "dirty",
      behindBy: 42,
      failingChecks: [],
    }
  );
  assert.equal(dirtyPr.hasConflicts, true);
  assert.equal(dirtyPr.verdict, "merge-conflict");
  assert.equal(dirtyPr.lane, "stale-dirty");

  const ciFailPr = classifyPrTriage(
    {
      number: 466,
      title: "fix(metrics): record duration",
      updated_at: "2026-12-07T00:00:00Z",
      labels: [],
      draft: false,
    },
    {
      nowMs,
      changedFiles: [{ filename: "src/metrics.ts", patch: "+export const ms = 1;" }],
      mergeable: true,
      mergeableState: "clean",
      behindBy: 2,
      failingChecks: ["vitest"],
    }
  );
  assert.equal(ciFailPr.verdict, "ci-failing");
  assert.equal(ciFailPr.lane, "stale-dirty");
  assert.equal(ciFailPr.failingChecks[0], "vitest");
});
