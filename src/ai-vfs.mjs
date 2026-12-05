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
});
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
