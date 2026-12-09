import { isBlockedNetworkHost } from "./net-proxy.mjs";

const ENC = new TextEncoder();
const DEC = new TextDecoder();

function fsErr(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

function normalizeRel(rawPath) {
  const parts = String(rawPath || "/")
    .split("/")
    .filter((p) => p && p !== ".");
  for (const p of parts) {
    if (p === "..") {throw fsErr("EACCES", "path traversal blocked");}
  }
  return parts;
}

function sanitizeServerName(raw) {
  const clean = String(raw || "")
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9._-]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, 40);
  if (!clean || clean === "readme" || clean === "servers.json") {return "";}
  return clean;
}

function sanitizeToolSegment(name) {
  return String(name || "")
    .trim()
    .replaceAll(/[^a-zA-Z0-9._-]+/g, "_")
    .slice(0, 80);
}

const RESERVED_JS_IDS = new Set([
  "default",
  "delete",
  "export",
  "function",
  "import",
  "return",
  "class",
  "const",
  "let",
  "var",
  "callTool",
  "listTools",
  "server",
]);

function toJsExportIdentifier(segment, used) {
  let id = String(segment || "tool")
    .replaceAll(/[^a-zA-Z0-9_$]+/g, "_")
    .replace(/^[^a-zA-Z_$]+/, "fn_");
  if (!id || RESERVED_JS_IDS.has(id)) {
    id = "tool_" + id;
  }
  let candidate = id;
  let n = 2;
  while (used.has(candidate)) {
    candidate = id + "_" + n;
    n += 1;
  }
  used.add(candidate);
  return candidate;
}

export function generateServerCodemodeModule(server) {
  const serverName = String(server?.name || "peer");
  const toolsList = server?.tools instanceof Map ? [...server.tools.values()] : [];
  toolsList.sort((a, b) => (a.segment < b.segment ? -1 : a.segment > b.segment ? 1 : 0));
  const used = new Set();
  const catalog = [];
  const fnLines = [];
  const exportKeys = [];
  for (const tool of toolsList) {
    const jsId = toJsExportIdentifier(tool.segment, used);
    const req = Array.isArray(tool.inputSchema?.required) ? tool.inputSchema.required : [];
    catalog.push({
      name: tool.name,
      segment: tool.segment,
      exportName: jsId,
      description: String(tool.description || "").slice(0, 160),
      required: req,
    });
    fnLines.push(
      "export function " + jsId + "(args = {}) { return callTool(" + JSON.stringify(tool.segment) + ", args); }"
    );
    exportKeys.push(jsId);
  }
  const baseDir = "/mnt/mcp/" + serverName;
  return [
    'import * as std from "qjs:std";',
    "export const server = " + JSON.stringify(serverName) + ";",
    "const TOOL_CATALOG = " + JSON.stringify(catalog) + ";",
    "let callSeq = 0;",
    "export function listTools() { return TOOL_CATALOG; }",
    "export function callTool(segment, args = {}) {",
    '  const clean = String(segment || "").replaceAll(/[^a-zA-Z0-9._-]+/g, "_");',
    "  if (!clean) { throw new Error('Tool name is required'); }",
    "  const callPath = " + JSON.stringify(baseDir + "/tools/") + ' + clean + "/call";',
    '  const f = std.open(callPath, "w");',
    '  if (!f) { throw new Error("Failed to open " + callPath); }',
    "  f.puts(JSON.stringify(args && typeof args === 'object' ? args : {}));",
    "  f.close();",
    "  callSeq += 1;",
    "  const outPath = " + JSON.stringify(baseDir + "/tools/") + ' + clean + "/last." + Date.now() + "_" + callSeq + ".json";',
    "  const raw = std.loadFile(outPath) || std.loadFile(" + JSON.stringify(baseDir + "/tools/") + ' + clean + "/last.json") || "{}";',
    "  try { return JSON.parse(raw); } catch { return { ok: false, raw }; }",
    "}",
    ...fnLines,
    "export default { server, listTools, callTool" + (exportKeys.length ? ", " + exportKeys.join(", ") : "") + " };",
    "",
  ].join(String.fromCharCode(10));
}

function parseJsonRpcPayload(contentType, rawText) {
  const ct = String(contentType || "").toLowerCase();
  if (ct.includes("text/event-stream") || rawText.trimStart().startsWith("event:") || rawText.trimStart().startsWith("data:")) {
    const lines = rawText.split(/\r?\n/);
    let lastJson = null;
    for (const line of lines) {
      if (!line.startsWith("data:")) {continue;}
      const chunk = line.slice(5).trim();
      if (!chunk || chunk === "[DONE]") {continue;}
      try {
        lastJson = JSON.parse(chunk);
      } catch {}
    }
    if (lastJson) {return lastJson;}
  }
  return JSON.parse(rawText);
}

function extractTextFromResult(result) {
  if (!result || typeof result !== "object") {return "";}
  if (Array.isArray(result.content)) {
    const parts = [];
    for (const item of result.content) {
      if (item && item.type === "text" && typeof item.text === "string") {
        parts.push(item.text);
      }
    }
    if (parts.length > 0) {return parts.join("\n") + (parts[parts.length - 1].endsWith("\n") ? "" : "\n");}
  }
  if (result.structuredContent !== undefined) {
    return JSON.stringify(result.structuredContent, null, 2) + "\n";
  }
  return JSON.stringify(result, null, 2) + "\n";
}

function makeReadOnlyHandle(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : ENC.encode(String(bytes || ""));
  return {
    read: (offset, length) => {
      if (offset >= buf.byteLength) {return new Uint8Array(0);}
      return buf.slice(offset, Math.min(buf.byteLength, offset + length));
    },
    write: () => {
      throw fsErr("EROFS", "read-only mcpfs file");
    },
    flush: () => {},
    close: () => {},
  };
}

export class McpFs {
  constructor({ sql = null, isTainted = () => false, onTaint = null, passportAuthority = null, fetchImpl = null, localCallers = {} } = {}) {
    this.sql = sql;
    this.isTainted = typeof isTainted === "function" ? isTainted : () => false;
    this.onTaint = typeof onTaint === "function" ? onTaint : null;
    this.passportAuthority = passportAuthority || null;
    this.passportUses = new Map();
    this.flightRecorder = [];
    this.fetchImpl = fetchImpl;
    this.localCallers = { ...localCallers };
    this.servers = new Map();
    this.callCount = 0;
    this.blockedCount = 0;
    this.loadedSql = false;
    this.mode = "live";
    this.outbox = [];
    if (this.sql) {
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS mcpfs_servers (
          name TEXT PRIMARY KEY,
          url TEXT NOT NULL,
          headers_json TEXT NOT NULL DEFAULT '{}',
          mounted_at TEXT NOT NULL
        );
      `);
    }
  }

  setMode(nextMode) {
    this.mode = nextMode === "speculative" ? "speculative" : "live";
    return this.mode;
  }

  getOutbox() {
    return this.outbox.map((entry) => ({ ...entry }));
  }

  clearOutbox() {
    this.outbox = [];
  }

  async settleOutbox(entries = null) {
    this.loadPersistedServers();
    const list = Array.isArray(entries) ? entries : this.outbox;
    const prevMode = this.mode;
    this.mode = "live";
    const settled = [];
    try {
      for (const item of list) {
        const server = this.servers.get(item.server);
        if (!server) {
          settled.push({ ...item, settled: false, error: `server "${item.server}" not mounted` });
          continue;
        }
        await this.ensureDiscovered(server);
        const tool = server.tools.get(sanitizeToolSegment(item.tool));
        if (!tool) {
          settled.push({ ...item, settled: false, error: `tool "${item.tool}" not found` });
          continue;
        }
        try {
          await this.invokeTool(server, tool, JSON.stringify(item.args || {}));
          const last = JSON.parse(DEC.decode(tool.lastJson));
          settled.push({
            id: item.id,
            server: item.server,
            tool: item.tool,
            args: item.args,
            settled: true,
            ok: Boolean(last.ok),
            callMs: last.callMs || 0,
            outputPreview: DEC.decode(tool.lastTxt).trim().slice(0, 200),
          });
        } catch (error) {
          settled.push({
            id: item.id,
            server: item.server,
            tool: item.tool,
            args: item.args,
            settled: false,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    } finally {
      this.mode = prevMode;
    }
    return settled;
  }

  setPassportAuthority(authority) {
    this.passportAuthority = authority || null;
  }

  recordFlight(event) {
    const entry = { seq: this.flightRecorder.length + 1, at: new Date().toISOString(), ...event };
    this.flightRecorder.push(entry);
    if (this.flightRecorder.length > 256) {this.flightRecorder.shift();}
    return entry;
  }

  getFlightRecorder() {
    return this.flightRecorder.map((e) => ({ ...e }));
  }

  presentPassport(serverName, token) {
    const clean = sanitizeServerName(serverName);
    const server = this.servers.get(clean);
    if (!server) {return { ok: false, error: `server "${clean}" not mounted` };}
    server.passportToken = String(token || "").trim();
    this.recordFlight({
      event: "PASSPORT_PRESENTED",
      server: clean,
      mountPath: `/mnt/mcp/${clean}/passport`,
      tainted: Boolean(this.isTainted()),
      tokenLength: server.passportToken.length,
    });
    return { ok: true, server: clean };
  }

  registerLocalServer(name, { description = "Local Durable Object MCP server", trust = "neutral", rpc }) {
    const clean = sanitizeServerName(name);
    if (!clean || typeof rpc !== "function") {
      throw new Error("Invalid local MCP server registration");
    }
    this.localCallers[clean] = { description, trust, rpc };
    if (!this.servers.has(clean)) {
      this.servers.set(clean, {
        name: clean,
        transport: "local-do",
        trust: trust === "untrusted" || trust === "sensitive" ? trust : "neutral",
        passportToken: "",
        url: `do://${clean}/mcp`,
        description,
        headers: {},
        sessionId: null,
        initialized: false,
        toolsLoaded: false,
        tools: new Map(),
        resourcesLoaded: false,
        resources: new Map(),
        calls: [],
        lastError: null,
        mountedAt: new Date().toISOString(),
      });
    } else {
      const existing = this.servers.get(clean);
      existing.trust = trust === "untrusted" || trust === "sensitive" ? trust : existing.trust || "neutral";
    }
  }

  loadPersistedServers() {
    if (this.loadedSql || !this.sql) {return;}
    this.loadedSql = true;
    const rows = this.sql.exec("SELECT name, url, headers_json, mounted_at FROM mcpfs_servers ORDER BY name").toArray();
    for (const row of rows) {
      const name = sanitizeServerName(row.name);
      if (!name || this.servers.has(name)) {continue;}
      let headers = {};
      try {
        headers = JSON.parse(row.headers_json || "{}");
      } catch {}
      this.servers.set(name, {
        name,
        transport: "http",
        url: String(row.url || ""),
        description: "Remote Streamable HTTP MCP server",
        headers,
        sessionId: null,
        initialized: false,
        toolsLoaded: false,
        tools: new Map(),
        resourcesLoaded: false,
        resources: new Map(),
        calls: [],
        lastError: null,
        mountedAt: String(row.mounted_at || new Date().toISOString()),
      });
    }
  }

  async sendRpc(server, method, params = {}) {
    if (server.transport === "local-do") {
      const entry = this.localCallers[server.name];
      if (!entry) {throw new Error(`local MCP caller missing for ${server.name}`);}
      return await entry.rpc({
        jsonrpc: "2.0",
        id: Date.now() + Math.floor(Math.random() * 1000),
        method,
        params,
      });
    }

    let parsed;
    try {
      parsed = new URL(server.url);
    } catch {
      throw new Error(`Invalid MCP URL: ${server.url}`);
    }
    if (parsed.protocol !== "https:") {
      throw new Error("Only HTTPS remote MCP servers are allowed");
    }
    if (isBlockedNetworkHost(parsed.hostname)) {
      throw new Error(`Private or loopback MCP host "${parsed.hostname}" is blocked`);
    }

    const headers = new Headers({
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "user-agent": "spore-mcpfs/0.1",
    });
    if (server.sessionId) {
      headers.set("mcp-session-id", server.sessionId);
    }
    for (const [k, v] of Object.entries(server.headers || {})) {
      if (k && typeof v === "string") {headers.set(k, v);}
    }

    const doFetch = this.fetchImpl || ((input, init) => fetch(input, init));
    const res = await doFetch(parsed.toString(), {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Date.now() + Math.floor(Math.random() * 1000),
        method,
        params,
      }),
    });
    const sid = res.headers?.get?.("mcp-session-id");
    if (sid) {server.sessionId = sid;}
    const rawText = await res.text();
    if (!res.ok) {
      throw new Error(`MCP HTTP ${res.status}: ${rawText.slice(0, 240)}`);
    }
    return parseJsonRpcPayload(res.headers?.get?.("content-type") || "", rawText);
  }

  async ensureDiscovered(server) {
    if (server.toolsLoaded) {return;}
    try {
      if (!server.initialized) {
        await this.sendRpc(server, "initialize", {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "spore-mcpfs", version: "0.1.0" },
        }).catch(() => {});
        server.initialized = true;
      }
      const listed = await this.sendRpc(server, "tools/list", {});
      const tools = Array.isArray(listed?.result?.tools) ? listed.result.tools : [];
      server.tools.clear();
      for (const tool of tools) {
        const seg = sanitizeToolSegment(tool?.name);
        if (!seg) {continue;}
        server.tools.set(seg, {
          segment: seg,
          name: String(tool.name),
          description: String(tool.description || ""),
          inputSchema: tool.inputSchema || { type: "object", properties: {} },
          lastJson: ENC.encode(JSON.stringify({ ok: false, note: "not called yet; write JSON arguments to ./call" }, null, 2) + "\n"),
          lastTxt: ENC.encode(""),
          callCount: 0,
          pendingCall: null,
        });
      }
      server.toolsLoaded = true;
      server.lastError = null;
    } catch (error) {
      server.lastError = error instanceof Error ? error.message : String(error);
    }

    if (!server.resourcesLoaded) {
      server.resourcesLoaded = true;
      try {
        const resList = await this.sendRpc(server, "resources/list", {});
        const resources = Array.isArray(resList?.result?.resources) ? resList.result.resources : [];
        server.resources.clear();
        for (const r of resources) {
          const seg = sanitizeToolSegment(r?.name || r?.uri);
          if (!seg || !r?.uri) {continue;}
          server.resources.set(seg, {
            segment: seg,
            uri: String(r.uri),
            name: String(r.name || seg),
            mimeType: String(r.mimeType || "text/plain"),
            cachedBytes: null,
          });
        }
      } catch {}
    }
  }

  async mountServer({ name, url, headers = {}, trust = "neutral" }) {
    this.loadPersistedServers();
    const clean = sanitizeServerName(name);
    if (!clean) {
      return { ok: false, status: 400, error: "Invalid server name (use letters, digits, -, _)." };
    }
    if (this.localCallers[clean]) {
      return { ok: false, status: 400, error: `Server name "${clean}" is reserved for a local mount.` };
    }
    let parsed;
    try {
      parsed = new URL(String(url || ""));
    } catch {
      return { ok: false, status: 400, error: "Invalid MCP server URL." };
    }
    if (parsed.protocol !== "https:") {
      return { ok: false, status: 400, error: "Only HTTPS MCP endpoints can be mounted." };
    }
    if (isBlockedNetworkHost(parsed.hostname)) {
      return {
        ok: false,
        status: 403,
        error: `Host "${parsed.hostname}" is private/local and cannot be mounted.`,
      };
    }

    const safeHeaders = {};
    if (headers && typeof headers === "object") {
      for (const [k, v] of Object.entries(headers)) {
        if (k && typeof v === "string" && v.length <= 4096) {
          safeHeaders[String(k)] = v;
        }
      }
    }

    const now = new Date().toISOString();
    const safeTrust = trust === "untrusted" || trust === "sensitive" ? trust : "neutral";
    const server = {
      name: clean,
      transport: "http",
      trust: safeTrust,
      url: parsed.toString(),
      description: "Remote Streamable HTTP MCP server",
      headers: safeHeaders,
      sessionId: null,
      initialized: false,
      toolsLoaded: false,
      tools: new Map(),
      resourcesLoaded: false,
      resources: new Map(),
      calls: [],
      lastError: null,
      mountedAt: now,
    };

    await this.ensureDiscovered(server);
    if (!server.toolsLoaded && server.lastError) {
      return { ok: false, status: 502, error: `Could not discover tools from ${parsed.hostname}: ${server.lastError}` };
    }

    this.servers.set(clean, server);
    if (this.sql) {
      this.sql.exec(
        "INSERT OR REPLACE INTO mcpfs_servers (name, url, headers_json, mounted_at) VALUES (?, ?, ?, ?)",
        clean,
        server.url,
        JSON.stringify(safeHeaders),
        now
      );
    }

    return {
      ok: true,
      name: clean,
      trust: server.trust,
      mountPath: `/mnt/mcp/${clean}`,
      url: server.url,
      secretHeadersConfigured: Object.keys(safeHeaders).length,
      toolCount: server.tools.size,
      resourceCount: server.resources.size,
      tools: [...server.tools.keys()],
    };
  }

  unmountServer(name) {
    this.loadPersistedServers();
    const clean = sanitizeServerName(name);
    if (!clean || this.localCallers[clean]) {
      return { ok: false, error: "Cannot unmount built-in local MCP server." };
    }
    const existed = this.servers.delete(clean);
    if (this.sql) {
      this.sql.exec("DELETE FROM mcpfs_servers WHERE name = ?", clean);
    }
    return { ok: true, removed: existed, name: clean };
  }

  async invokeTool(server, tool, rawInputText) {
    const started = Date.now();
    const tainted = Boolean(this.isTainted());
    const trust = server.trust || "neutral";
    if (tainted && server.transport !== "local-do" && trust !== "sensitive") {
      this.blockedCount += 1;
      const blockedPayload = {
        ok: false,
        blocked: true,
        code: "TAINT_CUTOFF",
        server: server.name,
        tool: tool.name,
        error: "kw_warden taint active: external MCP calls cut off automatically after sensitive file read.",
        at: new Date().toISOString(),
      };
      tool.lastJson = ENC.encode(JSON.stringify(blockedPayload, null, 2) + "\n");
      tool.lastTxt = ENC.encode(`[BLOCKED TAINT_CUTOFF] ${blockedPayload.error}\n`);
      server.calls.push({
        at: blockedPayload.at,
        tool: tool.name,
        ok: false,
        blocked: true,
        code: "TAINT_CUTOFF",
        ms: Date.now() - started,
      });
      this.recordFlight({
        event: "WRITE_FENCE_BLOCKED",
        server: server.name,
        tool: tool.name,
        tainted: true,
        errno: "EACCES",
        code: "TAINT_CUTOFF",
        reason: blockedPayload.error,
      });
      throw fsErr("EACCES", blockedPayload.error);
    }

    let args = {};
    const trimmed = String(rawInputText || "").trim();
    if (trimmed) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          args = parsed;
        } else {
          throw new Error("MCP tool arguments must be a JSON object");
        }
      } catch (error) {
        const badPayload = {
          ok: false,
          code: "INVALID_JSON_ARGS",
          tool: tool.name,
          error: error instanceof Error ? error.message : String(error),
        };
        tool.lastJson = ENC.encode(JSON.stringify(badPayload, null, 2) + "\n");
        tool.lastTxt = ENC.encode(`[ERROR] ${badPayload.error}\n`);
        throw fsErr("EINVAL", badPayload.error);
      }
    }

    if (trust === "sensitive") {
      const check = this.passportAuthority
        ? await this.passportAuthority.verifyPassport(server.passportToken || "", {
            server: server.name,
            tool: tool.name,
            args,
            tainted,
            usedCounts: this.passportUses,
          })
        : {
            ok: false,
            code: tainted ? "TAINT_WRITE_FENCE_BLOCKED" : "MISSING_PASSPORT",
            reason: "No ToolPassport authority configured for write-fenced sensitive MCP mount.",
            passport: null,
          };

      if (!check.ok) {
        this.blockedCount += 1;
        const blockedPayload = {
          ok: false,
          blocked: true,
          errno: "EACCES",
          code: check.code,
          server: server.name,
          tool: tool.name,
          tainted,
          error: check.reason,
          passportId: check.passport?.id || null,
          at: new Date().toISOString(),
        };
        tool.lastJson = ENC.encode(JSON.stringify(blockedPayload, null, 2) + "\n");
        tool.lastTxt = ENC.encode(`[BLOCKED ${check.code}] ${check.reason}\n`);
        server.calls.push({
          at: blockedPayload.at,
          tool: tool.name,
          ok: false,
          blocked: true,
          code: check.code,
          ms: Date.now() - started,
        });
        this.recordFlight({
          event: "WRITE_FENCE_BLOCKED",
          server: server.name,
          tool: tool.name,
          mountPath: `/mnt/mcp/${server.name}/tools/${tool.name}/call`,
          tainted,
          errno: "EACCES",
          code: check.code,
          passportId: check.passport?.id || null,
          reason: check.reason,
        });
        throw fsErr("EACCES", `[${check.code}] ${check.reason}`);
      }

      const prevUses = Number(this.passportUses.get(check.passport.id) || 0);
      this.passportUses.set(check.passport.id, prevUses + 1);
      this.recordFlight({
        event: "PASSPORT_VERIFIED",
        server: server.name,
        tool: tool.name,
        mountPath: `/mnt/mcp/${server.name}/tools/${tool.name}/call`,
        tainted,
        code: check.code,
        passportId: check.passport.id,
        uses: prevUses + 1,
        maxCalls: check.passport.maxCalls,
        reason: check.reason,
      });
    }

    if (trust === "untrusted") {
      if (this.onTaint) {
        this.onTaint({
          server: server.name,
          tool: tool.name,
          path: `/mnt/mcp/${server.name}/tools/${tool.name}`,
          reason: "untrusted_mcp_read",
        });
      }
      this.recordFlight({
        event: "UNTRUSTED_READ_TAINT",
        server: server.name,
        tool: tool.name,
        mountPath: `/mnt/mcp/${server.name}/tools/${tool.name}/call`,
        tainted: true,
        code: "TAINT_SET",
        reason: `Read from untrusted mount /mnt/mcp/${server.name} tainted process via kw_warden.`,
      });
    }

    if (this.mode === "speculative") {
      const at = new Date().toISOString();
      const id = `out-${this.outbox.length + 1}-${Date.now().toString(36)}`;
      const entry = {
        id,
        at,
        server: server.name,
        tool: tool.name,
        args,
        speculative: true,
      };
      this.outbox.push(entry);
      const simRecord = {
        ok: true,
        speculative: true,
        queued: true,
        outboxId: id,
        server: server.name,
        tool: tool.name,
        args,
        at,
        note: "Queued in speculative outbox; external side effect withheld until settled.",
      };
      tool.lastJson = ENC.encode(JSON.stringify(simRecord, null, 2) + "\n");
      tool.lastTxt = ENC.encode(JSON.stringify(simRecord) + "\n");
      server.calls.push({ at, tool: tool.name, ok: true, speculative: true, outboxId: id, ms: Date.now() - started });
      return;
    }

    try {
      const rpc = await this.sendRpc(server, "tools/call", {
        name: tool.name,
        arguments: args,
      });
      const callMs = Date.now() - started;
      const at = new Date().toISOString();
      this.callCount += 1;
      tool.callCount += 1;

      if (rpc?.error) {
        const errPayload = {
          ok: false,
          server: server.name,
          tool: tool.name,
          callMs,
          at,
          error: rpc.error,
        };
        tool.lastJson = ENC.encode(JSON.stringify(errPayload, null, 2) + "\n");
        tool.lastTxt = ENC.encode(`[MCP ERROR] ${rpc.error.message || JSON.stringify(rpc.error)}\n`);
        server.calls.push({ at, tool: tool.name, ok: false, ms: callMs });
        return;
      }

      const result = rpc?.result || {};
      const record = {
        ok: !result.isError,
        server: server.name,
        tool: tool.name,
        callMs,
        at,
        isError: Boolean(result.isError),
        structuredContent: result.structuredContent ?? null,
        content: result.content ?? [],
      };
      tool.lastJson = ENC.encode(JSON.stringify(record, null, 2) + "\n");
      tool.lastTxt = ENC.encode(extractTextFromResult(result));
      server.calls.push({ at, tool: tool.name, ok: !result.isError, ms: callMs });
      if (server.calls.length > 64) {server.calls.shift();}
    } catch (error) {
      const callMs = Date.now() - started;
      const at = new Date().toISOString();
      const msg = error instanceof Error ? error.message : String(error);
      const errPayload = { ok: false, server: server.name, tool: tool.name, callMs, at, error: msg };
      tool.lastJson = ENC.encode(JSON.stringify(errPayload, null, 2) + "\n");
      tool.lastTxt = ENC.encode(`[MCP ERROR] ${msg}\n`);
      server.calls.push({ at, tool: tool.name, ok: false, ms: callMs, error: msg });
      throw fsErr("EIO", msg);
    }
  }

  readmeBytes() {
    return ENC.encode(
      [
        "Spore mcpfs — Plan 9 filesystem for MCP servers (/mnt/mcp)",
        "",
        "Browse tools with standard UNIX commands (0 schema bloat):",
        "  ls /mnt/mcp/",
        "  ls /mnt/mcp/peer/tools/",
        "  cat /mnt/mcp/peer/tools/exec/schema.json | jq '.properties'",
        "",
        "Call any MCP tool by writing JSON arguments to ./call and reading ./last.txt or ./last.json:",
        "  echo '{\"cmd\":\"uname -srm\"}' > /mnt/mcp/peer/tools/exec/call",
        "  cat /mnt/mcp/peer/tools/exec/last.txt",
        "",
        "Or use Codemode-over-MCPFS in one QuickJS turn via auto-generated /mnt/mcp/<server>/index.mjs:",
        "  qjs --std -m -e 'import peer from \"/mnt/mcp/peer/index.mjs\"; print(JSON.stringify(peer.listTools()));'",
        "",
        "Mount remote HTTPS MCP servers via POST /api/mcpfs/mount or `spore mcpfs mount <name> <url>`.",
        "Host-side auth headers never enter Linux; kw_warden taint cuts off external MCP calls automatically.",
        "",
      ].join("\n")
    );
  }

  serversJsonBytes() {
    const list = [...this.servers.values()].map((s) => ({
      name: s.name,
      transport: s.transport,
      url: s.url,
      mountPath: `/mnt/mcp/${s.name}`,
      toolCount: s.tools.size,
      resourceCount: s.resources.size,
      secretHeadersConfigured: Object.keys(s.headers || {}).length,
      calls: s.calls.length,
    }));
    return ENC.encode(JSON.stringify({ servers: list }, null, 2) + "\n");
  }

  serverInfoBytes(server) {
    return ENC.encode(
      JSON.stringify(
        {
          name: server.name,
          transport: server.transport,
          url: server.url,
          description: server.description,
          secretHeadersConfigured: Object.keys(server.headers || {}).length,
          toolCount: server.tools.size,
          resourceCount: server.resources.size,
          calls: server.calls.length,
          lastError: server.lastError,
          mountedAt: server.mountedAt,
        },
        null,
        2
      ) + "\n"
    );
  }

  serverCallsBytes(server) {
    return ENC.encode(server.calls.map((c) => JSON.stringify(c)).join("\n") + (server.calls.length ? "\n" : ""));
  }

  async resolveNode(rawPath) {
    this.loadPersistedServers();
    const parts = normalizeRel(rawPath);
    if (parts.length === 0) {return { kind: "root" };}
    if (parts.length === 1 && parts[0] === "README") {
      return { kind: "file", bytes: this.readmeBytes(), mode: 0o444 };
    }
    if (parts.length === 1 && parts[0] === "servers.json") {
      return { kind: "file", bytes: this.serversJsonBytes(), mode: 0o444 };
    }
    if (parts.length === 1 && parts[0] === "outbox.json") {
      return {
        kind: "file",
        bytes: ENC.encode(JSON.stringify({ mode: this.mode, queued: this.outbox }, null, 2) + "\n"),
        mode: 0o444,
      };
    }
    if (parts.length === 1 && parts[0] === "flight.jsonl") {
      const text = this.flightRecorder.map((e) => JSON.stringify(e)).join("\n") + (this.flightRecorder.length ? "\n" : "");
      return { kind: "file", bytes: ENC.encode(text), mode: 0o444 };
    }

    const server = this.servers.get(parts[0]);
    if (!server) {throw fsErr("ENOENT", rawPath);}
    if (parts.length === 1) {return { kind: "server-dir", server };}

    await this.ensureDiscovered(server);

    if (parts.length === 2) {
      if (parts[1] === "index.mjs") {
        return { kind: "file", bytes: ENC.encode(generateServerCodemodeModule(server)), mode: 0o444 };
      }
      if (parts[1] === "info.json") {
        return { kind: "file", bytes: this.serverInfoBytes(server), mode: 0o444 };
      }
      if (parts[1] === "passport") {
        return { kind: "passport-file", server };
      }
      if (parts[1] === "calls.jsonl") {
        for (const t of server.tools.values()) {
          if (t.pendingCall) {await t.pendingCall.catch(() => {});}
        }
        return { kind: "file", bytes: this.serverCallsBytes(server), mode: 0o444 };
      }
      if (parts[1] === "tools") {return { kind: "tools-dir", server };}
      if (parts[1] === "resources") {return { kind: "resources-dir", server };}
      throw fsErr("ENOENT", rawPath);
    }

    if (parts[1] === "tools") {
      const tool = server.tools.get(parts[2]);
      if (!tool) {throw fsErr("ENOENT", rawPath);}
      if (parts.length === 3) {return { kind: "tool-dir", server, tool };}
      if (parts.length === 4) {
        if (parts[3] === "description.txt") {
          return { kind: "file", bytes: ENC.encode((tool.description || "") + "\n"), mode: 0o444 };
        }
        if (parts[3] === "schema.json") {
          return { kind: "file", bytes: ENC.encode(JSON.stringify(tool.inputSchema, null, 2) + "\n"), mode: 0o444 };
        }
        if (parts[3] === "last.json" || /^last\.[^/]+\.json$/.test(parts[3])) {
          if (tool.pendingCall) {await tool.pendingCall.catch(() => {});}
          return { kind: "file", bytes: tool.lastJson, mode: 0o444 };
        }
        if (parts[3] === "last.txt" || /^last\.[^/]+\.txt$/.test(parts[3])) {
          if (tool.pendingCall) {await tool.pendingCall.catch(() => {});}
          return { kind: "file", bytes: tool.lastTxt, mode: 0o444 };
        }
        if (parts[3] === "call") {
          return { kind: "call-file", server, tool };
        }
      }
      throw fsErr("ENOENT", rawPath);
    }

    if (parts[1] === "resources" && parts.length === 3) {
      const resource = server.resources.get(parts[2]);
      if (!resource) {throw fsErr("ENOENT", rawPath);}
      return { kind: "resource-file", server, resource };
    }

    throw fsErr("ENOENT", rawPath);
  }

  async readResourceBytes(server, resource) {
    if (resource.cachedBytes) {return resource.cachedBytes;}
    const rpc = await this.sendRpc(server, "resources/read", { uri: resource.uri });
    const contents = Array.isArray(rpc?.result?.contents) ? rpc.result.contents : [];
    const first = contents[0];
    let text = "";
    if (first && typeof first.text === "string") {text = first.text;}
    else if (first && typeof first.blob === "string") {text = first.blob;}
    resource.cachedBytes = ENC.encode(text);
    return resource.cachedBytes;
  }

  async getattr(rawPath) {
    const node = await this.resolveNode(rawPath);
    const now = Date.now();
    if (
      node.kind === "root" ||
      node.kind === "server-dir" ||
      node.kind === "tools-dir" ||
      node.kind === "resources-dir" ||
      node.kind === "tool-dir"
    ) {
      return { type: "dir", mode: 0o755, size: 0, mtimeMs: now };
    }
    if (node.kind === "call-file" || node.kind === "passport-file") {
      return { type: "file", mode: 0o666, size: 0, mtimeMs: now };
    }
    if (node.kind === "resource-file") {
      const bytes = node.resource.cachedBytes || new Uint8Array(0);
      return { type: "file", mode: 0o444, size: bytes.byteLength, mtimeMs: now };
    }
    return { type: "file", mode: node.mode || 0o444, size: node.bytes.byteLength, mtimeMs: now };
  }

  async readdir(rawPath) {
    const node = await this.resolveNode(rawPath);
    if (node.kind === "root") {
      const out = [
        { name: "README", type: "file" },
        { name: "flight.jsonl", type: "file" },
        { name: "outbox.json", type: "file" },
        { name: "servers.json", type: "file" },
      ];
      for (const name of [...this.servers.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
        out.push({ name, type: "dir" });
      }
      return out;
    }
    if (node.kind === "server-dir") {
      return [
        { name: "calls.jsonl", type: "file" },
        { name: "index.mjs", type: "file" },
        { name: "info.json", type: "file" },
        { name: "passport", type: "file" },
        { name: "resources", type: "dir" },
        { name: "tools", type: "dir" },
      ];
    }
    if (node.kind === "tools-dir") {
      return [...node.server.tools.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map((name) => ({ name, type: "dir" }));
    }
    if (node.kind === "resources-dir") {
      return [...node.server.resources.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map((name) => ({ name, type: "file" }));
    }
    if (node.kind === "tool-dir") {
      return [
        { name: "call", type: "file" },
        { name: "description.txt", type: "file" },
        { name: "last.json", type: "file" },
        { name: "last.txt", type: "file" },
        { name: "schema.json", type: "file" },
      ];
    }
    throw fsErr("ENOTDIR", rawPath);
  }

  async open(rawPath) {
    const node = await this.resolveNode(rawPath);
    if (node.kind === "file") {
      return makeReadOnlyHandle(node.bytes);
    }
    if (node.kind === "resource-file") {
      const bytes = await this.readResourceBytes(node.server, node.resource);
      return makeReadOnlyHandle(bytes);
    }
    if (node.kind === "passport-file") {
      const state = { buf: new Uint8Array(0), dirty: false };
      const commitPassport = () => {
        if (!state.dirty) {return;}
        state.dirty = false;
        this.presentPassport(node.server.name, DEC.decode(state.buf));
      };
      return {
        read: () => new Uint8Array(0),
        write: async (offset, data) => {
          const chunk = data instanceof Uint8Array ? data : new Uint8Array(data);
          const end = offset + chunk.byteLength;
          if (end > state.buf.byteLength) {
            const grown = new Uint8Array(end);
            grown.set(state.buf, 0);
            state.buf = grown;
          }
          state.buf.set(chunk, offset);
          state.dirty = true;
          return chunk.byteLength;
        },
        flush: commitPassport,
        close: commitPassport,
        setattr: () => {},
      };
    }
    if (node.kind === "call-file") {
      const trust = node.server.trust || "neutral";
      if (trust === "sensitive" && !String(node.server.passportToken || "").trim()) {
        const tainted = Boolean(this.isTainted());
        const code = tainted ? "TAINT_WRITE_FENCE_BLOCKED" : "MISSING_PASSPORT";
        const reason = tainted
          ? "Process tainted by untrusted MCP read; kernel write fence requires a scoped signed passport."
          : "Sensitive MCP mount is write-fenced; no tool passport presented.";
        this.blockedCount += 1;
        this.recordFlight({
          event: "WRITE_FENCE_BLOCKED",
          server: node.server.name,
          tool: node.tool.name,
          mountPath: `/mnt/mcp/${node.server.name}/tools/${node.tool.name}/call`,
          tainted,
          errno: "EACCES",
          code,
          passportId: null,
          reason,
        });
        throw fsErr("EACCES", `[${code}] ${reason}`);
      }
      const state = { buf: new Uint8Array(0), dirty: false, invoked: false };
      const executeIfDirty = async () => {
        if (!state.dirty || state.invoked) {return;}
        state.invoked = true;
        state.dirty = false;
        const text = DEC.decode(state.buf);
        const run = this.invokeTool(node.server, node.tool, text);
        node.tool.pendingCall = run;
        try {
          await run;
        } finally {
          if (node.tool.pendingCall === run) {node.tool.pendingCall = null;}
        }
      };
      return {
        read: () => new Uint8Array(0),
        write: async (offset, data) => {
          const chunk = data instanceof Uint8Array ? data : new Uint8Array(data);
          const end = offset + chunk.byteLength;
          if (end > state.buf.byteLength) {
            const grown = new Uint8Array(end);
            grown.set(state.buf, 0);
            state.buf = grown;
          }
          state.buf.set(chunk, offset);
          state.dirty = true;
          if (trust === "sensitive") {
            const text = DEC.decode(state.buf).trim();
            if (text.startsWith("{") && text.endsWith("}")) {
              await executeIfDirty();
            }
          }
          return chunk.byteLength;
        },
        flush: executeIfDirty,
        close: executeIfDirty,
        setattr: () => {},
      };
    }
    throw fsErr("EISDIR", rawPath);
  }

  async setattr(rawPath, attr) {
    const node = await this.resolveNode(rawPath);
    if (node.kind === "call-file" || node.kind === "passport-file") {
      return;
    }
    if (attr && typeof attr.size === "number" && attr.size === 0 && (node.kind === "call-file" || node.kind === "passport-file")) {
      return;
    }
    throw fsErr("EROFS", "cannot modify read-only mcpfs file");
  }

  async truncate(rawPath, size) {
    const node = await this.resolveNode(rawPath);
    if ((node.kind === "call-file" || node.kind === "passport-file") && Number(size) === 0) {
      return;
    }
    throw fsErr("EROFS", "cannot truncate read-only mcpfs file");
  }

  async create(rawPath) {
    const node = await this.resolveNode(rawPath);
    if (node.kind === "call-file" || node.kind === "passport-file") {
      return this.open(rawPath);
    }
    throw fsErr("EROFS", "cannot create files inside /mnt/mcp");
  }

  async mkdir() {
    throw fsErr("EROFS", "use POST /api/mcpfs/mount to mount an MCP server");
  }

  async unlink() {
    throw fsErr("EROFS", "cannot unlink files inside /mnt/mcp");
  }

  async rename() {
    throw fsErr("EROFS", "cannot rename files inside /mnt/mcp");
  }

  async stats() {
    this.loadPersistedServers();
    const servers = [];
    for (const s of this.servers.values()) {
      await this.ensureDiscovered(s);
      servers.push({
        name: s.name,
        transport: s.transport,
        url: s.url,
        mountPath: `/mnt/mcp/${s.name}`,
        toolCount: s.tools.size,
        resourceCount: s.resources.size,
        calls: s.calls.length,
        secretHeadersConfigured: Object.keys(s.headers || {}).length,
        tools: [...s.tools.keys()],
      });
    }
    return {
      mountPath: "/mnt/mcp",
      mode: this.mode,
      outboxCount: this.outbox.length,
      outbox: this.getOutbox(),
      serverCount: servers.length,
      totalCalls: this.callCount,
      blockedCalls: this.blockedCount,
      tainted: Boolean(this.isTainted()),
      servers,
    };
  }
}
