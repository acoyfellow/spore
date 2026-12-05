import { compileDslToBytecode, stepMarioVm } from './mario-vm.mjs';

export const CAST_RULE_PRESETS = Object.freeze({
  'refund-policy': Object.freeze({
    dsl: 'set limit 30; lt over limit amount; if over deny; if tainted deny; allow;',
    numeric: 'amount',
    flag: 'tainted',
    oracle: ({ amount, flag }) => (flag !== 0 || amount > 30 ? 'DENY' : 'ALLOW'),
  }),
  'egress-gate': Object.freeze({
    dsl: 'set cap 20; lt big cap bytes; if big deny; if blocked deny; allow;',
    numeric: 'bytes',
    flag: 'blocked',
    oracle: ({ amount, flag }) => (flag !== 0 || amount > 20 ? 'DENY' : 'ALLOW'),
  }),
});

const GAS_PER_DECISION = 64;
const BATCH_MIN = 1;
const BATCH_MAX = 5000;

function clampBatch(value) {
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n)) {return 1000;}
  return Math.min(BATCH_MAX, Math.max(BATCH_MIN, n));
}

function clampAmount(value) {
  const n = Math.trunc(Number(value));
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 1_000_000) : 50;
}

export function runCastMarioLab({ preset = 'refund-policy', batchSize = 1000, maxAmount = 50 } = {}) {
  const started = Date.now();
  const rule = Object.hasOwn(CAST_RULE_PRESETS, preset) ? CAST_RULE_PRESETS[preset] : null;
  if (!rule) {
    return { ok: false, error: `unknown preset '${preset}'`, preset, llmCallsUsed: 0, estimatedCostUsd: 0, zeroContainers: true };
  }
  const compiled = compileDslToBytecode(rule.dsl);
  if (!compiled.ok) {
    return { ok: false, error: compiled.error, preset, llmCallsUsed: 0, estimatedCostUsd: 0, zeroContainers: true };
  }
  const size = clampBatch(batchSize);
  const top = clampAmount(maxAmount);
  let exactMatchCount = 0;
  let totalGasUsed = 0;
  for (let i = 0; i < size; i++) {
    const amount = (i * 7 + (i >> 3)) % (top + 1);
    const flag = i % 7 === 0 ? 1 : 0;
    const result = stepMarioVm({
      bytecode: compiled.bytecode,
      envVars: { [rule.numeric]: amount, [rule.flag]: flag },
      gasLimit: GAS_PER_DECISION,
    });
    totalGasUsed += result.gasUsed;
    if (result.verdict === rule.oracle({ amount, flag })) {exactMatchCount++;}
  }
  return {
    ok: exactMatchCount === size,
    preset,
    bcdumpBytes: compiled.bytecode.length,
    bcdumpHex: compiled.bcdumpHex,
    batchSize: size,
    exactMatchCount,
    accuracyPct: (exactMatchCount / size) * 100,
    llmCallsUsed: 0,
    estimatedCostUsd: 0,
    totalGasUsed,
    wallMs: Date.now() - started,
    zeroContainers: true,
  };
}
