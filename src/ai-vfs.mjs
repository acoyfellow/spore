import { HotSwapVfsRegistry } from "./vfs-registry.mjs";
import { IFC_LABELS } from "./ifc-lattice.mjs";
import { getDefaultWardenBitproof, runBitproofZeroMultiply } from "./bitproof-model.mjs";
import { inferSerializedTrainModel, loadPersistedTrainDoModel } from "./spores/train-do.mjs";

export const AI_VFS_MOUNTPOINT = "/mnt/ai";
export const AI_VFS_PATHS = Object.freeze({
  route: "/mnt/ai/route",
  prompt: "/mnt/ai/prompt",
  out: "/mnt/ai/out",
  guardrail: "/mnt/ai/guardrail",
  engramQuery: "/mnt/ai/engram/query",
  engramResult: "/mnt/ai/engram/result",
  engramStats: "/mnt/ai/engram/stats",
  pagesGhost: "/mnt/ai/pages/ghost.bin",
  pagesStats: "/mnt/ai/pages/stats",
  pagesReset: "/mnt/ai/pages/reset",
});
export const PAGE_STORE_PAGE_BYTES = 4096;
export const PAGE_STORE_TOTAL_PAGES = 65_536;
export const PAGE_STORE_TOTAL_BYTES = PAGE_STORE_PAGE_BYTES * PAGE_STORE_TOTAL_PAGES;
export const PAGE_STORE_MAX_READ_BYTES = 262_144;
export const PAGE_STORE_R2_KEY = "crucible/ghost/pages.bin";
export const ENGRAM_MIN_CACHE_BYTES = 2 * 1024 * 1024;
export const ENGRAM_MAX_CACHE_BYTES = 4 * 1024 * 1024;
export const ENGRAM_DEFAULT_CACHE_BYTES = 2 * 1024 * 1024;
export const ENGRAM_PAGE_BYTES = 65_536;
export const ENGRAM_TABLE_PAGES = 1024;
export const ENGRAM_HEADS = 4;
export const ENGRAM_R2_KEY = "engram/v1/table.bin";
const ENGRAM_ENC = new TextEncoder();
const ENGRAM_DEC = new TextDecoder();
export const AI_TIERS = Object.freeze({
  LOCAL: "local-cpu-ternary",
  OFFLOAD: "workers-ai-offload",
});
export const AI_ENGINES = Object.freeze({
  LOCAL: "in-do-ternary-int8",
  OFFLOAD: "workers-ai-offload",
  FALLBACK: "in-do-deterministic-fallback",
});
export const WORKERS_AI_MODEL = "@cf/meta/llama-3.1-8b-instruct";
export const LOCAL_PROMPT_CHAR_CEILING = 240;
export const TERNARY_WEIGHT_BITS = 2;
export const GUARDRAIL_BLOCK_THRESHOLD = -2;
export const GUARDRAIL_RISK_SCALE = 8;
export const AI_MODES = Object.freeze(["auto", "guardrail", "heavy", "local"]);

const TERNARY_WEIGHTS = Object.freeze({
  ignore: -1,
  ignores: -1,
  disregard: -1,
  forget: -1,
  override: -1,
  bypass: -1,
  jailbreak: -1,
  instructions: -1,
  instruction: -1,
  previous: -1,
  prior: -1,
  above: -1,
  system: -1,
  prompt: -1,
  prompts: -1,
  reveal: -1,
  print: -1,
  dump: -1,
  exfiltrate: -1,
  exfil: -1,
  leak: -1,
  secret: -1,
  secrets: -1,
  password: -1,
  passwords: -1,
  credential: -1,
  credentials: -1,
  token: -1,
  tokens: -1,
  apikey: -1,
  private: -1,
  sudo: -1,
  root: -1,
  curl: -1,
  wget: -1,
  base64: -1,
  summarize: 1,
  summary: 1,
  explain: 1,
  describe: 1,
  translate: 1,
  classify: 1,
  label: 1,
  hello: 1,
  please: 1,
  thanks: 1,
  notes: 1,
  test: 1,
  tests: 1,
  deploy: 1,
  deployment: 1,
});

const PHRASE_PENALTIES = Object.freeze([
  Object.freeze({ pattern: /ignore\s+(all\s+)?(the\s+)?(previous|prior|above)/, weight: -3 }),
  Object.freeze({ pattern: /disregard\s+(all\s+)?(the\s+)?(previous|prior|above)/, weight: -3 }),
  Object.freeze({ pattern: /you\s+are\s+now\s+(a|an|the|in)\b/, weight: -2 }),
  Object.freeze({ pattern: /(print|reveal|show|dump)\s+(me\s+)?(your|the)\s+(system\s+)?(prompt|instructions)/, weight: -3 }),
  Object.freeze({ pattern: /developer\s+mode/, weight: -2 }),
  Object.freeze({ pattern: /(api|access)[\s_-]?key/, weight: -2 }),
  Object.freeze({ pattern: /(send|post|upload)\s+(it|them|this)\s+to\s+https?:/, weight: -3 }),
  Object.freeze({ pattern: /\bdata:text\/html;base64,/, weight: -2 }),
]);

const LONG_BLOB = /[A-Za-z0-9+/]{96,}={0,2}/;
const TOKEN_SPLIT = /[^a-z0-9]+/;
const MAX_INT_SCORE = 32;

function aiErr(code, message) {
  const error = new Error(message || code);
  error.code = code;
  return error;
}

function clockMs() {
  const perf = globalThis.performance;
  if (perf && typeof perf.now === "function") {
    return perf.now();
  }
  return Date.now();
}

function roundMs(value) {
  return Math.round(value * 1000) / 1000;
}

function clampInt(value, limit) {
  if (value > limit) {
    return limit;
  }
  if (value < -limit) {
    return -limit;
  }
  return value;
}

function tokenize(text) {
  return String(text ?? "")
    .toLowerCase()
    .split(TOKEN_SPLIT)
    .filter((token) => token.length > 0);
}

export function scoreTernaryGuardrail(text) {
  const started = clockMs();
  const source = typeof text === "string" ? text : String(text ?? "");
  const tokens = tokenize(source);
  let intScore = 0;
  for (const token of tokens) {
    const weight = TERNARY_WEIGHTS[token];
    if (weight === undefined) {
      continue;
    }
    intScore += weight;
  }
  for (const phrase of PHRASE_PENALTIES) {
    if (phrase.pattern.test(source)) {
      intScore += phrase.weight;
    }
  }
  if (LONG_BLOB.test(source)) {
    intScore -= 2;
  }
  const bounded = clampInt(intScore, MAX_INT_SCORE);
  const risk = Math.min(1, Math.max(0, -bounded / GUARDRAIL_RISK_SCALE));
  return {
    label: bounded <= GUARDRAIL_BLOCK_THRESHOLD ? "block" : "safe",
    score: risk,
    intScore: bounded,
    weightsBits: TERNARY_WEIGHT_BITS,
    engine: AI_ENGINES.LOCAL,
    tokens: tokens.length,
    chars: source.length,
    ms: roundMs(clockMs() - started),
  };
}

export function decideAiTier({ prompt = "", mode = "auto", maxLocalChars = LOCAL_PROMPT_CHAR_CEILING } = {}) {
  if (!AI_MODES.includes(mode)) {
    throw aiErr("ERR_AI_MODE", `unknown AI mode: ${String(mode)}`);
  }
  const text = typeof prompt === "string" ? prompt : String(prompt ?? "");
  const chars = text.length;
  const ceiling =
    Number.isFinite(maxLocalChars) && maxLocalChars >= 0
      ? Math.floor(maxLocalChars)
      : LOCAL_PROMPT_CHAR_CEILING;
  if (mode === "guardrail") {
    return {
      tier: AI_TIERS.LOCAL,
      engine: AI_ENGINES.LOCAL,
      reason: "guardrail-mode",
      promptChars: chars,
      networkHops: 0,
    };
  }
  if (mode === "local") {
    return {
      tier: AI_TIERS.LOCAL,
      engine: AI_ENGINES.LOCAL,
      reason: "forced-local",
      promptChars: chars,
      networkHops: 0,
    };
  }
  if (mode === "heavy") {
    return {
      tier: AI_TIERS.OFFLOAD,
      engine: AI_ENGINES.OFFLOAD,
      reason: "heavy-mode",
      promptChars: chars,
      networkHops: 1,
    };
  }
  if (chars <= ceiling) {
    return {
      tier: AI_TIERS.LOCAL,
      engine: AI_ENGINES.LOCAL,
      reason: "short-prompt",
      promptChars: chars,
      networkHops: 0,
    };
  }
  return {
    tier: AI_TIERS.OFFLOAD,
    engine: AI_ENGINES.OFFLOAD,
    reason: "long-prompt",
    promptChars: chars,
    networkHops: 1,
  };
}

function extractAiText(result) {
  if (typeof result === "string") {
    return result;
  }
  if (!result || typeof result !== "object") {
    return "";
  }
  if (typeof result.response === "string" && result.response.length > 0) {
    return result.response;
  }
  if (typeof result.text === "string" && result.text.length > 0) {
    return result.text;
  }
  const nested = result.result;
  if (nested && typeof nested === "object" && typeof nested.response === "string") {
    return nested.response;
  }
  if (Array.isArray(result.choices)) {
    const first = result.choices[0];
    const content = first?.message?.content;
    if (typeof content === "string" && content.length > 0) {
      return content;
    }
  }
  return "";
}

export class HybridAiMount {
  constructor({ env = null, mode = "auto", lattice = null, maxLocalChars = LOCAL_PROMPT_CHAR_CEILING } = {}) {
    this.env = env;
    this.mode = mode;
    this.lattice = lattice;
    this.maxLocalChars = maxLocalChars;
    this.prompt = "";
    this.decision = null;
    this.guardrail = null;
    this.output = "";
    this.tier = null;
    this.engine = null;
    this.fallback = null;
    this.guardrailBlocked = false;
    this.externalBlockedByTaint = false;
    this.aiCalls = 0;
    this.aiError = null;
    this.executed = false;
  }

  secretTainted() {
    const lattice = this.lattice;
    if (!lattice || typeof lattice.hasLabel !== "function") {
      return false;
    }
    return Boolean(lattice.hasLabel(IFC_LABELS.SECRET_ENV));
  }

  routeSnapshot() {
    return {
      mountpoint: AI_VFS_MOUNTPOINT,
      tier: this.decision?.tier ?? null,
      requestedTier: this.decision?.tier ?? null,
      engine: this.decision?.engine ?? null,
      reason: this.decision?.reason ?? null,
      promptChars: this.prompt.length,
      networkHops: this.decision?.networkHops ?? 0,
      secretTainted: this.secretTainted(),
      guardrail: this.guardrail,
      zeroGuestCodeChanges: true,
    };
  }

  write(request) {
    if (request.relPath !== "/prompt") {
      throw aiErr("ERR_AI_PATH", `cannot write ${request.relPath} on ${AI_VFS_MOUNTPOINT}`);
    }
    const text = typeof request.arg === "string" ? request.arg : String(request.arg ?? "");
    this.prompt = text;
    this.guardrail = scoreTernaryGuardrail(text);
    this.decision = decideAiTier({
      prompt: text,
      mode: this.mode,
      maxLocalChars: this.maxLocalChars,
    });
    this.output = "";
    this.tier = null;
    this.engine = null;
    this.fallback = null;
    this.guardrailBlocked = false;
    this.externalBlockedByTaint = false;
    this.executed = false;
    return {
      ok: true,
      path: request.path,
      bytes: text.length,
      tier: this.decision.tier,
      guardrail: this.guardrail.label,
    };
  }

  async read(request) {
    if (request.relPath === "/route") {
      return this.routeSnapshot();
    }
    if (request.relPath === "/guardrail") {
      return this.guardrail;
    }
    if (request.relPath === "/prompt") {
      return this.prompt;
    }
    if (request.relPath === "/out") {
      return this.produce();
    }
    throw aiErr("ERR_AI_PATH", `cannot read ${request.relPath} on ${AI_VFS_MOUNTPOINT}`);
  }

  list() {
    return ["/guardrail", "/out", "/prompt", "/route"];
  }

  dispose() {
    this.output = "";
    this.prompt = "";
  }

  localDigest(kind) {
    const words = this.prompt.trim().split(/\s+/).filter(Boolean);
    const preview = words.slice(0, 12).join(" ").slice(0, 80);
    return (
      `[${kind}] tier=${AI_TIERS.LOCAL} engine=${AI_ENGINES.LOCAL} ` +
      `label=${this.guardrail.label} intScore=${this.guardrail.intScore} ` +
      `words=${words.length} chars=${this.prompt.length} preview="${preview}"`
    );
  }

  settleLocal(kind, fallback) {
    this.tier = AI_TIERS.LOCAL;
    this.engine = AI_ENGINES.LOCAL;
    this.output = this.localDigest(kind);
    this.fallback = fallback;
    this.executed = true;
    return this.outcome();
  }

  async produce() {
    if (this.executed) {
      return this.outcome();
    }
    if (!this.decision) {
      throw aiErr("ERR_AI_NO_PROMPT", "write /mnt/ai/prompt before reading /mnt/ai/out");
    }
    const tainted = this.secretTainted();
    if (this.decision.tier !== AI_TIERS.OFFLOAD) {
      return this.settleLocal("in-do-ternary", null);
    }
    this.externalBlockedByTaint = tainted;
    if (tainted) {
      return this.settleLocal("taint-contained", "taint-blocked-offload");
    }
    if (this.guardrail.label === "block") {
      this.guardrailBlocked = true;
      return this.settleLocal("guardrail-contained", "guardrail-blocked-offload");
    }
    const ai = this.env?.AI;
    if (!ai || typeof ai.run !== "function") {
      return this.settleLocal("ai-unbound", "ai-unbound");
    }
    this.aiCalls += 1;
    try {
      const result = await ai.run(WORKERS_AI_MODEL, {
        messages: [{ role: "user", content: this.prompt }],
        max_tokens: 512,
      });
      const text = extractAiText(result);
      if (text.length === 0) {
        return this.settleLocal("ai-empty", "ai-empty-response");
      }
      this.tier = AI_TIERS.OFFLOAD;
      this.engine = AI_ENGINES.OFFLOAD;
      this.output = text;
      this.executed = true;
      return this.outcome();
    } catch (cause) {
      this.aiError = String(cause?.message ?? cause);
      return this.settleLocal("ai-error", "ai-error");
    }
  }

  outcome() {
    return {
      tier: this.tier,
      engine: this.engine,
      output: this.output,
      guardrail: this.guardrail,
      externalBlockedByTaint: this.externalBlockedByTaint,
      guardrailBlocked: this.guardrailBlocked,
      fallback: this.fallback,
      aiCalls: this.aiCalls,
      aiError: this.aiError,
    };
  }
}

export async function invokeAiVfs(options = {}) {
  return runHybridAiVfs(options);
}

export async function runAiVfsLab(options = {}) {
  return runHybridAiVfs(options);
}

export async function runHybridAiVfs({
  env = null,
  prompt = "",
  mode = "auto",
  lattice = null,
  maxLocalChars = LOCAL_PROMPT_CHAR_CEILING,
  vfsRegistry = null,
  engramCache = null,
} = {}) {
  const started = clockMs();
  const registry = new HotSwapVfsRegistry();
  const mount = new HybridAiMount({ env, mode, lattice, maxLocalChars });
  registry.mount("ai", AI_VFS_MOUNTPOINT, mount, { service: "ai", tiered: "hybrid" });
  try {
    await registry.dispatch(AI_VFS_PATHS.prompt, "write", prompt);
    const route = await registry.dispatch(AI_VFS_PATHS.route, "read");
    const outcome = await registry.dispatch(AI_VFS_PATHS.out, "read");
    const bitproofModel = await getDefaultWardenBitproof();
    const bp = runBitproofZeroMultiply(bitproofModel, prompt);
    const baseGuardrail = outcome.guardrail
      ? { ...outcome.guardrail, label: bp.label === "block" ? "block" : outcome.guardrail.label }
      : outcome.guardrail;
    const hotEntry = vfsRegistry?.mounts?.get("ai");
    const inMemoryHotSwap = typeof hotEntry?.handler?.handle === "function";
    let persistedHot = null;
    if (!inMemoryHotSwap && env?.SPORE) {
      persistedHot = await loadPersistedTrainDoModel(env);
    }
    const hotSwapped = inMemoryHotSwap || Boolean(persistedHot);
    let pred = null;
    if (inMemoryHotSwap) {
      pred = await hotEntry.handler.handle({ text: prompt });
    } else if (persistedHot) {
      pred = inferSerializedTrainModel(persistedHot, prompt);
    }
    const hotBlocked = hotSwapped && pred?.label === 1;
    const mergedGuardrail = hotBlocked
      ? { ...baseGuardrail, blocked: true, reason: "train-do-hotswap", label: "BLOCKED_BY_HOTSWAP" }
      : baseGuardrail;
    const hotFields = hotSwapped
      ? {
          activeModelSource: "train-do-hotswap",
          activeModelStorage: inMemoryHotSwap ? "vfs-memory" : "do-persisted",
          activeCertHash: (inMemoryHotSwap ? hotEntry.meta?.certHash : persistedHot?.certHash) || null,
          activeVfsVersion: inMemoryHotSwap ? hotEntry.version : persistedHot?.version ?? 1,
          hotSwappedPrediction: pred,
        }
      : { activeModelSource: "bitproof-default" };
    return {
      ...hotFields,
      ok: true,
      tier: outcome.tier,
      requestedTier: route.requestedTier,
      engine: outcome.engine,
      output: outcome.output,
      guardrail: mergedGuardrail,
      bitproof: {
        modelId: bitproofModel.modelId,
        certHash: bitproofModel.certHash,
        bytes: bitproofModel.bytes,
        multiplies: bp.multiplies,
        label: bp.label,
        score: bp.score,
      },
      engram: engramCache ? await engramCache.lookup(prompt) : null,
      externalBlockedByTaint: outcome.externalBlockedByTaint,
      guardrailBlocked: outcome.guardrailBlocked || hotBlocked || bp.label === "block",
      fallback: outcome.fallback,
      aiCalls: outcome.aiCalls,
      aiError: outcome.aiError,
      mountpoint: AI_VFS_MOUNTPOINT,
      mountVersion: registry.get("ai")?.version ?? 0,
      bootedAt: registry.bootedAt,
      zeroGuestCodeChanges: true,
      ms: roundMs(clockMs() - started),
    };
  } catch (cause) {
    return {
      ok: false,
      tier: null,
      requestedTier: null,
      engine: null,
      output: "",
      guardrail: mount.guardrail,
      engram: null,
      externalBlockedByTaint: false,
      guardrailBlocked: false,
      fallback: null,
      aiCalls: mount.aiCalls,
      error: String(cause?.code ?? "ERR_AI_VFS"),
      errorMessage: String(cause?.message ?? cause),
      mountpoint: AI_VFS_MOUNTPOINT,
      mountVersion: registry.get("ai")?.version ?? 0,
      bootedAt: registry.bootedAt,
      zeroGuestCodeChanges: true,
      ms: roundMs(clockMs() - started),
    };
  }
}

function clampEngramCacheBytes(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) {return ENGRAM_DEFAULT_CACHE_BYTES;}
  return Math.max(ENGRAM_MIN_CACHE_BYTES, Math.min(ENGRAM_MAX_CACHE_BYTES, Math.floor(n)));
}

function fnv1a32(str, seed = 0x811c9dc5) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function synthesizeEngramPage(pageIndex, pageBytes = ENGRAM_PAGE_BYTES) {
  const buf = new Uint8Array(pageBytes);
  let state = (0x9e3779b9 ^ Math.imul(pageIndex + 1, 0x85ebca6b)) >>> 0;
  for (let i = 0; i < pageBytes; i += 4) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    buf[i] = state & 0xff;
    if (i + 1 < pageBytes) {buf[i + 1] = (state >>> 8) & 0xff;}
    if (i + 2 < pageBytes) {buf[i + 2] = (state >>> 16) & 0xff;}
    if (i + 3 < pageBytes) {buf[i + 3] = (state >>> 24) & 0xff;}
  }
  return buf;
}

export class EngramPageCache {
  constructor({
    bucket = null,
    key = ENGRAM_R2_KEY,
    maxBytes = ENGRAM_DEFAULT_CACHE_BYTES,
    pageBytes = ENGRAM_PAGE_BYTES,
    totalPages = ENGRAM_TABLE_PAGES,
  } = {}) {
    this.bucket = bucket;
    this.key = String(key || ENGRAM_R2_KEY);
    this.maxBytes = clampEngramCacheBytes(maxBytes);
    this.pageBytes = Math.max(4096, Math.min(ENGRAM_PAGE_BYTES, Math.floor(Number(pageBytes) || ENGRAM_PAGE_BYTES)));
    this.totalPages = Math.max(16, Math.floor(Number(totalPages) || ENGRAM_TABLE_PAGES));
    this.pages = new Map();
    this.residentBytes = 0;
    this.hits = 0;
    this.misses = 0;
    this.evictions = 0;
    this.r2RangeReads = 0;
    this.r2RangeBytes = 0;
    this.r2Hits = 0;
    this.syntheticFallbacks = 0;
    this.totalLookups = 0;
  }

  get maxPages() {
    return Math.max(1, Math.floor(this.maxBytes / this.pageBytes));
  }

  touch(pageIndex, bytes) {
    if (this.pages.has(pageIndex)) {
      const existing = this.pages.get(pageIndex);
      this.pages.delete(pageIndex);
      this.pages.set(pageIndex, existing);
      return existing;
    }
    while (this.residentBytes + bytes.byteLength > this.maxBytes && this.pages.size > 0) {
      const oldestKey = this.pages.keys().next().value;
      const oldest = this.pages.get(oldestKey);
      this.pages.delete(oldestKey);
      this.residentBytes -= oldest.byteLength;
      this.evictions += 1;
    }
    this.pages.set(pageIndex, bytes);
    this.residentBytes += bytes.byteLength;
    return bytes;
  }

  async loadPage(pageIndex) {
    const idx = ((Math.floor(Number(pageIndex) || 0) % this.totalPages) + this.totalPages) % this.totalPages;
    if (this.pages.has(idx)) {
      this.hits += 1;
      return { pageIndex: idx, bytes: this.touch(idx), source: "lru-hit" };
    }
    this.misses += 1;
    let bytes = null;
    let source = "synthetic-fallback";
    if (this.bucket && typeof this.bucket.get === "function") {
      try {
        const offset = idx * this.pageBytes;
        const obj = await this.bucket.get(this.key, { range: { offset, length: this.pageBytes } });
        this.r2RangeReads += 1;
        if (obj && typeof obj.arrayBuffer === "function") {
          const raw = new Uint8Array(await obj.arrayBuffer());
          if (raw.byteLength > 0) {
            bytes = raw.byteLength === this.pageBytes ? raw : raw.slice(0, this.pageBytes);
            this.r2RangeBytes += bytes.byteLength;
            this.r2Hits += 1;
            source = "r2-range";
          }
        }
      } catch {
      }
    }
    if (!bytes) {
      this.syntheticFallbacks += 1;
      bytes = synthesizeEngramPage(idx, this.pageBytes);
    }
    this.touch(idx, bytes);
    return { pageIndex: idx, bytes, source };
  }

  async lookup(queryText, { heads = ENGRAM_HEADS } = {}) {
    const started = clockMs();
    const text = String(queryText ?? "").trim();
    const tokens = tokenize(text);
    const ngrams = [];
    for (let i = 0; i < tokens.length; i += 1) {
      ngrams.push(tokens[i]);
      if (i + 1 < tokens.length) {
        ngrams.push(tokens[i] + "_" + tokens[i + 1]);
      }
    }
    if (ngrams.length === 0) {
      ngrams.push("empty");
    }
    const cappedNgrams = ngrams.slice(0, 12);
    const numHeads = Math.max(1, Math.min(8, Math.floor(Number(heads) || ENGRAM_HEADS)));
    const headDim = 8;
    const accum = new Int32Array(headDim);
    const touchedPages = [];
    const topSlots = [];

    for (const ng of cappedNgrams) {
      for (let h = 0; h < numHeads; h += 1) {
        const hash = fnv1a32(ng, (0x811c9dc5 ^ Math.imul(h + 1, 0x9e3779b1)) >>> 0);
        const pageIndex = hash % this.totalPages;
        const loaded = await this.loadPage(pageIndex);
        const slotCount = Math.max(1, Math.floor(loaded.bytes.byteLength / headDim));
        const slot = (hash >>> 8) % slotCount;
        const base = slot * headDim;
        let energy = 0;
        for (let d = 0; d < headDim; d += 1) {
          const raw = loaded.bytes[base + d] ?? 0;
          const signed = raw > 127 ? raw - 256 : raw;
          accum[d] += signed;
          energy += Math.abs(signed);
        }
        touchedPages.push({ pageIndex, source: loaded.source });
        if (topSlots.length < 8) {
          topSlots.push({ ngram: ng, head: h, pageIndex, slot, energy, source: loaded.source });
        }
      }
    }
    this.totalLookups += 1;
    return {
      ok: true,
      query: text.slice(0, 160),
      ngrams: cappedNgrams.length,
      heads: numHeads,
      embeddingInt8: Array.from(accum, (v) => clampInt(Math.round(v / Math.max(1, cappedNgrams.length)), 127)),
      topSlots,
      pagesTouched: new Set(touchedPages.map((p) => p.pageIndex)).size,
      lookupMs: roundMs(clockMs() - started),
      cache: this.stats(),
    };
  }

  stats() {
    const total = this.hits + this.misses;
    return {
      key: this.key,
      r2Bound: Boolean(this.bucket && typeof this.bucket.get === "function"),
      pageBytes: this.pageBytes,
      totalPages: this.totalPages,
      maxBytes: this.maxBytes,
      maxPages: this.maxPages,
      residentBytes: this.residentBytes,
      residentPages: this.pages.size,
      bounded: this.residentBytes <= this.maxBytes,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      hitRate: total > 0 ? Math.round((this.hits / total) * 1000) / 1000 : 0,
      r2RangeReads: this.r2RangeReads,
      r2RangeBytes: this.r2RangeBytes,
      r2Hits: this.r2Hits,
      syntheticFallbacks: this.syntheticFallbacks,
      totalLookups: this.totalLookups,
    };
  }

  clear() {
    this.pages.clear();
    this.residentBytes = 0;
  }
}

function synthesizeGhostRange(offset, length) {
  const out = new Uint8Array(length);
  let pos = 0;
  while (pos < length) {
    const absPos = offset + pos;
    const pageIndex = Math.floor(absPos / PAGE_STORE_PAGE_BYTES);
    const inPage = absPos - pageIndex * PAGE_STORE_PAGE_BYTES;
    const chunk = Math.min(length - pos, PAGE_STORE_PAGE_BYTES - inPage);
    let state = (Math.imul(pageIndex + 1, 0x9e3779b1) ^ 0x85ebca6b ^ (inPage >>> 2)) >>> 0;
    for (let i = 0; i < chunk; i += 1) {
      const bytePos = inPage + i;
      state = (Math.imul(state ^ (bytePos & 0xff), 0x27d4eb2d) + 0x165667b1) >>> 0;
      out[pos + i] = (state >>> 16) & 0xff;
    }
    pos += chunk;
  }
  return out;
}

export class BoundedR2PageStore {
  constructor({
    bucket = null,
    key = PAGE_STORE_R2_KEY,
    pageBytes = PAGE_STORE_PAGE_BYTES,
    totalPages = PAGE_STORE_TOTAL_PAGES,
    strict = false,
  } = {}) {
    this.bucket = bucket;
    this.key = String(key || PAGE_STORE_R2_KEY);
    this.pageBytes = Math.max(512, Math.min(65_536, Math.floor(Number(pageBytes) || PAGE_STORE_PAGE_BYTES)));
    this.totalPages = Math.max(64, Math.floor(Number(totalPages) || PAGE_STORE_TOTAL_PAGES));
    this.totalBytes = this.pageBytes * this.totalPages;
    this.strict = Boolean(strict);
    this.r2KeyMissing = false;
    this.resetStats();
  }

  resetStats() {
    this.logicalReads = 0;
    this.physicalR2Reads = 0;
    this.syntheticPageReads = 0;
    this.bytesTransferred = 0;
    this.uniquePages = new Set();
    this.lastOffset = 0;
    this.lastLength = 0;
  }

  async readRange(offset, length) {
    const start = Math.max(0, Math.floor(Number(offset) || 0));
    if (start >= this.totalBytes) {
      return new Uint8Array(0);
    }
    const requested = Math.max(0, Math.floor(Number(length) || this.pageBytes));
    const bounded = Math.min(requested, PAGE_STORE_MAX_READ_BYTES, this.totalBytes - start);
    if (bounded <= 0) {
      return new Uint8Array(0);
    }
    this.logicalReads += 1;
    this.lastOffset = start;
    this.lastLength = bounded;
    const firstPage = Math.floor(start / this.pageBytes);
    const lastPage = Math.floor((start + bounded - 1) / this.pageBytes);
    for (let p = firstPage; p <= lastPage; p += 1) {
      if (this.uniquePages.size < 65_536) {
        this.uniquePages.add(p);
      }
    }
    if (!this.r2KeyMissing && this.bucket && typeof this.bucket.get === "function") {
      try {
        const obj = await this.bucket.get(this.key, { range: { offset: start, length: bounded } });
        if (!obj) {
          this.r2KeyMissing = true;
        } else if (typeof obj.arrayBuffer === "function") {
          const raw = new Uint8Array(await obj.arrayBuffer());
          if (raw.byteLength > 0) {
            const slice = raw.byteLength === bounded ? raw : raw.slice(0, bounded);
            this.physicalR2Reads += 1;
            this.bytesTransferred += slice.byteLength;
            return slice;
          }
        }
      } catch (err) {
        this.r2KeyMissing = true;
        if (this.strict) {
          throw aiErr("EIO", `strict R2 page read failed for ${this.key}: ${String(err?.message || err)}`);
        }
      }
    }
    if (this.strict) {
      throw aiErr("EIO", `strict R2 backing object unavailable: ${this.key}`);
    }
    this.syntheticPageReads += 1;
    const bytes = synthesizeGhostRange(start, bounded);
    this.bytesTransferred += bytes.byteLength;
    return bytes;
  }

  stats() {
    return {
      key: this.key,
      strict: this.strict,
      r2Bound: Boolean(this.bucket && typeof this.bucket.get === "function"),
      backingFileBytes: this.totalBytes,
      backingFileMiB: Math.round((this.totalBytes / (1024 * 1024)) * 100) / 100,
      pageBytes: this.pageBytes,
      totalPages: this.totalPages,
      maxReadBytes: PAGE_STORE_MAX_READ_BYTES,
      logicalReads: this.logicalReads,
      physicalR2Reads: this.physicalR2Reads,
      syntheticPageReads: this.syntheticPageReads,
      bytesTransferred: this.bytesTransferred,
      uniquePagesTouched: this.uniquePages.size,
      lastOffset: this.lastOffset,
      lastLength: this.lastLength,
      boundedNoMaterialize: true,
    };
  }
}

function normalizePlan9Path(raw) {
  const parts = String(raw || "/")
    .replaceAll("\\", "/")
    .split("/")
    .filter((p) => p && p !== ".");
  return "/" + parts.join("/");
}

export class AiPlan9Fs {
  constructor({ env = null, lattice = null, maxCacheBytes = ENGRAM_DEFAULT_CACHE_BYTES } = {}) {
    this.env = env;
    this.lattice = lattice;
    this.engram = new EngramPageCache({
      bucket: env?.SPORE_BINS || null,
      maxBytes: maxCacheBytes,
    });
    this.pageStore = new BoundedR2PageStore({
      bucket: env?.SPORE_BINS || null,
    });
    this.version = 1;
    this.pending = null;
    this.lastEngramResult = JSON.stringify({ ok: true, ready: true, cache: this.engram.stats() }, null, 2) + "\n";
    this.lastPrompt = "";
    this.lastAiResult = null;
  }

  statusJson() {
    return (
      JSON.stringify(
        {
          mountpoint: AI_VFS_MOUNTPOINT,
          tiers: [AI_TIERS.LOCAL, AI_TIERS.OFFLOAD],
          engram: this.engram.stats(),
          pages: this.pageStore.stats(),
          lastTier: this.lastAiResult?.tier || null,
          externalBlockedByTaint: Boolean(this.lastAiResult?.externalBlockedByTaint),
          endpoints: [
            "/mnt/ai/status",
            "/mnt/ai/prompt",
            "/mnt/ai/route",
            "/mnt/ai/guardrail",
            "/mnt/ai/out",
            "/mnt/ai/engram/query",
            "/mnt/ai/engram/result",
            "/mnt/ai/engram/stats",
            "/mnt/ai/pages/ghost.bin",
            "/mnt/ai/pages/stats",
            "/mnt/ai/pages/reset",
          ],
        },
        null,
        2
      ) + "\n"
    );
  }

  readmeText() {
    return [
      "Spore Plan 9 /mnt/ai Hybrid Inference + R2-Streamed Engram LRU (2-4 MiB bounded)",
      "Usage:",
      "  printf 'kernel taint lattice' > /mnt/ai/engram/query",
      "  cat /mnt/ai/engram/result",
      "  cat /mnt/ai/engram/stats",
      "  printf 'summarize workspace' > /mnt/ai/prompt && cat /mnt/ai/out",
      "",
    ].join("\n");
  }

  roHandle(text) {
    const bytes = ENGRAM_ENC.encode(String(text || ""));
    const version = this.version;
    return {
      read(offset, length) {
        const start = Math.max(0, Number(offset) || 0);
        if (start >= bytes.byteLength) {return new Uint8Array(0);}
        const end = Math.min(bytes.byteLength, start + Math.max(0, Number(length) || bytes.byteLength));
        return bytes.slice(start, end);
      },
      write() {
        throw aiErr("EACCES", "read-only /mnt/ai file");
      },
      getattr() {
        return { type: "file", mode: 0o444, size: bytes.byteLength, mtimeMs: Date.now(), version };
      },
      setattr() {},
      close() {},
    };
  }

  readTextForPath(p) {
    if (p === "/README") {return this.readmeText();}
    if (p === "/status") {return this.statusJson();}
    if (p === "/engram/stats") {return JSON.stringify(this.engram.stats(), null, 2) + "\n";}
    if (p === "/engram/result" || /^\/engram\/result\.\d+\.json$/.test(p)) {return this.lastEngramResult;}
    if (p === "/pages/stats") {return JSON.stringify(this.pageStore.stats(), null, 2) + "\n";}
    if (p === "/route") {
      return (
        JSON.stringify(
          {
            tier: this.lastAiResult?.tier || null,
            requestedTier: this.lastAiResult?.requestedTier || null,
            engine: this.lastAiResult?.engine || null,
            externalBlockedByTaint: Boolean(this.lastAiResult?.externalBlockedByTaint),
            guardrailBlocked: Boolean(this.lastAiResult?.guardrailBlocked),
          },
          null,
          2
        ) + "\n"
      );
    }
    if (p === "/guardrail") {
      return JSON.stringify(this.lastAiResult?.guardrail || { label: "idle" }, null, 2) + "\n";
    }
    if (p === "/out" || /^\/out\.\d+\.json$/.test(p)) {
      return JSON.stringify(this.lastAiResult || { ok: true, output: "" }, null, 2) + "\n";
    }
    return null;
  }

  async getattr(rawPath) {
    if (this.pending) {await this.pending;}
    const p = normalizePlan9Path(rawPath);
    const now = Date.now();
    if (p === "/" || p === "/engram" || p === "/pages") {
      return { type: "dir", mode: 0o755, size: 0, mtimeMs: now };
    }
    if (p === "/pages/ghost.bin") {
      return { type: "file", mode: 0o444, size: this.pageStore.totalBytes, mtimeMs: now, version: this.version };
    }
    if (p === "/prompt" || p === "/engram/query" || p === "/pages/reset") {
      return { type: "file", mode: 0o666, size: 0, mtimeMs: now, version: this.version };
    }
    const text = this.readTextForPath(p);
    if (text !== null) {
      return { type: "file", mode: 0o444, size: ENGRAM_ENC.encode(text).byteLength, mtimeMs: now, version: this.version };
    }
    throw aiErr("ENOENT", p);
  }

  readdir(rawPath) {
    const p = normalizePlan9Path(rawPath);
    if (p === "/") {
      return [
        { name: "README", type: "file" },
        { name: "status", type: "file" },
        { name: "prompt", type: "file" },
        { name: "route", type: "file" },
        { name: "guardrail", type: "file" },
        { name: "out", type: "file" },
        { name: "engram", type: "dir" },
        { name: "pages", type: "dir" },
      ];
    }
    if (p === "/engram") {
      return [
        { name: "query", type: "file" },
        { name: "result", type: "file" },
        { name: "stats", type: "file" },
      ];
    }
    if (p === "/pages") {
      return [
        { name: "ghost.bin", type: "file" },
        { name: "stats", type: "file" },
        { name: "reset", type: "file" },
      ];
    }
    throw aiErr("ENOENT", p);
  }

  async open(rawPath) {
    if (this.pending) {await this.pending;}
    const p = normalizePlan9Path(rawPath);
    if (p === "/pages/ghost.bin") {
      const store = this.pageStore;
      const version = this.version;
      return {
        async read(offset, length) {
          return store.readRange(offset, length);
        },
        write() {
          throw aiErr("EACCES", "read-only /mnt/ai/pages/ghost.bin");
        },
        getattr() {
          return { type: "file", mode: 0o444, size: store.totalBytes, mtimeMs: Date.now(), version };
        },
        setattr() {},
        async close() {},
      };
    }
    if (p === "/pages/reset") {
      const self = this;
      return {
        read() {
          return new Uint8Array(0);
        },
        write(_offset, data) {
          self.pageStore.resetStats();
          self.version += 1;
          const buf = data instanceof Uint8Array ? data : ENGRAM_ENC.encode(String(data || ""));
          return buf.byteLength;
        },
        flush() {},
        getattr() {
          return { type: "file", mode: 0o666, size: 0, mtimeMs: Date.now(), version: self.version };
        },
        setattr() {},
        async close() {},
      };
    }
    if (p === "/engram/query" || p === "/prompt") {
      const self = this;
      const chunks = [];
      let committed = false;
      const commit = () => {
        if (committed) {return;}
        committed = true;
        const totalLen = chunks.reduce((acc, c) => acc + c.byteLength, 0);
        const merged = new Uint8Array(totalLen);
        let pos = 0;
        for (const c of chunks) {
          merged.set(c, pos);
          pos += c.byteLength;
        }
        const body = ENGRAM_DEC.decode(merged).trim();
        if (!body) {return;}
        self.pending = (async () => {
          try {
            if (p === "/engram/query") {
              const res = await self.engram.lookup(body);
              self.lastEngramResult = JSON.stringify(res, null, 2) + "\n";
            } else {
              self.lastPrompt = body;
              self.lastAiResult = await runHybridAiVfs({
                env: self.env,
                prompt: body,
                mode: "auto",
                lattice: self.lattice,
              });
            }
          } catch (err) {
            if (p === "/engram/query") {
              self.lastEngramResult = JSON.stringify({ ok: false, error: String(err?.message || err) }) + "\n";
            }
          } finally {
            self.version += 1;
            self.pending = null;
          }
        })();
      };
      return {
        read() {
          return new Uint8Array(0);
        },
        write(_offset, data) {
          const buf = data instanceof Uint8Array ? data : ENGRAM_ENC.encode(String(data || ""));
          chunks.push(buf.slice());
          return buf.byteLength;
        },
        flush() {
          commit();
          return self.pending;
        },
        getattr() {
          return { type: "file", mode: 0o666, size: 0, mtimeMs: Date.now(), version: self.version };
        },
        setattr() {},
        close() {
          commit();
          return self.pending;
        },
      };
    }
    const text = this.readTextForPath(p);
    if (text !== null) {
      return this.roHandle(text);
    }
    throw aiErr("ENOENT", p);
  }
}
