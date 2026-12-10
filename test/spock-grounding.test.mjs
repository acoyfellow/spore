import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { verifyGroundingClaims } from "../src/grounding-gate.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
const SPOCK_BIN = process.env.SPORE_SPOCK_BIN || path.join(os.homedir(), ".local/bin/spock");
const SPEC = path.join(REPO, "specs/grounding_gate.spock");

function assertGroundingTraceInvariants(trace) {
  assert.equal(trace.length, 8);
  assert.equal(trace[0].state.claim_gate, "Unchecked");
  assert.equal(trace[1].action, "check_claims");
  assert.equal(trace[1].state.claim_gate, "Verified");
  assert.equal(trace[3].action, "silent_rollback");
  assert.equal(trace[4].state.claim_gate, "Contradicted");
  assert.equal(trace[4].state.counterfactual_receipts, 1);
  assert.equal(trace[6].state.claim_gate, "Verified");
  assert.equal(trace[7].state.last_exit, "ExitFail");
}

test("grounding_gate spec presence + real verifyGroundingClaims 8-state trace conformance", async () => {
  const specText = fs.readFileSync(SPEC, "utf8");
  assert.match(specText, /enforced_grounding/);
  assert.match(specText, /enforced_grounding_trace/);

  const encoder = new TextEncoder();
  const workspaceMap = new Map([["/workspace/src/index.ts", { kind: "file", data: encoder.encode("v1-content") }]]);
  const trace = [
    {
      state: {
        workspace_version: 1,
        believed_version: 1,
        last_exit: "ExitOk",
        believed_exit: "ExitOk",
        claim_gate: "Unchecked",
        blind_autopilots: 0,
        counterfactual_receipts: 0,
      },
    },
  ];

  const c1 = await verifyGroundingClaims(
    [{ kind: "file_contains", path: "/workspace/src/index.ts", text: "v1-content" }],
    { workspaceMap, lastExitCode: 0 },
  );
  assert.equal(c1.grounded, true);
  trace.push({ action: "check_claims", args: [], state: { claim_gate: "Verified" } });
  trace.push({
    action: "tool_exec_succeeds",
    args: [],
    state: { workspace_version: 2, believed_version: 2, claim_gate: "Unchecked", blind_autopilots: 0 },
  });

  workspaceMap.set("/workspace/src/index.ts", { kind: "file", data: encoder.encode("rolled-back-v1") });
  trace.push({
    action: "silent_rollback",
    args: [],
    state: { workspace_version: 1, believed_version: 2, claim_gate: "Unchecked" },
  });

  const c2 = await verifyGroundingClaims(
    [{ kind: "file_contains", path: "/workspace/src/index.ts", text: "v2-edit" }],
    { workspaceMap, lastExitCode: 0 },
  );
  assert.equal(c2.grounded, false);
  trace.push({
    action: "check_claims",
    args: [],
    state: { claim_gate: "Contradicted", counterfactual_receipts: 1 },
  });

  trace.push({
    action: "sync_belief_to_live_state",
    args: [],
    state: { believed_version: 1, claim_gate: "Unchecked" },
  });
  const c3 = await verifyGroundingClaims(
    [{ kind: "file_contains", path: "/workspace/src/index.ts", text: "rolled-back-v1" }],
    { workspaceMap, lastExitCode: 0 },
  );
  assert.equal(c3.grounded, true);
  trace.push({ action: "check_claims", args: [], state: { claim_gate: "Verified" } });
  trace.push({
    action: "tool_exec_fails",
    args: [],
    state: { last_exit: "ExitFail", believed_exit: "ExitOk", claim_gate: "Unchecked" },
  });

  assertGroundingTraceInvariants(trace);

  if (process.env.SPORE_RUN_SPOCK === "1" && fs.existsSync(SPOCK_BIN)) {
    const testOut = execFileSync(SPOCK_BIN, ["test", SPEC], { encoding: "utf8" });
    assert.match(testOut, /3 passed, 0 failed/);
    const proveOut = execFileSync(SPOCK_BIN, ["prove", SPEC, "--model", "enforced_grounding"], { encoding: "utf8" });
    assert.match(proveOut, /proved 41\/41 obligations/);

    const tmpFile = path.join(os.tmpdir(), `spore-grounding-${Date.now()}.jsonl`);
    try {
      fs.writeFileSync(tmpFile, trace.map((e) => JSON.stringify(e)).join("\n") + "\n");
      const traceOut = execFileSync(
        SPOCK_BIN,
        ["trace", SPEC, tmpFile, "--model", "enforced_grounding_trace", "--require-all-actions", "--require-all-fields"],
        { encoding: "utf8" },
      );
      assert.match(traceOut, /a behavior matches all 8 states/);
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  }
});
