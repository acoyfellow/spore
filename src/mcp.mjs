import { Effect } from "effect";
import { forkWorkspaceEffect, makeSporeBoxLayer } from "./core/live.mjs";
import { getOperationDefinitions, runSporeOperation } from "./core/service.mjs";
import { sanitizeBoxName } from "./shell.mjs";

const MCP_PROTOCOL_VERSION = "2025-03-26";

export const MCP_TOOLS = getOperationDefinitions();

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
  if (request.method === "GET") {
    return new Response(
      JSON.stringify(
        {
          name: "spore",
          core: "effect-v4",
          protocol: "mcp-streamable-http",
          protocolVersion: MCP_PROTOCOL_VERSION,
          box,
          endpoint: `${url.origin}/mcp?box=${encodeURIComponent(box)}`,
          tools: MCP_TOOLS.map((t) => t.name),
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
    return jsonRpcErr(null, -32700, "Parse error", 400);
  }
  if (!msg || typeof msg !== "object" || typeof msg.method !== "string") {
    return jsonRpcErr(msg?.id ?? null, -32600, "Invalid Request", 400);
  }

  const { id, method, params } = msg;

  if (method === "notifications/initialized") {
    return new Response(null, { status: 202, headers: CORS_HEADERS });
  }

  if (method === "initialize") {
    return jsonRpcOk(id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "spore", version: "0.2.0" },
      instructions:
        `Connected to spore box "${box}" (Linux 7.3 aarch64 in a Cloudflare Durable Object via Effect v4 SporeBox core). ` +
        `16 tools available: exec (includes /opt/spore R2 binaries and /repo lazy Git mounts), eval_js, files, mount_repo, repo_diff, list_spores, bins_status, history, rewind, fork, race, receipts, amber, reset.`,
    });
  }

  if (method === "ping") {
    return jsonRpcOk(id, {});
  }

  if (method === "tools/list") {
    return jsonRpcOk(id, { tools: MCP_TOOLS });
  }

  if (method === "tools/call") {
    const toolName = params?.name;
    const args = params?.arguments && typeof params.arguments === "object" ? params.arguments : {};
    const layer = makeSporeBoxLayer({ env, box });
    try {
      const result = await Effect.runPromise(
        runSporeOperation(toolName, args).pipe(Effect.provide(layer))
      );
      const isError =
        result.status >= 400 ||
        Boolean(result.body && typeof result.body === "object" && (result.body.blocked || result.body.ok === false));
      const text = typeof result.body === "string" ? result.body : JSON.stringify(result.body, null, 2);
      return jsonRpcOk(id, {
        content: [{ type: "text", text }],
        structuredContent: typeof result.body === "object" && result.body !== null ? result.body : { text },
        isError,
      });
    } catch (err) {
      const code = err?.code === "UNKNOWN_OPERATION" ? -32601 : -32602;
      if (err?.code === "UNKNOWN_OPERATION") {
        return jsonRpcErr(id, code, String(err?.message || `Unknown tool: ${toolName}`));
      }
      const message = String(err?.message || err);
      return jsonRpcOk(id, {
        content: [{ type: "text", text: JSON.stringify({ ok: false, error: message }) }],
        isError: true,
      });
    }
  }

  return jsonRpcErr(id, -32601, `Method not found: ${method}`);
}
