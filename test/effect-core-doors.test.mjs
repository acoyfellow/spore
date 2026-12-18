import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Effect, Layer } from "effect";
import { buildDoorsDiscovery, buildOpenApiSpec } from "../src/core/openapi.mjs";
import { getOperationDefinitions, runSporeOperation, SPORE_OPERATIONS, SporeBox } from "../src/core/service.mjs";
import { parseWsFrame } from "../src/doors/ws-ssh.mjs";
import { handleMcpRequest, MCP_TOOLS, PREVIEW_MCP_TOOLS } from "../src/mcp.mjs";

describe("Effect v4 SporeBox core & front doors", () => {
  it("exposes all 30 operations with generated JSON schemas in MCP and OpenAPI", () => {
    assert.equal(SPORE_OPERATIONS.length, 30);
    assert.equal(MCP_TOOLS.length, 30);
    const defs = getOperationDefinitions();
    const names = new Set(defs.map((d) => d.name));
    for (const expected of [
      "exec",
      "eval_js",
      "read_file",
      "write_file",
      "list_files",
      "mount_repo",
      "repo_diff",
      "list_spores",
      "language_exec",
      "bins_status",
      "history",
      "rewind",
      "fork",
      "race",
      "receipts",
      "amber",
      "reset",
      "net_policy",
      "net_fetch",
      "warm_bins",
      "r2_status",
      "snapshot_save",
      "snapshot_restore",
      "swarm",
      "mcpfs_status",
      "mcpfs_mount",
      "semguard_check",
      "mcpfs_mint_passport",
      "scout_check",
      "browser_action",
    ]) {
      assert.ok(names.has(expected), `missing operation ${expected}`);
    }
    const execTool = defs.find((d) => d.name === "exec");
    assert.equal(execTool.inputSchema.type, "object");
    assert.ok(execTool.inputSchema.properties.cmd);
    assert.ok(execTool.inputSchema.properties.semguardGate);
    assert.ok(execTool.inputSchema.required.includes("cmd"));

    const spec = buildOpenApiSpec("https://spore.customer0.dev");
    assert.ok(spec.openapi.startsWith("3.1"));
    assert.ok(spec.paths["/api/exec"]);
    assert.ok(spec.paths["/api/repo/mount"]);
    assert.ok(spec.paths["/api/bins/status"]);
    assert.ok(spec.paths["/api/receipts/verify"]);
    assert.ok(spec.paths["/api/net/fetch"]);
    assert.ok(spec.paths["/api/snapshot/save"]);
    assert.ok(spec.paths["/api/swarm"]);
    assert.ok(spec.paths["/api/mcpfs/mount"]);
    assert.ok(spec.paths["/api/semguard/check"]);
    assert.ok(spec.paths["/api/mcpfs/passport"]);
    assert.ok(spec.paths["/api/scout"]);
    assert.ok(spec.paths["/api/browser"]);

    const discovery = buildDoorsDiscovery("https://spore.customer0.dev");
    assert.equal(discovery.doors.mcp.tools, 30);
    assert.equal(discovery.doors.ws_ssh.url, "wss://spore.customer0.dev/ws?box=demo");
  });

  it("validates inputs and fails with typed SporeError through Effect layer", async () => {
    const calls = [];
    const testLayer = Layer.succeed(SporeBox, {
      exec: (input) => {
        calls.push(["exec", input]);
        return Effect.succeed({ status: 200, body: { ok: true, stdout: "hi\n" } });
      },
      mountRepo: (input) => {
        calls.push(["mountRepo", input]);
        return Effect.succeed({ status: 200, body: { ok: true, repo: input.repo } });
      },
    });

    const okRes = await Effect.runPromise(
      runSporeOperation("exec", { cmd: "echo hi", shadow: true }).pipe(Effect.provide(testLayer))
    );
    assert.equal(okRes.status, 200);
    assert.equal(okRes.body.stdout, "hi\n");
    assert.equal(calls.length, 1);

    const mountRes = await Effect.runPromise(
      runSporeOperation("mount_repo", { repo: "acoyfellow/spore" }).pipe(Effect.provide(testLayer))
    );
    assert.equal(mountRes.body.repo, "acoyfellow/spore");

    await assert.rejects(
      Effect.runPromise(runSporeOperation("exec", { cmd: 123 }).pipe(Effect.provide(testLayer))),
      (err) => err?.code === "INVALID_INPUT"
    );

    await assert.rejects(
      Effect.runPromise(runSporeOperation("no_such_op", {}).pipe(Effect.provide(testLayer))),
      (err) => err?.code === "UNKNOWN_OPERATION"
    );
  });

  it("parses WebSocket JSON, colon shortcuts, and raw shell lines cleanly", () => {
    assert.deepEqual(parseWsFrame('{"id":7,"op":"bins_status","input":{}}'), {
      kind: "op",
      id: 7,
      op: "bins_status",
      input: {},
    });
    assert.deepEqual(parseWsFrame('{"cmd":"uname -a","shadow":true}'), {
      kind: "op",
      id: null,
      op: "exec",
      input: { cmd: "uname -a", shadow: true },
    });
    assert.deepEqual(parseWsFrame(":mount acoyfellow/spore main"), {
      kind: "op",
      id: null,
      op: "mount_repo",
      input: { repo: "acoyfellow/spore", ref: "main" },
    });
    assert.deepEqual(parseWsFrame("exit"), { kind: "exit" });
    assert.deepEqual(parseWsFrame("ls /opt/spore"), {
      kind: "op",
      id: null,
      op: "exec",
      input: { cmd: "ls /opt/spore" },
    });
  });

  it("serves all core tools via MCP and routes new tools through the same core", async () => {
    const fakeEnv = {
      SPORE: {
        idFromName: (name) => name,
        get: () => ({
          fetch: async (req) => {
            const u = new URL(req.url);
            if (u.pathname === "/bins/status") {
              return Response.json({ ok: true, source: "r2", totalBins: 14, fetched: 0 });
            }
            return Response.json({ ok: true, path: u.pathname });
          },
        }),
      },
    };
    const url = new URL("https://spore.customer0.dev/mcp?box=core-test");

    const listRes = await handleMcpRequest(
      new Request(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
      fakeEnv,
      url
    );
    const listJson = await listRes.json();
    assert.equal(listJson.result.tools.length, MCP_TOOLS.length + PREVIEW_MCP_TOOLS.length);

    const sgRes = await handleMcpRequest(
      new Request(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: { name: "semguard_check", arguments: { root: "/workspace" } },
        }),
      }),
      fakeEnv,
      url
    );
    const sgJson = await sgRes.json();
    assert.equal(sgJson.result.structuredContent.path, "/semguard/check");

    const sporesRes = await handleMcpRequest(
      new Request(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "list_spores", arguments: {} },
        }),
      }),
      fakeEnv,
      url
    );
    const sporesJson = await sporesRes.json();
    assert.equal(sporesJson.result.structuredContent.count, 23);
    assert.deepEqual(sporesJson.result.structuredContent.spores.filter(s=>s.language).map(s=>s.id), ["blood","ultra","zero","rattle"]);

    const binsRes = await handleMcpRequest(
      new Request(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "bins_status", arguments: {} },
        }),
      }),
      fakeEnv,
      url
    );
    const binsJson = await binsRes.json();
    assert.equal(binsJson.result.structuredContent.source, "r2");
  });
});
