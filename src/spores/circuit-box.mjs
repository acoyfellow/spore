const CELL_SPECS = Object.freeze([
  Object.freeze({ index: 0, id: "in_throttle", label: "Throttle", kind: "input", min: 0, max: 1 }),
  Object.freeze({ index: 1, id: "in_load", label: "Load", kind: "input", min: 0, max: 1 }),
  Object.freeze({ index: 2, id: "in_fault", label: "Fault Pulse", kind: "input", min: 0, max: 1 }),
  Object.freeze({ index: 3, id: "in_cool", label: "Coolant", kind: "input", min: 0, max: 1 }),
  Object.freeze({ index: 4, id: "velocity", label: "Velocity", kind: "state", min: 0, max: 2 }),
  Object.freeze({ index: 5, id: "heat", label: "Core Heat", kind: "state", min: 0, max: 2 }),
  Object.freeze({ index: 6, id: "pressure", label: "Pressure", kind: "state", min: 0, max: 2 }),
  Object.freeze({ index: 7, id: "shield", label: "Shield", kind: "state", min: 0, max: 1 }),
  Object.freeze({ index: 8, id: "taint_latch", label: "Fault Latch", kind: "state", min: 0, max: 1 }),
  Object.freeze({ index: 9, id: "alarm", label: "Alarm Gate", kind: "gate", min: 0, max: 1 }),
  Object.freeze({ index: 10, id: "brake", label: "Auto Brake", kind: "gate", min: 0, max: 1 }),
  Object.freeze({ index: 11, id: "thrust", label: "Net Thrust", kind: "gate", min: 0, max: 1.5 }),
  Object.freeze({ index: 12, id: "power_out", label: "Power Out", kind: "gate", min: 0, max: 2 }),
  Object.freeze({ index: 13, id: "headroom", label: "Thermal Headroom", kind: "gate", min: 0, max: 2 }),
  Object.freeze({ index: 14, id: "integral", label: "Work Integral", kind: "state", min: 0, max: 64 }),
  Object.freeze({ index: 15, id: "health", label: "Health", kind: "state", min: 0, max: 1 }),
]);

export const CIRCUIT_CELL_SPECS = CELL_SPECS;
export const CIRCUIT_CELL_COUNT = CELL_SPECS.length;
const MAX_TICKS = 128;
const MIN_TICKS = 4;

export function f32(v) {
  return Math.fround(Number.isFinite(v) ? v : 0);
}

export function wireRelu(x) {
  const v = f32(x);
  return v > 0 ? v : 0;
}

export function wireClamp(x, lo, hi) {
  const v = f32(x);
  const a = f32(lo);
  const b = f32(hi);
  return f32(a + wireRelu(f32(v - a)) - wireRelu(f32(v - b)));
}

export function wireSelect(cond, whenTrue, whenFalse) {
  const c = wireClamp(cond, 0, 1);
  return f32(f32(c * f32(whenTrue)) + f32(f32(1 - c) * f32(whenFalse)));
}

export function wireSum(terms) {
  let acc = 0;
  for (let i = 0; i < terms.length; i += 1) {
    acc = f32(acc + f32(terms[i]));
  }
  return acc;
}

export function createCircuitRam() {
  const ram = new Float32Array(CIRCUIT_CELL_COUNT);
  ram[7] = f32(1);
  ram[13] = f32(2);
  ram[15] = f32(1);
  return ram;
}

export function forkCircuitRam(ram) {
  if (!(ram instanceof Float32Array) || ram.length !== CIRCUIT_CELL_COUNT) {
    throw new Error("invalid circuit Float32Array ram");
  }
  return new Float32Array(ram);
}

export function restoreCircuitRam(target, snapshot) {
  if (!(target instanceof Float32Array) || !(snapshot instanceof Float32Array)) {
    throw new Error("invalid circuit Float32Array target or snapshot");
  }
  if (target.length !== CIRCUIT_CELL_COUNT || snapshot.length !== CIRCUIT_CELL_COUNT) {
    throw new Error("mismatched circuit Float32Array length");
  }
  target.set(snapshot);
  return target;
}

export function stepCircuitTick(ram, inputVec, opts = {}) {
  if (!(ram instanceof Float32Array) || ram.length !== CIRCUIT_CELL_COUNT) {
    throw new Error("invalid circuit Float32Array ram");
  }
  const throttle = wireClamp(inputVec?.[0] ?? 0, 0, 1);
  const load = wireClamp(inputVec?.[1] ?? 0, 0, 1);
  const fault = wireClamp(inputVec?.[2] ?? 0, 0, 1);
  const cool = wireClamp(inputVec?.[3] ?? 0, 0, 1);
  const heatGain = f32(opts.heatGain ?? 0.34);

  const prevVel = ram[4];
  const prevHeat = ram[5];
  const prevPress = ram[6];
  const prevShield = ram[7];
  const prevLatch = ram[8];
  const prevIntegral = ram[14];
  const prevHealth = ram[15];

  const nextLatch = wireClamp(wireSum([prevLatch, fault]), 0, 1);
  const rawHeat = wireSum([
    f32(prevHeat * f32(0.84)),
    f32(throttle * heatGain),
    f32(load * f32(0.22)),
    f32(fault * f32(0.55)),
    f32(-cool * f32(0.28)),
  ]);
  const nextHeat = wireClamp(rawHeat, 0, 2);

  const overTemp = wireClamp(f32(f32(nextHeat - f32(1.05)) * f32(4)), 0, 1);
  const alarm = wireClamp(wireSum([overTemp, nextLatch]), 0, 1);
  const brake = wireSelect(alarm, f32(0.85), f32(0.08));

  const rawThrust = wireSum([
    f32(throttle * f32(1.15)),
    f32(-load * f32(0.35)),
    f32(-brake * f32(0.75)),
  ]);
  const thrust = wireClamp(rawThrust, 0, 1.5);

  const nextVel = wireClamp(wireSum([f32(prevVel * f32(0.72)), f32(thrust * f32(0.48))]), 0, 2);
  const nextPress = wireClamp(
    wireSum([f32(prevPress * f32(0.75)), f32(nextHeat * f32(0.32)), f32(nextVel * f32(0.18))]),
    0,
    2,
  );
  const nextShield = wireClamp(
    wireSum([f32(prevShield * f32(0.92)), f32(cool * f32(0.15)), f32(-alarm * f32(0.22))]),
    0,
    1,
  );
  const headroom = wireClamp(f32(f32(2) - nextHeat), 0, 2);
  const powerOut = wireClamp(wireSelect(alarm, f32(nextVel * f32(0.3)), f32(nextVel * f32(0.95))), 0, 2);
  const nextIntegral = wireClamp(f32(prevIntegral + f32(powerOut * f32(0.25))), 0, 64);
  const damage = wireRelu(f32(nextHeat - f32(1.25)));
  const nextHealth = wireClamp(f32(prevHealth - f32(damage * f32(0.18))), 0, 1);

  ram[0] = throttle;
  ram[1] = load;
  ram[2] = fault;
  ram[3] = cool;
  ram[4] = nextVel;
  ram[5] = nextHeat;
  ram[6] = nextPress;
  ram[7] = nextShield;
  ram[8] = nextLatch;
  ram[9] = alarm;
  ram[10] = brake;
  ram[11] = thrust;
  ram[12] = powerOut;
  ram[13] = headroom;
  ram[14] = nextIntegral;
  ram[15] = nextHealth;
  return ram;
}

export function buildDefaultInputJournal(ticks = 24, faultTick = -1) {
  const n = Math.max(MIN_TICKS, Math.min(MAX_TICKS, Math.floor(Number(ticks) || 24)));
  const fTick = Math.floor(Number(faultTick));
  const journal = [];
  for (let t = 0; t < n; t += 1) {
    const phase = (t % 8) / 7;
    const throttle = f32(0.45 + 0.45 * phase);
    const load = f32(0.25 + 0.35 * ((t % 5) / 4));
    const fault = t === fTick ? f32(1) : f32(0);
    const cool = f32(t % 4 === 0 ? 0.8 : 0.35);
    journal.push([throttle, load, fault, cool]);
  }
  return journal;
}

export function normalizeInputJournal(rawJournal, fallbackTicks = 24, faultTick = -1) {
  if (!Array.isArray(rawJournal) || rawJournal.length === 0) {
    return buildDefaultInputJournal(fallbackTicks, faultTick);
  }
  const bounded = rawJournal.slice(0, MAX_TICKS);
  return bounded.map((row) => [
    wireClamp(Array.isArray(row) ? row[0] : 0, 0, 1),
    wireClamp(Array.isArray(row) ? row[1] : 0, 0, 1),
    wireClamp(Array.isArray(row) ? row[2] : 0, 0, 1),
    wireClamp(Array.isArray(row) ? row[3] : 0, 0, 1),
  ]);
}

export async function hashFloat32Bytes(ram) {
  const view = new Uint8Array(ram.buffer, ram.byteOffset, ram.byteLength);
  const digest = await crypto.subtle.digest("SHA-256", view);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function compareFloat32BitExact(a, b) {
  if (!(a instanceof Float32Array) || !(b instanceof Float32Array) || a.length !== b.length) {
    return { bitExact: false, firstCell: 0, maxUlpDiff: Infinity };
  }
  const ua = new Uint32Array(a.buffer, a.byteOffset, a.length);
  const ub = new Uint32Array(b.buffer, b.byteOffset, b.length);
  let firstCell = -1;
  let maxUlpDiff = 0;
  for (let i = 0; i < ua.length; i += 1) {
    if (ua[i] !== ub[i]) {
      if (firstCell === -1) {firstCell = i;}
      const diff = Math.abs(ua[i] - ub[i]);
      if (diff > maxUlpDiff) {maxUlpDiff = diff;}
    }
  }
  return { bitExact: firstCell === -1, firstCell, maxUlpDiff };
}

export function buildCellHeatPanel(ram) {
  return CELL_SPECS.map((spec) => {
    const val = ram[spec.index];
    const span = spec.max - spec.min || 1;
    const norm = Math.max(0, Math.min(1, (val - spec.min) / span));
    const inRange = val >= spec.min - 1e-6 && val <= spec.max + 1e-6;
    return {
      index: spec.index,
      id: spec.id,
      label: spec.label,
      kind: spec.kind,
      value: Number(val.toFixed(4)),
      min: spec.min,
      max: spec.max,
      heat: Number(norm.toFixed(3)),
      inRange,
    };
  });
}

export function replayCircuitFromJournal(journal, opts = {}) {
  const ram = createCircuitRam();
  const frames = [];
  for (let t = 0; t < journal.length; t += 1) {
    stepCircuitTick(ram, journal[t], opts);
    frames.push(Array.from(ram));
  }
  return { ram, frames };
}

async function persistJournalToDo(env, box, payload) {
  if (!env?.SPORE) {return { persisted: false, storage: "memory" };}
  try {
    const stub = env.SPORE.get(env.SPORE.idFromName(box));
    const res = await stub.fetch(
      new Request(`https:${String.fromCharCode(47, 47)}spore.internal/files/.spore/circuit-journal.json?box=${encodeURIComponent(box)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    );
    return { persisted: res.ok, storage: res.ok ? "do-sqlite" : "memory" };
  } catch {
    return { persisted: false, storage: "memory" };
  }
}

export async function runCircuitBoxLab({
  env = null,
  box = "lab-circuit",
  ticks = 24,
  forkAtTick = 12,
  injectFault = true,
  journal = null,
} = {}) {
  const cleanTicks = Math.max(MIN_TICKS, Math.min(MAX_TICKS, Math.floor(Number(ticks) || 24)));
  const forkIdx = Math.max(1, Math.min(cleanTicks - 2, Math.floor(Number(forkAtTick) || Math.floor(cleanTicks / 2))));
  const cleanJournal = normalizeInputJournal(journal, cleanTicks, -1);

  const liveRam = createCircuitRam();
  const liveFrames = [];
  let checkpointRam = null;
  let forkCopyUs = 0;

  const tRunStart = performance.now();
  for (let t = 0; t < cleanJournal.length; t += 1) {
    stepCircuitTick(liveRam, cleanJournal[t]);
    liveFrames.push(Array.from(liveRam));
    if (t === forkIdx) {
      const tFork0 = performance.now();
      checkpointRam = forkCircuitRam(liveRam);
      forkCopyUs = Math.max(1, Math.round((performance.now() - tFork0) * 1000));
    }
  }
  const runMs = Number((performance.now() - tRunStart).toFixed(3));

  const forkJournal = cleanJournal.map((row, idx) =>
    injectFault && idx === forkIdx + 1 ? [row[0], row[1], f32(1), f32(0)] : [...row],
  );
  const forkedRam = forkCircuitRam(checkpointRam);
  const forkedFrames = liveFrames.slice(0, forkIdx + 1);
  for (let t = forkIdx + 1; t < forkJournal.length; t += 1) {
    stepCircuitTick(forkedRam, forkJournal[t]);
    forkedFrames.push(Array.from(forkedRam));
  }

  const rewindRam = forkCircuitRam(forkedRam);
  const tRewind0 = performance.now();
  restoreCircuitRam(rewindRam, checkpointRam);
  const rewindUs = Math.max(1, Math.round((performance.now() - tRewind0) * 1000));
  for (let t = forkIdx + 1; t < cleanJournal.length; t += 1) {
    stepCircuitTick(rewindRam, cleanJournal[t]);
  }

  const tReplay0 = performance.now();
  const replayed = replayCircuitFromJournal(cleanJournal);
  const replayUs = Math.max(1, Math.round((performance.now() - tReplay0) * 1000));

  const [liveStateSha256, replayedStateSha256, rewoundStateSha256, forkedStateSha256] = await Promise.all([
    hashFloat32Bytes(liveRam),
    hashFloat32Bytes(replayed.ram),
    hashFloat32Bytes(rewindRam),
    hashFloat32Bytes(forkedRam),
  ]);

  const replayCmp = compareFloat32BitExact(liveRam, replayed.ram);
  const rewindCmp = compareFloat32BitExact(liveRam, rewindRam);
  const forkCmp = compareFloat32BitExact(liveRam, forkedRam);
  const cells = buildCellHeatPanel(liveRam);
  const forkedCells = buildCellHeatPanel(forkedRam);
  const allCellsInRange = cells.every((c) => c.inRange) && forkedCells.every((c) => c.inRange);

  const persistence = await persistJournalToDo(env, box, {
    box,
    runtime: "circuit-box",
    cellCount: CIRCUIT_CELL_COUNT,
    ticks: cleanJournal.length,
    journalBytes: cleanJournal.length * 4 * 4,
    ramBytes: CIRCUIT_CELL_COUNT * 4,
    liveStateSha256,
    replayedStateSha256,
    bitExactMatch: replayCmp.bitExact && liveStateSha256 === replayedStateSha256,
    journal: cleanJournal,
  });

  return {
    ok: replayCmp.bitExact && rewindCmp.bitExact && allCellsInRange,
    lab: "circuit",
    runtime: "circuit-box",
    box,
    storage: persistence.storage,
    persisted: persistence.persisted,
    cellCount: CIRCUIT_CELL_COUNT,
    ramBytes: CIRCUIT_CELL_COUNT * 4,
    ticks: cleanJournal.length,
    forkAtTick: forkIdx,
    injectFault: Boolean(injectFault),
    timings: {
      runMs,
      forkCopyUs,
      rewindUs,
      replayUs,
    },
    receipt: {
      liveStateSha256,
      replayedStateSha256,
      rewoundStateSha256,
      forkedStateSha256,
      bitExactReplay: replayCmp.bitExact && liveStateSha256 === replayedStateSha256,
      bitExactRewind: rewindCmp.bitExact && liveStateSha256 === rewoundStateSha256,
      forkDiverged: !forkCmp.bitExact,
      maxUlpDiff: replayCmp.maxUlpDiff,
      allCellsInRange,
    },
    cells,
    forkedCells,
    journal: cleanJournal,
    frames: liveFrames,
    forkedFrames,
  };
}
