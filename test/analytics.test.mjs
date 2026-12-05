import test from "node:test";
import assert from "node:assert/strict";
import { ANALYTICS_DATASET, ANALYTICS_SCHEMA, recordSporeEvent } from "../src/analytics.mjs";

test("recordSporeEvent writes structured Analytics Engine data points and no-ops safely when unbound", () => {
  assert.equal(recordSporeEvent(null, { event: "lab_run" }), false);
  const recorded = [];
  const env = {
    ANALYTICS: {
      writeDataPoint(dp) {
        recorded.push(dp);
      },
    },
  };
  const ok = recordSporeEvent(env, {
    event: "gui_evolve",
    target: "gui:invaders",
    outcome: "ok",
    actor: "admin",
    detail: "spore-c-synth",
    durationMs: 63,
    bytes: 53_248,
    count: 2,
  });
  assert.equal(ok, true);
  assert.equal(ANALYTICS_DATASET, "spore_events");
  assert.equal(ANALYTICS_SCHEMA.binding, "ANALYTICS");
  assert.equal(recorded.length, 1);
  assert.deepEqual(recorded[0].indexes, ["gui_evolve"]);
  assert.deepEqual(recorded[0].blobs, ["gui_evolve", "gui:invaders", "ok", "admin", "spore-c-synth"]);
  assert.deepEqual(recorded[0].doubles, [63, 53_248, 2]);
});
