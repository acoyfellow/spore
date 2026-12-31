import test from "node:test";
import assert from "node:assert/strict";
import { extractPtyUiOsc } from "../site/src/pty-osc.ts";

test("extractPtyUiOsc parses edit and preview sequences across split chunks without leaking OSC bytes", () => {
  const events = [];
  const p1 = extractPtyUiOsc("before\u001b]7337;edit;{\"path\":\"index.", "", (ev) => events.push(ev));
  assert.equal(p1.clean, "before");
  assert.equal(events.length, 0);

  const p2 = extractPtyUiOsc("html\",\"line\":42}\u0007after\u001b]7337;preview;{}\u0007!", p1.tail, (ev) => events.push(ev));
  assert.equal(p2.clean, "after!");
  assert.equal(p2.tail, "");
  assert.deepEqual(events, [
    { action: "edit", path: "index.html", line: 42 },
    { action: "preview", path: undefined, line: undefined },
  ]);
});
