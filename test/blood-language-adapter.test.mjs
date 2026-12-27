import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BLOOD_PINS, evaluateBlood } from "../scripts/languages/blood.mjs";

test("BLOOD_PINS locks darwin-arm64 and linux-arm64 v0.0.25 digests", () => {
  assert.equal(BLOOD_PINS["darwin-arm64"], "50913458f1b8177e8a094bb49efec55f5c7d13c6fedd06feef828207a2eba1c6");
  assert.equal(BLOOD_PINS["linux-arm64"], "aaa7315603a5396171a94babf95bfb3b499df3a542764e7154ce1366ef841580");
});

test("evaluateBlood refuses missing BLOOD_DIR", () => {
  assert.throws(
    () => evaluateBlood("examples/blood/main.blood", { dir: "", action: "check" }),
    /Set BLOOD_DIR/,
  );
});

test("evaluateBlood refuses tampered blood binary digest", () => {
  const fakeDir = mkdtempSync(join(tmpdir(), "blood-fake-"));
  try {
    writeFileSync(join(fakeDir, "blood"), "#!/bin/sh\necho fake\n");
    assert.throws(
      () => evaluateBlood("examples/blood/main.blood", { dir: fakeDir, action: "check" }),
      /Unexpected blood digest/,
    );
  } finally {
    rmSync(fakeDir, { recursive: true, force: true });
  }
});

test("evaluateBlood validates action and repeat bounds", () => {
  assert.throws(
    () => evaluateBlood("examples/blood/main.blood", { dir: "/tmp", action: "eval" }),
    /Invalid action/,
  );
  assert.throws(
    () => evaluateBlood("examples/blood/main.blood", { dir: "/tmp", action: "bench", repeat: 99 }),
    /Invalid action/,
  );
});
