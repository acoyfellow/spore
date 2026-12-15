import assert from "node:assert/strict";
import test from "node:test";
import { VEKLET_BENCH_KERNELS, runSpeculativeConstrainedVekletDecode } from "../src/veklet.mjs";

test("runSpeculativeConstrainedVekletDecode rewinds on semantic violation and completes via forced close", async () => {
  const spec = VEKLET_BENCH_KERNELS.find((k) => k.id === "max_i32");
  let callCount = 0;
  const res = await runSpeculativeConstrainedVekletDecode({
    spec,
    maxBursts: 6,
    burstFn: async (prefix) => {
      callCount += 1;
      if (callCount === 1) {
        return {
          evalCount: 4,
          promptEvalCount: 80,
          logprobs: [
            { token: "ret", logprob: -0.1, top_logprobs: [{ token: "ret", logprob: -0.1 }] },
            { token: " ", logprob: -0.1, top_logprobs: [{ token: " ", logprob: -0.1 }] },
            {
              token: "ghost",
              logprob: -0.05,
              top_logprobs: [
                { token: "ghost", logprob: -0.05 },
                { token: "a", logprob: -0.4 },
              ],
            },
            { token: " + 1", logprob: -0.1, top_logprobs: [{ token: " + 1", logprob: -0.1 }] },
          ],
        };
      }
      assert.ok(prefix.endsWith("ret a"));
      return {
        evalCount: 6,
        promptEvalCount: 83,
        logprobs: [
          { token: " >", logprob: -0.1, top_logprobs: [{ token: " >", logprob: -0.1 }] },
          { token: " b", logprob: -0.1, top_logprobs: [{ token: " b", logprob: -0.1 }] },
          { token: " ?", logprob: -0.1, top_logprobs: [{ token: " ?", logprob: -0.1 }] },
          { token: " a", logprob: -0.1, top_logprobs: [{ token: " a", logprob: -0.1 }] },
          { token: " :", logprob: -0.1, top_logprobs: [{ token: " :", logprob: -0.1 }] },
          { token: " b\n", logprob: -0.1, top_logprobs: [{ token: " b\n", logprob: -0.1 }] },
        ],
      };
    },
  });
  assert.equal(res.ok, true);
  assert.equal(callCount, 2);
  assert.equal(res.metrics.maskedSteps, 1);
  assert.ok(res.metrics.forcedTokens > 0);
  assert.match(res.source, /ret a > b \? a : b/);
});
