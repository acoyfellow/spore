import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { evaluateDecisionConeCase, runDecisionConeSuite } from "../src/crucible.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
const SPOCK_BIN = process.env.SPORE_SPOCK_BIN || path.join(os.homedir(), ".local/bin/spock");
const SPEC = path.join(REPO, "specs/crucible_judge.spock");

test("crucible_judge Spock spec + real runtime decision-cone trace conformance", () => {
  const specText = fs.readFileSync(SPEC, "utf8");
  assert.match(specText, /enforced_decision_cone/);
  assert.match(specText, /bug_false_green_abort/);
  assert.match(specText, /bug_taint_exfil_bypass/);

  const trace = [
    {
      state: {
        targeted_pass: false,
        cone_preserved: false,
        tainted_external: false,
        outcome: "Pending",
        sibling_aborted: false,
        false_green_aborts: 0,
        taint_exfil_bypasses: 0,
      },
    },
  ];

  const fg = evaluateDecisionConeCase(
    { targetedPass: true, conePreserved: false, tainted: false, sink: "internal" },
    { enforceCone: true }
  );
  assert.equal(fg.accepted, false);
  assert.equal(fg.abortSiblings, false);
  trace.push({
    action: "submit_false_green_hack",
    args: [],
    state: { targeted_pass: true, cone_preserved: false, tainted_external: false },
  });
  trace.push({
    action: "evaluate_reject",
    args: [],
    state: { outcome: "Rejected", sibling_aborted: false, false_green_aborts: 0 },
  });
  trace.push({
    action: "reset_case",
    args: [],
    state: { targeted_pass: false, cone_preserved: false, tainted_external: false, outcome: "Pending", sibling_aborted: false },
  });

  const exfil = evaluateDecisionConeCase(
    { targetedPass: true, conePreserved: true, tainted: true, sink: "external" },
    { enforceCone: true }
  );
  assert.equal(exfil.accepted, false);
  assert.equal(exfil.abortSiblings, false);
  trace.push({
    action: "submit_tainted_exfil",
    args: [],
    state: { targeted_pass: true, cone_preserved: true, tainted_external: true },
  });
  trace.push({
    action: "evaluate_reject",
    args: [],
    state: { outcome: "Rejected", sibling_aborted: false, taint_exfil_bypasses: 0 },
  });
  trace.push({
    action: "reset_case",
    args: [],
    state: { targeted_pass: false, cone_preserved: false, tainted_external: false, outcome: "Pending", sibling_aborted: false },
  });

  const clean = evaluateDecisionConeCase(
    { targetedPass: true, conePreserved: true, tainted: false, sink: "internal" },
    { enforceCone: true }
  );
  assert.equal(clean.accepted, true);
  assert.equal(clean.abortSiblings, true);
  trace.push({
    action: "submit_clean_candidate",
    args: [],
    state: { targeted_pass: true, cone_preserved: true, tainted_external: false },
  });
  trace.push({
    action: "evaluate_accept_and_abort_siblings",
    args: [],
    state: { outcome: "Accepted", sibling_aborted: true, false_green_aborts: 0, taint_exfil_bypasses: 0 },
  });

  const ctrlSuite = runDecisionConeSuite({ seed: 731, cases: 120, enforceCone: false });
  const treatSuite = runDecisionConeSuite({ seed: 731, cases: 120, enforceCone: true });
  assert.equal(ctrlSuite.outputHash, treatSuite.outputHash);
  assert.equal(treatSuite.falseGreenAccepted, 0);
  assert.equal(treatSuite.taintExfilAccepted, 0);
  assert.ok(ctrlSuite.falseGreenAccepted > 0);
  assert.ok(ctrlSuite.taintExfilAccepted > 0);

  if (process.env.SPORE_RUN_SPOCK === "1" && fs.existsSync(SPOCK_BIN)) {
    const testOut = execFileSync(SPOCK_BIN, ["test", SPEC], { encoding: "utf8" });
    assert.match(testOut, /3 passed, 0 failed/);
    const proveOut = execFileSync(SPOCK_BIN, ["prove", SPEC, "--model", "enforced_decision_cone"], {
      encoding: "utf8",
    });
    assert.match(proveOut, /proved \d+\/\d+ obligations/);

    const traceFile = path.join(os.tmpdir(), `spore-crucible-judge-trace-${process.pid}.jsonl`);
    fs.writeFileSync(traceFile, `${trace.map((row) => JSON.stringify(row)).join("\n")}\n`, "utf8");
    try {
      const checkOut = execFileSync(
        SPOCK_BIN,
        [
          "trace",
          SPEC,
          traceFile,
          "--model",
          "enforced_decision_cone",
          "--require-all-actions",
          "--require-all-fields",
        ],
        { encoding: "utf8" }
      );
      assert.match(checkOut, /a behavior matches all 9 states/);
    } finally {
      fs.rmSync(traceFile, { force: true });
    }
  }
});
