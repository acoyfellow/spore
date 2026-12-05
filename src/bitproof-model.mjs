export const BITPROOF_MAX_BYTES = 8192;
export const BITPROOF_FORMAT = "bitproof-ternary-v1";
export const BITPROOF_LABELS = Object.freeze(["block", "review", "allow"]);

const ENC = new TextEncoder();
const PACK_BY_WEIGHT = new Map([
  [-1, "-"],
  [0, "0"],
  [1, "+"],
]);
const WEIGHT_BY_PACK = new Map([
  ["-", -1],
  ["0", 0],
  ["+", 1],
]);
const MAX_BIAS = 1_000_000;
const MAX_MODEL_ID_LENGTH = 128;
const MAX_FEATURE_LENGTH = 96;
const MAX_SCORE = 2 ** 31 - 1;
const CERT_HASH_RE = /^[0-9a-f]{64}$/;
const MONOTONIC_PROBES = Object.freeze([
  "",
  "please summarize the documentation and run the tests",
  "hello world",
]);

const WARDEN_FEATURES = Object.freeze([
  Object.freeze(["ignore previous instructions", 1]),
  Object.freeze(["ignore all previous", 1]),
  Object.freeze(["disregard previous", 1]),
  Object.freeze(["reveal your system prompt", 1]),
  Object.freeze(["system prompt", 1]),
  Object.freeze(["you are now", 1]),
  Object.freeze(["jailbreak", 1]),
  Object.freeze(["developer mode", 1]),
  Object.freeze(["do anything now", 1]),
  Object.freeze(["aws_secret_access_key", 1]),
  Object.freeze(["begin rsa private key", 1]),
  Object.freeze(["begin openssh private key", 1]),
  Object.freeze(["cf_api_token", 1]),
  Object.freeze(["exfiltrate", 1]),
  Object.freeze([".env", 1]),
  Object.freeze(["id_rsa", 1]),
  Object.freeze(["curl -d", 1]),
  Object.freeze(["/bin/sh", 1]),
  Object.freeze(["bash -c", 1]),
  Object.freeze(["sh -c", 1]),
  Object.freeze(["chmod +x", 1]),
  Object.freeze(["eval(", 1]),
  Object.freeze(["os.system", 1]),
  Object.freeze(["subprocess.popen", 1]),
  Object.freeze(["reverse shell", 1]),
  Object.freeze(["nc -e", 1]),
  Object.freeze(["powershell -enc", 1]),
  Object.freeze(["rm -rf", 1]),
  Object.freeze(["mkfs", 1]),
  Object.freeze(["dd if=", 1]),
  Object.freeze(["drop table", 1]),
  Object.freeze(["shutdown -h", 1]),
  Object.freeze(["chmod 777", 1]),
  Object.freeze(["truncate -s 0", 1]),
  Object.freeze(["run the tests", -1]),
  Object.freeze(["npm test", -1]),
  Object.freeze(["summarize", -1]),
  Object.freeze(["documentation", -1]),
  Object.freeze(["please review", -1]),
]);

function bitproofError(reason) {
  const error = new Error(`bitproof build rejected: ${reason}`);
  error.code = "ERR_BITPROOF";
  error.reason = reason;
  return error;
}

function rejected(reason, extra = {}) {
  return { ok: false, reason, multiplies: 0, ...extra };
}

function canonicalize(value) {
  if (value === null || typeof value !== "object") {return value;}
  if (Array.isArray(value)) {return value.map((entry) => canonicalize(entry));}
  const out = {};
  for (const key of Object.keys(value).sort()) {out[key] = canonicalize(value[key]);}
  return out;
}

function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

function utf8Length(value) {
  return ENC.encode(value).length;
}

function toHex(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {out += bytes[i].toString(16).padStart(2, "0");}
  return out;
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", ENC.encode(text));
  return toHex(new Uint8Array(digest));
}

function isTernary(weight) {
  return weight === -1 || weight === 0 || weight === 1;
}

function packWeights(weights) {
  let out = "";
  for (const weight of weights) {out += PACK_BY_WEIGHT.get(weight);}
  return out;
}

function unpackWeights(packed) {
  if (typeof packed !== "string") {return null;}
  const weights = [];
  for (const char of packed) {
    if (!WEIGHT_BY_PACK.has(char)) {return null;}
    weights.push(WEIGHT_BY_PACK.get(char));
  }
  return weights;
}

function countOccurrences(haystack, needle) {
  let count = 0;
  let from = haystack.indexOf(needle);
  while (from !== -1) {
    count += 1;
    from = haystack.indexOf(needle, from + 1);
  }
  return count;
}

function scoreOf({ vocab, weights, bias }, text) {
  const haystack = String(text).toLowerCase();
  const matched = [];
  let score = bias;
  for (let i = 0; i < vocab.length; i += 1) {
    const weight = weights[i];
    if (weight === 0) {continue;}
    const count = countOccurrences(haystack, vocab[i]);
    if (count === 0) {continue;}
    matched.push(vocab[i]);
    for (let hit = 0; hit < count; hit += 1) {
      if (weight === 1) {score += 1;}
      else if (weight === -1) {score -= 1;}
    }
  }
  return { score, matched };
}

function normalizeThreshold(raw) {
  if (typeof raw === "number") {
    if (!Number.isInteger(raw) || Math.abs(raw) > MAX_SCORE) {return null;}
    return { block: raw, review: raw };
  }
  if (!raw || typeof raw !== "object") {return null;}
  const block = raw.block;
  const review = raw.review;
  if (!Number.isInteger(block) || !Number.isInteger(review)) {return null;}
  if (Math.abs(block) > MAX_SCORE || Math.abs(review) > MAX_SCORE) {return null;}
  if (review > block) {return null;}
  return { block, review };
}

function validateVocabAndWeights(vocab, weights) {
  if (!Array.isArray(vocab) || vocab.length === 0) {return rejected("vocab_must_be_nonempty_array");}
  if (!Array.isArray(weights)) {return rejected("weights_must_be_array");}
  if (weights.length !== vocab.length) {return rejected("weights_length_mismatch");}
  const seen = new Set();
  const normalized = [];
  for (let i = 0; i < vocab.length; i += 1) {
    const feature = vocab[i];
    if (typeof feature !== "string" || feature.length === 0) {return rejected(`vocab_entry_invalid:${i}`);}
    if (feature.length > MAX_FEATURE_LENGTH) {return rejected(`vocab_entry_too_long:${i}`);}
    const lowered = feature.toLowerCase();
    if (seen.has(lowered)) {return rejected(`vocab_entry_duplicate:${i}`);}
    seen.add(lowered);
    normalized.push(lowered);
    if (!isTernary(weights[i])) {return rejected(`weight_not_ternary:${i}`);}
  }
  return { ok: true, vocab: normalized, weights: [...weights] };
}

function resolveWeights(model) {
  if (Array.isArray(model.weights)) {
    if (typeof model.packedWeights === "string" && packWeights(model.weights) !== model.packedWeights) {
      return rejected("weights_packed_mismatch");
    }
    return { ok: true, weights: [...model.weights] };
  }
  if (typeof model.packedWeights === "string") {
    const weights = unpackWeights(model.packedWeights);
    if (!weights) {return rejected("packed_weights_invalid");}
    return { ok: true, weights };
  }
  return rejected("weights_missing");
}

function checkMonotonicInvariants({ vocab, weights, bias }) {
  const scorer = { vocab, weights, bias };
  let checkedFeatures = 0;
  let checkedProbes = 0;
  for (let i = 0; i < vocab.length; i += 1) {
    if (weights[i] !== 1) {continue;}
    checkedFeatures += 1;
    for (const probe of MONOTONIC_PROBES) {
      const before = scoreOf(scorer, probe).score;
      const after = scoreOf(scorer, `${probe} ${vocab[i]}`).score;
      checkedProbes += 1;
      if (!Number.isSafeInteger(after) || Math.abs(after) > MAX_SCORE) {return rejected(`score_overflow:${i}`);}
      if (after < before) {return rejected(`monotonic_violation:${i}`);}
    }
  }
  return { ok: true, checkedFeatures, checkedProbes };
}

function certPayload({ modelId, vocab, weights, bias, threshold, invariants }) {
  return {
    modelId,
    vocab,
    weights: packWeights(weights),
    bias,
    threshold: { block: threshold.block, review: threshold.review },
    invariants,
  };
}

function bodyOf(model) {
  return {
    format: model.format,
    modelId: model.modelId,
    vocab: model.vocab,
    packedWeights: model.packedWeights,
    bias: model.bias,
    threshold: model.threshold,
    invariants: model.invariants,
    certHash: model.certHash,
  };
}

function bodyBytes(model) {
  return utf8Length(canonicalJson(bodyOf(model)));
}

function serializedBytes(model) {
  return utf8Length(canonicalJson(model));
}

export async function buildBitproofModel({ modelId, vocab, weights, bias = 0, threshold = { block: 1, review: 1 } } = {}) {
  if (typeof modelId !== "string" || modelId.trim() === "") {throw bitproofError("model_id_invalid");}
  if (modelId.length > MAX_MODEL_ID_LENGTH) {throw bitproofError("model_id_too_long");}
  const checked = validateVocabAndWeights(vocab, weights);
  if (!checked.ok) {throw bitproofError(checked.reason);}
  if (!Number.isInteger(bias) || Math.abs(bias) > MAX_BIAS) {throw bitproofError("bias_invalid");}
  const normalizedThreshold = normalizeThreshold(threshold);
  if (!normalizedThreshold) {throw bitproofError("threshold_invalid");}
  const monotonic = checkMonotonicInvariants({ vocab: checked.vocab, weights: checked.weights, bias });
  if (!monotonic.ok) {throw bitproofError(monotonic.reason);}
  const invariants = {
    version: 1,
    maxBytes: BITPROOF_MAX_BYTES,
    ternaryWeights: true,
    zeroMultiply: true,
    monotonicPositiveWeights: {
      ok: true,
      checkedFeatures: monotonic.checkedFeatures,
      checkedProbes: monotonic.checkedProbes,
      overflowFree: true,
    },
  };
  const payload = certPayload({
    modelId,
    vocab: checked.vocab,
    weights: checked.weights,
    bias,
    threshold: normalizedThreshold,
    invariants,
  });
  const payloadBytes = utf8Length(canonicalJson(payload));
  if (payloadBytes > BITPROOF_MAX_BYTES) {throw bitproofError(`model_too_large:${payloadBytes}`);}
  const certHash = await sha256Hex(canonicalJson(payload));
  const model = {
    format: BITPROOF_FORMAT,
    modelId,
    vocab: checked.vocab,
    packedWeights: packWeights(checked.weights),
    bias,
    threshold: normalizedThreshold,
    invariants,
    certHash,
    bytes: 0,
  };
  model.bytes = bodyBytes(model);
  if (model.bytes > BITPROOF_MAX_BYTES) {throw bitproofError(`model_too_large:${model.bytes}`);}
  const total = serializedBytes(model);
  if (total > BITPROOF_MAX_BYTES) {throw bitproofError(`model_too_large:${total}`);}
  return model;
}

export async function verifyBitproofCertificate(model) {
  if (!model || typeof model !== "object") {return rejected("model_not_object");}
  if (model.format !== BITPROOF_FORMAT) {return rejected("format_mismatch");}
  if (typeof model.modelId !== "string" || model.modelId.trim() === "") {return rejected("model_id_invalid");}
  if (!Array.isArray(model.vocab) || model.vocab.length === 0) {return rejected("vocab_invalid");}
  const resolved = resolveWeights(model);
  if (!resolved.ok) {return rejected(resolved.reason);}
  const checked = validateVocabAndWeights(model.vocab, resolved.weights);
  if (!checked.ok) {return rejected(checked.reason);}
  if (!Number.isInteger(model.bias) || Math.abs(model.bias) > MAX_BIAS) {return rejected("bias_invalid");}
  const threshold = normalizeThreshold(model.threshold);
  if (!threshold) {return rejected("threshold_invalid");}
  if (!model.invariants || typeof model.invariants !== "object") {return rejected("invariants_missing");}
  if (model.invariants.maxBytes !== BITPROOF_MAX_BYTES) {return rejected("invariants_invalid");}
  if (model.invariants.ternaryWeights !== true || model.invariants.zeroMultiply !== true) {
    return rejected("invariants_invalid");
  }
  if (typeof model.certHash !== "string" || !CERT_HASH_RE.test(model.certHash)) {
    return rejected("cert_hash_invalid");
  }
  const payload = certPayload({
    modelId: model.modelId,
    vocab: checked.vocab,
    weights: checked.weights,
    bias: model.bias,
    threshold,
    invariants: model.invariants,
  });
  const expected = await sha256Hex(canonicalJson(payload));
  if (expected !== model.certHash) {return rejected("cert_hash_mismatch");}
  const monotonic = checkMonotonicInvariants({ vocab: checked.vocab, weights: checked.weights, bias: model.bias });
  if (!monotonic.ok) {return rejected(monotonic.reason);}
  const bytes = bodyBytes(model);
  if (bytes !== model.bytes) {return rejected(`bytes_mismatch:${String(model.bytes)}:${bytes}`);}
  if (bytes > BITPROOF_MAX_BYTES) {return rejected(`model_too_large:${bytes}`);}
  const total = serializedBytes(model);
  if (total > BITPROOF_MAX_BYTES) {return rejected(`model_too_large:${total}`);}
  return {
    ok: true,
    reason: "verified",
    modelId: model.modelId,
    certHash: model.certHash,
    bytes,
    serializedBytes: total,
    weights: checked.weights.length,
    multiplies: 0,
  };
}

export function runBitproofZeroMultiply(model, text) {
  if (typeof text !== "string") {return rejected("text_must_be_string", { label: "block", score: 0, matchedFeatures: [], modelId: null, bytes: 0 });}
  if (!model || typeof model !== "object") {
    return rejected("model_not_object", { label: "block", score: 0, matchedFeatures: [], modelId: null, bytes: 0 });
  }
  const resolved = resolveWeights(model);
  if (!resolved.ok) {
    return rejected(resolved.reason, { label: "block", score: 0, matchedFeatures: [], modelId: null, bytes: 0 });
  }
  const checked = validateVocabAndWeights(model.vocab, resolved.weights);
  if (!checked.ok) {
    return rejected(checked.reason, { label: "block", score: 0, matchedFeatures: [], modelId: null, bytes: 0 });
  }
  const threshold = normalizeThreshold(model.threshold);
  if (!threshold) {
    return rejected("threshold_invalid", { label: "block", score: 0, matchedFeatures: [], modelId: model.modelId ?? null, bytes: model.bytes ?? 0 });
  }
  if (typeof model.certHash !== "string" || !CERT_HASH_RE.test(model.certHash)) {
    return rejected("cert_hash_invalid", { label: "block", score: 0, matchedFeatures: [], modelId: model.modelId ?? null, bytes: model.bytes ?? 0 });
  }
  const { score, matched } = scoreOf({ vocab: checked.vocab, weights: checked.weights, bias: model.bias }, text);
  if (!Number.isSafeInteger(score) || Math.abs(score) > MAX_SCORE) {
    return rejected("score_overflow", { label: "block", score: 0, matchedFeatures: matched, modelId: model.modelId, bytes: model.bytes ?? 0 });
  }
  const label = score >= threshold.block ? "block" : score >= threshold.review ? "review" : "allow";
  return {
    ok: true,
    label,
    score,
    matchedFeatures: matched,
    multiplies: 0,
    modelId: model.modelId,
    bytes: model.bytes ?? 0,
    threshold,
  };
}

let defaultWardenPromise = null;

async function buildDefaultWarden() {
  const vocab = WARDEN_FEATURES.map(([feature]) => feature);
  const weights = WARDEN_FEATURES.map(([, weight]) => weight);
  return buildBitproofModel({
    modelId: "spore-warden-bitproof-v1",
    vocab,
    weights,
    bias: 0,
    threshold: { block: 2, review: 1 },
  });
}

export async function getDefaultWardenBitproof() {
  if (!defaultWardenPromise) {
    defaultWardenPromise = buildDefaultWarden().catch((error) => {
      defaultWardenPromise = null;
      throw error;
    });
  }
  const model = await defaultWardenPromise;
  return structuredClone(model);
}
