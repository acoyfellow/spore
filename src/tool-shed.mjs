const DEC = new TextDecoder();

export function sanitizeToolName(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9_-]+/g, "_")
    .replaceAll(/^_+|_+$/g, "")
    .slice(0, 48);
}

export function parseToolHeader(source, fallbackName = "tool") {
  const lines = String(source || "").split(/\r?\n/).slice(0, 12);
  let description = `Shell tool from /workspace/tools/${fallbackName}`;
  let inputs = ["input"];
  let sampleInput = "hello world";
  for (const line of lines) {
    const trimmed = line.trim();
    const descMatch = trimmed.match(/^#\s*description:\s*(.+)$/i);
    if (descMatch) {description = descMatch[1].trim();}
    const inMatch = trimmed.match(/^#\s*inputs?:\s*(.+)$/i);
    if (inMatch) {
      const parsed = inMatch[1]
        .split(",")
        .map((s) => s.trim())
        .filter((s) => /^[a-zA-Z0-9_]+$/.test(s));
      if (parsed.length) {inputs = parsed;}
    }
    const sampleMatch = trimmed.match(/^#\s*sample:\s*(.+)$/i);
    if (sampleMatch) {sampleInput = sampleMatch[1].trim();}
  }
  const properties = {};
  for (const field of inputs) {
    properties[field] = { type: "string", description: `Passed as TOOL_${field.toUpperCase()} and stdin` };
  }
  return {
    description,
    inputs,
    sampleInput,
    inputSchema: {
      type: "object",
      properties,
    },
  };
}

export function buildToolExecCommand(toolPath, args = {}) {
  const safePath = String(toolPath || "").replaceAll(/[^a-zA-Z0-9/_.-]/g, "");
  const envPairs = [];
  let stdinVal = "";
  if (args && typeof args === "object") {
    for (const [k, v] of Object.entries(args)) {
      if (!/^[a-zA-Z0-9_]+$/.test(k)) {continue;}
      const str = String(v ?? "");
      if (k === "input" && !stdinVal) {stdinVal = str;}
      const escaped = str.replaceAll('\'', String.raw`'\''`);
      envPairs.push(`TOOL_${k.toUpperCase()}='${escaped}'`);
    }
    if (!stdinVal) {
      const firstVal = Object.values(args)[0];
      if (firstVal !== undefined) {stdinVal = String(firstVal);}
    }
  }
  const prefix = envPairs.length ? envPairs.join(" ") + " " : "";
  return {
    cmd: `${prefix}sh ${safePath}`,
    stdin: stdinVal,
  };
}

export class ToolShedStore {
  constructor(sql = null, workspaceStore = null) {
    this.sql = sql;
    this.workspaceStore = workspaceStore;
    this.memCerts = new Map();
    if (this.sql) {
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS toolshed_certs (
          name TEXT PRIMARY KEY,
          description TEXT NOT NULL,
          schema_json TEXT NOT NULL,
          script_hash TEXT NOT NULL,
          fork_hashes_json TEXT NOT NULL,
          deterministic INTEGER NOT NULL,
          certified_at TEXT NOT NULL
        );
      `);
    }
  }

  listWorkspaceTools() {
    if (!this.workspaceStore) {return [];}
    const files = this.workspaceStore.listFiles();
    const certs = this.getCertMap();
    const out = [];
    for (const f of files) {
      if (!f.path.startsWith("/tools/")) {continue;}
      const rel = f.path.slice("/tools/".length);
      if (!rel || rel.includes("/")) {continue;}
      const name = sanitizeToolName(rel.replace(/\.sh$/, ""));
      if (!name) {continue;}
      const bytes = this.workspaceStore.readFile(f.path);
      const source = bytes ? DEC.decode(bytes) : "";
      const meta = parseToolHeader(source, name);
      const cert = certs.get(name) || null;
      out.push({
        name,
        mcpName: `shed_${name}`,
        path: `/workspace${f.path}`,
        description: meta.description,
        inputs: meta.inputs,
        sampleInput: meta.sampleInput,
        inputSchema: meta.inputSchema,
        source,
        certified: Boolean(cert?.deterministic),
        forkHashes: cert?.forkHashes || [],
        certifiedAt: cert?.certifiedAt || null,
      });
    }
    return out;
  }

  getCertMap() {
    if (!this.sql) {return new Map(this.memCerts);}
    const map = new Map();
    const rows = this.sql
      .exec(
        "SELECT name, description, schema_json, script_hash, fork_hashes_json, deterministic, certified_at FROM toolshed_certs"
      )
      .toArray();
    for (const r of rows) {
      let forkHashes = [];
      let schema = { type: "object", properties: {} };
      try {
        forkHashes = JSON.parse(r.fork_hashes_json || "[]");
      } catch {}
      try {
        schema = JSON.parse(r.schema_json || "{}");
      } catch {}
      map.set(r.name, {
        name: r.name,
        description: r.description,
        schema,
        scriptHash: r.script_hash,
        forkHashes,
        deterministic: Number(r.deterministic) === 1,
        certifiedAt: r.certified_at,
      });
    }
    return map;
  }

  saveCertification({ name, description, inputSchema, scriptHash, forkHashes, deterministic }) {
    const clean = sanitizeToolName(name);
    const now = new Date().toISOString();
    const rec = {
      name: clean,
      description: String(description || ""),
      schema: inputSchema || { type: "object", properties: {} },
      scriptHash: String(scriptHash || ""),
      forkHashes: Array.isArray(forkHashes) ? forkHashes : [],
      deterministic: Boolean(deterministic),
      certifiedAt: now,
    };
    if (this.sql) {
      this.sql.exec(
        "INSERT OR REPLACE INTO toolshed_certs (name, description, schema_json, script_hash, fork_hashes_json, deterministic, certified_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        rec.name,
        rec.description,
        JSON.stringify(rec.schema),
        rec.scriptHash,
        JSON.stringify(rec.forkHashes),
        rec.deterministic ? 1 : 0,
        rec.certifiedAt
      );
    } else {
      this.memCerts.set(clean, rec);
    }
    return rec;
  }
}

export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(String(text || ""));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
