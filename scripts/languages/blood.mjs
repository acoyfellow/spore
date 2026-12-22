import { readFileSync, realpathSync } from "node:fs";
import { join, dirname } from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const BLOOD_PINS = {
  "darwin-arm64": "32d3a8daea9302f9bef714a485a422583c6639af40398ab4aebd96c79e736ca8",
  "linux-arm64": "a79d39d8e32d9dfbc468d52d7388bb966f80d8472236ef014f8c5065500380c7",
};

export function evaluateBlood(file, { dir = process.env.BLOOD_DIR, action = "run", repeat = 1, expected } = {}) {
  const target = `${process.platform}-${process.arch}`;
  const expectedHash = BLOOD_PINS[target];
  if (!expectedHash) {
    throw new Error(`Unsupported Blood target: ${target}`);
  }
  if (!dir) {
    throw new Error(`Set BLOOD_DIR to the pinned Blood v0.0.19 (${target}) toolchain`);
  }
  if (!["check", "test", "run", "bench"].includes(action) || !Number.isInteger(repeat) || repeat < 1 || repeat > 20) {
    throw new Error("Invalid action or repeat count");
  }
  const root = realpathSync(dir);
  const binPath = realpathSync(join(root, "blood"));
  if (dirname(binPath) !== root) {
    throw new Error("Unexpected blood binary location");
  }
  const actualHash = createHash("sha256").update(readFileSync(binPath)).digest("hex");
  if (actualHash !== expectedHash) {
    throw new Error(`Unexpected blood digest: expected ${expectedHash}, got ${actualHash}`);
  }
  const entryPath = realpathSync(file);
  const entryDir = dirname(entryPath);
  const env = { PATH: "/usr/bin:/bin", LANG: "C", HOME: process.env.HOME || "/tmp" };
  function call(args) {
    const started = performance.now();
    const r = spawnSync(binPath, args, { cwd: entryDir, encoding: "utf8", timeout: 30000, env });
    const wallMs = Number((performance.now() - started).toFixed(3));
    if (r.error) {throw r.error;}
    if (r.status !== 0) {
      throw new Error((r.stderr || r.stdout || `exit ${r.status}`).trim().slice(0, 1200));
    }
    return { stdout: r.stdout, stderr: r.stderr, wallMs };
  }
  const checkRes = call(["check"]);
  const meta = {
    language: "blood",
    version: "0.0.19",
    target,
    digest: actualHash,
    checkMs: checkRes.wallMs,
    verified: true,
  };
  if (action === "check") {
    return { ...meta, ok: true, executed: false };
  }
  if (action === "test") {
    const testRes = call(["test"]);
    return { ...meta, ok: true, executed: true, action: "test", stdout: testRes.stdout.trim(), wallMs: [testRes.wallMs] };
  }
  const runs = action === "bench" ? repeat : 1;
  const wallMs = [];
  let stdout = "";
  for (let i = 0; i < runs; i++) {
    const r = call(["run"]);
    stdout = r.stdout.trimEnd();
    if (expected !== undefined && stdout !== String(expected)) {
      throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(stdout)}`);
    }
    wallMs.push(r.wallMs);
  }
  return { ...meta, ok: true, executed: true, action, stdout, wallMs };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [file, action = "run", expected, n] = process.argv.slice(2);
  console.log(JSON.stringify(evaluateBlood(file, { action, expected, repeat: Number(n ?? 5) })));
}
