import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SPLAT_PRESETS, parsePlySplatBuffer, runSplatLab } from "../src/spores/splat.mjs";

const VALID = "ply\nformat ascii 1.0\nelement vertex 2\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nproperty float scale\nend_header\n-1 2 3 255 0 51 0.1\n4 -5 6 0 255 102 0.2\n";

function hasGcc() {
  return spawnSync("gcc", ["--version"]).status === 0;
}

function makeEnv({ failCompile = false, ply } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "splat-"));
  const log = [];
  const stub = {
    async fetch(request) {
      const url = new URL(request.url);
      log.push(request.method + " " + url.pathname);
      if (url.pathname === "/files/splat.c" && request.method === "PUT") {
        writeFileSync(join(dir, "splat.c"), await request.text());
        return new Response("ok");
      }
      if (url.pathname === "/exec") {
        const { cmd } = await request.json();
        log.push(cmd);
        if (cmd.includes("tcc")) {
          if (failCompile) return Response.json({ ok: false, exitCode: 1, stderr: "splat.c:1: error" });
          const r = spawnSync("gcc", [join(dir, "splat.c"), "-o", join(dir, "gen")], { encoding: "utf8" });
          return Response.json({ ok: r.status === 0, exitCode: r.status, stderr: r.stderr });
        }
        const out = execFileSync(join(dir, "gen"), { cwd: dir, encoding: "utf8" });
        return Response.json({ ok: true, exitCode: 0, stdout: out });
      }
      if (url.pathname === "/files/scene.ply") {
        return new Response(ply ?? readFileSync(join(dir, "scene.ply")));
      }
      return new Response("nf", { status: 404 });
    },
  };
  return { log, dir, env: { SPORE: { idFromName: (n) => n, get: () => stub } } };
}

test("parse round-trip and bounds", () => {
  const r = parsePlySplatBuffer(VALID);
  assert.equal(r.ok, true);
  assert.equal(r.pointCount, 2);
  assert.deepEqual(r.positions, [-1, 2, 3, 4, -5, 6]);
  assert.deepEqual(r.bounds, { min: [-1, -5, 3], max: [4, 2, 6] });
  assert.deepEqual(r.colors.slice(0, 3), [1, 0, 51 / 255]);
  assert.deepEqual(r.scales, [0.1, 0.2]);
  assert.equal(r.format, "ascii 1.0");
  assert.equal(r.header.at(-1), "end_header");
});

test("parse fails closed", () => {
  const bad = [
    "",
    null,
    VALID.replace("ply\n", ""),
    VALID.replace("end_header\n", ""),
    VALID.replace("format ascii 1.0\n", ""),
    VALID.replace("element vertex 2", "element vertex x"),
    VALID.replace("element vertex 2", "element vertex 0"),
    VALID.replace("-1 2 3", "-1 abc 3"),
    VALID.replace("-1 2 3", "-1 NaN 3"),
    VALID.replace("4 -5 6 0 255 102 0.2\n", ""),
    VALID.replace("4 -5 6 0 255", "4 -5 6 0"),
    VALID.replace("element vertex 2", "element vertex 20001"),
  ];
  for (const text of bad) assert.equal(parsePlySplatBuffer(text).ok, false);
  assert.equal(parsePlySplatBuffer(VALID.replace("element vertex 2", "element vertex 20000")).ok, false);
});

test("presets are frozen, comment free C", () => {
  assert.deepEqual(Object.keys(SPLAT_PRESETS).sort(), ["dna-helix", "spore-galaxy", "torus-knot"]);
  assert.ok(Object.isFrozen(SPLAT_PRESETS));
  for (const src of Object.values(SPLAT_PRESETS)) {
    assert.equal(src.includes(String.fromCharCode(47, 47)), false);
    assert.equal(src.includes(String.fromCharCode(47, 42)), false);
    assert.doesNotMatch(src, /math\.h/);
    assert.match(src, /\/workspace\/scene\.ply/);
    assert.match(src, /WROTE_PLY=/);
  }
});

test("runSplatLab end to end on every preset", { skip: !hasGcc() }, async () => {
  for (const preset of Object.keys(SPLAT_PRESETS)) {
    const { env, log, dir } = makeEnv();
    const src = SPLAT_PRESETS[preset].replace('"/workspace/scene.ply"', JSON.stringify("scene.ply"));
    const r = await runSplatLab({ env, preset, cSource: src });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.ok(r.pointCount >= 600 && r.pointCount <= 1200);
    assert.equal(r.positions.length, r.pointCount * 3);
    assert.equal(r.colors.length, r.pointCount * 3);
    assert.equal(r.scales.length, r.pointCount);
    assert.ok(r.positions.every(Number.isFinite));
    assert.ok(r.colors.every((c) => c >= 0 && c <= 1));
    assert.equal(r.zeroContainers, true);
    assert.ok(r.compileMs >= 0 && r.runMs >= 0 && r.wallMs >= r.compileMs);
    assert.equal(r.plyBytes, readFileSync(join(dir, "scene.ply")).length);
    assert.ok(log.includes("PUT /files/splat.c"));
    assert.ok(log.includes("GET /files/scene.ply"));
    assert.ok(log.some((l) => l.includes("/opt/bin/tcc -static /workspace/splat.c -o /workspace/splat_gen")));
    assert.ok(log.includes("/workspace/splat_gen"));
  }
});

test("runSplatLab fails closed", async () => {
  assert.equal((await runSplatLab({ env: {} })).ok, false);
  assert.equal((await runSplatLab({})).ok, false);
  const { env, log } = makeEnv();
  const big = await runSplatLab({ env, cSource: "a".repeat(32769) });
  assert.equal(big.ok, false);
  assert.equal(log.length, 0);
  assert.equal((await runSplatLab({ env, preset: "nope" })).ok, false);

  const failing = makeEnv({ failCompile: true });
  const r = await runSplatLab({ env: failing.env, cSource: "int main(){" });
  assert.equal(r.ok, false);
  assert.equal(r.stage, "compile");
  assert.match(r.compilerError, /error/);
  assert.equal(typeof r.compileMs, "number");
  assert.ok(!failing.log.includes("/workspace/splat_gen"));
});

test("boundary size accepted, corrupt ply rejected", { skip: !hasGcc() }, async () => {
  const exact = "int main(void){return 0;}" + " ".repeat(32768 - 25);
  const ok = makeEnv({ ply: "garbage" });
  const r = await runSplatLab({ env: ok.env, cSource: exact });
  assert.equal(r.ok, false);
  assert.equal(r.stage, "parse");
});
