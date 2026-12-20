import { encodeWav16, parseSanoTinyModel, synthesizeSanoTiny } from "./tts/sano-tiny.mjs";
import { ipaToPhonemeIds, textToPhonemeIds } from "./tts/phonemize.mjs";

export const SANO_TINY_R2_KEY = "tts/en-hfc-26k/tiny_f16.bin";
export const SANO_TINY_SHA256 = "66976709c89539ae4420beb34b613943cee1fdfbfddc1deb7b7376daa3977b4e";

let cachedModel = null;
let cachedWeightsBytes = 0;

function fsErr(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

function normalizePath(raw) {
  const parts = String(raw || "/")
    .replaceAll("\\", "/")
    .split("/")
    .filter((p) => p && p !== ".");
  for (const p of parts) {
    if (p === "..") {
      throw fsErr("EACCES", "path traversal blocked");
    }
  }
  return parts;
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const STATIC_FILES = ["README", "voices", "status", "last.json", "out.wav", "say", "ipa"];
const README_BYTES = new TextEncoder().encode(
  "Zero-egress Plan 9 /mnt/tts (sanoTTS en-hfc-26k, 26,435 params, 53 KB f16, 24 kHz mono WAV, MIT runtime).\n" +
    "Write English text to /mnt/tts/say or IPA to /mnt/tts/ipa, then read /mnt/tts/out.wav and /mnt/tts/last.json.\n"
);
const VOICES_BYTES = new TextEncoder().encode("en-hfc-26k\n");

export class TtsFs {
  constructor({ bucket = null, weightsBytes = null, verifySha256 = true } = {}) {
    this.bucket = bucket;
    this.injectedWeights = weightsBytes ? (weightsBytes instanceof Uint8Array ? weightsBytes : new Uint8Array(weightsBytes)) : null;
    this.verifySha256 = verifySha256;
    this.localModel = null;
    this.lastWav = new Uint8Array(0);
    this.lastMeta = null;
    this.synthesisCount = 0;
  }

  async loadModel() {
    if (this.localModel) {
      return this.localModel;
    }
    if (this.injectedWeights) {
      if (this.verifySha256) {
        const digest = await sha256Hex(this.injectedWeights);
        if (digest !== SANO_TINY_SHA256) {
          throw fsErr("EIO", `sano_tiny_sha256_mismatch:${digest}`);
        }
      }
      this.localModel = parseSanoTinyModel(this.injectedWeights);
      return this.localModel;
    }
    if (cachedModel) {
      this.localModel = cachedModel;
      return cachedModel;
    }
    if (!this.bucket || typeof this.bucket.get !== "function") {
      throw fsErr("ENODEV", "tts weights unavailable (no SPORE_BINS binding)");
    }
    const obj = await this.bucket.get(SANO_TINY_R2_KEY);
    if (!obj) {
      throw fsErr("ENOENT", `missing ${SANO_TINY_R2_KEY} in SPORE_BINS`);
    }
    const bytes = new Uint8Array(await obj.arrayBuffer());
    if (this.verifySha256) {
      const digest = await sha256Hex(bytes);
      if (digest !== SANO_TINY_SHA256) {
        throw fsErr("EIO", `sano_tiny_sha256_mismatch:${digest}`);
      }
    }
    cachedModel = parseSanoTinyModel(bytes);
    cachedWeightsBytes = bytes.byteLength;
    this.localModel = cachedModel;
    return cachedModel;
  }

  async synthesize(mode, rawInput) {
    const text = String(rawInput || "").trim();
    if (!text) {
      throw fsErr("EINVAL", "empty tts input");
    }
    const model = await this.loadModel();
    let ipa;
    let ids;
    if (mode === "ipa") {
      ipa = text;
      ids = ipaToPhonemeIds(text);
    } else {
      const res = textToPhonemeIds(text);
      ipa = res.ipa;
      ids = res.ids;
    }
    if (ids.length < 3) {
      throw fsErr("EINVAL", "no speakable phonemes produced");
    }
    const synth = synthesizeSanoTiny(model, ids);
    const wav = encodeWav16(synth.samples, synth.sampleRate);
    this.lastWav = wav;
    this.synthesisCount += 1;
    this.lastMeta = {
      ok: true,
      mode,
      voice: "en-hfc-26k",
      text,
      ipa,
      phonemeIdsCount: ids.length,
      frames: synth.frames,
      sampleRate: synth.sampleRate,
      samples: synth.samples.length,
      wavBytes: wav.byteLength,
      durationMs: synth.durationMs,
      synthMs: synth.synthMs,
      zeroEgress: true,
      synthesisCount: this.synthesisCount,
    };
    return this.lastMeta;
  }

  statusBytes() {
    const payload = {
      ready: Boolean(this.localModel || cachedModel || this.injectedWeights || this.bucket),
      loaded: Boolean(this.localModel || cachedModel),
      voice: "en-hfc-26k",
      params: 26435,
      sampleRate: 24000,
      weightsBytes: this.injectedWeights?.byteLength || cachedWeightsBytes || 53254,
      weightsSha256: SANO_TINY_SHA256,
      r2Key: SANO_TINY_R2_KEY,
      zeroEgress: true,
      license: "MIT-runtime",
      synthesisCount: this.synthesisCount,
      lastDurationMs: this.lastMeta?.durationMs || 0,
      lastWavBytes: this.lastWav.byteLength,
      lastSynthMs: this.lastMeta?.synthMs || 0,
    };
    return new TextEncoder().encode(JSON.stringify(payload, null, 2) + "\n");
  }

  lastJsonBytes() {
    return new TextEncoder().encode(JSON.stringify(this.lastMeta || { ok: false, synthesisCount: 0 }, null, 2) + "\n");
  }

  readStatic(name) {
    if (name === "README") return README_BYTES;
    if (name === "voices") return VOICES_BYTES;
    if (name === "status") return this.statusBytes();
    if (name === "last.json") return this.lastJsonBytes();
    if (name === "out.wav") return this.lastWav;
    if (name === "say" || name === "ipa") return new Uint8Array(0);
    throw fsErr("ENOENT", name);
  }

  async getattr(rawPath) {
    const parts = normalizePath(rawPath);
    if (parts.length === 0) {
      return { type: "dir", mode: 0o755, size: 0, mtimeMs: Date.now() };
    }
    if (parts.length === 1 && STATIC_FILES.includes(parts[0])) {
      const name = parts[0];
      const writable = name === "say" || name === "ipa";
      const bytes = this.readStatic(name);
      return {
        type: "file",
        mode: writable ? 0o666 : 0o444,
        size: bytes.byteLength,
        mtimeMs: Date.now(),
        version: this.synthesisCount,
      };
    }
    throw fsErr("ENOENT", rawPath);
  }

  async readdir(rawPath) {
    const parts = normalizePath(rawPath);
    if (parts.length !== 0) {
      throw fsErr("ENOTDIR", rawPath);
    }
    return STATIC_FILES.map((name) => ({ name, type: "file" }));
  }

  async open(rawPath) {
    const parts = normalizePath(rawPath);
    if (parts.length !== 1 || !STATIC_FILES.includes(parts[0])) {
      throw fsErr("ENOENT", rawPath);
    }
    return this.makeHandle(parts[0]);
  }

  async create(rawPath) {
    const parts = normalizePath(rawPath);
    if (parts.length !== 1 || (parts[0] !== "say" && parts[0] !== "ipa")) {
      throw fsErr("EACCES", rawPath);
    }
    return this.makeHandle(parts[0]);
  }

  makeHandle(name) {
    const self = this;
    const writable = name === "say" || name === "ipa";
    let writeBuf = new Uint8Array(0);
    let dirty = false;
    const readSnapshot = writable ? new Uint8Array(0) : self.readStatic(name);
    const commitWrite = async () => {
      if (!writable || !dirty) {
        return;
      }
      dirty = false;
      const text = new TextDecoder().decode(writeBuf);
      if (text.trim()) {
        await self.synthesize(name, text);
      }
    };
    return {
      read(offset, length) {
        const src = writable ? writeBuf : readSnapshot;
        if (offset >= src.byteLength) {
          return new Uint8Array(0);
        }
        return src.slice(offset, Math.min(src.byteLength, offset + length));
      },
      async write(offset, data) {
        if (!writable) {
          throw fsErr("EACCES", `${name} is read-only`);
        }
        const chunk = data instanceof Uint8Array ? data : new Uint8Array(data);
        const end = offset + chunk.byteLength;
        if (end > writeBuf.byteLength) {
          const grown = new Uint8Array(end);
          grown.set(writeBuf, 0);
          writeBuf = grown;
        }
        writeBuf.set(chunk, offset);
        dirty = true;
        if (chunk.includes(10)) {
          await commitWrite();
        }
        return chunk.byteLength;
      },
      getattr() {
        const src = writable ? writeBuf : readSnapshot;
        return {
          type: "file",
          mode: writable ? 0o666 : 0o444,
          size: src.byteLength,
          mtimeMs: Date.now(),
          version: self.synthesisCount,
        };
      },
      setattr(attr = {}) {
        if (writable && typeof attr.size === "number" && attr.size === 0) {
          writeBuf = new Uint8Array(0);
          dirty = false;
        }
      },
      async fsync() {
        await commitWrite();
      },
      async close() {
        await commitWrite();
      },
    };
  }
}
