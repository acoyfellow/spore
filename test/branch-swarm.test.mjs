import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {
  buildCrossLinkMap,
  classifyIssueTriage,
  classifyPrTriage,
  extractReferencedNumbers,
  filterTriageItems,
  makeBranchBoxName,
  mergeCowBaseWithOverlay,
  parseTriageRepoSlug,
  syncGitHubTriageSwarm,
} from "../src/branch-swarm.mjs";
import { renderTriageBoardHtml } from "../src/triage-page.mjs";

const SLASHES = String.fromCharCode(47, 47);
const ORIGIN = "https:" + SLASHES + "spore.customer0.dev";
const GH_WEB = "https:" + SLASHES + "github.com";

function makeMemoryR2() {
  const store = new Map();
  return {
    store,
    async get(key) {
      if (!store.has(key)) {return null;}
      const val = store.get(key);
      return {
        async text() {return val;},
        async json() {return JSON.parse(val);},
      };
    },
    async put(key, val) {
      store.set(key, typeof val === "string" ? val : new TextDecoder().decode(val));
    },
  };
}

test("parseTriageRepoSlug, makeBranchBoxName, and PR-to-Issue cross-linking work deterministically", () => {
  const parsed = parseTriageRepoSlug(`${GH_WEB}/cloudflare/mcp.git`);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.owner, "cloudflare");
  assert.equal(parsed.repo, "mcp");
  assert.equal(parsed.slug, "cloudflare/mcp");

  assert.equal(parseTriageRepoSlug("invalid").ok, false);
  assert.equal(makeBranchBoxName("mcp", "pr", 486), "mcp--pr-486");
  assert.equal(makeBranchBoxName("mcp", "issue", 465), "mcp--issue-465");

  assert.deepEqual(extractReferencedNumbers("Fixes #440 and relates to #465 (#440)"), [440, 465]);

  const { issueToPrs, prToIssues } = buildCrossLinkMap(
    [{ number: 486, title: "Fix #440 schema", body: "Closes #465" }],
    [{ number: 440 }, { number: 465 }, { number: 393 }]
  );
  assert.deepEqual(prToIssues.get(486), [440, 465]);
  assert.deepEqual(issueToPrs.get(440), [486]);
  assert.equal(issueToPrs.has(393), false);
});

test("classifyPrTriage and classifyIssueTriage score security, drafts, bugs, and linked PRs", () => {
  const nowMs = Date.parse("2026-12-08T12:00:00Z");
  const secPr = classifyPrTriage(
    {
      number: 469,
      title: "feat(auth): adopt OAuth RFC 6750 scope step-up",
      draft: false,
      updated_at: "2026-12-07T12:00:00Z",
      labels: [],
    },
    { nowMs, changedFiles: [{ filename: "src/oauth/scopes.ts", patch: "+export const ok = true;" }] }
  );
  assert.equal(secPr.verdict, "security-review");
  assert.equal(secPr.priority, "p0-critical");
  assert.equal(secPr.risk, "high");

  const draftPr = classifyPrTriage(
    { number: 483, title: "feat(tools): toolset selection", draft: true, updated_at: "2026-12-08T00:00:00Z" },
    { nowMs }
  );
  assert.equal(draftPr.verdict, "draft");

  const linkedIssue = classifyIssueTriage(
    { number: 440, title: "Schema validation fails", labels: [{ name: "bug" }], updated_at: "2026-12-06T00:00:00Z" },
    { nowMs, linkedPrs: [486] }
  );
  assert.equal(linkedIssue.verdict, "linked-pr-exists");
  assert.deepEqual(linkedIssue.linkedNumbers, [486]);

  const bugIssue = classifyIssueTriage(
    { number: 465, title: "workers_assets_upload_create fails", labels: [{ name: "bug" }], updated_at: "2026-12-07T00:00:00Z" },
    { nowMs }
  );
  assert.equal(bugIssue.verdict, "needs-repro");
  assert.equal(bugIssue.priority, "p1-bug");
});

test("mergeCowBaseWithOverlay inherits shared R2 base files and applies branch overlay cleanly", async () => {
  const r2 = makeMemoryR2();
  const baseKey = "bases/cloudflare/mcp/abc123.json";
  await r2.put(
    baseKey,
    JSON.stringify({
      version: 1,
      baseSha: "abc123",
      files: {
        "BASE_MANIFEST.json": "{\"repo\":\"cloudflare/mcp\"}\n",
        "index.html": "<h1>base</h1>",
      },
    })
  );

  const overlay = new Map([
    [".spore/cow-base.json", JSON.stringify({ baseKey })],
    ["index.html", "<h1>branch pr-486</h1>"],
    ["TRIAGE.md", "# PR 486"],
  ]);

  const merged = await mergeCowBaseWithOverlay({ SPORE_BINS: r2 }, overlay);
  assert.equal(merged.get("BASE_MANIFEST.json"), "{\"repo\":\"cloudflare/mcp\"}\n");
  assert.equal(merged.get("index.html"), "<h1>branch pr-486</h1>");
  assert.equal(merged.get("TRIAGE.md"), "# PR 486");
});

test("syncGitHubTriageSwarm caches 1 shared R2 base snapshot, spawns CoW branches for PRs + issues, and persists board", async () => {
  const r2 = makeMemoryR2();
  const seeded = new Map();

  const fakeFetch = async (url) => {
    const u = String(url);
    if (u.endsWith("/repos/cloudflare/mcp")) {
      return Response.json({ default_branch: "main", description: "MCP server", private: false, open_issues_count: 3 });
    }
    if (u.includes("/commits/main")) {
      return Response.json({ sha: "deadbeef1234567890" });
    }
    if (u.includes("/git/trees/deadbeef1234567890")) {
      return Response.json({
        tree: [
          { type: "blob", path: "README.md", sha: "111", size: 1200 },
          { type: "blob", path: "src/index.ts", sha: "222", size: 4800 },
        ],
      });
    }
    if (u.includes("/pulls?state=open")) {
      return Response.json([
        {
          number: 486,
          title: "fix(events): fix callback error (#465)",
          body: "Fixes #465",
          draft: false,
          user: { login: "mwong" },
          head: { ref: "mwong/fix", sha: "aaa111" },
          html_url: `${GH_WEB}/cloudflare/mcp/pull/486`,
          updated_at: new Date().toISOString(),
          labels: [],
        },
      ]);
    }
    if (u.includes("/pulls/486/files")) {
      return Response.json([
        { filename: "src/events.test.ts", status: "modified", additions: 8, deletions: 2, patch: "@@ -1 +1 @@\n+ok" },
      ]);
    }
    if (u.includes("/issues?state=open")) {
      return Response.json([
        {
          number: 486,
          title: "PR mirror",
          pull_request: { url: "x" },
        },
        {
          number: 465,
          title: "workers_assets_upload_create error",
          body: "Repro steps",
          user: { login: "alice" },
          html_url: `${GH_WEB}/cloudflare/mcp/issues/465`,
          updated_at: new Date().toISOString(),
          labels: [{ name: "bug" }],
          comments: 4,
        },
        {
          number: 440,
          title: "Access schema bug",
          body: "Details",
          user: { login: "bob" },
          html_url: `${GH_WEB}/cloudflare/mcp/issues/440`,
          updated_at: new Date().toISOString(),
          labels: [{ name: "bug" }],
          comments: 1,
        },
      ]);
    }
    return new Response("not found", { status: 404 });
  };

  const board = await syncGitHubTriageSwarm({
    env: { SPORE_BINS: r2 },
    repoSpec: "cloudflare/mcp",
    origin: ORIGIN,
    mode: "all",
    limit: 50,
    materializeBranches: true,
    fetchPrFilesBudget: 5,
    ownerHandle: "jcoeyman",
    visibility: "private",
    seedBranchFiles: async (box, files) => {
      seeded.set(box, files);
      return {
        doName: `u-hash-${box}`,
        ownerHandle: "jcoeyman",
        visibility: "private",
        registered: true,
        workbenchUrl: `${ORIGIN}/jcoeyman/${box}`,
      };
    },
    fetchImpl: fakeFetch,
  });

  assert.equal(board.ok, true);
  assert.equal(board.ownerHandle, "jcoeyman");
  assert.equal(board.summary.totalBranches, 3);
  assert.equal(board.summary.openPrs, 1);
  assert.equal(board.summary.openIssues, 2);
  assert.equal(board.summary.linkedIssues, 1);
  assert.equal(board.summary.materializedCount, 3);
  assert.equal(board.summary.registeredCount, 3);
  assert.equal(board.summary.cowDuplicatedBaseBytes, 0);
  assert.equal(seeded.size, 3);
  assert.ok(seeded.has("mcp--pr-486"));
  assert.ok(seeded.has("mcp--issue-465"));
  assert.equal(board.items.find((i) => i.box === "mcp--pr-486")?.workbenchUrl, `${ORIGIN}/jcoeyman/mcp--pr-486`);
  assert.ok(seeded.get("mcp--pr-486")["index.html"].includes("/jcoeyman/mcp--pr-486"));
  assert.ok(seeded.get("mcp--pr-486")[".spore/cow-base.json"].includes("bases/cloudflare/mcp/deadbeef1234567890.json"));
  assert.ok(r2.store.has("triage/cloudflare/mcp/board.json"));
  assert.ok(r2.store.has("bases/cloudflare/mcp/deadbeef1234567890.json"));

  const onlyPrs = filterTriageItems(board, { kind: "pr" });
  assert.equal(onlyPrs.total, 1);
  assert.equal(onlyPrs.items[0].number, 486);
});

test("renderTriageBoardHtml emits valid executable script and strict markup", () => {
  const html = renderTriageBoardHtml({ defaultRepo: "cloudflare/mcp" });
  assert.ok(html.includes("cloudflare/mcp"));
  const s = html.indexOf("<script>");
  const e = html.lastIndexOf("</script>");
  assert.ok(s > 0 && e > s);
  assert.doesNotThrow(() => new vm.Script(html.slice(s + 8, e)));
});
