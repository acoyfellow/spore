const ORIGIN = 'https:' + String.fromCharCode(47, 47) + 'spore.internal';

const JOBS = [
  { id: "job-1", kind: "compute", cmd: "echo job-1:$((6*7))" },
  { id: "job-2", kind: "poison", cmd: "echo poison payload >&2; exit 7", patch: "echo job-2:patched-ok" },
  { id: "job-3", kind: "compute", cmd: "echo job-3:$((100+23))" },
];

const dlqStore = new Map();

async function callBox(stub, path, box, body) {
  const res = await stub.fetch(
    new Request(`${ORIGIN}${path}?box=${encodeURIComponent(box)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body || {}),
    })
  );
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

function execJob(stub, box, cmd) {
  return callBox(stub, "/exec", box, { cmd, timeoutMs: 15_000 });
}

async function runDemo(stub, box) {
  const queue = [];
  const dlq = [];
  let generation = 0;
  for (const job of JOBS) {
    if (job.kind === "poison") {
      const snap = await callBox(stub, "/snapshot/take", box, { label: `before-${job.id}` });
      generation = typeof snap.data?.generation === "number" ? snap.data.generation : 0;
    }
    const res = await execJob(stub, box, job.cmd);
    const exitCode = res.data?.exitCode ?? 1;
    const stdout = String(res.data?.stdout ?? "").trim();
    const stderr = String(res.data?.stderr ?? "").trim();
    if (exitCode !== 0) {
      const entry = {
        id: job.id,
        cmd: job.cmd,
        patch: job.patch,
        snapshotGeneration: generation,
        error: stderr || `exit ${exitCode}`,
        exitCode,
        replayed: false,
      };
      dlq.push(entry);
      queue.push({ id: job.id, kind: job.kind, status: "dead-lettered", exitCode });
    } else {
      queue.push({ id: job.id, kind: job.kind, status: "done", exitCode, output: stdout });
    }
  }
  dlqStore.set(box, dlq);
  return { queue, dlq };
}

async function runReplay(stub, box) {
  const entry = (dlqStore.get(box) || []).find((e) => !e.replayed);
  if (!entry) {return { ok: false, error: "dlq empty", replayed: false };}
  const restored = await callBox(stub, "/snapshot/restore", box, { generation: entry.snapshotGeneration });
  const res = await execJob(stub, box, entry.patch);
  const exitCode = res.data?.exitCode ?? 1;
  if (exitCode === 0) {entry.replayed = true;}
  return {
    ok: exitCode === 0 && restored.ok,
    replayed: entry.replayed,
    restoredGeneration: entry.snapshotGeneration,
    output: String(res.data?.stdout ?? "").trim(),
  };
}

export async function runQueuesLab({ env, action = "demo", box = "lab-queues" }) {
  const t0 = Date.now();
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const queueBound = Boolean(env?.SPORE_QUEUE && typeof env.SPORE_QUEUE.send === "function");
  if (action === "replay") {
    const out = await runReplay(stub, box);
    if (queueBound && out.ok) {
      await env.SPORE_QUEUE.send({ kind: "noop", box, action: "replay", ts: Date.now() }).catch(() => {});
    }
    return { ...out, queueBound, wallMs: Date.now() - t0, zeroContainers: true };
  }
  const { queue, dlq } = await runDemo(stub, box);
  if (queueBound) {
    await env.SPORE_QUEUE.send({ kind: "noop", box, action: "demo", jobs: queue.length, dlq: dlq.length, ts: Date.now() }).catch(() => {});
  }
  return { ok: true, queue, dlq, queueBound, wokenBox: box, wallMs: Date.now() - t0, zeroContainers: true };
}
