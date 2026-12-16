import test from "node:test";
import assert from "node:assert/strict";
import { parseRepoSection, repoSectionPath } from "../../shared/canonical-route.mjs";
import { loadRepoSectionData } from "../../src/spores/repo-sections.mjs";

test("parseRepoSection and repoSectionPath round-trip all Package 6 & 7 routes", () => {
  const cases = [
    ["/acoyfellow/spore/commits", "", { kind: "commits", owner: "acoyfellow", name: "spore", ref: "HEAD" }],
    ["/acoyfellow/spore/commits/feat%2Fssr", "", { kind: "commits", owner: "acoyfellow", name: "spore", ref: "feat/ssr" }],
    ["/acoyfellow/spore/commit/deadbeef", "", { kind: "commit", owner: "acoyfellow", name: "spore", sha: "deadbeef" }],
    ["/acoyfellow/spore/compare/main...feat%2Fssr", "", { kind: "compare", owner: "acoyfellow", name: "spore", base: "main", head: "feat/ssr" }],
    ["/acoyfellow/spore/pulls", "", { kind: "pulls", owner: "acoyfellow", name: "spore" }],
    ["/acoyfellow/spore/pulls/new", "", { kind: "pull_new", owner: "acoyfellow", name: "spore" }],
    ["/acoyfellow/spore/pulls/42", "", { kind: "pull", owner: "acoyfellow", name: "spore", id: "42", tab: "overview" }],
    ["/acoyfellow/spore/pulls/42/checks", "", { kind: "pull", owner: "acoyfellow", name: "spore", id: "42", tab: "checks" }],
    ["/acoyfellow/spore/issues", "", { kind: "issues", owner: "acoyfellow", name: "spore" }],
    ["/acoyfellow/spore/issues/7", "", { kind: "issue", owner: "acoyfellow", name: "spore", id: "7" }],
    ["/acoyfellow/spore/releases", "", { kind: "releases", owner: "acoyfellow", name: "spore" }],
    ["/acoyfellow/spore/releases/v1.0.0", "", { kind: "release", owner: "acoyfellow", name: "spore", tag: "v1.0.0" }],
    ["/acoyfellow/spore/snapshots", "", { kind: "snapshots", owner: "acoyfellow", name: "spore", id: null }],
    ["/acoyfellow/spore/runs/run-1", "", { kind: "runs", owner: "acoyfellow", name: "spore", id: "run-1" }],
    ["/acoyfellow/spore/traces", "", { kind: "traces", owner: "acoyfellow", name: "spore", id: null }],
    ["/acoyfellow/spore/replay/run-1", "?step=3", { kind: "replay", owner: "acoyfellow", name: "spore", id: "run-1", step: 3 }],
    ["/acoyfellow/spore/proofs/abc123", "", { kind: "proofs", owner: "acoyfellow", name: "spore", id: "abc123" }],
  ];
  for (const [pathname, search, expected] of cases) {
    const parsed = parseRepoSection(pathname, search);
    assert.deepEqual(parsed, expected, pathname + search);
    assert.equal(repoSectionPath(parsed), pathname + search);
  }
  assert.equal(parseRepoSection("/api/spore/commits"), null);
  assert.equal(parseRepoSection("/acoyfellow/spore/pulls/42/unknown"), null);
  assert.equal(parseRepoSection("/acoyfellow/spore/unknown"), null);
});

test("loadRepoSectionData is strictly read-only and never executes or restores on GET", async () => {
  const calls = [];
  const env = {
    SPORE: {
      idFromName: (n) => n,
      get: () => ({
        fetch: async (req) => {
          const u = new URL(req.url);
          calls.push(`${req.method} ${u.pathname}${u.search}`);
          assert.equal(req.method, "GET");
          if (u.pathname === "/_trace-history") {
            return Response.json({ ok: true, traces: [{ id: "t1", run_id:"t1", cmd: "echo 1" }, { id: "t2", run_id:"t1", cmd: "echo 2" }] });
          }
          if (u.pathname === "/snapshot/list") {
            return Response.json({ ok: true, generations: [{ generation: 0, memorySha256: "abc" }] });
          }
          return Response.json({ ok: true, items: [] });
        },
      }),
    },
  };

  const replayRes = await loadRepoSectionData({
    env,
    box: "spore",
    route: parseRepoSection("/acoyfellow/spore/replay/t1", "?step=1"),
  });
  assert.equal(replayRes.status, 200);
  assert.equal(replayRes.data.stepIndex, 1);

  const snapRes = await loadRepoSectionData({
    env,
    box: "spore",
    route: parseRepoSection("/acoyfellow/spore/snapshots"),
  });
  assert.equal(snapRes.status, 200);
  assert.equal(snapRes.data.snapshots.length, 1);
  assert.equal(snapRes.data.snapshots[0].id,"0");
  for (const path of ["runs/nope","traces/nope","replay/nope","snapshots/1","replay/t1?step=2"]) {
    const [part,query] = path.split("?");
    const route = parseRepoSection(`/leo/demo/${part}`,query);
    assert.equal((await loadRepoSectionData({env,box:"demo",route})).status,404,path);
  }
  assert.ok(calls.every((c) => c.startsWith("GET ") && !c.includes("restore") && !c.includes("exec")));
});
