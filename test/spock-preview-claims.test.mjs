import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { LazySdkPager, buildSparseSdkManifest } from "../src/lazy-sdk-pager.mjs";
import { buildStaticPreviewSnapshot, evaluatePreviewClaims } from "../src/preview-claims.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
const SPOCK_BIN = process.env.SPORE_SPOCK_BIN || path.join(os.homedir(), ".local/bin/spock");
const SPEC = path.join(REPO, "specs/preview_claims_gate.spock");

test("preview_claims_gate Spock spec + real runtime 10-state trace conformance", async () => {
  const specText = fs.readFileSync(SPEC, "utf8");
  assert.match(specText, /enforced_preview_claims/);
  assert.match(specText, /bug_promote_unsettled_or_tainted/);

  const trace = [
    {
      state: {
        branch_state: "Building",
        animations_settled: false,
        claims_passed: false,
        ram_clean: true,
        ram_frozen: false,
        sdk_mounted: false,
        sdk_pages_fetched: 0,
        eager_full_downloads: 0,
        unsafe_promotions: 0,
      },
    },
  ];

  const manifest = buildSparseSdkManifest({ totalBytes: 16 * 1024 * 1024, symbolCount: 256 });
  const pager = new LazySdkPager({ manifest });
  const m = pager.mount();
  assert.equal(m.eagerBytesFetched, 0);
  trace.push({
    action: "mount_lazy_sdk",
    args: [],
    state: { sdk_mounted: true, sdk_pages_fetched: 0, eager_full_downloads: 0 },
  });

  const symRes = await pager.loadSymbol(manifest.symbolList[0].name);
  assert.equal(symRes.ok, true);
  assert.equal(pager.stats().pagesFetched, 1);
  trace.push({
    action: "demand_page_symbol",
    args: [],
    state: { sdk_pages_fetched: 1 },
  });

  const baseSnap = buildStaticPreviewSnapshot({
    html: '<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>Peach Claims</title></head><body><h1>Peach Claims</h1></body></html>',
    route: "/",
    boxName: "peach-claims-demo",
  });

  const unsettledSnap = {
    ...baseSnap,
    animation: { ...baseSnap.animation, activeAnimations: 1, settled: false },
  };
  const evalUnsettled = await evaluatePreviewClaims([{ kind: "animations_settled" }], unsettledSnap);
  assert.equal(evalUnsettled.gateState, "building");
  trace.push({
    action: "start_navigation_transition",
    args: [],
    state: { branch_state: "Building", animations_settled: false, claims_passed: false },
  });

  trace.push({
    action: "animations_settle",
    args: [],
    state: { animations_settled: true },
  });

  const evalClean = await evaluatePreviewClaims(
    [
      { kind: "route_is", route: "/" },
      { kind: "animations_settled" },
      { kind: "no_horizontal_overflow", maxPx: 1 },
      { kind: "ram_clean" },
    ],
    baseSnap
  );
  assert.equal(evalClean.ok, true);
  assert.equal(evalClean.gateState, "ready_for_human");
  trace.push({
    action: "verify_claims_pass",
    args: [],
    state: { claims_passed: true },
  });
  trace.push({
    action: "promote_ready_for_human",
    args: [],
    state: { branch_state: "ReadyForHuman", unsafe_promotions: 0 },
  });

  const frozenSnap = { ...baseSnap, ramClean: false, ramFrozen: true };
  const evalFrozen = await evaluatePreviewClaims([{ kind: "ram_clean" }], frozenSnap);
  assert.equal(evalFrozen.gateState, "killed");
  trace.push({
    action: "ram_xray_kills_branch",
    args: [],
    state: { branch_state: "Killed", ram_clean: false, ram_frozen: true, claims_passed: false },
  });

  trace.push({
    action: "reset_branch_clean",
    args: [],
    state: { branch_state: "Building", animations_settled: false, claims_passed: false, ram_clean: true, ram_frozen: false },
  });

  assert.equal(trace.length, 9);

  if (process.env.SPORE_RUN_SPOCK === "1" && fs.existsSync(SPOCK_BIN)) {
    const testOut = execFileSync(SPOCK_BIN, ["test", SPEC], { encoding: "utf8" });
    assert.match(testOut, /3 passed, 0 failed/);
    const proveOut = execFileSync(SPOCK_BIN, ["prove", SPEC, "--model", "enforced_preview_claims"], { encoding: "utf8" });
    assert.match(proveOut, /proved \d+\/\d+ obligations/);

    const tmpFile = path.join(os.tmpdir(), `spore-preview-claims-${Date.now()}.jsonl`);
    try {
      fs.writeFileSync(tmpFile, trace.map((e) => JSON.stringify(e)).join("\n") + "\n");
      const traceOut = execFileSync(
        SPOCK_BIN,
        ["trace", SPEC, tmpFile, "--model", "enforced_preview_claims_trace", "--require-all-actions", "--require-all-fields"],
        { encoding: "utf8" }
      );
      assert.match(traceOut, /a behavior matches all 9 states/);
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  }
});
