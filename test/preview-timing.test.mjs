import assert from "node:assert/strict";
import test from "node:test";
import { createPreviewTiming, formatPreviewTiming } from "../src/preview-timing.mjs";

test("preview stages add up and only safe entries reach the header", () => {
  let at = 10;
  const timing = createPreviewTiming(() => at);
  at = 15;
  timing.mark("files");
  at = 40;
  timing.mark("build");
  at = 42;
  timing.mark("files");
  assert.equal(formatPreviewTiming("worker", timing.stages), ",worker-files;dur=7,worker-build;dur=25");
  assert.equal(formatPreviewTiming("object", { "a\r\nb": 1, run: "1", wait: 2 }), ",object-wait;dur=2");
  assert.equal(formatPreviewTiming("object", null), "");
});
