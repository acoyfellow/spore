import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildEmbedFrameHeaders, renderSporeEmbedTerminalHtml } from "../src/player-card.mjs";
import { evaluatePublicMcpAccess } from "../src/public-mcp-gate.mjs";

describe("public read-only MCP gate", () => {
  const isPublic = (box) => box === "blood" || box === "spore";

  it("fails closed with 401 on mutating tools, compact exec bypasses, private boxes, and malformed bodies", () => {
    const writeRes = evaluatePublicMcpAccess({
      httpMethod: "POST",
      rpcBody: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "write_file", arguments: { box: "blood", path: "/pwn.txt", content: "x" } },
      },
      isPublicBox: isPublic,
    });
    assert.equal(writeRes.allow, false);
    assert.equal(writeRes.status, 401);
    assert.equal(writeRes.code, "AUTH_REQUIRED");

    const compactExec = evaluatePublicMcpAccess({
      httpMethod: "POST",
      rpcBody: {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "call_tool", arguments: { name: "run_command", arguments: { box: "blood", cmd: "id" } } },
      },
      isPublicBox: isPublic,
    });
    assert.equal(compactExec.allow, false);
    assert.equal(compactExec.status, 401);

    const privateRead = evaluatePublicMcpAccess({
      httpMethod: "POST",
      rpcBody: {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "list_files", arguments: { box: "secret-tenant-box" } },
      },
      isPublicBox: isPublic,
    });
    assert.equal(privateRead.allow, false);
    assert.equal(privateRead.status, 401);

    const badBody = evaluatePublicMcpAccess({
      httpMethod: "POST",
      rpcBody: null,
      isPublicBox: isPublic,
    });
    assert.equal(badBody.allow, false);
    assert.equal(badBody.status, 401);
  });

  it("allows 1-step discovery and read-only showcase box inspection", () => {
    const initRes = evaluatePublicMcpAccess({
      httpMethod: "POST",
      rpcBody: { jsonrpc: "2.0", id: 10, method: "initialize", params: {} },
      isPublicBox: isPublic,
    });
    assert.equal(initRes.allow, true);
    assert.equal(initRes.tier, "public-readonly");

    const toolsList = evaluatePublicMcpAccess({
      httpMethod: "POST",
      rpcBody: { jsonrpc: "2.0", id: 11, method: "tools/list", params: {} },
      isPublicBox: isPublic,
    });
    assert.equal(toolsList.allow, true);

    const listFiles = evaluatePublicMcpAccess({
      httpMethod: "POST",
      rpcBody: {
        jsonrpc: "2.0",
        id: 12,
        method: "tools/call",
        params: { name: "list_files", arguments: { box: "blood" } },
      },
      isPublicBox: isPublic,
    });
    assert.equal(listFiles.allow, true);
    assert.equal(listFiles.effectiveBox, "blood");
  });

  it("renders embeddable terminal frame with PTY endpoint, exec fallback, XSS escaping, and frame-ancestors *", () => {
    const headers = buildEmbedFrameHeaders({ "x-spore-embed-mode": "terminal" });
    assert.equal(headers["content-security-policy"], "frame-ancestors *");
    assert.equal(headers["x-spore-embed-mode"], "terminal");

    const html = renderSporeEmbedTerminalHtml({
      origin: "https://spore.customer0.dev",
      boxName: "blood",
      title: "acoyfellow/<blood>",
      subtitle: "5 Blood CLI tools",
      repoUrl: "/acoyfellow/blood",
    });
    assert.match(html, /data-spore-embed-terminal="1"/);
    assert.match(html, /\/ws\/pty\?box=blood/);
    assert.match(html, /\/api\/exec\?box=blood/);
    assert.doesNotMatch(html, /<blood>/);
  });
});
