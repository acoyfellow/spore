import test from "node:test";
import assert from "node:assert/strict";
import { typecheckWorkspaceWithTscRs } from "../src/vite-bridge.mjs";
import { runBranchCheckGate } from "../src/branch-merge.mjs";

test("env.TSRS service binding catches real type errors, preserves .d.ts, and fails branch-merge gate", async () => {
  let capturedUrl = "";
  let capturedPayload = null;
  const env = {
    TSRS: {
      async fetch(req) {
        capturedUrl = req.url;
        capturedPayload = await req.json();
        return Response.json({
          ok: false,
          exitCode: 2,
          diagnostics: [
            { code: 2322, line: 1, file: "/p/app.ts", text: "Type 'string' is not assignable to type 'number'." },
          ],
          ms: 4,
        });
      },
    },
  };
  const files = {
    "env.d.ts": "declare const GLOBAL_FLAG: boolean;\n",
    "app.ts": "const n: number = 'bad';\n",
    "comp.tsx": "export const view = () => null;\n",
  };
  const tc = await typecheckWorkspaceWithTscRs({ env, files });
  assert.equal(capturedUrl, "https://tsrs.internal/check");
  assert.deepEqual(Object.keys(capturedPayload.files).sort(), ["app.ts", "comp.tsx", "env.d.ts"]);
  assert.equal(tc.ok, false);
  assert.equal(tc.engine, "tsrs-service-binding");
  assert.equal(tc.serviceBinding, true);
  assert.equal(tc.checkedFiles, 3);
  assert.equal(tc.ms, 4);
  assert.deepEqual(tc.diagnostics, [
    { code: 2322, line: 1, file: "app.ts", text: "Type 'string' is not assignable to type 'number'." },
  ]);

  const gate = await runBranchCheckGate({
    branchBox: "feat-ts-err",
    baseBox: "main",
    fileMap: files,
    typecheckResult: tc,
  });
  assert.equal(gate.passed, false);
  const tsCheck = gate.checks.find((c) => c.id === "tsc-rs");
  assert.ok(tsCheck);
  assert.equal(tsCheck.ok, false);
  assert.equal(tsCheck.label, "TypeScript check (tsrs-service-binding)");
  assert.equal(tsCheck.detail, "FAIL (1 type diagnostics)");
});

test("typecheckWorkspaceWithTscRs skips when only .d.ts files exist and falls back to tsrs.customer0.dev/check", async () => {
  const skipped = await typecheckWorkspaceWithTscRs({
    files: { "only.d.ts": "declare const X: number;\n" },
  });
  assert.equal(skipped.ok, true);
  assert.equal(skipped.skipped, true);

  let calledUrl = "";
  const pub = await typecheckWorkspaceWithTscRs({
    files: { "index.ts": "export const x: number = 1;\n" },
    fetchImpl: async (url) => {
      calledUrl = String(url);
      return Response.json({ ok: true, exitCode: 0, diagnostics: [], ms: 2 });
    },
  });
  assert.equal(calledUrl, "https://tsrs.customer0.dev/check");
  assert.equal(pub.ok, true);
  assert.equal(pub.engine, "tsc-rs-worker");
  assert.equal(pub.serviceBinding, false);
  assert.equal(pub.checkedFiles, 1);
  assert.equal(pub.ms, 2);
});
