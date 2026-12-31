import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BLOOD_PINS, evaluateBlood } from "../scripts/languages/blood.mjs";

test("BLOOD_PINS locks darwin-arm64 and linux-arm64 v0.0.28 digests", () => {
  assert.equal(BLOOD_PINS["darwin-arm64"], "b08e3888f5d24aa9f7974c3585361fc6866b51a3793bbb1fc89dbab342969eef");
  assert.equal(BLOOD_PINS["linux-arm64"], "352096ddb14ad462c8464e39ce1c2222098fda6a1f8b16ab679fafea10199853");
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
      () => evaluateBlood("examples/blood/main.blood", { dir: fakeDir, action: "check", target: BLOOD_PINS[`${process.platform}-${process.arch}`] ? `${process.platform}-${process.arch}` : "linux-arm64" }),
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
