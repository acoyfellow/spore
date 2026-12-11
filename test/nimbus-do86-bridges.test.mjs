import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bootDo86Machine,
  getDo86Catalog,
  getDo86Health,
  getDo86MachineInfo,
  hasDo86Engine,
  normalizeDo86MachineId,
  runDo86MachineAction,
} from "../src/do86-bridge.mjs";
import {
  execNimbusCommand,
  getNimbusHealth,
  getNimbusStatus,
  hasNimbusEngine,
  normalizeNimbusSandboxId,
  readNimbusPath,
  runNimbusCode,
  writeNimbusFile,
} from "../src/nimbus-bridge.mjs";

describe("Nimbus and do86 service binding bridges", () => {
  it("degrades cleanly when NIMBUS and DO86 are unbound", async () => {
    assert.equal(hasNimbusEngine({}), false);
    assert.equal(hasDo86Engine({}), false);

    const nHealth = await getNimbusHealth({});
    assert.equal(nHealth.ok, true);
    assert.equal(nHealth.bound, false);

    const nExec = await execNimbusCommand({}, "demo", { command: "echo hi" });
    assert.equal(nExec.ok, false);
    assert.equal(nExec.status, 503);

    const dHealth = await getDo86Health({});
    assert.equal(dHealth.ok, true);
    assert.equal(dHealth.bound, false);

    const dBoot = await bootDo86Machine({}, "demo", { os: "linux" });
    assert.equal(dBoot.ok, false);
    assert.equal(dBoot.status, 503);

    assert.equal(normalizeNimbusSandboxId("  My Box/1  "), "my-box-1");
    assert.equal(normalizeDo86MachineId("a"), "sp-a");
  });

  it("proxies Nimbus POSIX exec, runCode, files, and status when bound", async () => {
    const env = {
      NIMBUS: {
        async fetch(req) {
          const u = new URL(req.url);
          if (u.pathname === "/health") {
            return Response.json({
              ok: true,
              worker: "spore-nimbus",
              engine: "nimbus-posix-do",
              persistent: true,
              features: ["node-workerd", "python-wasi"],
            });
          }
          if (u.pathname === "/spore/demo-box/exec" && req.method === "POST") {
            const body = await req.json();
            return Response.json({
              ok: true,
              id: "demo-box",
              persistent: true,
              deleted: false,
              command: body.command,
              exitCode: 0,
              stdout: "hello from nimbus\n",
              stderr: "",
              durationMs: 12,
            });
          }
          if (u.pathname === "/spore/demo-box/run" && req.method === "POST") {
            const body = await req.json();
            return Response.json({
              ok: true,
              id: "demo-box",
              persistent: true,
              language: body.language,
              exitCode: 0,
              stdout: "42\n",
              stderr: "",
              durationMs: 9,
            });
          }
          if (u.pathname === "/spore/demo-box/files" && req.method === "PUT") {
            const text = await req.text();
            return Response.json({
              ok: true,
              id: "demo-box",
              path: u.searchParams.get("path"),
              bytes: text.length,
              persistent: true,
            });
          }
          if (u.pathname === "/spore/demo-box/files" && req.method === "GET") {
            return Response.json({
              ok: true,
              id: "demo-box",
              path: u.searchParams.get("path"),
              type: "file",
              size: 5,
              content: "hello",
            });
          }
          if (u.pathname === "/spore/demo-box/status") {
            return Response.json({
              ok: true,
              id: "demo-box",
              persistent: true,
              deleted: false,
              engine: "nimbus-posix-do",
              processes: [],
              ports: [],
              runtimes: ["node", "python"],
            });
          }
          return new Response("Not Found", { status: 404 });
        },
      },
    };

    const health = await getNimbusHealth(env);
    assert.equal(health.ok, true);
    assert.equal(health.bound, true);
    assert.equal(health.persistent, true);

    const exec = await execNimbusCommand(env, "demo-box", { command: "echo hi" });
    assert.equal(exec.ok, true);
    assert.equal(exec.exitCode, 0);
    assert.equal(exec.stdout, "hello from nimbus\n");

    const run = await runNimbusCode(env, "demo-box", { language: "javascript", code: "console.log(42)" });
    assert.equal(run.ok, true);
    assert.equal(run.stdout, "42\n");

    const written = await writeNimbusFile(env, "demo-box", "/home/user/hi.txt", "hello");
    assert.equal(written.ok, true);
    assert.equal(written.bytes, 5);

    const read = await readNimbusPath(env, "demo-box", "/home/user/hi.txt");
    assert.equal(read.ok, true);
    assert.equal(read.content, "hello");

    const status = await getNimbusStatus(env, "demo-box");
    assert.equal(status.ok, true);
    assert.equal(status.persistent, true);
  });

  it("proxies do86 x86 catalog, boot, info, and actions and rejects unknown actions", async () => {
    const env = {
      DO86: {
        async fetch(req) {
          const u = new URL(req.url);
          if (u.pathname === "/health") {
            return Response.json({
              ok: true,
              worker: "spore-do86",
              engine: "stratum-v86-wasm",
              persistent: true,
              catalogCount: 25,
            });
          }
          if (u.pathname === "/api/catalog") {
            return Response.json({
              ok: true,
              systems: [{ id: "linux", name: "Linux 6.8", group: "Featured", memoryMb: 64 }],
            });
          }
          if (u.pathname === "/api/snapshots") {
            return Response.json(["linux"]);
          }
          if (u.pathname === "/api/machines/sp-demo-x86" && req.method === "POST") {
            return Response.json({
              spec: { name: "Linux 6.8", memoryMb: 64, cpus: 1, boot: "disk" },
            });
          }
          if (u.pathname === "/api/machines/sp-demo-x86" && req.method === "GET") {
            return Response.json({
              state: "running",
              os: "linux",
              memoryMb: 64,
            });
          }
          if (u.pathname === "/api/machines/sp-demo-x86/checkpoint" && req.method === "POST") {
            return new Response(null, { status: 204 });
          }
          return new Response("Not Found", { status: 404 });
        },
      },
    };

    const health = await getDo86Health(env);
    assert.equal(health.ok, true);
    assert.equal(health.catalogCount, 25);

    const catalog = await getDo86Catalog(env);
    assert.equal(catalog.ok, true);
    assert.equal(catalog.systems.length, 1);

    const booted = await bootDo86Machine(env, "demo-x86", { os: "linux" });
    assert.equal(booted.ok, true);
    assert.equal(booted.machineId, "sp-demo-x86");
    assert.equal(booted.persistent, true);

    const info = await getDo86MachineInfo(env, "demo-x86");
    assert.equal(info.ok, true);
    assert.equal(info.exists, true);

    const ckpt = await runDo86MachineAction(env, "demo-x86", "checkpoint");
    assert.equal(ckpt.ok, true);

    const badAction = await runDo86MachineAction(env, "demo-x86", "destroy");
    assert.equal(badAction.ok, false);
    assert.equal(badAction.status, 400);
  });
});
