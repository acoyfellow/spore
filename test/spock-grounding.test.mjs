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
const SPOCK_BIN = path.join(os.homedir(), ".local/bin/spock");
const SPEC = path.join(REPO, "specs/grounding_gate.spock");

test("spock test + spock prove + real verifyGroundingClaims trace conformance", async () => {
  const testOut = execFileSync(SPOCK_BIN, ["test", SPEC], { encoding: "utf8" });
  assert.ok(testOut.includes("3 passed, 0 failed"));

  const proveOut = execFileSync(SPOCK_BIN, ["prove", SPEC, "--model", "enforced_grounding"], { encoding: "utf8" });
  assert.ok(proveOut.includes("proved 41/41 obligations"));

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
  trace.push({ action: "check_claims", args: [], state: { claim_gate: "Verified" } });
  trace.push({
    action: "tool_exec_fails",
    args: [],
    state: { last_exit: "ExitFail", believed_exit: "ExitOk", claim_gate: "Unchecked" },
  });

  const tmpFile = path.join(os.tmpdir(), `spore-grounding-${Date.now()}.jsonl`);
  try {
    fs.writeFileSync(tmpFile, trace.map((e) => JSON.stringify(e)).join("\n") + "\n");
    const traceOut = execFileSync(
      SPOCK_BIN,
      ["trace", SPEC, tmpFile, "--model", "enforced_grounding_trace", "--require-all-actions", "--require-all-fields"],
      { encoding: "utf8" },
    );
    assert.ok(traceOut.includes("a behavior matches all 8 states"));
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
});
