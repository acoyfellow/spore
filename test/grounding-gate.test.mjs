import test from "node:test";
import assert from "node:assert/strict";
import { buildGplCounterfactualPair, verifyGroundingClaims } from "../src/grounding-gate.mjs";

const enc = new TextEncoder();

test("Claim-Before-Act Grounding Gate (arXiv:2612.04357v1)", async (t) => {
  await t.test("catches stale, premature, and lingering contradictions deterministically", async () => {
    const workspaceMap = new Map([
      ["/config.json", { path: "/config.json", kind: "file", mode: 0o644, data: enc.encode('{"port":8080}') }],
    ]);
    const res = await verifyGroundingClaims(
      [
        { kind: "file_contains", path: "/config.json", text: '"port":9090', expected: true },
        { kind: "last_exit_code", expected: 0 },
        { kind: "last_stderr_empty", expected: true },
        { kind: "semguard_passed", expected: true },
      ],
      {
        workspaceMap,
        lastExec: { exitCode: 1, stdout: "", stderr: "ERROR: missing TLS_CERT" },
        lastSemguard: { passed: false, violations: [{ rule: "env-chokepoint" }] },
      }
    );
    assert.equal(res.grounded, false);
    assert.equal(res.contradictionCount, 4);
    assert.deepEqual(
      res.contradictions.map((c) => c.counterfactualClass),
      ["stale", "premature", "lingering", "premature"]
    );
  });

  await t.test("passes when all file, exit, stdout, stderr, and semguard claims match live state", async () => {
    const bytes = enc.encode('{"port":9090}');
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const workspaceMap = new Map([
      ["/config.json", { path: "/config.json", kind: "file", mode: 0o644, data: bytes }],
    ]);
    const res = await verifyGroundingClaims(
      [
        { kind: "file_exists", path: "/config.json", expected: true },
        { kind: "file_contains", path: "/config.json", text: '"port":9090', expected: true },
        { kind: "file_sha256", path: "/config.json", sha256: hex },
        { kind: "last_exit_code", expected: 0 },
        { kind: "last_stdout_contains", text: "BUILD_OK", expected: true },
        { kind: "last_stderr_empty", expected: true },
        { kind: "semguard_passed", expected: true },
      ],
      {
        workspaceMap,
        lastExec: { exitCode: 0, stdout: "BUILD_OK\n", stderr: "" },
        lastSemguard: { passed: true, violations: [] },
      }
    );
    assert.equal(res.grounded, true);
    assert.equal(res.contradictionCount, 0);
    assert.equal(res.checkedCount, 7);
  });

  await t.test("exports GPL DPO counterfactual pairs cleanly", () => {
    const pair = buildGplCounterfactualPair({
      goal: "Update port",
      cmd: "echo ok",
      observation: { exitCode: 1 },
      rejectedClaims: [{ kind: "last_exit_code", expected: 0 }],
      chosenClaims: [{ kind: "last_exit_code", expected: 1 }],
      contradictions: [{ kind: "last_exit_code", counterfactualClass: "premature", claimed: "0", actual: "1" }],
    });
    assert.equal(pair.format, "gpl-dpo-pair-v1");
    assert.equal(pair.paper, "arXiv:2612.04357v1");
    assert.equal(pair.chosen.grounded, true);
    assert.equal(pair.rejected.grounded, false);
  });
});
