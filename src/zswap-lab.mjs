export const ZSWAP_PAGE_BYTES = 65536;
export const ZSWAP_ADMISSION_RATIO = 3.5;
export const ZSWAP_PROBE_BYTES = 16384;
export const ZSWAP_POLICIES = Object.freeze(["direct-spill", "always-zswap", "adaptive-zswap"]);
export const ZSWAP_CORPORA = Object.freeze(["ts-source", "git-pack"]);

export const SQLITE_SPILL_BYTES_PER_SEC = 170000000;
export const WASM_LZ4_COMPRESS_BYTES_PER_SEC = 350000000;
export const WASM_LZ4_DECOMPRESS_BYTES_PER_SEC = 620000000;

const U64_MASK = 0xffffffffffffffffn;
const FNV64_OFFSET = 0xcbf29ce484222325n;
const FNV64_PRIME = 0x100000001b3n;
const SPLITMIX_GAMMA = 0x9e3779b97f4a7c15n;
const SPLITMIX_MUL1 = 0xbf58476d1ce4e5b9n;
const SPLITMIX_MUL2 = 0x94d049bb133111ebn;

const HASH_BITS = 14;
const HASH_SIZE = 1 << HASH_BITS;
const MIN_MATCH = 4;
const LAST_LITERALS = 5;
const MF_LIMIT = 12;

export class ZswapIntegrityTrap extends Error {
  constructor(reason, detail) {
    super("zswap integrity trap: " + reason);
    this.name = "ZswapIntegrityTrap";
    this.code = "EZSWAPINTEGRITY";
    this.reason = reason;
    this.detail = detail || null;
    this.failClosed = true;
  }
}

export function toBytes(value) {
  if (value instanceof Uint8Array) {
    return value;
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  throw new TypeError("zswap: expected bytes");
}

export function mmuHashPage(pageBytes) {
  const bytes = toBytes(pageBytes);
  let h = FNV64_OFFSET;
  for (let i = 0; i < bytes.length; i += 1) {
    h ^= BigInt(bytes[i]);
    h = (h * FNV64_PRIME) & U64_MASK;
  }
  let z = (h + SPLITMIX_GAMMA) & U64_MASK;
  z = ((z ^ (z >> 30n)) * SPLITMIX_MUL1) & U64_MASK;
  z = ((z ^ (z >> 27n)) * SPLITMIX_MUL2) & U64_MASK;
  z = (z ^ (z >> 31n)) & U64_MASK;
  return z.toString(16).padStart(16, "0");
}

export function injectBitFlip(page, byteIdx, bitIdx) {
  const bytes = toBytes(page);
  if (!Number.isInteger(byteIdx) || byteIdx < 0 || byteIdx >= bytes.length) {
    throw new RangeError("zswap: byteIdx out of range");
  }
  if (!Number.isInteger(bitIdx) || bitIdx < 0 || bitIdx > 7) {
    throw new RangeError("zswap: bitIdx out of range");
  }
  const out = new Uint8Array(bytes.length);
  out.set(bytes);
  out[byteIdx] = (out[byteIdx] ^ (1 << bitIdx)) & 0xff;
  return out;
}

export function verifySwappedPage(pageBytes, expectedPageHash) {
  const actual = mmuHashPage(toBytes(pageBytes));
  if (actual !== expectedPageHash) {
    throw new ZswapIntegrityTrap("page-hash-mismatch", { expected: expectedPageHash, actual });
  }
  return actual;
}

function hash4(src, i) {
  const v = (src[i] | (src[i + 1] << 8) | (src[i + 2] << 16) | (src[i + 3] << 24)) >>> 0;
  return (Math.imul(v, 2654435761) >>> (32 - HASH_BITS)) & (HASH_SIZE - 1);
}

export function lzCompress(pageBytes) {
  const src = toBytes(pageBytes);
  const n = src.length;
  const dst = new Uint8Array(n + Math.ceil(n / 255) + 32);
  if (n === 0) {
    return dst.subarray(0, 0);
  }
  let dp = 0;
  const table = new Int32Array(HASH_SIZE).fill(-1);
  let anchor = 0;
  let ip = 1;
  const mflimit = n - MF_LIMIT;
  const matchlimit = n - LAST_LITERALS;
  while (ip < mflimit) {
    const h = hash4(src, ip);
    const ref = table[h];
    table[h] = ip;
    if (
      ref < 0 ||
      ip - ref > 65535 ||
      src[ref] !== src[ip] ||
      src[ref + 1] !== src[ip + 1] ||
      src[ref + 2] !== src[ip + 2] ||
      src[ref + 3] !== src[ip + 3]
    ) {
      ip += 1;
      continue;
    }
    let len = 4;
    while (ip + len < matchlimit && src[ref + len] === src[ip + len]) {
      len += 1;
    }
    const litLen = ip - anchor;
    const tokenPos = dp;
    dp += 1;
    let token;
    if (litLen >= 15) {
      token = 0xf0;
      let l = litLen - 15;
      while (l >= 255) {
        dst[dp] = 255;
        dp += 1;
        l -= 255;
      }
      dst[dp] = l;
      dp += 1;
    } else {
      token = litLen << 4;
    }
    for (let k = 0; k < litLen; k += 1) {
      dst[dp] = src[anchor + k];
      dp += 1;
    }
    const mlCode = len - MIN_MATCH;
    if (mlCode >= 15) {
      token |= 0x0f;
      let m = mlCode - 15;
      while (m >= 255) {
        dst[dp] = 255;
        dp += 1;
        m -= 255;
      }
      dst[dp] = m;
      dp += 1;
    } else {
      token |= mlCode;
    }
    const off = ip - ref;
    dst[dp] = off & 0xff;
    dst[dp + 1] = (off >> 8) & 0xff;
    dp += 2;
    dst[tokenPos] = token;
    ip += len;
    anchor = ip;
  }
  const tail = n - anchor;
  const tokenPos = dp;
  dp += 1;
  let token;
  if (tail >= 15) {
    token = 0xf0;
    let l = tail - 15;
    while (l >= 255) {
      dst[dp] = 255;
      dp += 1;
      l -= 255;
    }
    dst[dp] = l;
    dp += 1;
  } else {
    token = tail << 4;
  }
  for (let k = 0; k < tail; k += 1) {
    dst[dp] = src[anchor + k];
    dp += 1;
  }
  dst[tokenPos] = token;
  return dst.subarray(0, dp);
}

export function lzDecompress(compressed, expectedBytes) {
  const src = toBytes(compressed);
  const dst = new Uint8Array(expectedBytes);
  let sp = 0;
  let dp = 0;
  while (sp < src.length) {
    const token = src[sp];
    sp += 1;
    let litLen = token >> 4;
    if (litLen === 15) {
      let b = 255;
      while (b === 255) {
        if (sp >= src.length) {
          throw new ZswapIntegrityTrap("truncated-literal-length", { offset: sp });
        }
        b = src[sp];
        sp += 1;
        litLen += b;
      }
    }
    if (sp + litLen > src.length || dp + litLen > expectedBytes) {
      throw new ZswapIntegrityTrap("literal-overrun", { offset: sp, litLen });
    }
    for (let k = 0; k < litLen; k += 1) {
      dst[dp] = src[sp];
      dp += 1;
      sp += 1;
    }
    if (sp >= src.length) {
      break;
    }
    let ml = token & 0x0f;
    if (ml === 15) {
      let b = 255;
      while (b === 255) {
        if (sp >= src.length) {
          throw new ZswapIntegrityTrap("truncated-match-length", { offset: sp });
        }
        b = src[sp];
        sp += 1;
        ml += b;
      }
    }
    ml += MIN_MATCH;
    if (sp + 2 > src.length) {
      throw new ZswapIntegrityTrap("truncated-offset", { offset: sp });
    }
    const off = src[sp] | (src[sp + 1] << 8);
    sp += 2;
    if (off === 0 || off > dp) {
      throw new ZswapIntegrityTrap("offset-out-of-range", { offset: off, written: dp });
    }
    if (dp + ml > expectedBytes) {
      throw new ZswapIntegrityTrap("match-overrun", { written: dp, ml });
    }
    for (let k = 0; k < ml; k += 1) {
      dst[dp] = dst[dp - off];
      dp += 1;
    }
  }
  if (dp !== expectedBytes) {
    throw new ZswapIntegrityTrap("short-page", { written: dp, expectedBytes });
  }
  return dst;
}

function makeRng(seed) {
  let s = (seed >>> 0) || 0x9e3779b9;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s >>> 0;
  };
}

const TS_IDENTS = [
  "pageStore",
  "evictFrame",
  "swapEntry",
  "mmuHash",
  "kernelTick",
  "admitRatio",
  "blobBytes",
  "zswapProbe",
  "lz4Block",
  "sqliteSpill",
  "frameQueue",
  "residencyMap",
];
const TS_LINE_SHAPES = [
  (a, b, n) => "  const " + a + " = await " + b + ".resolve(" + n + ", " + (n % 7) + ");\n",
  (a, b, n) => "  if (" + a + ".length > " + n + ") { return " + b + ";\n",
  (a, b, n) => "  for (let i = 0; i < " + n + "; i += 1) { total += " + a + "[i];\n",
  (a, b, n) => "  const " + b + ": Record<string, number> = { " + a + ": " + n + " };\n",
  (a, b, n) => "  throw new Error(\"zswap " + a + " " + n + "\");\n",
  (a, b, n) => "  total ^= " + a + "(" + b + ", " + n + ") | 0;\n",
];

const TS_POOL_SIZE = 20;
const TS_BLOCK_LINES = 30;
const TS_PERTURBATIONS = 2;

function makeTsBlock(index) {
  const rng = makeRng(0x1234 + index * 7717);
  let text = "export async function handle" + index + "(frame: Frame, limit: number): Promise<Entry> {\n";
  for (let i = 0; i < TS_BLOCK_LINES; i += 1) {
    const a = TS_IDENTS[rng() % TS_IDENTS.length];
    const b = TS_IDENTS[rng() % TS_IDENTS.length];
    text += TS_LINE_SHAPES[rng() % TS_LINE_SHAPES.length](a, b, rng() % 97);
  }
  text += "  return { id: " + index + ", bytes: frame.bytes, ratio: limit };\n}\n";
  return text;
}

export function makeTsSourcePage(seed = 0x7a11) {
  const rng = makeRng(seed);
  const pool = [];
  for (let i = 0; i < TS_POOL_SIZE; i += 1) {
    pool.push(makeTsBlock(i));
  }
  const out = new Uint8Array(ZSWAP_PAGE_BYTES);
  const enc = new TextEncoder();
  let cursor = 0;
  let instance = 0;
  while (cursor < ZSWAP_PAGE_BYTES) {
    let text = pool[rng() % TS_POOL_SIZE];
    for (let p = 0; p < TS_PERTURBATIONS; p += 1) {
      const from = TS_IDENTS[rng() % TS_IDENTS.length];
      const to = TS_IDENTS[rng() % TS_IDENTS.length] + instance;
      text = text.replace(from, to);
    }
    instance += 1;
    const bytes = enc.encode(text);
    for (let i = 0; i < bytes.length && cursor < ZSWAP_PAGE_BYTES; i += 1) {
      out[cursor] = bytes[i];
      cursor += 1;
    }
  }
  return out;
}

export function makeGitPackPage(seed = 0x9ac4) {
  const rng = makeRng(seed);
  const out = new Uint8Array(ZSWAP_PAGE_BYTES);
  out[0] = 0x50;
  out[1] = 0x41;
  out[2] = 0x43;
  out[3] = 0x4b;
  let cursor = 4;
  while (cursor < ZSWAP_PAGE_BYTES) {
    const roll = rng() % 100;
    if (roll < 6 && cursor > 96) {
      const span = 6 + (rng() % 14);
      const back = 16 + (rng() % 48);
      for (let k = 0; k < span && cursor < ZSWAP_PAGE_BYTES; k += 1) {
        out[cursor] = out[cursor - back];
        cursor += 1;
      }
      continue;
    }
    out[cursor] = rng() & 0xff;
    cursor += 1;
  }
  return out;
}

export function makeCorpusPage(corpus, index = 0) {
  if (corpus === "ts-source") {
    return makeTsSourcePage(0x7a11 + index * 7919);
  }
  if (corpus === "git-pack") {
    return makeGitPackPage(0x9ac4 + index * 7919);
  }
  throw new Error("zswap: unknown corpus " + String(corpus));
}

export function msFor(bytes, bytesPerSec) {
  return (bytes / bytesPerSec) * 1000;
}

export function planSwap(policy, pageBytes) {
  const bytes = toBytes(pageBytes);
  const n = bytes.length;
  if (policy === "direct-spill") {
    return { policy, admitted: true, mode: "raw", stored: bytes, probeBytes: 0, compressBytes: 0, ratio: 1 };
  }
  if (policy === "always-zswap") {
    const stored = lzCompress(bytes);
    return {
      policy,
      admitted: true,
      mode: "compressed",
      stored,
      probeBytes: 0,
      compressBytes: n,
      ratio: n / stored.length,
    };
  }
  if (policy === "adaptive-zswap") {
    const probeLen = Math.min(ZSWAP_PROBE_BYTES, n);
    const probe = lzCompress(bytes.subarray(0, probeLen));
    const probeRatio = probeLen / probe.length;
    if (probeRatio > ZSWAP_ADMISSION_RATIO) {
      const stored = lzCompress(bytes);
      return {
        policy,
        admitted: true,
        mode: "compressed",
        stored,
        probeBytes: probeLen,
        compressBytes: n,
        ratio: n / stored.length,
        probeRatio,
      };
    }
    return {
      policy,
      admitted: false,
      mode: "raw",
      stored: bytes,
      probeBytes: probeLen,
      compressBytes: probeLen,
      ratio: 1,
      probeRatio,
    };
  }
  throw new Error("zswap: unknown policy " + String(policy));
}

function entryFromPlan(bytes, plan) {
  const stored = plan.mode === "compressed" ? plan.stored : bytes;
  return {
    policy: plan.policy,
    kind: plan.mode,
    admitted: plan.admitted,
    pageBytes: bytes.length,
    stored,
    storedBytes: stored.length,
    ratio: plan.ratio,
    pageHash: mmuHashPage(bytes),
    blobHash: mmuHashPage(stored),
  };
}

export function buildSwapEntry(pageBytes, policy = "adaptive-zswap") {
  const bytes = toBytes(pageBytes);
  return entryFromPlan(bytes, planSwap(policy, bytes));
}

export function reloadSwapEntry(entry) {
  const stored = toBytes(entry.stored);
  const blobHash = mmuHashPage(stored);
  if (blobHash !== entry.blobHash) {
    throw new ZswapIntegrityTrap("blob-hash-mismatch", { expected: entry.blobHash, actual: blobHash });
  }
  let page;
  if (entry.kind === "compressed") {
    try {
      page = lzDecompress(stored, entry.pageBytes);
    } catch (err) {
      if (err instanceof ZswapIntegrityTrap) {
        throw err;
      }
      throw new ZswapIntegrityTrap("decompress-failed", { cause: String(err && err.message ? err.message : err) });
    }
  } else {
    page = new Uint8Array(stored);
  }
  verifySwappedPage(page, entry.pageHash);
  return { page, pageHash: entry.pageHash, verified: true };
}

export function runSwapPolicy(policy, pages) {
  const stats = {
    policy,
    pages: pages.length,
    pageBytes: ZSWAP_PAGE_BYTES,
    bytesWritten: 0,
    compressMs: 0,
    decompressMs: 0,
    spillMs: 0,
    reloadMs: 0,
    totalMs: 0,
    effectiveRatio: 0,
    admittedPages: 0,
    abortedPages: 0,
    probes: 0,
    roundTripVerified: 0,
    roundTripFailures: 0,
  };
  let totalPageBytes = 0;
  for (const page of pages) {
    const bytes = toBytes(page);
    totalPageBytes += bytes.length;
    const plan = planSwap(policy, bytes);
    const entry = entryFromPlan(bytes, plan);
    if (plan.probeBytes > 0) {
      stats.probes += 1;
    }
    if (plan.admitted) {
      stats.admittedPages += 1;
    } else {
      stats.abortedPages += 1;
    }
    stats.compressMs += msFor(plan.compressBytes, WASM_LZ4_COMPRESS_BYTES_PER_SEC);
    if (plan.mode === "compressed") {
      stats.decompressMs += msFor(bytes.length, WASM_LZ4_DECOMPRESS_BYTES_PER_SEC);
    }
    stats.bytesWritten += entry.storedBytes;
    stats.spillMs += msFor(entry.storedBytes, SQLITE_SPILL_BYTES_PER_SEC);
    stats.reloadMs += msFor(entry.storedBytes, SQLITE_SPILL_BYTES_PER_SEC);
    const reloaded = reloadSwapEntry(entry);
    if (mmuHashPage(reloaded.page) === entry.pageHash) {
      stats.roundTripVerified += 1;
    } else {
      stats.roundTripFailures += 1;
    }
  }
  stats.effectiveRatio = stats.bytesWritten > 0 ? totalPageBytes / stats.bytesWritten : 0;
  stats.totalMs = stats.compressMs + stats.decompressMs + stats.spillMs + stats.reloadMs;
  return stats;
}

export function runBitFlipFaultInjection({ page, entry = null, positions = 128 } = {}) {
  const bytes = toBytes(page);
  const n = bytes.length;
  const swap = entry || buildSwapEntry(bytes, "adaptive-zswap");
  const seen = new Set();
  const failures = [];
  let tested = 0;
  let caught = 0;
  let cursor = 0;
  const limit = Math.max(64, positions);
  while (tested < limit && cursor < n * 8) {
    const byteIdx = (cursor * 1021 + (cursor % 13) * 7) % n;
    const bitIdx = cursor % 8;
    cursor += 1;
    const key = byteIdx + ":" + bitIdx;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    tested += 1;
    try {
      const corrupted = injectBitFlip(bytes, byteIdx, bitIdx);
      verifySwappedPage(corrupted, swap.pageHash);
      failures.push({ pass: "page", byteIdx, bitIdx, reason: "not-trapped" });
    } catch (err) {
      if (err instanceof ZswapIntegrityTrap) {
        caught += 1;
      } else {
        failures.push({ pass: "page", byteIdx, bitIdx, reason: String(err && err.message ? err.message : err) });
      }
    }
  }
  let blobTested = 0;
  let blobCaught = 0;
  const blobLimit = Math.min(32, swap.stored.length * 8);
  for (let i = 0; i < blobLimit; i += 1) {
    const byteIdx = (i * 97 + (i % 5) * 11) % swap.stored.length;
    const bitIdx = i % 8;
    blobTested += 1;
    try {
      const corruptedStored = injectBitFlip(swap.stored, byteIdx, bitIdx);
      reloadSwapEntry({ ...swap, stored: corruptedStored });
      failures.push({ pass: "blob", byteIdx, bitIdx, reason: "not-trapped" });
    } catch (err) {
      if (err instanceof ZswapIntegrityTrap) {
        blobCaught += 1;
      } else {
        failures.push({ pass: "blob", byteIdx, bitIdx, reason: String(err && err.message ? err.message : err) });
      }
    }
  }
  return {
    tested,
    caught,
    blobTested,
    blobCaught,
    totalTested: tested + blobTested,
    totalCaught: caught + blobCaught,
    distinctPositions: seen.size,
    allCaught: caught === tested && blobCaught === blobTested && failures.length === 0,
    failures,
  };
}

export function runZswapExperiment(options = {}) {
  const { pagesPerCorpus = 4, faultPositions = 128, seedOffset = 0 } = options;
  const corpora = {};
  let probePage = null;
  for (const corpus of ZSWAP_CORPORA) {
    const pages = [];
    for (let i = 0; i < pagesPerCorpus; i += 1) {
      pages.push(makeCorpusPage(corpus, i + seedOffset));
    }
    const policies = {};
    for (const policy of ZSWAP_POLICIES) {
      policies[policy] = runSwapPolicy(policy, pages);
    }
    corpora[corpus] = {
      corpus,
      pages: pages.length,
      pageBytes: ZSWAP_PAGE_BYTES,
      pageHashes: pages.map((p) => mmuHashPage(p)),
      policies,
    };
    if (corpus === "ts-source") {
      probePage = pages[0];
    }
  }
  const faultInjection = runBitFlipFaultInjection({ page: probePage, positions: faultPositions });
  const ts = corpora["ts-source"].policies;
  const pack = corpora["git-pack"].policies;
  const crossover = {
    compressibleRatio: ts["always-zswap"].effectiveRatio,
    highEntropyRatio: pack["always-zswap"].effectiveRatio,
    compressibleAdaptiveVsDirectX: ts["direct-spill"].totalMs / ts["adaptive-zswap"].totalMs,
    compressibleAlwaysVsDirectX: ts["direct-spill"].totalMs / ts["always-zswap"].totalMs,
    highEntropyAdaptiveVsAlwaysX: pack["always-zswap"].totalMs / pack["adaptive-zswap"].totalMs,
    highEntropyAlwaysVsDirectX: pack["direct-spill"].totalMs / pack["always-zswap"].totalMs,
    highEntropyAdaptiveVsDirectX: pack["direct-spill"].totalMs / pack["adaptive-zswap"].totalMs,
  };
  const roundTrips = [];
  for (const corpus of ZSWAP_CORPORA) {
    for (const policy of ZSWAP_POLICIES) {
      const s = corpora[corpus].policies[policy];
      roundTrips.push({ corpus, policy, verified: s.roundTripVerified, failures: s.roundTripFailures });
    }
  }
  const checks = {
    adaptiveBeatsAlwaysOnHighEntropy: pack["adaptive-zswap"].totalMs < pack["always-zswap"].totalMs,
    adaptiveBeatsDirectOnCompressible:
      ts["adaptive-zswap"].totalMs < ts["direct-spill"].totalMs &&
      ts["adaptive-zswap"].bytesWritten < ts["direct-spill"].bytesWritten,
    alwaysZswapWinsOnCompressible: ts["always-zswap"].totalMs < ts["direct-spill"].totalMs,
    alwaysZswapLosesOnHighEntropy: pack["always-zswap"].totalMs > pack["direct-spill"].totalMs,
    adaptiveAdmitsCompressible: ts["adaptive-zswap"].admittedPages === ts["adaptive-zswap"].pages,
    adaptiveAbortsHighEntropy: pack["adaptive-zswap"].abortedPages === pack["adaptive-zswap"].pages,
    bitFlipFailClosed: faultInjection.allCaught,
    roundTripIntegrity: roundTrips.every((r) => r.failures === 0 && r.verified > 0),
  };
  const verdict = Object.values(checks).every(Boolean) ? "pass" : "fail";
  return {
    ok: true,
    schema: "zswap-lab.v1",
    pageBytes: ZSWAP_PAGE_BYTES,
    admissionRatio: ZSWAP_ADMISSION_RATIO,
    probeBytes: ZSWAP_PROBE_BYTES,
    corpora,
    faultInjection,
    crossover,
    roundTrips,
    checks,
    verdict,
  };
}
