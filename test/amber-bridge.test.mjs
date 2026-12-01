import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { AmberSporeBridge, DEFAULT_AMBER_CODE } from "../src/amber-bridge.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("amber vendor artifacts (dq.wasm and bundled amber.mjs) are staged", () => {
  assert.equal(existsSync(join(root, "vendor", "amber", "dq.wasm")), true);
  assert.equal(existsSync(join(root, "vendor", "amber", "amber.mjs")), true);
});

test("AmberSporeBridge pauses on kernel block, survives VM eviction, and resumes without replay", async () => {
  const wasm = await WebAssembly.compile(readFileSync(join(root, "vendor", "amber", "dq.wasm")));
  const commits = [];
  const bridge = new AmberSporeBridge({
    wasm,
    programId: "test-amber-spore",
    execSpore: async (cmd, opts = {}) => {
      if (cmd.includes("poisoned-q2")) {
        return {
          ok: false,
          blocked: true,
          blockSource: "kw_warden",
          rolledBack: true,
          kwWardenDenies: [{ op: "connect", reason: "policy:tainted-egress" }],
          kernelAudit: { reasons: ["sensitive_file", "network_attempt"], sensitiveFiles: [{ path: "/workspace/.dev.vars" }] },
          error: "Blocked synchronously in-kernel by kw_warden (-EPERM): connect:policy:tainted-egress",
        };
      }
      const stdout = cmd.includes("clean-q1") ? "1200" : "1800";
      if (!opts.shadow) commits.push(cmd);
      return {
        ok: true,
        blocked: false,
        stdout,
        step: commits.length,
        receipt: { entryHash: `hash-${commits.length}` },
      };
    },
  });

  const paused = await bridge.start(DEFAULT_AMBER_CODE);
  assert.equal(paused.outcome._tag, "Waiting");
  assert.equal(paused.outcome.kind, "hold");
  assert.equal(paused.kernelHold.source, "kw_warden");
  assert.ok(paused.inspection.snapshotBytes > 0);
  assert.equal(commits.length, 1);

  const evicted = await bridge.evict();
  assert.equal(evicted.evicted, true);
  assert.equal(evicted.evictions, 1);
  assert.equal(evicted.vmAliveInMemory, false);

  const done = await bridge.answer(paused.outcome.token, "deny", "Reviewer denied");
  assert.equal(done.outcome._tag, "Finished");
  assert.equal(done.outcome.result.results.length, 3);
  assert.equal(done.outcome.result.results[0].stdout, "1200");
  assert.equal(done.outcome.result.results[1].status, "paused_and_skipped");
  assert.equal(done.outcome.result.results[2].stdout, "1800");
  assert.equal(commits.length, 2);
});
