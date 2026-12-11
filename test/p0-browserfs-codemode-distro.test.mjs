import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildPlan9BrowserFiles,
  extractSemanticRefsFromHtml,
  formatBrowserSnapshotText,
  runCdpBrowserAction,
  validateBrowserAction,
} from "../src/browser-engine.mjs";
import { IfcLattice } from "../src/ifc-lattice.mjs";
import { COMPACT_MCP_TOOLS, handleMcpRequest } from "../src/mcp.mjs";
import { generateServerCodemodeModule, McpFs } from "../src/mcp-fs.mjs";

const PROTO = "https:" + String.fromCharCode(47, 47);

test("P0.1: browserfs v2 extracts @e1..@eN refs, validates fidelity, and formats snapshot.txt", () => {
  const html = [
    "<html><head><title>Spore Test</title></head><body>",
    '<a href="/docs">Docs</a>',
    '<button id="run-btn">Run Now</button>',
    '<input type="text" name="query" placeholder="Search boxes" />',
    '<input type="hidden" name="csrf" value="abc" />',
    "</body></html>",
  ].join("");
  const refs = extractSemanticRefsFromHtml(html, PROTO + "example.com");
  assert.equal(refs.length, 3);
  assert.deepEqual(
    refs.map((r) => [r.ref, r.role, r.tag]),
    [
      ["@e1", "link", "a"],
      ["@e2", "button", "button"],
      ["@e3", "textbox", "input"],
    ]
  );
  assert.equal(refs[0].href, PROTO + "example.com/docs");
  assert.equal(refs[1].selector, "#run-btn");

  const okFast = validateBrowserAction({ action: "click", ref: "@e2", fidelity: "fast" });
  assert.equal(okFast.ok, true);
  assert.equal(okFast.value.ref, "@e2");
  assert.equal(okFast.value.selector, "@e2");
  assert.equal(okFast.value.fidelity, "fast");

  const okVis = validateBrowserAction({ action: "goto", url: PROTO + "example.com", fidelity: "visual" });
  assert.equal(okVis.ok, true);
  assert.equal(okVis.value.fidelity, "visual");

  assert.equal(validateBrowserAction({ action: "goto", url: PROTO + "example.com", fidelity: "ultra" }).ok, false);
  assert.equal(validateBrowserAction({ action: "click", ref: "bad-ref" }).ok, false);

  const snapText = formatBrowserSnapshotText({
    url: PROTO + "example.com",
    title: "Spore Test",
    fidelity: "fast",
    refs,
    text: "Hello Spore",
  });
  const snapLines = snapText.trim().split("\n");
  assert.equal(snapLines[0], "URL: " + PROTO + "example.com");
  assert.equal(snapLines[1], "TITLE: Spore Test");
  assert.equal(snapLines[2], "FIDELITY: fast");
  assert.equal(snapLines[3], "TAINT: UNTRUSTED_WEB");
  assert.equal(snapLines[4], "ELEMENTS (3):");
  assert.equal(snapLines[5], '@e1 [link] "Docs" (' + PROTO + "example.com/docs)");
  assert.equal(snapLines[6], '@e2 [button] "Run Now"');

  const files = buildPlan9BrowserFiles({
    url: PROTO + "example.com",
    title: "Spore Test",
    fidelity: "fast",
    refs,
    text: "Hello Spore",
    snapshotText: snapText,
  });
  assert.equal(files["/workspace/browser/snapshot.txt"], snapText);
  assert.equal(JSON.parse(files["/workspace/browser/refs.json"]).length, 3);
  assert.equal(files["/workspace/browser/taint"], "UNTRUSTED_WEB");
});

test("P0.1: CDP click on @eN returns nextSnapshot and visual fidelity captures PNG while fast skips it", async () => {
  const makeEnv = () => ({
    BROWSER: {
      fetch: async (url) => {
        if (String(url).includes("/v1/acquire")) {
          return Response.json({ sessionId: "sess-v2" });
        }
        return Response.json({ ok: true });
      },
      runCdp: async () => ({
        consoleLogs: [],
        send: async (method, params) => {
          if (method === "Runtime.evaluate") {
            const expr = String(params?.expression || "");
            if (expr.includes("data-spore-ref")) {
              return {
                result: {
                  value: [
                    { ref: "@e1", role: "button", tag: "button", name: "Submit", selector: '[data-spore-ref="@e1"]' },
                  ],
                },
              };
            }
            if (expr === "document.title") {return { result: { value: "After Click" } };}
            if (expr === "location.href") {return { result: { value: PROTO + "example.com/done" } };}
            return { result: { value: "Clicked ok" } };
          }
          if (method === "DOM.getDocument") {return { root: { nodeId: 1 } };}
          if (method === "DOM.querySelector") {
            assert.equal(params.selector, '[data-spore-ref="@e1"]');
            return { nodeId: 7 };
          }
          if (method === "DOM.getBoxModel") {return { model: { content: [10, 10, 50, 10, 50, 30, 10, 30] } };}
          if (method === "Page.captureScreenshot") {return { data: "iVBORw0KGgo=" };}
          return {};
        },
        close: async () => {},
      }),
    },
  });

  const fastRes = await runCdpBrowserAction({
    env: makeEnv(),
    action: "click",
    ref: "@e1",
    fidelity: "fast",
    lattice: new IfcLattice(),
  });
  assert.equal(fastRes.ok, true);
  assert.equal(fastRes.fidelity, "fast");
  assert.equal(fastRes.screenshotBase64, null);
  assert.equal(fastRes.nextSnapshot.refCount, 1);
  assert.equal(fastRes.nextSnapshot.hasScreenshot, false);
  assert.equal(fastRes.nextSnapshot.refs[0].ref, "@e1");

  const visRes = await runCdpBrowserAction({
    env: makeEnv(),
    action: "click",
    ref: "@e1",
    fidelity: "visual",
    lattice: new IfcLattice(),
  });
  assert.equal(visRes.ok, true);
  assert.equal(visRes.fidelity, "visual");
  assert.equal(visRes.screenshotBase64, "iVBORw0KGgo=");
  assert.equal(visRes.nextSnapshot.hasScreenshot, true);
});

test("P0.2: McpFs generates executable /mnt/mcp/<server>/index.mjs codemode module", async () => {
  const fs = new McpFs();
  fs.registerLocalServer("peer", {
    description: "Local peer box",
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
                name: "exec",
                description: "Run shell command",
                inputSchema: { type: "object", properties: { cmd: { type: "string" } }, required: ["cmd"] },
              },
              {
                name: "read-file",
                description: "Read file from workspace",
                inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
              },
            ],
          },
        };
      }
      return { jsonrpc: "2.0", id: req.id, result: { content: [{ type: "text", text: "ok" }] } };
    },
  });
  await fs.mountServer({ name: "peer", local: true });

  const entries = await fs.readdir("/peer");
  assert.equal(entries.some((e) => e.name === "index.mjs" && e.type === "file"), true);

  const stat = await fs.getattr("/peer/index.mjs");
  assert.equal(stat.type, "file");
  assert.ok(stat.size > 100);

  const handle = await fs.open("/peer/index.mjs");
  const code = new TextDecoder().decode(handle.read(0, stat.size + 64));
  const server = fs.servers.get("peer");
  assert.equal(generateServerCodemodeModule(server), code);

  const writes = [];
  const fakeStd = {
    open(filePath, mode) {
      assert.equal(mode, "w");
      let buf = "";
      return {
        puts(s) {
          buf += s;
        },
        close() {
          writes.push({ filePath, payload: JSON.parse(buf) });
        },
      };
    },
    loadFile(filePath) {
      return JSON.stringify({ ok: true, readFrom: filePath, stdout: "hello-codemode" });
    },
  };
  const bodySrc = code
    .replace('import * as std from "qjs:std";\n', "")
    .replaceAll(/^export /gm, "")
    .replace(/default\s+\{/, "return {");
  const factory = new Function("std", bodySrc);
  const mod = factory(fakeStd);

  assert.equal(mod.server, "peer");
  assert.equal(mod.listTools().length, 2);
  const execOut = mod.exec({ cmd: "uname -a" });
  assert.equal(execOut.ok, true);
  assert.equal(execOut.stdout, "hello-codemode");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].filePath, "/mnt/mcp/peer/tools/exec/call");
  assert.deepEqual(writes[0].payload, { cmd: "uname -a" });

  const readOut = mod.read_file({ path: "/README.md" });
  assert.equal(readOut.ok, true);
  assert.equal(writes[1].filePath, "/mnt/mcp/peer/tools/read-file/call");
});

test("P0.2: /mcp?mode=compact exposes 4 meta-tools and dispatches search, describe, call, audit_log", async () => {
  assert.equal(COMPACT_MCP_TOOLS.length, 4);
  const fakeEnv = {
    SPORE: {
      idFromName: (name) => name,
      get: () => ({
        fetch: async (req) => {
          const u = new URL(req.url);
          if (u.pathname === "/bins/status") {
            return Response.json({ ok: true, source: "r2", totalBins: 14 });
          }
          if (u.pathname === "/receipts") {
            return Response.json({ ok: true, receipts: [{ index: 0, entryHash: "abc123" }] });
          }
          return Response.json({ ok: true, path: u.pathname });
        },
      }),
    },
  };
  const compactUrl = new URL(PROTO + "spore.customer0.dev/mcp?box=compact-test&mode=compact");

  const getRes = await handleMcpRequest(new Request(compactUrl, { method: "GET" }), fakeEnv, compactUrl);
  const getJson = await getRes.json();
  assert.equal(getJson.mode, "compact");
  assert.deepEqual(getJson.tools, ["search_tools", "describe_tool", "call_tool", "audit_log"]);
  assert.ok(getJson.totalUnderlyingTools >= 29);

  const rpc = async (method, params = {}, id = 1) => {
    const res = await handleMcpRequest(
      new Request(compactUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      }),
      fakeEnv,
      compactUrl
    );
    return res.json();
  };

  const listJson = await rpc("tools/list");
  assert.equal(listJson.result.tools.length, 4);

  const searchJson = await rpc("tools/call", { name: "search_tools", arguments: { query: "browser" } }, 2);
  assert.equal(searchJson.result.isError, false);
  assert.equal(
    searchJson.result.structuredContent.matches.some((m) => m.name === "browser_action"),
    true
  );

  const descJson = await rpc("tools/call", { name: "describe_tool", arguments: { name: "browser_action" } }, 3);
  assert.equal(descJson.result.isError, false);
  assert.equal(descJson.result.structuredContent.tool.name, "browser_action");
  assert.ok(descJson.result.structuredContent.tool.inputSchema.properties.fidelity);

  const callJson = await rpc("tools/call", { name: "call_tool", arguments: { name: "bins_status", arguments: {} } }, 4);
  assert.equal(callJson.result.isError, false);
  assert.equal(callJson.result.structuredContent.source, "r2");

  const auditJson = await rpc("tools/call", { name: "audit_log", arguments: { limit: 10 } }, 5);
  assert.equal(auditJson.result.isError, false);
  assert.equal(auditJson.result.structuredContent.receipts.length, 1);
  assert.ok(auditJson.result.structuredContent.recentCalls.length >= 3);
});

test("P0.3: distribution pack ships valid action.yml, skills/spore/SKILL.md, and Copy Agent Instruction UI", () => {
  const actionLines = readFileSync("action.yml", "utf8").split("\n");
  assert.equal(actionLines[0], "name: Spore Verified Run");
  assert.equal(actionLines.some((l) => l.trim() === "using: composite"), true);
  assert.equal(actionLines.some((l) => /\/api\/verified-run/.test(l)), true);
  assert.equal(actionLines.some((l) => l.trim() === "receipt-hash:"), true);

  const skillLines = readFileSync("skills/spore/SKILL.md", "utf8").split("\n");
  assert.equal(skillLines[0], "---");
  assert.equal(skillLines[1], "name: spore");
  assert.equal(skillLines.some((l) => /mode=compact/.test(l)), true);
  assert.equal(skillLines.some((l) => /\/mnt\/mcp\/<server>\/index\.mjs/.test(l)), true);
  assert.equal(skillLines.some((l) => /\/workspace\/browser\/snapshot\.txt/.test(l)), true);

  const homeTs = readFileSync("site/src/home.ts", "utf8");
  assert.match(homeTs, /id\("btn-copy-agent-instruction-home"\)/);
  assert.match(homeTs, /CopyAgentInstructionMount/);

  const railTs = readFileSync("site/src/spores/repo-meta-rail.ts", "utf8");
  assert.match(railTs, /export function buildAgentInstructionText/);
  const connectTs = readFileSync("site/src/spores/connect-and-claim.ts", "utf8");
  assert.match(connectTs, /id = "btn-copy-agent-instruction-repo"/);
  assert.match(connectTs, /trigger\.id = "btn-shell-connect"/);
  assert.match(connectTs, /subBtn\.id = "btn-repo-subscribe"/);
  assert.match(connectTs, /subPop\.id = "repo-subscribe-popover"/);
  assert.match(connectTs, /\/api\/push\/vapid-key/);
  assert.match(connectTs, /\/subscribe/);
  assert.doesNotMatch(connectTs, /btn-shell-share-x/);
  assert.doesNotMatch(connectTs, /x\.com\/intent\/tweet/);
});
