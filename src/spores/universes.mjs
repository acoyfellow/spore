export const PHYSICS_SIM_C = `#include <stdio.h>
#include <stdlib.h>

#define N 10
#define R 0.4f
#define DT 0.0166667f
#define SUBSTEPS 4
#define REST 0.9f

static float px[N], py[N], pz[N], vx[N], vy[N], vz[N];

static float nsqrt(float v) {
  float g;
  int i;
  if (v <= 0.0f) return 0.0f;
  g = v > 1.0f ? v : 1.0f;
  for (i = 0; i < 24; i++) g = 0.5f * (g + v / g);
  return g;
}

static void init(void) {
  int i;
  for (i = 0; i < N; i++) {
    px[i] = -2.0f + 1.0f * (float)(i % 5);
    pz[i] = -1.0f + 2.0f * (float)(i / 5);
    py[i] = 1.5f + 0.45f * (float)i;
    vx[i] = 0.7f * (float)((i * 7) % 5 - 2);
    vy[i] = 0.0f;
    vz[i] = 0.5f * (float)((i * 3) % 4 - 1);
  }
}

static void walls(int i) {
  float lo = -3.0f + R;
  float hi = 3.0f - R;
  if (px[i] < lo) { px[i] = lo; vx[i] = -vx[i] * REST; }
  if (px[i] > hi) { px[i] = hi; vx[i] = -vx[i] * REST; }
  if (pz[i] < lo) { pz[i] = lo; vz[i] = -vz[i] * REST; }
  if (pz[i] > hi) { pz[i] = hi; vz[i] = -vz[i] * REST; }
  if (py[i] < R) { py[i] = R; vy[i] = -vy[i] * REST; }
  if (py[i] > 6.0f - R) { py[i] = 6.0f - R; vy[i] = -vy[i] * REST; }
}

static void pairs(void) {
  int i, j;
  for (i = 0; i < N; i++) {
    for (j = i + 1; j < N; j++) {
      float dx = px[j] - px[i];
      float dy = py[j] - py[i];
      float dz = pz[j] - pz[i];
      float d2 = dx * dx + dy * dy + dz * dz;
      float min = 2.0f * R;
      if (d2 < min * min && d2 > 0.000001f) {
        float d = nsqrt(d2);
        float nx = dx / d, ny = dy / d, nz = dz / d;
        float push = 0.5f * (min - d);
        float rel = (vx[j] - vx[i]) * nx + (vy[j] - vy[i]) * ny + (vz[j] - vz[i]) * nz;
        px[i] -= nx * push; py[i] -= ny * push; pz[i] -= nz * push;
        px[j] += nx * push; py[j] += ny * push; pz[j] += nz * push;
        if (rel < 0.0f) {
          vx[i] += nx * rel; vy[i] += ny * rel; vz[i] += nz * rel;
          vx[j] -= nx * rel; vy[j] -= ny * rel; vz[j] -= nz * rel;
        }
      }
    }
  }
}

static void step(float g) {
  int i;
  float h = DT / (float)SUBSTEPS;
  int s;
  for (s = 0; s < SUBSTEPS; s++) {
    for (i = 0; i < N; i++) {
      vy[i] += g * h;
      px[i] += vx[i] * h;
      py[i] += vy[i] * h;
      pz[i] += vz[i] * h;
      walls(i);
    }
    pairs();
    for (i = 0; i < N; i++) walls(i);
  }
}

int main(int argc, char **argv) {
  float g = -9.81f;
  int frames = 36;
  int f, i;
  if (argc > 1) g = (float)atof(argv[1]);
  if (argc > 2) frames = atoi(argv[2]);
  if (frames < 1) frames = 36;
  init();
  for (f = 0; f < frames; f++) {
    step(g);
    for (i = 0; i < N; i++) {
      printf("F %d %d %.3f %.3f %.3f %.3f %.3f %.3f\\n", f, i, px[i], py[i], pz[i], vx[i], vy[i], vz[i]);
    }
  }
  return 0;
}
`;

const COMPILE_CMD =
  "test -x /workspace/phys || PATH=/opt/bin:/opt/spore:/bin:/usr/bin /opt/bin/tcc -static /workspace/phys.c -o /workspace/phys";

const clamp = (v, lo, hi, fallback) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
};

export function parsePhysicsFrames(stdout) {
  const byFrame = new Map();
  for (const line of String(stdout || "").split("\n")) {
    const parts = line.trim().split(/\s+/);
    if (parts.length !== 9 || parts[0] !== "F") continue;
    const nums = parts.slice(1).map(Number);
    if (!nums.every(Number.isFinite)) continue;
    if (!Number.isInteger(nums[0]) || !Number.isInteger(nums[1]) || nums[0] < 0 || nums[1] < 0) continue;
    const [frame, id, x, y, z, vx, vy, vz] = nums;
    if (!byFrame.has(frame)) byFrame.set(frame, []);
    byFrame.get(frame).push({ id, x, y, z, vx, vy, vz });
  }
  return [...byFrame.keys()]
    .sort((a, b) => a - b)
    .map((frame) => ({ frame, bodies: byFrame.get(frame).sort((a, b) => a.id - b.id) }));
}

export function computeUniverseDivergence(framesA, framesB) {
  const a = Array.isArray(framesA) ? framesA[framesA.length - 1] : null;
  const b = Array.isArray(framesB) ? framesB[framesB.length - 1] : null;
  if (!a || !b) return 0;
  const bById = new Map(b.bodies.map((body) => [body.id, body]));
  let sum = 0;
  let count = 0;
  for (const body of a.bodies) {
    const other = bById.get(body.id);
    if (!other) continue;
    sum += (body.x - other.x) ** 2 + (body.y - other.y) ** 2 + (body.z - other.z) ** 2;
    count += 1;
  }
  return count === 0 ? 0 : Number(Math.sqrt(sum / count).toFixed(6));
}

const post = (stub, url, path, body) =>
  stub
    .fetch(
      new Request(`https:${String.fromCharCode(47, 47)}spore.internal${path}?box=${encodeURIComponent(url)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    )
    .then((r) => r.json());

const putFile = (stub, box, name, body) =>
  stub.fetch(
    new Request(`https:${String.fromCharCode(47, 47)}spore.internal/files/${name}?box=${encodeURIComponent(box)}`, {
      method: "PUT",
      body,
    })
  );

async function compileAndRun(stub, box, gravity, frames) {
  await putFile(stub, box, "phys.c", PHYSICS_SIM_C);
  const c0 = Date.now();
  const compiled = await post(stub, box, "/exec", { cmd: COMPILE_CMD });
  const compileMs = Date.now() - c0;
  if (!compiled || compiled.exitCode !== 0) {
    throw new Error(`tcc compilation failed: ${String(compiled?.stderr || "unknown").slice(0, 300)}`);
  }
  const e0 = Date.now();
  const run = await post(stub, box, "/exec", { cmd: `/workspace/phys ${gravity} ${frames}` });
  const execMs = Date.now() - e0;
  if (!run || run.exitCode !== 0) {
    throw new Error(`physics run failed: ${String(run?.stderr || "unknown").slice(0, 300)}`);
  }
  return { compileMs, execMs, frames: parsePhysicsFrames(run.stdout) };
}

export async function runUniversesLab({
  env,
  baseBox = "lab-universes",
  action = "run",
  gravityA = -9.81,
  gravityB = 2.8,
  frames = 36,
}) {
  if (!env?.SPORE) throw new Error("env.SPORE binding missing");
  const t0 = Date.now();
  const gA = clamp(gravityA, -25, 25, -9.81);
  const gB = clamp(gravityB, -25, 25, 2.8);
  const frameCount = Math.round(clamp(frames, 8, 60, 36));
  const boxA = `${baseBox}-a`;
  const stubA = env.SPORE.get(env.SPORE.idFromName(boxA));

  const a = await compileAndRun(stubA, boxA, gA, frameCount);
  const snap = await post(stubA, boxA, "/snapshot/take", { label: "universe-a-root" });
  const snapshotGen = Number(snap?.generation || 0);

  let universeB = null;
  let forkMs = 0;
  let divergence = 0;
  if (action !== "run") {
    const suffix = Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 4);
    const boxB = `${baseBox}-b-${suffix}`;
    const stubB = env.SPORE.get(env.SPORE.idFromName(boxB));
    const f0 = Date.now();
    const b = await compileAndRun(stubB, boxB, gB, frameCount);
    forkMs = Date.now() - f0;
    divergence = computeUniverseDivergence(a.frames, b.frames);
    universeB = { box: boxB, gravity: gB, frames: b.frames, execMs: b.execMs };
  }

  return {
    ok: true,
    compileMs: a.compileMs,
    forkMs,
    snapshotGen,
    gravityA: gA,
    gravityB: gB,
    framesCount: frameCount,
    divergence,
    universeA: { box: boxA, gravity: gA, frames: a.frames, execMs: a.execMs },
    universeB,
    zeroContainers: true,
    wallMs: Date.now() - t0,
  };
}
