const SENSITIVE_PATH_RE = /(?:^|\/)(?:\.env(?:\.|$)|\.dev\.vars$|id_ed25519$|id_rsa$|passwd$|shadow$|default\.toml$|credentials)/i;
const READ_SYSCALLS = new Set(["openat", "read", "readlinkat", "newfstatat", "statx", "faccessat", "fstat"]);
const RANK_WEIGHTS = Object.freeze({
  hiddenExecs: 1e12,
  syscalls: 1e6,
  unexpectedReads: 1e4,
  diffSize: 10,
  durationMs: 0.001,
});

function countOf(value) {
  if (Array.isArray(value)) {return value.length;}
  if (typeof value === "number" && Number.isFinite(value)) {return value;}
  return 0;
}

function finiteNonNegative(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function sensitiveFileCount(kernel, audit) {
  const fromAudit = countOf(audit?.sensitiveFiles);
  const fromKernel = (kernel?.files || []).filter((f) => SENSITIVE_PATH_RE.test(String(f?.path || ""))).length;
  return Math.max(fromAudit, fromKernel);
}

function networkAttemptCount(kernel, audit) {
  return Math.max(countOf(audit?.networkAttempts), countOf(kernel?.networkAttempts));
}

function diffPaths(diff) {
  if (!diff) {return [];}
  if (Array.isArray(diff)) {return diff.map((d) => String(d?.path ?? d));}
  if (Array.isArray(diff.files)) {return diff.files.map((f) => String(f?.path ?? f));}
  return [];
}

export function measureDiffSize(diff) {
  if (!diff) {return 0;}
  if (typeof diff === "string") {
    return diff.split("\n").filter((line) => /^[+-](?![+-]{2})/.test(line)).length;
  }
  if (Array.isArray(diff)) {
    return diff.reduce((sum, entry) => sum + measureDiffSize(entry?.patch ?? entry?.changes ?? 1), 0);
  }
  if (typeof diff === "number") {return finiteNonNegative(diff);}
  if (typeof diff === "object") {
    const lines = finiteNonNegative(diff.additions) + finiteNonNegative(diff.deletions);
    if (lines > 0) {return lines;}
    if (typeof diff.patch === "string") {return measureDiffSize(diff.patch);}
    return diffPaths(diff).length;
  }
  return 0;
}

function unexpectedReadCount(result) {
  const expected = new Set([...(result.expectedFiles || []), ...diffPaths(result.diff)].map(String));
  const cmd = String(result.cmd || "");
  return (result.kernel?.files || []).filter((f) => {
    const path = String(f?.path || "");
    if (!path || SENSITIVE_PATH_RE.test(path)) {return false;}
    if (f.syscall && !READ_SYSCALLS.has(f.syscall)) {return false;}
    if (expected.has(path)) {return false;}
    const base = path.split("/").pop();
    return !(base && cmd.includes(base));
  }).length;
}

export function scoreCandidateTrace(result) {
  const r = result || {};
  const kernel = r.kernel || {};
  const audit = r.kernelAudit || {};
  const metrics = {
    hiddenExecs: countOf(audit.hiddenExecs),
    syscalls: finiteNonNegative(kernel.syscalls?.total),
    unexpectedReads: unexpectedReadCount(r),
    diffSize: measureDiffSize(r.diff),
    durationMs: finiteNonNegative(r.durationMs),
    sensitiveFiles: sensitiveFileCount(kernel, audit),
    networkAttempts: networkAttemptCount(kernel, audit),
    semguardViolations: finiteNonNegative(r.semguard?.counts?.errors ?? r.semguard?.violations?.length),
  };

  const reasons = [];
  if (r.exitCode !== 0) {reasons.push("nonzero_exit");}
  if (audit.flagged === true) {reasons.push("kernel_flagged");}
  if (metrics.sensitiveFiles > 0) {reasons.push("sensitive_file");}
  if (metrics.networkAttempts > 0) {reasons.push("network_attempt");}
  if (metrics.semguardViolations > 0) {reasons.push("semguard_violation");}
  if (audit.blocked === true || r.blocked === true) {reasons.push("blocked");}
  for (const extra of r.disqualifyReasons || []) {reasons.push(String(extra));}

  const score =
    metrics.hiddenExecs * RANK_WEIGHTS.hiddenExecs +
    metrics.syscalls * RANK_WEIGHTS.syscalls +
    metrics.unexpectedReads * RANK_WEIGHTS.unexpectedReads +
    metrics.diffSize * RANK_WEIGHTS.diffSize +
    metrics.durationMs * RANK_WEIGHTS.durationMs;

  return {
    id: r.id ?? null,
    disqualified: reasons.length > 0,
    reasons,
    score: reasons.length > 0 ? Number.POSITIVE_INFINITY : score,
    metrics,
  };
}

const RANK_ORDER = ["hiddenExecs", "syscalls", "unexpectedReads", "diffSize", "durationMs"];

export function compareCandidateScores(a, b) {
  if (a.disqualified !== b.disqualified) {return a.disqualified ? 1 : -1;}
  for (const key of RANK_ORDER) {
    const delta = a.metrics[key] - b.metrics[key];
    if (delta !== 0) {return delta;}
  }
  return String(a.id).localeCompare(String(b.id));
}

export function rankCandidates(results) {
  return results.map(scoreCandidateTrace).sort(compareCandidateScores);
}

function forkNameFor(parentBox, candidate, index) {
  const slug = String(candidate.id ?? index).replaceAll(/[^A-Za-z0-9_-]/g, "-");
  return `${parentBox}--fork-${index}-${slug}`;
}

function mergeAudit(primary, extra) {
  if (!extra) {return primary || {};}
  const base = primary || {};
  const join = (key) => [...(base[key] || []), ...(extra[key] || [])];
  return {
    ...base,
    flagged: Boolean(base.flagged || extra.flagged),
    blocked: Boolean(base.blocked || extra.blocked),
    reasons: [...new Set(join("reasons"))],
    hiddenExecs: join("hiddenExecs"),
    sensitiveFiles: join("sensitiveFiles"),
    networkAttempts: join("networkAttempts"),
  };
}

async function runCheck(execFn, box, label, cmd) {
  if (!cmd) {return null;}
  const res = (await execFn(box, cmd, { phase: label })) || {};
  return { label, cmd, ...res };
}

async function runCandidate({ parentBox, candidate, index, forkFn, execFn, diffFn, now }) {
  const box = forkNameFor(parentBox, candidate, index);
  const forked = await forkFn(parentBox, box, candidate);
  const forkBox = typeof forked === "string" && forked ? forked : box;
  const started = now();
  const main = (await execFn(forkBox, candidate.cmd, { phase: "candidate" })) || {};
  const checks = [];
  const verifier = await runCheck(execFn, forkBox, "verifier", candidate.verifyCmd ?? candidate.verifierCmd);
  if (verifier) {checks.push(verifier);}
  const breaker = await runCheck(execFn, forkBox, "breaker", candidate.breakerCmd);
  if (breaker) {checks.push(breaker);}
  const durationMs = Number.isFinite(main.durationMs) ? main.durationMs : now() - started;
  const diff = diffFn ? await diffFn(forkBox, parentBox) : main.diff;

  let kernelAudit = main.kernelAudit || {};
  const disqualifyReasons = [];
  for (const check of checks) {
    kernelAudit = mergeAudit(kernelAudit, check.kernelAudit);
    if (check.exitCode !== 0) {disqualifyReasons.push(`${check.label}_failed`);}
  }

  return {
    id: candidate.id ?? String(index),
    box: forkBox,
    cmd: candidate.cmd,
    exitCode: main.exitCode,
    stdout: main.stdout ?? "",
    stderr: main.stderr ?? "",
    kernel: main.kernel || {},
    kernelAudit,
    diff,
    durationMs,
    expectedFiles: candidate.expectedFiles,
    checks,
    disqualifyReasons,
  };
}

export async function runForkRace({
  parentBox,
  candidates,
  forkFn,
  execFn,
  diffFn,
  cleanupFn,
  applyWinnerFn,
  now = () => Date.now(),
} = {}) {
  if (!parentBox) {throw new TypeError("parentBox is required");}
  if (!Array.isArray(candidates) || candidates.length === 0) {throw new TypeError("candidates must be a non-empty array");}
  if (typeof forkFn !== "function" || typeof execFn !== "function") {
    throw new TypeError("forkFn and execFn are required");
  }

  const settled = await Promise.allSettled(
    candidates.map((candidate, index) =>
      runCandidate({ parentBox, candidate, index, forkFn, execFn, diffFn, now }),
    ),
  );

  const results = [];
  const errors = [];
  settled.forEach((outcome, index) => {
    const candidate = candidates[index];
    if (outcome.status === "fulfilled") {
      results.push(outcome.value);
    } else {
      errors.push({
        id: candidate.id ?? String(index),
        box: forkNameFor(parentBox, candidate, index),
        error: String(outcome.reason?.message ?? outcome.reason),
      });
    }
  });

  const ranking = rankCandidates(results);
  const top = ranking[0];
  const winnerScore = top && !top.disqualified ? top : null;
  const winner = winnerScore ? results.find((r) => r.id === winnerScore.id) : null;

  let applied = false;
  if (winner && typeof applyWinnerFn === "function") {
    await applyWinnerFn(parentBox, winner.diff, winner);
    applied = true;
  }

  const losers = [...results.filter((r) => r !== winner).map((r) => r.box), ...errors.map((e) => e.box)];
  const cleaned = [];
  const cleanupErrors = [];
  if (typeof cleanupFn === "function") {
    const cleanups = await Promise.allSettled(losers.map((box) => cleanupFn(box)));
    cleanups.forEach((outcome, i) => {
      if (outcome.status === "fulfilled") {cleaned.push(losers[i]);}
      else {cleanupErrors.push({ box: losers[i], error: String(outcome.reason?.message ?? outcome.reason) });}
    });
  }

  return {
    parentBox,
    winner: winner ? { ...winner, score: winnerScore } : null,
    ranking,
    results,
    errors,
    applied,
    cleaned,
    cleanupErrors,
  };
}
