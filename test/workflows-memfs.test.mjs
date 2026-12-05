import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  cosineSimilarity,
  embedText,
  fallbackEmbedding,
  runMemFsLab,
  DEFAULT_MEMFS_QUERY,
  MEMFS_ENGINE_AI,
  MEMFS_ENGINE_LOCAL,
  MEMFS_DEMO_DOCS,
} from "../src/spores/memfs.mjs";
import {
  runWorkflowLab,
  waitForWorkflowEvent,
  workflowAnswer,
  WORKFLOW_GATE,
  WORKFLOW_ARTIFACT_PATH,
} from "../src/spores/workflows.mjs";

function makeSporeEnv({ exec } = {}) {
  const files = new Map();
  const calls = [];
  const execHandler =
    exec ||
    (() => ({ stdout: "ANSWER=00000000\n", stderr: "", exitCode: 0 }));
  const env = {
    SPORE: {
      idFromName: (name) => name,
      get: (id) => ({
        async fetch(req) {
          const url = new URL(req.url);
          const box = url.searchParams.get("box") || String(id);
          const body = req.method === "PUT" || req.method === "POST" ? await req.text() : "";
          calls.push({ box, method: req.method, path: url.pathname, body });
          if (url.pathname.startsWith("/files/")) {
            const rel = url.pathname.slice("/files/".length);
            if (req.method === "PUT") {
              files.set(`${box}:${rel}`, body);
              return Response.json({ ok: true, path: rel });
            }
            const raw = files.get(`${box}:${rel}`);
            if (raw === undefined) {return new Response("not found", { status: 404 });}
            return new Response(raw);
          }
          if (url.pathname === "/exec") {
            const parsed = JSON.parse(body || "{}");
            return Response.json(await execHandler(box, parsed.cmd, files));
          }
          return Response.json({ ok: true });
        },
      }),
    },
  };
  return { env, files, calls };
}

function makeR2() {
  const store = new Map();
  return {
    store,
    async put(key, value) {
      store.set(key, value);
    },
    async get(key) {
      if (!store.has(key)) {return null;}
      const raw = store.get(key);
      return { async json() { return JSON.parse(raw); } };
    },
  };
}

function candidateAnswer(box, files) {
  const task = files.get(`${box}:task.txt`) || "";
  return workflowAnswer(task);
}

function workflowExec(box, cmd, files) {
  if (cmd.includes("candidate_a.c") || cmd.includes("candidate_b.js")) {
    return { stdout: `ANSWER=${candidateAnswer(box, files)}\n`, stderr: "", exitCode: 0 };
  }
  return { stdout: "17 /workspace/merged_workflow_output.txt\n", stderr: "", exitCode: 0 };
}

describe("memfs cosineSimilarity", () => {
  it("scores identical, orthogonal, and zero vectors correctly", () => {
    assert.equal(cosineSimilarity([1, 0, 0], [1, 0, 0]).toFixed(6), "1.000000");
    assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
    assert.equal(cosineSimilarity([0, 0], [1, 1]), 0);
    assert.equal(cosineSimilarity(null, [1]), 0);
    assert.equal(cosineSimilarity([], []), 0);
  });

  it("is scale invariant and bounded", () => {
    const score = cosineSimilarity([1, 2, 3], [2, 4, 6]);
    assert.ok(score > 0.999 && score <= 1);
    assert.ok(Math.abs(cosineSimilarity([1, 2], [2, 1]) - 0.8) < 1e-9);
  });
});

describe("memfs embedText fallback", () => {
  it("is deterministic for identical text", async () => {
    const a = await embedText({}, "kw_warden stops secret exfiltration in the kernel");
    const b = await embedText({}, "kw_warden stops secret exfiltration in the kernel");
    assert.equal(a.engine, MEMFS_ENGINE_LOCAL);
    assert.deepEqual(a.vector, b.vector);
    assert.equal(a.vector.length, fallbackEmbedding("x").length);
  });

  it("ranks related text above unrelated text", () => {
    const query = fallbackEmbedding("stop secret exfiltration in the kernel");
    const related = fallbackEmbedding("the kernel denies secret exfiltration with a bitboard fence");
    const unrelated = fallbackEmbedding("static musl compile flags for tcc on aarch64");
    assert.ok(cosineSimilarity(query, related) > cosineSimilarity(query, unrelated));
  });

  it("uses Workers AI when env.AI is bound", async () => {
    const env = {
      AI: {
        async run(model, input) {
          assert.equal(model, MEMFS_ENGINE_AI);
          assert.deepEqual(input, { text: ["hello"] });
          return { data: [[0.5, 0.25, 0.125]] };
        },
      },
    };
    const embedded = await embedText(env, "hello");
    assert.equal(embedded.engine, MEMFS_ENGINE_AI);
    assert.deepEqual(embedded.vector, [0.5, 0.25, 0.125]);
  });

  it("falls back deterministically when Workers AI throws", async () => {
    const env = {
      AI: {
        async run() {
          throw new Error("no ai today");
        },
      },
    };
    const embedded = await embedText(env, "kernel fence");
    assert.equal(embedded.engine, MEMFS_ENGINE_LOCAL);
    assert.deepEqual(embedded.vector, fallbackEmbedding("kernel fence"));
  });
});

describe("memfs lab", () => {
  it("indexes the four Spore operational memories and ranks the kernel fence first", async () => {
    const { env, files } = makeSporeEnv({
      exec: (box, cmd, store) => ({
        stdout: store.get(`${box}:mem/query_result.json`) || "",
        stderr: "",
        exitCode: 0,
      }),
    });
    const result = await runMemFsLab({ env, action: "demo", box: "lab-memfs-demo" });
    assert.equal(result.ok, true);
    assert.equal(result.zeroContainers, true);
    assert.equal(result.engine, MEMFS_ENGINE_LOCAL);
    assert.equal(result.docCount, MEMFS_DEMO_DOCS.length);
    assert.equal(result.query, DEFAULT_MEMFS_QUERY);
    assert.equal(result.matches.length, MEMFS_DEMO_DOCS.length);
    assert.equal(result.matches[0].slug, "kw-warden-bitboard-note");
    assert.ok(result.matches[0].score > result.matches[1].score);
    assert.match(result.unixPipeOut, /kw-warden-bitboard-note/);
    assert.ok(files.has("lab-memfs-demo:mem/kw-warden-bitboard-note.txt"));
    assert.ok(files.has("lab-memfs-demo:mem/query_result.json"));
    assert.ok(result.wallMs >= 0);
  });

  it("upserts a new memory and re-queries", async () => {
    const { env, files } = makeSporeEnv({
      exec: (box, cmd, store) => ({ stdout: store.get(`${box}:mem/query_result.json`) || "", stderr: "", exitCode: 0 }),
    });
    const first = await runMemFsLab({ env, action: "seed", box: "lab-memfs-upsert" });
    const second = await runMemFsLab({
      env,
      action: "upsert",
      box: "lab-memfs-upsert",
      docTitle: "Kernel egress firewall note",
      docBody: "A second kernel egress firewall blocks secret exfiltration by dropping NET_EGRESS at the syscall fence.",
      query: "kernel egress firewall secret exfiltration",
    });
    assert.equal(second.ok, true);
    assert.equal(second.docCount, first.docCount + 1);
    assert.ok(second.matches.some((match) => match.slug === "kernel-egress-firewall-note"));
    assert.ok(files.has("lab-memfs-upsert:mem/kernel-egress-firewall-note.txt"));
  });

  it("rejects an upsert without a body", async () => {
    const { env } = makeSporeEnv();
    const result = await runMemFsLab({ env, action: "upsert", docTitle: "empty" });
    assert.equal(result.ok, false);
    assert.match(result.error, /docTitle and docBody/);
  });
});

describe("durable workflow engine", () => {
  it("runs seed, two parallel DO forks, grade, then pauses at the human gate", async () => {
    const { env, files } = makeSporeEnv({ exec: workflowExec });
    const r2 = makeR2();
    env.SPORE_BINS = r2;
    const task = "Implement a deterministic lock-free ring buffer for the Spore kernel trace log.";
    const started = await runWorkflowLab({ env, action: "start", task });

    assert.equal(started.ok, true);
    assert.equal(started.zeroContainers, true);
    assert.equal(started.status, "waiting_for_event");
    assert.equal(started.gate.gate, WORKFLOW_GATE);
    assert.match(started.runId, /^run-/);
    assert.equal(started.steps.length, 4);
    assert.deepEqual(
      started.steps.map((step) => step.id),
      ["seed_spec", "parallel_forks", "grade", "human_gate"]
    );
    assert.equal(started.steps[0].status, "completed");
    assert.equal(started.steps[1].status, "completed");
    assert.equal(started.steps[2].status, "completed");
    assert.equal(started.steps[3].status, "waiting");
    assert.equal(started.steps[3].gate, WORKFLOW_GATE);
    assert.equal(started.steps[3].autoMerge, false);

    assert.equal(started.candidates.length, 2);
    assert.deepEqual(started.candidates.map((c) => c.id).sort(), ["c-tcc", "qjs"]);
    assert.ok(started.candidates.every((c) => c.correct && c.exitCode === 0));
    assert.ok(started.candidates.every((c) => c.answer === workflowAnswer(task)));
    assert.ok(started.ranking.length === 2);
    assert.ok(started.ranking[0].score >= started.ranking[1].score);
    assert.equal(started.winnerId, started.ranking[0].id);
    assert.equal(started.winner.id, started.winnerId);

    assert.match(started.candidateDiff, /merged_workflow_output\.txt/);
    assert.ok(started.candidateDiff.split("\n").some((line) => line.startsWith("+winner:")));
    assert.ok(files.has(`${started.rootBox}:workspace/workflow_spec.json`));
    assert.equal(files.has(`${started.rootBox}:merged_workflow_output.txt`), false);
    assert.ok(r2.store.has(`workflows/${started.runId}.json`));
    const persisted = JSON.parse(r2.store.get(`workflows/${started.runId}.json`));
    assert.equal(persisted.status, "waiting_for_event");
  });

  it("resolves waitForEvent and commits the winning artifact on approve", async () => {
    const { env, files } = makeSporeEnv({ exec: workflowExec });
    const started = await runWorkflowLab({ env, action: "start", task: "grade two kernel candidates" });
    const waiter = waitForWorkflowEvent(started.runId, { timeoutMs: 2000 });
    const approved = await runWorkflowLab({ env, action: "approve", runId: started.runId });

    const event = await waiter;
    assert.equal(event.type, "approve");
    assert.equal(event.waitForEventResolved, true);
    assert.equal(approved.ok, true);
    assert.equal(approved.status, "completed");
    assert.equal(approved.committedPath, WORKFLOW_ARTIFACT_PATH);
    assert.equal(approved.gate.state, "approved");
    assert.equal(approved.events.length, 1);
    assert.equal(approved.steps.length, 5);
    assert.equal(approved.steps[3].status, "completed");
    assert.equal(approved.steps[4].id, "commit_artifact");
    assert.equal(approved.steps[4].status, "completed");

    const committed = files.get(`${started.rootBox}:merged_workflow_output.txt`);
    assert.ok(committed);
    assert.match(committed, /SPORE WORKFLOW MERGED OUTPUT/);
    assert.match(committed, new RegExp(`winner: ${started.winnerId}`));
    assert.match(committed, new RegExp(`answer: ${workflowAnswer("grade two kernel candidates")}`));

    const again = await runWorkflowLab({ env, action: "approve", runId: started.runId });
    assert.equal(again.alreadyResolved, true);
    assert.equal(again.status, "completed");
  });

  it("rejects a run without committing the artifact", async () => {
    const { env, files } = makeSporeEnv({ exec: workflowExec });
    const started = await runWorkflowLab({ env, action: "start", task: "reject me" });
    const rejected = await runWorkflowLab({ env, action: "reject", runId: started.runId });
    assert.equal(rejected.ok, true);
    assert.equal(rejected.status, "rejected");
    assert.equal(rejected.gate.state, "rejected");
    assert.equal(rejected.steps[3].status, "rejected");
    assert.equal(rejected.committedPath, null);
    assert.equal(files.has(`${started.rootBox}:merged_workflow_output.txt`), false);
  });

  it("loads a persisted run from R2 and reports unknown runs", async () => {
    const { env } = makeSporeEnv({ exec: workflowExec });
    const r2 = makeR2();
    env.SPORE_BINS = r2;
    const started = await runWorkflowLab({ env, action: "start", task: "durable across restarts" });
    const raw = r2.store.get(`workflows/${started.runId}.json`);
    assert.ok(raw);
    const hydrated = await runWorkflowLab({ env, action: "approve", runId: started.runId });
    assert.equal(hydrated.status, "completed");

    const missing = await runWorkflowLab({ env, action: "approve", runId: "run-does-not-exist" });
    assert.equal(missing.ok, false);
    assert.match(missing.error, /not found/);
  });

  it("returns a structured error for an unknown action", async () => {
    const { env } = makeSporeEnv({ exec: workflowExec });
    const result = await runWorkflowLab({ env, action: "explode" });
    assert.equal(result.ok, false);
    assert.equal(result.zeroContainers, true);
    assert.match(result.error, /Unknown workflow action/);
  });
});
