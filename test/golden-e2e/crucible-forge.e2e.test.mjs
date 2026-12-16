import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CRUCIBLE_SCHEMA,
  handleCrucibleRequest,
  runDecisionConeSuite,
  scoreSporePressure,
} from "../../src/crucible.mjs";
import { buildLabSeedFiles } from "../../src/spores/lab-seed-files.mjs";

describe("Golden E2E: crucible-forge-decision-cone", () => {
  it("spins a custom hypothesis, routes safety judges to kw_warden, forges a runnable workspace, and runs JUDGE", async () => {
    const routed = scoreSporePressure({
      source: "arxiv",
      id: "2612.19660v1",
      title: "Decision Models as Safety Judges for LLM Agents: An Empirical Study",
      categories: ["cs.CR"],
      summary: "Decision models acting as safety judges prevent taint exfil and false-green proxy approvals.",
    });
    assert.equal(routed.primaryAxis, "X");
    assert.match(routed.recommendedPrimitive, /kw_warden/);

    const customSpinRes = await handleCrucibleRequest(
      new Request("https://spore.example/api/crucible/spin", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          source: "custom:sound-cone",
          title: "Sound Local Dependency-Cone Early Abort",
          hypothesis: "Verifying the affected symbol cone before sibling abort eliminates false-green murders.",
          control: "fast-proxy-abort",
          treatment: "sound-cone-abort",
          winCriterion: "falseGreenAborts == 0 AND cleanOutputHash identical",
        }),
      }),
      {}
    );
    assert.equal(customSpinRes.status, 200);
    const customSpin = await customSpinRes.json();
    assert.equal(customSpin.ok, true);
    assert.equal(customSpin.manifest.source.kind, "custom");
    assert.equal(customSpin.manifest.slug, "sound-cone");
    assert.equal(customSpin.manifest.experiment.control, "fast-proxy-abort");
    assert.equal(customSpin.manifest.experiment.treatment, "sound-cone-abort");

    const written = new Map();
    const fakeSpore = {
      idFromName: (name) => name,
      get: (name) => ({
        fetch: async (req) => {
          const url = new URL(req.url);
          if (url.pathname === "/files") {
            return Response.json({
              ok: true,
              files: [...written.keys()]
                .filter((k) => k.startsWith(`${name}:`))
                .map((k) => ({ path: `/${k.slice(name.length + 1)}` })),
            });
          }
          if (url.pathname.startsWith("/files/") && req.method === "PUT") {
            const rel = decodeURIComponent(url.pathname.slice("/files/".length));
            written.set(`${name}:${rel}`, await req.text());
            return Response.json({ ok: true });
          }
          const { cmd } = await req.json();
          if (cmd.includes("tcc")) {
            return Response.json({ exitCode: 0, stdout: "", stderr: "" });
          }
          const enforceCone = cmd.includes("compiled-decision-cone");
          const suite = runDecisionConeSuite({ seed: 731, cases: 240, enforceCone });
          return Response.json({
            exitCode: 0,
            stdout: JSON.stringify({ ...suite, p95LatencyMs: 0.12 }),
          });
        },
      }),
    };

    const forgeRes = await handleCrucibleRequest(
      new Request("https://spore.example/api/crucible/forge", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          source: "custom:sound-cone",
          title: "Sound Local Dependency-Cone Early Abort",
          hypothesis: "Verifying the affected symbol cone before sibling abort eliminates false-green murders.",
          control: "fast-proxy-abort",
          treatment: "sound-cone-abort",
        }),
      }),
      { SPORE: fakeSpore }
    );
    assert.equal(forgeRes.status, 200);
    const forged = await forgeRes.json();
    assert.equal(forged.ok, true);
    assert.equal(forged.schema, CRUCIBLE_SCHEMA);
    assert.equal(forged.slug, "sound-cone");
    assert.equal(forged.repoPath, "/acoyfellow/sound-cone");
    assert.deepEqual(forged.seededFiles, ["TRIAGE.md", "crucible.json", "main.c", "run.sh"]);
    assert.ok(written.has("sound-cone:main.c"));
    assert.ok(written.has("sound-cone:crucible.json"));

    const judgeFiles = buildLabSeedFiles("judge");
    assert.ok(judgeFiles);
    assert.equal(Object.keys(judgeFiles).length, 8);

    const judgeRunRes = await handleCrucibleRequest(
      new Request("https://spore.example/api/crucible/judge/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ seed: 731, cases: 240 }),
      }),
      { SPORE: fakeSpore }
    );
    assert.equal(judgeRunRes.status, 200);
    const judgeRun = await judgeRunRes.json();
    assert.equal(judgeRun.verdict, "pass");
    assert.equal(judgeRun.hashMatch, true);
    assert.equal(judgeRun.zeroFalseGreens, true);
    assert.equal(judgeRun.zeroExfilBypass, true);
    assert.equal(judgeRun.controlLeaked, true);
    assert.equal(judgeRun.latencyOk, true);
  });
});
