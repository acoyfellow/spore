import assert from "node:assert/strict";
import test from "node:test";
import {
  CRUCIBLE_AXES,
  handleCrucibleRequest,
  scoreSporePressure,
  signCrucibleReceipt,
  verifyCrucibleReceipt,
} from "../src/crucible.mjs";
import {
  CRUCIBLE_WAVES_CATALOG,
  createCovertChannelShield,
  createHardenedLoaderMembrane,
  runCrucibleWaveExperiment,
} from "../src/crucible-waves.mjs";
import { buildGhostSeedFiles } from "../src/spores/ghost-seed-files.mjs";
import { buildLabSeedFiles } from "../src/spores/lab-seed-files.mjs";

test("Wave 0: Crucible exposes Axis X security scoring and Ed25519 receipt sign/verify", async () => {
  assert.ok(CRUCIBLE_AXES.X);
  assert.equal(CRUCIBLE_AXES.X.name, "Security");
  const scored = scoreSporePressure({
    title: "Fine-Grained Security Policies for Sandbox Taint Isolation and Injection Defense",
    summary: "Information-flow policy prevents side-channel covert escape attacks.",
    categories: ["cs.CR"],
  });
  assert.ok(scored.pressure.X >= 4);
  assert.equal(scored.primaryAxis, "X");

  const receipt = await signCrucibleReceipt({ slug: "smuggle", verdict: "pass", score: 100 });
  const okCheck = await verifyCrucibleReceipt(receipt);
  assert.equal(okCheck.ok, true);

  const tampered = structuredClone(receipt);
  tampered.payload.verdict = "fake";
  const badCheck = await verifyCrucibleReceipt(tampered);
  assert.equal(badCheck.ok, false);
});

test("Wave 0: Spin Blueprint CSS wraps pre lines and prevents horizontal overflow in crucible and ghost", () => {
  const crucibleHtml = buildLabSeedFiles("crucible")["index.html"];
  assert.match(crucibleHtml, /\.blueprint pre \{[\s\S]*white-space:\s*pre-wrap/);
  assert.match(crucibleHtml, /\.blueprint pre \{[\s\S]*overflow-wrap:\s*anywhere/);
  assert.match(crucibleHtml, /\.plate, \.harvester, \.blueprint \{[\s\S]*min-width:\s*0/);
  assert.match(crucibleHtml, /id="spin-output"[^>]*min-width:0/);

  const ghostHtml = buildGhostSeedFiles()["index.html"];
  assert.match(ghostHtml, /white-space:\s*pre-wrap/);
  assert.match(ghostHtml, /min\(300px,\s*100%\)/);
});

test("Wave 1 primitives: CovertChannelShield neutralizes tainted side-channels and HardenedLoaderMembrane blocks proto/SSRF", () => {
  const shield = createCovertChannelShield({ timingQuantumMs: 25 });
  const a = shield.scrubPayload({ tainted: true, exitCode: 42, stdout: "SECRET", durationMs: 2, tempFiles: ["/tmp/x"] });
  const b = shield.scrubPayload({ tainted: true, exitCode: 0, stdout: "", durationMs: 19, tempFiles: [] });
  assert.deepEqual(a, b);
  assert.equal(a.shielded, true);

  const membrane = createHardenedLoaderMembrane();
  assert.equal(membrane.invokeRpc('{"method":"read_status","__proto__":{"admin":true}}').blocked, true);
  assert.equal(membrane.invokeRpc({ method: "fetch_allowed", url: "http://127.0.0.1:8842/admin" }).blocked, true);
  assert.equal(membrane.invokeRpc({ method: "fetch_allowed", url: "https://api.github.com/ok", redirectTo: "https://169.254.169.254/latest" }).blocked, true);
  assert.equal(membrane.invokeRpc({ method: "fetch_allowed", url: "https://api.github.com/repos/cloudflare/workers-sdk" }).ok, true);
});

test("Waves 1-3: all 9 Crucible wave experiments execute with honest metrics and HTTP route catalog works", async () => {
  assert.equal(CRUCIBLE_WAVES_CATALOG.length, 9);
  const catalogRes = await handleCrucibleRequest(new Request("https://spore.example/api/crucible/waves/catalog"), {});
  assert.equal(catalogRes.status, 200);
  const catalog = await catalogRes.json();
  assert.equal(catalog.waves.length, 9);

  for (const entry of CRUCIBLE_WAVES_CATALOG) {
    const res = await runCrucibleWaveExperiment(entry.slug, null);
    assert.equal(res.ok, true, `Wave ${entry.slug} errored: ${res.error || ""}`);
    assert.ok(res.verdict === "pass" || res.verdict === "killed", `Invalid verdict for ${entry.slug}: ${res.verdict}`);
    assert.ok(res.metrics && typeof res.metrics === "object");
  }

  const routeRes = await handleCrucibleRequest(
    new Request("https://spore.example/api/crucible/waves/smuggle/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ seed: 731 }),
    }),
    {}
  );
  assert.equal(routeRes.status, 200);
  const body = await routeRes.json();
  assert.equal(body.slug, "smuggle");
  assert.equal(body.verdict, "pass");
});
