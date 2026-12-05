export function analyzeHotSequences(traces) {
  const map = new Map();
  for (const t of traces || []) {
    if (!t.seq3_hmac) {continue;}
    const cur = map.get(t.seq3_hmac) || {
      seq3Hmac: t.seq3_hmac,
      label: t.seq3_label || t.argv0 || "sequence",
      count: 0,
      totalWallMs: 0,
      avgWallMs: 0,
      score: 0,
    };
    cur.count += 1;
    cur.totalWallMs += Number(t.wall_ms || 0);
    cur.avgWallMs = Math.round((cur.totalWallMs / cur.count) * 10) / 10;
    cur.score = Math.round(cur.count * cur.avgWallMs);
    map.set(t.seq3_hmac, cur);
  }
  return [...map.values()].sort((a, b) => b.score - a.score).slice(0, 10);
}

export function buildTaintHeatmap(traces) {
  const cells = new Map();
  const recommendations = [];
  for (const t of traces || []) {
    const taint = t.taint_labels || "clean";
    const target = t.target || t.path_class || t.argv0 || "local";
    const verdict = t.verdict || "ok";
    const key = `${taint}|${target}|${verdict}`;
    const cur = cells.get(key) || {
      taint,
      target,
      verdict,
      count: 0,
      nearMiss: false,
    };
    cur.count += 1;
    const risky = taint !== "clean" && (t.kind === "net_flow" || t.kind === "mcp_call" || t.kind === "exec");
    if (risky && (verdict === "ok" || verdict === "allow")) {
      cur.nearMiss = true;
    }
    cells.set(key, cur);
  }
  const rows = [...cells.values()].sort((a, b) => Number(b.nearMiss) - Number(a.nearMiss) || b.count - a.count);
  for (const r of rows) {
    if (r.nearMiss && recommendations.length < 4) {
      recommendations.push({
        target: r.target,
        taint: r.taint,
        suggestedRule: `deny_if_tainted("${r.taint}", "${r.target}")`,
      });
    }
  }
  return { rows: rows.slice(0, 20), recommendations };
}

export function buildForkFlamegraph(traces) {
  const nodes = new Map();
  for (const t of traces || []) {
    const id = t.box_id || "default";
    const cur = nodes.get(id) || {
      boxId: id,
      parentBoxId: t.parent_box_id || "",
      forkDepth: Number(t.fork_depth || 0),
      events: 0,
      totalWallMs: 0,
      totalBytesOut: 0,
      costMicroUsd: 0,
      errors: 0,
    };
    cur.events += 1;
    cur.totalWallMs += Number(t.wall_ms || 0);
    cur.totalBytesOut += Number(t.bytes_out || 0);
    cur.costMicroUsd += Number(t.cost_micro_usd || 0);
    if (t.verdict === "fail" || t.verdict === "deny" || t.verdict === "error" || Number(t.exit_code || 0) !== 0) {
      cur.errors += 1;
    }
    nodes.set(id, cur);
  }
  const list = [...nodes.values()].sort((a, b) => a.forkDepth - b.forkDepth || b.totalWallMs - a.totalWallMs);
  const maxWall = Math.max(1, ...list.map((n) => n.totalWallMs));
  return list.map((n) => ({
    ...n,
    widthPct: Math.max(8, Math.round((n.totalWallMs / maxWall) * 100)),
  }));
}

export function buildTraceAnalyticsReport(traces) {
  const list = Array.isArray(traces) ? traces : [];
  const byKind = {};
  for (const t of list) {
    byKind[t.kind] = (byKind[t.kind] || 0) + 1;
  }
  return {
    totalEvents: list.length,
    byKind,
    hotSequences: analyzeHotSequences(list),
    taintHeatmap: buildTaintHeatmap(list),
    flamegraph: buildForkFlamegraph(list),
    recent: list.slice(-25).reverse(),
  };
}

export async function runTraceToolsShowcase({ env, mode = "all", box = "lab-traces" }) {
  const t0 = Date.now();
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const q = `?box=${encodeURIComponent(box)}`;

  let sequenceResult = null;
  let loopResult = null;
  let gradientResult = null;

  if (mode === "all" || mode === "sequence") {
    const shellStart = Date.now();
    for (let i = 0; i < 3; i++) {
      await stub.fetch(
        new Request(`https://spore.internal/exec${q}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            cmd: `echo "10 20 30 40 50" | tr ' ' '\\n' | awk '{s+=$1} END {print s}'`,
          }),
        })
      );
    }
    const shellAvgMs = Math.round((Date.now() - shellStart) / 3);

    const fusedC = `#include <stdio.h>
int main(void) {
  int nums[5] = {10, 20, 30, 40, 50};
  int s = 0;
  for (int i = 0; i < 5; i++) s += nums[i];
  printf("%d\\n", s);
  return 0;
}
`;
    await stub.fetch(new Request(`https://spore.internal/files/fused_seq.c${q}`, { method: "PUT", body: fusedC }));
    await stub.fetch(
      new Request(`https://spore.internal/exec${q}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cmd: "PATH=/opt/bin:/opt/spore:/bin:/usr/bin /opt/bin/tcc -static /workspace/fused_seq.c -o /tmp/fused_seq",
        }),
      })
    );
    const binStart = Date.now();
    const binRes = await stub
      .fetch(
        new Request(`https://spore.internal/exec${q}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cmd: "/tmp/fused_seq" }),
        })
      )
      .then((r) => r.json());
    const compiledMs = Date.now() - binStart;
    sequenceResult = {
      pattern: "echo -> tr -> awk (3-step pipeline)",
      shellAvgMs,
      compiledMs,
      output: String(binRes?.stdout || "").trim(),
      speedupX: compiledMs > 0 ? Math.round((shellAvgMs / compiledMs) * 10) / 10 : 1,
    };
  }

  if (mode === "all" || mode === "loop") {
    for (let i = 0; i < 3; i++) {
      await stub.fetch(
        new Request(`https://spore.internal/exec${q}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cmd: "cat /workspace/missing-file-loop.txt" }),
        })
      );
    }
    const loopCheck = await stub
      .fetch(new Request(`https://spore.internal/traces/loop-check${q}`, { method: "POST" }))
      .then((r) => r.json());
    loopResult = loopCheck;
  }

  if (mode === "all" || mode === "gradients") {
    const candidates = [
      { id: "v1-shell-loop", skill: "shell-sum", cmd: "i=1; s=0; while [ $i -le 100 ]; do s=$((s+i)); i=$((i+1)); done; echo $s" },
      { id: "v2-awk-fast", skill: "awk-sum", cmd: "awk 'BEGIN{s=0; for(i=1;i<=100;i++) s+=i; print s}'" },
      { id: "v3-qjs-closed", skill: "qjs-gauss", cmd: "qjs -e 'print((100*101)/2)'" },
    ];
    const suffix = Date.now().toString(36).slice(-4);
    const scored = await Promise.all(
      candidates.map(async (c) => {
        const childBox = `grad-${c.id}-${suffix}`;
        const childStub = env.SPORE.get(env.SPORE.idFromName(childBox));
        const t1 = Date.now();
        const res = await childStub
          .fetch(
            new Request(`https://spore.internal/exec?box=${encodeURIComponent(childBox)}`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ cmd: c.cmd }),
            })
          )
          .then((r) => r.json());
        const wallMs = Date.now() - t1;
        const ok = String(res?.stdout || "").trim() === "5050" && Number(res?.exitCode ?? res?.code ?? 1) === 0;
        const loss = ok ? wallMs : 99_999;
        return {
          id: c.id,
          skill: c.skill,
          box: childBox,
          ok,
          stdout: String(res?.stdout || "").trim(),
          wallMs,
          loss,
        };
      })
    );
    scored.sort((a, b) => a.loss - b.loss);
    gradientResult = {
      lossFunction: "pass(output==5050) ? wallMs : 99999",
      winner: scored[0],
      candidates: scored,
    };
  }

  const traceRes = await stub.fetch(new Request(`https://spore.internal/traces${q}`)).then((r) => r.json());

  return {
    ok: true,
    box,
    wallMs: Date.now() - t0,
    zeroContainers: true,
    sequenceCompiler: sequenceResult,
    loopBreaker: loopResult,
    skillGradients: gradientResult,
    report: traceRes?.report || buildTraceAnalyticsReport(traceRes?.traces || []),
  };
}
