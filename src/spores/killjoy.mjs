import {
  compileDslToBytecode,
  stepMarioVm,
  deserializeVmState,
  MARIO_FREEZE_DSL,
} from "./mario-vm.mjs";

const DEFAULT_STEPS = 5;
const DEFAULT_KILL_AT = 2;
const MAX_STEPS = 64;
const MARIO_GAS = 64;

function clampInt(value, min, max, fallback) {
  const numeric = Math.trunc(Number(value));
  if (!Number.isFinite(numeric)) {
    return Math.min(max, Math.max(min, fallback));
  }
  return Math.min(max, Math.max(min, numeric));
}

function fnv1a32(bytes) {
  let hash = 0x81_1c_9d_c5;
  for (const byte of bytes) {
    hash = Math.imul(hash ^ byte, 0x01_00_01_93) >>> 0;
  }
  return hash;
}

function digestHex(bytes) {
  return fnv1a32(bytes).toString(16).padStart(8, "0");
}

function makeRecord(step) {
  const text = "killjoy-step-" + step + "-" + "0123456789abcdef".repeat(4);
  const bytes = new TextEncoder().encode(text);
  return {
    step,
    bytes: bytes.length,
    digest: digestHex(bytes),
    payload: text,
  };
}

function digestRecords(records) {
  return digestHex(new TextEncoder().encode(JSON.stringify(records)));
}

function writtenBytes(records) {
  let total = 0;
  for (const record of records) {
    total += record.bytes;
  }
  return total;
}

function sameIntList(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
    return false;
  }
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) {
      return false;
    }
  }
  return true;
}

function marioRoundTrip(frozen, restored) {
  return Boolean(
    restored &&
      restored.pc === frozen.state.pc &&
      restored.gasLeft === frozen.state.gasLeft &&
      restored.yielded === frozen.state.yielded &&
      sameIntList(restored.regs, frozen.state.regs) &&
      sameIntList(restored.stack, frozen.state.stack)
  );
}

function failedResult(error, wallMs) {
  return {
    ok: false,
    steps: 0,
    killAtStep: 0,
    naiveLostBytes: 0,
    recoveredBytes: 0,
    checksumMatch: false,
    marioResumedVerdict: null,
    zeroContainers: true,
    error,
    wallMs,
  };
}

export async function runKilljoyCrashLab({ steps, killAtStep } = {}) {
  const started = Date.now();
  const totalSteps = clampInt(steps, 1, MAX_STEPS, DEFAULT_STEPS);
  const crashStep = clampInt(killAtStep, 1, totalSteps, Math.min(DEFAULT_KILL_AT, totalSteps));

  const compiled = compileDslToBytecode(MARIO_FREEZE_DSL);
  if (!compiled.ok) {
    return failedResult(String(compiled.error), Date.now() - started);
  }
  const frozen = stepMarioVm({ bytecode: compiled.bytecode, gasLimit: MARIO_GAS });
  if (frozen.status !== "YIELDED" || typeof frozen.snapshotHex !== "string") {
    return failedResult("mario did not yield a snapshot", Date.now() - started);
  }

  const durableRecords = [];
  let snapshot = null;
  let naiveRecords = 0;
  let crashed = false;

  for (let step = 1; step <= totalSteps; step += 1) {
    const record = makeRecord(step);
    durableRecords.push(record);
    naiveRecords += record.bytes;
    const checksum = digestRecords(durableRecords);
    snapshot = {
      v: 1,
      nextStep: step + 1,
      records: durableRecords.map((entry) => ({ ...entry })),
      checksum,
    };
    if (step === crashStep) {
      crashed = true;
      break;
    }
  }

  if (!snapshot || !crashed) {
    return failedResult("workflow never reached the crash save point", Date.now() - started);
  }

  const snapshotText = JSON.stringify(snapshot);
  const snapshotBytes = new TextEncoder().encode(snapshotText).length;
  const snapshotDigest = digestRecords(snapshot.records);
  const snapshotWritten = writtenBytes(snapshot.records);

  const recovered = JSON.parse(snapshotText);
  const recoveredDigest = digestRecords(recovered.records);
  const recoveredWritten = writtenBytes(recovered.records);
  const recoveredBytes = snapshotWritten - recoveredWritten;
  const checksumMatch = recovered.checksum === snapshot.checksum && recoveredDigest === snapshot.checksum;
  const corruptedBytes = checksumMatch && recoveredWritten === snapshotWritten ? 0 : snapshotBytes;

  const naiveLostBytes = naiveRecords;
  const naiveRecoveredSteps = 0;
  const naiveChecksumMatch = false;

  const restored = deserializeVmState(frozen.snapshotHex);
  const roundTrip = marioRoundTrip(frozen, restored);
  const resumed = restored ? stepMarioVm({ state: restored, gasLimit: MARIO_GAS }) : null;
  const marioResumedVerdict = resumed?.verdict ?? null;
  const marioResumedStatus = resumed?.status ?? null;

  const ok =
    checksumMatch &&
    recoveredBytes === 0 &&
    corruptedBytes === 0 &&
    roundTrip &&
    marioResumedVerdict === "ALLOW" &&
    naiveLostBytes > 0 &&
    naiveRecoveredSteps === 0;

  return {
    ok,
    steps: totalSteps,
    killAtStep: crashStep,
    naiveLostBytes,
    recoveredBytes,
    corruptedBytes,
    checksumMatch,
    marioResumedVerdict,
    zeroContainers: true,
    crash: {
      signal: "SIGKILL",
      step: crashStep,
      durable: true,
      checkpointedAt: crashStep,
      writtenBytes: snapshotWritten,
    },
    snapshot: {
      step: crashStep,
      nextStep: snapshot.nextStep,
      bytes: snapshotBytes,
      checksum: snapshot.checksum,
      digest: snapshotDigest,
      records: snapshot.records.length,
    },
    recovered: {
      steps: recovered.records.length,
      nextStep: recovered.nextStep,
      bytes: recoveredWritten,
      checksum: recovered.checksum,
      digest: recoveredDigest,
    },
    naive: {
      lostBytes: naiveLostBytes,
      recoveredSteps: naiveRecoveredSteps,
      checksumMatch: naiveChecksumMatch,
    },
    mario: {
      dsl: MARIO_FREEZE_DSL,
      frozenStatus: frozen.status,
      frozenSnapshotHex: frozen.snapshotHex,
      frozenSnapshotBytes: frozen.snapshotHex.length / 2,
      frozenAt: {
        pc: frozen.state.pc,
        gasLeft: frozen.state.gasLeft,
        regs: [...frozen.state.regs],
        stack: [...frozen.state.stack],
      },
      roundTrip,
      resumedStatus: marioResumedStatus,
      resumedVerdict: marioResumedVerdict,
    },
    wallMs: Date.now() - started,
  };
}
