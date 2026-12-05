const HTTPS_PREFIX = "https:" + String.fromCharCode(47, 47);
const MAX_SOURCE_BYTES = 32768;
const MAX_VERTICES = 20000;
const COMPILE_CMD = "PATH=/opt/bin:/opt/spore:/bin:/usr/bin /opt/bin/tcc -static /workspace/splat.c -o /workspace/splat_gen";

const C_PRELUDE = `#include <stdio.h>

#define TAU 6.28318530718
#define PI 3.14159265359

static double wrap(double x) {
  while (x > PI) x -= TAU;
  while (x < -PI) x += TAU;
  return x;
}

static double tsin(double x) {
  double a = wrap(x);
  double a2 = a * a;
  double t = a;
  double s = a;
  for (int i = 1; i < 8; i++) {
    t *= -a2 / ((2.0 * i) * (2.0 * i + 1.0));
    s += t;
  }
  return s;
}

static double tcos(double x) {
  return tsin(x + PI / 2.0);
}

static int clamp255(double v) {
  int c = (int)(v * 255.0);
  if (c < 0) c = 0;
  if (c > 255) c = 255;
  return c;
}

static void emit(FILE *f, double x, double y, double z, double r, double g, double b, double s) {
  fprintf(f, "%.4f %.4f %.4f %d %d %d %.4f\\n", x, y, z, clamp255(r), clamp255(g), clamp255(b), s);
}
`;

const C_MAIN_OPEN = `
int main(void) {
  const int N = COUNT;
  FILE *f = fopen("/workspace/scene.ply", "w");
  if (!f) return 1;
  fprintf(f, "ply\\nformat ascii 1.0\\nelement vertex %d\\n", N);
  fprintf(f, "property float x\\nproperty float y\\nproperty float z\\n");
  fprintf(f, "property uchar red\\nproperty uchar green\\nproperty uchar blue\\n");
  fprintf(f, "property float scale\\nend_header\\n");
  for (int i = 0; i < N; i++) {
    double u = (double)i / (double)N;
`;

const C_MAIN_CLOSE = `  }
  fclose(f);
  printf("WROTE_PLY=%d\\n", N);
  return 0;
}
`;

function buildPreset(count, body) {
  return C_PRELUDE + C_MAIN_OPEN.replace("COUNT", String(count)) + body + C_MAIN_CLOSE;
}

const TORUS_KNOT_BODY = `    double t = u * TAU * 2.0;
    double r = 1.0 + 0.4 * tcos(3.0 * t);
    double jit = 0.04 * tsin(37.0 * (double)i);
    double x = r * tcos(2.0 * t) + jit;
    double y = r * tsin(2.0 * t) + jit;
    double z = 0.5 * tsin(3.0 * t) + jit;
    emit(f, x, y, z, 0.5 + 0.5 * tsin(t), 0.5 + 0.5 * tcos(t), 0.9 - 0.4 * u, 0.03 + 0.01 * tsin(5.0 * t));
`;

const SPORE_GALAXY_BODY = `    double arm = (double)(i % 3) * TAU / 3.0;
    double rad = 0.1 + 2.4 * u;
    double ang = arm + rad * 2.2;
    double scatter = 0.12 * tsin(53.0 * (double)i) * rad;
    double x = rad * tcos(ang) + scatter;
    double y = 0.15 * tsin(29.0 * (double)i) * (1.0 - u);
    double z = rad * tsin(ang) + scatter;
    emit(f, x, y, z, 1.0 - 0.6 * u, 0.4 + 0.3 * tsin(ang), 0.5 + 0.5 * u, 0.02 + 0.03 * (1.0 - u));
`;

const DNA_HELIX_BODY = `    double strand = (double)(i % 2);
    double h = u * 4.0 - 2.0;
    double ang = h * 4.0 * PI / 2.0 + strand * PI;
    double x = 0.8 * tcos(ang);
    double y = h;
    double z = 0.8 * tsin(ang);
    double rung = (i % 20 == 0) ? 0.5 : 1.0;
    emit(f, x * rung, y, z * rung, strand, 0.3 + 0.6 * u, 1.0 - strand, 0.035);
`;

export const SPLAT_PRESETS = Object.freeze({
  "torus-knot": buildPreset(900, TORUS_KNOT_BODY),
  "spore-galaxy": buildPreset(1100, SPORE_GALAXY_BODY),
  "dna-helix": buildPreset(800, DNA_HELIX_BODY),
});

function fail(error) {
  return { ok: false, error };
}

export function parsePlySplatBuffer(plyText) {
  if (typeof plyText !== "string" || plyText.length === 0) return fail("empty ply");
  const lines = plyText.split(/\r?\n/);
  if (lines[0].trim() !== "ply") return fail("missing ply magic");
  const endIndex = lines.findIndex((line) => line.trim() === "end_header");
  if (endIndex < 0) return fail("missing end_header");
  const header = lines.slice(0, endIndex + 1).map((line) => line.trim());
  const format = header.find((line) => line.startsWith("format "));
  if (!format) return fail("missing format");
  const countLine = header.find((line) => line.startsWith("element vertex "));
  if (!countLine) return fail("missing element vertex");
  const countText = countLine.slice("element vertex ".length).trim();
  if (!/^\d+$/.test(countText)) return fail("bad vertex count");
  const pointCount = Number(countText);
  if (pointCount === 0) return fail("zero vertices");
  if (pointCount > MAX_VERTICES) return fail("too many vertices");
  const rows = lines.slice(endIndex + 1).filter((line) => line.trim().length > 0);
  if (rows.length < pointCount) return fail("truncated ply");
  const positions = [];
  const colors = [];
  const scales = [];
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pointCount; i++) {
    const cells = rows[i].trim().split(/\s+/);
    if (cells.length < 7) return fail("bad vertex row " + i);
    const values = cells.slice(0, 7).map((cell) => (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(cell) ? Number(cell) : NaN));
    if (values.some((value) => !Number.isFinite(value))) return fail("bad float in row " + i);
    for (let axis = 0; axis < 3; axis++) {
      positions.push(values[axis]);
      min[axis] = Math.min(min[axis], values[axis]);
      max[axis] = Math.max(max[axis], values[axis]);
    }
    colors.push(values[3] / 255, values[4] / 255, values[5] / 255);
    scales.push(values[6]);
  }
  return {
    ok: true,
    pointCount,
    format: format.slice("format ".length).trim(),
    header,
    positions,
    colors,
    scales,
    bounds: { min, max },
  };
}

async function readJson(response) {
  return response.json().catch(() => null);
}

export async function runSplatLab({ env, box = "lab-splat", preset = "torus-knot", cSource } = {}) {
  if (!env || !env.SPORE) return fail("missing env.SPORE");
  const source = typeof cSource === "string" ? cSource : SPLAT_PRESETS[preset];
  if (typeof source !== "string" || source.length === 0) return fail("unknown preset");
  if (new TextEncoder().encode(source).length > MAX_SOURCE_BYTES) return fail("cSource too large");
  const started = Date.now();
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const q = "?box=" + encodeURIComponent(box);
  const exec = async (cmd, timeoutMs) => {
    const res = await stub.fetch(
      new Request(HTTPS_PREFIX + "spore.internal/exec" + q, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd, timeoutMs }),
      })
    );
    const data = await readJson(res);
    return { res, data };
  };

  const put = await stub.fetch(
    new Request(HTTPS_PREFIX + "spore.internal/files/splat.c" + q, { method: "PUT", body: source })
  );
  if (!put.ok) return fail("upload failed");

  const compileStart = Date.now();
  const compiled = await exec(COMPILE_CMD, 60000);
  const compileMs = Date.now() - compileStart;
  const compileFailed = !compiled.res.ok || !compiled.data || compiled.data.ok === false || (compiled.data.exitCode ?? 0) !== 0;
  if (compileFailed) {
    const data = compiled.data || {};
    return {
      ok: false,
      stage: "compile",
      compilerError: String(data.stderr || data.stdout || data.error || "compile failed"),
      compileMs,
    };
  }

  const runStart = Date.now();
  const ran = await exec("/workspace/splat_gen", 30000);
  const runMs = Date.now() - runStart;
  if (!ran.res.ok || !ran.data || ran.data.ok === false || (ran.data.exitCode ?? 0) !== 0) {
    return { ok: false, stage: "run", error: String(ran.data?.stderr || "run failed"), compileMs, runMs };
  }

  const got = await stub.fetch(new Request(HTTPS_PREFIX + "spore.internal/files/scene.ply" + q));
  if (!got.ok) return { ok: false, stage: "read", error: "scene.ply missing", compileMs, runMs };
  const plyText = await got.text();
  const parsed = parsePlySplatBuffer(plyText);
  if (!parsed.ok) return { ok: false, stage: "parse", error: parsed.error, compileMs, runMs };

  return {
    ok: true,
    box,
    preset: typeof cSource === "string" ? "custom" : preset,
    compileMs,
    runMs,
    pointCount: parsed.pointCount,
    plyBytes: new TextEncoder().encode(plyText).length,
    plyHeader: parsed.header,
    positions: parsed.positions,
    colors: parsed.colors,
    scales: parsed.scales,
    bounds: parsed.bounds,
    cSource: source,
    zeroContainers: true,
    wallMs: Date.now() - started,
  };
}
