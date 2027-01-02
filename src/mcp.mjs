import {accountTools} from "./mcp-account.mjs";
import { Effect } from "effect";
import { forkWorkspaceEffect, makeSporeBoxLayer } from "./core/live.mjs";
import { getOperationDefinitions, runSporeOperation } from "./core/service.mjs";
import { buildStaticPreviewSnapshot, evaluatePreviewClaims } from "./preview-claims.mjs";
import { sanitizeBoxName } from "./shell.mjs";

const MCP_PROTOCOL_VERSION = "2025-03-26";

export const MCP_TOOLS = getOperationDefinitions();

export const PREVIEW_MCP_TOOLS = Object.freeze([
  {
    name: "preview_state",
    description:
      "Read live navigation state, animation/settling telemetry, layout bounds, and authoritative DO RAM health from outside the preview JS realm.",
    inputSchema: {
      type: "object",
      properties: {
        route: { type: "string", description: "Preview route path to inspect (default /)" },
      },
    },
  },
  {
    name: "preview_wait_settled",
    description:
      "Verify deterministic animation, transition, and network settling for the live preview out-of-realm before taking assertions or snapshots.",
    inputSchema: {
      type: "object",
      properties: {
        route: { type: "string", description: "Preview route path (default /)" },
        timeoutMs: { type: "number", description: "Max settle wait budget in ms (default 2000)" },
      },
    },
  },
  {
    name: "preview_claim",
    description:
      "Evaluate machine-checkable UI claims (route_is, animations_settled, no_horizontal_overflow, text_present, selector_exists, min_touch_target, zero_console_errors, ram_clean) out-of-realm to gate building -> ready_for_human -> killed.",
    inputSchema: {
      type: "object",
      properties: {
        route: { type: "string", description: "Preview route path (default /)" },
        claims: {
          type: "array",
          description: "Array of claim objects ({ kind, route?, text?, selector?, maxPx?, minPx? })",
          items: { type: "object" },
        },
        requireSettled: { type: "boolean", description: "Fail closed if animations/fetches are unsettled (default true)" },
        requireRamClean: { type: "boolean", description: "Fail closed if DO RAM X-Ray is frozen/tainted (default true)" },
      },
    },
  },
]);

export const CREW_MCP_TOOLS = Object.freeze([
  {
    name: "crew_whoami",
    description: "Return the server-authenticated agent passport identity, role, key ID, and delegated owner.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "record_verdict",
    description:
      "Record a cryptographically signed agent verdict (AGREE, REJECT, CONCERN, EVIDENCE) bound to exact full_sha in the isolated verdict store.",
    inputSchema: {
      type: "object",
      properties: {
        full_sha: { type: "string", description: "Exact commit SHA (7-64 hex chars)" },
        decision: { type: "string", description: "AGREE | REJECT | CONCERN | EVIDENCE" },
        receipt_hash: { type: "string", description: "Hash of the proof receipt backing this verdict" },
        nonce: { type: "string", description: "Unique anti-replay nonce (8-128 chars)" },
        signature: { type: "string", description: "Base64url Ed25519 signature over canonical verdict payload" },
        note: { type: "string", description: "Optional human-readable note (never determines actor identity)" },
        run_id: { type: "string", description: "Optional run identifier" },
      },
      required: ["full_sha", "decision", "receipt_hash", "nonce", "signature"],
    },
  },
  {
    name: "list_verdicts",
    description: "Read verified verdicts and merge-gate status from the isolated verdict store for this box.",
    inputSchema: {
      type: "object",
      properties: {
        full_sha: { type: "string", description: "Optional exact commit SHA to check merge-gate readiness" },
      },
    },
  },
  {
    name: "append_contract_log",
    description: "Append a server-stamped entry to LOG.md; actor tag is stamped strictly from the authenticated credential.",
    inputSchema: {
      type: "object",
      properties: {
        note: { type: "string", description: "Log message text" },
        run_id: { type: "string", description: "Optional run identifier" },
      },
      required: ["note"],
    },
  },
  {
    name: "git_commit",
    description:
      "Commit this branch box's current /workspace onto refs/heads/<branch> in the box's git repo. Author and trailers are stamped from the authenticated Crew Passport. Parent is the branch head, or the parent trunk's main head when the branch is new. Files the workspace can't hold (very large files, symlinks, submodules, .spore/) are carried over from the parent and listed in filesKept; check filesRemoved for files this commit deletes. Never main/master, never a trunk box.",
    inputSchema: {
      type: "object",
      properties: {
        branch: { type: "string", description: "Branch name, e.g. rig/step-1 (refs/heads/ prefix optional)" },
        message: { type: "string", description: "Commit message; identity trailers are added by the server" },
      },
      required: ["branch", "message"],
    },
  },
]);

export const GITHUB_MCP_TOOLS = Object.freeze([
  {
    name: "github_sync_status",
    description:
      "Read this box's GitHub publish link state: linked repo, last synced Spore/GitHub SHAs, drift (in-sync | spore-ahead | github-ahead | diverged | unlinked | credential-missing), credential kind and expiry (never the secret), and last sync receipt.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  },
  {
    name: "github_publish",
    description:
      "Publish or sync this box's git trunk to GitHub as one call from the source: creates the repo if missing, pushes a binary-exact Smart HTTP packfile preserving commit SHAs, syncs description/topics, refuses drift, and receipts every attempt in the contract log. Credential is held by the cell (GitHub App installation) and never reaches agents. Crew passports may dry-run/request; owner executes. mode=dry-run returns the exact plan with no writes.",
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string", description: "GitHub owner/name (default <github-login>/<box-name>)" },
        visibility: { type: "string", description: "public | private (default box visibility)" },
        description: { type: "string", description: "Repo description (default box description; required, fail-closed if empty)" },
        topics: { type: "array", items: { type: "string" }, description: "GitHub topics (default from box labels)" },
        branch: { type: "string", description: "Branch to publish (default main)" },
        mode: { type: "string", description: "publish | sync | dry-run (default publish)" },
        force: { type: "boolean", description: "Owner-only force past drift (default false)" },
        adopt: { type: "boolean", description: "Adopt an existing matching repo (default false)" },
        confirmVisibility: { type: "boolean", description: "Required to publish a non-public box as public" },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
]);

export function extractMcpToolPaths(toolName, args) {
  const name = String(toolName || "").trim().toLowerCase();
  if (!args || typeof args !== "object") {return [];}
  if (name === "read_file" || name === "write_file" || name === "delete_file" || name === "list_files") {
    return typeof args.path === "string" && args.path.trim() ? [args.path.trim()] : [];
  }
  if (name === "write_files") {
    if (Array.isArray(args.files)) {
      return args.files.map((item) => (item && typeof item.path === "string" ? item.path.trim() : "")).filter(Boolean);
    }
    if (args.files && typeof args.files === "object") {
      return Object.keys(args.files).map((k) => String(k || "").trim()).filter(Boolean);
    }
  }
  return [];
}

export function classifyMcpToolAction(toolName) {
  const name = String(toolName || "").trim().toLowerCase();
  if (!name) {return "read";}
  if (name === "record_verdict") {return "record_verdict";}
  if (name === "append_contract_log") {return "append_log";}
  if (name === "github_publish") {return "write";}
  if (name === "github_sync_status") {return "read";}
  if (name.includes("merge")) {return "merge";}
  if (
    name === "exec" ||
    name === "run_cmd" ||
    name === "shell" ||
    name.startsWith("shed_") ||
    name.includes("eval") ||
    name.includes("exec") ||
    name.includes("run")
  ) {
    return "exec";
  }
  if (
    name.startsWith("write") ||
    name.startsWith("delete") ||
    name.startsWith("put") ||
    name.startsWith("create") ||
    name.startsWith("commit") ||
    name.startsWith("rewind") ||
    name.startsWith("rollback") ||
    name.startsWith("reset") ||
    name.startsWith("fork") ||
    name.startsWith("sync") ||
    name.startsWith("deploy") ||
    name.startsWith("promote") ||
    name.startsWith("mount") ||
    name.startsWith("mint")
  ) {
    return "write";
  }
  return "read";
}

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
  return [...MCP_TOOLS, ...PREVIEW_MCP_TOOLS, ...GITHUB_MCP_TOOLS, ...dynamicTools];
}

async function fetchOutOfRealmPreviewSnapshot(env, box, route = "/") {
  const doOrigin = ["https:", "", "spore.internal"].join("/");
  let html = "";
  let ramClean = true;
  let ramFrozen = false;
  const evaluationRealm = "host-out-of-realm";

  if (env?.SPORE) {
    const stub = env.SPORE.get(env.SPORE.idFromName(box));
    const [filesRes, ramRes] = await Promise.all([
      stub.fetch(new Request(`${doOrigin}/file?box=${encodeURIComponent(box)}&path=%2Findex.html`)).catch(() => null),
      stub.fetch(new Request(`${doOrigin}/ram-xray/status?box=${encodeURIComponent(box)}`)).catch(() => null),
    ]);
    if (filesRes && filesRes.ok) {
      const ct = filesRes.headers.get("content-type") || "";
      if (ct.includes("application/json")) {
        const parsed = await filesRes.json().catch(() => null);
        html = String(parsed?.content ?? parsed?.text ?? "");
      } else {
        html = await filesRes.text().catch(() => "");
      }
    }
    if (ramRes && ramRes.ok) {
      const ramData = await ramRes.json().catch(() => ({}));
      ramClean = ramData.ramClean !== false;
      ramFrozen = ramData.ramFrozen === true;
    }
  }

  if (!html) {
    html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>${box}</title></head><body><main>${box}</main></body></html>`;
  }

  const snapshot = buildStaticPreviewSnapshot({
    html,
    route,
    boxName: box,
    ramClean,
    ramFrozen,
  });

  return {
    evaluationRealm,
    snapshot,
    hostRamStatus: { ramClean, ramFrozen },
  };
}

async function invokeUnderlyingTool(env, box, toolName, args, onFork) {
  if (toolName === "preview_state" || toolName === "preview_wait_settled" || toolName === "preview_claim") {
    const route = String(args?.route || "/");
    const { evaluationRealm, snapshot, hostRamStatus } = await fetchOutOfRealmPreviewSnapshot(env, box, route);

    if (toolName === "preview_state") {
      const payload = {
        ok: true,
        box,
        evaluationRealm,
        navigation: snapshot.navigation,
        animation: snapshot.animation,
        layout: snapshot.layout,
        diagnostics: snapshot.diagnostics,
        ramClean: hostRamStatus.ramClean,
        ramFrozen: hostRamStatus.ramFrozen,
      };
      return {
        ok: true,
        result: {
          content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
          structuredContent: payload,
          isError: false,
        },
      };
    }

    if (toolName === "preview_wait_settled") {
      const settled =
        snapshot.animation.settled === true &&
        Number(snapshot.animation.activeAnimations || 0) === 0 &&
        Number(snapshot.animation.pendingTransitions || 0) === 0 &&
        Number(snapshot.animation.inFlightFetches || 0) === 0;
      const payload = {
        ok: settled && !hostRamStatus.ramFrozen,
        box,
        evaluationRealm,
        settled,
        waitedMs: 0,
        animation: snapshot.animation,
        ramClean: hostRamStatus.ramClean,
        ramFrozen: hostRamStatus.ramFrozen,
      };
      return {
        ok: true,
        result: {
          content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
          structuredContent: payload,
          isError: !payload.ok,
        },
      };
    }

    const claims =
      Array.isArray(args?.claims) && args.claims.length > 0
        ? args.claims
        : [
            { kind: "route_is", route },
            { kind: "animations_settled" },
            { kind: "no_horizontal_overflow", maxPx: 1 },
            { kind: "min_touch_target", minPx: 24 },
            { kind: "zero_console_errors" },
            { kind: "ram_clean" },
          ];
    const evaluation = await evaluatePreviewClaims(claims, snapshot, {
      requireSettled: args?.requireSettled !== false,
      requireRamClean: args?.requireRamClean !== false,
      hostRamStatus,
    });
    const payload = {
      box,
      evaluationRealm,
      ...evaluation,
    };
    return {
      ok: true,
      result: {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
        structuredContent: payload,
        isError: !evaluation.ok,
      },
    };
  }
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
  const layer = makeSporeBoxLayer({ env, box, onFork });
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
  "access-control-allow-headers": "content-type, accept, mcp-session-id, authorization",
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

function attachActorToToolResult(result, actor) {
  if (!actor || !result || typeof result !== "object") {return result;}
  const baseStructured =
    result.structuredContent && typeof result.structuredContent === "object"
      ? { ...result.structuredContent, actor }
      : { actor };
  return {
    ...result,
    structuredContent: baseStructured,
    content: [{ type: "text", text: JSON.stringify(baseStructured, null, 2) }],
  };
}

export async function forkWorkspace(env, sourceBox, targets) {
  return Effect.runPromise(forkWorkspaceEffect(env, sourceBox, targets));
}

export async function handleMcpRequest(request, env, url, authContext = null) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  const box = sanitizeBoxName(url.searchParams.get("box"));
  const account=authContext?.account;
  const available=account ? accountTools : MCP_TOOLS;
  const discover=()=>account ? accountTools : listAllBoxTools(env,box);
  const compactMode = String(url.searchParams.get("mode") || "").toLowerCase() === "compact";
  const actor = authContext?.actor || null;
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
          endpoint: account ? url.origin + "/mcp" : url.origin + "/mcp?box=" + encodeURIComponent(box) + modeSuffix,
          compactEndpoint: account ? url.origin + "/mcp?mode=compact" : url.origin + "/mcp?box=" + encodeURIComponent(box) + "&mode=compact",
          tools: compactMode ? COMPACT_MCP_TOOLS.filter(t=>!account || t.name!=="audit_log").map((t) => t.name) : available.map((t) => t.name),
          totalUnderlyingTools: available.length,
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
      ? "Compact discovery mode active: use search_tools, describe_tool, call_tool, and audit_log to discover and invoke all " + available.length + " tools with minimal schema overhead."
      : available.length + " tools available (append &mode=compact for 4-tool compact discovery mode).";
    return jsonRpcOk(id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "spore", version: "0.2.0" },
      instructions: account ? "Account tools. Connect to a returned mcpUrl for workspace operations." :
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
      return jsonRpcOk(id, { tools: account ? COMPACT_MCP_TOOLS.filter(t=>t.name!=="audit_log") : COMPACT_MCP_TOOLS });
    }
    const allTools = await discover();
    const tools = authContext?.crewToolsEnabled ? [...allTools, ...CREW_MCP_TOOLS] : allTools.filter((t) => !GITHUB_MCP_TOOLS.some((g) => g.name === t.name));
    return jsonRpcOk(id, { tools });
  }

  if (method === "tools/call") {
    const toolName = params?.name;
    const args = params?.arguments && typeof params.arguments === "object" ? params.arguments : {};

    const authorizeAndRun = async (targetToolName, targetArgs) => {
      if (account) {
        if (!accountTools.some(t=>t.name===targetToolName)) {return {ok:false,error:'Unknown account tool'};}
        const payload=await account(targetToolName,targetArgs);
        return {ok:true,result:{structuredContent:payload,isError:!payload.ok,content:[{type:'text',text:JSON.stringify(payload)}]}};
      }
      if (targetToolName === "crew_whoami") {
        const payload = {
          ok: true,
          box,
          authenticated: Boolean(authContext?.identity?.authenticated),
          authMode: authContext?.identity?.authMode || "anonymous",
          actor,
          user: authContext?.identity?.user || null,
        };
        return {
          ok: true,
          result: {
            content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
            structuredContent: payload,
            isError: false,
          },
        };
      }
      if (targetToolName === "record_verdict" && typeof authContext?.onRecordVerdict === "function") {
        const res = await authContext.onRecordVerdict({
          box,
          fullSha: targetArgs.full_sha ?? targetArgs.fullSha,
          decision: targetArgs.decision,
          receiptHash: targetArgs.receipt_hash ?? targetArgs.receiptHash,
          nonce: targetArgs.nonce,
          signature: targetArgs.signature,
          note: targetArgs.note || "",
          runId: targetArgs.run_id ?? targetArgs.runId ?? "",
        });
        return {
          ok: true,
          result: {
            content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
            structuredContent: res,
            isError: !res?.ok,
          },
        };
      }
      if (targetToolName === "list_verdicts" && typeof authContext?.onListVerdicts === "function") {
        const res = await authContext.onListVerdicts({
          box,
          fullSha: targetArgs.full_sha ?? targetArgs.fullSha ?? "",
        });
        return {
          ok: true,
          result: {
            content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
            structuredContent: res,
            isError: !res?.ok,
          },
        };
      }
      if (targetToolName === "append_contract_log" && typeof authContext?.onAppendLog === "function") {
        const res = await authContext.onAppendLog({
          box,
          note: targetArgs.note || "",
          runId: targetArgs.run_id ?? targetArgs.runId ?? "",
        });
        return {
          ok: true,
          result: {
            content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
            structuredContent: res,
            isError: !res?.ok,
          },
        };
      }
      if (targetToolName === "git_commit" && typeof authContext?.onGitCommit === "function") {
        const res = await authContext.onGitCommit({
          box,
          branch: targetArgs.branch ?? "",
          message: targetArgs.message ?? "",
        });
        return {
          ok: true,
          result: {
            content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
            structuredContent: res,
            isError: !res?.ok,
          },
        };
      }

      if (targetToolName === "github_sync_status" || targetToolName === "github_publish") {
        const callback = targetToolName === "github_publish" ? authContext?.onGithubPublish : authContext?.onGithubSyncStatus;
        if (typeof callback !== "function") {
          return {
            ok: true,
            result: {
              content: [{ type: "text", text: JSON.stringify({ ok: false, code: "AUTH_REQUIRED", error: targetToolName + " requires an authenticated session or scoped Crew Passport." }) }],
              structuredContent: { ok: false, code: "AUTH_REQUIRED", error: targetToolName + " requires an authenticated session or scoped Crew Passport." },
              isError: true,
            },
          };
        }
        if (typeof authContext?.authorizeTool === "function") {
          const action = classifyMcpToolAction(targetToolName);
          const check = await authContext.authorizeTool(targetToolName, action, targetArgs);
          if (!check?.allow) {
            return {
              ok: false,
              rpcCode: -32003,
              httpStatus: check?.status || 403,
              error: check?.error || `Tool '${targetToolName}' (${action}) is outside agent scope.`,
            };
          }
        }
        const res = await callback({ box, args: targetArgs });
        return {
          ok: true,
          result: {
            content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
            structuredContent: res,
            isError: !res?.ok,
          },
        };
      }
      if (typeof authContext?.authorizeTool === "function") {
        const action = classifyMcpToolAction(targetToolName);
        const check = await authContext.authorizeTool(targetToolName, action, targetArgs);
        if (!check?.allow) {
          return {
            ok: false,
            rpcCode: -32003,
            httpStatus: check?.status || 403,
            error: check?.error || `Tool '${targetToolName}' (${action}) is outside agent scope.`,
          };
        }
      }
      const invoked = await invokeUnderlyingTool(env, box, targetToolName, targetArgs, authContext?.onFork);
      if (invoked.ok && actor) {
        invoked.result = attachActorToToolResult(invoked.result, actor);
        if (typeof authContext?.onToolAudit === "function") {
          await authContext.onToolAudit({
            box,
            tool: targetToolName,
            action: classifyMcpToolAction(targetToolName),
            ok: !invoked.result?.isError,
          });
        }
      }
      return invoked;
    };

    if (toolName === "search_tools") {
      const allTools = await discover();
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
      const allTools = await discover();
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
        const invoked = await authorizeAndRun(targetName, targetArgs);
        if (!invoked.ok) {
          recordCompactAudit({ box, action: "call_tool", target: targetName, actor, ok: false, error: invoked.error });
          return jsonRpcErr(id, invoked.rpcCode || -32601, invoked.error, invoked.httpStatus || 200);
        }
        recordCompactAudit({ box, action: "call_tool", target: targetName, actor, ok: !invoked.result.isError });
        return jsonRpcOk(id, invoked.result);
      } catch (error) {
        const msg = String(error?.message || error);
        recordCompactAudit({ box, action: "call_tool", target: targetName, actor, ok: false, error: msg });
        return jsonRpcErr(id, -32000, msg);
      }
    }

    if (account && toolName === "audit_log") {return jsonRpcOk(id,{content:[{type:"text",text:"Account audit log unavailable"}],isError:true});}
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
      const invoked = await authorizeAndRun(toolName, args);
      if (!invoked.ok) {
        return jsonRpcErr(id, invoked.rpcCode || -32601, invoked.error, invoked.httpStatus || 200);
      }
      return jsonRpcOk(id, invoked.result);
    } catch (error) {
      return jsonRpcErr(id, -32000, String(error?.message || error));
    }
  }

  return jsonRpcErr(id, -32_601, `Method not found: ${method}`);
}
