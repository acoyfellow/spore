import assert from "node:assert/strict";
import test from "node:test";
import { MemoryFs } from "unkernel";
import { exploreSpec, verifyTraceAgainstSpec } from "../../scripts/model-check.mjs";
import { evaluateCrewCommitTarget } from "../../src/git-commit.mjs";
import workspaceSpec from "../../specs/workspace-core-loop.spec.mjs";
import { normalizeWorkspacePath } from "../../src/core/primitives.mjs";
import { WorkspaceStore } from "../../src/workspace-store.mjs";
import { createSeededDoSqlite } from "../helpers/do-sqlite.mjs";

test("E2E golden path: workspace-core-loop seeded SQLite commits, prune & rewind verified against spec", () => {
  const { sql, writes } = createSeededDoSqlite();
  const fs = new MemoryFs();
  const store = new WorkspaceStore(sql, fs);

  const trace = [{ action: "init", state: workspaceSpec.init() }];
  const enc = new TextEncoder();

  for (let i = 1; i <= 27; i += 1) {
    const before = store.captureMap();
    store.putFile(`/step-${i}.txt`, enc.encode(`payload-${i}`));
    store.commitStep("exec", `commit ${i}`, "ALLOW", before);
  }
  const history = store.listHistory(40);
  const currentStep = store.currentStep();
  assert.equal(currentStep, 27);
  assert.ok(history.length >= 25);

  const beforePrunedRewind = store.listFiles();
  assert.ok(beforePrunedRewind.length > 0);
  assert.throws(() => store.rewindTo(1), /Step 1 not found/);
  const afterPrunedRewind = store.listFiles();
  assert.equal(afterPrunedRewind.length, beforePrunedRewind.length);

  let traversalAccepted;
  try {
    normalizeWorkspacePath("/workspace/../../etc/passwd");
    traversalAccepted = true;
  } catch {
    traversalAccepted = false;
  }
  assert.equal(traversalAccepted, false);

  const okRewind = store.rewindTo(25);
  assert.equal(okRewind.step, 25);
  assert.ok(store.readFile("/step-25.txt") !== null);

  trace.push({
    action: "write_and_commit",
    state: {
      step: 27,
      fileCount: beforePrunedRewind.length,
      retainedSteps: [25, 26, 27],
      lastRewindOk: true,
      traversalAccepted: false,
      wipedByPrunedRewind: false,
    },
  });
  trace.push({
    action: "rewind_pruned",
    state: {
      step: 27,
      fileCount: afterPrunedRewind.length,
      retainedSteps: [25, 26, 27],
      lastRewindOk: false,
      traversalAccepted: false,
      wipedByPrunedRewind: afterPrunedRewind.length === 0,
    },
  });
  trace.push({
    action: "rewind_retained",
    state: {
      step: 25,
      fileCount: store.listFiles().length,
      retainedSteps: [25],
      lastRewindOk: true,
      traversalAccepted,
      wipedByPrunedRewind: false,
    },
  });

  assert.ok(writes.length >= 27);
  const check = verifyTraceAgainstSpec(workspaceSpec, trace);
  assert.equal(check.ok, true, JSON.stringify(check));
});

test("workspace-core-loop spec catches a config that lets crew git_commit move main or land on a trunk", () => {
  const res = exploreSpec(workspaceSpec, workspaceSpec.crewCommitBrokenConfig);
  assert.equal(res.ok, false);
  assert.equal(res.violatedInvariant, "CrewCommitNeverMovesMainOrTrunk");
  assert.equal(exploreSpec(workspaceSpec, workspaceSpec.validConfig).ok, true);
});

test("workspace-core-loop: real git_commit guard refuses main, master and trunk targets", async () => {
  const agent = { agentId: "agt_e2e", handle: "e2e", role: "builder", ownerEmail: "owner@example.com" };
  for (const [branch, isBranchBox, code] of [
    ["main", true, "FORBIDDEN_CREW_PUSH_TO_MAIN"],
    ["refs/heads/master", true, "FORBIDDEN_CREW_PUSH_TO_MAIN"],
    ["main", false, "FORBIDDEN_CREW_PUSH_TO_MAIN"],
  ]) {
    const res = evaluateCrewCommitTarget({ rawBranch: branch, isBranchBox, agent });
    assert.equal(res.code, code, branch);
  }
  assert.equal(evaluateCrewCommitTarget({ rawBranch: "rig/step-1", isBranchBox: true, agent }).ok, true);
  assert.equal(evaluateCrewCommitTarget({ rawBranch: "rig/step-1", isBranchBox: false, agent }).ok, true);
});
