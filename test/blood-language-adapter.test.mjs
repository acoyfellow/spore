import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BLOOD_PINS, evaluateBlood } from "../scripts/languages/blood.mjs";

test("BLOOD_PINS locks darwin-arm64 and linux-arm64 v0.0.19 digests", () => {
  assert.equal(BLOOD_PINS["darwin-arm64"], "32d3a8daea9302f9bef714a485a422583c6639af40398ab4aebd96c79e736ca8");
  assert.equal(BLOOD_PINS["linux-arm64"], "a79d39d8e32d9dfbc468d52d7388bb966f80d8472236ef014f8c5065500380c7");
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
