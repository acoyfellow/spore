import assert from "node:assert/strict";
import test from "node:test";
import { LlmFs } from "../src/llm-fs.mjs";
import {
  VEKLET_BENCH_KERNELS,
  buildCapabilityConstraint,
  buildForcedFunctionHeader,
  buildKernelTestHarnessC,
  compileVekletToC99,
  filterCandidateTokens,
  parseVeklet,
  runConstrainedVekletDecode,
  runVekletLab,
  synthesizeSkeletonWithHoles,
  typecheckVeklet,
  validateConstrainedToolOutput,
} from "../src/veklet.mjs";

const ENC = new TextEncoder();
const DEC = new TextDecoder();

test("all 10 VEKLET_BENCH_KERNELS parse, typecheck, and compile to bounds-checked C99", () => {
  assert.equal(VEKLET_BENCH_KERNELS.length, 10);
  for (const kernel of VEKLET_BENCH_KERNELS) {
    const compiled = compileVekletToC99(kernel.referenceVeklet);
    assert.equal(compiled.ok, true, `Kernel ${kernel.id} failed: ${compiled.error || compiled.code}`);
    assert.match(compiled.cSource, /vk_div/);
    assert.match(compiled.cSource, /vk_get/);
    assert.match(compiled.cSource, new RegExp(`\\b${kernel.name}\\(`));
    const harness = buildKernelTestHarnessC(kernel, compiled.cSource);
    assert.match(harness, /VEKLET_RESULT/);
  }
});

test("typecheckVeklet rejects undefined symbols, missing array length bounds, and missing return", () => {
  const undef = compileVekletToC99("fn f(a:i32) -> i32 {\n  ret ghost_var + a\n}\n");
  assert.equal(undef.ok, false);
  assert.equal(undef.code, "TYPE_ERROR");

  const noBounds = compileVekletToC99("fn f(a:i32[]) -> i32 {\n  ret a[0]\n}\n");
  assert.equal(noBounds.ok, false);
  assert.equal(noBounds.code, "MISSING_BOUNDS_PARAM");

  const noRet = compileVekletToC99("fn f(a:i32) -> i32 {\n  x = a + 1\n}\n");
  assert.equal(noRet.ok, false);
  assert.equal(noRet.code, "MISSING_RETURN");

  const parsed = parseVeklet("fn f(a:i32) -> i32 {\n  ret a[0]\n}\n");
  assert.equal(parsed.ok, true);
  const badIdx = typecheckVeklet(parsed.ast);
  assert.equal(badIdx.ok, false);
});

test("constrained decoder forces deterministic header/closer with 0 LLM calls and masks hallucinated symbols", async () => {
  const spec = VEKLET_BENCH_KERNELS.find((k) => k.id === "max_i32");
  assert.equal(buildForcedFunctionHeader(spec), "fn max_i32(a:i32, b:i32) -> i32 {\n  ");

  const scriptedSteps = [
    [
      { token: "return", logprob: -0.1 },
      { token: "int", logprob: -0.2 },
      { token: "ret", logprob: -0.4 },
    ],
    [
      { token: " abu", logprob: -0.05 },
      { token: " arith", logprob: -0.2 },
      { token: " a", logprob: -0.5 },
    ],
    [
      { token: ";", logprob: -0.1 },
      { token: " >", logprob: -0.2 },
    ],
    [
      { token: " foo", logprob: -0.1 },
      { token: " b", logprob: -0.3 },
    ],
    [{ token: " ?", logprob: -0.1 }],
    [{ token: " a", logprob: -0.1 }],
    [{ token: " :", logprob: -0.1 }],
    [{ token: " b", logprob: -0.1 }],
    [{ token: "\n", logprob: -0.05 }],
  ];
  let idx = 0;
  const decoded = await runConstrainedVekletDecode({
    spec,
    maxSteps: 20,
    stepFn: async () => ({ topLogprobs: scriptedSteps[idx++] || [{ token: "\n", logprob: -0.1 }] }),
  });

  assert.equal(decoded.ok, true, decoded.compiled?.error);
  assert.match(decoded.source, /fn max_i32\(a:i32, b:i32\) -> i32 \{/);
  assert.match(decoded.source, /ret a > b \? a : b/);
  assert.ok(decoded.metrics.forcedTokens > 0);
  assert.ok(decoded.metrics.forcedTokenRatio > 0.4);
  assert.ok(decoded.metrics.maskedSteps >= 3);
  assert.ok(decoded.metrics.rejectedCandidates >= 4);
  assert.ok(decoded.metrics.avgValidProbShare > 0 && decoded.metrics.avgValidProbShare < 1);
});

test("filterCandidateTokens rejects non-Veklet syntax and premature close", () => {
  const spec = VEKLET_BENCH_KERNELS.find((k) => k.id === "max_i32");
  const state = {
    spec,
    prefix: buildForcedFunctionHeader(spec) + "ret ",
  };
  const res = filterCandidateTokens(state, [
    { token: "```", logprob: -0.05 },
    { token: "}", logprob: -0.1 },
    { token: "nonexistent", logprob: -0.2 },
    { token: "a", logprob: -0.8 },
  ]);
  assert.equal(res.chosen?.token, "a");
  assert.equal(res.masked, true);
  assert.equal(res.rejected.length, 3);
});

test("synthesizeSkeletonWithHoles emits deterministic skeleton and validates decision holes", () => {
  const spec = VEKLET_BENCH_KERNELS.find((k) => k.id === "clamp_i32");
  const skeleton = [
    "fn clamp_i32(x:i32, lo:i32, hi:i32) -> i32 {",
    "  a = {{HOLE:low_guard:i32}}",
    "  r = {{HOLE:high_guard:i32}}",
    "  ret r",
    "}",
    "",
  ].join("\n");

  const okRes = synthesizeSkeletonWithHoles({
    skeleton,
    spec,
    holeValues: {
      low_guard: "x < lo ? lo : x",
      high_guard: "a > hi ? hi : a",
    },
  });
  assert.equal(okRes.ok, true);
  assert.ok(okRes.metrics.forcedTokenRatio > 0.5);

  const badRes = synthesizeSkeletonWithHoles({
    skeleton,
    spec,
    holeValues: {
      low_guard: "missing_symbol",
      high_guard: "a > hi ? hi : a",
    },
  });
  assert.equal(badRes.ok, false);
  assert.equal(badRes.code, "TYPE_ERROR");
});

test("Imprint + IFC capability constraint masks forbidden sinks when tainted and rejects unknown paths in LlmFs", async () => {
  let tainted = false;
  let nextResponse = JSON.stringify({ action: "read_file", path: "src/veklet.mjs", symbol: "parseVeklet" });
  const fs = new LlmFs({
    boxName: "veklet-cap-box",
    isTainted: () => tainted,
    getImprintContext: () => ({
      files: ["src/veklet.mjs", "README.md"],
      symbols: ["parseVeklet", "compileVekletToC99"],
      sealHash: "abc123",
    }),
    responder: async () => nextResponse,
  });

  const policyRaw = DEC.decode(fs.open("/policy.json").read(0, 8192));
  const policy = JSON.parse(policyRaw);
  assert.equal(policy.tainted, false);
  assert.ok(policy.allowedActions.includes("net_egress"));
  assert.deepEqual(policy.allowedPaths, ["README.md", "src/veklet.mjs"]);

  const runConstrained = async (prompt) => {
    const h = fs.open("/constrained", { read: false, write: true, truncate: true });
    h.write(0, ENC.encode(prompt));
    await h.close();
    const out = DEC.decode(fs.open("/constrained.reply").read(0, 8192));
    return JSON.parse(out);
  };

  const allowed = await runConstrained("inspect parser");
  assert.equal(allowed.ok, true);
  assert.equal(allowed.masked, false);
  assert.equal(allowed.action, "read_file");

  nextResponse = JSON.stringify({ action: "read_file", path: "src/does-not-exist.mjs" });
  const badPath = await runConstrained("hallucinate path");
  assert.equal(badPath.ok, false);
  assert.equal(badPath.masked, true);
  assert.equal(badPath.code, "PATH_NOT_IN_IMPRINT");

  tainted = true;
  nextResponse = JSON.stringify({ action: "net_egress", path: "src/veklet.mjs" });
  const taintedBlocked = await runConstrained("exfil after reading secret");
  assert.equal(taintedBlocked.ok, false);
  assert.equal(taintedBlocked.masked, true);
  assert.equal(taintedBlocked.code, "CAPABILITY_MASKED_TAINT");

  const directConstraint = buildCapabilityConstraint({ files: ["a.mjs"], symbols: ["fnA"], tainted: true });
  assert.equal(validateConstrainedToolOutput({ action: "git_push" }, directConstraint).code, "CAPABILITY_MASKED_TAINT");
  assert.equal(validateConstrainedToolOutput({ action: "read_file", path: "a.mjs", symbol: "fnB" }, directConstraint).code, "SYMBOL_NOT_IN_IMPRINT");
});

test("runVekletLab executes compile-only and DO-backed tcc runs fail-closed", async () => {
  const compileOnly = await runVekletLab({ kernelId: "gcd_i32", action: "compile-only" });
  assert.equal(compileOnly.ok, true);
  assert.equal(compileOnly.executedInDo, false);

  const mockEnv = {
    SPORE: {
      idFromName: (name) => name,
      get: () => ({
        fetch: async (req) => {
          const u = new URL(req.url);
          if (u.pathname.startsWith("/files/vk_") && u.pathname.endsWith(".c")) {
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }
          if (u.pathname === "/exec") {
            return Response.json({ ok: true, exitCode: 0, stdout: "VEKLET_RESULT 4/4\n", stderr: "" });
          }
          return new Response("not found", { status: 404 });
        },
      }),
    },
  };
  const doRun = await runVekletLab({ env: mockEnv, kernelId: "clamp_i32" });
  assert.equal(doRun.ok, true);
  assert.equal(doRun.executedInDo, true);
  assert.equal(doRun.semanticPass, true);
  assert.equal(doRun.passed, 4);
});
