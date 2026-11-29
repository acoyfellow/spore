const base = (process.argv[2] || "https://spore.customer0.dev").replace(/\/+$/, "");
const prefix = `bench-${Date.now().toString(36)}`;
const boxes = [];

function stats(arr) {
  const sorted = [...arr].sort((a, b) => a - b);
  return {
    min: sorted[0] ?? 0,
    p50: sorted[Math.floor(sorted.length / 2)] ?? 0,
    max: sorted[sorted.length - 1] ?? 0,
    samples: sorted,
  };
}

async function timedJson(path, init = {}) {
  const t0 = performance.now();
  const res = await fetch(`${base}${path}`, init);
  const data = await res.json();
  const wallMs = Math.round(performance.now() - t0);
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${path}: ${JSON.stringify(data)}`);
  return { wallMs, data };
}

try {
  const coldWalls = [];
  const coldExecs = [];
  for (let i = 0; i < 3; i++) {
    const b = `${prefix}-cold-${i}`;
    boxes.push(b);
    const r = await timedJson(`/api/exec?box=${b}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd: "uname -m" }),
    });
    coldWalls.push(r.wallMs);
    coldExecs.push(r.data.execMs ?? 0);
  }

  const mainBox = `${prefix}-main`;
  boxes.push(mainBox);
  await timedJson(`/api/exec?box=${mainBox}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ cmd: "echo seed > /workspace/base.txt" }),
  });

  const warmWalls = [];
  const warmExecs = [];
  for (let i = 0; i < 5; i++) {
    const r = await timedJson(`/api/exec?box=${mainBox}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd: "echo ok" }),
    });
    warmWalls.push(r.wallMs);
    warmExecs.push(r.data.execMs ?? 0);
  }

  const jqBox = `${prefix}-jq`;
  boxes.push(jqBox);
  await timedJson(`/api/files/nums.json?box=${jqBox}`, { method: "PUT", body: '{"nums":[10,20,12]}' });
  await timedJson(`/api/exec?box=${jqBox}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ cmd: "true" }),
  });
  const jqWalls = [];
  const jqExecs = [];
  for (let i = 0; i < 3; i++) {
    const r = await timedJson(`/api/exec?box=${jqBox}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd: 'jq ".nums | add" /workspace/nums.json' }),
    });
    jqWalls.push(r.wallMs);
    jqExecs.push(r.data.execMs ?? 0);
  }

  const jsWalls = [];
  const jsExecs = [];
  for (let i = 0; i < 2; i++) {
    const jsBox = `${prefix}-js-${i}`;
    boxes.push(jsBox);
    await timedJson(`/api/exec?box=${jsBox}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd: "true" }),
    });
    const r = await timedJson(`/api/js?box=${jsBox}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code: "const x = JSON.parse(std.in.readAsString()); console.log(x.a * x.b);",
        input: { a: 17, b: 23 },
      }),
    });
    jsWalls.push(r.wallMs);
    jsExecs.push(r.data.execMs ?? 0);
  }

  const txBox = `${prefix}-tx`;
  boxes.push(txBox);
  await timedJson(`/api/exec?box=${txBox}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ cmd: "echo seed > /workspace/base.txt" }),
  });
  const sqlCreate = await timedJson(`/api/exec?box=${txBox}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      cmd: 'sqlite3 /workspace/bench.db "CREATE TABLE m(k TEXT, v INT); INSERT INTO m VALUES (\'a\', 1),(\'b\', 2); SELECT sum(v) FROM m;"',
    }),
  });
  const stepBeforeMut = sqlCreate.data.step;

  const shadowRun = await timedJson(`/api/exec?box=${txBox}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ cmd: "echo temp > /workspace/tmp.txt && rm /workspace/base.txt", shadow: true }),
  });

  await timedJson(`/api/exec?box=${txBox}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ cmd: "echo mutated > /workspace/extra.txt" }),
  });
  const rewindRun = await timedJson(`/api/rewind?box=${txBox}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ step: stepBeforeMut }),
  });

  const forkTargets = [1, 2, 3, 4, 5].map((n) => {
    const b = `${prefix}-fork-${n}`;
    boxes.push(b);
    return { box: b, cmd: `cat /workspace/base.txt && echo branch-${n}` };
  });
  const forkRun = await timedJson(`/api/fork?box=${txBox}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ targets: forkTargets }),
  });

  const mcpRun = await timedJson(`/mcp?box=${txBox}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "exec", arguments: { cmd: "cat /workspace/base.txt" } },
    }),
  });

  const receipt = {
    measuredAt: new Date().toISOString(),
    target: base,
    containerSeconds: 0,
    results: {
      coldBootAndUname: { wallMs: stats(coldWalls), serverExecMs: stats(coldExecs) },
      warmShellExec: { wallMs: stats(warmWalls), serverExecMs: stats(warmExecs) },
      jqTransform: { wallMs: stats(jqWalls), serverExecMs: stats(jqExecs) },
      quickjsEval: { wallMs: stats(jsWalls), serverExecMs: stats(jsExecs) },
      sqliteInSqlite: { wallMs: sqlCreate.wallMs, serverExecMs: sqlCreate.data.execMs, stdout: sqlCreate.data.stdout.trim() },
      shadowRunDiffAndRollback: { wallMs: shadowRun.wallMs, serverExecMs: shadowRun.data.execMs, diff: shadowRun.data.diff },
      transactionalRewind: { wallMs: rewindRun.wallMs, rewoundToStep: rewindRun.data.step },
      parallel5WayForkAndExec: { wallMs: forkRun.wallMs, forksSucceeded: forkRun.body?.forks?.length ?? forkRun.data.forks.length },
      mcpToolsCall: { wallMs: mcpRun.wallMs, isError: Boolean(mcpRun.data?.result?.isError) },
    },
    publishedReferenceRangesNotMeasuredHere: {
      cloudflareSandboxSdkContainers: { coldStart: "~1-4s", ram: "multi-GB", strengths: "Docker, Git, Node, Python, outbound net" },
      e2bFirecracker: { coldStart: "~150-400ms", ram: "multi-GB", strengths: "full Linux microVM + packages" },
      modalSandboxes: { coldStart: "~500ms-2s", ram: "multi-GB + GPU", strengths: "Python/ML/heavy builds" },
      flyMachines: { coldStart: "~300ms-1s", ram: "256MiB-64GiB", strengths: "full regional Docker microVMs" },
    },
    sporeLimits: [
      "64 MiB guest RAM (no npm/cargo/webpack/vitest builds)",
      "jit: false interpreter overhead on CPU-heavy loops",
      "airgapped by default (no guest eth0)",
      "BusyBox + jq + qjs + sqlite3 userland (no git/node/python)",
    ],
  };

  console.log(JSON.stringify(receipt, null, 2));
} finally {
  await Promise.all(
    boxes.map((b) => fetch(`${base}/api/reset?box=${encodeURIComponent(b)}&wipe=1`, { method: "POST" }).catch(() => {})),
  );
}
