import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BLOOD_PINS, evaluateBlood } from "../scripts/languages/blood.mjs";

test("BLOOD_PINS locks darwin-arm64 and linux-arm64 v0.0.26 digests", () => {
  assert.equal(BLOOD_PINS["darwin-arm64"], "24396022cdd65d8bbf61c8f4d4e3e091847107a4add767a15f679929cf5aef7b");
  assert.equal(BLOOD_PINS["linux-arm64"], "8d0df82d3051b200ef1c2b041ec62920c60455dab84893e99ebab2fb51ef47a0");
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
