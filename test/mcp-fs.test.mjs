import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { McpFs } from "../src/mcp-fs.mjs";

const ENC = new TextEncoder();
const DEC = new TextDecoder();

async function readAll(fs, path) {
  const st = await fs.getattr(path);
  const h = await fs.open(path);
  const bytes = await h.read(0, Math.max(st.size, 65536));
  await h.close();
  return DEC.decode(bytes);
}

describe("McpFs (Plan 9 /mnt/mcp)", () => {
  it("lists local peer MCP tools, exposes schema.json, and runs tool calls via echo > call", async () => {
    const fs = new McpFs();
    fs.registerLocalServer("peer", {
      description: "Sibling DO",
      rpc: async (req) => {
        if (req.method === "initialize") {
          return { jsonrpc: "2.0", id: req.id, result: { protocolVersion: "2025-03-26" } };
        }
        if (req.method === "tools/list") {
          return {
            jsonrpc: "2.0",
            id: req.id,
            result: {
              tools: [
                {
                  name: "echo_upper",
                  description: "Uppercase input text",
                  inputSchema: { type: "object", properties: { msg: { type: "string" } }, required: ["msg"] },
                },
              ],
            },
          };
        }
        if (req.method === "tools/call" && req.params?.name === "echo_upper") {
          const out = String(req.params?.arguments?.msg || "").toUpperCase();
          return {
            jsonrpc: "2.0",
            id: req.id,
            result: {
              content: [{ type: "text", text: out }],
              structuredContent: { echoed: out },
            },
          };
        }
        return { jsonrpc: "2.0", id: req.id, result: { resources: [] } };
      },
    });

    const root = await fs.readdir("/");
    assert.ok(root.some((e) => e.name === "peer" && e.type === "dir"));
    assert.ok(root.some((e) => e.name === "README" && e.type === "file"));

    const tools = await fs.readdir("/peer/tools");
    assert.deepEqual(
      tools.map((t) => t.name),
      ["echo_upper"]
    );

    const schemaText = await readAll(fs, "/peer/tools/echo_upper/schema.json");
    assert.equal(JSON.parse(schemaText).properties.msg.type, "string");

    await fs.truncate("/peer/tools/echo_upper/call", 0);
    const callHandle = await fs.open("/peer/tools/echo_upper/call");
    await callHandle.write(0, ENC.encode('{"msg":"hello plan 9"}'));
    await callHandle.close();

    const lastTxt = await readAll(fs, "/peer/tools/echo_upper/last.txt");
    assert.equal(lastTxt.trim(), "HELLO PLAN 9");
    const lastJson = JSON.parse(await readAll(fs, "/peer/tools/echo_upper/last.json"));
    assert.equal(lastJson.ok, true);
    assert.equal(lastJson.structuredContent.echoed, "HELLO PLAN 9");
  });

  it("mounts remote HTTPS MCP with host-side headers, blocks private hosts, and enforces taint cutoff", async () => {
    let tainted = false;
    let seenHostHeader = null;
    const fakeFetch = async (_url, init) => {
      seenHostHeader = init.headers.get("x-demo-host-header");
      const body = JSON.parse(init.body);
      if (body.method === "initialize") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: {} }), {
          headers: { "content-type": "application/json", "mcp-session-id": "sess-1" },
        });
      }
      if (body.method === "tools/list") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              tools: [{ name: "ping", description: "Ping remote", inputSchema: { type: "object", properties: {} } }],
            },
          }),
          { headers: { "content-type": "application/json" } }
        );
      }
      if (body.method === "tools/call") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: { content: [{ type: "text", text: "pong-remote" }] },
          }),
          { headers: { "content-type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { resources: [] } }), {
        headers: { "content-type": "application/json" },
      });
    };

    const fs = new McpFs({ isTainted: () => tainted, fetchImpl: fakeFetch });

    const privateAttempt = await fs.mountServer({
      name: "bad",
      url: "https:" + "//169.254.169.254/mcp",
    });
    assert.equal(privateAttempt.ok, false);
    assert.equal(privateAttempt.status, 403);

    const mounted = await fs.mountServer({
      name: "docs",
      url: "https:" + "//mcp.example.com/mcp",
      headers: { "x-demo-host-header": "host-only-tag-123" },
    });
    assert.equal(mounted.ok, true);
    assert.equal(mounted.toolCount, 1);

    const infoText = await readAll(fs, "/docs/info.json");
    assert.equal(infoText.includes("host-only-tag-123"), false);
    assert.equal(JSON.parse(infoText).secretHeadersConfigured, 1);

    const h1 = await fs.open("/docs/tools/ping/call");
    await h1.write(0, ENC.encode("{}"));
    await h1.close();
    assert.equal(seenHostHeader, "host-only-tag-123");
    assert.equal((await readAll(fs, "/docs/tools/ping/last.txt")).trim(), "pong-remote");

    tainted = true;
    const h2 = await fs.open("/docs/tools/ping/call");
    await h2.write(0, ENC.encode("{}"));
    await assert.rejects(h2.close(), (err) => err.code === "EACCES");

    const blockedJson = JSON.parse(await readAll(fs, "/docs/tools/ping/last.json"));
    assert.equal(blockedJson.blocked, true);
    assert.equal(blockedJson.code, "TAINT_CUTOFF");
  });
});
