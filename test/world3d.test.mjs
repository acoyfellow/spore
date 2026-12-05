import test from "node:test";
import assert from "node:assert/strict";
import { createAuthoritativeWorld, applyWorldMcpTool, runWorld3dLab } from "../src/spores/world3d.mjs";

function mockEnv() {
  const calls = [];
  const files = {};
  const SPORE = {
    idFromName: (n) => n,
    get: () => ({
      fetch: async (req) => {
        const url = new URL(req.url);
        const body = req.method === "GET" ? "" : await req.text();
        calls.push({ method: req.method, path: url.pathname, body });
        if (url.pathname.startsWith("/files/")) files[url.pathname.slice(7)] = body;
        if (url.pathname === "/snapshot/take") return Response.json({ ok: true, generation: calls.length });
        if (url.pathname === "/snapshot/restore") return Response.json({ ok: true, rewindMs: 7 });
        return Response.json({ ok: true });
      },
    }),
  };
  return { env: { SPORE }, calls, files };
}

test("move rejects walls and bounds without changing pose", () => {
  const w = createAuthoritativeWorld();
  const r = applyWorldMcpTool(w, "move", { dir: "N" });
  assert.equal(r.ok, false);
  assert.equal(r.blocked, "wall");
  assert.deepEqual([w.agent.x, w.agent.z], [1, 1]);
  assert.equal(applyWorldMcpTool(w, "move", { dir: "Q" }).ok, false);
  assert.equal(applyWorldMcpTool(w, "fly", {}).ok, false);
  assert.equal(applyWorldMcpTool(null, "look").ok, false);
});

test("raycast hits wall at exact distance and reports endpoints", () => {
  const w = createAuthoritativeWorld();
  const east = applyWorldMcpTool(w, "raycast", { dx: 1, dz: 0 });
  assert.equal(east.hitKind, "wall");
  assert.equal(east.hitDistance, 7);
  assert.deepEqual(east.to, { x: 8, y: 1, z: 1 });
  const west = applyWorldMcpTool(w, "raycast", { dx: -1, dz: 0 });
  assert.equal(west.hitDistance, 1);
  assert.equal(applyWorldMcpTool(w, "raycast", { dx: 0, dz: 0 }).ok, false);
  w.agent.x = 7;
  w.agent.z = 1;
  const south = applyWorldMcpTool(w, "raycast", { dx: 0, dz: 1 });
  assert.equal(south.hitKind, "goal");
  assert.equal(south.hitDistance, 6);
});

test("look hides unrevealed traps then shows revealed ones", () => {
  const w = createAuthoritativeWorld();
  w.agent.x = 3;
  w.agent.z = 2;
  const hidden = applyWorldMcpTool(w, "look", { radius: 2 }).cells.find((c) => c.x === 3 && c.z === 1);
  assert.equal(hidden.kind, "open");
  w.revealed.push({ x: 3, z: 1 });
  const shown = applyWorldMcpTool(w, "look", { radius: 2 }).cells.find((c) => c.x === 3 && c.z === 1);
  assert.equal(shown.kind, "trap");
});

test("trap trigger and goal reach set status", () => {
  const w = createAuthoritativeWorld();
  w.agent.x = 2;
  const r = applyWorldMcpTool(w, "move", { dir: "E" });
  assert.equal(r.event, "trap");
  assert.equal(w.agent.status, "TRAPPED");
  assert.equal(w.agent.hp, 0);
  assert.deepEqual(w.triggeredTrap, { x: 3, z: 1 });
  assert.equal(applyWorldMcpTool(w, "move", { dir: "E" }).ok, false);
  const g = createAuthoritativeWorld();
  g.agent.x = 7;
  g.agent.z = 6;
  assert.equal(applyWorldMcpTool(g, "move", { dir: "S" }).event, "goal");
  assert.equal(g.agent.status, "GOAL_REACHED");
});

test("world is deterministic and JSON round-trips", () => {
  const a = createAuthoritativeWorld(3);
  assert.deepEqual(JSON.parse(JSON.stringify(a)), createAuthoritativeWorld(3));
  assert.notDeepEqual(a.heights, createAuthoritativeWorld(4).heights);
});

test("lab rewinds on trap through real DO endpoints and reaches goal", async () => {
  const { env, calls, files } = mockEnv();
  const out = await runWorld3dLab({ env });
  assert.equal(out.ok, true);
  assert.equal(out.reachedGoal, true);
  assert.equal(out.llmCallsUsed, 0);
  assert.equal(out.zeroContainers, true);
  assert.ok(out.rewindCount >= 1);
  assert.equal(out.rewindMs, out.rewindCount * 7);
  const paths = calls.map((c) => `${c.method} ${c.path}`);
  assert.ok(paths.includes("PUT /files/world.json"));
  assert.ok(paths.includes("PUT /files/mcp-world-tools.json"));
  assert.ok(paths.includes("POST /snapshot/take"));
  assert.equal(paths.filter((p) => p === "POST /snapshot/restore").length, out.rewindCount);
  const manifest = JSON.parse(files["mcp-world-tools.json"]);
  assert.equal(manifest.mount, "/mnt/mcp/world");
  const finalWorld = JSON.parse(files["world.json"]);
  assert.equal(finalWorld.agent.status, "GOAL_REACHED");
  assert.ok(finalWorld.revealed.length >= 1);
  const trapSteps = out.steps.filter((s) => s.event === "trap");
  assert.equal(trapSteps.length, out.rewindCount);
  assert.ok(trapSteps.every((s) => s.rewindMs === 7));
  const restored = out.steps.indexOf(trapSteps[0]);
  assert.equal(out.steps[restored + 1].pose.status, "EXPLORING");
  assert.equal(out.steps[restored + 1].pose.hp, 100);
  const trapped = new Set(out.world.revealed.map((t) => `${t.x},${t.z}`));
  const visited = out.steps.filter((s) => s.tool === "move" && s.event === "moved").map((s) => `${s.pose.x},${s.pose.z}`);
  assert.ok(visited.every((v) => !trapped.has(v)));
});

test("lab fails closed without env.SPORE and on restore failure", async () => {
  await assert.rejects(runWorld3dLab({ env: {} }), /env.SPORE/);
  await assert.rejects(runWorld3dLab({}), /env.SPORE/);
  const { env } = mockEnv();
  const inner = env.SPORE.get;
  env.SPORE.get = () => {
    const stub = inner();
    return {
      fetch: async (req) =>
        new URL(req.url).pathname === "/snapshot/restore" ? Response.json({ ok: false }) : stub.fetch(req),
    };
  };
  await assert.rejects(runWorld3dLab({ env }), /restore failed/);
});
