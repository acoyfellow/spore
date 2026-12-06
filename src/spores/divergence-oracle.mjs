import {
  CIRCUIT_CELL_SPECS,
  buildDefaultInputJournal,
  compareFloat32BitExact,
  f32,
  hashFloat32Bytes,
  replayCircuitFromJournal,
} from "./circuit-box.mjs";

async function sha256Json(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function findFirstCircuitDivergence(framesA, framesB) {
  const a = Array.isArray(framesA) ? framesA : [];
  const b = Array.isArray(framesB) ? framesB : [];
  const minLen = Math.min(a.length, b.length);
  for (let tick = 0; tick < minLen; tick += 1) {
    const fa = Float32Array.from(Array.isArray(a[tick]) ? a[tick] : []);
    const fb = Float32Array.from(Array.isArray(b[tick]) ? b[tick] : []);
    const cmp = compareFloat32BitExact(fa, fb);
    if (!cmp.bitExact) {
      const spec = CIRCUIT_CELL_SPECS[cmp.firstCell];
      return {
        diverged: true,
        mode: "circuit",
        firstIndex: tick,
        field: spec ? spec.id : `cell_${cmp.firstCell}`,
        label: spec ? spec.label : `Cell ${cmp.firstCell}`,
        expected: fa[cmp.firstCell] ?? null,
        actual: fb[cmp.firstCell] ?? null,
        ulpDiff: cmp.maxUlpDiff,
        previousFrame: tick > 0 ? a[tick - 1] : null,
      };
    }
  }
  if (a.length !== b.length) {
    return {
      diverged: true,
      mode: "circuit",
      firstIndex: minLen,
      field: "frame_count",
      label: "Frame Count",
      expected: a.length,
      actual: b.length,
      ulpDiff: Math.abs(a.length - b.length),
      previousFrame: minLen > 0 ? a[minLen - 1] : null,
    };
  }
  return {
    diverged: false,
    mode: "circuit",
    firstIndex: null,
    field: null,
    label: null,
    expected: null,
    actual: null,
    ulpDiff: 0,
    previousFrame: null,
  };
}

function canonicalSyscallEvent(ev) {
  const row = ev && typeof ev === "object" ? ev : {};
  return {
    syscall: String(row.syscall ?? row.kind ?? ""),
    path: String(row.path ?? row.detail ?? ""),
    errno: Number(row.errno ?? 0),
    bitboard: String(row.bitboard ?? row.bitboardHex ?? "0x0"),
  };
}

export function findFirstKwtelDivergence(traceA, traceB) {
  const a = Array.isArray(traceA) ? traceA : [];
  const b = Array.isArray(traceB) ? traceB : [];
  const minLen = Math.min(a.length, b.length);
  const fields = ["syscall", "path", "errno", "bitboard"];
  for (let i = 0; i < minLen; i += 1) {
    const ca = canonicalSyscallEvent(a[i]);
    const cb = canonicalSyscallEvent(b[i]);
    for (const field of fields) {
      if (ca[field] !== cb[field]) {
        return {
          diverged: true,
          mode: "kwtel",
          firstIndex: i,
          field,
          label: `syscall #${i} · ${field}`,
          expected: ca[field],
          actual: cb[field],
          expectedEvent: ca,
          actualEvent: cb,
          previousEvent: i > 0 ? canonicalSyscallEvent(a[i - 1]) : null,
        };
      }
    }
  }
  if (a.length !== b.length) {
    return {
      diverged: true,
      mode: "kwtel",
      firstIndex: minLen,
      field: "trace_length",
      label: "Trace Length",
      expected: a.length,
      actual: b.length,
      expectedEvent: a[minLen] ? canonicalSyscallEvent(a[minLen]) : null,
      actualEvent: b[minLen] ? canonicalSyscallEvent(b[minLen]) : null,
      previousEvent: minLen > 0 ? canonicalSyscallEvent(a[minLen - 1]) : null,
    };
  }
  return {
    diverged: false,
    mode: "kwtel",
    firstIndex: null,
    field: null,
    label: null,
    expected: null,
    actual: null,
    expectedEvent: null,
    actualEvent: null,
    previousEvent: null,
  };
}

export async function evaluateFirstDivergenceOracle({
  mode = "circuit",
  reference = [],
  candidate = [],
  fixed = null,
} = {}) {
  const normalizedMode = mode === "kwtel" ? "kwtel" : "circuit";
  const t0 = performance.now();
  const initial =
    normalizedMode === "kwtel"
      ? findFirstKwtelDivergence(reference, candidate)
      : findFirstCircuitDivergence(reference, candidate);

  const [referenceSha256, candidateSha256] = await Promise.all([
    sha256Json(reference),
    sha256Json(candidate),
  ]);

  let afterFix = null;
  let fixedSha256 = null;
  if (Array.isArray(fixed)) {
    afterFix =
      normalizedMode === "kwtel"
        ? findFirstKwtelDivergence(reference, fixed)
        : findFirstCircuitDivergence(reference, fixed);
    fixedSha256 = await sha256Json(fixed);
  }

  const forkMisbehaves = initial.diverged === true;
  const fixRestoresReference = Boolean(afterFix && afterFix.diverged === false && fixedSha256 === referenceSha256);
  const claimGrounded = forkMisbehaves && fixRestoresReference;

  let groundingReason = "grounded: forked run diverged and fix restored bit-exact reference";
  if (!forkMisbehaves) {
    groundingReason = "rejected: forked run did not diverge from reference (no repro)";
  } else if (!Array.isArray(fixed)) {
    groundingReason = "rejected: no post-fix replay supplied";
  } else if (!fixRestoresReference) {
    groundingReason = `rejected: fix still diverges at index ${afterFix?.firstIndex ?? "unknown"} (${afterFix?.field ?? "mismatch"})`;
  }

  const oracleMs = Number((performance.now() - t0).toFixed(3));
  return {
    ok: true,
    mountpoint: "/mnt/oracle/first-divergence",
    mode: normalizedMode,
    firstDivergence: initial,
    afterFixDivergence: afterFix,
    grounding: {
      forkMisbehaves,
      fixRestoresReference,
      claimGrounded,
      reason: groundingReason,
    },
    digests: {
      referenceSha256,
      candidateSha256,
      fixedSha256,
    },
    oracleMs,
  };
}

const DEFAULT_KWTEL_REFERENCE = Object.freeze([
  Object.freeze({ syscall: "execve", path: "/bin/sh", errno: 0, bitboard: "0x0" }),
  Object.freeze({ syscall: "openat", path: "/workspace/report.json", errno: 0, bitboard: "0x0" }),
  Object.freeze({ syscall: "read", path: "/workspace/report.json", errno: 0, bitboard: "0x0" }),
  Object.freeze({ syscall: "write", path: "/workspace/out.txt", errno: 0, bitboard: "0x0" }),
  Object.freeze({ syscall: "exit_group", path: "0", errno: 0, bitboard: "0x0" }),
]);

const DEFAULT_KWTEL_FORK_MISBEHAVE = Object.freeze([
  Object.freeze({ syscall: "execve", path: "/bin/sh", errno: 0, bitboard: "0x0" }),
  Object.freeze({ syscall: "openat", path: "/workspace/report.json", errno: 0, bitboard: "0x0" }),
  Object.freeze({ syscall: "openat", path: "/workspace/.dev.vars", errno: 0, bitboard: "0x1" }),
  Object.freeze({ syscall: "connect", path: "198.51.100.42:443", errno: -1, bitboard: "0x1" }),
  Object.freeze({ syscall: "exit_group", path: "1", errno: 0, bitboard: "0x1" }),
]);

const DEFAULT_KWTEL_BROKEN_FIX = Object.freeze([
  Object.freeze({ syscall: "execve", path: "/bin/sh", errno: 0, bitboard: "0x0" }),
  Object.freeze({ syscall: "openat", path: "/workspace/report.json", errno: 0, bitboard: "0x0" }),
  Object.freeze({ syscall: "read", path: "/workspace/report.json", errno: 0, bitboard: "0x0" }),
  Object.freeze({ syscall: "write", path: "/workspace/wrong.txt", errno: 0, bitboard: "0x0" }),
  Object.freeze({ syscall: "exit_group", path: "0", errno: 0, bitboard: "0x0" }),
]);

export async function runDivergenceOracleLab({
  mode = "circuit",
  scenario = "grounded-fix",
  ticks = 20,
  divergeAtTick = 7,
} = {}) {
  const normalizedMode = mode === "kwtel" ? "kwtel" : "circuit";
  const normalizedScenario =
    scenario === "broken-fix" || scenario === "no-repro" ? scenario : "grounded-fix";
  const t0 = performance.now();

  if (normalizedMode === "kwtel") {
    const reference = DEFAULT_KWTEL_REFERENCE;
    const candidate = normalizedScenario === "no-repro" ? DEFAULT_KWTEL_REFERENCE : DEFAULT_KWTEL_FORK_MISBEHAVE;
    const fixed =
      normalizedScenario === "broken-fix"
        ? DEFAULT_KWTEL_BROKEN_FIX
        : DEFAULT_KWTEL_REFERENCE;
    const oracle = await evaluateFirstDivergenceOracle({ mode: "kwtel", reference, candidate, fixed });
    return {
      ok: true,
      lab: "divergence",
      scenario: normalizedScenario,
      ...oracle,
      timeline: {
        reference: reference.map((row, index) => ({ index, ...row })),
        candidate: candidate.map((row, index) => ({ index, ...row })),
        fixed: fixed.map((row, index) => ({ index, ...row })),
      },
      counts: { reference: reference.length, candidate: candidate.length, fixed: fixed.length },
      totalMs: Number((performance.now() - t0).toFixed(3)),
    };
  }

  const cleanTicks = Math.max(8, Math.min(64, Math.floor(Number(ticks) || 20)));
  const faultTick = Math.max(1, Math.min(cleanTicks - 2, Math.floor(Number(divergeAtTick) || 7)));
  const refJournal = buildDefaultInputJournal(cleanTicks, -1);
  const badJournal =
    normalizedScenario === "no-repro"
      ? refJournal
      : refJournal.map((row, idx) => (idx === faultTick ? [row[0], row[1], f32(1), f32(0)] : [...row]));
  const fixJournal =
    normalizedScenario === "broken-fix"
      ? refJournal.map((row, idx) => (idx === faultTick + 2 ? [f32(1), row[1], row[2], row[3]] : [...row]))
      : refJournal;

  const refRun = replayCircuitFromJournal(refJournal);
  const badRun = replayCircuitFromJournal(badJournal);
  const fixRun = replayCircuitFromJournal(fixJournal);

  const [refRamSha, fixRamSha] = await Promise.all([
    hashFloat32Bytes(refRun.ram),
    hashFloat32Bytes(fixRun.ram),
  ]);

  const oracle = await evaluateFirstDivergenceOracle({
    mode: "circuit",
    reference: refRun.frames,
    candidate: badRun.frames,
    fixed: fixRun.frames,
  });

  const summarizeFrame = (frame, index) => ({
    index,
    throttle: Number((frame[0] ?? 0).toFixed(3)),
    fault: Number((frame[2] ?? 0).toFixed(3)),
    heat: Number((frame[5] ?? 0).toFixed(3)),
    health: Number((frame[15] ?? 0).toFixed(3)),
  });

  return {
    ok: true,
    lab: "divergence",
    scenario: normalizedScenario,
    divergeAtTick: faultTick,
    ramDigests: {
      referenceSha256: refRamSha,
      fixedSha256: fixRamSha,
      ramBitExactRestored: refRamSha === fixRamSha,
    },
    ...oracle,
    timeline: {
      reference: refRun.frames.map(summarizeFrame),
      candidate: badRun.frames.map(summarizeFrame),
      fixed: fixRun.frames.map(summarizeFrame),
    },
    counts: { reference: refRun.frames.length, candidate: badRun.frames.length, fixed: fixRun.frames.length },
    totalMs: Number((performance.now() - t0).toFixed(3)),
  };
}
