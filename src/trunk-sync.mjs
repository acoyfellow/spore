import { validateExternalGitHost } from "./source-import.mjs";

const SLASH = String.fromCharCode(47);
const SLASHES = String.fromCharCode(47, 47);
const HTTPS_PREFIX = `https:${SLASHES}`;
const GITHUB_API_ORIGIN = `${HTTPS_PREFIX}api.github.com`;
const ZERO_OID = "0".repeat(40);
const MAX_DELIVERIES = 25;

const REPO_SLUG_RE = /^[a-zA-Z0-9._-]{1,64}\/[a-zA-Z0-9._-]{1,100}$/;
const WORKFLOW_FILE_RE = /^[a-zA-Z0-9._-]{1,128}\.(ya?ml)$/;
const BRANCH_RE = /^[a-zA-Z0-9._/-]{1,120}$/;

export function isSafeBranchName(branch) {
  const clean = String(branch || "").trim();
  if (!clean || !BRANCH_RE.test(clean)) {return false;}
  if (clean.startsWith(SLASH) || clean.endsWith(SLASH) || clean.includes("..") || clean.includes(SLASHES)) {return false;}
  return true;
}

export function isSafeGithubRepoSlug(slug) {
  const clean = String(slug || "").trim();
  return REPO_SLUG_RE.test(clean);
}

export function isSafeWorkflowFile(workflow) {
  const clean = String(workflow || "").trim();
  if (!WORKFLOW_FILE_RE.test(clean)) {return false;}
  if (clean.includes("..")) {return false;}
  return true;
}

export function parseDenyHostSuffixes(raw) {
  return String(raw || "")
    .split(",")
    .map((s) => s.trim().toLowerCase().replace(/^\*\./, "."))
    .filter((s) => s.length > 0);
}

export function validateWebhookUrl(rawUrl, opts = {}) {
  const text = String(rawUrl || "").trim();
  if (!text) {
    return { ok: false, error: "Webhook URL is required." };
  }
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    return { ok: false, error: "Webhook URL must be a valid HTTPS URL." };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Webhook URL must use HTTPS." };
  }
  if (parsed.username || parsed.password || parsed.port) {
    return { ok: false, error: "Webhook URL must not include credentials or custom ports." };
  }
  const hostCheck = validateExternalGitHost(parsed.hostname);
  if (!hostCheck.ok) {
    return { ok: false, error: hostCheck.error || "Webhook host is private or blocked." };
  }
  const denySuffixes = Array.isArray(opts.denyHostSuffixes)
    ? opts.denyHostSuffixes
    : parseDenyHostSuffixes(opts.denyHostsEnv || "");
  for (const suffix of denySuffixes) {
    const cleanSuffix = suffix.startsWith(".") ? suffix : `.${suffix}`;
    const exact = suffix.startsWith(".") ? suffix.slice(1) : suffix;
    if (hostCheck.host === exact || hostCheck.host.endsWith(cleanSuffix)) {
      return { ok: false, error: "Webhook host is blocked by operator policy." };
    }
  }
  return { ok: true, url: parsed.toString() };
}

export function normalizeTrunkSyncInput(input, existing = null, opts = {}) {
  const raw = input && typeof input === "object" ? input : {};
  const kind = String(raw.kind || existing?.kind || "github-workflow").trim().toLowerCase();
  if (kind !== "github-workflow" && kind !== "webhook") {
    return { ok: false, error: "kind must be 'github-workflow' or 'webhook'." };
  }
  const enabled = raw.enabled === undefined ? (existing ? Boolean(existing.enabled) : true) : Boolean(raw.enabled);
  const branch = String(raw.branch || existing?.branch || "main").trim();
  if (!isSafeBranchName(branch)) {
    return { ok: false, error: "Invalid branch name." };
  }
  const incomingToken = typeof raw.token === "string" ? raw.token.trim() : "";
  const token = raw.clearToken ? "" : incomingToken || String(existing?.token || "");

  if (kind === "github-workflow") {
    const targetRepo = String(raw.targetRepo ?? raw.repo ?? existing?.targetRepo ?? "").trim();
    if (!isSafeGithubRepoSlug(targetRepo)) {
      return { ok: false, error: "GitHub repo must be formatted as owner/repo." };
    }
    const workflow = String(raw.workflow || existing?.workflow || "sync-from-spore.yml").trim();
    if (!isSafeWorkflowFile(workflow)) {
      return { ok: false, error: "Workflow filename must end in .yml or .yaml." };
    }
    if (enabled && !token) {
      return {
        ok: false,
        error: "A fine-grained GitHub token (Actions: Read and write) is required to enable GitHub workflow dispatch.",
      };
    }
    return {
      ok: true,
      config: {
        enabled,
        kind,
        targetRepo,
        workflow,
        branch,
        webhookUrl: "",
        token,
      },
    };
  }

  const webhookUrlInput = String(raw.webhookUrl ?? raw.url ?? existing?.webhookUrl ?? "").trim();
  const checkedUrl = validateWebhookUrl(webhookUrlInput, opts);
  if (!checkedUrl.ok) {
    return { ok: false, error: checkedUrl.error };
  }
  return {
    ok: true,
    config: {
      enabled,
      kind,
      targetRepo: "",
      workflow: "",
      branch,
      webhookUrl: checkedUrl.url,
      token,
    },
  };
}

export async function decodeReceivePackBytes(bodyBytes, contentEncoding = "") {
  const bytes = bodyBytes instanceof Uint8Array ? bodyBytes : new Uint8Array(bodyBytes || 0);
  const enc = String(contentEncoding || "").trim().toLowerCase();
  if (!enc || enc === "identity" || bytes.byteLength === 0) {
    return bytes;
  }
  if ((enc === "gzip" || enc === "x-gzip") && typeof DecompressionStream === "function") {
    try {
      const ds = new DecompressionStream("gzip");
      const stream = new Blob([bytes]).stream().pipeThrough(ds);
      const ab = await new Response(stream).arrayBuffer();
      return new Uint8Array(ab);
    } catch {
      return bytes;
    }
  }
  return bytes;
}

export function extractMatchingBranchUpdate(refUpdates, branch = "main") {
  if (!Array.isArray(refUpdates) || !isSafeBranchName(branch)) {
    return null;
  }
  const targetRef = `refs/heads/${branch}`;
  for (const item of refUpdates) {
    if (!item || typeof item !== "object") {continue;}
    const ref = String(item.ref || "").trim();
    const newOid = String(item.newOid || "").trim().toLowerCase();
    if (ref === targetRef && newOid.length === 40 && newOid !== ZERO_OID) {
      return {
        ref,
        oldOid: String(item.oldOid || ZERO_OID).trim().toLowerCase(),
        newOid,
      };
    }
  }
  return null;
}

export function buildGithubMirrorWorkflowYaml({
  owner,
  repo,
  sporeOrigin = `${HTTPS_PREFIX}spore.customer0.dev`,
  branch = "main",
}) {
  const cleanOrigin = String(sporeOrigin || `${HTTPS_PREFIX}spore.customer0.dev`).replace(/\/+$/, "");
  const cleanOwner = String(owner || "").trim();
  const cleanRepo = String(repo || "").trim();
  if (!cleanOwner || !cleanRepo) {throw new Error("Mirror repository required");}
  const cleanBranch = isSafeBranchName(branch) ? branch : "main";
  const gitUrl = `${cleanOrigin}${SLASH}${encodeURIComponent(cleanOwner)}${SLASH}${encodeURIComponent(cleanRepo)}.git`;
  return [
    "name: Sync main from Spore",
    "on:",
    "  workflow_dispatch:",
    "",
    "permissions:",
    "  contents: write",
    "",
    "concurrency:",
    `  group: spore-sync-${cleanBranch}`,
    "  cancel-in-progress: false",
    "",
    "jobs:",
    "  pull-trunk:",
    "    runs-on: ubuntu-latest",
    "    steps:",
    `      - name: Pull Spore ${cleanBranch} into GitHub ${cleanBranch}`,
    "        run: |",
    "          git init --bare /tmp/spore-mirror.git",
    `          git -C /tmp/spore-mirror.git fetch "${gitUrl}" refs/heads/${cleanBranch}:refs/heads/${cleanBranch}`,
    `          git -C /tmp/spore-mirror.git push "${HTTPS_PREFIX}x-access-token:\${{ secrets.GITHUB_TOKEN }}@github.com/\${{ github.repository }}.git" refs/heads/${cleanBranch}:refs/heads/${cleanBranch}`,
    "",
  ].join("\n");
}

async function computeHmacSha256Hex(secret, payload) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(String(payload)));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function redactTrunkSyncConfig(config) {
  if (!config) {
    return {
      configured: false,
      enabled: false,
      kind: "github-workflow",
      targetRepo: "",
      workflow: "sync-from-spore.yml",
      branch: "main",
      webhookUrl: "",
      hasToken: false,
      updatedAt: null,
    };
  }
  return {
    configured: true,
    enabled: Boolean(config.enabled),
    kind: String(config.kind || "github-workflow"),
    targetRepo: String(config.targetRepo || ""),
    workflow: String(config.workflow || "sync-from-spore.yml"),
    branch: String(config.branch || "main"),
    webhookUrl: String(config.webhookUrl || ""),
    hasToken: Boolean(config.token),
    updatedAt: config.updatedAt || null,
  };
}

export class TrunkSyncStore {
  constructor(sql = null) {
    this.sql = sql;
    this.memConfig = null;
    this.memDeliveries = [];
    this.nextId = 1;
    if (this.sql) {
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS trunk_sync_config (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          enabled INTEGER NOT NULL DEFAULT 1,
          kind TEXT NOT NULL DEFAULT 'github-workflow',
          target_repo TEXT NOT NULL DEFAULT '',
          workflow TEXT NOT NULL DEFAULT 'sync-from-spore.yml',
          branch TEXT NOT NULL DEFAULT 'main',
          webhook_url TEXT NOT NULL DEFAULT '',
          token TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL
        );
      `);
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS trunk_sync_deliveries (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          trigger_source TEXT NOT NULL,
          ref_name TEXT NOT NULL,
          commit_oid TEXT NOT NULL,
          ok INTEGER NOT NULL,
          http_status INTEGER NOT NULL,
          detail TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `);
    }
  }

  getInternalConfig() {
    if (!this.sql) {
      return this.memConfig ? { ...this.memConfig } : null;
    }
    const rows = this.sql
      .exec(
        "SELECT enabled, kind, target_repo, workflow, branch, webhook_url, token, updated_at FROM trunk_sync_config WHERE id = 1"
      )
      .toArray();
    const row = rows[0];
    if (!row) {return null;}
    return {
      enabled: Boolean(row.enabled),
      kind: String(row.kind || "github-workflow"),
      targetRepo: String(row.target_repo || ""),
      workflow: String(row.workflow || "sync-from-spore.yml"),
      branch: String(row.branch || "main"),
      webhookUrl: String(row.webhook_url || ""),
      token: String(row.token || ""),
      updatedAt: String(row.updated_at || ""),
    };
  }

  getPublicConfig() {
    return redactTrunkSyncConfig(this.getInternalConfig());
  }

  saveConfig(input, opts = {}) {
    const existing = this.getInternalConfig();
    const normalized = normalizeTrunkSyncInput(input, existing, opts);
    if (!normalized.ok) {
      return { ok: false, status: 400, error: normalized.error };
    }
    const now = new Date().toISOString();
    const next = { ...normalized.config, updatedAt: now };
    if (!this.sql) {
      this.memConfig = next;
    } else {
      this.sql.exec(
        `INSERT INTO trunk_sync_config (id, enabled, kind, target_repo, workflow, branch, webhook_url, token, updated_at)
         VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           enabled = excluded.enabled,
           kind = excluded.kind,
           target_repo = excluded.target_repo,
           workflow = excluded.workflow,
           branch = excluded.branch,
           webhook_url = excluded.webhook_url,
           token = excluded.token,
           updated_at = excluded.updated_at`,
        next.enabled ? 1 : 0,
        next.kind,
        next.targetRepo,
        next.workflow,
        next.branch,
        next.webhookUrl,
        next.token,
        next.updatedAt
      );
    }
    return { ok: true, config: redactTrunkSyncConfig(next) };
  }

  deleteConfig() {
    if (!this.sql) {
      this.memConfig = null;
    } else {
      this.sql.exec("DELETE FROM trunk_sync_config WHERE id = 1");
    }
    return { ok: true, config: redactTrunkSyncConfig(null) };
  }

  recordDelivery({
    trigger = "manual",
    ref = "refs/heads/main",
    commitOid = "",
    ok = false,
    httpStatus = 0,
    detail = "",
  }) {
    const entry = {
      id: this.nextId++,
      trigger: String(trigger || "manual").slice(0, 40),
      ref: String(ref || "refs/heads/main").slice(0, 140),
      commitOid: String(commitOid || "").slice(0, 40),
      ok: Boolean(ok),
      httpStatus: Number(httpStatus || 0),
      detail: String(detail || "").slice(0, 280),
      createdAt: new Date().toISOString(),
    };
    if (!this.sql) {
      this.memDeliveries.unshift(entry);
      if (this.memDeliveries.length > MAX_DELIVERIES) {
        this.memDeliveries.length = MAX_DELIVERIES;
      }
      return entry;
    }
    this.sql.exec(
      `INSERT INTO trunk_sync_deliveries (trigger_source, ref_name, commit_oid, ok, http_status, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      entry.trigger,
      entry.ref,
      entry.commitOid,
      entry.ok ? 1 : 0,
      entry.httpStatus,
      entry.detail,
      entry.createdAt
    );
    this.sql.exec(
      `DELETE FROM trunk_sync_deliveries WHERE id NOT IN (
         SELECT id FROM trunk_sync_deliveries ORDER BY id DESC LIMIT ?
       )`,
      MAX_DELIVERIES
    );
    return entry;
  }

  listDeliveries(limit = 10) {
    const cap = Math.max(1, Math.min(MAX_DELIVERIES, Number(limit) || 10));
    if (!this.sql) {
      return this.memDeliveries.slice(0, cap);
    }
    return this.sql
      .exec(
        "SELECT id, trigger_source, ref_name, commit_oid, ok, http_status, detail, created_at FROM trunk_sync_deliveries ORDER BY id DESC LIMIT ?",
        cap
      )
      .toArray()
      .map((row) => ({
        id: Number(row.id),
        trigger: String(row.trigger_source || ""),
        ref: String(row.ref_name || ""),
        commitOid: String(row.commit_oid || ""),
        ok: Boolean(row.ok),
        httpStatus: Number(row.http_status || 0),
        detail: String(row.detail || ""),
        createdAt: String(row.created_at || ""),
      }));
  }
}

export async function dispatchTrunkSync({
  store,
  boxName,
  ownerHandle,
  sporeOrigin = `${HTTPS_PREFIX}spore.customer0.dev`,
  trigger = "git-push",
  refUpdates = null,
  commitOid = "",
  denyHostsEnv = "",
  fetchImpl = fetch,
}) {
  if (!ownerHandle || !boxName) {return {ok:false,error:"Mirror repository required"};}
  const config = store.getInternalConfig();
  if (!config || !config.enabled) {
    return { ok: true, skipped: true, reason: "Trunk sync is not enabled for this box." };
  }

  let matchedRef = `refs/heads/${config.branch}`;
  let resolvedOid = String(commitOid || "").trim();
  if (Array.isArray(refUpdates)) {
    const match = extractMatchingBranchUpdate(refUpdates, config.branch);
    if (!match) {
      return {
        ok: true,
        skipped: true,
        reason: `Push did not advance refs/heads/${config.branch}.`,
      };
    }
    matchedRef = match.ref;
    resolvedOid = match.newOid;
  }

  if (config.kind === "github-workflow") {
    if (!config.token) {
      const delivery = store.recordDelivery({
        trigger,
        ref: matchedRef,
        commitOid: resolvedOid,
        ok: false,
        httpStatus: 401,
        detail: "GitHub dispatch token is missing.",
      });
      return { ok: false, status: 401, error: delivery.detail, delivery };
    }
    const [ghOwner, ghRepo] = config.targetRepo.split(SLASH);
    const dispatchUrl = `${GITHUB_API_ORIGIN}/repos/${encodeURIComponent(ghOwner)}/${encodeURIComponent(ghRepo)}/actions/workflows/${encodeURIComponent(config.workflow)}/dispatches`;
    try {
      const res = await fetchImpl(dispatchUrl, {
        method: "POST",
        headers: {
          authorization: `Bearer ${config.token}`,
          accept: "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
          "content-type": "application/json",
          "user-agent": "spore-trunk-sync/1.0",
        },
        body: JSON.stringify({ ref: config.branch }),
      });
      const ok = res.status === 204 || (res.status >= 200 && res.status < 300);
      let detail = ok ? `Dispatched ${config.targetRepo}/${config.workflow}@${config.branch}` : `GitHub HTTP ${res.status}`;
      if (!ok) {
        const text = await res.text().catch(() => "");
        if (text) {detail = `${detail}: ${text.slice(0, 180)}`;}
      }
      const delivery = store.recordDelivery({
        trigger,
        ref: matchedRef,
        commitOid: resolvedOid,
        ok,
        httpStatus: res.status,
        detail,
      });
      return { ok, status: ok ? 200 : 502, delivery };
    } catch (err) {
      const detail = `Dispatch failed: ${err instanceof Error ? err.message : String(err)}`;
      const delivery = store.recordDelivery({
        trigger,
        ref: matchedRef,
        commitOid: resolvedOid,
        ok: false,
        httpStatus: 0,
        detail,
      });
      return { ok: false, status: 502, error: detail, delivery };
    }
  }

  const checkedUrl = validateWebhookUrl(config.webhookUrl, { denyHostsEnv });
  if (!checkedUrl.ok) {
    const delivery = store.recordDelivery({
      trigger,
      ref: matchedRef,
      commitOid: resolvedOid,
      ok: false,
      httpStatus: 400,
      detail: checkedUrl.error,
    });
    return { ok: false, status: 400, error: checkedUrl.error, delivery };
  }

  const cleanOrigin = String(sporeOrigin || `${HTTPS_PREFIX}spore.customer0.dev`).replace(/\/+$/, "");
  const payload = JSON.stringify({
    event: "trunk.push",
    trigger,
    box: boxName,
    owner: ownerHandle,
    ref: matchedRef,
    branch: config.branch,
    commitOid: resolvedOid,
    gitUrl: `${cleanOrigin}${SLASH}${encodeURIComponent(ownerHandle)}${SLASH}${encodeURIComponent(boxName)}.git`,
    triggeredAt: new Date().toISOString(),
  });
  const headers = {
    "content-type": "application/json",
    "user-agent": "spore-trunk-sync/1.0",
    "x-spore-event": "trunk.push",
  };
  if (config.token) {
    const sig = await computeHmacSha256Hex(config.token, payload);
    headers["x-spore-signature-256"] = `sha256=${sig}`;
  }
  try {
    const res = await fetchImpl(checkedUrl.url, { method: "POST", headers, body: payload });
    const ok = res.status >= 200 && res.status < 300;
    const detail = ok ? `Webhook delivered (HTTP ${res.status})` : `Webhook HTTP ${res.status}`;
    const delivery = store.recordDelivery({
      trigger,
      ref: matchedRef,
      commitOid: resolvedOid,
      ok,
      httpStatus: res.status,
      detail,
    });
    return { ok, status: ok ? 200 : 502, delivery };
  } catch (err) {
    const detail = `Webhook failed: ${err instanceof Error ? err.message : String(err)}`;
    const delivery = store.recordDelivery({
      trigger,
      ref: matchedRef,
      commitOid: resolvedOid,
      ok: false,
      httpStatus: 0,
      detail,
    });
    return { ok: false, status: 502, error: detail, delivery };
  }
}
