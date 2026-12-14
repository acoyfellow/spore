import assert from "node:assert/strict";
import test from "node:test";
import { LazySdkPager, buildSparseSdkManifest } from "../src/lazy-sdk-pager.mjs";
import {
  buildStaticPreviewSnapshot,
  evaluatePreviewClaims,
  injectPreviewClaimsBridge,
} from "../src/preview-claims.mjs";
import { buildPeachClaimsSeedFiles } from "../src/spores/peach-claims-seed-files.mjs";

test("preview-claims: bridge injection is idempotent and gates building -> ready_for_human -> killed", async () => {
  const seedFiles = buildPeachClaimsSeedFiles();
  const injectedOnce = injectPreviewClaimsBridge(seedFiles["index.html"], { boxName: "peach-claims-demo" });
  const injectedTwice = injectPreviewClaimsBridge(injectedOnce, { boxName: "peach-claims-demo" });
  assert.equal(injectedOnce, injectedTwice);
  assert.match(injectedOnce, /data-spore-preview-claims="1"/);
  assert.match(injectedOnce, /__SPORE_PREVIEW_AGENT__/);

  const snap = buildStaticPreviewSnapshot({
    html: seedFiles["index.html"],
    route: "/",
    boxName: "peach-claims-demo",
  });
  const claims = [
    { kind: "route_is", route: "/" },
    { kind: "animations_settled" },
    { kind: "no_horizontal_overflow", maxPx: 1 },
    { kind: "min_touch_target", minPx: 24 },
    { kind: "text_present", text: "Peach Claims" },
    { kind: "zero_console_errors" },
    { kind: "zero_duplicate_fetches" },
    { kind: "ram_clean" },
  ];

  const passRes = await evaluatePreviewClaims(claims, snap);
  assert.equal(passRes.ok, true);
  assert.equal(passRes.gateState, "ready_for_human");
  assert.equal(passRes.passed, claims.length);

  const unsettledRes = await evaluatePreviewClaims(claims, {
    ...snap,
    animation: { ...snap.animation, activeAnimations: 2, settled: false },
  });
  assert.equal(unsettledRes.ok, false);
  assert.equal(unsettledRes.gateState, "building");

  const frozenRes = await evaluatePreviewClaims(claims, {
    ...snap,
    ramClean: false,
    ramFrozen: true,
  });
  assert.equal(frozenRes.ok, false);
  assert.equal(frozenRes.gateState, "killed");
});

test("lazy-sdk-pager: 16 MiB SDK mounts with 0 eager bytes and demand-pages exact 4 KB chunks with LRU cache", async () => {
  const manifest = buildSparseSdkManifest({
    sdkName: "spore-mobile-uikit-sysroot-v1",
    totalBytes: 16 * 1024 * 1024,
    symbolCount: 256,
  });
  const pager = new LazySdkPager({ manifest, maxCachePages: 16 });
  const mounted = pager.mount();
  assert.equal(mounted.ok, true);
  assert.equal(mounted.eagerBytesFetched, 0);
  assert.equal(pager.stats().bytesFetched, 0);

  const first = await pager.loadSymbol(manifest.symbolList[0].name);
  assert.equal(first.ok, true);
  assert.equal(first.fromCache, false);
  assert.equal(first.byteLength, 4096);

  const second = await pager.loadSymbol(manifest.symbolList[0].name);
  assert.equal(second.ok, true);
  assert.equal(second.fromCache, true);
  assert.equal(second.sha256, first.sha256);

  const unknown = await pager.loadSymbol("DoesNotExist.fn_999");
  assert.equal(unknown.ok, false);

  const stats = pager.stats();
  assert.equal(stats.pagesFetched, 1);
  assert.equal(stats.bytesFetched, 4096);
  assert.equal(stats.cacheHits, 1);
  assert.equal(stats.cacheMisses, 1);
  assert.ok(stats.savingsRatio > 0.999);
});
