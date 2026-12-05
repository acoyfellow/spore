import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  PHYSICS_SIM_C,
  parsePhysicsFrames,
  computeUniverseDivergence,
  runUniversesLab,
} from "../src/spores/universes.mjs";

const hostCc = spawnSync("cc", ["--version"]).status === 0;

const line = (f, id, y) => `F ${f} ${id} 0.000 ${y} 0.000 0.000 0.000 0.000`;

const syntheticRun = (cmd) => {
  const [, g, n] = cmd.match(/phys (\S+) (\d+)/);
  const out = [];
  for (let f = 0; f < Number(n); f++) {
    for (let id = 0; id < 10; id++) out.push(line(f, id, (Number(g) * f * 0.01 + id).toFixed(3)));
  }
  return out.join("\n") + "\n";
};

const makeEnv = ({ compileExit = 0 } = {}) => {
  const log = [];
  const boxes = new Set();
  const SPORE = {
    idFromName: (name) => name,
    get: (name) => ({
      fetch: async (request) => {
        const url = new URL(request.url);
        boxes.add(name);
        log.push({ name, method: request.method, path: url.pathname });
        if (url.pathname === "/files/phys.c") {
          assert.equal(await request.text(), PHYSICS_SIM_C);
          return Response.json({ ok: true });
        }
        const body = await request.json();
        if (url.pathname === "/snapshot/take") {
          assert.equal(body.label, "universe-a-root");
          return Response.json({ ok: true, generation: 7 });
        }
        if (body.cmd.includes("tcc")) {
          return Response.json({ exitCode: compileExit, stdout: "", stderr: compileExit ? "boom" : "" });
        }
        return Response.json({ exitCode: 0, stdout: syntheticRun(body.cmd), stderr: "" });
      },
    }),
  };
  return { env: { SPORE }, log, boxes };
};

test("parsePhysicsFrames parses valid frames and ignores junk", () => {
  const text = [
    line(0, 1, "2.500"),
    line(0, 0, "1.000"),
    "garbage",
    "F 1 2 x 1 1 1 1 1",
    "F 1 2 1 1 1",
    "F -1 0 1 1 1 1 1 1",
    "F 1.5 0 1 1 1 1 1 1",
    "G 0 0 1 1 1 1 1 1",
    line(1, 0, "3.000"),
  ].join("\n");
  const frames = parsePhysicsFrames(text);
  assert.deepEqual(frames.map((f) => f.frame), [0, 1]);
  assert.deepEqual(frames[0].bodies.map((b) => b.id), [0, 1]);
  assert.equal(frames[0].bodies[1].y, 2.5);
  assert.deepEqual(parsePhysicsFrames(undefined), []);
});

test("computeUniverseDivergence is zero for identical and positive for different", () => {
  const a = parsePhysicsFrames(syntheticRun("phys -9.81 8"));
  const b = parsePhysicsFrames(syntheticRun("phys 2.8 8"));
  assert.equal(computeUniverseDivergence(a, a), 0);
  assert.ok(computeUniverseDivergence(a, b) > 0);
  assert.equal(computeUniverseDivergence(a, b), computeUniverseDivergence(b, a));
  assert.equal(computeUniverseDivergence([], a), 0);
  assert.equal(computeUniverseDivergence(null, null), 0);
  const one = [{ frame: 0, bodies: [{ id: 0, x: 0, y: 0, z: 0 }] }];
  const two = [{ frame: 0, bodies: [{ id: 0, x: 3, y: 4, z: 0 }] }];
  assert.equal(computeUniverseDivergence(one, two), 5);
  const disjoint = [{ frame: 0, bodies: [{ id: 9, x: 3, y: 4, z: 0 }] }];
  assert.equal(computeUniverseDivergence(one, disjoint), 0);
});

test("PHYSICS_SIM_C has zero comments", () => {
  assert.ok(!PHYSICS_SIM_C.includes("//"));
  assert.ok(!PHYSICS_SIM_C.includes("/*"));
  assert.ok(!PHYSICS_SIM_C.includes("*/"));
});

test("PHYSICS_SIM_C compiles and diverges under different gravity", { skip: !hostCc }, () => {
  const dir = mkdtempSync(join(tmpdir(), "phys-"));
  const src = join(dir, "phys.c");
  const bin = join(dir, "phys");
  writeFileSync(src, PHYSICS_SIM_C);
  execFileSync("cc", ["-std=c99", "-Wall", "-o", bin, src]);
  const run = (g, n) => parsePhysicsFrames(execFileSync(bin, [String(g), String(n)]).toString());
  const a = run(-9.81, 20);
  const b = run(2.8, 20);
  assert.equal(a.length, 20);
  assert.equal(a[0].bodies.length, 10);
  for (const frame of a) {
    for (const body of frame.bodies) {
      assert.ok(body.x >= -3.001 && body.x <= 3.001);
      assert.ok(body.y >= -0.001 && body.y <= 6.001);
      assert.ok(body.z >= -3.001 && body.z <= 3.001);
    }
  }
  assert.deepEqual(run(-9.81, 20), a);
  assert.ok(computeUniverseDivergence(a, b) > 0.1);
  assert.equal(run(-9.81, 0).length, 36);
});

test("runUniversesLab forks sibling DO B and measures", async () => {
  const { env, log, boxes } = makeEnv();
  const r = await runUniversesLab({ env, action: "fork", gravityA: -9.81, gravityB: 2.8, frames: 12 });
  assert.equal(r.ok, true);
  assert.equal(r.zeroContainers, true);
  assert.equal(r.snapshotGen, 7);
  assert.equal(r.framesCount, 12);
  assert.equal(r.universeA.box, "lab-universes-a");
  assert.match(r.universeB.box, /^lab-universes-b-/);
  assert.equal(r.universeA.frames.length, 12);
  assert.equal(r.universeB.frames.length, 12);
  assert.ok(r.divergence > 0);
  assert.ok(r.compileMs >= 0 && r.forkMs >= 0 && r.wallMs >= r.forkMs);
  assert.equal(boxes.size, 2);
  const aPaths = log.filter((l) => l.name === "lab-universes-a").map((l) => l.path);
  assert.deepEqual(aPaths, ["/files/phys.c", "/exec", "/exec", "/snapshot/take"]);
});

test("runUniversesLab run action skips fork and clamps inputs", async () => {
  const { env, boxes } = makeEnv();
  const r = await runUniversesLab({ env, action: "run", gravityA: -99, gravityB: 99, frames: 1000 });
  assert.equal(r.universeB, null);
  assert.equal(r.forkMs, 0);
  assert.equal(r.divergence, 0);
  assert.equal(r.gravityA, -25);
  assert.equal(r.gravityB, 25);
  assert.equal(r.framesCount, 60);
  assert.equal(boxes.size, 1);
  const low = await runUniversesLab({ env, action: "run", frames: 1 });
  assert.equal(low.framesCount, 8);
  const nan = await runUniversesLab({ env, action: "run", gravityA: "abc", frames: "x" });
  assert.equal(nan.gravityA, -9.81);
  assert.equal(nan.framesCount, 36);
});

test("runUniversesLab fails closed", async () => {
  await assert.rejects(runUniversesLab({ env: {} }), /SPORE/);
  await assert.rejects(runUniversesLab({}), /SPORE/);
  const { env, log } = makeEnv({ compileExit: 1 });
  await assert.rejects(runUniversesLab({ env, action: "fork" }), /tcc compilation failed: boom/);
  assert.ok(!log.some((l) => l.path === "/snapshot/take"));
});
