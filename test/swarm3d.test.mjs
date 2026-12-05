import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SWARM_BOXES, buildSwarm3dMap, runSwarm3dLab } from "../src/spores/swarm3d.mjs";

function mockEnv(calls = []) {
  const stores = new Map();
  return {
    SPORE: {
      idFromName: (name) => name,
      get: (box) => ({
        fetch: async (req) => {
          const url = new URL(req.url);
          calls.push({ box, path: url.pathname, method: req.method });
          const files = stores.get(box) ?? new Map();
          stores.set(box, files);
          if (url.pathname.startsWith("/files/") && req.method === "PUT") {
            files.set(url.pathname.slice(7), await req.text());
            return new Response("ok");
          }
          if (url.pathname === "/files") {
            return Response.json({ files: [...files].map(([name, body]) => ({ name, size: body.length })) });
          }
          if (url.pathname === "/status") return Response.json({ memBytes: 1024, uptimeMs: 50 });
          if (url.pathname === "/exec") return Response.json({ stdout: "PID COMMAND\n1 init\n2 sh\n" });
          return new Response("nope", { status: 404 });
        },
      }),
    },
  };
}

const snaps = [
  { box: "a", files: [{ name: "x", size: 10 }, "y"], processes: ["init"], memBytes: 5, uptimeMs: 7 },
  { box: "b", files: [], processes: [] },
  { box: "c", files: ["z"], processes: ["p", "q"] },
];

test("layout is deterministic with ptyBox on every node", () => {
  const one = buildSwarm3dMap(snaps);
  assert.deepEqual(one, buildSwarm3dMap(JSON.parse(JSON.stringify(snaps))));
  assert.ok(one.nodes.every((n) => n.ptyBox === n.box));
  assert.equal(one.nodes.filter((n) => n.kind === "file").length, 3);
  assert.equal(one.nodes.filter((n) => n.kind === "process").length, 3);
  assert.equal(one.links.length, 3);
  const a = one.islands[0];
  assert.equal(a.ptyPath, "/dev/pts/0");
  assert.equal(a.memBytes, 5);
  assert.equal(Math.hypot(a.x, a.z), 8);
});

test("islands do not overlap and empty input is safe", () => {
  const { islands } = buildSwarm3dMap(snaps);
  for (let i = 0; i < islands.length; i++) {
    for (let j = i + 1; j < islands.length; j++) {
      assert.ok(Math.hypot(islands[i].x - islands[j].x, islands[i].z - islands[j].z) > 5);
    }
  }
  assert.deepEqual(buildSwarm3dMap(null), { islands: [], nodes: [], links: [] });
});

test("runSwarm3dLab probes real DOs and seeds empty boxes", async () => {
  const calls = [];
  const res = await runSwarm3dLab({ env: mockEnv(calls) });
  assert.equal(res.ok, true);
  assert.deepEqual(res.boxes, [...DEFAULT_SWARM_BOXES]);
  assert.equal(res.boxCount, 3);
  assert.equal(res.totalFiles, 6);
  assert.equal(res.totalProcesses, 6);
  assert.equal(res.zeroContainers, true);
  assert.ok(res.map.islands.every((i) => i.memBytes === 1024 && i.uptimeMs === 50));
  for (const p of ["/files", "/status", "/exec"]) assert.ok(calls.some((c) => c.path === p));
  assert.ok(calls.some((c) => c.method === "PUT"));
});

test("seedWorkspace false does not write", async () => {
  const calls = [];
  const res = await runSwarm3dLab({ env: mockEnv(calls), seedWorkspace: false });
  assert.equal(res.totalFiles, 0);
  assert.ok(!calls.some((c) => c.method === "PUT"));
});

test("adversarial names rejected and boxes capped at 6", async () => {
  const names = ["../etc", "__proto__", "%2e%2e", "a/b", "", 5, "ok-1", "ok-1", "b2", "b3", "b4", "b5", "b6", "b7"];
  const res = await runSwarm3dLab({ env: mockEnv(), boxes: names });
  assert.deepEqual(res.boxes, ["ok-1", "b2", "b3", "b4", "b5", "b6"]);
  const none = await runSwarm3dLab({ env: mockEnv(), boxes: ["../etc", "__proto__"] });
  assert.equal(none.boxCount, 0);
});

test("fails closed without env.SPORE", async () => {
  await assert.rejects(runSwarm3dLab({ env: {} }), /env\.SPORE/);
  await assert.rejects(runSwarm3dLab({ env: undefined }));
});

test("survives failing DO responses", async () => {
  const env = { SPORE: { idFromName: (n) => n, get: () => ({ fetch: async () => { throw new Error("down"); } }) } };
  const res = await runSwarm3dLab({ env, boxes: ["x1"] });
  assert.equal(res.totalFiles, 0);
  assert.equal(res.boxCount, 1);
});
