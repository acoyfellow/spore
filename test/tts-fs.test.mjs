import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { encodeWav16, parseSanoTinyModel, synthesizeSanoTiny } from "../src/tts/sano-tiny.mjs";
import { englishToIpa, ipaToPhonemeIds, textToPhonemeIds } from "../src/tts/phonemize.mjs";
import { SANO_TINY_R2_KEY, SANO_TINY_SHA256, TtsFs } from "../src/tts-fs.mjs";

function makeSyntheticSnt1Blob() {
  const vocab = 166;
  const e = 2;
  const d = 4;
  const nTok = 1;
  const nFrm = 1;
  const kern = 3;
  const mult = 1;
  const harmBands = 40;
  const noiseBands = 24;
  const noiseFft = 512;
  const dm = d * mult;
  const blockParams = d * kern + d + d + d + dm * d + dm + d * dm + d + d;
  const nWeights = vocab * e + d * e + d + nTok * blockParams + d + 1 + d * 3 + d + nFrm * blockParams + 66 * d + 66;
  const totalBytes = 64 + 320 + 2 * nWeights;
  const buf = new Uint8Array(totalBytes);
  const dv = new DataView(buf.buffer);
  buf.set([83, 78, 84, 49], 0);
  dv.setUint16(4, 1, true);
  dv.setUint16(6, 64, true);
  dv.setUint16(8, vocab, true);
  dv.setUint16(10, e, true);
  dv.setUint16(12, d, true);
  dv.setUint16(14, nTok, true);
  dv.setUint16(16, nFrm, true);
  dv.setUint16(18, kern, true);
  dv.setUint16(20, mult, true);
  dv.setUint16(22, 66, true);
  dv.setUint16(24, harmBands, true);
  dv.setUint16(26, noiseBands, true);
  dv.setUint16(28, noiseFft, true);
  dv.setUint16(30, 3, true);
  dv.setUint32(32, nWeights, true);
  return buf;
}

test("phonemize maps English text and direct IPA to valid Piper phoneme IDs", () => {
  const ipa = englishToIpa("The front door is unlocked.");
  assert.equal(ipa, "ðə fɹʌnt dɔːɹ ɪz ʌnlɑːkt.");
  const { ids } = textToPhonemeIds("Hello spore.");
  assert.equal(ids[0], 1);
  assert.equal(ids[ids.length - 1], 2);
  assert.ok(ids.length >= 6);
  const direct = ipaToPhonemeIds("həloʊ");
  assert.equal(direct[0], 1);
  assert.equal(direct[direct.length - 1], 2);
});

test("sano-tiny synthesizes deterministic 24 kHz WAV from synthetic SNT1 model with zero egress", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error("network_egress_forbidden");
  };
  try {
    const blob = makeSyntheticSnt1Blob();
    const model = parseSanoTinyModel(blob);
    const { ids } = textToPhonemeIds("Hello spore.");
    const a = synthesizeSanoTiny(model, ids);
    const b = synthesizeSanoTiny(model, ids);
    assert.equal(a.sampleRate, 24000);
    assert.ok(a.samples.length > 0);
    assert.deepEqual(a.samples, b.samples);
    const wav = encodeWav16(a.samples, a.sampleRate);
    assert.equal(Buffer.from(wav.subarray(0, 4)).toString(), "RIFF");
    assert.equal(Buffer.from(wav.subarray(8, 12)).toString(), "WAVE");
    assert.equal(wav.byteLength, 44 + a.samples.length * 2);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("TtsFs Plan 9 VFS /mnt/tts synthesizes via /say and /ipa, serves /out.wav, and blocks traversal", async () => {
  const blob = makeSyntheticSnt1Blob();
  const fs = new TtsFs({ weightsBytes: blob, verifySha256: false });
  const entries = await fs.readdir("/");
  const names = new Set(entries.map((e) => e.name));
  assert.ok(names.has("say"));
  assert.ok(names.has("ipa"));
  assert.ok(names.has("out.wav"));
  assert.ok(names.has("status"));
  assert.ok(names.has("last.json"));

  const sayHandle = await fs.open("/say");
  const payload = new TextEncoder().encode("Hello airgapped spore.\n");
  await sayHandle.write(0, payload);
  await sayHandle.close();

  const wavAttr = await fs.getattr("/out.wav");
  assert.ok(wavAttr.size > 44);
  const wavHandle = await fs.open("/out.wav");
  const wavBytes = wavHandle.read(0, wavAttr.size);
  assert.equal(Buffer.from(wavBytes.subarray(0, 4)).toString(), "RIFF");

  const statusHandle = await fs.open("/status");
  const status = JSON.parse(new TextDecoder().decode(statusHandle.read(0, 4096)));
  assert.equal(status.voice, "en-hfc-26k");
  assert.equal(status.zeroEgress, true);
  assert.equal(status.synthesisCount, 1);
  assert.equal(status.r2Key, SANO_TINY_R2_KEY);

  await assert.rejects(() => fs.getattr("/../etc/passwd"), /path traversal blocked/);
});

test("TtsFs rejects tampered weights when verifySha256 is enabled", async () => {
  const bad = makeSyntheticSnt1Blob();
  const fs = new TtsFs({ weightsBytes: bad, verifySha256: true });
  await assert.rejects(() => fs.synthesize("say", "hello"), /sano_tiny_sha256_mismatch/);
});

test("Real en-hfc-26k tiny_f16.bin produces non-silent 24 kHz speech when present locally", async (t) => {
  const realPath = "/home/user/sanotts-study/tiny_f16.bin";
  if (!existsSync(realPath)) {
    t.skip("real tiny_f16.bin not cached locally");
    return;
  }
  const realBytes = new Uint8Array(readFileSync(realPath));
  const fs = new TtsFs({ weightsBytes: realBytes, verifySha256: true });
  const meta = await fs.synthesize("say", "The front door is unlocked.");
  assert.equal(meta.ok, true);
  assert.equal(meta.sampleRate, 24000);
  assert.ok(meta.durationMs > 800 && meta.durationMs < 4000);
  assert.ok(meta.wavBytes > 40000);
  assert.equal(SANO_TINY_SHA256.length, 64);
});
