import { normalizeWorkspacePath, sanitizeBoxName } from "./shell.mjs";

const MCP_PROTOCOL_VERSION = "2025-03-26";

export const MCP_TOOLS = [
  {
    name: "exec",
    description:
      "Run a shell command in /workspace inside a 64 MiB Linux 7.x Durable Object (includes BusyBox, jq, qjs, sqlite3). Set shadow=true to run speculatively, return the exact file diff, and roll back /workspace automatically.",
    inputSchema: {
      type: "object",
      properties: {
        cmd: { type: "string", description: "Shell command to execute in /workspace" },
        stdin: { type: "string", description: "Optional stdin string" },
        cwd: { type: "string", description: "Optional working directory (default /workspace)" },
        timeoutMs: { type: "number", description: "Optional timeout in ms (100..30000)" },
        shadow: { type: "boolean", description: "Dry-run against /workspace, return diff, and roll back automatically" },
      },
      required: ["cmd"],
    },
  },
  {
    name: "eval_js",
    description:
      "Execute JavaScript inside QuickJS-NG (qjs --std) running inside the airgapped Linux kernel. Pass optional JSON/string input via stdin (read via std.in.readAsString()).",
    inputSchema: {
      type: "object",
      properties: {
        code: { type: "string", description: "JavaScript source code" },
        input: { description: "Optional JSON or string value passed on stdin" },
        timeoutMs: { type: "number", description: "Optional timeout in ms (100..30000)" },
        shadow: { type: "boolean", description: "Dry-run and roll back /workspace changes" },
      },
      required: ["code"],
    },
  },
  {
    name: "read_file",
    description: "Read a UTF-8 file from durable /workspace storage (backed by DO SQLite).",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path inside /workspace, e.g. /data.json" },
      },
      required: ["path"],
    },
  },
  {
    name: "write_file",
    description: "Write a UTF-8 file into durable /workspace storage (persisted in DO SQLite and recorded in history).",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path inside /workspace, e.g. /notes.txt" },
        content: { type: "string", description: "UTF-8 file content" },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "list_files",
    description: "List all persisted files and directories in /workspace.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "history",
    description: "List recent transactional /workspace steps with file diffs and Warden verdicts.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Maximum steps to return (1..25)" },
      },
    },
  },
  {
    name: "rewind",
    description: "Roll back /workspace to an earlier transactional step number (0 clears /workspace).",
    inputSchema: {
      type: "object",
      properties: {
        step: { type: "integer", description: "Target step number from history (or 0 to empty)" },
      },
      required: ["step"],
    },
  },
  {
    name: "fork",
    description: "Clone this box's /workspace into a new Durable Object box and optionally run a command there.",
    inputSchema: {
      type: "object",
      properties: {
        to: { type: "string", description: "Destination box name" },
        cmd: { type: "string", description: "Optional shell command to run inside the forked box" },
      },
      required: ["to"],
    },
  },
];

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

async function callBoxJson(stub, path, init) {
  const res = await stub.fetch(new Request(`https://spore.internal${path}`, init));
  const text = await res.text();
  try {
    return { status: res.status, ok: res.ok, body: JSON.parse(text) };
  } catch {
    return { status: res.status, ok: res.ok, body: text };
  }
}

export async function forkWorkspace(env, sourceBox, targets) {
  const sourceStub = env.SPORE.get(env.SPORE.idFromName(sourceBox));
  const exported = await callBoxJson(sourceStub, "/_export", { method: "GET" });
  if (!exported.ok) {
    throw new Error(`Failed to export source box ${sourceBox}`);
  }
  const bundle = exported.body;
  const results = await Promise.all(
    targets.map(async (item) => {
      const targetBox = sanitizeBoxName(item.box);
      const targetStub = env.SPORE.get(env.SPORE.idFromName(targetBox));
      const imported = await callBoxJson(targetStub, "/_import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ bundle, source: sourceBox }),
      });
      let execResult = null;
      if (typeof item.cmd === "string" && item.cmd.trim()) {
        const ran = await callBoxJson(targetStub, "/exec", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cmd: item.cmd, shadow: Boolean(item.shadow), timeoutMs: item.timeoutMs }),
        });
        execResult = ran.body;
      }
      return {
        box: targetBox,
        imported: imported.body,
        ...(execResult ? { exec: execResult } : {}),
      };
    }),
  );
  return { ok: true, source: sourceBox, sourceStep: bundle.step ?? 0, forks: results };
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
          protocol: "mcp-streamable-http",
          protocolVersion: MCP_PROTOCOL_VERSION,
          box,
          endpoint: `${url.origin}/mcp?box=${encodeURIComponent(box)}`,
          tools: MCP_TOOLS.map((t) => t.name),
        },
        null,
        2,
      ),
      { headers: { "content-type": "application/json; charset=utf-8", ...CORS_HEADERS } },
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

  const { id, method, params = {} } = msg;
  if (method === "notifications/initialized") {
    return new Response(null, { status: 202, headers: CORS_HEADERS });
  }
  if (method === "ping") {
    return jsonRpcOk(id, {});
  }
  if (method === "initialize") {
    return jsonRpcOk(id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: { name: "spore", version: "0.3.0" },
      instructions: `Connected to spore Linux box '${box}'. Files in /workspace persist in DO SQLite across reboots; use history/rewind/fork and shadow=true for transactional edits.`,
    });
  }
  if (method === "tools/list") {
    return jsonRpcOk(id, { tools: MCP_TOOLS });
  }
  if (method !== "tools/call") {
    return jsonRpcErr(id, -32601, `Method not found: ${method}`);
  }

  const name = String(params?.name || "");
  const args = params?.arguments && typeof params.arguments === "object" ? params.arguments : {};
  const stub = env.SPORE.get(env.SPORE.idFromName(box));

  try {
    let payload;
    let isError = false;
    if (name === "exec") {
      const r = await callBoxJson(stub, "/exec", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cmd: args.cmd,
          stdin: args.stdin,
          cwd: args.cwd,
          timeoutMs: args.timeoutMs,
          shadow: Boolean(args.shadow),
        }),
      });
      payload = r.body;
      isError = !r.ok || payload?.ok === false;
    } else if (name === "eval_js") {
      const r = await callBoxJson(stub, "/js", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          code: args.code,
          input: args.input,
          timeoutMs: args.timeoutMs,
          shadow: Boolean(args.shadow),
        }),
      });
      payload = r.body;
      isError = !r.ok || payload?.ok === false;
    } else if (name === "read_file") {
      const rel = normalizeWorkspacePath(args.path);
      const res = await stub.fetch(new Request(`https://spore.internal/files${rel}`, { method: "GET" }));
      if (!res.ok) {
        payload = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
        isError = true;
      } else {
        payload = { ok: true, path: rel, content: await res.text() };
      }
    } else if (name === "write_file") {
      const rel = normalizeWorkspacePath(args.path);
      const r = await callBoxJson(stub, `/files${rel}`, {
        method: "PUT",
        body: String(args.content ?? ""),
      });
      payload = r.body;
      isError = !r.ok;
    } else if (name === "list_files") {
      const r = await callBoxJson(stub, "/files", { method: "GET" });
      payload = r.body;
      isError = !r.ok;
    } else if (name === "history") {
      const q = args.limit ? `?limit=${encodeURIComponent(String(args.limit))}` : "";
      const r = await callBoxJson(stub, `/history${q}`, { method: "GET" });
      payload = r.body;
      isError = !r.ok;
    } else if (name === "rewind") {
      const r = await callBoxJson(stub, "/rewind", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ step: args.step }),
      });
      payload = r.body;
      isError = !r.ok;
    } else if (name === "fork") {
      const target = sanitizeBoxName(args.to);
      payload = await forkWorkspace(env, box, [{ box: target, cmd: args.cmd }]);
    } else {
      return jsonRpcErr(id, -32602, `Unknown tool: ${name}`);
    }

    return jsonRpcOk(id, {
      content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
      isError,
    });
  } catch (err) {
    return jsonRpcOk(id, {
      content: [{ type: "text", text: JSON.stringify({ ok: false, error: String(err?.message || err) }) }],
      isError: true,
    });
  }
}
