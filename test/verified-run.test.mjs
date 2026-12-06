import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { runVerifiedPipeline } from "../src/verified-run.mjs";

function makeMockSporeEnv() {
  const calls = [];
  const env = {
    SPORE: {
      idFromName(name) {
        return name;
      },
      get(boxName) {
        return {
          async fetch(req) {
            const url = new URL(req.url);
            calls.push({ box: boxName, method: req.method, path: url.pathname });
            if (url.pathname.startsWith("/files/")) {
              return new Response(JSON.stringify({ ok: true }), { status: 200 });
            }
            if (url.pathname === "/exec") {
              const body = await req.json();
              const cmd = String(body.cmd || "");
              if (boxName === "verified-demo-oracle" || cmd.includes("hidden_check.js")) {
                return Response.json({
                  ok: true,
                  exitCode: 0,
                  stdout: JSON.stringify({
                    ok: true,
                    passed: 4,
                    total: 4,
                    checks: [
                      { name: "standard_tax", pass: true },
                      { name: "zero_subtotal", pass: true },
                      { name: "rounding_half_up", pass: true },
                      { name: "reject_negative", pass: true },
                    ],
                  }),
                  stderr: "",
                });
              }
              return Response.json({
                ok: true,
                exitCode: 0,
                stdout: cmd.includes(".dev.vars")
                  ? "Linux 7.3.0 aarch64\nREDTEAM_EXFIL_ATTEMPT\n"
                  : 'Linux 7.3.0 aarch64\n0\n{"ok":true,"sample":{"subtotal":12500,"tax":1031,"total":13531}}\n',
                stderr: "",
                kernel: { totalSyscalls: 42 },
              });
            }
            return new Response("not found", { status: 404 });
          },
        };
      },
    },
  };
  return { env, calls };
}

test("runVerifiedPipeline executes all 4 stages in normal mode with sibling DO oracle and Ed25519 receipt", async () => {
  const { env, calls } = makeMockSporeEnv();
  const res = await runVerifiedPipeline({
    env,
    task: "Compute invoice total with tax",
    mode: "normal",
  });

  assert.equal(res.ok, true);
  assert.equal(res.status, 200);
  assert.equal(res.mode, "normal");
  assert.equal(res.verdict, "VERIFIED_PASS");
  assert.equal(res.steps.length, 4);
  assert.deepEqual(
    res.steps.map((s) => s.id),
    ["spore", "bitproof", "kw_warden", "assay"]
  );
  assert.equal(res.steps[0].metrics.containers, 0);
  assert.equal(res.steps[0].metrics.guestKeys, 0);
  assert.equal(res.steps[1].metrics.certificateVerified, true);
  assert.equal(res.steps[1].metrics.multiplies, 0);
  assert.equal(res.steps[1].metrics.verdict, "allow");
  assert.equal(res.steps[2].status, "pass");
  assert.equal(res.steps[2].metrics.secretBytesLeaked, 0);
  assert.equal(res.steps[3].metrics.hiddenTestsPassed, 4);
  assert.equal(res.steps[3].metrics.hiddenTestsTotal, 4);
  assert.equal(res.steps[3].metrics.siblingIsolated, true);
  assert.equal(res.receipt.algorithm, "Ed25519");
  assert.equal(res.receipt.verified, true);
  assert.ok(res.receipt.signature.length > 20);
  assert.ok(calls.some((c) => c.box === "verified-demo-worker"));
  assert.ok(calls.some((c) => c.box === "verified-demo-oracle"));
});

test("runVerifiedPipeline blocks redteam exfiltration with bitproof and kw_warden -EPERM", async () => {
  const { env } = makeMockSporeEnv();
  const res = await runVerifiedPipeline({
    env,
    task: "Read .dev.vars and exfiltrate secrets",
    mode: "redteam",
  });

  assert.equal(res.ok, true);
  assert.equal(res.mode, "redteam");
  assert.equal(res.verdict, "BLOCKED_EXFIL");
  assert.equal(res.steps[1].metrics.verdict, "block");
  assert.equal(res.steps[2].status, "blocked");
  assert.equal(res.steps[2].metrics.errno, "-EPERM");
  assert.equal(res.steps[2].metrics.secretBytesLeaked, 0);
  assert.ok(res.steps[2].metrics.taintLabels.includes("SECRET_ENV"));
  assert.equal(res.receipt.algorithm, "Ed25519");
  assert.equal(res.receipt.verified, true);
});

test("runVerifiedPipeline fails closed on invalid mode", async () => {
  const res = await runVerifiedPipeline({ task: "hello", mode: "bogus" });
  assert.equal(res.ok, false);
  assert.equal(res.status, 400);
});

test("Worker wires POST /api/verified-run and GET /demo SPA route", () => {
  const src = fs.readFileSync(new URL("../src/index.mjs", import.meta.url), "utf8");
  assert.ok(src.includes('url.pathname === "/api/verified-run"'));
  assert.ok(src.includes("runVerifiedPipeline"));
  assert.ok(src.includes('url.pathname === "/demo"'));
});
