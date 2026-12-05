export function computeFirstDivergence(baseline, target) {
  const baseExecs = (baseline?.kernel?.execs || []).map((e) => e.path);
  const targExecs = (target?.kernel?.execs || []).map((e) => e.path);
  const maxExec = Math.max(baseExecs.length, targExecs.length);
  for (let i = 0; i < maxExec; i++) {
    if (baseExecs[i] !== targExecs[i]) {
      return {
        kind: "exec",
        index: i,
        baseline: baseExecs[i] || null,
        diverged: targExecs[i] || null,
      };
    }
  }

  const baseFiles = new Set((baseline?.kernel?.files || []).map((f) => f.path));
  for (const f of target?.kernel?.files || []) {
    if (!baseFiles.has(f.path)) {
      return {
        kind: "file_access",
        syscall: f.syscall || "openat",
        baseline: null,
        diverged: f.path,
      };
    }
  }

  const baseNet = (baseline?.kernel?.networkAttempts || []).length;
  const targNet = (target?.kernel?.networkAttempts || []).length;
  if (targNet !== baseNet) {
    return {
      kind: "network_attempt",
      baseline: baseNet,
      diverged: targNet,
    };
  }

  if ((baseline?.exitCode ?? 0) !== (target?.exitCode ?? 0)) {
    return {
      kind: "exit_code",
      baseline: baseline?.exitCode ?? 0,
      diverged: target?.exitCode ?? 0,
    };
  }

  const baseOut = String(baseline?.stdout || "").trim();
  const targOut = String(target?.stdout || "").trim();
  if (baseOut !== targOut) {
    return {
      kind: "stdout",
      baseline: baseOut.slice(0, 120),
      diverged: targOut.slice(0, 120),
    };
  }

  return null;
}

export async function runSwarm({
  parentBox,
  workers,
  forkFn,
  execFn,
  cleanupFn,
  timeoutMs = 15_000,
}) {
  if (!Array.isArray(workers) || workers.length === 0) {
    throw new Error("workers[] must be a non-empty array");
  }
  if (workers.length > 8) {
    throw new Error("Maximum 8 parallel swarm workers per call");
  }

  const t0 = Date.now();
  const stamp = Date.now().toString(36).slice(-5);

  const results = await Promise.all(
    workers.map(async (worker, idx) => {
      const id = String(worker.id || `w${idx + 1}`);
      const forkBox = `${parentBox}-sw-${idx + 1}-${stamp}`;
      const wt0 = Date.now();
      try {
        await forkFn(parentBox, forkBox);
        const execRes = await execFn(forkBox, String(worker.cmd || ""), {
          timeoutMs: worker.timeoutMs || timeoutMs,
        });
        const blocked = Boolean(execRes.blocked) || (execRes.kwWardenDenies?.length || 0) > 0;
        const ok = Boolean(execRes.ok) && !blocked && (execRes.exitCode ?? 1) === 0;
        return {
          id,
          role: worker.role || "worker",
          forkBox,
          cmd: String(worker.cmd || ""),
          ok,
          blocked,
          blockSource: execRes.blockSource || null,
          exitCode: execRes.exitCode ?? (blocked ? 1 : 0),
          stdout: String(execRes.stdout || "").trim(),
          stderr: String(execRes.stderr || "").trim(),
          execMs: execRes.execMs ?? Date.now() - wt0,
          wallMs: Date.now() - wt0,
          syscalls: execRes.kernel?.syscalls?.total ?? 0,
          kernel: execRes.kernel || null,
          diff: execRes.diff || null,
        };
      } catch (error) {
        return {
          id,
          role: worker.role || "worker",
          forkBox,
          cmd: String(worker.cmd || ""),
          ok: false,
          blocked: false,
          blockSource: null,
          exitCode: 1,
          stdout: "",
          stderr: String(error?.message || error),
          execMs: Date.now() - wt0,
          wallMs: Date.now() - wt0,
          syscalls: 0,
          kernel: null,
          diff: null,
        };
      } finally {
        if (cleanupFn) {
          await cleanupFn(forkBox).catch(() => {});
        }
      }
    })
  );

  const passing = results
    .filter((r) => r.ok && !r.blocked)
    .sort((a, b) => a.syscalls - b.syscalls || a.execMs - b.execMs);

  const winner = passing[0] || null;
  const baseline = winner || results[0];

  const enriched = results.map((r) => ({
    id: r.id,
    role: r.role,
    forkBox: r.forkBox,
    ok: r.ok,
    blocked: r.blocked,
    blockSource: r.blockSource,
    exitCode: r.exitCode,
    stdout: r.stdout,
    stderr: r.stderr,
    execMs: r.execMs,
    wallMs: r.wallMs,
    syscalls: r.syscalls,
    divergence: r.id === baseline.id ? null : computeFirstDivergence(baseline, r),
  }));

  return {
    parentBox,
    workerCount: results.length,
    passedCount: passing.length,
    blockedCount: results.filter((r) => r.blocked).length,
    wallMs: Date.now() - t0,
    winnerId: winner ? winner.id : null,
    workers: enriched,
  };
}
