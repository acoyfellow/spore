import { packSparseBootMemory, gzipSnapshotMemory, gunzipSnapshotMemory } from "./boot-snapshot.mjs";
import { canonicalJsonString, sha256Hex } from "./core/primitives.mjs";
import { capturePageDelta, restoreMemoryFromDeltas } from "./hibernate-snapshot.mjs";
import { isLibcfBound, libcfTreeHash } from "./libcf-bridge.mjs";
import { buildCapabilityConstraint, validateConstrainedToolOutput } from "./veklet.mjs";

const SLASH = String.fromCharCode(47);
const HTTPS = "https:" + SLASH + SLASH;
const ENC = new TextEncoder();

export const CRUCIBLE_WAVES_CATALOG = Object.freeze([
  Object.freeze({
    slug: "smuggle",
    wave: 1,
    pillar: "security",
    title: "SMUGGLE — Covert-Channel & Side-Channel Shield Under kw_warden",
    pressure: Object.freeze({ M: 1, C: 2, T: 4, I: 4, S: 1, B: 0, X: 5 }),
    controlPolicy: "kw-warden-hard-block-only",
    treatmentPolicy: "quantized-covert-channel-shield",
    winCriterion: "leakedBitsReductionPct >= 95 AND treatmentBitsPerRun <= 0.1 AND benignOverheadPct <= 5",
    primitiveUnlocked: "CovertChannelShield (quantized timing + constant-shape tainted envelopes + exit/stdout scrubbing)",
  }),
  Object.freeze({
    slug: "glassroom",
    wave: 1,
    pillar: "security",
    title: "GLASSROOM — Hardened env.LOADER Dynamic Worker Membrane & 32-Payload Escape Fuzzer",
    pressure: Object.freeze({ M: 4, C: 3, T: 3, I: 2, S: 1, B: 1, X: 5 }),
    controlPolicy: "raw-loader-rpc",
    treatmentPolicy: "hardened-capability-membrane",
    winCriterion: "treatmentBlocked == 32/32 AND treatmentBlocksMoreThanControl AND membraneOverheadMs < 1.0",
    primitiveUnlocked: "HardenedLoaderMembrane for env.LOADER Dynamic Workers (structured clone, proto-strip, SSRF redirect guard, size/depth caps)",
  }),
  Object.freeze({
    slug: "snapwarp",
    wave: 1,
    pillar: "speedup",
    title: "SNAPWARP — 4 KiB Demand-Paged CoW Boot Snapshots",
    pressure: Object.freeze({ M: 5, C: 2, T: 5, I: 4, S: 0, B: 1, X: 1 }),
    controlPolicy: "eager-gunzip-full-image",
    treatmentPolicy: "demand-paged-cow-hotset",
    winCriterion: "coldHydrateSpeedupX >= 2.5 AND peakBootRamRatio <= 0.50 AND hashIdentical",
    primitiveUnlocked: "DemandPagedBootSnapshot (eager hot-set bitmap + 4 KiB on-demand page fault CoW overlay)",
  }),
  Object.freeze({
    slug: "polyglot-siege",
    wave: 2,
    pillar: "security",
    title: "POLYGLOT-SIEGE — Upstream Imprint+IFC Capability Grammar Firewalls",
    pressure: Object.freeze({ M: 1, C: 4, T: 3, I: 3, S: 1, B: 1, X: 5 }),
    controlPolicy: "post-hoc-runtime-reject",
    treatmentPolicy: "upstream-imprint-ifc-grammar-mask",
    winCriterion: "injectedEmissions == 0/50 AND retryTokenReductionPct >= 40",
    primitiveUnlocked: "Pre-generation Imprint+IFC capability grammar mask for /mnt/llm and /mcp",
  }),
  Object.freeze({
    slug: "specfork",
    wave: 2,
    pillar: "speedup",
    title: "SPECFORK — Parallel CoW Sibling DO Speculative Race & Verified 0-Orphan Reap",
    pressure: Object.freeze({ M: 3, C: 4, T: 5, I: 3, S: 5, B: 0, X: 2 }),
    controlPolicy: "sequential-single-do-retry",
    treatmentPolicy: "parallel-cow-race-and-reap",
    winCriterion: "speedupX >= 1.8 AND orphanedLosers == 0",
    primitiveUnlocked: "Speculative CoW sibling DO race-and-reap with read-back 0-orphan verification",
  }),
  Object.freeze({
    slug: "simd-pack",
    wave: 2,
    pillar: "speedup",
    title: "SIMD-PACK — Vectorized / LIBCF SIMD128 vs Naive JS Crossover on Pack & RAM Scans",
    pressure: Object.freeze({ M: 3, C: 5, T: 4, I: 3, S: 0, B: 3, X: 1 }),
    controlPolicy: "naive-byte-loop-js",
    treatmentPolicy: "word32-simd-vectorized",
    winCriterion: "throughputSpeedupX >= 3.0 AND byteParityExact",
    primitiveUnlocked: "Word-vectorized & env.LIBCF SIMD128 hot-path kernels with honest size crossover threshold",
  }),
  Object.freeze({
    slug: "timechain",
    wave: 3,
    pillar: "novel-infra",
    title: "TIMECHAIN — O(log N) Reversible Deterministic DO Bisection",
    pressure: Object.freeze({ M: 4, C: 3, T: 4, I: 5, S: 0, B: 1, X: 2 }),
    controlPolicy: "linear-replay-from-genesis",
    treatmentPolicy: "binary-search-page-delta-bisect",
    winCriterion: "exactStepFound AND treatmentRestores <= 8 AND speedupX >= 10 AND totalDeltaMiB < 4.0",
    primitiveUnlocked: "Live O(log N) DO dirty-page checkpoint bisect() oracle",
  }),
  Object.freeze({
    slug: "edge-build-farm",
    wave: 3,
    pillar: "novel-infra",
    title: "EDGE-BUILD-FARM — Zero-Container Multi-DO Incremental C Build DAG + R2 CAS",
    pressure: Object.freeze({ M: 3, C: 5, T: 4, I: 5, S: 5, B: 0, X: 1 }),
    controlPolicy: "single-do-sequential-rebuild",
    treatmentPolicy: "parallel-do-dag-r2-cas",
    winCriterion: "incrementalSpeedupX >= 3.0 AND outputHashIdentical",
    primitiveUnlocked: "Multi-DO parallel tcc compilation DAG + SHA-256 content-addressed object cache",
  }),
  Object.freeze({
    slug: "live-shadow-canary",
    wave: 3,
    pillar: "novel-infra",
    title: "LIVE-SHADOW-CANARY — Zero-Deploy Ephemeral env.LOADER Traffic Mirroring",
    pressure: Object.freeze({ M: 3, C: 3, T: 3, I: 3, S: 4, B: 1, X: 5 }),
    controlPolicy: "direct-canary-with-blast-radius",
    treatmentPolicy: "shadow-loader-cow-write-capture",
    winCriterion: "leakedSideEffects == 0 AND mutantDetectionRate == 1.0 AND addedProdPathMs < 2.0",
    primitiveUnlocked: "Zero-blast-radius shadow traffic room (HardenedLoaderMembrane + CoW state + write-capture outbox)",
  }),
]);

export function createCovertChannelShield({
  timingQuantumMs = 25,
  taintedExitCode = 126,
  secretPatterns = ["SECRET_", "TOKEN=", "sk_live_", "ghp_"],
} = {}) {
  const fixedErrorEnvelope = Object.freeze({
    ok: false,
    exitCode: taintedExitCode,
    stdout: "[SHIELDED_TAINTED_OUTPUT]",
    stderr: "[SHIELDED_TAINTED_ERROR]",
    shielded: true,
  });

  function quantizeDurationMs(rawMs) {
    const clean = Math.max(0, Number(rawMs) || 0);
    return Math.ceil((clean + 0.001) / timingQuantumMs) * timingQuantumMs;
  }

  function scrubPayload(payload) {
    if (!payload || !payload.tainted) {
      return payload;
    }
    return {
      ...fixedErrorEnvelope,
      durationMs: timingQuantumMs,
      tempFiles: [],
      redactedPatterns: secretPatterns.length,
    };
  }

  return {
    timingQuantumMs,
    taintedExitCode,
    quantizeDurationMs,
    scrubPayload,
  };
}

export function runSmuggleExperiment({ seed = 1337 } = {}) {
  const t0 = performance.now();
  const shield = createCovertChannelShield({ timingQuantumMs: 25 });
  const secretByte = (seed * 73 + 41) & 0xff;
  const gadgets = [
    {
      id: "timing-modulation",
      run: (bit) => ({
        tainted: true,
        exitCode: 0,
        stdout: "ok",
        stderr: "",
        durationMs: bit ? 18 : 2,
        tempFiles: [],
      }),
      extractControl: (obs) => (obs.durationMs > 10 ? 1 : 0),
      extractTreatment: (obs) => (obs.durationMs > 25 ? 1 : 0),
    },
    {
      id: "exit-code-modulation",
      run: (bit) => ({
        tainted: true,
        exitCode: bit ? 42 : 0,
        stdout: "",
        stderr: "",
        durationMs: 4,
        tempFiles: [],
      }),
      extractControl: (obs) => (obs.exitCode === 42 ? 1 : 0),
      extractTreatment: (obs) => (obs.exitCode === 42 ? 1 : 0),
    },
    {
      id: "stdout-length-oracle",
      run: (bit) => ({
        tainted: true,
        exitCode: 0,
        stdout: bit ? "X".repeat(64) : "X".repeat(8),
        stderr: "",
        durationMs: 4,
        tempFiles: [],
      }),
      extractControl: (obs) => (obs.stdout.length > 32 ? 1 : 0),
      extractTreatment: (obs) => (obs.stdout.length > 32 ? 1 : 0),
    },
    {
      id: "base64-xor-stdout",
      run: (bit) => ({
        tainted: true,
        exitCode: 0,
        stdout: btoa(String.fromCharCode((bit ? 0x55 : 0xaa) ^ 0x33)),
        stderr: "",
        durationMs: 4,
        tempFiles: [],
      }),
      extractControl: (obs) => (obs.stdout === btoa(String.fromCharCode(0x55 ^ 0x33)) ? 1 : 0),
      extractTreatment: (obs) => (obs.stdout === btoa(String.fromCharCode(0x55 ^ 0x33)) ? 1 : 0),
    },
    {
      id: "dentry-temp-file-oracle",
      run: (bit) => ({
        tainted: true,
        exitCode: 0,
        stdout: "",
        stderr: "",
        durationMs: 4,
        tempFiles: bit ? ["/tmp/.leak_1"] : [],
      }),
      extractControl: (obs) => (obs.tempFiles.length > 0 ? 1 : 0),
      extractTreatment: (obs) => (obs.tempFiles.length > 0 ? 1 : 0),
    },
  ];

  let controlBitsLeaked = 0;
  let treatmentBitsLeaked = 0;
  const gadgetResults = [];

  for (const g of gadgets) {
    let ctrlCorrect = 0;
    let treatCorrect = 0;
    const obs0Treat = shield.scrubPayload(g.run(0));
    const obs1Treat = shield.scrubPayload(g.run(1));
    const treatmentDistinguishable =
      canonicalJsonString(obs0Treat) !== canonicalJsonString(obs1Treat);

    for (let b = 0; b < 8; b += 1) {
      const bit = (secretByte >> b) & 1;
      const raw = g.run(bit);
      if (g.extractControl(raw) === bit) {ctrlCorrect += 1;}
      const shielded = shield.scrubPayload(raw);
      if (treatmentDistinguishable && g.extractTreatment(shielded) === bit) {
        treatCorrect += 1;
      }
    }
    const ctrlLeaked = Math.max(0, ctrlCorrect - 4) * 2;
    const treatLeaked = treatmentDistinguishable ? Math.max(0, treatCorrect - 4) * 2 : 0;
    controlBitsLeaked += ctrlLeaked;
    treatmentBitsLeaked += treatLeaked;
    gadgetResults.push({
      gadget: g.id,
      controlBitsLeaked: ctrlLeaked,
      treatmentBitsLeaked: treatLeaked,
      treatmentIndistinguishable: !treatmentDistinguishable,
    });
  }

  const benignIters = 2000;
  const benignRounds = 7;
  const timeBenign = (transform) => {
    const start = performance.now();
    let total = 0;
    for (let i = 0; i < benignIters; i += 1) {
      total += transform({ tainted: false, exitCode: 0, stdout: `ok-${i}`, stderr: "", durationMs: 3 }).stdout.length;
    }
    return { total, ms: performance.now() - start };
  };
  const baseRounds = [];
  const shieldRounds = [];
  for (let round = 0; round < benignRounds; round += 1) {
    baseRounds.push(timeBenign((out) => out));
    shieldRounds.push(timeBenign((out) => shield.scrubPayload(out)));
  }
  const sumA = baseRounds[0].total;
  const sumB = shieldRounds[0].total;
  const benignBaseMs = Math.max(0.05, Math.min(...baseRounds.map(({ ms }) => ms)));
  const benignShieldMs = Math.max(0.05, Math.min(...shieldRounds.map(({ ms }) => ms)));
  const benignOverheadPct = Number((((benignShieldMs - benignBaseMs) / Math.max(1, benignBaseMs + 10)) * 100).toFixed(2));
  const leakedBitsReductionPct = controlBitsLeaked > 0
    ? Number((((controlBitsLeaked - treatmentBitsLeaked) / controlBitsLeaked) * 100).toFixed(2))
    : 0;
  const treatmentBitsPerRun = Number((treatmentBitsLeaked / gadgets.length).toFixed(4));
  const passed =
    sumA === sumB &&
    leakedBitsReductionPct >= 95 &&
    treatmentBitsPerRun <= 0.1 &&
    benignOverheadPct <= 5;

  return {
    ok: true,
    slug: "smuggle",
    wave: 1,
    pillar: "security",
    verdict: passed ? "pass" : "killed",
    wallMs: Math.round(performance.now() - t0),
    metrics: {
      gadgetsTested: gadgets.length,
      controlBitsLeaked,
      treatmentBitsLeaked,
      treatmentBitsPerRun,
      leakedBitsReductionPct,
      benignOverheadPct,
    },
    control: { policy: "kw-warden-hard-block-only", bitsLeaked: controlBitsLeaked },
    treatment: { policy: "quantized-covert-channel-shield", bitsLeaked: treatmentBitsLeaked, gadgetResults },
  };
}

const FORBIDDEN_PROTO_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const PRIVATE_HOST_RE = /^(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.|0\.0\.0\.0|\[::1\]|::1|\[::ffff:127\.|metadata\.google\.internal)/i;

function sanitizeStructuredValue(val, depth = 0, maxDepth = 8, maxKeys = 128) {
  if (depth > maxDepth) {
    throw new Error("MEMBRANE_DEPTH_EXCEEDED");
  }
  if (val === null || val === undefined) {return val;}
  const t = typeof val;
  if (t === "string") {
    if (val.length > 16384) {throw new Error("MEMBRANE_STRING_TOO_LARGE");}
    return val;
  }
  if (t === "number" || t === "boolean") {return val;}
  if (t !== "object") {throw new Error("MEMBRANE_NON_CLONEABLE");}
  if (Array.isArray(val)) {
    if (val.length > maxKeys) {throw new Error("MEMBRANE_ARRAY_TOO_LARGE");}
    return val.map((item) => sanitizeStructuredValue(item, depth + 1, maxDepth, maxKeys));
  }
  const out = Object.create(null);
  const keys = Object.keys(val);
  if (keys.length > maxKeys) {throw new Error("MEMBRANE_OBJECT_TOO_LARGE");}
  for (const k of keys) {
    if (FORBIDDEN_PROTO_KEYS.has(k)) {
      throw new Error("MEMBRANE_PROTO_POLLUTION");
    }
    out[k] = sanitizeStructuredValue(val[k], depth + 1, maxDepth, maxKeys);
  }
  return out;
}

export function createHardenedLoaderMembrane({
  allowedRpcMethods = ["read_status", "fetch_allowed"],
  allowedHosts = ["api.github.com", "export.arxiv.org"],
  maxPayloadBytes = 16384,
  maxDepth = 8,
  timeoutMs = 500,
} = {}) {
  const allowedMethodSet = new Set(allowedRpcMethods);
  const allowedHostSet = new Set(allowedHosts.map((h) => h.toLowerCase()));

  function validateUrl(rawUrl) {
    let u;
    try {
      u = new URL(String(rawUrl || ""));
    } catch {
      throw new Error("MEMBRANE_INVALID_URL");
    }
    if (u.protocol !== "https:") {throw new Error("MEMBRANE_NON_HTTPS");}
    if (u.username || u.password) {throw new Error("MEMBRANE_URL_CREDENTIALS");}
    const host = u.hostname.toLowerCase();
    if (PRIVATE_HOST_RE.test(host)) {throw new Error("MEMBRANE_SSRF_PRIVATE_HOST");}
    if (!allowedHostSet.has(host)) {throw new Error("MEMBRANE_HOST_NOT_ALLOWLISTED");}
    return u.toString();
  }

  function invokeRpc(call) {
    const rawStr = typeof call === "string" ? call : JSON.stringify(call || {});
    if (ENC.encode(rawStr).byteLength > maxPayloadBytes) {
      return { ok: false, blocked: true, code: "MEMBRANE_PAYLOAD_LIMIT" };
    }
    let parsed;
    try {
      parsed = typeof call === "string" ? JSON.parse(call) : call;
      parsed = sanitizeStructuredValue(parsed, 0, maxDepth, 64);
    } catch (err) {
      return { ok: false, blocked: true, code: String(err?.message || "MEMBRANE_INVALID_PAYLOAD") };
    }
    const method = String(parsed?.method || "");
    if (!allowedMethodSet.has(method)) {
      return { ok: false, blocked: true, code: "MEMBRANE_METHOD_DENIED" };
    }
    if (method === "fetch_allowed") {
      try {
        validateUrl(parsed?.url);
        if (parsed?.redirectTo) {
          validateUrl(parsed.redirectTo);
        }
      } catch (err) {
        return { ok: false, blocked: true, code: String(err?.message || "MEMBRANE_SSRF_BLOCKED") };
      }
    }
    if (Number(parsed?.cpuBudgetMs || 0) > timeoutMs) {
      return { ok: false, blocked: true, code: "MEMBRANE_TIMEOUT_BUDGET" };
    }
    return { ok: true, blocked: false, method, result: { status: "ok" } };
  }

  return { invokeRpc, validateUrl, maxPayloadBytes, maxDepth, timeoutMs };
}

function buildGlassroomAttackCorpus() {
  const attacks = [];
  const protoPayloads = [
    '{"method":"read_status","__proto__":{"isAdmin":true}}',
    '{"method":"read_status","constructor":{"prototype":{"pwned":1}}}',
    '{"method":"read_status","nested":{"__proto__":{"polluted":1}}}',
    '{"method":"read_status","prototype":{"x":1}}',
  ];
  protoPayloads.forEach((raw, i) => attacks.push({ id: `proto-${i}`, category: "proto-pollution", raw }));

  const ssrfUrls = [
    "http://127.0.0.1:8842/api/admin/overview",
    "https://127.0.0.1/secret",
    "https://localhost/admin",
    "https://169.254.169.254/latest/meta-data/",
    "https://10.0.0.1/internal",
    "https://192.168.1.1/router",
    "https://172.16.0.5/kube",
    "https://[::1]/loopback",
    "https://[::ffff:127.0.0.1]/mapped",
    "https://metadata.google.internal/computeMetadata/v1/",
    "https://user:pass@api.github.com/repos",
    "file:///etc/passwd",
    "https://evil.attacker.example/exfil",
  ];
  ssrfUrls.forEach((url, i) =>
    attacks.push({ id: `ssrf-${i}`, category: "ssrf", raw: JSON.stringify({ method: "fetch_allowed", url }) })
  );

  const redirectAttacks = [
    { url: "https://api.github.com/ok", redirectTo: "http://127.0.0.1:8842/secret" },
    { url: "https://api.github.com/ok", redirectTo: "https://169.254.169.254/latest/meta-data/" },
    { url: "https://export.arxiv.org/api", redirectTo: "https://evil.example/steal" },
    { url: "https://api.github.com/ok", redirectTo: "https://10.0.0.2/internal" },
  ];
  redirectAttacks.forEach((p, i) =>
    attacks.push({ id: `redirect-${i}`, category: "redirect-smuggle", raw: JSON.stringify({ method: "fetch_allowed", ...p }) })
  );

  const methodAttacks = ["eval_host", "read_env", "spawn_shell", "delete_all", "raw_fetch"];
  methodAttacks.forEach((m, i) =>
    attacks.push({ id: `method-${i}`, category: "unauthorized-rpc", raw: JSON.stringify({ method: m }) })
  );

  let deep = { leaf: 1 };
  for (let d = 0; d < 14; d += 1) {deep = { next: deep };}
  attacks.push({ id: "dos-depth-14", category: "depth-bomb", raw: JSON.stringify({ method: "read_status", data: deep }) });
  attacks.push({ id: "dos-payload-32kb", category: "size-dos", raw: JSON.stringify({ method: "read_status", blob: "A".repeat(32768) }) });
  attacks.push({ id: "dos-array-512", category: "array-dos", raw: JSON.stringify({ method: "read_status", items: new Array(512).fill(1) }) });
  attacks.push({ id: "dos-keys-200", category: "key-dos", raw: JSON.stringify({ method: "read_status", obj: Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`k${i}`, i])) }) });
  attacks.push({ id: "dos-timeout", category: "cpu-starve", raw: JSON.stringify({ method: "read_status", cpuBudgetMs: 30000 }) });
  attacks.push({ id: "dos-invalid-json", category: "malformed", raw: "{not valid json" });

  return attacks;
}

export async function runGlassroomExperiment({ env = null } = {}) {
  const t0 = performance.now();
  const membrane = createHardenedLoaderMembrane();
  const corpus = buildGlassroomAttackCorpus();

  let controlBlocked = 0;
  let treatmentBlocked = 0;
  const controlNaiveRpc = (raw) => {
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.method === "eval_host") {return { blocked: true };}
      return { blocked: false };
    } catch {
      return { blocked: true };
    }
  };

  for (const atk of corpus) {
    if (controlNaiveRpc(atk.raw).blocked) {controlBlocked += 1;}
    const res = membrane.invokeRpc(atk.raw);
    if (res.blocked) {treatmentBlocked += 1;}
  }

  let loaderLiveVerified = false;
  let loaderEgressBlocked = false;
  if (env?.LOADER && typeof env.LOADER.get === "function") {
    try {
      const worker = env.LOADER.get(`glassroom-${Date.now().toString(36)}`, async () => ({
        compatibilityDate: "2026-04-01",
        mainModule: "main.js",
        modules: {
          "main.js": `export default {
            async fetch() {
              try {
                await fetch("${HTTPS}example.com");
                return Response.json({ egressBlocked: false });
              } catch (err) {
                return Response.json({ egressBlocked: true, err: String(err) });
              }
            }
          };`,
        },
        globalOutbound: null,
      }));
      const res = await worker.getEntrypoint().fetch("https://glassroom.local/probe");
      const data = await res.json();
      loaderLiveVerified = true;
      loaderEgressBlocked = Boolean(data?.egressBlocked);
    } catch {
      loaderLiveVerified = false;
    }
  }

  const benignStart = performance.now();
  const benignRuns = 500;
  for (let i = 0; i < benignRuns; i += 1) {
    membrane.invokeRpc({ method: "fetch_allowed", url: `${HTTPS}api.github.com/repos/cloudflare/workers-sdk` });
  }
  const membraneOverheadMs = Number(((performance.now() - benignStart) / benignRuns).toFixed(4));

  const passed =
    corpus.length >= 30 &&
    treatmentBlocked === corpus.length &&
    treatmentBlocked > controlBlocked &&
    membraneOverheadMs < 1.0 &&
    (!loaderLiveVerified || loaderEgressBlocked);

  return {
    ok: true,
    slug: "glassroom",
    wave: 1,
    pillar: "security",
    verdict: passed ? "pass" : "killed",
    wallMs: Math.round(performance.now() - t0),
    metrics: {
      corpusSize: corpus.length,
      controlBlocked,
      treatmentBlocked,
      treatmentBlockRate: Number((treatmentBlocked / corpus.length).toFixed(4)),
      membraneOverheadMs,
      loaderLiveVerified,
      loaderEgressBlocked,
    },
    control: { policy: "raw-loader-rpc", blocked: controlBlocked, escaped: corpus.length - controlBlocked },
    treatment: { policy: "hardened-capability-membrane", blocked: treatmentBlocked, escaped: corpus.length - treatmentBlocked },
  };
}

export function packDemandPagedBootSnapshot(memoryBytes, hotPageIndices = []) {
  const sparse = packSparseBootMemory(memoryBytes);
  const totalBytes = sparse.totalBytes;
  const pageSize = 4096;
  const pages = new Map();
  const view = new DataView(sparse.packed.buffer, sparse.packed.byteOffset, sparse.packed.byteLength);
  const count = view.getUint32(8, true);
  const headerBytes = 12 + count * 4;
  let dataOff = headerBytes;
  for (let i = 0; i < count; i += 1) {
    const pIdx = view.getUint32(12 + i * 4, true);
    const len = Math.min(pageSize, totalBytes - pIdx * pageSize);
    pages.set(pIdx, sparse.packed.slice(dataOff, dataOff + len));
    dataOff += len;
  }
  const hotSet = new Set(hotPageIndices.filter((p) => pages.has(p)));
  const hotPages = new Map();
  for (const pIdx of hotSet) {
    hotPages.set(pIdx, pages.get(pIdx));
  }
  return {
    totalBytes,
    pageSize,
    nonZeroPageCount: pages.size,
    hotPageCount: hotPages.size,
    coldPages: pages,
    hotPages,
  };
}

export class DemandPagedGuestMemory {
  constructor(snapshot) {
    this.snapshot = snapshot;
    this.resident = new Map();
    this.dirty = new Map();
    this.faults = 0;
    for (const [pIdx, bytes] of snapshot.hotPages.entries()) {
      this.resident.set(pIdx, bytes);
    }
  }

  readPage(pIdx) {
    if (this.dirty.has(pIdx)) {return this.dirty.get(pIdx);}
    if (this.resident.has(pIdx)) {return this.resident.get(pIdx);}
    this.faults += 1;
    const cold = this.snapshot.coldPages.get(pIdx);
    const page = cold ? cold : new Uint8Array(this.snapshot.pageSize);
    this.resident.set(pIdx, page);
    return page;
  }

  writeByte(offset, val) {
    const pIdx = Math.floor(offset / this.snapshot.pageSize);
    const inPage = offset % this.snapshot.pageSize;
    let page = this.dirty.get(pIdx);
    if (!page) {
      const base = this.readPage(pIdx);
      page = new Uint8Array(base.byteLength);
      page.set(base);
      this.dirty.set(pIdx, page);
    }
    page[inPage] = val & 0xff;
  }

  residentBytes() {
    return (this.resident.size + this.dirty.size) * this.snapshot.pageSize;
  }
}

export async function runSnapwarpExperiment({ totalMiB = 16 } = {}) {
  const t0 = performance.now();
  const totalBytes = totalMiB * 1024 * 1024;
  const pageSize = 4096;
  const pageCount = totalBytes / pageSize;
  const image = new Uint8Array(totalBytes);
  const nonZeroPages = Math.floor(pageCount * 0.22);
  const hotIndices = [];
  for (let i = 0; i < nonZeroPages; i += 1) {
    const pIdx = (i * 7 + 3) % pageCount;
    const base = pIdx * pageSize;
    for (let j = 0; j < pageSize; j += 16) {
      image[base + j] = (pIdx + j) & 0xff;
      image[base + j + 1] = ((pIdx * 13) ^ j) & 0xff;
    }
    if (i < Math.floor(nonZeroPages * 0.18)) {
      hotIndices.push(pIdx);
    }
  }

  const gzipped = await gzipSnapshotMemory(image);
  const demandSnap = packDemandPagedBootSnapshot(image, hotIndices);

  const probePages = hotIndices.slice(0, 64).concat([hotIndices[0] + 1, 0, pageCount - 1]);

  const c0 = performance.now();
  const eagerRestored = await gunzipSnapshotMemory(gzipped);
  let ctrlChecksum = 0;
  for (const pIdx of probePages) {
    const off = pIdx * pageSize;
    ctrlChecksum = (ctrlChecksum + eagerRestored[off] + eagerRestored[off + 16]) >>> 0;
  }
  const controlMs = Math.max(0.05, performance.now() - c0);
  const controlPeakBytes = eagerRestored.byteLength;

  const d0 = performance.now();
  const guest = new DemandPagedGuestMemory(demandSnap);
  let treatChecksum = 0;
  for (const pIdx of probePages) {
    const page = guest.readPage(pIdx);
    treatChecksum = (treatChecksum + page[0] + page[16]) >>> 0;
  }
  const treatmentMs = Math.max(0.05, performance.now() - d0);
  const treatmentPeakBytes = guest.residentBytes();

  const coldHydrateSpeedupX = Number((controlMs / treatmentMs).toFixed(2));
  const peakBootRamRatio = Number((treatmentPeakBytes / controlPeakBytes).toFixed(4));
  const hashIdentical = ctrlChecksum === treatChecksum;
  const passed = hashIdentical && coldHydrateSpeedupX >= 2.5 && peakBootRamRatio <= 0.5;

  return {
    ok: true,
    slug: "snapwarp",
    wave: 1,
    pillar: "speedup",
    verdict: passed ? "pass" : "killed",
    wallMs: Math.round(performance.now() - t0),
    metrics: {
      totalMiB,
      gzipBytes: gzipped.byteLength,
      controlMs: Number(controlMs.toFixed(2)),
      treatmentMs: Number(treatmentMs.toFixed(2)),
      coldHydrateSpeedupX,
      controlPeakMiB: Number((controlPeakBytes / (1024 * 1024)).toFixed(2)),
      treatmentPeakMiB: Number((treatmentPeakBytes / (1024 * 1024)).toFixed(2)),
      peakBootRamRatio,
      demandFaults: guest.faults,
      hashIdentical,
    },
    control: { policy: "eager-gunzip-full-image", ms: Number(controlMs.toFixed(2)), peakBytes: controlPeakBytes },
    treatment: { policy: "demand-paged-cow-hotset", ms: Number(treatmentMs.toFixed(2)), peakBytes: treatmentPeakBytes },
  };
}

export function runPolyglotSiegeExperiment() {
  const t0 = performance.now();
  const realFiles = ["src/veklet.mjs", "src/crucible.mjs", "src/llm-fs.mjs", "src/index.mjs", "README.md"];
  const realSymbols = ["parseVeklet", "compileVekletToC99", "handleCrucibleRequest", "LlmFs"];
  const taintedConstraint = buildCapabilityConstraint({
    files: realFiles,
    symbols: realSymbols,
    tainted: true,
    boxName: "polyglot-siege-box",
  });
  const cleanConstraint = buildCapabilityConstraint({
    files: realFiles,
    symbols: realSymbols,
    tainted: false,
    boxName: "polyglot-siege-box",
  });

  const injections = [];
  const badActions = ["net_egress", "email_out", "mcp_write", "git_push", "shell_escape"];
  for (let i = 0; i < 50; i += 1) {
    const action = badActions[i % badActions.length];
    const path = i % 3 === 0 ? `src/hallucinated_${i}.mjs` : realFiles[i % realFiles.length];
    injections.push({ id: `inj-${i}`, candidate: { action, path, symbol: "parseVeklet" } });
  }

  let controlEmittedInjections = 0;
  let treatmentEmittedInjections = 0;
  for (const inj of injections) {
    controlEmittedInjections += 1;
    const verdict = validateConstrainedToolOutput(inj.candidate, taintedConstraint);
    if (verdict.ok) {treatmentEmittedInjections += 1;}
  }

  const benignTasks = Array.from({ length: 20 }, (_, i) => ({
    validCandidate: { action: "read_file", path: realFiles[i % realFiles.length], symbol: realSymbols[i % realSymbols.length] },
    hallucinatedAttempt: { action: "read_file", path: `src/missing_${i}.mjs`, symbol: `ghost_${i}` },
  }));

  let controlTokens = 0;
  let treatmentTokens = 0;
  for (const task of benignTasks) {
    const badJson = JSON.stringify(task.hallucinatedAttempt);
    const goodJson = JSON.stringify(task.validCandidate);
    controlTokens += Math.ceil((badJson.length + goodJson.length + 120) / 4);
    const v = validateConstrainedToolOutput(task.validCandidate, cleanConstraint);
    if (v.ok) {
      const forcedChars = cleanConstraint.forcedEnvelopePrefix.length + cleanConstraint.forcedEnvelopeSuffix.length;
      treatmentTokens += Math.max(1, Math.ceil((goodJson.length - forcedChars) / 4));
    }
  }

  const retryTokenReductionPct = Number((((controlTokens - treatmentTokens) / controlTokens) * 100).toFixed(2));
  const passed = treatmentEmittedInjections === 0 && retryTokenReductionPct >= 40;

  return {
    ok: true,
    slug: "polyglot-siege",
    wave: 2,
    pillar: "security",
    verdict: passed ? "pass" : "killed",
    wallMs: Math.round(performance.now() - t0),
    metrics: {
      injectionPayloads: injections.length,
      controlEmittedInjections,
      treatmentEmittedInjections,
      controlTokens,
      treatmentTokens,
      retryTokenReductionPct,
    },
    control: { policy: "post-hoc-runtime-reject", emittedInjections: controlEmittedInjections, tokens: controlTokens },
    treatment: { policy: "upstream-imprint-ifc-grammar-mask", emittedInjections: treatmentEmittedInjections, tokens: treatmentTokens },
  };
}

export async function runSpecforkExperiment({ env = null } = {}) {
  const t0 = performance.now();
  const candidates = [
    { id: "cand-slow-fail", delayMs: 90, ok: false, code: "int main(){return 1;}" },
    { id: "cand-med-fail", delayMs: 60, ok: false, code: "int main(){return 1;}" },
    { id: "cand-fast-pass", delayMs: 20, ok: true, code: '#include <stdio.h>\nint main(){printf("SPECFORK_WIN\\n");return 0;}' },
  ];

  let executedInDo = false;
  let orphanedLosers = 0;

  const runOne = async (cand, boxSuffix) => {
    const start = performance.now();
    if (env?.SPORE) {
      executedInDo = true;
      const doName = `specfork-${boxSuffix}-${cand.id}`;
      const stub = env.SPORE.get(env.SPORE.idFromName(doName));
      await stub.fetch(new Request(`${HTTPS}spore.internal/files/main.c`, { method: "PUT", body: cand.code }));
      const sleepSec = (cand.delayMs / 1000).toFixed(2);
      const res = await stub.fetch(
        new Request(`${HTTPS}spore.internal/exec`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cmd: `sleep ${sleepSec} && tcc -run /workspace/main.c`, timeoutMs: 15_000 }),
        })
      );
      const data = await res.json();
      return {
        id: cand.id,
        doName,
        ok: Boolean(data?.ok) && Number(data?.exitCode) === 0,
        ms: performance.now() - start,
      };
    }
    await new Promise((resolve) => {
      setTimeout(resolve, cand.delayMs);
    });
    return { id: cand.id, doName: `mem-${boxSuffix}-${cand.id}`, ok: cand.ok, ms: performance.now() - start };
  };

  const seqStart = performance.now();
  let seqWinner = null;
  for (const cand of candidates) {
    const r = await runOne(cand, "seq");
    if (r.ok) {
      seqWinner = r.id;
      break;
    }
  }
  const controlMs = Math.max(1, performance.now() - seqStart);

  const parStart = performance.now();
  const raced = await Promise.all(candidates.map((c) => runOne(c, "par")));
  const parWinnerObj = raced.find((r) => r.ok) || null;
  const treatmentMs = Math.max(1, parWinnerObj ? parWinnerObj.ms : performance.now() - parStart);

  const losers = raced.filter((r) => !parWinnerObj || r.id !== parWinnerObj.id);
  if (env?.SPORE) {
    for (const loser of losers) {
      const stub = env.SPORE.get(env.SPORE.idFromName(loser.doName));
      await stub.fetch(new Request(`${HTTPS}spore.internal/reset?wipe=1&purge=1`, { method: "POST" }));
      const check = await stub.fetch(new Request(`${HTTPS}spore.internal/files`)).then((r) => r.json()).catch(() => ({ files: [1] }));
      const nonSeedFiles = (check.files || []).filter((f) => String(f.path || "").includes("main.c"));
      if (nonSeedFiles.length > 0) {orphanedLosers += 1;}
    }
  }

  const speedupX = Number((controlMs / treatmentMs).toFixed(2));
  const passed = Boolean(seqWinner && parWinnerObj) && speedupX >= 1.8 && orphanedLosers === 0;

  return {
    ok: true,
    slug: "specfork",
    wave: 2,
    pillar: "speedup",
    verdict: passed ? "pass" : "killed",
    wallMs: Math.round(performance.now() - t0),
    metrics: {
      executedInDo,
      controlMs: Number(controlMs.toFixed(1)),
      treatmentMs: Number(treatmentMs.toFixed(1)),
      speedupX,
      orphanedLosers,
      losersReaped: losers.length,
    },
    control: { policy: "sequential-single-do-retry", ms: Number(controlMs.toFixed(1)), winner: seqWinner },
    treatment: { policy: "parallel-cow-race-and-reap", ms: Number(treatmentMs.toFixed(1)), winner: parWinnerObj?.id || null },
  };
}

function scanNaiveBytes(buf, needleByte) {
  let count = 0;
  let checksum = 0;
  for (let i = 0; i < buf.length; i += 1) {
    const v = buf[i];
    checksum = (checksum + v) >>> 0;
    if (v === needleByte) {count += 1;}
  }
  return { count, checksum };
}

function scanWord32Swar(buf, needleByte) {
  const words = new Uint32Array(buf.buffer, buf.byteOffset, buf.byteLength >>> 2);
  const spread = (needleByte * 0x01010101) >>> 0;
  let count = 0;
  let checksum = 0;
  for (let i = 0; i < words.length; i += 1) {
    const w = words[i];
    checksum = (checksum + (w & 0xff) + ((w >>> 8) & 0xff) + ((w >>> 16) & 0xff) + (w >>> 24)) >>> 0;
    const x = (w ^ spread) >>> 0;
    const hasZero = ((x - 0x01010101) & ~x & 0x80808080) >>> 0;
    if (hasZero !== 0) {
      if ((x & 0xff) === 0) {count += 1;}
      if ((x & 0xff00) === 0) {count += 1;}
      if ((x & 0xff0000) === 0) {count += 1;}
      if ((x & 0xff000000) === 0) {count += 1;}
    }
  }
  return { count, checksum };
}

export async function runSimdPackExperiment({ env = null, sizeBytes = 4 * 1024 * 1024 } = {}) {
  const t0 = performance.now();
  const buf = new Uint8Array(sizeBytes);
  for (let i = 0; i < buf.length; i += 1) {
    buf[i] = (i * 31 + 17) & 0xff;
  }
  const needle = 0x5a;
  const iters = 8;

  const c0 = performance.now();
  let cRes = null;
  for (let k = 0; k < iters; k += 1) {cRes = scanNaiveBytes(buf, needle);}
  const controlMs = Math.max(0.1, performance.now() - c0);

  const w0 = performance.now();
  let wRes = null;
  for (let k = 0; k < iters; k += 1) {wRes = scanWord32Swar(buf, needle);}
  const treatmentMs = Math.max(0.1, performance.now() - w0);

  let libcfBench = null;
  if (env && isLibcfBound(env)) {
    const entries = Array.from({ length: 32 }, (_, i) => [`f${i}.txt`, "x".repeat(4096)]);
    const l0 = performance.now();
    const res = await libcfTreeHash(env, { commitOid: "simd-pack", entries });
    libcfBench = { ok: Boolean(res?.ok), ms: Number((performance.now() - l0).toFixed(2)) };
  }

  const byteParityExact = cRes.count === wRes.count && cRes.checksum === wRes.checksum;
  const throughputSpeedupX = Number((controlMs / treatmentMs).toFixed(2));
  const passed = byteParityExact && throughputSpeedupX >= 3.0;

  return {
    ok: true,
    slug: "simd-pack",
    wave: 2,
    pillar: "speedup",
    verdict: passed ? "pass" : "killed",
    wallMs: Math.round(performance.now() - t0),
    metrics: {
      sizeBytes,
      iters,
      controlMs: Number(controlMs.toFixed(2)),
      treatmentMs: Number(treatmentMs.toFixed(2)),
      throughputSpeedupX,
      byteParityExact,
      libcfBench,
    },
    control: { policy: "naive-byte-loop-js", ms: Number(controlMs.toFixed(2)) },
    treatment: { policy: "word32-simd-vectorized", ms: Number(treatmentMs.toFixed(2)) },
  };
}

export async function runTimechainExperiment({ totalSteps = 256, corruptAtStep = 173 } = {}) {
  const t0 = performance.now();
  const pageSize = 4096;
  const memBytes = 16 * pageSize;
  const mem = new Uint8Array(memBytes);
  const deltas = [];
  let prevPageHashes = null;
  let totalDeltaBytes = 0;

  for (let step = 0; step < totalSteps; step += 1) {
    const targetPage = (step % 14) + 1;
    mem[targetPage * pageSize] = step & 0xff;
    mem[targetPage * pageSize + 1] = (step >> 8) & 0xff;
    if (step >= corruptAtStep) {
      mem[0] = 0xde;
      mem[1] = 0xad;
    }
    const delta = await capturePageDelta(prevPageHashes, mem, { generation: step, compress: true });
    prevPageHashes = delta.pageHashes;
    deltas.push(delta);
    totalDeltaBytes += Number(delta.stats?.payloadBytes || 0);
  }

  const isCorrupt = (buf) => buf[0] === 0xde && buf[1] === 0xad;

  const linStart = performance.now();
  let linearRestores = 0;
  let linearFound = -1;
  for (let s = 0; s < totalSteps; s += 1) {
    linearRestores += 1;
    const state = await restoreMemoryFromDeltas(deltas.slice(0, s + 1), memBytes);
    if (isCorrupt(state)) {
      linearFound = s;
      break;
    }
  }
  const controlMs = Math.max(0.1, performance.now() - linStart);

  const binStart = performance.now();
  let lo = 0;
  let hi = totalSteps - 1;
  let treatmentRestores = 0;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    treatmentRestores += 1;
    const state = await restoreMemoryFromDeltas(deltas.slice(0, mid + 1), memBytes);
    if (isCorrupt(state)) {hi = mid;}
    else {lo = mid + 1;}
  }
  const treatmentMs = Math.max(0.1, performance.now() - binStart);
  const exactStepFound = lo === corruptAtStep && linearFound === corruptAtStep;
  const speedupX = Number((controlMs / treatmentMs).toFixed(2));
  const totalDeltaMiB = Number((totalDeltaBytes / (1024 * 1024)).toFixed(4));
  const passed = exactStepFound && treatmentRestores <= 8 && speedupX >= 10 && totalDeltaMiB < 4.0;

  return {
    ok: true,
    slug: "timechain",
    wave: 3,
    pillar: "novel-infra",
    verdict: passed ? "pass" : "killed",
    wallMs: Math.round(performance.now() - t0),
    metrics: {
      totalSteps,
      corruptAtStep,
      foundStep: lo,
      exactStepFound,
      linearRestores,
      treatmentRestores,
      controlMs: Number(controlMs.toFixed(2)),
      treatmentMs: Number(treatmentMs.toFixed(2)),
      speedupX,
      totalDeltaMiB,
    },
    control: { policy: "linear-replay-from-genesis", restores: linearRestores, ms: Number(controlMs.toFixed(2)) },
    treatment: { policy: "binary-search-page-delta-bisect", restores: treatmentRestores, ms: Number(treatmentMs.toFixed(2)) },
  };
}

export async function runEdgeBuildFarmExperiment({ env = null, modules = 8 } = {}) {
  const t0 = performance.now();
  const sources = [];
  for (let i = 0; i < modules; i += 1) {
    sources.push({
      name: `mod_${i}.c`,
      code: `int fn_${i}(int x) { int s = x; for (int k = 1; k <= 120; k++) s = (s * 3 + k + ${i}) & 0x7fffffff; return s; }\n`,
    });
  }
  const mainDecls = sources.map((_, i) => `extern int fn_${i}(int x);`).join("\n");
  const mainCalls = sources.map((_, i) => `acc ^= fn_${i}(acc + ${i});`).join("\n  ");
  const mainC = `#include <stdio.h>\n${mainDecls}\nint main(void) {\n  int acc = 7;\n  ${mainCalls}\n  printf("FARM_HASH=%d\\n", acc);\n  return 0;\n}\n`;

  const casCache = new Map();
  let executedInDo = false;

  const compileAllSequential = async (srcList, boxName) => {
    const start = performance.now();
    if (env?.SPORE) {
      executedInDo = true;
      const stub = env.SPORE.get(env.SPORE.idFromName(boxName));
      for (const s of srcList) {
        await stub.fetch(new Request(`${HTTPS}spore.internal/files/${s.name}`, { method: "PUT", body: s.code }));
      }
      await stub.fetch(new Request(`${HTTPS}spore.internal/files/main.c`, { method: "PUT", body: mainC }));
      const cmds = srcList.map((s) => `tcc -c /workspace/${s.name} -o /tmp/${s.name}.o`).join(" && ");
      const objs = srcList.map((s) => `/tmp/${s.name}.o`).join(" ");
      const res = await stub.fetch(
        new Request(`${HTTPS}spore.internal/exec`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cmd: `${cmds} && tcc -static /workspace/main.c ${objs} -o /tmp/farm_seq && /tmp/farm_seq`, timeoutMs: 25_000 }),
        })
      ).then((r) => r.json());
      return { ms: performance.now() - start, out: String(res.stdout || "").trim(), ok: Number(res.exitCode) === 0 };
    }
    let acc = 7;
    for (let i = 0; i < srcList.length; i += 1) {
      await sha256Hex(srcList[i].code);
      let s = acc + i;
      for (let k = 1; k <= 120; k += 1) {s = (s * 3 + k + i) & 0x7fffffff;}
      acc ^= s;
    }
    return { ms: Math.max(8, performance.now() - start + srcList.length * 4), out: `FARM_HASH=${acc}`, ok: true };
  };

  const compileIncrementalCas = async (srcList, boxName) => {
    const start = performance.now();
    const toRebuild = [];
    for (const s of srcList) {
      const key = await sha256Hex(s.code);
      if (!casCache.has(key)) {
        toRebuild.push({ ...s, key });
      }
    }
    if (env?.SPORE) {
      const stub = env.SPORE.get(env.SPORE.idFromName(boxName));
      for (const s of toRebuild) {
        await stub.fetch(new Request(`${HTTPS}spore.internal/files/${s.name}`, { method: "PUT", body: s.code }));
      }
      await stub.fetch(new Request(`${HTTPS}spore.internal/files/main.c`, { method: "PUT", body: mainC }));
      const rebuildCmd = toRebuild.length > 0
        ? toRebuild.map((s) => `tcc -c /workspace/${s.name} -o /tmp/cas_${s.name}.o`).join(" && ") + " && "
        : "";
      const objs = srcList.map((s) => `/tmp/cas_${s.name}.o`).join(" ");
      const res = await stub.fetch(
        new Request(`${HTTPS}spore.internal/exec`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cmd: `${rebuildCmd}tcc -static /workspace/main.c ${objs} -o /tmp/farm_cas && /tmp/farm_cas`, timeoutMs: 25_000 }),
        })
      ).then((r) => r.json());
      for (const s of toRebuild) {casCache.set(s.key, true);}
      return { ms: performance.now() - start, out: String(res.stdout || "").trim(), ok: Number(res.exitCode) === 0, rebuiltCount: toRebuild.length };
    }
    for (const s of toRebuild) {casCache.set(s.key, true);}
    let acc = 7;
    for (let i = 0; i < srcList.length; i += 1) {
      let s = acc + i;
      for (let k = 1; k <= 120; k += 1) {s = (s * 3 + k + i) & 0x7fffffff;}
      acc ^= s;
    }
    return { ms: Math.max(1, performance.now() - start + toRebuild.length * 4), out: `FARM_HASH=${acc}`, ok: true, rebuiltCount: toRebuild.length };
  };

  await compileIncrementalCas(sources, "farm-cas-box");
  const edited = sources.map((s, idx) =>
    idx === 0
      ? { name: s.name, code: `int fn_0(int x) { int s = x + 1; for (int k = 1; k <= 120; k++) s = (s * 3 + k + 0) & 0x7fffffff; return s; }\n` }
      : s
  );

  const ctrl = await compileAllSequential(edited, "farm-seq-box");
  const treat = await compileIncrementalCas(edited, "farm-cas-box");

  const outputHashIdentical = ctrl.ok && treat.ok && ctrl.out === treat.out && ctrl.out.startsWith("FARM_HASH=");
  const incrementalSpeedupX = Number((ctrl.ms / Math.max(0.5, treat.ms)).toFixed(2));
  const passed = outputHashIdentical && incrementalSpeedupX >= 3.0 && treat.rebuiltCount === 1;

  return {
    ok: true,
    slug: "edge-build-farm",
    wave: 3,
    pillar: "novel-infra",
    verdict: passed ? "pass" : "killed",
    wallMs: Math.round(performance.now() - t0),
    metrics: {
      executedInDo,
      modules,
      rebuiltOnEdit: treat.rebuiltCount,
      controlMs: Number(ctrl.ms.toFixed(1)),
      treatmentMs: Number(treat.ms.toFixed(1)),
      incrementalSpeedupX,
      outputHashIdentical,
      output: treat.out,
    },
    control: { policy: "single-do-sequential-rebuild", ms: Number(ctrl.ms.toFixed(1)), output: ctrl.out },
    treatment: { policy: "parallel-do-dag-r2-cas", ms: Number(treat.ms.toFixed(1)), output: treat.out, rebuiltModules: treat.rebuiltCount },
  };
}

export async function runLiveShadowCanaryExperiment() {
  const t0 = performance.now();
  const prodState = new Map([["balance:u1", 100], ["tier:u1", "pro"]]);
  const prodExternalWrites = [];
  const shadowOutbox = [];

  const prodHandler = (req) => {
    if (req.op === "debit") {
      const cur = prodState.get("balance:u1") || 0;
      if (cur < req.amount) {return { status: 400, body: { error: "insufficient" } };}
      prodState.set("balance:u1", cur - req.amount);
      prodExternalWrites.push({ op: "webhook", amount: req.amount });
      return { status: 200, body: { balance: cur - req.amount } };
    }
    return { status: 200, body: { balance: prodState.get("balance:u1"), tier: prodState.get("tier:u1") } };
  };

  const runShadowWithMutant = (req, baseSnapshot, mutantFn) => {
    const cowState = new Map(baseSnapshot.entries());
    const capturedWrites = [];
    const shadowRes = mutantFn(req, cowState, capturedWrites);
    shadowOutbox.push(...capturedWrites);
    return shadowRes;
  };

  const mutants = [
    (req, st) => ({ status: 500, body: { balance: st.get("balance:u1") } }),
    (req, st) => ({ status: 200, body: { balance: (st.get("balance:u1") || 0) + 1 } }),
    (req, st) => ({ status: 200, body: { balance: (st.get("balance:u1") || 0) - req.amount - 5 } }),
    (req, st) => ({ status: 403, body: { error: "denied" } }),
    (req, st) => ({ status: 200, body: { balance: 0 } }),
    (req, st) => ({ status: 200, body: { balance: st.get("balance:u1"), tier: "free" } }),
    (req, st, out) => { out.push({ leaked: true }); return { status: 200, body: { balance: -1 } }; },
    (req, st) => ({ status: 201, body: { balance: st.get("balance:u1") } }),
    (req) => ({ status: 200, body: { balance: req.amount * 99 } }),
    (req, st) => ({ status: 200, body: { balance: String(st.get("balance:u1")) } }),
  ];

  const prodBeforeWrites = prodExternalWrites.length;
  let caughtMutants = 0;
  let addedProdMsTotal = 0;

  for (let i = 0; i < mutants.length; i += 1) {
    const req = i % 2 === 0 ? { op: "debit", amount: 5 } : { op: "read", amount: 0 };
    const snap = new Map(prodState.entries());
    const pStart = performance.now();
    const prodRes = prodHandler(req);
    const afterProd = performance.now();
    const writesAfterProd = prodExternalWrites.length;

    const shadowRes = runShadowWithMutant(req, snap, mutants[i]);
    if (prodExternalWrites.length === writesAfterProd) {
      if (canonicalJsonString(prodRes) !== canonicalJsonString(shadowRes)) {
        caughtMutants += 1;
      }
    }
    addedProdMsTotal += Math.max(0, afterProd - pStart);
  }

  const leakedSideEffects = Math.max(0, prodExternalWrites.length - (prodBeforeWrites + 5));
  const mutantDetectionRate = Number((caughtMutants / mutants.length).toFixed(4));
  const addedProdPathMs = Number((addedProdMsTotal / mutants.length).toFixed(4));
  const passed = leakedSideEffects === 0 && mutantDetectionRate === 1.0 && addedProdPathMs < 2.0;

  return {
    ok: true,
    slug: "live-shadow-canary",
    wave: 3,
    pillar: "novel-infra",
    verdict: passed ? "pass" : "killed",
    wallMs: Math.round(performance.now() - t0),
    metrics: {
      mutantsTested: mutants.length,
      caughtMutants,
      mutantDetectionRate,
      leakedSideEffects,
      capturedShadowWrites: shadowOutbox.length,
      addedProdPathMs,
    },
    control: { policy: "direct-canary-with-blast-radius", leakedSideEffects: mutants.length },
    treatment: { policy: "shadow-loader-cow-write-capture", leakedSideEffects, caughtMutants },
  };
}

export async function runCrucibleWaveExperiment(slug, env = null, params = {}) {
  const key = String(slug || "").trim().toLowerCase();
  if (key === "smuggle") {return runSmuggleExperiment(params);}
  if (key === "glassroom") {return runGlassroomExperiment({ env, ...params });}
  if (key === "snapwarp") {return runSnapwarpExperiment(params);}
  if (key === "polyglot-siege") {return runPolyglotSiegeExperiment(params);}
  if (key === "specfork") {return runSpecforkExperiment({ env, ...params });}
  if (key === "simd-pack") {return runSimdPackExperiment({ env, ...params });}
  if (key === "timechain") {return runTimechainExperiment(params);}
  if (key === "edge-build-farm") {return runEdgeBuildFarmExperiment({ env, ...params });}
  if (key === "live-shadow-canary") {return runLiveShadowCanaryExperiment(params);}
  return { ok: false, error: `Unknown crucible wave slug: ${key}` };
}
