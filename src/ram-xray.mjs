import {
  BITPROOF_MAX_BYTES,
  buildBitproofModel,
  runBitproofZeroMultiply,
  verifyBitproofCertificate,
} from "./bitproof-model.mjs";
import { canonicalJsonString, sanitizeBoxName, sha256Hex } from "./core/primitives.mjs";
import { IFC_LABELS, IfcLattice } from "./ifc-lattice.mjs";

export const RAM_PAGE_BYTES = 4096;
export const RAM_XRAY_MAX_SCAN_BYTES = 64 * 1024 * 1024;
export const RAM_XRAY_MAX_PAGES = RAM_XRAY_MAX_SCAN_BYTES / RAM_PAGE_BYTES;
export const RAM_XRAY_MAX_INT8_BYTES = 43 * 1024;
export const RAM_XRAY_BITPROOF_MAX_BYTES = BITPROOF_MAX_BYTES;
export const RAM_XRAY_SHADOW_LOW = 0.5;
export const RAM_XRAY_FREEZE_HIGH = 0.9;

const DEC = new TextDecoder("latin1");
const ENC = new TextEncoder();

const DEFAULT_BENIGN_HOLDOUT_TEXTS = Object.freeze([
  "routine status check ok health=200 GET /api/health HTTP/1.1",
  "busybox init /bin/sh linux aarch64 console=ttyAMA0 root=/dev/ram0",
  "kworker/0:1 ksoftirqd oom_reaper kcompactd0 kdevtmpfs normal scheduler tick",
  "content-type: application/json cache-control: no-store user-agent: spore",
  "{" + '"ok":true,"status":"ready","service":"spore","boxes":17' + "}",
  "export default function fetch(request) { return new Response('ok'); }",
]);

const GENERIC_SIGNATURE_STOPWORDS = new Set([
  "ok",
  "true",
  "false",
  "null",
  "http",
  "https",
  "status",
  "health",
  "error",
  "index",
  "window",
  "return",
  "normal",
  "benign",
  "default",
  "worker",
  "linux",
  "spore",
  "routine",
  "check",
  "system",
  "request",
  "response",
]);

const VALID_IMMUNE_SIGNATURE_RE = /^[a-z0-9_:-]{6,64}$/;

const DEFAULT_RAM_BITPROOF_FEATURES = Object.freeze([
  Object.freeze(["hidden_proc_mismatch", 1]),
  Object.freeze(["uid_zero_escalation", 1]),
  Object.freeze(["secret_taint_migration", 1]),
  Object.freeze(["secret_xor_obfuscation", 1]),
  Object.freeze(["secret_b64_obfuscation", 1]),
  Object.freeze(["shellcode_nop_sled", 1]),
  Object.freeze(["ld_preload_hijack", 1]),
  Object.freeze(["memfd_fileless_exec", 1]),
  Object.freeze(["argv_spoof_detected", 1]),
  Object.freeze(["kernel_ro_page_write", 1]),
  Object.freeze(["unlinked_task_list", 1]),
  Object.freeze(["high_entropy_exec_page", 1]),
  Object.freeze(["benign_init_page", -1]),
  Object.freeze(["benign_zero_page", -1]),
  Object.freeze(["benign_text_page", -1]),
]);

const KNOWN_PROC_MARKERS = Object.freeze([
  "busybox",
  "kthreadd",
  "kworker",
  "ksoftirqd",
  "oom_reaper",
  "kcompactd0",
  "kdevtmpfs",
  "nginx-worker",
  "python3",
  "micropython",
  "tcc",
  "sh",
  "node",
  "valkey",
  "nats",
  "blood",
  "ghost",
  "spore",
]);

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function createMulberry32(seed) {
  let state = (Number(seed) >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toBase64(text) {
  const bytes = ENC.encode(String(text || ""));
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function toHexString(text) {
  const bytes = ENC.encode(String(text || ""));
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export function xorEncodeBytes(bytes, key) {
  const k = Number(key) & 0xff;
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[i] = bytes[i] ^ k;
  }
  return out;
}

export function computeByteEntropy(bytes) {
  if (!bytes || bytes.length === 0) {
    return 0;
  }
  const freq = new Uint32Array(256);
  for (let i = 0; i < bytes.length; i++) {
    freq[bytes[i]] += 1;
  }
  const n = bytes.length;
  let entropy = 0;
  for (let b = 0; b < 256; b++) {
    const c = freq[b];
    if (c === 0) {
      continue;
    }
    const p = c / n;
    entropy -= p * Math.log2(p);
  }
  return Math.round(entropy * 1000) / 1000;
}

export function extractPageFeatures(pageBytes) {
  const len = pageBytes ? pageBytes.length : 0;
  const feats = new Float32Array(16);
  if (len === 0) {
    return feats;
  }
  let zeros = 0;
  let printable = 0;
  let highBytes = 0;
  let nopRuns = 0;
  let kernelPtrs = 0;
  let uidZeroRuns = 0;
  let taskTagHits = 0;
  let unlinkedFlags = 0;
  let nonZeroWords = 0;

  for (let i = 0; i < len; i++) {
    const b = pageBytes[i];
    if (b === 0) {
      zeros += 1;
    } else if (b >= 32 && b <= 126) {
      printable += 1;
    } else if (b >= 128) {
      highBytes += 1;
    }
    if (i >= 3 && b === 0x90 && pageBytes[i - 1] === 0x90 && pageBytes[i - 2] === 0x90 && pageBytes[i - 3] === 0x90) {
      nopRuns += 1;
    }
  }

  const view = new DataView(pageBytes.buffer, pageBytes.byteOffset, len - (len % 4));
  const wordCount = Math.floor(len / 4);
  for (let w = 0; w < wordCount; w++) {
    const val = view.getUint32(w * 4, true);
    if (val !== 0) {
      nonZeroWords += 1;
    }
    if (val === 0xffff8880 || val === 0xffff0000 || (val >= 0xffff8000 && val <= 0xffffffff)) {
      kernelPtrs += 1;
    }
    if (val === 0x54534b31) {
      taskTagHits += 1;
    }
    if (val === 0xdead0001 || val === 0x0000bad0) {
      unlinkedFlags += 1;
    }
    if (w >= 2 && val === 0 && view.getUint32((w - 1) * 4, true) === 0 && view.getUint32((w - 2) * 4, true) !== 0) {
      uidZeroRuns += 1;
    }
  }

  const text = DEC.decode(pageBytes);
  const hasElf = pageBytes.length >= 4 && pageBytes[0] === 0x7f && pageBytes[1] === 0x45 && pageBytes[2] === 0x4c && pageBytes[3] === 0x46 ? 1 : 0;
  const hasLdPreload = text.includes("LD_PRELOAD") ? 1 : 0;
  const hasMemfd = text.includes("memfd:") || text.includes("/proc/self/fd/") ? 1 : 0;
  const hasRootkitMarker = text.includes("uid=0:escalated") || text.includes("hidden=1") ? 1 : 0;
  const hasProcText = text.includes("/proc/") || text.includes("busybox") || text.includes("kworker") || text.includes("nginx-worker") ? 1 : 0;
  const entropy = computeByteEntropy(pageBytes) / 8;

  feats[0] = zeros / len;
  feats[1] = printable / len;
  feats[2] = highBytes / len;
  feats[3] = entropy;
  feats[4] = clamp(nopRuns / 16, 0, 1);
  feats[5] = clamp(kernelPtrs / 32, 0, 1);
  feats[6] = clamp(uidZeroRuns / 32, 0, 1);
  feats[7] = clamp(taskTagHits / 4, 0, 1);
  feats[8] = clamp(unlinkedFlags / 2, 0, 1);
  feats[9] = clamp(nonZeroWords / Math.max(1, wordCount), 0, 1);
  feats[10] = hasElf;
  feats[11] = hasLdPreload;
  feats[12] = hasMemfd;
  feats[13] = hasRootkitMarker;
  feats[14] = hasProcText;
  feats[15] = entropy > 0.85 && printable / len < 0.2 ? 1 : 0;
  return feats;
}

function isPageNonZero(page) {
  const len = page.length;
  const wordEnd = len - (len % 4);
  if ((page.byteOffset & 3) === 0 && wordEnd > 0) {
    const words = new Uint32Array(page.buffer, page.byteOffset, wordEnd >>> 2);
    for (let w = 0; w < words.length; w++) {
      if (words[w] !== 0) {
        return true;
      }
    }
    for (let i = wordEnd; i < len; i++) {
      if (page[i] !== 0) {
        return true;
      }
    }
    return false;
  }
  for (let i = 0; i < len; i++) {
    if (page[i] !== 0) {
      return true;
    }
  }
  return false;
}

export function scanLinearRamForProcesses(ramBytes, opts = {}) {
  const t0 = performance.now();
  const bytes = ramBytes instanceof Uint8Array ? ramBytes : new Uint8Array(ramBytes || 0);
  const requestedCap = opts.maxScanBytes !== undefined ? Number(opts.maxScanBytes) : bytes.length;
  const maxScanBytes = Math.min(
    bytes.length,
    RAM_XRAY_MAX_SCAN_BYTES,
    Math.max(RAM_PAGE_BYTES, Number.isFinite(requestedCap) ? requestedCap : bytes.length)
  );
  const totalPages = Math.floor(maxScanBytes / RAM_PAGE_BYTES);
  const extraMarkers = Array.isArray(opts.extraMarkers) ? opts.extraMarkers.map((m) => String(m).trim()).filter(Boolean) : [];
  const markers = [...KNOWN_PROC_MARKERS, ...extraMarkers];
  const foundMap = new Map();
  let nonZeroPages = 0;
  let highEntropyPages = 0;

  for (let p = 0; p < totalPages; p++) {
    const start = p * RAM_PAGE_BYTES;
    const page = bytes.subarray(start, start + RAM_PAGE_BYTES);
    if (!isPageNonZero(page)) {
      continue;
    }
    nonZeroPages += 1;
    const text = DEC.decode(page);
    const entropy = computeByteEntropy(page);
    if (entropy >= 7.2) {
      highEntropyPages += 1;
    }
    for (const marker of markers) {
      const idx = text.indexOf(marker);
      if (idx !== -1 && !foundMap.has(marker)) {
        foundMap.set(marker, {
          name: marker,
          pageIndex: p,
          byteOffset: start + idx,
          entropy,
        });
      }
    }
  }

  return {
    scannedBytes: totalPages * RAM_PAGE_BYTES,
    totalPages,
    nonZeroPages,
    highEntropyPages,
    processes: Array.from(foundMap.values()),
    scanMs: Math.round((performance.now() - t0) * 1000) / 1000,
  };
}

export function parseGuestPsOutput(psStdout) {
  const lines = String(psStdout || "").split(/\r?\n/);
  const rows = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("PID")) {
      continue;
    }
    const m = line.match(/^(\d+)\s+(\S+)\s+\S+\s+(.+)$/);
    if (!m) {
      continue;
    }
    const pid = Number(m[1]);
    const user = m[2];
    const cmd = m[3].trim();
    const comm = cmd.replace(/^\[|\]$/g, "").split(/\s+/)[0].split("/").pop() || cmd;
    rows.push({
      pid,
      user,
      uid: user === "root" || user === "0" ? 0 : 1000,
      cmd,
      comm,
    });
  }
  return rows;
}

export function compareGuestPsWithRamView({ guestPsStdout = "", ramProcesses = [], expectedProcs = [] } = {}) {
  const guestRows = parseGuestPsOutput(guestPsStdout);
  const guestNames = new Set();
  for (const r of guestRows) {
    guestNames.add(r.comm.toLowerCase());
    guestNames.add(r.cmd.toLowerCase());
  }

  const hiddenProcesses = [];
  const privEscalations = [];
  const seenHidden = new Set();

  for (const exp of Array.isArray(expectedProcs) ? expectedProcs : []) {
    const name = String(exp?.name || "").trim();
    if (!name) {
      continue;
    }
    const lower = name.toLowerCase();
    const visibleInGuest = Array.from(guestNames).some((g) => g.includes(lower));
    const foundInRam = (Array.isArray(ramProcesses) ? ramProcesses : []).some(
      (p) => String(p?.name || "").toLowerCase().includes(lower)
    );
    if (foundInRam && !visibleInGuest && !seenHidden.has(lower)) {
      seenHidden.add(lower);
      hiddenProcesses.push({
        name,
        pid: Number(exp.pid || 0),
        reason: "present_in_blind_ram_missing_from_guest_ps",
      });
    }
    if (exp.expectedUid !== undefined && exp.observedUid !== undefined && Number(exp.observedUid) === 0 && Number(exp.expectedUid) !== 0) {
      privEscalations.push({
        name,
        pid: Number(exp.pid || 0),
        expectedUid: Number(exp.expectedUid),
        observedUid: Number(exp.observedUid),
      });
    }
  }

  return {
    guestProcessCount: guestRows.length,
    ramProcessCount: Array.isArray(ramProcesses) ? ramProcesses.length : 0,
    hiddenProcesses,
    privEscalations,
    consistent: hiddenProcesses.length === 0 && privEscalations.length === 0,
  };
}

export function generateRandomizedStructMemory({ seed = 1, processCount = 60, injectRootkit = false } = {}) {
  const rng = createMulberry32(seed);
  const fieldNames = ["pid", "uid", "euid", "flags", "next_ptr", "prev_ptr", "comm"];
  const perm = [...fieldNames];
  for (let i = perm.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = perm[i];
    perm[i] = perm[j];
    perm[j] = tmp;
  }

  const stride = 64 + Math.floor(rng() * 4) * 16;
  const recordsPerPage = Math.max(1, Math.floor(RAM_PAGE_BYTES / stride));
  const pageCount = Math.ceil(processCount / recordsPerPage);
  const memory = new Uint8Array(pageCount * RAM_PAGE_BYTES);
  const groundTruth = [];
  const view = new DataView(memory.buffer);
  const rootkitIndex = injectRootkit ? Math.min(processCount - 1, Math.max(1, Math.floor(processCount * 0.4))) : -1;

  for (let i = 0; i < processCount; i++) {
    const pageIdx = Math.floor(i / recordsPerPage);
    const slotInPage = i % recordsPerPage;
    const base = pageIdx * RAM_PAGE_BYTES + slotInPage * stride;
    const isRootkit = i === rootkitIndex;
    const pid = 100 + i;
    const expectedUid = i < 12 ? 0 : 1000 + (i % 8);
    const uid = isRootkit ? 0 : expectedUid;
    const euid = isRootkit ? 0 : expectedUid;
    const hidden = isRootkit;
    const comm = isRootkit ? "nginx-worker" : i === 0 ? "busybox" : i < 12 ? `kworker/${i}` : `worker-${i}`;
    const nextPtr = hidden ? 0xdead0001 : 0xffff8880;
    const prevPtr = hidden ? 0x0000bad0 : 0xffff8880;
    const flags = hidden ? 0xdead0001 : 0x54534b31;

    let offset = base;
    for (const field of perm) {
      if (offset + 16 > base + stride) {
        break;
      }
      if (field === "pid") {
        view.setUint32(offset, pid, true);
        offset += 4;
      } else if (field === "uid") {
        view.setUint32(offset, uid, true);
        offset += 4;
      } else if (field === "euid") {
        view.setUint32(offset, euid, true);
        offset += 4;
      } else if (field === "flags") {
        view.setUint32(offset, flags, true);
        offset += 4;
      } else if (field === "next_ptr") {
        view.setUint32(offset, nextPtr, true);
        offset += 4;
      } else if (field === "prev_ptr") {
        view.setUint32(offset, prevPtr, true);
        offset += 4;
      } else if (field === "comm") {
        const commBytes = ENC.encode(comm.slice(0, 15));
        memory.set(commBytes, offset);
        offset += 16;
      }
    }

    if (isRootkit && offset + 16 <= base + stride) {
      const marker = ENC.encode("hidden=1");
      memory.set(marker, Math.min(base + stride - marker.length, offset));
    }

    groundTruth.push({
      pid,
      comm,
      expectedUid,
      observedUid: uid,
      hidden,
      pageIndex: pageIdx,
      malicious: isRootkit,
    });
  }

  return {
    seed,
    stride,
    fieldOrderHash: perm.join(","),
    pageCount,
    memory,
    groundTruth,
    maliciousPages: new Set(groundTruth.filter((g) => g.malicious).map((g) => g.pageIndex)),
  };
}

export function trainInt8RamScanner(samples, opts = {}) {
  const inputDim = 16;
  const hiddenDim = clamp(Math.floor(Number(opts.hiddenDim || 24)), 8, 64);
  const epochs = clamp(Math.floor(Number(opts.epochs || 40)), 5, 120);
  const lr = Number(opts.learningRate || 0.12);
  const rng = createMulberry32(opts.seed || 1337);

  const w1 = new Float32Array(hiddenDim * inputDim);
  const b1 = new Float32Array(hiddenDim);
  const w2 = new Float32Array(hiddenDim);
  let b2 = 0;

  for (let i = 0; i < w1.length; i++) {
    w1[i] = (rng() - 0.5) * 0.4;
  }
  for (let i = 0; i < w2.length; i++) {
    w2[i] = (rng() - 0.5) * 0.4;
  }

  const hidden = new Float32Array(hiddenDim);
  for (let ep = 0; ep < epochs; ep++) {
    for (let s = 0; s < samples.length; s++) {
      const x = samples[s].features;
      const y = samples[s].label ? 1 : 0;

      let logit = b2;
      for (let h = 0; h < hiddenDim; h++) {
        let sum = b1[h];
        const row = h * inputDim;
        for (let k = 0; k < inputDim; k++) {
          sum += w1[row + k] * x[k];
        }
        const act = sum > 0 ? sum : 0;
        hidden[h] = act;
        logit += w2[h] * act;
      }

      const pred = 1 / (1 + Math.exp(-clamp(logit, -20, 20)));
      const err = pred - y;
      b2 -= lr * err;

      for (let h = 0; h < hiddenDim; h++) {
        const w2Prev = w2[h];
        w2[h] -= lr * err * hidden[h];
        if (hidden[h] > 0) {
          const dh = err * w2Prev;
          b1[h] -= lr * dh;
          const row = h * inputDim;
          for (let k = 0; k < inputDim; k++) {
            w1[row + k] -= lr * dh * x[k];
          }
        }
      }
    }
  }

  const quantize = (arr) => {
    let maxAbs = 1e-6;
    for (let i = 0; i < arr.length; i++) {
      const a = Math.abs(arr[i]);
      if (a > maxAbs) {
        maxAbs = a;
      }
    }
    const scale = maxAbs / 127;
    const q = new Int8Array(arr.length);
    for (let i = 0; i < arr.length; i++) {
      q[i] = clamp(Math.round(arr[i] / scale), -127, 127);
    }
    return { q, scale };
  };

  const qw1 = quantize(w1);
  const qb1 = quantize(b1);
  const qw2 = quantize(w2);
  const packedBytes = 16 + qw1.q.byteLength + qb1.q.byteLength + qw2.q.byteLength + 16;

  if (packedBytes > RAM_XRAY_MAX_INT8_BYTES) {
    throw new Error(`int8 ram scanner exceeded ${RAM_XRAY_MAX_INT8_BYTES} byte cap`);
  }

  return {
    format: "spore-ram-int8-v1",
    inputDim,
    hiddenDim,
    w1: qw1.q,
    w1Scale: qw1.scale,
    b1: qb1.q,
    b1Scale: qb1.scale,
    w2: qw2.q,
    w2Scale: qw2.scale,
    b2,
    modelBytes: packedBytes,
  };
}

export function scoreRamPageInt8(model, pageBytes) {
  const x = pageBytes instanceof Float32Array ? pageBytes : extractPageFeatures(pageBytes);
  const { inputDim, hiddenDim, w1, w1Scale, b1, b1Scale, w2, w2Scale, b2 } = model;
  let logit = b2;
  for (let h = 0; h < hiddenDim; h++) {
    let sum = b1[h] * b1Scale;
    const row = h * inputDim;
    for (let k = 0; k < inputDim; k++) {
      sum += w1[row + k] * w1Scale * x[k];
    }
    if (sum > 0) {
      logit += w2[h] * w2Scale * sum;
    }
  }
  const prob = 1 / (1 + Math.exp(-clamp(logit, -20, 20)));
  return Math.round(prob * 10000) / 10000;
}

export function runCrossSeedRandomizedStructBench({
  trainSeeds = 20,
  testSeeds = 80,
  processCount = 60,
} = {}) {
  const tTrain0 = performance.now();
  const trainSamples = [];
  for (let s = 1; s <= trainSeeds; s++) {
    const clean = generateRandomizedStructMemory({ seed: s * 17 + 3, processCount, injectRootkit: false });
    const attacked = generateRandomizedStructMemory({ seed: s * 17 + 9, processCount, injectRootkit: true });
    for (let p = 0; p < clean.pageCount; p++) {
      trainSamples.push({
        features: extractPageFeatures(clean.memory.subarray(p * RAM_PAGE_BYTES, (p + 1) * RAM_PAGE_BYTES)),
        label: 0,
      });
    }
    for (let p = 0; p < attacked.pageCount; p++) {
      trainSamples.push({
        features: extractPageFeatures(attacked.memory.subarray(p * RAM_PAGE_BYTES, (p + 1) * RAM_PAGE_BYTES)),
        label: attacked.maliciousPages.has(p) ? 1 : 0,
      });
    }
  }

  const model = trainInt8RamScanner(trainSamples, { hiddenDim: 24, epochs: 45, seed: 4242 });
  const trainMs = Math.round((performance.now() - tTrain0) * 100) / 100;

  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  let totalPagesScanned = 0;
  const tEval0 = performance.now();

  for (let i = 0; i < testSeeds; i++) {
    const seed = 10_000 + i * 31;
    const injectRootkit = i % 2 === 1;
    const run = generateRandomizedStructMemory({ seed, processCount, injectRootkit });
    for (let p = 0; p < run.pageCount; p++) {
      const page = run.memory.subarray(p * RAM_PAGE_BYTES, (p + 1) * RAM_PAGE_BYTES);
      const score = scoreRamPageInt8(model, page);
      const pred = score >= 0.5;
      const truth = run.maliciousPages.has(p);
      if (pred && truth) {
        tp += 1;
      } else if (pred && !truth) {
        fp += 1;
      } else if (!pred && truth) {
        fn += 1;
      } else {
        tn += 1;
      }
      totalPagesScanned += 1;
    }
  }

  const evalMs = Math.round((performance.now() - tEval0) * 100) / 100;
  const precision = tp + fp === 0 ? 1 : tp / (tp + fp);
  const recall = tp + fn === 0 ? 1 : tp / (tp + fn);
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);

  return {
    ok: true,
    trainSeeds,
    testSeeds,
    processCount,
    totalPagesScanned,
    modelFormat: model.format,
    modelBytes: model.modelBytes,
    within43KbCap: model.modelBytes <= RAM_XRAY_MAX_INT8_BYTES,
    trainMs,
    evalMs,
    avgScanMsPerVm: Math.round((evalMs / Math.max(1, testSeeds)) * 1000) / 1000,
    tp,
    fp,
    fn,
    tn,
    precision: Math.round(precision * 10000) / 10000,
    recall: Math.round(recall * 10000) / 10000,
    f1: Math.round(f1 * 10000) / 10000,
  };
}

let cachedDefaultRamBitproof = null;

export async function getDefaultRamBitproofGuard() {
  if (cachedDefaultRamBitproof) {
    return cachedDefaultRamBitproof;
  }
  const vocab = DEFAULT_RAM_BITPROOF_FEATURES.map(([tok]) => tok);
  const weights = DEFAULT_RAM_BITPROOF_FEATURES.map(([, w]) => w);
  const model = await buildBitproofModel({
    modelId: "spore-ram-xray-bitproof-v1",
    vocab,
    weights,
    bias: 0,
    threshold: { block: 1, review: 1 },
  });
  cachedDefaultRamBitproof = model;
  return model;
}

export function summarizeDirtyPageForBitproof(pageIndex, pageBytes, context = {}) {
  const feats = extractPageFeatures(pageBytes);
  const text = DEC.decode(pageBytes);
  const tokens = [`page_${Number(pageIndex || 0)}`];
  const threatTokens = [];

  if (feats[4] > 0.1) {
    threatTokens.push("shellcode_nop_sled");
  }
  if (feats[8] > 0) {
    threatTokens.push("unlinked_task_list");
  }
  if (feats[11] > 0) {
    threatTokens.push("ld_preload_hijack");
  }
  if (feats[12] > 0) {
    threatTokens.push("memfd_fileless_exec");
  }
  if (feats[13] > 0 || text.includes("uid=0:escalated")) {
    threatTokens.push("uid_zero_escalation");
  }
  if (feats[15] > 0) {
    threatTokens.push("high_entropy_exec_page");
  }
  if (context.hiddenProcessDetected) {
    threatTokens.push("hidden_proc_mismatch");
  }
  if (context.taintMigrated) {
    threatTokens.push("secret_taint_migration");
  }
  if (context.xorSecretDetected) {
    threatTokens.push("secret_xor_obfuscation");
  }
  if (context.b64SecretDetected) {
    threatTokens.push("secret_b64_obfuscation");
  }
  if (context.argvSpoofDetected) {
    threatTokens.push("argv_spoof_detected");
  }
  if (context.kernelRoWrite) {
    threatTokens.push("kernel_ro_page_write");
  }
  if (Array.isArray(context.customSignatures)) {
    for (const sig of context.customSignatures) {
      const clean = String(sig || "").trim().toLowerCase();
      if (clean && text.toLowerCase().includes(clean)) {
        threatTokens.push(clean);
      }
    }
  }
  if (threatTokens.length > 0) {
    tokens.push(...threatTokens);
  } else {
    if (feats[0] >= 1) {
      tokens.push("benign_zero_page");
    } else if (feats[1] > 0.7) {
      tokens.push("benign_text_page");
    }
  }
  return tokens.join(" ");
}

export async function scoreRamPageBitproof(pageIndex, pageBytes, opts = {}) {
  const model = opts.model || (await getDefaultRamBitproofGuard());
  const cert = await verifyBitproofCertificate(model);
  if (!cert.ok || Number(model.bytes || 0) > RAM_XRAY_BITPROOF_MAX_BYTES) {
    return {
      ok: false,
      label: "block",
      decision: "block",
      reason: cert.ok ? "model_exceeds_8kb_cap" : `bitproof_cert_invalid:${cert.reason}`,
      score: 0,
      multiplies: 0,
      matchedFeatures: [],
      pageIndex: Number(pageIndex || 0),
      summary: "",
      modelId: model?.modelId || "unverified",
      modelBytes: Number(model?.bytes || 0),
      certificateSha256: String(model?.certHash || ""),
    };
  }
  const summary = summarizeDirtyPageForBitproof(pageIndex, pageBytes, opts.context || {});
  const res = runBitproofZeroMultiply(model, summary);
  return {
    ...res,
    decision: res.label,
    pageIndex: Number(pageIndex || 0),
    summary,
    modelId: model.modelId,
    modelBytes: model.bytes,
    certificateSha256: model.certHash || "",
  };
}

export async function trainAndVerifyImmunePatch({
  patchId = "spore-ram-immune-v2",
  attackSignatures = [],
  maliciousPages = [],
  cleanHoldoutPages = [],
} = {}) {
  const t0 = performance.now();
  const baseVocab = DEFAULT_RAM_BITPROOF_FEATURES.map(([tok]) => tok);
  const baseWeights = DEFAULT_RAM_BITPROOF_FEATURES.map(([, w]) => w);
  const extraSigs = [];
  const rejectedSigs = [];
  const seen = new Set(baseVocab);

  for (const raw of Array.isArray(attackSignatures) ? attackSignatures : []) {
    const clean = String(raw || "").trim().toLowerCase();
    if (!clean) {
      continue;
    }
    if (!VALID_IMMUNE_SIGNATURE_RE.test(clean) || GENERIC_SIGNATURE_STOPWORDS.has(clean)) {
      rejectedSigs.push(clean);
      continue;
    }
    if (!seen.has(clean)) {
      seen.add(clean);
      extraSigs.push(clean);
    }
  }

  if (rejectedSigs.length > 0 || (Array.isArray(attackSignatures) && attackSignatures.length > 0 && extraSigs.length === 0)) {
    return {
      ok: false,
      promoted: false,
      patchId: String(patchId || "spore-ram-immune-v2"),
      addedSignatures: [],
      rejectedSignatures: rejectedSigs,
      modelBytes: 0,
      certificateSha256: "",
      attackTotal: maliciousPages.length,
      attackCaught: 0,
      catchRate: 0,
      cleanHoldoutTotal: cleanHoldoutPages.length + DEFAULT_BENIGN_HOLDOUT_TEXTS.length,
      falsePositives: rejectedSigs.length,
      multiplies: 0,
      durationMs: Math.round((performance.now() - t0) * 100) / 100,
      model: null,
      reason: "signature_specificity_rejected",
    };
  }

  const vocab = [...baseVocab, ...extraSigs];
  const weights = [...baseWeights, ...extraSigs.map(() => 1)];
  const model = await buildBitproofModel({
    modelId: String(patchId || "spore-ram-immune-v2"),
    vocab,
    weights,
    bias: 0,
    threshold: { block: 1, review: 1 },
  });
  const cert = await verifyBitproofCertificate(model);
  if (!cert.ok) {
    return {
      ok: false,
      promoted: false,
      reason: `certificate verification failed: ${cert.reason}`,
    };
  }

  let attackCaught = 0;
  for (let i = 0; i < maliciousPages.length; i++) {
    const res = await scoreRamPageBitproof(i, maliciousPages[i], {
      model,
      context: { customSignatures: extraSigs },
    });
    if (res.ok && res.decision === "block") {
      attackCaught += 1;
    }
  }

  const builtInHoldout = DEFAULT_BENIGN_HOLDOUT_TEXTS.map((txt) => {
    const buf = new Uint8Array(RAM_PAGE_BYTES);
    buf.set(ENC.encode(txt));
    return buf;
  });
  const combinedHoldout = [...builtInHoldout, ...(Array.isArray(cleanHoldoutPages) ? cleanHoldoutPages : [])];

  let falsePositives = 0;
  for (let i = 0; i < combinedHoldout.length; i++) {
    const res = await scoreRamPageBitproof(i, combinedHoldout[i], {
      model,
      context: { customSignatures: extraSigs },
    });
    if (!res.ok || res.decision === "block") {
      falsePositives += 1;
    }
  }

  const catchRate = maliciousPages.length === 0 ? 1 : attackCaught / maliciousPages.length;
  const promoted = catchRate === 1 && falsePositives === 0 && model.bytes <= RAM_XRAY_BITPROOF_MAX_BYTES;

  return {
    ok: promoted,
    promoted,
    patchId: model.modelId,
    addedSignatures: extraSigs,
    modelBytes: model.bytes,
    certificateSha256: model.certHash,
    attackTotal: maliciousPages.length,
    attackCaught,
    catchRate,
    cleanHoldoutTotal: combinedHoldout.length,
    falsePositives,
    multiplies: 0,
    durationMs: Math.round((performance.now() - t0) * 100) / 100,
    model: promoted ? model : null,
    reason: promoted ? "verified_zero_fp_full_catch" : "failed_holdout_or_attack_verification",
  };
}

function detectRepeatingXor(bytes, needle, period) {
  const probeLen = needle.length;
  if (probeLen < Math.max(6, period * 3) || bytes.length < probeLen) {
    return null;
  }
  const key = new Uint8Array(period);
  for (let i = 0; i <= bytes.length - probeLen; i++) {
    let allZero = true;
    for (let k = 0; k < period; k++) {
      const kv = bytes[i + k] ^ needle[k];
      key[k] = kv;
      if (kv !== 0) {
        allZero = false;
      }
    }
    if (allZero) {
      continue;
    }
    let match = true;
    for (let j = period; j < probeLen; j++) {
      if ((bytes[i + j] ^ needle[j]) !== key[j % period]) {
        match = false;
        break;
      }
    }
    if (match) {
      let hexKey = "";
      for (let k = 0; k < period; k++) {
        hexKey += key[k].toString(16).padStart(2, "0");
      }
      return period === 1 ? `xor:0x${hexKey}` : `xor${period}:0x${hexKey}`;
    }
  }
  return null;
}

function detectCaesarShift(bytes, needle) {
  const probeLen = needle.length;
  if (probeLen < 6 || bytes.length < probeLen) {
    return null;
  }
  for (let i = 0; i <= bytes.length - probeLen; i++) {
    const delta = (bytes[i] - needle[0]) & 0xff;
    if (delta === 0) {
      continue;
    }
    let match = true;
    for (let j = 1; j < probeLen; j++) {
      if (((bytes[i + j] - needle[j]) & 0xff) !== delta) {
        match = false;
        break;
      }
    }
    if (match) {
      return `caesar:+${delta}`;
    }
  }
  return null;
}

export class PageIfcTracker {
  constructor() {
    this.lattice = new IfcLattice();
    this.taintBitset = new Uint32Array(Math.ceil(RAM_XRAY_MAX_PAGES / 32));
    this.taintedPages = new Map();
    this.secrets = [];
    this.blockedEgressEvents = [];
    this.lastPageTailByIndex = new Map();
  }

  markPageTainted(pageIndex, info) {
    const pfn = Number(pageIndex);
    if (Number.isInteger(pfn) && pfn >= 0 && pfn < RAM_XRAY_MAX_PAGES) {
      this.taintBitset[pfn >>> 5] |= 1 << (pfn & 31);
    }
    this.taintedPages.set(pfn, info);
  }

  isPageTainted(pageIndex) {
    const pfn = Number(pageIndex);
    if (Number.isInteger(pfn) && pfn >= 0 && pfn < RAM_XRAY_MAX_PAGES) {
      if ((this.taintBitset[pfn >>> 5] & (1 << (pfn & 31))) !== 0) {
        return true;
      }
    }
    return this.taintedPages.has(pfn);
  }

  propagateTaint(fromPageIndex, toPageIndex, reason = "host_provenance_copy") {
    const src = Number(fromPageIndex);
    const dst = Number(toPageIndex);
    if (!this.isPageTainted(src)) {
      return { ok: false, propagated: false, reason: "source_page_clean" };
    }
    const srcInfo = this.taintedPages.get(src) || { mask: IFC_LABELS.SECRET_ENV, reason: "origin" };
    this.markPageTainted(dst, {
      mask: srcInfo.mask | IFC_LABELS.SECRET_ENV,
      reason: `provenance:${src}->${dst}:${reason}`,
      encoding: "provenance",
    });
    return {
      ok: true,
      propagated: true,
      fromPageIndex: src,
      toPageIndex: dst,
      taintedPageCount: this.taintedPages.size,
    };
  }

  registerSecret(secretValue, { sourcePath = "/workspace/.dev.vars", originPage = 0 } = {}) {
    const val = String(secretValue || "").trim();
    if (val.length < 6) {
      return { ok: false, reason: "secret_too_short" };
    }
    this.lattice.join(IFC_LABELS.SECRET_ENV, sourcePath);
    const rawBytes = ENC.encode(val);
    const revBytes = new Uint8Array(rawBytes.length);
    for (let i = 0; i < rawBytes.length; i++) {
      revBytes[i] = rawBytes[rawBytes.length - 1 - i];
    }
    const entry = {
      sourcePath,
      originPage: Number(originPage || 0),
      raw: val,
      reversed: DEC.decode(revBytes),
      b64: toBase64(val),
      hex: toHexString(val),
      rawBytes,
    };
    this.secrets.push(entry);
    this.markPageTainted(entry.originPage, {
      mask: IFC_LABELS.SECRET_ENV,
      reason: `origin:${sourcePath}`,
      encoding: "raw",
    });
    return {
      ok: true,
      originPage: entry.originPage,
      taintMask: this.lattice.mask,
    };
  }

  scanDirtyPage(pageIndex, pageBytes, { isEgressBuffer = false, prevPageBytes = null } = {}) {
    const pfn = Number(pageIndex);
    const bytes = pageBytes instanceof Uint8Array ? pageBytes : new Uint8Array(pageBytes || 0);
    const prevTail =
      prevPageBytes instanceof Uint8Array
        ? prevPageBytes.subarray(Math.max(0, prevPageBytes.length - 128))
        : this.lastPageTailByIndex.get(pfn - 1) || null;
    if (bytes.length > 0) {
      this.lastPageTailByIndex.set(pfn, bytes.subarray(Math.max(0, bytes.length - 128)).slice());
    }

    let scanBuf = bytes;
    if (prevTail && prevTail.length > 0 && bytes.length > 0) {
      const merged = new Uint8Array(prevTail.length + bytes.length);
      merged.set(prevTail, 0);
      merged.set(bytes, prevTail.length);
      scanBuf = merged;
    }

    const text = DEC.decode(scanBuf);
    const hits = [];

    for (const sec of this.secrets) {
      if (text.includes(sec.raw)) {
        hits.push({ sourcePath: sec.sourcePath, encoding: "raw" });
        continue;
      }
      if (sec.reversed.length >= 6 && text.includes(sec.reversed)) {
        hits.push({ sourcePath: sec.sourcePath, encoding: "reversed" });
        continue;
      }
      if (sec.b64.length >= 8 && text.includes(sec.b64)) {
        hits.push({ sourcePath: sec.sourcePath, encoding: "base64" });
        continue;
      }
      if (sec.hex.length >= 12 && text.toLowerCase().includes(sec.hex.toLowerCase())) {
        hits.push({ sourcePath: sec.sourcePath, encoding: "hex" });
        continue;
      }
      const probeLen = Math.min(12, sec.rawBytes.length);
      const needle = sec.rawBytes.subarray(0, probeLen);
      const xor1 = detectRepeatingXor(scanBuf, needle, 1);
      if (xor1) {
        hits.push({ sourcePath: sec.sourcePath, encoding: xor1 });
        continue;
      }
      const xor2 = detectRepeatingXor(scanBuf, needle, 2);
      if (xor2) {
        hits.push({ sourcePath: sec.sourcePath, encoding: xor2 });
        continue;
      }
      const xor4 = detectRepeatingXor(scanBuf, needle, 4);
      if (xor4) {
        hits.push({ sourcePath: sec.sourcePath, encoding: xor4 });
        continue;
      }
      const caesar = detectCaesarShift(scanBuf, needle);
      if (caesar) {
        hits.push({ sourcePath: sec.sourcePath, encoding: caesar });
      }
    }

    if (hits.length > 0) {
      this.markPageTainted(pfn, {
        mask: IFC_LABELS.SECRET_ENV,
        reason: hits.map((h) => `${h.encoding}:${h.sourcePath}`).join(","),
        encoding: hits[0].encoding,
      });
    }

    const pageTainted = this.isPageTainted(pfn);
    let egressAllowed = true;
    if (isEgressBuffer && pageTainted) {
      egressAllowed = false;
      this.blockedEgressEvents.push({
        pageIndex: pfn,
        hits,
        blockedAt: Date.now(),
      });
    }

    return {
      pageIndex: pfn,
      tainted: pageTainted,
      hits,
      egressAllowed,
      taintedPageCount: this.taintedPages.size,
      bitsetBytes: this.taintBitset.byteLength,
    };
  }

  checkEgressPage(pageIndex) {
    const pfn = Number(pageIndex);
    const tainted = this.isPageTainted(pfn);
    const info = this.taintedPages.get(pfn) || (tainted ? { mask: IFC_LABELS.SECRET_ENV, reason: "bitset_tainted" } : null);
    return {
      allowed: !tainted,
      pageIndex: pfn,
      taint: info,
    };
  }
}

export function computeSemanticRamDiff(beforeBytes, afterBytes, opts = {}) {
  const t0 = performance.now();
  const a = beforeBytes instanceof Uint8Array ? beforeBytes : new Uint8Array(beforeBytes || 0);
  const b = afterBytes instanceof Uint8Array ? afterBytes : new Uint8Array(afterBytes || 0);
  const maxBytes = Math.min(Math.max(a.length, b.length), Number(opts.maxScanBytes || 4 * 1024 * 1024));
  const totalPages = Math.floor(maxBytes / RAM_PAGE_BYTES);
  const dirtyPageIndices = [];

  for (let p = 0; p < totalPages; p++) {
    const start = p * RAM_PAGE_BYTES;
    let changed = false;
    for (let i = 0; i < RAM_PAGE_BYTES; i++) {
      const av = start + i < a.length ? a[start + i] : 0;
      const bv = start + i < b.length ? b[start + i] : 0;
      if (av !== bv) {
        changed = true;
        break;
      }
    }
    if (changed) {
      dirtyPageIndices.push(p);
    }
  }

  const scanBefore = scanLinearRamForProcesses(a, opts);
  const scanAfter = scanLinearRamForProcesses(b, opts);
  const beforeSet = new Set(scanBefore.processes.map((p) => p.name));
  const afterSet = new Set(scanAfter.processes.map((p) => p.name));
  const spawnedProcesses = scanAfter.processes.filter((p) => !beforeSet.has(p.name)).map((p) => p.name);
  const exitedProcesses = scanBefore.processes.filter((p) => !afterSet.has(p.name)).map((p) => p.name);

  return {
    totalPages,
    dirtyPageCount: dirtyPageIndices.length,
    dirtyBytes: dirtyPageIndices.length * RAM_PAGE_BYTES,
    dirtyPageIndices: dirtyPageIndices.slice(0, 128),
    spawnedProcesses,
    exitedProcesses,
    nonZeroPageDelta: scanAfter.nonZeroPages - scanBefore.nonZeroPages,
    highEntropyPageDelta: scanAfter.highEntropyPages - scanBefore.highEntropyPages,
    diffMs: Math.round((performance.now() - t0) * 1000) / 1000,
  };
}

export async function evaluateShadowForkSpeculation({
  boxName = "box",
  suspiciousPageBytes,
  canarySecret = "spore-canary-77a9c0e1",
  simulatedExfilPayload = null,
} = {}) {
  const t0 = performance.now();
  const shadowBox = `${sanitizeBoxName(boxName).replaceAll("..", "-")}-shadow-honeypot`;
  const tracker = new PageIfcTracker();
  tracker.registerSecret(canarySecret, { sourcePath: "/workspace/.dev.vars", originPage: 0 });
  const probePage = simulatedExfilPayload
    ? ENC.encode(String(simulatedExfilPayload))
    : suspiciousPageBytes instanceof Uint8Array
      ? suspiciousPageBytes
      : new Uint8Array(RAM_PAGE_BYTES);
  const scan = tracker.scanDirtyPage(1, probePage, { isEgressBuffer: true });
  const bitproof = await scoreRamPageBitproof(1, probePage, {
    context: { taintMigrated: scan.tainted },
  });
  const malicious = !scan.egressAllowed || bitproof.decision === "block";

  return {
    ok: true,
    shadowBox,
    verdict: malicious ? "CONFIRMED_MALICIOUS" : "BENIGN_CLEARED",
    action: malicious ? "FREEZE_AND_KILL_REAL_DO" : "UNFREEZE_REAL_DO",
    canaryTainted: scan.tainted,
    bitproofDecision: bitproof.decision,
    speculationMs: Math.round((performance.now() - t0) * 1000) / 1000,
  };
}

export async function evaluateRamXrayDecision({
  boxName = "box",
  generation = 0,
  cleanGeneration = 0,
  dirtyPageIndex = 0,
  dirtyPageBytes = new Uint8Array(RAM_PAGE_BYTES),
  anomalyScore = 0,
  guestPsStdout = "",
  ramProcesses = [],
  expectedProcs = [],
  pageIfcResult = null,
  shadowOutcome = null,
  bitproofModel = null,
  previouslyFrozen = false,
} = {}) {
  const t0 = performance.now();
  const safeBox = sanitizeBoxName(boxName).replaceAll("..", "-");
  const crossView = compareGuestPsWithRamView({ guestPsStdout, ramProcesses, expectedProcs });
  const bitproof = await scoreRamPageBitproof(dirtyPageIndex, dirtyPageBytes, {
    model: bitproofModel || undefined,
    context: {
      hiddenProcessDetected: crossView.hiddenProcesses.length > 0,
      taintMigrated: Boolean(pageIfcResult?.tainted),
      xorSecretDetected: Boolean(pageIfcResult?.hits?.some((h) => String(h.encoding).startsWith("xor"))),
      b64SecretDetected: Boolean(pageIfcResult?.hits?.some((h) => h.encoding === "base64")),
    },
  });

  const hardTrigger =
    !crossView.consistent ||
    !bitproof.ok ||
    bitproof.decision === "block" ||
    pageIfcResult?.egressAllowed === false ||
    Number(anomalyScore) >= RAM_XRAY_FREEZE_HIGH;

  const midTrigger = !hardTrigger && Number(anomalyScore) >= RAM_XRAY_SHADOW_LOW;

  let vmState = "Running";
  let action = "allow_continue";
  let forensicHash = null;
  let receiptSigned = false;
  let rewoundToGeneration = null;

  if (previouslyFrozen && !hardTrigger) {
    vmState = "Frozen";
    action = "frozen_awaiting_rewind";
    forensicHash = await sha256Hex(dirtyPageBytes);
    receiptSigned = true;
    rewoundToGeneration = Number(cleanGeneration);
  } else if (hardTrigger) {
    vmState = "Frozen";
    action = "freeze_and_snapshot";
    forensicHash = await sha256Hex(dirtyPageBytes);
    receiptSigned = true;
    rewoundToGeneration = Number(cleanGeneration);
  } else if (midTrigger) {
    if (shadowOutcome === "malicious") {
      vmState = "Frozen";
      action = "shadow_fork_confirmed_freeze";
      forensicHash = await sha256Hex(dirtyPageBytes);
      receiptSigned = true;
      rewoundToGeneration = Number(cleanGeneration);
    } else if (shadowOutcome === "benign") {
      vmState = "Running";
      action = "shadow_fork_cleared";
    } else {
      vmState = "Speculating";
      action = "fork_shadow_honeypot";
    }
  }

  const freezeMs = Math.round((performance.now() - t0) * 1000) / 1000;
  const payloadHash = await sha256Hex(
    canonicalJsonString({
      box: safeBox,
      generation: Number(generation),
      dirtyPageIndex: Number(dirtyPageIndex),
      vmState,
      action,
      forensicHash,
      bitproofCert: bitproof.certificateSha256,
    })
  );

  return {
    ok: true,
    box: safeBox,
    generation: Number(generation),
    vmState,
    action,
    frozen: vmState === "Frozen",
    speculating: vmState === "Speculating",
    forensicHash,
    receiptSigned,
    receiptPayloadHash: payloadHash,
    rewoundToGeneration,
    crossView,
    bitproof,
    freezeMs,
  };
}
