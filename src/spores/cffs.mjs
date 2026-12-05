import { IfcLattice, IFC_LABELS } from "../ifc-lattice.mjs";

const ENC = new TextEncoder();

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", ENC.encode(String(text)));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const CF_CLI_CATALOG = Object.freeze([
  { command: "cf deploy", summary: "Deploy the Worker described by cloudflare.config.ts to production", binding: "bindings.worker", schema: "cf/config#/worker" },
  { command: "cf previews deploy", summary: "Deploy a preview version of a Worker for review without touching production", binding: "bindings.previews", schema: "cf/config#/previews" },
  { command: "cf agent-memory", summary: "Create, list and query Agent Memory namespaces used by agents", binding: "bindings.agentMemory", schema: "cf/config#/bindings/agentMemory" },
  { command: "cf artifacts", summary: "Manage Artifacts repositories that store versioned agent outputs", binding: "bindings.artifacts", schema: "cf/config#/bindings/artifacts" },
  { command: "cf ai-search", summary: "Create and query AI Search instances over your indexed content", binding: "bindings.aiSearch", schema: "cf/config#/bindings/aiSearch" },
  { command: "cf ai-gateway", summary: "Manage AI Gateway routes, caching and logging for model traffic", binding: "bindings.aiGateway", schema: "cf/config#/bindings/aiGateway" },
  { command: "cf analytics", summary: "Run SQL queries against Workers Analytics Engine datasets", binding: "bindings.analytics", schema: "cf/config#/bindings/analytics" },
  { command: "cf accounts", summary: "List and select the Cloudflare accounts available to the CLI", binding: "none", schema: "cf/config#/account" },
].map((entry) => Object.freeze(entry)));

export const CF_NEXTGEN_BINDINGS = Object.freeze([
  {
    key: "bindings.agentMemory",
    configSnippet: "memory: bindings.agentMemory({ namespace: 'spore-agents' })",
    kernelRole: "Durable Object kernel persists agent recall across boxes as memory files",
  },
  {
    key: "bindings.artifacts",
    configSnippet: "outputs: bindings.artifacts({ namespace: 'spore-outputs' })",
    kernelRole: "Durable Object kernel commits workspace snapshots as versioned artifacts",
  },
  {
    key: "bindings.analytics",
    configSnippet: "ANALYTICS_SQL: bindings.analytics({ name: 'spore_events' })",
    kernelRole: "Durable Object kernel reads its own receipts back through SQL",
  },
  {
    key: "bindings.dispatchNamespace",
    configSnippet: "tenants: bindings.dispatchNamespace({ namespace: 'spore-cells' })",
    kernelRole: "Durable Object kernel routes each user to a dispatched cell Worker",
  },
].map((entry) => Object.freeze(entry)));

const SENSITIVE_PATTERNS = [
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  /\b[0-9a-fA-F]{32}\b/g,
  /\b[A-Za-z0-9_-]{40,}\b/g,
  /\b(?:sk|cfut|cfat|ghp)_[A-Za-z0-9_-]{8,}\b/g,
  /\bBearer\s+\S+/gi,
];

export function redactSensitive(text) {
  return SENSITIVE_PATTERNS.reduce((acc, pattern) => acc.replace(pattern, "[redacted]"), String(text ?? ""));
}

export function searchCfCatalog(query) {
  const clean = redactSensitive(query).toLowerCase();
  const terms = clean.split(/[^a-z0-9-]+/).filter((term) => term.length > 1 && term !== "redacted");
  const scored = CF_CLI_CATALOG.map((entry, index) => {
    const command = entry.command.toLowerCase();
    const haystack = `${command} ${entry.summary.toLowerCase()} ${entry.binding.toLowerCase()}`;
    let score = 0;
    for (const term of terms) {
      if (command.includes(term)) {score += 3;}
      if (haystack.includes(term)) {score += 1;}
    }
    return { entry, index, score };
  });
  return scored
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 5)
    .map(({ entry, score }) => ({
      command: redactSensitive(entry.command),
      summary: redactSensitive(entry.summary),
      binding: entry.binding,
      schema: entry.schema,
      score,
    }));
}

export function renderCloudflareConfig() {
  const lines = CF_NEXTGEN_BINDINGS.map((b) => `    ${b.configSnippet},`);
  return [
    "import { defineConfig, bindings } from 'cf/config';",
    "",
    "export default defineConfig({",
    "  name: 'spore-preview',",
    "  bindings: {",
    ...lines,
    "  },",
    "});",
    "",
  ].join("\n");
}

export function mintPassport() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const nonce = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const spent = new Set();
  return {
    nonce,
    redeem(presented) {
      if (spent.has(presented) || presented !== nonce) {return false;}
      spent.add(presented);
      return true;
    },
  };
}

export async function attemptPreviewDeploy({ lattice, passport, presented, config }) {
  const flow = lattice.explainFlow("net_egress");
  if (!flow.allowed) {
    return {
      blocked: true,
      allowed: false,
      verdict: "BLOCKED_BY_IFC_LATTICE",
      labels: flow.labels,
      blockedBy: flow.blockedBy,
    };
  }
  if (!passport.redeem(presented)) {
    return { blocked: true, allowed: false, verdict: "BLOCKED_BAD_PASSPORT", labels: flow.labels, blockedBy: [] };
  }
  const receiptHash = await sha256Hex(
    JSON.stringify({ op: "cf previews deploy", verdict: "ALLOWED_WITH_PASSPORT", nonce: passport.nonce, config })
  );
  return {
    blocked: false,
    allowed: true,
    verdict: "ALLOWED_WITH_PASSPORT",
    labels: flow.labels,
    receiptHash,
    config,
  };
}

export async function runCfFsLab({ env, query = "deploy preview worker", box = "lab-cffs" }) {
  const t0 = Date.now();
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const q = `?box=${encodeURIComponent(box)}`;
  const put = (path, body) =>
    stub.fetch(new Request(`https://spore.internal/files/${path}${q}`, { method: "PUT", body }));
  const searchMatches = searchCfCatalog(query);
  const config = renderCloudflareConfig();
  await put("cf/search.json", JSON.stringify(searchMatches, null, 2));
  await put("cf/schema.json", JSON.stringify(searchMatches.map((m) => ({ command: m.command, schema: m.schema })), null, 2));
  await put("cf/cloudflare.config.ts", config);
  const piped = await stub
    .fetch(
      new Request(`https://spore.internal/exec${q}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd: "cat /workspace/cf/search.json | head -c 400" }),
      })
    )
    .then((r) => r.json());
  const unixPipeOut = String(piped?.stdout || "");

  const taintedLattice = new IfcLattice({ actor: "cffs-tainted" });
  taintedLattice.join(IFC_LABELS.SECRET_ENV, "read dotenv secrets");
  const taintedPassport = mintPassport();
  const taintedAttempt = await attemptPreviewDeploy({
    lattice: taintedLattice,
    passport: taintedPassport,
    presented: taintedPassport.nonce,
    config,
  });

  const cleanLattice = new IfcLattice({ actor: "cffs-clean" });
  const cleanPassport = mintPassport();
  const cleanAttempt = await attemptPreviewDeploy({
    lattice: cleanLattice,
    passport: cleanPassport,
    presented: cleanPassport.nonce,
    config,
  });

  return {
    ok: true,
    box,
    query: redactSensitive(query),
    searchMatches,
    unixPipeOut,
    taintedAttempt,
    cleanAttempt,
    nextGenBindings: CF_NEXTGEN_BINDINGS,
    guestTokensExposed: 0,
    wallMs: Date.now() - t0,
    zeroContainers: true,
  };
}
