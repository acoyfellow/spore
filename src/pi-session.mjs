import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels, createProvider } from "@earendil-works/pi-ai/models";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai/utils/event-stream";
import { Harness, LiveDoc, createRegistry } from "@earendil-works/pi-durable";
import { openDurableObjectSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/cloudflare";
import { createCodingTools } from "@earendil-works/pi-durable/tools";
import { sporeExecutionEnv } from "./pi-env.mjs";
import { sanitizeBoxName } from "./core/primitives.mjs";

export const PI_PROVIDER_ID = "spore-workers-ai";
export const DEFAULT_PI_MODEL = "@cf/ibm-granite/granite-4.0-h-micro";

const PI_API = "spore-workers-ai";
const BINDING_BASE_URL = "binding:AI";
const MAX_PROMPT_CHARS = 8000;
const decoder = new TextDecoder();

export const PI_MODELS = Object.freeze([
  {
    id: "@cf/ibm-granite/granite-4.0-h-micro",
    name: "IBM Granite 4.0 H Micro",
    cost: { input: 0.017, output: 0.112, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 131_000,
    maxTokens: 4096,
  },
  {
    id: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    name: "Llama 3.3 70B FP8 Fast",
    cost: { input: 0.29, output: 2.25, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 24_000,
    maxTokens: 4096,
  },
  {
    id: "@cf/qwen/qwen2.5-coder-32b-instruct",
    name: "Qwen 2.5 Coder 32B",
    cost: { input: 0.66, output: 1.0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 32_768,
    maxTokens: 4096,
  },
  {
    id: "@cf/deepseek-ai/deepseek-r1-distill-qwen-32b",
    name: "DeepSeek R1 Distill Qwen 32B",
    cost: { input: 0.5, output: 4.88, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 32_768,
    maxTokens: 4096,
  },
]);

const PI_INSTRUCTIONS = [
  "You are pi, a native coding agent running inside Spore: a zero-container Linux 7.3 aarch64 Durable Object on Cloudflare.",
  "Your persistent workspace is /workspace backed by Durable Object SQLite, Git Smart HTTP, and Sundog Warden.",
  "Use your read, write, edit, and bash tools to inspect files, modify code, compile, and run commands directly in Linux 7.3.",
  "Keep replies crisp, concrete, and terminal-friendly. Verify changes before concluding.",
].join(" ");

const CHECKPOINTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS pi_turn_checkpoints (
  turn_index INTEGER PRIMARY KEY AUTOINCREMENT,
  box_name TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt TEXT NOT NULL,
  answer_preview TEXT NOT NULL,
  workspace_step INTEGER NOT NULL,
  snapshot_gen INTEGER,
  parent_box TEXT,
  parent_turn INTEGER,
  created_at INTEGER NOT NULL
)`;

export function unwrapToolArgs(raw) {
  let value = raw;
  for (let depth = 0; depth < 2 && typeof value === "string"; depth++) {
    const trimmed = value.trim();
    if (!trimmed) {return {};}
    try {
      value = JSON.parse(trimmed);
    } catch {
      break;
    }
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value;
  }
  return {};
}

export function resolvePiModelId(requested) {
  const clean = String(requested || "").trim();
  if (clean && PI_MODELS.some((m) => m.id === clean)) {
    return clean;
  }
  return DEFAULT_PI_MODEL;
}

function textOfContent(content) {
  if (typeof content === "string") {return content;}
  if (!Array.isArray(content)) {return String(content ?? "");}
  return content
    .flatMap((block) => (block && block.type === "text" && typeof block.text === "string" ? [block.text] : []))
    .join("\n");
}

function systemTextOf(message) {
  const sections = Object.values(message.sections ?? {}).filter((s) => typeof s === "string" && s.length > 0);
  return [textOfContent(message.content), ...sections].filter(Boolean).join("\n\n");
}

export function toOpenAiMessages(messages) {
  return messages.map((message) => {
    if (message.role === "system") {
      return { role: "system", content: systemTextOf(message) };
    }
    if (message.role === "user") {
      return { role: "user", content: textOfContent(message.content) };
    }
    if (message.role === "toolResult") {
      return {
        role: "tool",
        content: textOfContent(message.content),
        tool_call_id: String(message.toolCallId || ""),
      };
    }
    const blocks = Array.isArray(message.content) ? message.content : [];
    const calls = blocks
      .filter((b) => b && b.type === "toolCall")
      .map((b) => ({
        id: String(b.id || `tc_${crypto.randomUUID().slice(0, 8)}`),
        type: "function",
        function: {
          name: String(b.name || ""),
          arguments: JSON.stringify(b.arguments ?? {}),
        },
      }));
    const text = textOfContent(blocks);
    return calls.length > 0 ? { role: "assistant", content: text, tool_calls: calls } : { role: "assistant", content: text };
  });
}

function toolsFromContext(messages) {
  const seen = new Map();
  for (const message of messages) {
    if (message.role === "system" && Array.isArray(message.toolsAdded)) {
      for (const tool of message.toolsAdded) {
        if (tool && tool.name) {seen.set(tool.name, tool);}
      }
    }
  }
  return [...seen.values()].map((tool) => {
    const schema = JSON.parse(JSON.stringify(tool.parameters || { type: "object", properties: {} }));
    const properties = Object.fromEntries(
      Object.entries(schema.properties || {}).map(([key, val]) => [
        key,
        {
          type: val?.type || "string",
          description: val?.description || "",
        },
      ])
    );
    return {
      type: "function",
      function: {
        name: tool.name,
        description: tool.description || "",
        parameters: {
          type: "object",
          required: Array.isArray(schema.required) ? schema.required : [],
          properties,
        },
      },
    };
  });
}

function buildAssistantMessage(modelId, text, toolCalls, stopReason, errorMessage) {
  const content = [];
  if (text.length > 0) {
    content.push({ type: "text", text });
  }
  for (const call of toolCalls) {
    content.push({
      type: "toolCall",
      id: call.id,
      name: call.name,
      arguments: unwrapToolArgs(call.rawArgs ?? call.arguments),
    });
  }
  const msg = {
    role: "assistant",
    api: PI_API,
    provider: PI_PROVIDER_ID,
    model: modelId,
    content,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason,
    timestamp: Date.now(),
  };
  if (errorMessage) {
    msg.errorMessage = errorMessage;
  }
  return msg;
}

function collectToolCallsFromPayload(payload, pendingTools) {
  const choice = payload?.choices?.[0];
  const deltaCalls = choice?.delta?.tool_calls;
  if (Array.isArray(deltaCalls)) {
    for (const c of deltaCalls) {
      const idx = Number.isFinite(c?.index) ? c.index : pendingTools.size;
      const cur = pendingTools.get(idx) || { id: c?.id || `tc_${idx}_${crypto.randomUUID().slice(0, 6)}`, name: "", rawArgs: "" };
      if (c?.id) {cur.id = String(c.id);}
      if (c?.function?.name) {cur.name += String(c.function.name);}
      if (typeof c?.function?.arguments === "string") {cur.rawArgs += c.function.arguments;}
      else if (c?.function?.arguments && typeof c.function.arguments === "object") {cur.rawArgs = c.function.arguments;}
      pendingTools.set(idx, cur);
    }
  }
  const msgCalls = choice?.message?.tool_calls;
  if (Array.isArray(msgCalls)) {
    msgCalls.forEach((c, idx) => {
      if (!c?.function?.name) {return;}
      pendingTools.set(idx, {
        id: String(c.id || `tc_${idx}_${crypto.randomUUID().slice(0, 6)}`),
        name: String(c.function.name),
        rawArgs: c.function.arguments ?? {},
      });
    });
  }
  if (Array.isArray(payload?.tool_calls)) {
    payload.tool_calls.forEach((c, idx) => {
      const name = c?.name || c?.function?.name;
      if (!name) {return;}
      pendingTools.set(idx, {
        id: String(c.id || `tc_${idx}_${crypto.randomUUID().slice(0, 6)}`),
        name: String(name),
        rawArgs: c.arguments ?? c.function?.arguments ?? {},
      });
    });
  }
}

export function workersAiBindingProvider(ai, opts = {}) {
  const onEvent = typeof opts.onEvent === "function" ? opts.onEvent : null;
  const catalog = PI_MODELS.map((m) => ({
    id: m.id,
    name: m.name,
    api: PI_API,
    provider: PI_PROVIDER_ID,
    baseUrl: BINDING_BASE_URL,
    reasoning: false,
    input: ["text"],
    cost: m.cost,
    contextWindow: m.contextWindow,
    maxTokens: m.maxTokens,
  }));

  const streamFn = (model, context) => {
    const out = createAssistantMessageEventStream();
    const run = async () => {
      if (!ai || typeof ai.run !== "function") {
        const errMsg = buildAssistantMessage(model.id, "", [], "error", "Workers AI binding (env.AI) unavailable");
        out.push({ type: "error", reason: "error", error: errMsg });
        out.end(errMsg);
        return;
      }
      const messages = toOpenAiMessages(context.messages || []);
      const tools = toolsFromContext(context.messages || []);
      const inputs = {
        messages,
        max_tokens: 1024,
        temperature: 0.25,
        stream: true,
      };
      if (tools.length > 0) {
        inputs.tools = tools;
      }

      const partial = buildAssistantMessage(model.id, "", [], "stop");
      out.push({ type: "start", partial });

      const rawResp = await ai.run(model.id, inputs, { returnRawResponse: true });
      let fullText = "";
      let textStarted = false;
      const pendingTools = new Map();

      const emitDelta = (delta) => {
        if (!delta) {return;}
        if (!textStarted) {
          textStarted = true;
          partial.content.push({ type: "text", text: "" });
          out.push({ type: "text_start", contentIndex: 0, partial });
        }
        fullText += delta;
        partial.content[0].text = fullText;
        out.push({ type: "text_delta", contentIndex: 0, delta, partial });
        if (onEvent) {
          onEvent({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta } });
        }
      };

      const bodyStream =
        rawResp instanceof Response
          ? (rawResp.headers.get("content-type") || "").includes("text/event-stream") && rawResp.body
            ? rawResp.body
            : null
          : rawResp instanceof ReadableStream
            ? rawResp
            : null;

      if (bodyStream) {
        const reader = bodyStream.getReader();
        let buffer = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) {break;}
          buffer += decoder.decode(value, { stream: true });
          let nl = buffer.indexOf("\n");
          while (nl !== -1) {
            const line = buffer.slice(0, nl).trim();
            buffer = buffer.slice(nl + 1);
            nl = buffer.indexOf("\n");
            if (!line.startsWith("data:")) {continue;}
            const payloadText = line.slice(5).trim();
            if (!payloadText || payloadText === "[DONE]") {continue;}
            try {
              const chunk = JSON.parse(payloadText);
              const delta = chunk?.choices?.[0]?.delta?.content ?? chunk?.response ?? "";
              if (typeof delta === "string" && delta.length > 0) {
                emitDelta(delta);
              }
              collectToolCallsFromPayload(chunk, pendingTools);
            } catch {}
          }
        }
      } else {
        let json;
        if (rawResp instanceof Response) {
          if (!rawResp.ok) {
            const errBody = await rawResp.text().catch(() => "");
            throw new Error(`Workers AI HTTP ${rawResp.status}: ${errBody.slice(0, 200)}`);
          }
          json = await rawResp.json();
        } else {
          json = rawResp;
        }
        const directText = json?.choices?.[0]?.message?.content ?? json?.response ?? "";
        if (typeof directText === "string" && directText.length > 0) {
          emitDelta(directText);
        }
        collectToolCallsFromPayload(json, pendingTools);
      }

      if (textStarted) {
        out.push({ type: "text_end", contentIndex: 0, content: fullText, partial });
      }

      const finalizedTools = [...pendingTools.values()].filter((t) => t && t.name);
      for (const call of finalizedTools) {
        const idx = partial.content.length;
        const toolCall = {
          type: "toolCall",
          id: call.id,
          name: call.name,
          arguments: unwrapToolArgs(call.rawArgs),
        };
        partial.content.push(toolCall);
        out.push({ type: "toolcall_start", contentIndex: idx, partial });
        out.push({ type: "toolcall_end", contentIndex: idx, toolCall, partial });
      }

      const stopReason = finalizedTools.length > 0 ? "toolUse" : "stop";
      const finalMsg = buildAssistantMessage(model.id, fullText, finalizedTools, stopReason);
      out.push({ type: "done", reason: stopReason, message: finalMsg });
      out.end(finalMsg);
    };

    run().catch((cause) => {
      const errMsg = buildAssistantMessage(model.id, "", [], "error", String(cause?.message || cause));
      out.push({ type: "error", reason: "error", error: errMsg });
      out.end(errMsg);
    });

    return out;
  };

  return createProvider({
    id: PI_PROVIDER_ID,
    name: "Spore Workers AI",
    auth: {
      apiKey: {
        name: "Workers AI binding",
        resolve: async () => ({ auth: { apiKey: "binding" } }),
      },
    },
    models: catalog,
    api: {
      stream: streamFn,
      streamSimple: streamFn,
    },
  });
}

function summarizeTurnFromEntries(entries, startIndex) {
  const added = entries.slice(startIndex);
  const answerParts = [];
  const toolCalls = [];
  for (const msg of added) {
    if (!msg) {continue;}
    if (msg.role === "assistant" && Array.isArray(msg.content)) {
      for (const block of msg.content) {
        if (block?.type === "text" && typeof block.text === "string" && block.text.trim()) {
          answerParts.push(block.text.trim());
        } else if (block?.type === "toolCall") {
          toolCalls.push({ id: block.id, name: block.name, arguments: block.arguments });
        }
      }
    }
  }
  return {
    answer: answerParts.join("\n\n"),
    toolCalls,
  };
}

function extractBytes(raw) {
  if (raw instanceof Uint8Array) {return raw;}
  if (raw instanceof ArrayBuffer) {return new Uint8Array(raw);}
  return new Uint8Array(0);
}

export class SporePiSession {
  constructor(opts) {
    this.storage = opts.storage;
    this.sql = opts.sql;
    this.env = opts.env;
    this.box = opts.box;
    this.providerOverride = opts.providerOverride || null;
    this.modelId = resolvePiModelId(opts.modelId);
    this.sessionPromise = null;
    this.session = null;
    this.sockets = new Map();
    this.pendingUiRequests = new Map();
    for (const stmt of CHECKPOINTS_SCHEMA.split(";").map((s) => s.trim()).filter(Boolean)) {
      this.sql.exec(stmt);
    }
  }

  async open() {
    if (this.session) {return this.session;}
    if (this.sessionPromise) {return this.sessionPromise;}
    this.sessionPromise = (async () => {
      const models = createModels();
      const provider =
        this.providerOverride ||
        workersAiBindingProvider(this.env?.AI, {
          onEvent: (ev) => this.broadcastJson({ type: "agent", events: [ev] }),
        });
      models.setProvider(provider);

      const registry = createRegistry();
      registry.install(createCodingTools());

      const execEnv = sporeExecutionEnv(this.box);
      const storage = await openDurableObjectSqliteStorage(this.storage, { prefix: "pi_durable_" });
      const harness = await Harness.open(
        storage,
        { models, registry, env: () => execEnv },
        BACKGROUND_CONTEXT
      );
      const conversation = await harness.root(BACKGROUND_CONTEXT, {
        agent: {
          model: { provider: provider.id, modelId: this.modelId },
          instructions: PI_INSTRUCTIONS,
          cwd: "/workspace",
        },
      });
      harness.resume();

      const seenTools = new Map();
      const watch = await harness.watchDoc(LiveDoc, conversation.id, BACKGROUND_CONTEXT);
      if (watch) {
        watch.start(async (liveState) => {
          const slots = liveState?.run?.tools || [];
          const events = [];
          for (const slot of slots) {
            if (!slot?.callId) {continue;}
            const prevStatus = seenTools.get(slot.callId);
            if (slot.status !== prevStatus) {
              seenTools.set(slot.callId, slot.status);
              if (slot.status === "running") {
                events.push({ type: "tool_execution_start", toolCallId: slot.callId, toolName: slot.name });
              } else if (slot.status === "done") {
                events.push({
                  type: "tool_execution_end",
                  toolCallId: slot.callId,
                  toolName: slot.name,
                  isError: false,
                  result: { content: [{ type: "text", text: String(slot.output || "") }] },
                });
              }
            }
          }
          if (events.length > 0) {
            this.broadcastJson({ type: "agent", events });
          }
        });
      }

      const stream = {
        stop: async () => {
          if (watch) {await watch.stop();}
        },
      };

      this.session = { harness, conversation, stream, provider };
      return this.session;
    })();
    try {
      return await this.sessionPromise;
    } finally {
      this.sessionPromise = null;
    }
  }

  async setModel(requested) {
    const nextModel = resolvePiModelId(requested);
    this.modelId = nextModel;
    const { conversation, provider } = await this.open();
    const agent = await conversation.agent(BACKGROUND_CONTEXT);
    if (agent?.model?.modelId !== nextModel || agent?.model?.provider !== provider.id) {
      await conversation.configure(
        { model: { provider: provider.id, modelId: nextModel } },
        BACKGROUND_CONTEXT
      );
    }
    return nextModel;
  }

  broadcastJson(payload, excludeSocket = null) {
    const raw = JSON.stringify(payload);
    for (const [sock] of this.sockets) {
      if (sock === excludeSocket) {continue;}
      if (sock.readyState !== 1) {continue;}
      try {
        sock.send(raw);
      } catch {}
    }
  }

  broadcastPeers() {
    const peers = [];
    for (const [, meta] of this.sockets) {
      peers.push({
        peerId: meta.peerId,
        label: meta.label,
        color: meta.color,
        slot: meta.slot,
      });
    }
    this.broadcastJson({ type: "peers", peers });
  }

  currentWorkspaceStep() {
    if (typeof this.box.workspaceStore?.currentStep === "function") {
      return Number(this.box.workspaceStore.currentStep() || 0);
    }
    const steps = this.box.workspaceStore?.listHistory?.(1) || [];
    return steps.length > 0 ? Number(steps[0].step || 0) : 0;
  }

  latestSnapshotGen() {
    try {
      return this.box.snapshotStore?.latestGeneration?.() ?? null;
    } catch {
      return null;
    }
  }

  recordCheckpoint({ prompt, answerPreview, model, parentBox = null, parentTurn = null }) {
    const workspaceStep = this.currentWorkspaceStep();
    const snapshotGen = this.latestSnapshotGen();
    const now = Date.now();
    this.sql.exec(
      "INSERT INTO pi_turn_checkpoints (box_name, model, prompt, answer_preview, workspace_step, snapshot_gen, parent_box, parent_turn, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      String(this.box.boxName || "default"),
      String(model || this.modelId),
      String(prompt || "").slice(0, 1000),
      String(answerPreview || "").slice(0, 600),
      workspaceStep,
      snapshotGen,
      parentBox,
      parentTurn,
      now
    );
    const rows = [
      ...this.sql.exec(
        "SELECT turn_index, box_name, model, prompt, answer_preview, workspace_step, snapshot_gen, parent_box, parent_turn, created_at FROM pi_turn_checkpoints ORDER BY turn_index DESC LIMIT 1"
      ),
    ];
    const row = rows[0];
    return row
      ? {
          turnIndex: Number(row.turn_index),
          boxName: String(row.box_name),
          model: String(row.model),
          prompt: String(row.prompt),
          answerPreview: String(row.answer_preview),
          workspaceStep: Number(row.workspace_step),
          snapshotGen: row.snapshot_gen === null || row.snapshot_gen === undefined ? null : Number(row.snapshot_gen),
          parentBox: row.parent_box ? String(row.parent_box) : null,
          parentTurn: row.parent_turn === null || row.parent_turn === undefined ? null : Number(row.parent_turn),
          createdAt: Number(row.created_at),
        }
      : {
          turnIndex: 1,
          boxName: String(this.box.boxName || "default"),
          model: String(model || this.modelId),
          prompt: String(prompt || ""),
          answerPreview: String(answerPreview || ""),
          workspaceStep,
          snapshotGen,
          parentBox,
          parentTurn,
          createdAt: now,
        };
  }

  listTurns(limit = 50) {
    const cap = Math.max(1, Math.min(200, Number(limit) || 50));
    const rows = [
      ...this.sql.exec(
        "SELECT turn_index, box_name, model, prompt, answer_preview, workspace_step, snapshot_gen, parent_box, parent_turn, created_at FROM pi_turn_checkpoints ORDER BY turn_index ASC LIMIT ?",
        cap
      ),
    ];
    return rows.map((row) => ({
      turnIndex: Number(row.turn_index),
      boxName: String(row.box_name),
      model: String(row.model),
      prompt: String(row.prompt),
      answerPreview: String(row.answer_preview),
      workspaceStep: Number(row.workspace_step),
      snapshotGen: row.snapshot_gen === null || row.snapshot_gen === undefined ? null : Number(row.snapshot_gen),
      parentBox: row.parent_box ? String(row.parent_box) : null,
      parentTurn: row.parent_turn === null || row.parent_turn === undefined ? null : Number(row.parent_turn),
      createdAt: Number(row.created_at),
    }));
  }

  getWorkspaceFilesAtStep(workspaceStep) {
    const files = [];
    if (Number.isInteger(workspaceStep) && workspaceStep > 0) {
      const snapRows = [
        ...this.sql.exec(
          "SELECT path, kind, mode, data FROM workspace_snapshots WHERE step = ? AND kind = 'file' ORDER BY path ASC",
          workspaceStep
        ),
      ];
      if (snapRows.length > 0) {
        for (const row of snapRows) {
          files.push({
            path: String(row.path),
            mode: Number(row.mode ?? 0o644),
            bytes: extractBytes(row.data),
          });
        }
        return files;
      }
    }
    for (const entry of this.box.workspaceStore.listFiles()) {
      if (entry.kind !== "file") {continue;}
      const bytes = this.box.workspaceStore.readFile(entry.path);
      if (bytes) {
        files.push({ path: entry.path, mode: Number(entry.mode ?? 0o644), bytes });
      }
    }
    return files;
  }

  async runTurn({ prompt, model, steer = false } = {}) {
    const cleanPrompt = String(prompt || "").trim().slice(0, MAX_PROMPT_CHARS);
    if (!cleanPrompt) {
      return { ok: false, error: "prompt is required" };
    }
    const t0 = Date.now();
    if (model) {
      await this.setModel(model);
    }
    const { conversation } = await this.open();
    const beforePage = await conversation.entries({}, 200, undefined, BACKGROUND_CONTEXT);
    const beforeModels = [...beforePage.items].reverse().flatMap((entry) => entry.model || []);

    const submission = await conversation.submit(
      steer
        ? { type: "input", content: cleanPrompt, whenBusy: "steer" }
        : { type: "input", content: cleanPrompt },
      BACKGROUND_CONTEXT
    );
    await submission.wait(BACKGROUND_CONTEXT);
    await conversation.waitForIdle(BACKGROUND_CONTEXT);

    const afterPage = await conversation.entries({}, 200, undefined, BACKGROUND_CONTEXT);
    const afterModels = [...afterPage.items].reverse().flatMap((entry) => entry.model || []);
    const summary = summarizeTurnFromEntries(afterModels, beforeModels.length);
    const checkpoint = this.recordCheckpoint({
      prompt: cleanPrompt,
      answerPreview: summary.answer,
      model: this.modelId,
    });

    this.broadcastJson({ type: "turn_checkpoint", checkpoint });

    return {
      ok: true,
      box: String(this.box.boxName || "default"),
      model: this.modelId,
      turnIndex: checkpoint.turnIndex,
      workspaceStep: checkpoint.workspaceStep,
      snapshotGen: checkpoint.snapshotGen,
      answer: summary.answer,
      toolCalls: summary.toolCalls,
      entries: afterPage.items.length,
      elapsedMs: Date.now() - t0,
    };
  }

  async forkTurn({ turnIndex, targetBox } = {}) {
    const turns = this.listTurns(200);
    const chosen =
      Number.isInteger(Number(turnIndex)) && Number(turnIndex) > 0
        ? turns.find((t) => t.turnIndex === Number(turnIndex)) || turns.at(-1) || null
        : turns.at(-1) || null;
    const resolvedTurn = chosen ? chosen.turnIndex : 0;
    const workspaceStep = chosen ? chosen.workspaceStep : this.currentWorkspaceStep();
    const snapshotGen = chosen ? chosen.snapshotGen : this.latestSnapshotGen();
    const sourceBox = String(this.box.boxName || "default");
    const suffix = crypto.randomUUID().slice(0, 4);
    const safeTarget = sanitizeBoxName(
      targetBox || `${sourceBox.slice(0, 32)}-u${resolvedTurn || 0}-${suffix}`
    );
    const files = this.getWorkspaceFilesAtStep(workspaceStep);

    const internalOrigin = ["https:", "", "spore.internal"].join("/");
    if (this.env?.SPORE) {
      const targetStub = this.env.SPORE.get(this.env.SPORE.idFromName(safeTarget));
      for (const file of files) {
        const rel = file.path.replace(/^\/+/, "");
        await targetStub.fetch(
          new Request(`${internalOrigin}/files/${encodeURIComponent(rel)}`, {
            method: "PUT",
            headers: {
              "content-type": "application/octet-stream",
              "x-spore-box": safeTarget,
            },
            body: file.bytes,
          })
        );
      }
      await targetStub.fetch(
        new Request(`${internalOrigin}/pi/seed-fork`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-spore-box": safeTarget,
          },
          body: JSON.stringify({
            parentBox: sourceBox,
            parentTurn: resolvedTurn,
            workspaceStep,
            snapshotGen,
            model: chosen?.model || this.modelId,
            prompt: chosen?.prompt || `Forked from ${sourceBox} turn #${resolvedTurn}`,
            answerPreview: chosen?.answerPreview || "",
          }),
        })
      );
    }

    this.box?.tracer?.record?.("pi_fork_universe", {
      target: `${sourceBox}#${resolvedTurn}->${safeTarget}`,
      verdict: "ok",
      bitboardHex: this.box?.kwWarden?.bitboard?.snapshot?.()?.hex || "",
    });

    return {
      ok: true,
      sourceBox,
      targetBox: safeTarget,
      turnIndex: resolvedTurn,
      workspaceStep,
      snapshotGen,
      filesCopied: files.length,
      url: `/box/${encodeURIComponent(safeTarget)}?tab=pi`,
      piUrl: `/pi?box=${encodeURIComponent(safeTarget)}`,
    };
  }

  seedForkNote(body) {
    return this.recordCheckpoint({
      prompt: String(body?.prompt || `Forked from ${body?.parentBox || "parent"}`),
      answerPreview: String(body?.answerPreview || `Branched universe from ${body?.parentBox || "parent"} turn #${body?.parentTurn ?? 0}`),
      model: resolvePiModelId(body?.model),
      parentBox: body?.parentBox ? String(body.parentBox) : null,
      parentTurn: body?.parentTurn !== undefined ? Number(body.parentTurn) : null,
    });
  }

  async handleWebSocket(request, url) {
    if ((request.headers.get("upgrade") || "").toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();

    const peerId = String(url.searchParams.get("peer") || crypto.randomUUID().slice(0, 6)).slice(0, 24);
    const label = String(url.searchParams.get("label") || `peer-${peerId.slice(0, 3)}`).slice(0, 24);
    const color = String(url.searchParams.get("color") || "#34d399").slice(0, 24);
    const slot = Number.parseInt(peerId.slice(0, 2), 16) % 4 || 0;
    const room = String(url.searchParams.get("room") || this.box.boxName || "default").slice(0, 48);
    const state = { peerId, label, color, slot, room, cursor: undefined };
    this.sockets.set(server, state);

    const replayHistory = async () => {
      try {
        const { conversation } = await this.open();
        const page = await conversation.entries({}, 100, state.cursor, BACKGROUND_CONTEXT);
        state.cursor = page.next ?? state.cursor;
        if (server.readyState === 1) {
          server.send(
            JSON.stringify({
              type: "history",
              box: String(this.box.boxName || "default"),
              room,
              model: this.modelId,
              models: PI_MODELS,
              entries: page.items,
              turns: this.listTurns(50),
              cursor: page.next ?? null,
            })
          );
        }
      } catch (err) {
        if (server.readyState === 1) {
          server.send(JSON.stringify({ type: "error", message: String(err?.message || err) }));
        }
      }
    };

    void replayHistory();
    this.broadcastPeers();

    server.addEventListener("message", (event) => {
      const raw = typeof event.data === "string" ? event.data : decoder.decode(event.data);
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        return;
      }
      if (!data || typeof data !== "object") {return;}

      if (data.type === "presence" || data.type === "leave") {
        this.broadcastJson({ ...data, peerId, label, color, slot }, server);
        return;
      }

      if (data.type === "extension_ui_response") {
        const resolver = this.pendingUiRequests.get(String(data.id || ""));
        if (resolver) {
          this.pendingUiRequests.delete(String(data.id || ""));
          resolver(data);
        }
        return;
      }

      if (data.type === "model" && typeof data.model === "string") {
        void this.setModel(data.model).then((nextModel) => {
          this.broadcastJson({ type: "model", model: nextModel });
        });
        return;
      }

      if (data.type === "abort") {
        void this.open().then(({ conversation }) => conversation.abort(BACKGROUND_CONTEXT, {}));
        return;
      }

      if (data.type === "steer" && typeof data.content === "string") {
        const content = data.content.trim().slice(0, MAX_PROMPT_CHARS);
        if (!content) {return;}
        void this.open().then(({ conversation }) =>
          conversation.submit({ type: "input", content, whenBusy: "steer" }, BACKGROUND_CONTEXT)
        );
        return;
      }

      if (data.type === "input" && typeof data.content === "string") {
        const content = data.content.trim().slice(0, MAX_PROMPT_CHARS);
        if (!content) {return;}
        this.broadcastJson({ type: "turn_user", peerId, label, text: content });
        void this.runTurn({ prompt: content, model: data.model })
          .then((result) => {
            this.broadcastJson({
              type: "turn_done",
              peerId,
              ok: result.ok,
              exitCode: result.ok ? 0 : 1,
              result,
            });
          })
          .catch((err) => {
            this.broadcastJson({
              type: "turn_done",
              peerId,
              ok: false,
              exitCode: 1,
              error: String(err?.message || err),
            });
          });
      }
    });

    server.addEventListener("close", () => {
      this.sockets.delete(server);
      this.broadcastJson({ type: "leave", peerId });
      this.broadcastPeers();
    });

    return new Response(null, { status: 101, webSocket: client });
  }
}
