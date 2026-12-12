import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mcpToolTargetOptions, resolveAuthenticatedMcpBox } from "../src/public-mcp-gate.mjs";
import { handleMcpRequest } from "../src/mcp.mjs";

const REGISTRY = new Map([
  ["rig", { doName: "u-cc5eaacd--rig", owner: "acoyfellow@customer0.dev", visibility: "public" }],
  ["rig--br-step-1", { doName: "u-cc5eaacd--rig--br-step-1", owner: "acoyfellow@customer0.dev", visibility: "private" }],
]);

function fakeResolveTarget(callerEmail) {
  const calls = [];
  const resolve = async (name, options) => {
    calls.push({ name, options });
    const rec = REGISTRY.get(name);
    if (!rec) {return { ok: true, box: name, record: null };}
    const isOwner = callerEmail === rec.owner;
    if (rec.visibility === "private" && !isOwner) {
      return { ok: false, status: callerEmail ? 403 : 401, code: "FORBIDDEN_PRIVATE_BOX", error: "private" };
    }
    if (options?.requireWrite && !isOwner) {
      return { ok: false, status: 403, code: "FORBIDDEN_NOT_OWNER", error: "owner only" };
    }
    return { ok: true, box: rec.doName, record: rec };
  };
  return { resolve, calls };
}

function fakeEnvRecordingDoNames() {
  const opened = [];
  const files = new Map([
    ["u-cc5eaacd--rig", [{ path: "/README.md", kind: "file", size: 1482 }]],
  ]);
  return {
    opened,
    env: {
      SPORE: {
        idFromName: (name) => name,
        get: (id) => ({
          fetch: async (req) => {
            opened.push(id);
            const u = new URL(req.url);
            const workspaceFiles = files.get(id) || [];
            if (u.pathname.startsWith("/toolshed")) {
              return Response.json({ ok: true, tools: [] });
            }
            return Response.json({ ok: true, files: workspaceFiles });
          },
        }),
      },
    },
  };
}

describe("Authenticated /mcp routes ?box=<name> to the registered Durable Object", () => {
  it("resolves the friendly name through the registry, the same way /api/files does", async () => {
    const { resolve, calls } = fakeResolveTarget("acoyfellow@customer0.dev");
    const rig = await resolveAuthenticatedMcpBox({ rawBox: "rig", resolveTarget: resolve });
    assert.equal(rig.ok, true);
    assert.equal(rig.doName, "u-cc5eaacd--rig");
    assert.equal(calls[0].name, "rig");
    assert.deepEqual(calls[0].options, { action: "read" });

    const branch = await resolveAuthenticatedMcpBox({ rawBox: "rig--br-step-1", resolveTarget: resolve });
    assert.equal(branch.doName, "u-cc5eaacd--rig--br-step-1");
  });

  it("handleMcpRequest opens the resolved DO, never the bare friendly-name DO", async () => {
    const { resolve } = fakeResolveTarget("acoyfellow@customer0.dev");
    const route = await resolveAuthenticatedMcpBox({ rawBox: "rig", resolveTarget: resolve });
    const routedUrl = new URL("https://spore.test/mcp?box=rig");
    routedUrl.searchParams.set("box", route.doName);
    const { env, opened } = fakeEnvRecordingDoNames();
    const req = new Request(routedUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_files", arguments: {} } }),
    });
    const res = await handleMcpRequest(req, env, routedUrl, { authorizeTool: async () => ({ allow: true }) });
    const body = await res.json();
    assert.ok(opened.length > 0);
    assert.ok(opened.every((name) => name === "u-cc5eaacd--rig"), JSON.stringify(opened));
    assert.ok(!opened.includes("rig"));
    assert.match(JSON.stringify(body), /README\.md/);
  });

  it("denies a signed-in non-owner on a private box before any DO is opened", async () => {
    const { resolve } = fakeResolveTarget("stranger@example.com");
    const res = await resolveAuthenticatedMcpBox({ rawBox: "rig--br-step-1", resolveTarget: resolve });
    assert.equal(res.ok, false);
    assert.equal(res.status, 403);
  });

  it("denies an empty box and propagates resolver 401s", async () => {
    const { resolve } = fakeResolveTarget("");
    assert.equal((await resolveAuthenticatedMcpBox({ rawBox: "", resolveTarget: resolve })).status, 400);
    assert.equal((await resolveAuthenticatedMcpBox({ rawBox: "rig--br-step-1", resolveTarget: resolve })).status, 401);
  });

  it("mutating MCP tools are re-checked with requireWrite so non-owners cannot write a public box", async () => {
    assert.deepEqual(mcpToolTargetOptions("read"), { action: "read" });
    assert.deepEqual(mcpToolTargetOptions("git_read"), { action: "git_read" });
    for (const action of ["exec", "write", "append_log", "record_verdict", "merge"]) {
      assert.equal(mcpToolTargetOptions(action).requireWrite, true, action);
      assert.equal(mcpToolTargetOptions(action).action, action);
    }
    const { resolve } = fakeResolveTarget("stranger@example.com");
    const readPublic = await resolve("rig", mcpToolTargetOptions("read"));
    assert.equal(readPublic.ok, true);
    const writePublic = await resolve("rig", mcpToolTargetOptions("write"));
    assert.equal(writePublic.ok, false);
    assert.equal(writePublic.status, 403);
  });
});

describe("Admin orphan-DO cleanup is admin-only and never touches registered workspaces", async () => {
  const { evaluateOrphanDoAccess } = await import("../src/public-mcp-gate.mjs");
  const admin = { authenticated: true, authMode: "git-token", user: { email: "a@x", isAdmin: true } };

  it("denies anonymous, non-admins and crew passports", () => {
    assert.equal(evaluateOrphanDoAccess({ identity: null, name: "rig" }).status, 401);
    assert.equal(
      evaluateOrphanDoAccess({ identity: { authenticated: true, user: { isAdmin: false } }, name: "rig" }).status,
      403
    );
    assert.equal(
      evaluateOrphanDoAccess({ identity: { ...admin, authMode: "crew-passport" }, name: "rig" }).allow,
      false
    );
  });

  it("refuses registered workspace DOs, registry DOs and path-like names", () => {
    const reg = evaluateOrphanDoAccess({ identity: admin, name: "u-cc5eaacd--rig", registeredDoNames: ["u-cc5eaacd--rig"] });
    assert.equal(reg.allow, false);
    assert.equal(reg.code, "DO_IS_REGISTERED");
    assert.equal(evaluateOrphanDoAccess({ identity: admin, name: "__spore_registry__" }).allow, false);
    assert.equal(evaluateOrphanDoAccess({ identity: admin, name: "a/b" }).allow, false);
    assert.equal(evaluateOrphanDoAccess({ identity: admin, name: "" }).allow, false);
  });

  it("allows an admin to address a bare unregistered DO", () => {
    assert.equal(evaluateOrphanDoAccess({ identity: admin, name: "rig" }).allow, true);
  });
});
