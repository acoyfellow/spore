import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildPtyEnv, clampPtyDimensions, parsePtyControlMessage } from "../src/doors/ws-pty.mjs";

describe("Live DO PTY WebSocket helpers (/ws/pty)", () => {
  it("clamps cols and rows safely within bounds", () => {
    assert.deepEqual(clampPtyDimensions(undefined, undefined), { cols: 80, rows: 24 });
    assert.deepEqual(clampPtyDimensions(5, 2), { cols: 20, rows: 6 });
    assert.deepEqual(clampPtyDimensions(999, 999), { cols: 300, rows: 120 });
    assert.deepEqual(clampPtyDimensions("106", "47"), { cols: 106, rows: 47 });
  });

  it("parses resize, input, allowed signals, and ping frames cleanly", () => {
    assert.deepEqual(parsePtyControlMessage('{"type":"resize","cols":120,"rows":40}'), {
      type: "resize",
      cols: 120,
      rows: 40,
    });
    assert.deepEqual(parsePtyControlMessage(String.raw`{"type":"input","data":"ls\r"}`), {
      type: "input",
      data: "ls\r",
    });
    assert.deepEqual(parsePtyControlMessage('{"type":"signal","signal":"SIGINT"}'), {
      type: "signal",
      signal: "INT",
    });
    assert.equal(parsePtyControlMessage('{"type":"signal","signal":"BOGUS"}'), null);
    assert.deepEqual(parsePtyControlMessage('{"type":"ping"}'), { type: "ping" });
    assert.equal(parsePtyControlMessage("not json"), null);
  });

  it("builds compact prompt on mobile cols and standard prompt on desktop cols", () => {
    const mobile = buildPtyEnv({ box: "my-box", cols: 48, pathEnv: "/opt/spore:/bin" });
    assert.equal(mobile.PS1, "$ ");
    assert.equal(mobile.TERM, "xterm-256color");

    const desktop = buildPtyEnv({ box: "my-box", cols: 106, pathEnv: "/opt/spore:/bin" });
    assert.equal(desktop.PS1, String.raw`spore@my-box:\w$ `);
  });
});

it("buildPtyEnv configures nano, shrc, and /tmp history", () => {
  const env = buildPtyEnv({ box: "pqc-check", cols: 80, pathEnv: "/opt/bin:/opt/spore:/bin" });
  assert.equal(env.EDITOR, "nano");
  assert.equal(env.VISUAL, "nano");
  assert.equal(env.ENV, "/opt/bin/spore-shrc");
  assert.equal(env.HISTFILE, "/tmp/.ash_history");
  assert.equal(env.PS1, String.raw`spore@pqc-check:\w$ `);
});
