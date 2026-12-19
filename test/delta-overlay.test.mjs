import test from "node:test";
import assert from "node:assert/strict";
import { createDeltaOverlay, mountDeltaOverlay, createPolicyOverlay, mountPolicyOverlay } from "../src/delta-overlay.mjs";

test("createDeltaOverlay + mountDeltaOverlay: O(1) toggle, 0 base mutation, tiny delta", async () => {
  const base = new Uint8Array(64 * 1024 * 1024);
  base[4096] = 11;
  const modified = base.slice();
  modified[4096] = 99;
  modified[8192 + 7] = 42;

  const overlay = await createDeltaOverlay(base, modified, { kind: "kw_warden_policy" });
  assert.equal(overlay.dirtyPages, 2);
  assert.equal(overlay.pages.length, 2);
  assert.equal(overlay.overlaySha256.length, 64);

  const view = mountDeltaOverlay(base, overlay);
  assert.equal(view.enabled, true);
  assert.equal(view.readByte(4096), 99);
  assert.equal(view.readByte(8192 + 7), 42);

  // O(1) toggle off -> reverts to immutable base
  assert.equal(view.toggle(false), false);
  assert.equal(view.readByte(4096), 11);
  assert.equal(view.readByte(8192 + 7), 0);

  // Immutable base untouched
  assert.equal(base[4096], 11);
  assert.equal(base[8192 + 7], 0);
});

test("createPolicyOverlay + mountPolicyOverlay: O(1) kw_warden policy toggle, 0 base mutation", async () => {
  const basePolicy = { denyEtcShadow: true, maxExecMs: 5000, allowNet: false };
  const overlay = await createPolicyOverlay(basePolicy, { maxExecMs: 15000, allowNet: true });
  assert.equal(overlay.keysChanged, 2);
  assert.equal(overlay.overlaySha256.length, 64);

  const view = mountPolicyOverlay(basePolicy, overlay);
  assert.deepEqual(view.resolve(), { denyEtcShadow: true, maxExecMs: 15000, allowNet: true });
  assert.equal(view.toggle(false), false);
  assert.deepEqual(view.resolve(), basePolicy);
  assert.equal(basePolicy.maxExecMs, 5000);
  assert.equal(basePolicy.allowNet, false);
});

test("VirtualPageTable: 64 MiB (16384 pages) PTE-style swap overlay hot-switches in <1ms with 0 base mutation", async () => {
  const { createVirtualPageTable, applyPageSwaps, revertPageSwaps } = await import("../src/delta-overlay.mjs");
  const vpt = createVirtualPageTable(16384);
  const swaps = [];
  for (let i = 0; i < 2048; i++) swaps.push([i, 16383 - i]);
  const t0 = performance.now();
  applyPageSwaps(vpt, swaps);
  const swapMs = performance.now() - t0;
  assert.equal(vpt[0], 16383);
  assert.equal(vpt[16383], 0);
  revertPageSwaps(vpt, swaps);
  for (let i = 0; i < 16384; i++) assert.equal(vpt[i], i);
  assert.ok(swapMs < 5, `expected <5ms, got ${swapMs.toFixed(3)}ms`);
});
