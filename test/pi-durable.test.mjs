import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { MemoryFs } from "unkernel";
import { WorkspaceStore } from "../src/workspace-store.mjs";
import { sporeExecutionEnv, toWorkspaceRelative } from "../src/pi-env.mjs";
import {
  DEFAULT_PI_MODEL,
  PI_MODELS,
  PI_PROVIDER_ID,
  SporePiSession,
  resolvePiModelId,
  toOpenAiMessages,
  unwrapToolArgs,
  workersAiBindingProvider,
} from "../src/pi-session.mjs";

function makeDoStorage() {
  const db = new DatabaseSync(":memory:");
  const sql = {
    exec(query, ...params) {
      const normalized = String(query).trim();
      const bound = params.map((p) => (p instanceof ArrayBuffer ? new Uint8Array(p) : p));
      if (bound.length === 0 && normalized.includes(";")) {
        db.exec(normalized);
        return {
          toArray: () => [],
          one: () => null,
          next: () => ({ done: true, value: undefined }),
          [Symbol.iterator]: () => [][Symbol.iterator](),
        };
      }
      const stmt = db.prepare(normalized);
      if (/^(SELECT|PRAGMA|WITH)\b/i.test(normalized) || /\bRETURNING\b/i.test(normalized)) {
        const rows = stmt.all(...bound);
        let idx = 0;
        return {
          toArray: () => rows,
          one: () => rows[0] ?? null,
          next: () =>
            idx < rows.length ? { done: false, value: rows[idx++] } : { done: true, value: undefined },
          [Symbol.iterator]: () => rows[Symbol.iterator](),
        };
      }
      stmt.run(...bound);
      return {
        toArray: () => [],
        one: () => null,
        next: () => ({ done: true, value: undefined }),
        [Symbol.iterator]: () => [][Symbol.iterator](),
      };
    },
  };
  return {
    db,
    sql,
    storage: {
      sql,
      async transaction(fn) {
        return await fn();
      },
      transactionSync(fn) {
        return fn();
      },
    },
  };
}

function makeMockBox(sql, opts = {}) {
  const workspaceFs = new MemoryFs();
  const workspaceStore = new WorkspaceStore(sql, workspaceFs);
  const events = [];
  const deniedPatterns = opts.deniedPatterns || [];
  const execCalls = [];
  return {
    boxName: opts.boxName || "test-box",
    workspaceFs,
    workspaceStore,
    events,
    execCalls,
    warden: {
      inspect(stepText) {
        const blocked = deniedPatterns.some((pat) => stepText.includes(pat));
        return blocked ? { blocked: true, action: "DENY_RULE", generation: 1 } : { blocked: false, action: "ALLOW", generation: 1 };
      },
    },
    tracer: {
      setBoxId() {},
      record(kind, details) {
        events.push({ kind, ...details });
      },
    },
    kwWarden: {
      bitboard: {
        snapshot: () => ({ hex: "0x0000000000000001" }),
      },
    },
    snapshotStore: {
      latestGeneration: () => 2,
    },
    async flushGuestFsCache() {},
    async execShell(cmd, execOpts) {
      execCalls.push({ cmd, cwd: execOpts?.cwd });
      return { exitCode: 0, stdout: `ran:${cmd}\n`, stderr: "" };
    },
  };
}

test("toWorkspaceRelative normalizes workspace paths and rejects escapes", () => {
  assert.equal(toWorkspaceRelative("/workspace"), "/");
  assert.equal(toWorkspaceRelative("/workspace/src/app.c"), "/src/app.c");
  assert.equal(toWorkspaceRelative("/workspace/a/../b.txt"), "/b.txt");
  assert.equal(toWorkspaceRelative("/etc/passwd"), null);
});

test("unwrapToolArgs safely unwraps Granite double-encoded JSON arguments", () => {
  assert.deepEqual(unwrapToolArgs({ path: "/workspace/a.txt" }), { path: "/workspace/a.txt" });
  assert.deepEqual(unwrapToolArgs('{"path":"/workspace/a.txt"}'), { path: "/workspace/a.txt" });
  const doubleEncoded = JSON.stringify(JSON.stringify({ path: "/workspace/a.txt", content: "hi" }));
  assert.deepEqual(unwrapToolArgs(doubleEncoded), { path: "/workspace/a.txt", content: "hi" });
  assert.deepEqual(unwrapToolArgs("not-json"), {});
  assert.deepEqual(unwrapToolArgs(null), {});
});

test("resolvePiModelId defaults to Granite 4.0 H Micro and validates catalog", () => {
  assert.equal(DEFAULT_PI_MODEL, "@cf/ibm-granite/granite-4.0-h-micro");
  assert.equal(resolvePiModelId(""), DEFAULT_PI_MODEL);
  assert.equal(resolvePiModelId("unknown-model"), DEFAULT_PI_MODEL);
  assert.equal(resolvePiModelId(PI_MODELS[1].id), PI_MODELS[1].id);
});

test("sporeExecutionEnv persists files to DO SQLite, enforces Warden, and executes bash", async () => {
  const { sql } = makeDoStorage();
  const box = makeMockBox(sql, { deniedPatterns: [".env", "rm -rf"] });
  const env = sporeExecutionEnv(box);

  const wrote = await env.writeFile("notes/hello.txt", "line1\nline2\nline3\n", BACKGROUND_CONTEXT);
  assert.equal(wrote.ok, true);
  assert.equal(box.workspaceStore.listHistory(10).length, 1);

  const read = await env.readTextFile("/workspace/notes/hello.txt", BACKGROUND_CONTEXT);
  assert.equal(read.ok, true);
  assert.equal(read.value, "line1\nline2\nline3\n");

  const readerRes = await env.openBinaryReader("notes/hello.txt", BACKGROUND_CONTEXT);
  assert.equal(readerRes.ok, true);
  const scan = await readerRes.value.scanLines({ startLine: 0, endLine: 2 }, BACKGROUND_CONTEXT);
  assert.equal(scan.ok, true);
  assert.equal(scan.value.newlines, 3);

  const listed = await env.listDir("/workspace/notes", BACKGROUND_CONTEXT);
  assert.equal(listed.ok, true);
  assert.equal(listed.value.length, 1);
  assert.equal(listed.value[0].name, "hello.txt");

  const blockedWrite = await env.writeFile(".env", "SECRET=1", BACKGROUND_CONTEXT);
  assert.equal(blockedWrite.ok, false);
  assert.equal(blockedWrite.error.code, "permission_denied");

  const chunks = [];
  const execOk = await env.exec(
    "echo hello",
    { onOutput: (chunk) => chunks.push(chunk) },
    BACKGROUND_CONTEXT
  );
  assert.equal(execOk.ok, true);
  assert.equal(execOk.value.exitCode, 0);
  assert.equal(chunks.join(""), "ran:echo hello\n");

  const blockedExec = await env.exec("rm -rf /", {}, BACKGROUND_CONTEXT);
  assert.equal(blockedExec.ok, false);
  assert.equal(blockedExec.error.code, "spawn_error");
});

test("workersAiBindingProvider streams SSE text and unwraps tool calls", async () => {
  const enc = new TextEncoder();
  const sseLines = [
    `data: ${JSON.stringify({ choices: [{ delta: { content: "Checking " } }] })}\n\n`,
    `data: ${JSON.stringify({ choices: [{ delta: { content: "workspace." } }] })}\n\n`,
    `data: ${JSON.stringify({
      choices: [
        {
          delta: {
            tool_calls: [
              {
                index: 0,
                id: "call_1",
                function: {
                  name: "read",
                  arguments: JSON.stringify(JSON.stringify({ path: "/workspace/README.md" })),
                },
              },
            ],
          },
        },
      ],
    })}\n\n`,
    "data: [DONE]\n\n",
  ];

  const fakeAi = {
    async run(modelId, inputs) {
      assert.equal(modelId, DEFAULT_PI_MODEL);
      assert.equal(inputs.stream, true);
      const stream = new ReadableStream({
        start(controller) {
          for (const line of sseLines) {controller.enqueue(enc.encode(line));}
          controller.close();
        },
      });
      return new Response(stream, { headers: { "content-type": "text/event-stream" } });
    },
  };

  const provider = workersAiBindingProvider(fakeAi);
  assert.equal(provider.id, PI_PROVIDER_ID);
  const model = provider.getModels().find((m) => m.id === DEFAULT_PI_MODEL);
  assert.ok(model);

  const eventStream = provider.stream(model, {
    messages: [{ role: "user", content: [{ type: "text", text: "Read README" }] }],
  });
  const finalMsg = await eventStream.result();
  assert.equal(finalMsg.stopReason, "toolUse");
  assert.equal(finalMsg.content[0].type, "text");
  assert.equal(finalMsg.content[0].text, "Checking workspace.");
  assert.equal(finalMsg.content[1].type, "toolCall");
  assert.equal(finalMsg.content[1].name, "read");
  assert.deepEqual(finalMsg.content[1].arguments, { path: "/workspace/README.md" });

  const openAiMsgs = toOpenAiMessages([
    { role: "system", content: "sys", sections: { a: "extra" } },
    { role: "user", content: [{ type: "text", text: "hi" }] },
    finalMsg,
    { role: "toolResult", toolCallId: "call_1", content: [{ type: "text", text: "ok" }] },
  ]);
  assert.equal(openAiMsgs.length, 4);
  assert.equal(openAiMsgs[0].role, "system");
  assert.equal(openAiMsgs[3].tool_call_id, "call_1");
});

test("SporePiSession runs durable coding-tool turn and forks universe at turn 1", async () => {
  const { sql, storage } = makeDoStorage();
  const box = makeMockBox(sql, { boxName: "pi-alpha" });
  const forkedPuts = [];
  const forkedSeeds = [];
  let aiCallCount = 0;

  const fakeEnv = {
    AI: {
      async run() {
        aiCallCount++;
        if (aiCallCount === 1) {
          return {
            choices: [
              {
                message: {
                  content: "",
                  tool_calls: [
                    {
                      id: "tc_write_1",
                      function: {
                        name: "write",
                        arguments: JSON.stringify({ path: "/workspace/hello.txt", content: "universe-one\n" }),
                      },
                    },
                  ],
                },
              },
            ],
          };
        }
        return {
          choices: [
            {
              message: {
                content: "Wrote /workspace/hello.txt with universe-one.",
              },
            },
          ],
        };
      },
    },
    SPORE: {
      idFromName: (name) => name,
      get: (name) => ({
        async fetch(req) {
          const url = new URL(req.url);
          if (url.pathname.startsWith("/files/") && req.method === "PUT") {
            const bytes = new Uint8Array(await req.arrayBuffer());
            forkedPuts.push({ box: name, path: url.pathname, text: new TextDecoder().decode(bytes) });
            return Response.json({ ok: true });
          }
          if (url.pathname === "/pi/seed-fork" && req.method === "POST") {
            forkedSeeds.push({ box: name, body: await req.json() });
            return Response.json({ ok: true });
          }
          return Response.json({ ok: true });
        },
      }),
    },
  };

  const session = new SporePiSession({ storage, sql, env: fakeEnv, box });
  const turn1 = await session.runTurn({ prompt: "Write hello.txt" });
  assert.equal(turn1.ok, true);
  assert.equal(turn1.turnIndex, 1);
  assert.equal(turn1.model, DEFAULT_PI_MODEL);
  assert.equal(turn1.answer, "Wrote /workspace/hello.txt with universe-one.");
  assert.equal(turn1.toolCalls.length, 1);
  assert.equal(turn1.toolCalls[0].name, "write");

  const written = box.workspaceStore.readFile("/hello.txt");
  assert.ok(written);
  assert.equal(new TextDecoder().decode(written), "universe-one\n");

  const beforeMap = box.workspaceStore.captureMap();
  box.workspaceStore.putFile("/hello.txt", new TextEncoder().encode("universe-mutated-later\n"));
  box.workspaceStore.commitStep("write_file", "/hello.txt", "ALLOW", beforeMap);

  const forked = await session.forkTurn({ turnIndex: 1, targetBox: "pi-alpha-branch" });
  assert.equal(forked.ok, true);
  assert.equal(forked.sourceBox, "pi-alpha");
  assert.equal(forked.targetBox, "pi-alpha-branch");
  assert.equal(forked.turnIndex, 1);
  assert.equal(forked.filesCopied, 1);
  assert.equal(forked.url, "/box/pi-alpha-branch?tab=pi");
  assert.equal(forkedPuts.length, 1);
  assert.equal(forkedPuts[0].box, "pi-alpha-branch");
  assert.equal(forkedPuts[0].text, "universe-one\n");
  assert.equal(forkedSeeds.length, 1);
  assert.equal(forkedSeeds[0].body.parentBox, "pi-alpha");
  assert.equal(forkedSeeds[0].body.parentTurn, 1);

  const opened = await session.open();
  await opened.stream.stop();
  await opened.harness.close(BACKGROUND_CONTEXT);
});
