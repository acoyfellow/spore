import { detectPreviewEntrypoint, serveBoxLivePreview } from "./box-preview.mjs";
import { getDefaultWardenBitproof } from "./bitproof-model.mjs";
import { sha256Hex } from "./core/primitives.mjs";
import { verifyBuildImprintSeal, verifyMonotonicDeployCas } from "./deploy-cas.mjs";
import { runTriadReleaseGate } from "./rail-triad.mjs";
import { auditStaticHtmlDeterministic } from "./scout-engine.mjs";

const SLASH = String.fromCharCode(47);
const RAIL_FILE = "rail.json";
const MIN_LATENCY_MS = 50;
const MAX_LATENCY_MS = 30_000;
const MAX_CHECKS = 8;
const ZERO_CONTAINERS_CHECK = "zero-containers";
const CONTAINER_PATTERNS = [
  { label: "@cloudflare/sandbox", test: (text) => text.indexOf("@cloudflare/sandbox") !== -1 },
  { label: "containers config", test: (text) => /["']?containers["']?\s*:/.test(text) },
];
const STATUS_LIVE = "live";
const STATUS_SUPERSEDED = "superseded";
const STATUS_ROLLED_BACK = "rolled_back";
const STATUS_REJECTED = "rejected";

export const DEFAULT_RAIL_CONFIG = {
  healthPath: "/health",
  rootPath: "/",
  maxLatencyMs: 2500,
  requireZeroContainers: true,
  checks: [],
};

function workspaceEntries(fileMap) {
  if (fileMap instanceof Map) {return [...fileMap.entries()];}
  if (fileMap && typeof fileMap === "object") {return Object.entries(fileMap);}
  return [];
}

function toUtf8(value) {
  if (typeof value === "string") {return value;}
  if (value instanceof Uint8Array) {return new TextDecoder().decode(value);}
  return String(value === undefined || value === null ? "" : value);
}

function serializeFiles(fileMap) {
  const files = {};
  const entries = workspaceEntries(fileMap).map(([path, content]) => [String(path), toUtf8(content)]);
  entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  for (const [path, content] of entries) {files[path] = content;}
  return files;
}

function validPath(value) {
  return typeof value === "string" && value.startsWith(SLASH) && !value.includes("..") && !/\s/.test(value);
}

function invalid(error) {
  return { ok: false, error };
}

function parseLatency(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {return null;}
  return Math.min(MAX_LATENCY_MS, Math.max(MIN_LATENCY_MS, value));
}

function parseChecks(value) {
  if (!Array.isArray(value)) {return invalid("checks must be an array");}
  if (value.length > MAX_CHECKS) {return invalid(`checks allows at most ${MAX_CHECKS} entries`);}
  for (const entry of value) {
    if (typeof entry !== "string" || entry.trim() === "") {return invalid("checks must be non-empty strings");}
  }
  return { ok: true, checks: [...value] };
}

export function parseRailConfig(fileMap) {
  const raw = workspaceEntries(fileMap).find(([path]) => path === RAIL_FILE);
  if (!raw) {return { ok: true, config: { ...DEFAULT_RAIL_CONFIG, checks: [], healthPathExplicit: false } };}
  let parsed;
  try {
    parsed = JSON.parse(toUtf8(raw[1]));
  } catch (error) {
    return invalid(`rail.json is not valid JSON: ${error.message}`);
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return invalid("rail.json must be a JSON object");
  }
  const config = { ...DEFAULT_RAIL_CONFIG, checks: [], healthPathExplicit: "healthPath" in parsed };
  for (const key of ["healthPath", "rootPath"]) {
    if (key in parsed) {
      if (!validPath(parsed[key])) {return invalid(`${key} must start with / and contain no .. or whitespace`);}
      config[key] = parsed[key];
    }
  }
  if ("maxLatencyMs" in parsed) {
    const latency = parseLatency(parsed.maxLatencyMs);
    if (latency === null) {return invalid("maxLatencyMs must be a finite positive number");}
    config.maxLatencyMs = latency;
  }
  if ("requireZeroContainers" in parsed && parsed.requireZeroContainers !== true) {
    return invalid("requireZeroContainers cannot be disabled; containers are not allowed");
  }
  if ("scout" in parsed) {
    if (typeof parsed.scout !== "boolean") {return invalid("scout must be a boolean");}
    config.scout = parsed.scout;
  }
  if ("checks" in parsed) {
    const checks = parseChecks(parsed.checks);
    if (!checks.ok) {return checks;}
    config.checks = checks.checks;
  }
  return { ok: true, config };
}

function findContainerViolation(fileMap) {
  for (const [path, content] of workspaceEntries(fileMap)) {
    if (path === RAIL_FILE) {continue;}
    const text = toUtf8(content);
    const hit = CONTAINER_PATTERNS.find((pattern) => pattern.test(text));
    if (hit) {return `${path}: ${hit.label}`;}
  }
  return null;
}

export async function evaluateRailChecks({ fileMap, railConfig, runExec }) {
  const config = railConfig || DEFAULT_RAIL_CONFIG;
  const checks = [];
  if (config.requireZeroContainers) {
    const violation = findContainerViolation(fileMap);
    checks.push({
      name: ZERO_CONTAINERS_CHECK,
      ok: violation === null,
      exitCode: violation === null ? 0 : 1,
      detail: violation === null ? "no container configuration found" : `container configuration found in ${violation}`,
    });
    if (violation !== null) {return { ok: false, checks, failedCheck: ZERO_CONTAINERS_CHECK };}
  }
  for (const command of config.checks || []) {
    if (typeof runExec !== "function") {
      checks.push({ name: command, ok: false, exitCode: -1, detail: "runExec is not available" });
      return { ok: false, checks, failedCheck: command };
    }
    const outcome = await runCheck(runExec, command);
    checks.push(outcome);
    if (!outcome.ok) {return { ok: false, checks, failedCheck: command };}
  }
  return { ok: true, checks, failedCheck: null };
}

async function runCheck(runExec, command) {
  try {
    const result = await runExec(command);
    const exitCode = typeof result?.exitCode === "number" ? result.exitCode : -1;
    const detail = String(result?.stderr || result?.stdout || "");
    return { name: command, ok: exitCode === 0, exitCode, detail };
  } catch (error) {
    return { name: command, ok: false, exitCode: -1, detail: String(error?.message || error) };
  }
}

function statusAccepted(status, allowNotFound) {
  return (status >= 200 && status < 400) || (allowNotFound && status === 404);
}

async function runProbe({ env, boxName, fileMap, origin, path, allowNotFound, maxLatencyMs, runScout }) {
  const startedAt = Date.now();
  const request = new Request("https:" + SLASH + SLASH + "rail.probe.internal" + path, { method: "GET" });
  const response = await serveBoxLivePreview({ env, boxName, fileMap, request, subpath: path, origin });
  const latencyMs = Date.now() - startedAt;
  const status = response.status;
  const statusOk = statusAccepted(status, allowNotFound);
  const latencyOk = latencyMs <= maxLatencyMs;
  let scoutHigh = [];
  if (runScout && statusOk && (response.headers.get("content-type") || "").includes("text/html")) {
    const html = await response.text();
    scoutHigh = auditStaticHtmlDeterministic(html).filter((f) => f.severity === "high");
  }
  const scoutOk = scoutHigh.length === 0;
  return {
    path,
    status,
    latencyMs,
    ok: statusOk && latencyOk && scoutOk,
    statusOk,
    latencyOk,
    scoutOk,
    ...(scoutHigh.length > 0 ? { scoutFindings: scoutHigh } : {}),
  };
}

export async function probeCandidatePreview({ env, boxName, fileMap, railConfig, origin }) {
  const config = railConfig || DEFAULT_RAIL_CONFIG;
  const { mode } = detectPreviewEntrypoint(fileMap);
  const targets = [{ path: config.rootPath, allowNotFound: false }];
  if (mode === "worker-js" && config.healthPath !== config.rootPath) {
    targets.push({ path: config.healthPath, allowNotFound: !config.healthPathExplicit });
  }
  const probes = [];
  const startedAt = Date.now();
  let error = null;
  for (const target of targets) {
    try {
      const probe = await runProbe({
        env,
        boxName,
        fileMap,
        origin,
        path: target.path,
        allowNotFound: target.allowNotFound,
        maxLatencyMs: config.maxLatencyMs,
        runScout: Boolean(config.scout) && target.path === config.rootPath,
      });
      probes.push(probe);
      if (!probe.ok) {
        error = !probe.statusOk
          ? `probe ${probe.path} returned status ${probe.status}`
          : !probe.latencyOk
            ? `probe ${probe.path} exceeded ${config.maxLatencyMs}ms (${probe.latencyMs}ms)`
            : `scout gate blocked ${probe.path}: ${probe.scoutFindings?.[0]?.title || "high severity issue"}`;
        break;
      }
    } catch (error_) {
      error = `probe ${target.path} threw: ${String(error_?.message || error_)}`;
      break;
    }
  }
  return { ok: error === null, probes, totalMs: Date.now() - startedAt, mode, error };
}

function memoryBackend() {
  return { rows: [], active: new Map(), nextId: 1 };
}

function rowSummary(row) {
  return {
    id: row.id,
    boxName: row.boxName,
    commitOid: row.commitOid,
    status: row.status,
    receiptHash: row.receiptHash,
    createdAt: row.createdAt,
  };
}

function cloneRow(row) {
  return structuredClone(row);
}

function rowFromSql(raw) {
  return {
    id: raw.id,
    boxName: raw.box_name,
    commitOid: raw.commit_oid,
    status: raw.status,
    fileMap: JSON.parse(raw.file_map),
    probeReport: JSON.parse(raw.probe_report),
    checkReport: JSON.parse(raw.check_report),
    receiptHash: raw.receipt_hash,
    reason: raw.reason,
    createdAt: raw.created_at,
  };
}

export class RailReleaseStore {
  constructor(sql) {
    this.sql = sql || null;
    this.memory = sql ? null : memoryBackend();
    if (this.sql) {
      this.sql.exec(
        "CREATE TABLE IF NOT EXISTS rail_releases (id INTEGER PRIMARY KEY AUTOINCREMENT, box_name TEXT NOT NULL, commit_oid TEXT NOT NULL, status TEXT NOT NULL, file_map TEXT NOT NULL, probe_report TEXT NOT NULL, check_report TEXT NOT NULL, receipt_hash TEXT NOT NULL, reason TEXT, created_at INTEGER NOT NULL)"
      );
      this.sql.exec("CREATE TABLE IF NOT EXISTS rail_active (box_name TEXT PRIMARY KEY, release_id INTEGER NOT NULL)");
    }
  }

  query(text, ...params) {
    return [...this.sql.exec(text, ...params)];
  }

  allRows(boxName) {
    if (!this.sql) {return this.memory.rows.filter((row) => row.boxName === boxName);}
    return this.query("SELECT * FROM rail_releases WHERE box_name = ? ORDER BY id ASC", boxName).map(rowFromSql);
  }

  findRow(boxName, id) {
    return this.allRows(boxName).find((row) => row.id === id) || null;
  }

  activeReleaseId(boxName) {
    if (!this.sql) {return this.memory.active.get(boxName) ?? null;}
    const rows = this.query("SELECT release_id FROM rail_active WHERE box_name = ?", boxName);
    return rows.length > 0 ? rows[0].release_id : null;
  }

  setActive(boxName, id) {
    if (!this.sql) {
      this.memory.active.set(boxName, id);
      return;
    }
    this.sql.exec(
      "INSERT INTO rail_active (box_name, release_id) VALUES (?, ?) ON CONFLICT(box_name) DO UPDATE SET release_id = excluded.release_id",
      boxName,
      id
    );
  }

  setStatus(boxName, id, status) {
    if (!this.sql) {
      this.memory.rows.find((row) => row.boxName === boxName && row.id === id).status = status;
      return;
    }
    this.sql.exec("UPDATE rail_releases SET status = ? WHERE box_name = ? AND id = ?", status, boxName, id);
  }

  insertRow({ boxName, commitOid, status, fileMap, probeReport, checkReport, receiptHash, reason }) {
    const createdAt = Date.now();
    const row = {
      boxName,
      commitOid,
      status,
      fileMap: serializeFiles(fileMap),
      probeReport: probeReport ?? null,
      checkReport: checkReport ?? null,
      receiptHash: receiptHash || "",
      reason: reason ?? null,
      createdAt,
    };
    if (!this.sql) {
      row.id = this.memory.nextId++;
      this.memory.rows.push(cloneRow(row));
      return row.id;
    }
    this.sql.exec(
      "INSERT INTO rail_releases (box_name, commit_oid, status, file_map, probe_report, check_report, receipt_hash, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      boxName,
      commitOid,
      status,
      JSON.stringify(row.fileMap),
      JSON.stringify(row.probeReport),
      JSON.stringify(row.checkReport),
      row.receiptHash,
      row.reason,
      createdAt
    );
    return this.query("SELECT last_insert_rowid() AS id")[0].id;
  }

  getLiveRelease(boxName) {
    const id = this.activeReleaseId(boxName);
    if (id === null) {return null;}
    const row = this.findRow(boxName, id);
    return row === null ? null : cloneRow(row);
  }

  listReleases(boxName, limit = 20) {
    const rows = this.allRows(boxName).reverse();
    return rows.slice(0, Math.max(0, limit)).map(rowSummary);
  }

  recordRejected({ boxName, commitOid, fileMap, checkReport, probeReport, reason }) {
    const id = this.insertRow({
      boxName,
      commitOid,
      status: STATUS_REJECTED,
      fileMap,
      probeReport,
      checkReport,
      reason,
    });
    return cloneRow(this.findRow(boxName, id));
  }

  promoteRelease({ boxName, commitOid, fileMap, checkReport, probeReport, receiptHash }) {
    const previousId = this.activeReleaseId(boxName);
    const id = this.insertRow({
      boxName,
      commitOid,
      status: STATUS_LIVE,
      fileMap,
      probeReport,
      checkReport,
      receiptHash,
    });
    if (previousId !== null) {this.setStatus(boxName, previousId, STATUS_SUPERSEDED);}
    this.setActive(boxName, id);
    return cloneRow(this.findRow(boxName, id));
  }

  rollbackRelease(boxName, targetReleaseId) {
    const activeId = this.activeReleaseId(boxName);
    const rows = this.allRows(boxName);
    let target;
    if (targetReleaseId === undefined || targetReleaseId === null) {
      target = rows.filter((row) => row.status === STATUS_SUPERSEDED).pop();
    } else {
      target = rows.find((row) => row.id === targetReleaseId);
    }
    if (!target || target.status === STATUS_REJECTED || target.id === activeId) {
      return invalid("no prior release available to roll back to");
    }
    if (activeId !== null) {this.setStatus(boxName, activeId, STATUS_ROLLED_BACK);}
    this.setStatus(boxName, target.id, STATUS_LIVE);
    this.setActive(boxName, target.id);
    return { ok: true, release: cloneRow(this.findRow(boxName, target.id)) };
  }
}

function trimTrailingSlash(origin) {
  let value = String(origin || "");
  while (value.endsWith(SLASH)) {value = value.slice(0, -1);}
  return value;
}

function stableChecks(checks) {
  return checks.map(({ name, ok, exitCode }) => ({ name, ok, exitCode }));
}

function stableProbes(probes) {
  return probes.map(({ path, status, ok }) => ({ path, status, ok }));
}

export async function runRailReleasePipeline({
  env,
  boxName,
  commitOid,
  fileMap,
  store,
  origin,
  runExec,
  enableTriad = false,
  expectedLiveReleaseId = null,
  expectedSourceImprintSha = "",
  buildImprintManifest = null,
}) {
  const reject = (stage, error, checkReport = null, probeReport = null, triadReport = null, extra = {}) => {
    store.recordRejected({ boxName, commitOid, fileMap, checkReport, probeReport, reason: `${stage}: ${error}` });
    return { ok: false, stage, error, triadReport, activeRelease: store.getLiveRelease(boxName), ...extra };
  };
  if (expectedLiveReleaseId !== null && expectedLiveReleaseId !== undefined) {
    const live = store.getLiveRelease(boxName);
    const cas = await verifyMonotonicDeployCas({
      liveReleaseId: live ? live.id : null,
      expectedLiveReleaseId,
    });
    if (!cas.ok) {
      return reject("cas", cas.error, null, null, null, { status: cas.status, code: cas.code });
    }
  }
  if (expectedSourceImprintSha || buildImprintManifest) {
    const seal = verifyBuildImprintSeal({
      expectedSourceImprintSha,
      distImprintManifest: buildImprintManifest,
    });
    if (!seal.ok) {
      return reject("imprint", seal.error, null, null, null, { status: seal.status, code: seal.code });
    }
  }
  const parsed = parseRailConfig(fileMap);
  if (!parsed.ok) {return reject("config", parsed.error);}
  const railConfig = parsed.config;
  let triadReport = null;
  if (enableTriad) {
    const bitproofModel = await getDefaultWardenBitproof();
    triadReport = await runTriadReleaseGate({ fileMap, model: bitproofModel });
    if (!triadReport.ok) {
      return reject("triad", (triadReport.blockedReasons || ["triad gate failed"]).join("; "), null, null, triadReport);
    }
  }
  const checkReport = await evaluateRailChecks({ fileMap, railConfig, runExec });
  if (!checkReport.ok) {
    return reject("checks", `check failed: ${checkReport.failedCheck}`, checkReport, null, triadReport);
  }
  const probeReport = await probeCandidatePreview({ env, boxName, fileMap, railConfig, origin });
  if (!probeReport.ok) {return reject("probe", probeReport.error, checkReport, probeReport, triadReport);}
  const files = serializeFiles(fileMap);
  const receiptHash = await sha256Hex(
    JSON.stringify({
      boxName,
      commitOid,
      files,
      checks: stableChecks(checkReport.checks),
      probes: stableProbes(probeReport.probes),
    })
  );
  const release = store.promoteRelease({ boxName, commitOid, fileMap, checkReport, probeReport, receiptHash });
  const base = trimTrailingSlash(origin);
  return {
    ok: true,
    release,
    receiptHash,
    triadReport,
    liveUrl: `${base}/live/${boxName}/`,
    previewUrl: `${base}/preview/${boxName}/`,
    zeroContainers: true,
  };
}
