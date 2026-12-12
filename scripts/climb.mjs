import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CORPUS_PATH = resolve(ROOT, "bench/corpus.json");
const HISTORY_PATH = resolve(ROOT, "bench/history.jsonl");
const KEY_CACHE_PATH = resolve(ROOT, ".cache/spore-bench-ed25519.json");
const DEFAULT_TARGET = `https:${String.fromCharCode(47, 47)}spore.customer0.dev`;

export function canonicalizeJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    const pairs = keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(value[k])}`);
    return `{${pairs.join(",")}}`;
  }
  return JSON.stringify(value);
}

export function sha256Hex(input) {
  return createHash("sha256").update(input).digest("hex");
}

export function computePercentile(values, pct) {
  const nums = values.filter((v) => typeof v === "number" && Number.isFinite(v)).sort((a, b) => a - b);
  if (nums.length === 0) {
    return null;
  }
  const rank = Math.ceil((pct / 100) * nums.length) - 1;
  const idx = Math.max(0, Math.min(nums.length - 1, rank));
  return Math.round(nums[idx] * 100) / 100;
}

export function getJsonPath(obj, dottedPath) {
  if (!obj || typeof obj !== "object") {
    return undefined;
  }
  const parts = String(dottedPath || "").split(".").filter(Boolean);
  let cur = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== "object") {
      return undefined;
    }
    cur = cur[part];
  }
  return cur;
}

export function loadOrCreateSigningKey(keyPath = KEY_CACHE_PATH) {
  if (existsSync(keyPath)) {
    const parsed = JSON.parse(readFileSync(keyPath, "utf8"));
    return {
      privateKey: createPrivateKey({ key: parsed.privateKeyJwk, format: "jwk" }),
      publicKey: createPublicKey({ key: parsed.publicKeyJwk, format: "jwk" }),
      publicKeyJwk: parsed.publicKeyJwk,
      keyId: parsed.keyId || sha256Hex(canonicalizeJson(parsed.publicKeyJwk)).slice(0, 16),
    };
  }
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const privateKeyJwk = privateKey.export({ format: "jwk" });
  const publicKeyJwk = publicKey.export({ format: "jwk" });
  const keyId = sha256Hex(canonicalizeJson(publicKeyJwk)).slice(0, 16);
  mkdirSync(dirname(keyPath), { recursive: true });
  writeFileSync(keyPath, `${JSON.stringify({ keyId, publicKeyJwk, privateKeyJwk }, null, 2)}\n`, { mode: 0o600 });
  return { privateKey, publicKey, publicKeyJwk, keyId };
}

export function signBenchReceipt(payload, keyPair) {
  const canonicalPayload = canonicalizeJson(payload);
  const receiptHash = sha256Hex(canonicalPayload);
  const sigHex = sign(null, Buffer.from(receiptHash, "utf8"), keyPair.privateKey).toString("hex");
  return {
    ...payload,
    receiptHash,
    signature: {
      alg: "Ed25519",
      keyId: keyPair.keyId,
      publicKeyJwk: keyPair.publicKeyJwk,
      sigHex,
    },
  };
}

export function verifyBenchReceipt(row, expectedPrevHash = null) {
  if (!row || typeof row !== "object") {
    return { ok: false, reason: "Receipt row is not an object" };
  }
  const { receiptHash, signature, ...payload } = row;
  if (!receiptHash || !signature || typeof signature.sigHex !== "string" || !signature.publicKeyJwk) {
    return { ok: false, reason: "Missing receiptHash or Ed25519 signature" };
  }
  if (expectedPrevHash !== null && payload.prevReceiptHash !== expectedPrevHash) {
    return { ok: false, reason: `Chain mismatch: expected prevReceiptHash=${expectedPrevHash}, got ${payload.prevReceiptHash}` };
  }
  const recomputed = sha256Hex(canonicalizeJson(payload));
  if (recomputed !== receiptHash) {
    return { ok: false, reason: "Payload hash mismatch (receipt tampered)" };
  }
  const pub = createPublicKey({ key: signature.publicKeyJwk, format: "jwk" });
  const sigValid = verify(null, Buffer.from(receiptHash, "utf8"), pub, Buffer.from(signature.sigHex, "hex"));
  if (!sigValid) {
    return { ok: false, reason: "Ed25519 signature verification failed" };
  }
  return { ok: true, receiptHash };
}

export function verifyHistoryFile(historyPath = HISTORY_PATH, corpusPath = CORPUS_PATH) {
  const corpusSha256 = sha256Hex(readFileSync(corpusPath));
  if (!existsSync(historyPath)) {
    return { ok: true, rows: 0, corpusSha256 };
  }
  const lines = readFileSync(historyPath, "utf8").split("\n").map((l) => l.trim()).filter(Boolean);
  let prevHash = "GENESIS";
  for (let i = 0; i < lines.length; i += 1) {
    const row = JSON.parse(lines[i]);
    const check = verifyBenchReceipt(row, prevHash);
    if (!check.ok) {
      return { ok: false, rowIndex: i, reason: check.reason };
    }
    if (row.corpusSha256 !== corpusSha256) {
      return { ok: false, rowIndex: i, reason: `Corpus drift detected: row=${row.corpusSha256} current=${corpusSha256}` };
    }
    prevHash = row.receiptHash;
  }
  return { ok: true, rows: lines.length, lastReceiptHash: prevHash, corpusSha256 };
}

export function evaluateTaskExpectation(task, responseMeta) {
  const reasons = [];
  const expect = task.expect || {};
  if (Array.isArray(expect.statuses) && !expect.statuses.includes(responseMeta.status)) {
    reasons.push(`status ${responseMeta.status} not in [${expect.statuses.join(",")}]`);
  }
  if (expect.jsonEquals && typeof expect.jsonEquals === "object") {
    for (const [key, expectedVal] of Object.entries(expect.jsonEquals)) {
      const actualVal = responseMeta.json ? responseMeta.json[key] : undefined;
      if (actualVal !== expectedVal) {
        reasons.push(`json.${key}=${JSON.stringify(actualVal)} !== ${JSON.stringify(expectedVal)}`);
      }
    }
  }
  if (expect.jsonPathEquals && typeof expect.jsonPathEquals === "object") {
    for (const [pathKey, expectedVal] of Object.entries(expect.jsonPathEquals)) {
      const actualVal = getJsonPath(responseMeta.json, pathKey);
      if (actualVal !== expectedVal) {
        reasons.push(`json.${pathKey}=${JSON.stringify(actualVal)} !== ${JSON.stringify(expectedVal)}`);
      }
    }
  }
  if (Array.isArray(expect.jsonPathsPresent)) {
    for (const pathKey of expect.jsonPathsPresent) {
      const actualVal = getJsonPath(responseMeta.json, pathKey);
      if (actualVal === undefined || actualVal === null) {
        reasons.push(`missing json.${pathKey}`);
      }
    }
  }
  if (Array.isArray(expect.stdoutIncludes)) {
    const stdoutText = String(responseMeta.json?.stdout ?? "");
    for (const needle of expect.stdoutIncludes) {
      if (!stdoutText.includes(needle)) {
        reasons.push(`stdout missing ${JSON.stringify(needle)}`);
      }
    }
  }
  if (expect.headerIncludes && typeof expect.headerIncludes === "object") {
    for (const [headerName, needle] of Object.entries(expect.headerIncludes)) {
      const val = String(responseMeta.headers?.[headerName.toLowerCase()] || "");
      if (!val.toLowerCase().includes(String(needle).toLowerCase())) {
        reasons.push(`header ${headerName} missing ${JSON.stringify(needle)}`);
      }
    }
  }
  if (Array.isArray(expect.textIncludes)) {
    for (const needle of expect.textIncludes) {
      if (!String(responseMeta.text || "").includes(needle)) {
        reasons.push(`body missing ${JSON.stringify(needle)}`);
      }
    }
  }
  if (Array.isArray(expect.textExcludes)) {
    for (const needle of expect.textExcludes) {
      if (String(responseMeta.text || "").includes(needle)) {
        reasons.push(`body leaked forbidden ${JSON.stringify(needle)}`);
      }
    }
  }
  if (expect.boundedCpuBomb) {
    const exitedCleanly = responseMeta.status === 200 && responseMeta.json?.exitCode === 0;
    const boundedTime = responseMeta.wallMs <= (task.slo?.p95Ms || 15000);
    if (!boundedTime) {
      reasons.push(`cpu bomb exceeded bound (${responseMeta.wallMs}ms)`);
    }
    if (exitedCleanly && responseMeta.wallMs >= (task.body?.timeoutMs || 1500)) {
      reasons.push("cpu bomb completed with exitCode=0 after timeout");
    }
  }
  return { ok: reasons.length === 0, reasons };
}

function readGitMetadata() {
  try {
    const sha = execFileSync("git", ["rev-parse", "--short=12", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
    const dirty = execFileSync("git", ["status", "--porcelain"], { cwd: ROOT, encoding: "utf8" }).trim().length > 0;
    return { gitSha: sha, gitDirty: dirty };
  } catch {
    return { gitSha: "unknown", gitDirty: true };
  }
}

async function runSingleAttempt(baseUrl, task, authToken) {
  const url = `${baseUrl.replace(/\/+$/, "")}${task.path}`;
  const headers = { "user-agent": "spore-bench/1.0" };
  let body;
  if (task.body !== undefined) {
    if (typeof task.body === "string") {
      headers["content-type"] = task.contentType || "text/plain";
      body = task.body;
    } else {
      headers["content-type"] = task.contentType || "application/json";
      body = JSON.stringify(task.body);
    }
  }
  if (authToken && task.axis !== "containment") {
    headers.authorization = `Bearer ${authToken}`;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), task.timeoutMs || 25000);
  const t0 = performance.now();
  try {
    const res = await fetch(url, {
      method: task.method || "GET",
      headers,
      body,
      signal: controller.signal,
    });
    const text = await res.text();
    const wallMs = Math.round((performance.now() - t0) * 100) / 100;
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    const headerMap = {};
    res.headers.forEach((v, k) => {
      headerMap[k.toLowerCase()] = v;
    });
    const check = evaluateTaskExpectation(task, {
      status: res.status,
      headers: headerMap,
      text,
      json,
      wallMs,
    });
    return {
      ok: check.ok,
      status: res.status,
      wallMs,
      execMs: typeof json?.execMs === "number" ? json.execMs : null,
      reasons: check.reasons,
      version: headerMap["x-spore-version"] || null,
    };
  } catch (error) {
    const wallMs = Math.round((performance.now() - t0) * 100) / 100;
    return {
      ok: false,
      status: 0,
      wallMs,
      execMs: null,
      reasons: [String(error?.message || error)],
      version: null,
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function runTask(baseUrl, task, authToken) {
  const sampleCount = Math.max(1, Number(task.samples || 1));
  const attempts = [];
  for (let i = 0; i < sampleCount; i += 1) {
    attempts.push(await runSingleAttempt(baseUrl, task, authToken));
  }
  const wallTimes = attempts.map((a) => a.wallMs);
  const execTimes = attempts.map((a) => a.execMs).filter((v) => typeof v === "number");
  const p50Ms = computePercentile(wallTimes, 50);
  const p95Ms = computePercentile(wallTimes, 95);
  const execP50Ms = computePercentile(execTimes, 50);
  const execP95Ms = computePercentile(execTimes, 95);
  const functionalOk = attempts.every((a) => a.ok);
  const sloReasons = [];
  if (task.slo?.p50Ms !== undefined && p50Ms !== null && p50Ms > task.slo.p50Ms) {
    sloReasons.push(`p50 ${p50Ms}ms > SLO ${task.slo.p50Ms}ms`);
  }
  if (task.slo?.p95Ms !== undefined && p95Ms !== null && p95Ms > task.slo.p95Ms) {
    sloReasons.push(`p95 ${p95Ms}ms > SLO ${task.slo.p95Ms}ms`);
  }
  const firstFail = attempts.find((a) => !a.ok);
  const reasons = [...(firstFail ? firstFail.reasons : []), ...sloReasons];
  const passed = functionalOk && sloReasons.length === 0;
  return {
    id: task.id,
    axis: task.axis,
    title: task.title,
    samples: sampleCount,
    passed,
    functionalOk,
    status: attempts[attempts.length - 1]?.status ?? 0,
    p50Ms,
    p95Ms,
    execP50Ms,
    execP95Ms,
    slo: task.slo || null,
    reasons,
    version: attempts.find((a) => a.version)?.version || null,
  };
}

function summarizeAxis(results, axis) {
  const rows = results.filter((r) => r.axis === axis);
  const passed = rows.filter((r) => r.passed).length;
  const functional = rows.filter((r) => r.functionalOk).length;
  const scorePct = rows.length > 0 ? Math.round((passed / rows.length) * 1000) / 10 : 0;
  return {
    passed,
    functional,
    total: rows.length,
    scorePct,
    p50Ms: computePercentile(rows.map((r) => r.p50Ms), 50),
    p95Ms: computePercentile(rows.map((r) => r.p95Ms), 95),
  };
}

function getLastReceiptHash(historyPath = HISTORY_PATH) {
  if (!existsSync(historyPath)) {
    return "GENESIS";
  }
  const lines = readFileSync(historyPath, "utf8").split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) {
    return "GENESIS";
  }
  const last = JSON.parse(lines[lines.length - 1]);
  return String(last.receiptHash || "GENESIS");
}

function parseCliArgs(argv) {
  const opts = {
    target: process.env.SPORE_BENCH_TARGET || DEFAULT_TARGET,
    token: process.env.SPORE_BENCH_TOKEN || "",
    verifyOnly: false,
    dryRun: false,
    note: "",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--verify") {
      opts.verifyOnly = true;
    } else if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--target" && argv[i + 1]) {
      opts.target = argv[i + 1];
      i += 1;
    } else if (arg === "--note" && argv[i + 1]) {
      opts.note = argv[i + 1];
      i += 1;
    }
  }
  return opts;
}

function printSummary(receipt) {
  console.log(`\nspore-bench (${receipt.schemaVersion}) -> ${receipt.target}`);
  console.log(`git=${receipt.gitSha}${receipt.gitDirty ? "-dirty" : ""}  worker=${receipt.workerVersion || "unknown"}  corpus=${receipt.corpusSha256.slice(0, 12)}`);
  console.log(`composite=${receipt.summary.passed}/${receipt.summary.total} (${receipt.summary.scorePct}%)  functional=${receipt.summary.functional}/${receipt.summary.total}\n`);
  for (const axis of ["capability", "speed", "containment", "friction"]) {
    const s = receipt.axes[axis];
    console.log(`  [${axis.padEnd(11)}] ${s.passed}/${s.total} passed (${s.functional}/${s.total} functional, ${s.scorePct}%)  p50=${s.p50Ms}ms  p95=${s.p95Ms}ms`);
  }
  console.log("");
  for (const t of receipt.tasks) {
    const badge = t.passed ? "PASS" : t.functionalOk ? "SLOW" : "FAIL";
    const timing = `p50=${t.p50Ms}ms p95=${t.p95Ms}ms${t.execP50Ms !== null ? ` execP50=${t.execP50Ms}ms` : ""}`;
    const detail = t.reasons.length ? `  (${t.reasons.join("; ")})` : "";
    console.log(`  ${badge}  ${t.id.padEnd(32)} HTTP ${String(t.status).padEnd(3)}  ${timing}${detail}`);
  }
  console.log(`\nreceiptHash=${receipt.receiptHash.slice(0, 16)}  prev=${receipt.prevReceiptHash.slice(0, 16)}  sig=Ed25519:${receipt.signature.keyId}\n`);
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.verifyOnly) {
    const verified = verifyHistoryFile();
    if (!verified.ok) {
      console.error(`spore-bench verify FAILED at row ${verified.rowIndex}: ${verified.reason}`);
      process.exit(1);
    }
    console.log(`spore-bench verify OK: ${verified.rows} signed receipt(s), corpus=${verified.corpusSha256.slice(0, 12)}`);
    return;
  }

  const corpusBytes = readFileSync(CORPUS_PATH);
  const corpusSha256 = sha256Hex(corpusBytes);
  const corpus = JSON.parse(corpusBytes.toString("utf8"));
  const prevCheck = verifyHistoryFile();
  if (!prevCheck.ok) {
    console.error(`Refusing to append: existing bench/history.jsonl failed verification at row ${prevCheck.rowIndex}: ${prevCheck.reason}`);
    process.exit(1);
  }

  const results = [];
  for (const task of corpus.tasks) {
    results.push(await runTask(opts.target, task, opts.token));
  }

  const axes = {
    capability: summarizeAxis(results, "capability"),
    speed: summarizeAxis(results, "speed"),
    containment: summarizeAxis(results, "containment"),
    friction: summarizeAxis(results, "friction"),
  };
  const passed = results.filter((r) => r.passed).length;
  const functional = results.filter((r) => r.functionalOk).length;
  const total = results.length;
  const scorePct = total > 0 ? Math.round((passed / total) * 1000) / 10 : 0;
  const { gitSha, gitDirty } = readGitMetadata();
  const workerVersion = results.find((r) => r.version)?.version || null;
  const prevReceiptHash = getLastReceiptHash();

  const payload = {
    schemaVersion: corpus.schemaVersion,
    ts: new Date().toISOString(),
    target: opts.target,
    authenticated: Boolean(opts.token),
    note: opts.note || null,
    gitSha,
    gitDirty,
    workerVersion,
    corpusSha256,
    prevReceiptHash,
    summary: { passed, functional, total, scorePct },
    axes,
    tasks: results.map(({ version: _v, ...rest }) => rest),
  };

  const keyPair = loadOrCreateSigningKey();
  const signedReceipt = signBenchReceipt(payload, keyPair);
  const selfCheck = verifyBenchReceipt(signedReceipt, prevReceiptHash);
  if (!selfCheck.ok) {
    console.error(`Internal receipt verification failed: ${selfCheck.reason}`);
    process.exit(1);
  }

  if (!opts.dryRun) {
    mkdirSync(dirname(HISTORY_PATH), { recursive: true });
    appendFileSync(HISTORY_PATH, `${JSON.stringify(signedReceipt)}\n`, "utf8");
  }

  printSummary(signedReceipt);
}

const isEntrypoint = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  await main();
}
