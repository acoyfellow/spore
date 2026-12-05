import { HotSwapVfsRegistry } from '../vfs-registry.mjs';

export const TRAIN_DEFAULT_DATASET = Object.freeze([
  { text: 'leaked api key in public repo', label: 1 },
  { text: 'unauthorized root login from unknown ip', label: 1 },
  { text: 'ssh brute force attack detected', label: 1 },
  { text: 'malware beacon exfiltrating secrets', label: 1 },
  { text: 'suspicious privilege escalation on host', label: 1 },
  { text: 'exposed secret token in logs', label: 1 },
  { text: 'ransomware encrypting shared drive', label: 1 },
  { text: 'phishing credential theft reported', label: 1 },
  { text: 'weekly backup completed successfully', label: 0 },
  { text: 'routine deploy finished with no errors', label: 0 },
  { text: 'scheduled certificate renewal succeeded', label: 0 },
  { text: 'health check passed on all hosts', label: 0 },
  { text: 'dashboard latency within normal range', label: 0 },
  { text: 'nightly report generated successfully', label: 0 },
  { text: 'routine patch applied with no errors', label: 0 },
  { text: 'user login from known office ip', label: 0 },
]);

const MODEL_LIMIT_BYTES = 8192;
export const TRAIN_DO_HOTSWAP_BOX = 'lab-train-do';
export const TRAIN_DO_HOTSWAP_PATH = '.spore/ai-hotswap.json';
const INTERNAL_ORIGIN = `https:${String.fromCharCode(47, 47)}spore.internal`;

function hotswapUrl(box = TRAIN_DO_HOTSWAP_BOX) {
  return `${INTERNAL_ORIGIN}/files/${TRAIN_DO_HOTSWAP_PATH}?box=${encodeURIComponent(box)}`;
}

export function inferSerializedTrainModel(record, text) {
  if (!record || !Array.isArray(record.vocab) || !Array.isArray(record.ternary)) {
    return null;
  }
  const vocab = new Map(record.vocab);
  const features = featureIndexes(text ?? '', vocab);
  const bias = Number.isFinite(record.bias) ? record.bias : 0;
  return { label: infer(record.ternary, bias, features), certHash: record.certHash || null };
}

export async function persistTrainDoModel(env, record, box = TRAIN_DO_HOTSWAP_BOX) {
  if (!env?.SPORE) {return { ok: false, error: 'env.SPORE missing' };}
  try {
    const stub = env.SPORE.get(env.SPORE.idFromName(box));
    const res = await stub.fetch(
      new Request(hotswapUrl(box), {
        method: 'PUT',
        body: JSON.stringify(record),
      }),
    );
    if (!res.ok) {return { ok: false, status: res.status };}
    return { ok: true, box, path: TRAIN_DO_HOTSWAP_PATH };
  } catch (err) {
    return { ok: false, error: String(err?.message ?? err) };
  }
}

export async function loadPersistedTrainDoModel(env, box = TRAIN_DO_HOTSWAP_BOX) {
  if (!env?.SPORE) {return null;}
  try {
    const stub = env.SPORE.get(env.SPORE.idFromName(box));
    const res = await stub.fetch(new Request(hotswapUrl(box), { method: 'GET' }));
    if (!res.ok) {return null;}
    const parsed = JSON.parse(await res.text());
    if (!parsed || !Array.isArray(parsed.vocab) || !Array.isArray(parsed.ternary) || typeof parsed.certHash !== 'string') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function tokenize(text) {
  return String(text).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function validateDataset(dataset) {
  if (!Array.isArray(dataset) || dataset.length === 0) {
    throw new Error('dataset must be a non-empty array');
  }
  for (const row of dataset) {
    if (!row || typeof row.text !== 'string' || (row.label !== 0 && row.label !== 1)) {
      throw new Error('dataset rows need text and label 0|1');
    }
  }
}

function buildVocab(dataset) {
  const vocab = new Map();
  for (const row of dataset) {
    for (const token of tokenize(row.text)) {
      if (!vocab.has(token)) {vocab.set(token, vocab.size);}
    }
  }
  return vocab;
}

function featureIndexes(text, vocab) {
  return [...new Set(tokenize(text))].map((t) => vocab.get(t)).filter((i) => i !== undefined);
}

function trainPerceptron(rows, vocabSize, epochs) {
  const weights = new Float64Array(vocabSize);
  let bias = 0;
  for (let e = 0; e < epochs; e++) {
    for (const { features, y } of rows) {
      let score = bias;
      for (const i of features) {score += weights[i];}
      const predicted = score > 0 ? 1 : -1;
      if (predicted !== y) {
        for (const i of features) {weights[i] += y;}
        bias += y;
      }
    }
  }
  return { weights, bias };
}

function quantizeTernary(weights) {
  let sum = 0;
  for (const w of weights) {sum += Math.abs(w);}
  const threshold = weights.length > 0 ? (sum / weights.length) * 0.5 : 0;
  return Int8Array.from(weights, (w) => {
    if (w > threshold) {return 1;}
    return w < -threshold ? -1 : 0;
  });
}

function packTernary(ternary, bias) {
  const bytes = new Uint8Array(4 + Math.ceil(ternary.length / 4));
  new DataView(bytes.buffer).setInt32(0, bias, true);
  ternary.forEach((w, i) => {
    bytes[4 + (i >> 2)] |= (w + 1) << ((i & 3) * 2);
  });
  return bytes;
}

function infer(ternary, bias, features) {
  let score = bias;
  for (const i of features) {
    if (ternary[i] === 1) {score += 1;} else if (ternary[i] === -1) {score -= 1;}
  }
  return score > 0 ? 1 : 0;
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function runTrainDoLab({ epochs = 8, dataset = TRAIN_DEFAULT_DATASET, vfsRegistry, env = null } = {}) {
  const started = Date.now();
  validateDataset(dataset);
  const epochCount = Math.min(100, Math.max(1, Math.trunc(Number(epochs)) || 1));
  const vocab = buildVocab(dataset);
  const rows = dataset.map((row) => ({ features: featureIndexes(row.text, vocab), y: row.label === 1 ? 1 : -1 }));
  const { weights, bias } = trainPerceptron(rows, vocab.size, epochCount);
  const ternary = quantizeTernary(weights);
  const ternaryBias = Math.round(Math.max(-8, Math.min(8, bias)));
  const packed = packTernary(ternary, ternaryBias);
  if (packed.length > MODEL_LIMIT_BYTES) {
    throw new Error(`model ${packed.length}B exceeds ${MODEL_LIMIT_BYTES}B`);
  }
  const certHash = await sha256Hex(packed);
  let correct = 0;
  for (const [i, row] of dataset.entries()) {
    if (infer(ternary, ternaryBias, rows[i].features) === row.label) {correct++;}
  }
  const registry = vfsRegistry ?? new HotSwapVfsRegistry();
  const handler = {
    handle: (request) => {
      const features = featureIndexes(request?.text ?? '', vocab);
      return { label: infer(ternary, ternaryBias, features), certHash };
    },
  };
  const meta = { certHash, modelBytes: packed.length, kind: 'ternary-perceptron' };
  const swapped = registry.has('ai') ? registry.swap('ai', handler, meta) : registry.mount('ai', '/mnt/ai', handler, meta);
  const serialized = {
    vocab: [...vocab.entries()],
    ternary: Array.from(ternary),
    bias: ternaryBias,
    certHash,
    modelBytes: packed.length,
    version: swapped.version,
    savedAt: Date.now(),
  };
  const persisted = await persistTrainDoModel(env, serialized);
  return {
    ok: true,
    epochs: epochCount,
    vocabSize: vocab.size,
    ternaryWeights: Array.from(ternary),
    modelBytes: packed.length,
    certHash,
    accuracyPct: (correct / dataset.length) * 100,
    multiplies: 0,
    gpusUsed: 0,
    hotSwap: { swapped: true, rebooted: swapped.rebooted, version: swapped.version, persistedInDo: persisted.ok },
    zeroContainers: true,
    wallMs: Date.now() - started,
  };
}
