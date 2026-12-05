import test from "node:test";
import assert from "node:assert/strict";
import { SYNTH_PRESETS, buildSynthCSource, sanitizeSynthExpr } from "../src/spores/synth.mjs";
import { KPATCH_PROFILES } from "../src/spores/kpatch.mjs";
import { SAVETREE_MUTATIONS } from "../src/spores/savetree.mjs";
import { validateBrowserUrl } from "../src/spores/browserfs.mjs";
import { OSC_FAULTS, buildOscilloscopeC } from "../src/spores/oscilloscope.mjs";
import { CAM_FILTERS } from "../src/spores/cam.mjs";
import { PROOF_PRESETS, loadProofBundle, saveProofBundle } from "../src/spores/proof.mjs";

const HTTPS = "https:" + String.fromCharCode(47, 47);
const HTTP = "http:" + String.fromCharCode(47, 47);

test("Spore #1 (synth): sanitizes C DSP expressions and builds WAV C source", () => {
  assert.equal(sanitizeSynthExpr(SYNTH_PRESETS.bytebeat.expr).ok, true);
  assert.equal(sanitizeSynthExpr("system(\"id\")").ok, false);
  assert.equal(sanitizeSynthExpr("1; return 0;").ok, false);
  const src = buildSynthCSource({ expr: SYNTH_PRESETS.acid.expr, sampleRate: 22_050, durationSec: 2 });
  assert.match(src, /RIFF/);
  assert.match(src, /\/workspace\/synth\.wav/);
  assert.match(src, /PEAKS:/);
});

test("Spore #2 (kpatch) & #3 (savetree): expose valid profiles and branching mutations", () => {
  assert.equal(KPATCH_PROFILES.permissive.id, "permissive");
  assert.equal(KPATCH_PROFILES.hardened.id, "hardened");
  assert.deepEqual(Object.keys(SAVETREE_MUTATIONS), ["seed", "pulsar", "chaos", "crystal"]);
});

test("Spore #4 (browserfs): allows public https URLs and blocks loopback/http", () => {
  assert.equal(validateBrowserUrl(HTTPS + "example.com/docs").ok, true);
  assert.equal(validateBrowserUrl(HTTP + "example.com").ok, false);
  assert.equal(validateBrowserUrl(HTTPS + "127.0.0.1/admin").ok, false);
  assert.equal(validateBrowserUrl(HTTPS + "169.254.169.254/latest").ok, false);
});

test("Spore #5 (oscilloscope) & #6 (cam): build live /dev/fb0 oscilloscope C and vision filters", () => {
  const oscC = buildOscilloscopeC();
  assert.match(oscC, /#include "spore_fb\.h"/);
  assert.match(oscC, /SPORE KERNEL OSCILLOSCOPE/);
  assert.equal(Object.keys(OSC_FAULTS).length, 4);
  assert.deepEqual(Object.keys(CAM_FILTERS), ["sobel", "dither", "nightvision", "ascii"]);
});

test("Spore #7 (proof): saves and loads proof bundles from R2/memory store", async () => {
  assert.deepEqual(Object.keys(PROOF_PRESETS), ["primes", "sqlite", "qjs"]);
  const r2Map = new Map();
  const mockEnv = {
    SPORE_BINS: {
      async put(k, v) {
        r2Map.set(k, v);
      },
      async get(k) {
        const raw = r2Map.get(k);
        return raw ? { async json() { return JSON.parse(raw); } } : null;
      },
    },
  };
  const sample = { hash: "abcdef0123456789abcdef01", code: 0, stdout: "ok\n" };
  await saveProofBundle(mockEnv, sample);
  const loaded = await loadProofBundle(mockEnv, sample.hash);
  assert.equal(loaded.hash, sample.hash);
  assert.equal(r2Map.has(`proofs/${sample.hash}.json`), true);
});
