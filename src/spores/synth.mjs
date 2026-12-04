export const SYNTH_PRESETS = {
  bytebeat: {
    id: "bytebeat",
    name: "Bytebeat Classic",
    sampleRate: 22050,
    durationSec: 3,
    expr: "((t * ((t >> 12 | t >> 8) & 63 & t >> 4)) & 255) - 128",
    note: "Classic 1-line algorithmic C bytebeat compiled by tcc to native aarch64.",
  },
  acid: {
    id: "acid",
    name: "FM Acid Bass",
    sampleRate: 22050,
    durationSec: 3,
    expr: "(int)(92.0 * sin(6.28318 * (55.0 + 27.5 * ((t / 5512) % 4)) * sec + 2.4 * sin(6.28318 * 110.0 * sec)) * (1.0 - fmod(sec * 4.0, 1.0) * 0.7))",
    note: "4-step FM acid sequence with per-beat envelope inside Linux 7.3.",
  },
  ambient: {
    id: "ambient",
    name: "Spore Ambient Pad",
    sampleRate: 22050,
    durationSec: 3,
    expr: "(int)(42.0 * (sin(6.28318 * 220.0 * sec) + sin(6.28318 * 277.18 * sec) + sin(6.28318 * 329.63 * sec)) * (0.55 + 0.45 * sin(6.28318 * 0.65 * sec)))",
    note: "Warm A-major triad pad with slow LFO breath.",
  },
  arp: {
    id: "arp",
    name: "Chiptune Arpeggio",
    sampleRate: 22050,
    durationSec: 3,
    expr: "(((int)(sec * (261.63 * (1.0 + 0.25 * ((t / 2756) % 4))) * 2.0) & 1) ? 72 : -72) * (10 - ((t / 275) % 10)) / 10",
    note: "Square-wave chiptune arpeggio with plucked decay.",
  },
};

export function sanitizeSynthExpr(raw) {
  const s = String(raw || "").trim();
  if (!s) return { ok: false, error: "Expression cannot be empty." };
  if (s.length > 320) return { ok: false, error: "Expression too long (max 320 chars)." };
  if (/[;{}\\]|#include|system\s*\(|popen\s*\(|exec|fopen|open\s*\(|unlink/.test(s)) {
    return { ok: false, error: "Expression must be a pure single C math expression (no statements or I/O)." };
  }
  return { ok: true, expr: s };
}

export function buildSynthCSource({ expr, sampleRate = 22050, durationSec = 3 }) {
  const sr = Math.max(8000, Math.min(44100, Number(sampleRate) || 22050));
  const dur = Math.max(1, Math.min(5, Number(durationSec) || 3));
  const totalSamples = sr * dur;
  return `#include <stdio.h>
#include <stdint.h>
#include <math.h>

static void put_u32(FILE *f, uint32_t v) {
  unsigned char b[4] = { v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >> 24) & 255 };
  fwrite(b, 1, 4, f);
}

static void put_u16(FILE *f, uint16_t v) {
  unsigned char b[2] = { v & 255, (v >> 8) & 255 };
  fwrite(b, 1, 2, f);
}

int main(void) {
  const uint32_t sr = ${sr};
  const uint32_t n = ${totalSamples};
  const uint32_t data_bytes = n * 2;
  FILE *f = fopen("/workspace/synth.wav", "wb");
  if (!f) return 1;
  fwrite("RIFF", 1, 4, f);
  put_u32(f, 36 + data_bytes);
  fwrite("WAVEfmt ", 1, 8, f);
  put_u32(f, 16);
  put_u16(f, 1);
  put_u16(f, 1);
  put_u32(f, sr);
  put_u32(f, sr * 2);
  put_u16(f, 2);
  put_u16(f, 16);
  fwrite("data", 1, 4, f);
  put_u32(f, data_bytes);

  int peaks[64];
  for (int i = 0; i < 64; i++) peaks[i] = 0;
  uint32_t bucket = n / 64;
  if (bucket < 1) bucket = 1;

  for (uint32_t i = 0; i < n; i++) {
    uint32_t t = (uint32_t)((uint64_t)i * 8000 / sr);
    double sec = (double)i / (double)sr;
    int v = (int)(${expr});
    if (v > 127) v = 127;
    if (v < -128) v = -128;
    int16_t s16 = (int16_t)(v * 220);
    unsigned char b[2] = { (unsigned char)(s16 & 255), (unsigned char)((s16 >> 8) & 255) };
    fwrite(b, 1, 2, f);
    uint32_t bi = i / bucket;
    if (bi < 64) {
      int av = v < 0 ? -v : v;
      if (av > peaks[bi]) peaks[bi] = av;
    }
  }
  fclose(f);
  printf("PEAKS:");
  for (int i = 0; i < 64; i++) {
    printf("%d%s", peaks[i], i == 63 ? "\\n" : ",");
  }
  return 0;
}
`;
}

export async function runSynthLab({ env, preset = "bytebeat", expr = "", sampleRate = 22050, durationSec = 3, box = "lab-synth" }) {
  const chosen = SYNTH_PRESETS[preset] || SYNTH_PRESETS.bytebeat;
  const check = sanitizeSynthExpr(expr || chosen.expr);
  if (!check.ok) {
    return { ok: false, error: check.error, presets: Object.values(SYNTH_PRESETS) };
  }
  const sr = Math.max(8000, Math.min(44100, Number(sampleRate) || chosen.sampleRate));
  const dur = Math.max(1, Math.min(5, Number(durationSec) || chosen.durationSec));
  const source = buildSynthCSource({ expr: check.expr, sampleRate: sr, durationSec: dur });

  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const t0 = Date.now();
  await stub.fetch(
    new Request(`https://spore.internal/file?box=${encodeURIComponent(box)}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: "/workspace/synth.c", content: source }),
    })
  );

  const compileRes = await stub.fetch(
    new Request(`https://spore.internal/exec?box=${encodeURIComponent(box)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        cmd: "/opt/spore/tcc -B/opt/spore/tcc-lib -I/opt/spore/tcc-inc /workspace/synth.c -lm -o /tmp/synth-bin && ls -l /tmp/synth-bin && /tmp/synth-bin && base64 /workspace/synth.wav | tr -d '\\n'",
      }),
    })
  );
  const execData = await compileRes.json();
  const wallMs = Date.now() - t0;

  if (!execData.ok || execData.code !== 0) {
    return {
      ok: false,
      error: execData.stderr || execData.stdout || "tcc compile failed",
      wallMs,
      source,
      expr: check.expr,
      preset: chosen.id,
      presets: Object.values(SYNTH_PRESETS),
    };
  }

  const lines = String(execData.stdout || "").split("\n");
  let binaryBytes = 0;
  let peaks = [];
  let wavBase64 = "";
  for (const line of lines) {
    if (line.includes("/tmp/synth-bin")) {
      const m = line.match(/\s(\d+)\s+[A-Z][a-z]{2}\s+/);
      if (m) binaryBytes = Number(m[1]);
    } else if (line.startsWith("PEAKS:")) {
      peaks = line
        .slice(6)
        .split(",")
        .map((n) => Number(n) || 0);
    } else if (line.startsWith("UklGR")) {
      wavBase64 = line.trim();
    }
  }

  return {
    ok: Boolean(wavBase64),
    box,
    preset: chosen.id,
    expr: check.expr,
    sampleRate: sr,
    durationSec: dur,
    wallMs,
    bootMs: execData.bootMs ?? null,
    binaryBytes,
    wavBytes: Math.floor((wavBase64.length * 3) / 4),
    peaks,
    wavBase64,
    source,
    zeroContainers: true,
    presets: Object.values(SYNTH_PRESETS),
  };
}
