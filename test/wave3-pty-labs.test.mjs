import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { appendPtyReplay, sanitizePtySession } from "../src/doors/ws-pty.mjs";
import {
  ALT_SKIN_HANDLER,
  BRICKED_SKIN_HANDLER,
  DEFAULT_SKIN_HANDLER,
  TIMETRAVEL_STEPS,
  TUI_DASHBOARD_SCRIPT,
  TUI_NOTES_SEED,
  validateSkinHtml,
} from "../src/wave3-pty-labs.mjs";

describe("Wave 3 Live PTY Labs primitives", () => {
  it("sanitizes shared PTY session names and bounds replay ring buffers", () => {
    assert.equal(sanitizePtySession("shared-room_1"), "shared-room_1");
    assert.equal(sanitizePtySession("../evil room!"), "..evilroom");
    assert.equal(sanitizePtySession("   "), null);

    const ring = { chunks: [], bytes: 0 };
    appendPtyReplay(ring, new Uint8Array([1, 2, 3, 4]), 10);
    appendPtyReplay(ring, new Uint8Array([5, 6, 7, 8]), 10);
    assert.equal(ring.bytes, 8);
    appendPtyReplay(ring, new Uint8Array([9, 10, 11, 12]), 10);
    assert.ok(ring.bytes <= 10);
    assert.equal(ring.chunks.length, 2);
  });

  it("defines 3 deterministic time-travel recording steps and TUI seeds", () => {
    assert.equal(TIMETRAVEL_STEPS.length, 3);
    assert.deepEqual(
      TIMETRAVEL_STEPS.map((s) => s.step),
      [1, 2, 3]
    );
    assert.match(TUI_NOTES_SEED, /BusyBox vi/);
    assert.match(TUI_DASHBOARD_SCRIPT, /SPORE LIVE ANSI TUI/);
    assert.match(DEFAULT_SKIN_HANDLER, /<!doctype html>/);
    assert.match(ALT_SKIN_HANDLER, /Live Ocean Skin/);
    assert.match(BRICKED_SKIN_HANDLER, /exit 2/);
  });

  it("validates healthy skin HTML and flags bricked handler output for auto-rewind", () => {
    const ok = validateSkinHtml({
      exitCode: 0,
      stdout: "<!doctype html><html><body><main><h1>Hello</h1></main></body></html>",
      stderr: "",
    });
    assert.equal(ok.ok, true);

    const badExit = validateSkinHtml({ exitCode: 2, stdout: "", stderr: "unexpected EOF" });
    assert.equal(badExit.ok, false);
    assert.match(badExit.reason, /unexpected EOF/);

    const badHtml = validateSkinHtml({ exitCode: 0, stdout: "plain text no markup", stderr: "" });
    assert.equal(badHtml.ok, false);

    const fatalMarker = validateSkinHtml({
      exitCode: 0,
      stdout: "<!doctype html><main>FATAL_HANDLER_CRASH</main>",
      stderr: "",
    });
    assert.equal(fatalMarker.ok, false);
  });
});
