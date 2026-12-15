export const PUBLIC_READONLY_MCP_TOOLS = Object.freeze(
  new Set([
    "list_files",
    "read_file",
    "box_status",
    "get_status",
    "status",
    "list_history",
    "git_log",
    "scout_check",
    "preview_state",
    "preview_wait_settled",
    "preview_claim",
    "list_verdicts",
    "crew_whoami",
  ])
);

const PUBLIC_DISCOVERY_META_TOOLS = Object.freeze(new Set(["search_tools", "describe_tool"]));

const AUTH_DENY_DEFAULT = Object.freeze({
  allow: false,
  status: 401,
  code: "AUTH_REQUIRED",
  error: "MCP requires an authenticated session, break-glass token, or scoped Crew Passport.",
});

export function evaluatePublicMcpAccess({
  httpMethod = "POST",
  rpcBody = null,
  queryBox = "",
  isPublicBox = () => false,
} = {}) {
  const methodUpper = String(httpMethod || "POST").toUpperCase();
  const safeQueryBox = String(queryBox || "").trim().toLowerCase();
  const discoveryBox = safeQueryBox && isPublicBox(safeQueryBox) ? safeQueryBox : "blood";

  if (methodUpper === "OPTIONS" || methodUpper === "GET") {
    return {
      allow: true,
      tier: "public-readonly",
      effectiveBox: discoveryBox,
      reason: "discovery",
    };
  }
  if (!rpcBody || typeof rpcBody !== "object" || Array.isArray(rpcBody)) {
    return AUTH_DENY_DEFAULT;
  }

  const rpcMethod = String(rpcBody.method || "").trim();
  if (rpcMethod === "initialize" || rpcMethod === "ping" || rpcMethod === "tools/list") {
    return {
      allow: true,
      tier: "public-readonly",
      effectiveBox: discoveryBox,
      reason: `discovery:${rpcMethod}`,
    };
  }

  if (rpcMethod !== "tools/call") {
    return AUTH_DENY_DEFAULT;
  }

  const params = rpcBody.params && typeof rpcBody.params === "object" ? rpcBody.params : {};
  const outerTool = String(params.name || "").trim();
  const outerArgs = params.arguments && typeof params.arguments === "object" ? params.arguments : {};

  if (PUBLIC_DISCOVERY_META_TOOLS.has(outerTool)) {
    return {
      allow: true,
      tier: "public-readonly",
      effectiveBox: discoveryBox,
      reason: `meta:${outerTool}`,
    };
  }

  const innerTool = outerTool === "call_tool" ? String(outerArgs.name || "").trim() : outerTool;
  const innerArgs =
    outerTool === "call_tool" && outerArgs.arguments && typeof outerArgs.arguments === "object"
      ? outerArgs.arguments
      : outerArgs;
  const requestedBox = String(innerArgs?.box || outerArgs?.box || safeQueryBox || "")
    .trim()
    .toLowerCase();

  if (!innerTool || !PUBLIC_READONLY_MCP_TOOLS.has(innerTool)) {
    return {
      allow: false,
      status: 401,
      code: "AUTH_REQUIRED",
      error: `Tool '${innerTool || outerTool}' requires an authenticated session or scoped Crew Passport.`,
    };
  }

  if (!requestedBox || !isPublicBox(requestedBox)) {
    return {
      allow: false,
      status: 401,
      code: "AUTH_REQUIRED",
      error: "Public read-only MCP is limited to showcase boxes. Sign in or present a Crew Passport for private boxes.",
    };
  }

  return {
    allow: true,
    tier: "public-readonly",
    effectiveBox: requestedBox,
    reason: `readonly:${innerTool}`,
  };
}

export function mcpToolTargetOptions(action) {
  const clean = String(action || "read").trim().toLowerCase();
  if (clean === "read" || clean === "git_read") {
    return { action: clean };
  }
  return { action: clean, requireWrite: true };
}

export async function resolveAuthenticatedMcpBox({ rawBox, resolveTarget }) {
  const requested = String(rawBox || "").trim();
  if (!requested) {
    return { ok: false, status: 400, code: "BOX_REQUIRED", error: "MCP requires ?box=<name>." };
  }
  const target = await resolveTarget(requested, mcpToolTargetOptions("read"));
  if (!target || !target.ok) {
    return {
      ok: false,
      status: target?.status || 401,
      code: target?.code || "AUTH_REQUIRED",
      error: target?.error || "Not authorized for this box.",
    };
  }
  if (!target.box) {
    return { ok: false, status: 404, code: "BOX_NOT_FOUND", error: "Box could not be resolved." };
  }
  return { ok: true, requestedBox: requested, doName: target.box, target };
}

export function evaluateOrphanDoAccess({ identity, name, registeredDoNames = [], friendlyLookupBox = "" } = {}) {
  if (!identity?.authenticated || identity?.authMode === "crew-passport" || identity?.user?.isAdmin !== true) {
    return { allow: false, status: identity?.authenticated ? 403 : 401, code: "ADMIN_REQUIRED", error: "Admin only." };
  }
  const clean = String(name || "").trim();
  if (!clean || clean.startsWith("__") || clean.includes("/")) {
    return { allow: false, status: 400, code: "INVALID_DO_NAME", error: "A plain Durable Object name is required." };
  }
  if (registeredDoNames.includes(clean) || friendlyLookupBox === clean) {
    return {
      allow: false,
      status: 409,
      code: "DO_IS_REGISTERED",
      error: "This name is a registered box workspace; use the normal box APIs instead.",
    };
  }
  return { allow: true, status: 200, code: "OK" };
}
