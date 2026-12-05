const SLASH = String.fromCharCode(47);
const INTERNAL_ORIGIN = `https:${SLASH}${SLASH}spore.internal`;
const ENC = new TextEncoder();

export const DET_DEFAULT_SEED = 1337;
export const DET_DEFAULT_EPOCH = 1_700_000_000;
export const DET_SCRIPT_PATH = "/workspace/det_replay.js";
export const DET_ROUNDS = 4096;
export const DET_PATH = "/opt/bin:/opt/spore:/bin:/usr/bin";

export const DET_REPLAY_SOURCE = [
  'const rounds = Number(std.getenv("SPORE_DET_ROUNDS") || "4096");',
  'const seed = Number(std.getenv("SPORE_DET_SEED") || "1337");',
  'const epoch = Number(std.getenv("SPORE_FROZEN_TIME") || "1700000000");',
  "let s = (seed >>> 0) || 1;",
  "function next() {",
  "  s = (s + 0x6d2b79f5) >>> 0;",
  "  let t = s;",
  "  t = Math.imul(t ^ (t >>> 15), t | 1) >>> 0;",
  "  t = (t ^ (t + Math.imul(t ^ (t >>> 7), t | 61))) >>> 0;",
  "  return (t ^ (t >>> 14)) >>> 0;",
  "}",
  "let h = 2166136261 >>> 0;",
  "const samples = [];",
  "for (let i = 0; i < rounds; i++) {",
  "  const r = next();",
  "  h = Math.imul(h ^ (r & 0xffff), 16777619) >>> 0;",
  "  h = Math.imul(h ^ (r >>> 16), 16777619) >>> 0;",
  "  if (i % 512 === 0) samples.push(r % 100000);",
  "}",
  "const hex = h.toString(16).padStart(8, \"0\");",
  "print(JSON.stringify({",
  "  rounds: rounds,",
  "  seed: seed,",
  "  epoch: epoch,",
  "  tz: std.getenv(\"TZ\") || \"\",",
  "  lcAll: std.getenv(\"LC_ALL\") || \"\",",
  "  home: std.getenv(\"HOME\") || \"\",",
  "  sourceDateEpoch: std.getenv(\"SOURCE_DATE_EPOCH\") || \"\",",
  "  samples: samples,",
  "  hash: hex,",
  "}));",
].join("\n");

export function buildDeterministicEnv({ seed = DET_DEFAULT_SEED, frozenEpoch = DET_DEFAULT_EPOCH } = {}) {
  const seedText = String(Math.max(0, Math.floor(Number(seed) || 0)));
  const epochText = String(Math.max(0, Math.floor(Number(frozenEpoch) || 0)));
  return {
    TZ: "UTC",
    LANG: "C",
    LC_ALL: "C",
    SOURCE_DATE_EPOCH: epochText,
    SPORE_DET_SEED: seedText,
    SPORE_FROZEN_TIME: epochText,
    SPORE_DET_ROUNDS: String(DET_ROUNDS),
    HOME: "/workspace",
    PATH: DET_PATH,
  };
}

export function detEnvFingerprint(env) {
  const ordered = Object.keys(env)
    .sort()
    .map((key) => `${key}=${env[key]}`);
  return ordered.join("\n");
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", ENC.encode(String(text)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function internalUrl(box, path) {
  return `${INTERNAL_ORIGIN}${path}?box=${encodeURIComponent(box)}`;
}

function stubFor(env, box) {
  return env.SPORE.get(env.SPORE.idFromName(box));
}

function boxName(prefix, tag) {
  return `${prefix}-${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

async function resetBox(env, box) {
  const stub = stubFor(env, box);
  await stub.fetch(new Request(internalUrl(box, "/reset") + "&wipe=1", { method: "POST" })).catch(() => null);
  return stub;
}

async function execIn(stub, box, cmd, execEnv) {
  const started = Date.now();
  const res = await stub
    .fetch(
      new Request(internalUrl(box, "/exec"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd, env: execEnv }),
      })
    )
    .then((r) => r.json())
    .catch((error) => ({ exitCode: -1, stdout: "", stderr: String(error) }));
  return {
    box,
    code: Number(res?.exitCode ?? res?.code ?? -1),
    stdout: String(res?.stdout || "").trim(),
    stderr: String(res?.stderr || "").trim(),
    bootMs: Number(res?.bootMs ?? 0),
    execMs: Date.now() - started,
  };
}

function parseReplay(stdout) {
  const line = String(stdout || "")
    .split("\n")
    .map((row) => row.trim())
    .filter((row) => row.startsWith("{") && row.endsWith("}"))
    .pop();
  if (!line) {return null;}
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

export async function runDeterministicReplica({ env, tag, detEnv }) {
  const box = boxName("det-replay", tag);
  const stub = await resetBox(env, box);
  await stub.fetch(new Request(internalUrl(box, "/files/det_replay.js"), { method: "PUT", body: DET_REPLAY_SOURCE }));
  const run = await execIn(stub, box, `qjs --std ${DET_SCRIPT_PATH}`, detEnv);
  const parsed = parseReplay(run.stdout);
  const digest = await sha256Hex(`${run.code}\n${run.stdout}\n${run.stderr}`);
  return {
    box,
    code: run.code,
    stdout: run.stdout,
    stderr: run.stderr,
    execMs: run.execMs,
    digest,
    report: parsed,
    reportHash: parsed ? await sha256Hex(JSON.stringify(parsed)) : null,
  };
}

export async function runDeterministicLab({ env, seed = DET_DEFAULT_SEED, frozenEpoch = DET_DEFAULT_EPOCH } = {}) {
  const started = Date.now();
  const detEnv = buildDeterministicEnv({ seed, frozenEpoch });
  const [runA, runB] = await Promise.all([
    runDeterministicReplica({ env, tag: "a", detEnv }),
    runDeterministicReplica({ env, tag: "b", detEnv }),
  ]);

  const replayMatch = runA.digest === runB.digest;
  const reportMatch = Boolean(runA.reportHash && runA.reportHash === runB.reportHash);

  return {
    ok: replayMatch && reportMatch && runA.code === 0 && runB.code === 0,
    replayMatch,
    reportMatch,
    digestA: runA.digest,
    digestB: runB.digest,
    env: detEnv,
    envFingerprint: detEnvFingerprint(detEnv),
    report: runA.report,
    runA: {
      box: runA.box,
      code: runA.code,
      digest: runA.digest,
      execMs: runA.execMs,
      stdout: runA.stdout,
      stderr: runA.stderr,
    },
    runB: {
      box: runB.box,
      code: runB.code,
      digest: runB.digest,
      execMs: runB.execMs,
      stdout: runB.stdout,
      stderr: runB.stderr,
    },
    wallMs: Date.now() - started,
    zeroContainers: true,
  };
}
