import { Effect } from "effect";
import { forkWorkspaceEffect, makeSporeBoxLayer } from "./core/live.mjs";
import { getOperationDefinitions, runSporeOperation } from "./core/service.mjs";
import { sanitizeBoxName } from "./shell.mjs";

const MCP_PROTOCOL_VERSION = "2025-03-26";

export const MCP_TOOLS = getOperationDefinitions();

export const COMPACT_MCP_TOOLS = Object.freeze([
  {
    name: "search_tools",
    description:
      "Search all Spore box tools by keyword (compact discovery mode). Returns matching tool names, short descriptions, and required fields without flooding context.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Optional search keyword (empty lists all tools compactly)" },
        limit: { type: "number", description: "Maximum results to return (default 15, max 50)" },
      },
    },
  },
  {
    name: "describe_tool",
    description: "Fetch the full JSON inputSchema and description for one named Spore tool.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Exact tool name returned by search_tools" },
      },
      required: ["name"],
    },
  },
  {
    name: "call_tool",
    description: "Invoke any Spore tool by name with a JSON arguments object through the Effect v4 SporeBox core.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Exact tool name to invoke" },
        arguments: { type: "object", description: "JSON arguments object for the target tool" },
      },
      required: ["name"],
    },
  },
  {
    name: "audit_log",
    description: "Inspect recent compact-mode MCP tool calls and signed Ed25519 box receipts.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Maximum recent audit entries (default 20, max 50)" },
      },
    },
  },
]);

const COMPACT_AUDIT_RING = [];
const MAX_COMPACT_AUDIT = 64;

function recordCompactAudit(entry) {
  COMPACT_AUDIT_RING.push({ at: new Date().toISOString(), ...entry });
  if (COMPACT_AUDIT_RING.length > MAX_COMPACT_AUDIT) {
    COMPACT_AUDIT_RING.splice(0, COMPACT_AUDIT_RING.length - MAX_COMPACT_AUDIT);
  }
}

async function listAllBoxTools(env, box) {
  let dynamicTools = [];
  try {
    if (env?.SPORE) {
      const stub = env.SPORE.get(env.SPORE.idFromName(box));
      const res = await stub.fetch(
        new Request("https:" + String.fromCharCode(47, 47) + "spore.internal/toolshed/list?box=" + encodeURIComponent(box))
      );
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.tools)) {
          dynamicTools = data.tools
            .filter((t) => t.certified)
            .map((t) => ({
              name: t.mcpName,
              description: t.description + " (certified deterministic Tool Shed script)",
              inputSchema: t.inputSchema || { type: "object", properties: {} },
            }));
        }
      }
    }
  } catch {}
  return [...MCP_TOOLS, ...dynamicTools];
}

async function invokeUnderlyingTool(env, box, toolName, args) {
  if (typeof toolName === "string" && toolName.startsWith("shed_") && env?.SPORE) {
    const stub = env.SPORE.get(env.SPORE.idFromName(box));
    const callRes = await stub.fetch(
      new Request("https:" + String.fromCharCode(47, 47) + "spore.internal/toolshed/call?box=" + encodeURIComponent(box), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: toolName.slice(5), args }),
      })
    );
    const body = await callRes.json();
    return {
      ok: true,
      result: {
        content: [{ type: "text", text: JSON.stringify(body, null, 2) }],
        structuredContent: body,
        isError: !callRes.ok || body.ok === false,
      },
    };
  }
  const layer = makeSporeBoxLayer({ env, box });
  try {
    const result = await Effect.runPromise(runSporeOperation(toolName, args).pipe(Effect.provide(layer)));
    const isError =
      result.status >= 400 ||
      Boolean(result.body && typeof result.body === "object" && (result.body.blocked || result.body.ok === false));
    const text = typeof result.body === "string" ? result.body : JSON.stringify(result.body, null, 2);
    return {
      ok: true,
      result: {
        content: [{ type: "text", text }],
        structuredContent: typeof result.body === "object" && result.body !== null ? result.body : { text },
        isError,
      },
    };
  } catch (error) {
    if (error?.code === "UNKNOWN_OPERATION") {
      return { ok: false, rpcCode: -32601, error: String(error?.message || "Unknown tool: " + toolName) };
    }
    const message = String(error?.message || error);
    return {
      ok: true,
      result: {
        content: [{ type: "text", text: JSON.stringify({ ok: false, error: message }) }],
        structuredContent: { ok: false, error: message },
        isError: true,
      },
    };
  }
}

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, accept, mcp-session-id",
};

function jsonRpcOk(id, result) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: id ?? null, result }), {
    headers: { "content-type": "application/json; charset=utf-8", ...CORS_HEADERS },
  });
}

function jsonRpcErr(id, code, message, status = 200) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS_HEADERS },
  });
}

export async function forkWorkspace(env, sourceBox, targets) {
  return Effect.runPromise(forkWorkspaceEffect(env, sourceBox, targets));
}

export async function handleMcpRequest(request, env, url) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  const box = sanitizeBoxName(url.searchParams.get("box"));
  const compactMode = String(url.searchParams.get("mode") || "").toLowerCase() === "compact";
  if (request.method === "GET") {
    const modeSuffix = compactMode ? "&mode=compact" : "";
    return new Response(
      JSON.stringify(
        {
          name: "spore",
          core: "effect-v4",
          protocol: "mcp-streamable-http",
          protocolVersion: MCP_PROTOCOL_VERSION,
          mode: compactMode ? "compact" : "full",
          box,
          endpoint: url.origin + "/mcp?box=" + encodeURIComponent(box) + modeSuffix,
          compactEndpoint: url.origin + "/mcp?box=" + encodeURIComponent(box) + "&mode=compact",
          tools: compactMode ? COMPACT_MCP_TOOLS.map((t) => t.name) : MCP_TOOLS.map((t) => t.name),
          totalUnderlyingTools: MCP_TOOLS.length,
        },
        null,
        2
      ),
      { headers: { "content-type": "application/json; charset=utf-8", ...CORS_HEADERS } }
    );
  }
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: CORS_HEADERS });
  }

  let msg;
  try {
    msg = await request.json();
  } catch {
    return jsonRpcErr(null, -32_700, "Parse error", 400);
  }
  if (!msg || typeof msg !== "object" || typeof msg.method !== "string") {
    return jsonRpcErr(msg?.id ?? null, -32_600, "Invalid Request", 400);
  }

  const { id, method, params } = msg;

  if (method === "notifications/initialized") {
    return new Response(null, { status: 202, headers: CORS_HEADERS });
  }

  if (method === "initialize") {
    const modeNote = compactMode
      ? "Compact discovery mode active: use search_tools, describe_tool, call_tool, and audit_log to discover and invoke all " + MCP_TOOLS.length + " tools with minimal schema overhead."
      : MCP_TOOLS.length + " tools available (append &mode=compact for 4-tool compact discovery mode).";
    return jsonRpcOk(id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "spore", version: "0.2.0" },
      instructions:
        'Connected to Spore "' + box + '": a Git repo with a live workspace and hot-reloading preview URL. ' +
        "Work on a branch (building -> ready for human -> killed), run commands to verify before asking for review. " +
        modeNote,
    });
  }

  if (method === "ping") {
    return jsonRpcOk(id, {});
  }

  if (method === "tools/list") {
    if (compactMode) {
      return jsonRpcOk(id, { tools: COMPACT_MCP_TOOLS });
    }
    const allTools = await listAllBoxTools(env, box);
    return jsonRpcOk(id, { tools: allTools });
  }

  if (method === "tools/call") {
    const toolName = params?.name;
    const args = params?.arguments && typeof params.arguments === "object" ? params.arguments : {};

    if (toolName === "search_tools") {
      const allTools = await listAllBoxTools(env, box);
      const q = String(args.query || "").trim().toLowerCase();
      const limit = Math.max(1, Math.min(50, Number(args.limit) || 15));
      const matched = allTools
        .filter((t) => !q || t.name.toLowerCase().includes(q) || String(t.description || "").toLowerCase().includes(q))
        .slice(0, limit)
        .map((t) => ({
          name: t.name,
          description: String(t.description || "").slice(0, 140),
          required: Array.isArray(t.inputSchema?.required) ? t.inputSchema.required : [],
        }));
      const payload = { ok: true, mode: compactMode ? "compact" : "full", query: q, totalTools: allTools.length, matches: matched };
      recordCompactAudit({ box, action: "search_tools", query: q, matches: matched.length, ok: true });
      return jsonRpcOk(id, {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
        structuredContent: payload,
        isError: false,
      });
    }

    if (toolName === "describe_tool") {
      const targetName = String(args.name || "").trim();
      const allTools = await listAllBoxTools(env, box);
      const found = allTools.find((t) => t.name === targetName);
      if (!found) {
        const errPayload = { ok: false, error: "Unknown tool: " + targetName };
        recordCompactAudit({ box, action: "describe_tool", target: targetName, ok: false });
        return jsonRpcOk(id, {
          content: [{ type: "text", text: JSON.stringify(errPayload, null, 2) }],
          structuredContent: errPayload,
          isError: true,
        });
      }
      const payload = { ok: true, tool: found };
      recordCompactAudit({ box, action: "describe_tool", target: targetName, ok: true });
      return jsonRpcOk(id, {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
        structuredContent: payload,
        isError: false,
      });
    }

    if (toolName === "call_tool") {
      const targetName = String(args.name || "").trim();
      const targetArgs = args.arguments && typeof args.arguments === "object" ? args.arguments : {};
      if (!targetName) {
        const errPayload = { ok: false, error: "name is required" };
        return jsonRpcOk(id, {
          content: [{ type: "text", text: JSON.stringify(errPayload) }],
          structuredContent: errPayload,
          isError: true,
        });
      }
      try {
        const invoked = await invokeUnderlyingTool(env, box, targetName, targetArgs);
        if (!invoked.ok) {
          recordCompactAudit({ box, action: "call_tool", target: targetName, ok: false, error: invoked.error });
          return jsonRpcErr(id, invoked.rpcCode || -32601, invoked.error);
        }
        recordCompactAudit({ box, action: "call_tool", target: targetName, ok: !invoked.result.isError });
        return jsonRpcOk(id, invoked.result);
      } catch (error) {
        const msg = String(error?.message || error);
        recordCompactAudit({ box, action: "call_tool", target: targetName, ok: false, error: msg });
        return jsonRpcErr(id, -32000, msg);
      }
    }

    if (toolName === "audit_log") {
      const limit = Math.max(1, Math.min(50, Number(args.limit) || 20));
      let receipts = [];
      try {
        if (env?.SPORE) {
          const stub = env.SPORE.get(env.SPORE.idFromName(box));
          const res = await stub.fetch(
            new Request("https:" + String.fromCharCode(47, 47) + "spore.internal/receipts?box=" + encodeURIComponent(box))
          );
          if (res.ok) {
            const data = await res.json();
            const list = Array.isArray(data?.receipts) ? data.receipts : Array.isArray(data?.entries) ? data.entries : [];
            receipts = list.slice(-limit);
          }
        }
      } catch {}
      const recentCalls = COMPACT_AUDIT_RING.filter((e) => e.box === box).slice(-limit);
      const payload = { ok: true, box, mode: compactMode ? "compact" : "full", recentCalls, receipts };
      return jsonRpcOk(id, {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
        structuredContent: payload,
        isError: false,
      });
    }

    try {
      const invoked = await invokeUnderlyingTool(env, box, toolName, args);
      if (!invoked.ok) {
        return jsonRpcErr(id, invoked.rpcCode || -32601, invoked.error);
      }
      return jsonRpcOk(id, invoked.result);
    } catch (error) {
      return jsonRpcErr(id, -32000, String(error?.message || error));
    }
  }

  return jsonRpcErr(id, -32_601, `Method not found: ${method}`);
}
