import assert from "node:assert/strict";
import test from "node:test";
import { exploreSpec } from "../../scripts/model-check.mjs";
import { spec } from "../../specs/preview-claims-lazy-sdk.spec.mjs";
import { LazySdkPager, buildSparseSdkManifest } from "../../src/lazy-sdk-pager.mjs";
import {
  buildStaticPreviewSnapshot,
  evaluatePreviewClaims,
  injectPreviewClaimsBridge,
} from "../../src/preview-claims.mjs";
import { buildPeachClaimsSeedFiles } from "../../src/spores/peach-claims-seed-files.mjs";

test("golden-e2e [preview-claims-lazy-sdk]: formal spec, settled claims gate, RAM freeze kill & 4KB demand paging", async () => {
  const valid = exploreSpec(spec, spec.validConfig);
  assert.equal(valid.ok, true);
  const broken = exploreSpec(spec, spec.brokenConfig);
  assert.equal(broken.ok, false);
  assert.equal(broken.violatedInvariant, spec.expectedBrokenInvariant);

  const files = buildPeachClaimsSeedFiles();
  const html = injectPreviewClaimsBridge(files["index.html"], { boxName: "peach-claims-demo" });
  assert.match(html, /data-spore-preview-claims="1"/);

  const snap = buildStaticPreviewSnapshot({ html, route: "/", boxName: "peach-claims-demo" });
  const claims = [
    { kind: "route_is", route: "/" },
    { kind: "animations_settled" },
    { kind: "no_horizontal_overflow", maxPx: 1 },
    { kind: "min_touch_target", minPx: 24 },
    { kind: "text_present", text: "Peach Claims" },
    { kind: "zero_console_errors" },
    { kind: "ram_clean" },
  ];

  const ready = await evaluatePreviewClaims(claims, snap);
  assert.equal(ready.ok, true);
  assert.equal(ready.gateState, "ready_for_human");

  const blocked = await evaluatePreviewClaims(claims, {
    ...snap,
    animation: { ...snap.animation, activeAnimations: 1, settled: false },
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.gateState, "building");

  const killed = await evaluatePreviewClaims(claims, { ...snap, ramClean: false, ramFrozen: true });
  assert.equal(killed.ok, false);
  assert.equal(killed.gateState, "killed");

  const manifest = buildSparseSdkManifest({ totalBytes: 16 * 1024 * 1024, symbolCount: 256 });
  const pager = new LazySdkPager({ manifest });
  const mounted = pager.mount();
  assert.equal(mounted.eagerBytesFetched, 0);
  for (let i = 0; i < 4; i++) {
    const res = await pager.loadSymbol(manifest.symbolList[i].name);
    assert.equal(res.ok, true);
    assert.equal(res.fromCache, false);
  }
  const warm = await pager.loadSymbol(manifest.symbolList[0].name);
  assert.equal(warm.fromCache, true);
  assert.ok(pager.stats().savingsRatio > 0.99);
});
