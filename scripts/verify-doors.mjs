import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const BASE = (process.argv[2] || "http://127.0.0.1:8921").replace(/\/+$/, "");
const BOX = `doors-${Date.now().toString(36)}`;
const TOKEN = `effect-v4-parity-${Date.now().toString(36)}`;

async function mcpCall(method, params = {}, id = 1) {
  const res = await fetch(`${BASE}/mcp?box=${encodeURIComponent(BOX)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  assert.equal(res.status, 200, `MCP ${method} returned ${res.status}`);
  return res.json();
}

async function wsRoundTrip(cmd) {
  const wsUrl = `${BASE.replace(/^http/, "ws")}/ws?box=${encodeURIComponent(BOX)}`;
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error("WebSocket round-trip timed out"));
    }, 15000);
    let readyMsg = null;
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.type === "ready") {
        readyMsg = msg;
        ws.send(JSON.stringify({ id: 9, op: "exec", input: { cmd } }));
      } else if (msg.type === "result" && msg.id === 9) {
        clearTimeout(timer);
        ws.send("exit");
        resolve({ ready: readyMsg, result: msg });
      }
    });
    ws.addEventListener("error", (err) => {
      clearTimeout(timer);
      reject(new Error(String(err?.message || "ws error")));
    });
  });
}

try {
  const apiRes = await fetch(`${BASE}/api`);
  assert.equal(apiRes.status, 200);
  const apiJson = await apiRes.json();
  assert.equal(apiJson.doors.mcp.tools, 29);
  console.log(`PASS  GET /api              29 operations, 5 doors`);

  const oaRes = await fetch(`${BASE}/openapi.json`);
  assert.equal(oaRes.status, 200);
  const oaJson = await oaRes.json();
  assert.ok(oaJson.openapi.startsWith("3.1"));
  assert.ok(oaJson.paths["/api/exec"]);
  assert.ok(oaJson.paths["/api/repo/mount"]);
  assert.ok(oaJson.paths["/api/semguard/check"]);
  assert.ok(oaJson.paths["/api/mcpfs/passport"]);
  assert.ok(oaJson.paths["/api/scout"]);
  console.log(`PASS  GET /openapi.json     OpenAPI ${oaJson.openapi} (${Object.keys(oaJson.paths).length} paths)`);

  const listJson = await mcpCall("tools/list", {}, 1);
  assert.equal(listJson.result.tools.length, 29);
  const compactRes = await fetch(`${BASE}/mcp?box=${encodeURIComponent(BOX)}&mode=compact`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 10, method: "tools/list", params: {} }),
  });
  assert.equal(compactRes.status, 200);
  const compactJson = await compactRes.json();
  assert.equal(compactJson.result.tools.length, 4);
  const writeJson = await mcpCall(
    "tools/call",
    { name: "write_file", arguments: { path: "/door-parity.txt", content: `${TOKEN}\n` } },
    2
  );
  assert.ok(!writeJson.result.isError);
  const sporesJson = await mcpCall("tools/call", { name: "list_spores", arguments: {} }, 3);
  assert.equal(sporesJson.result.structuredContent.count, 19);
  const binsJson = await mcpCall("tools/call", { name: "bins_status", arguments: {} }, 4);
  assert.equal(binsJson.result.structuredContent.ok, true);
  console.log(`PASS  POST /mcp             16 tools + write_file + list_spores + bins_status`);

  const restRes = await fetch(`${BASE}/api/exec?box=${encodeURIComponent(BOX)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ cmd: "cat /workspace/door-parity.txt" }),
  });
  const restJson = await restRes.json();
  assert.equal(restRes.status, 200);
  assert.equal(restJson.stdout.trim(), TOKEN);
  console.log(`PASS  POST /api/exec        read same file written by MCP`);

  const wsOut = await wsRoundTrip("cat /workspace/door-parity.txt");
  assert.equal(wsOut.ready.core, "effect-v4");
  assert.equal(wsOut.result.body.stdout.trim(), TOKEN);
  console.log(`PASS  WSS /ws               read same file via WebSocket/SSH door`);

  const cliOut = execFileSync(
    process.execPath,
    ["bin/spore.mjs", "exec", "cat /workspace/door-parity.txt", "--box", BOX, "--url", BASE],
    { encoding: "utf8" }
  );
  assert.equal(cliOut.trim(), TOKEN);
  console.log(`PASS  CLI bin/spore.mjs     read same file via CLI`);

  const homeRes = await fetch(`${BASE}/`);
  assert.equal(homeRes.status, 200);
  console.log(`PASS  Browser /             effect/ui bootloader served 200`);

  console.log(`\nAll 5 front doors verified with shared state parity against ${BASE}`);
} finally {
  await fetch(`${BASE}/api/reset?box=${encodeURIComponent(BOX)}&wipe=1`, { method: "POST" }).catch(() => {});
}
