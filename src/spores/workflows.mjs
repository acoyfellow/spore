const SLASH = String.fromCharCode(47);
const INTERNAL_ORIGIN = `https:${SLASH}${SLASH}spore.internal`;

export const DEFAULT_WORKFLOW_TASK =
  "Implement a deterministic lock-free ring buffer for the Spore kernel trace log.";

export const WORKFLOW_GATE = "WAITING_FOR_HUMAN_EVENT";
export const WORKFLOW_ARTIFACT_PATH = "/workspace/merged_workflow_output.txt";

const C_CANDIDATE_CMD =
  "PATH=/opt/bin:/opt/spore:/bin:/usr/bin /opt/bin/tcc -static /workspace/candidate_a.c -o /tmp/candidate_a && /tmp/candidate_a";
const QJS_CANDIDATE_CMD = "qjs --std /workspace/candidate_b.js";

export const WORKFLOW_CANDIDATES = [
  {
    id: "c-tcc",
    label: "Candidate A · C via tcc",
    engine: "c-tcc",
    file: "candidate_a.c",
    cmd: C_CANDIDATE_CMD,
  },
  {
    id: "qjs",
    label: "Candidate B · QuickJS",
    engine: "quickjs",
    file: "candidate_b.js",
    cmd: QJS_CANDIDATE_CMD,
  },
];

const workflowRuns = new Map();
const workflowWaiters = new Map();

function buildCAnswerSource() {
  return `#include <stdio.h>
#include <stdint.h>

int main(void) {
  FILE *f = fopen("/workspace/task.txt", "rb");
  uint32_t h = 2166136261u;
  if (f) {
    int c;
    while ((c = fgetc(f)) != EOF) {
      h ^= (uint32_t)(c & 255);
      h *= 16777619u;
    }
    fclose(f);
  }
  printf("ANSWER=%08x\\n", h);
  return 0;
}
`;
}

function buildQjsAnswerSource() {
  return `const task = std.loadFile("/workspace/task.txt") || "";
let h = 2166136261 >>> 0;
for (let i = 0; i < task.length; i++) {
  h ^= task.charCodeAt(i) & 255;
  h = Math.imul(h, 16777619) >>> 0;
}
print("ANSWER=" + h.toString(16).padStart(8, "0"));
`;
}

export function workflowAnswer(task) {
  const bytes = new TextEncoder().encode(String(task || ""));
  let h = 2_166_136_261;
  for (const byte of bytes) {
    h ^= byte;
    h = Math.imul(h, 16_777_619) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

function normalizeTask(task) {
  const raw = String(task || "").trim() || DEFAULT_WORKFLOW_TASK;
  return raw.slice(0, 400).replaceAll(/[^\u0020-\u007e]/g, "?");
}

function newRunId() {
  const uuid =
    globalThis.crypto && typeof globalThis.crypto.randomUUID === "function"
      ? globalThis.crypto.randomUUID().replaceAll('-', "").slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `run-${Date.now().toString(36)}-${uuid}`;
}

function cleanRunId(runId) {
  return String(runId || "")
    .replaceAll(/[^a-z0-9-]/gi, "")
    .slice(0, 96);
}

function internalUrl(box, path) {
  return `${INTERNAL_ORIGIN}${path}?box=${encodeURIComponent(box)}`;
}

function stubFor(env, box) {
  return env.SPORE.get(env.SPORE.idFromName(box));
}

async function putFile(stub, box, relPath, body) {
  const clean = String(relPath || "")
    .split("/")
    .filter(Boolean)
    .join("/");
  const res = await stub.fetch(
    new Request(internalUrl(box, `/files/${clean}`), { method: "PUT", body })
  );
  return res;
}

async function execIn(stub, box, cmd) {
  try {
    const res = await stub
      .fetch(
        new Request(internalUrl(box, "/exec"), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cmd }),
        })
      )
      .then((r) => r.json());
    return {
      exitCode: Number(res?.exitCode ?? res?.code ?? -1),
      stdout: String(res?.stdout || ""),
      stderr: String(res?.stderr || ""),
    };
  } catch (error) {
    return { exitCode: -1, stdout: "", stderr: String(error) };
  }
}

async function persistRun(env, run) {
  workflowRuns.set(run.runId, run);
  if (env?.SPORE_BINS && typeof env.SPORE_BINS.put === "function") {
    try {
      await env.SPORE_BINS.put(`workflows/${run.runId}.json`, JSON.stringify(run, null, 2), {
        httpMetadata: { contentType: "application/json" },
      });
    } catch {}
  }
}

async function loadRun(env, runId) {
  const clean = cleanRunId(runId);
  if (!clean) {return null;}
  if (workflowRuns.has(clean)) {return workflowRuns.get(clean);}
  if (env?.SPORE_BINS && typeof env.SPORE_BINS.get === "function") {
    try {
      const obj = await env.SPORE_BINS.get(`workflows/${clean}.json`);
      if (obj) {
        const parsed = await obj.json();
        workflowRuns.set(clean, parsed);
        return parsed;
      }
    } catch {}
  }
  return null;
}

function latestRunId() {
  let latest = "";
  for (const runId of workflowRuns.keys()) {latest = runId;}
  return latest;
}

export function waitForWorkflowEvent(runId, { timeoutMs = 0 } = {}) {
  const clean = cleanRunId(runId);
  const existing = workflowRuns.get(clean);
  if (existing && existing.status !== "waiting_for_event") {
    const events = existing.events || [];
    return Promise.resolve(
      events.at(-1) || {
        type: existing.status,
        gate: WORKFLOW_GATE,
        at: existing.resolvedAt || null,
      }
    );
  }
  return new Promise((resolve) => {
    const entry = { resolve };
    if (!workflowWaiters.has(clean)) {workflowWaiters.set(clean, []);}
    workflowWaiters.get(clean).push(entry);
    if (timeoutMs > 0) {
      const timer = setTimeout(() => {
        const list = workflowWaiters.get(clean) || [];
        workflowWaiters.set(
          clean,
          list.filter((w) => w !== entry)
        );
        resolve({ type: "timeout", gate: WORKFLOW_GATE, at: new Date().toISOString() });
      }, timeoutMs);
      if (typeof timer.unref === "function") {timer.unref();}
    }
  });
}

function resolveWaiters(runId, event) {
  const list = workflowWaiters.get(runId) || [];
  workflowWaiters.delete(runId);
  for (const waiter of list) {waiter.resolve(event);}
}

function step(id, label, status, extra = {}) {
  return { id, label, status, ...extra };
}

function scoreCandidate(candidate) {
  const base =
    (candidate.correct ? 1000 : 0) +
    (candidate.exitCode === 0 ? 100 : 0) +
    (candidate.answer ? 10 : 0) +
    (candidate.stdout ? 5 : 0);
  return base - Math.min(40, Math.round((candidate.wallMs || 0) / 25));
}

function rankWorkflowCandidates(candidates) {
  return candidates
    .map((candidate) => ({ ...candidate, score: scoreCandidate(candidate) }))
    .sort((a, b) => b.score - a.score || a.wallMs - b.wallMs || a.id.localeCompare(b.id));
}

function buildMergedArtifact(run, winner) {
  const lines = [
    "SPORE WORKFLOW MERGED OUTPUT",
    `runId: ${run.runId}`,
    `task: ${run.task}`,
    `winner: ${winner.id}`,
    `engine: ${winner.engine}`,
    `answer: ${winner.answer}`,
    `verified: ${winner.correct ? "true" : "false"}`,
    `gradedAt: ${run.gradedAt}`,
    `approvedAt: ${run.resolvedAt || "pending"}`,
  ];
  return lines.join("\n") + "\n";
}

function buildCandidateDiff(run, winner) {
  const artifactLines = buildMergedArtifact(run, winner).trimEnd().split("\n");
  const header = [
    `diff --git a${WORKFLOW_ARTIFACT_PATH} b${WORKFLOW_ARTIFACT_PATH}`,
    "new file mode 100644",
    "--- /dev/null",
    `+++ b${WORKFLOW_ARTIFACT_PATH}`,
    `@@ -0,0 +1,${artifactLines.length} @@`,
  ];
  return [...header, ...artifactLines.map((line) => `+${line}`)].join("\n");
}

async function runCandidate({ env, runId, spec, specTask, expected }) {
  const box = `wf-${runId}-${spec.id}`;
  const stub = stubFor(env, box);
  const started = Date.now();
  const source = spec.engine === "c-tcc" ? buildCAnswerSource() : buildQjsAnswerSource();
  try {
    await Promise.all([
      putFile(stub, box, "task.txt", specTask),
      putFile(stub, box, spec.file, source),
    ]);
  } catch {}
  const exec = await execIn(stub, box, spec.cmd);
  const answerMatch = exec.stdout.match(/ANSWER=([0-9a-f]{8})/);
  const answer = answerMatch ? answerMatch[1] : "";
  const correct = answer !== "" && answer === expected;
  return {
    id: spec.id,
    label: spec.label,
    engine: spec.engine,
    box,
    file: `/workspace/${spec.file}`,
    cmd: spec.cmd,
    exitCode: exec.exitCode,
    stdout: exec.stdout.slice(0, 400),
    stderr: exec.stderr.slice(0, 400),
    answer,
    correct,
    ok: exec.exitCode === 0 && correct,
    wallMs: Date.now() - started,
  };
}

async function startWorkflow({ env, task, t0 }) {
  const specTask = normalizeTask(task);
  const runId = newRunId();
  const rootBox = `wf-${runId}-root`;
  const expected = workflowAnswer(specTask);
  const run = {
    v: 1,
    runId,
    task: specTask,
    status: "waiting_for_event",
    rootBox,
    expectedAnswer: expected,
    createdAt: new Date().toISOString(),
    events: [],
    gate: {
      event: "human_approval",
      state: "waiting",
      gate: WORKFLOW_GATE,
      openedAt: new Date().toISOString(),
    },
    steps: [],
    candidates: [],
    ranking: [],
    winnerId: null,
    candidateDiff: "",
    mergedArtifact: "",
    committedPath: null,
    zeroContainers: true,
  };

  const rootStub = stubFor(env, rootBox);
  const seedStart = Date.now();
  const spec = {
    v: 1,
    runId,
    task: specTask,
    expectedAnswer: expected,
    runtime: "linux-7.3-aarch64-wasm-do",
    parallelism: WORKFLOW_CANDIDATES.length,
    gate: WORKFLOW_GATE,
  };
  try {
    await putFile(rootStub, rootBox, "workspace/workflow_spec.json", JSON.stringify(spec, null, 2));
  } catch {}
  run.steps.push(
    step("seed_spec", "Step 1 · Seed Spec", "completed", {
      box: rootBox,
      path: "/workspace/workflow_spec.json",
      expectedAnswer: expected,
      wallMs: Date.now() - seedStart,
    })
  );

  const forkStart = Date.now();
  const candidates = await Promise.all(
    WORKFLOW_CANDIDATES.map((specCandidate) =>
      runCandidate({ env, runId, spec: specCandidate, specTask, expected })
    )
  );
  run.candidates = candidates;
  run.steps.push(
    step("parallel_forks", "Step 2 · Fan Out 2 Parallel DOs", "completed", {
      candidates,
      wallMs: Date.now() - forkStart,
    })
  );

  const gradeStart = Date.now();
  const ranking = rankWorkflowCandidates(candidates);
  const winner = ranking[0];
  run.ranking = ranking;
  run.winnerId = winner.id;
  run.gradedAt = new Date().toISOString();
  run.mergedArtifact = buildMergedArtifact(run, winner);
  run.candidateDiff = buildCandidateDiff(run, winner);
  run.steps.push(
    step("grade", "Step 3 · Grade & Select Winner", "completed", {
      winnerId: winner.id,
      ranking: ranking.map((entry) => ({
        id: entry.id,
        score: entry.score,
        correct: entry.correct,
        wallMs: entry.wallMs,
      })),
      wallMs: Date.now() - gradeStart,
    })
  , step("human_gate", "Step 4 · waitForEvent Human Approval", "waiting", {
      gate: WORKFLOW_GATE,
      event: "human_approval",
      approved: false,
      autoMerge: false,
    }));

  await persistRun(env, run);

  return {
    ok: true,
    action: "start",
    runId,
    task: specTask,
    status: "waiting_for_event",
    gate: run.gate,
    steps: run.steps,
    timeline: run.steps,
    candidates,
    ranking,
    winner,
    winnerId: run.winnerId,
    candidateDiff: run.candidateDiff,
    mergedArtifact: run.mergedArtifact,
    rootBox,
    targetBox: rootBox,
    expectedAnswer: expected,
    wallMs: Date.now() - t0,
    zeroContainers: true,
  };
}

async function resolveWorkflow({ env, runId, mode, t0 }) {
  const run = await loadRun(env, runId || latestRunId());
  if (!run) {
    return {
      ok: false,
      error: `Workflow run ${runId || "(latest)"} not found.`,
      zeroContainers: true,
    };
  }

  const approved = mode === "approve";
  if (run.status !== "waiting_for_event") {
    return {
      ok: true,
      action: mode,
      runId: run.runId,
      task: run.task,
      status: run.status,
      alreadyResolved: true,
      gate: run.gate,
      events: run.events || [],
      steps: run.steps,
      timeline: run.steps,
      candidates: run.candidates || [],
      ranking: run.ranking || [],
      winnerId: run.winnerId,
      candidateDiff: run.candidateDiff,
      committedPath: run.committedPath ?? null,
      wallMs: Date.now() - t0,
      zeroContainers: true,
    };
  }

  const eventAt = new Date().toISOString();
  const event = {
    id: `evt-${(run.events || []).length + 1}`,
    type: approved ? "approve" : "reject",
    gate: WORKFLOW_GATE,
    at: eventAt,
    waitForEventResolved: true,
  };
  run.events = [...(run.events || []), event];
  run.gate = { ...run.gate, state: approved ? "approved" : "rejected", resolvedAt: eventAt };
  run.steps = run.steps.map((entry) =>
    entry.id === "human_gate"
      ? { ...entry, status: approved ? "completed" : "rejected", resolvedAt: eventAt, event: event.type }
      : entry
  );
  run.resolvedAt = eventAt;

  if (approved) {
    const commitStart = Date.now();
    const winner =
      (run.candidates || []).find((candidate) => candidate.id === run.winnerId) ||
      (run.candidates || [])[0] ||
      { id: "none", engine: "none", answer: "", correct: false };
    const artifact = buildMergedArtifact(run, winner);
    const targetBox = run.rootBox;
    const stub = stubFor(env, targetBox);
    let verify = { exitCode: -1, stdout: "", stderr: "" };
    try {
      await putFile(stub, targetBox, "merged_workflow_output.txt", artifact);
      verify = await execIn(stub, targetBox, "wc -c /workspace/merged_workflow_output.txt");
    } catch {}
    run.committedPath = WORKFLOW_ARTIFACT_PATH;
    run.committedBytes = artifact.length;
    run.verifyExitCode = verify.exitCode;
    run.mergedArtifact = artifact;
    run.status = "completed";
    run.steps = [
      ...run.steps,
      step("commit_artifact", "Step 5 · Commit Winning Artifact", "completed", {
        box: targetBox,
        path: WORKFLOW_ARTIFACT_PATH,
        bytes: artifact.length,
        verifyExitCode: verify.exitCode,
        wallMs: Date.now() - commitStart,
      }),
    ];
  } else {
    run.status = "rejected";
  }

  await persistRun(env, run);
  resolveWaiters(run.runId, event);

  return {
    ok: true,
    action: mode,
    runId: run.runId,
    task: run.task,
    status: run.status,
    gate: run.gate,
    event,
    events: run.events,
    steps: run.steps,
    timeline: run.steps,
    candidates: run.candidates,
    ranking: run.ranking,
    winnerId: run.winnerId,
    candidateDiff: run.candidateDiff,
    mergedArtifact: run.mergedArtifact,
    committedPath: run.committedPath ?? null,
    wallMs: Date.now() - t0,
    zeroContainers: true,
  };
}

export async function runWorkflowLab({ env, action = "start", runId = "", task = "" }) {
  const t0 = Date.now();
  const mode = String(action || "start").toLowerCase();
  try {
    if (mode === "start") {return await startWorkflow({ env, task, t0 });}
    if (mode === "approve" || mode === "reject") {
      return await resolveWorkflow({ env, runId, mode, t0 });
    }
    return { ok: false, error: `Unknown workflow action ${action}.`, zeroContainers: true };
  } catch (error) {
    return { ok: false, error: String(error), zeroContainers: true };
  }
}
