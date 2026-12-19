import test from "node:test";
import assert from "node:assert/strict";
import { createDeltaOverlay, mountDeltaOverlay } from "../src/delta-overlay.mjs";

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
