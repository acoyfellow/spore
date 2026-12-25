import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BLOOD_PINS, evaluateBlood } from "../scripts/languages/blood.mjs";

test("BLOOD_PINS locks darwin-arm64 and linux-arm64 v0.0.23 digests", () => {
  assert.equal(BLOOD_PINS["darwin-arm64"], "afa1d66753c45e036ff0764befcddab2395ea34f7819cd72b9e70ff7fcab03e3");
  assert.equal(BLOOD_PINS["linux-arm64"], "58787b4af1d1a2a8b778aaa78e596a35dfcaf8ba29c133a1e56e534521871297");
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
