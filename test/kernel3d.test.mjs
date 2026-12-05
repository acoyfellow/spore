import test from "node:test";
import assert from "node:assert/strict";
import {
  KERNEL3D_PRESETS,
  buildKernel3dGraph,
  runKernel3dLab,
  createKernel3dStream,
} from "../src/spores/kernel3d.mjs";

const kwtel = {
  stdout: "ok",
  stderr: "",
  exitCode: 0,
  kernel: {
    execs: 2,
    sockets: 0,
    networkAttempts: 0,
    syscalls: { top: [{ name: "openat", count: 5 }, { name: "read", count: 3 }] },
  },
};

const mockEnv = (execResult, calls = []) => ({
  SPORE: {
    idFromName: (name) => name,
    get: () => ({
      fetch: async (req) => {
        const url = new URL(req.url);
        calls.push(`${req.method} ${url.pathname}`);
        if (url.pathname === "/exec") return Response.json(execResult);
        if (url.pathname === "/files") return Response.json({ files: [{ path: "/workspace/a.txt", size: 3 }] });
        if (url.pathname === "/status") return Response.json({ mcp: ["github"] });
        if (url.pathname === "/traces") return Response.json({ traces: [{ syscall: "write", path: "/workspace/a.txt", ts: 9 }] });
        return new Response("no", { status: 404 });
      },
    }),
  },
});

test("presets are frozen and include exfil command", () => {
  assert.ok(Object.isFrozen(KERNEL3D_PRESETS));
  assert.deepEqual(KERNEL3D_PRESETS.map((p) => p.id), ["probe-ls", "compile-hello", "taint-exfil"]);
  assert.match(KERNEL3D_PRESETS[2].cmd, /evil\.example\/leak \|\| echo BLOCKED$/);
});

test("graph has process/file/mount nodes and packets, deterministic", () => {
  const input = { box: "b", files: ["/workspace/a.txt"], mcpServers: ["github"], execResult: kwtel, traces: [{ syscall: "write", path: "/workspace/a.txt", ts: 9 }] };
  const g = buildKernel3dGraph(input);
  const kinds = new Set(g.nodes.map((n) => n.kind));
  assert.ok(kinds.has("process") && kinds.has("file") && kinds.has("mount"));
  assert.equal(g.shieldActive, false);
  assert.equal(g.syscallTotal, 9);
  assert.ok(g.packets.some((p) => p.syscall === "write" && p.to === "file:/workspace/a.txt"));
  assert.deepEqual(buildKernel3dGraph(input), g);
  assert.match(g.bitboardHex, /^[0-9a-f]{16}$/);
  assert.equal(new Set(g.nodes.map((n) => n.id)).size, g.nodes.length);
  assert.ok(g.edges.every((e) => g.nodes.some((n) => n.id === e.to)));
});

test("taint-exfil shields process and blocks network packets", () => {
  const exec = {
    ...kwtel,
    stderr: "wget: EPERM",
    kernel: { ...kwtel.kernel, networkAttempts: 1, syscalls: { top: [["connect", 2]] } },
  };
  const g = buildKernel3dGraph({ box: "b", execResult: exec });
  assert.equal(g.shieldActive, true);
  assert.equal(g.nodes.find((n) => n.kind === "process").shielded, true);
  assert.ok(g.packets.some((p) => p.syscall === "connect" && p.blocked));
  for (const flag of [{ warden: { blocked: true } }, { kernelAudit: { blocked: true } }, { kwWardenDenies: ["x"] }]) {
    assert.equal(buildKernel3dGraph({ box: "b", execResult: flag }).shieldActive, true);
  }
  assert.equal(buildKernel3dGraph({ box: "b", execResult: { kwWardenDenies: [] } }).shieldActive, false);
});

test("graph tolerates corrupt input", () => {
  const g = buildKernel3dGraph({ box: "b", files: [null, 5, ""], mcpServers: [{}], execResult: "junk", traces: "junk" });
  assert.equal(g.nodes.filter((n) => n.kind === "file").length, 0);
  assert.equal(g.syscallTotal, 0);
});

test("runKernel3dLab calls exec/files/status/traces and fails closed", async () => {
  const calls = [];
  const out = await runKernel3dLab({ env: mockEnv(kwtel, calls), preset: "probe-ls" });
  assert.equal(out.ok, true);
  assert.equal(out.zeroContainers, true);
  assert.equal(out.cmd, "ls -la /workspace /mnt/mcp && uname -a");
  assert.equal(out.stdout, "ok");
  for (const c of ["POST /exec", "GET /files", "GET /status", "GET /traces"]) assert.ok(calls.includes(c), c);
  assert.ok(out.graph.nodes.some((n) => n.id === "mount:/mnt/mcp/github"));
  assert.ok(out.execMs >= 0 && out.wallMs >= out.execMs);
  const custom = await runKernel3dLab({ env: mockEnv(kwtel), cmd: "echo hi" });
  assert.equal(custom.cmd, "echo hi");
  await assert.rejects(runKernel3dLab({ env: {}, cmd: "ls" }), /SPORE/);
  await assert.rejects(runKernel3dLab({ env: mockEnv(kwtel), preset: "nope" }), /unknown preset/);
  const failing = { SPORE: { idFromName: (n) => n, get: () => ({ fetch: async () => new Response("x", { status: 500 }) }) } };
  await assert.rejects(runKernel3dLab({ env: failing, cmd: "ls" }), /500/);
});

test("stream emits parseable graph event and stops on abort", async () => {
  const controller = new AbortController();
  const res = await createKernel3dStream({ env: mockEnv(kwtel), signal: controller.signal });
  assert.equal(res.headers.get("content-type"), "text/event-stream");
  assert.equal(res.headers.get("cache-control"), "no-store");
  const reader = res.body.getReader();
  const { value } = await reader.read();
  const text = new TextDecoder().decode(value);
  assert.ok(text.startsWith("event: graph\ndata: "));
  const graph = JSON.parse(text.slice("event: graph\ndata: ".length).trim());
  assert.ok(graph.nodes.some((n) => n.kind === "process"));
  controller.abort();
  const end = await reader.read();
  assert.equal(end.done, true);
  await assert.rejects(createKernel3dStream({ env: {} }), /SPORE/);
});

test("stream already-aborted signal closes immediately", async () => {
  const controller = new AbortController();
  controller.abort();
  const res = await createKernel3dStream({ env: mockEnv(kwtel), signal: controller.signal });
  const end = await res.body.getReader().read();
  assert.equal(end.done, true);
});
