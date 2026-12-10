import { sanitizeBoxName as normalizeBoxName } from "./core/primitives.mjs";

const SLASH = String.fromCharCode(47);
const XNU_PARTNER_ORIGIN = "https:" + SLASH + SLASH + "xnu.customer0.dev";
const ENC = new TextEncoder();
const DEC = new TextDecoder();

const ROLES = Object.freeze(["host", "viewer", "agent"]);
const MESSAGE_TYPES = Object.freeze(["console", "status", "frame", "input", "exec_req", "exec_res"]);
const POLLUTION_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_CONSOLE_BYTES = 65_536;
const MAX_FRAME_BYTES = 1_048_576;
const MAX_OUTPUT_BYTES = 65_536;
const MAX_INPUT_BYTES = 4_096;
const MAX_COMMAND_BYTES = 8_192;
const MAX_REQ_ID = 128;
const MAX_PENDING_EXEC = 32;
const MAX_STATUS_TEXT = 256;
const DEFAULT_EXEC_TIMEOUT_MS = 20_000;
const DEFAULT_RUNTIME_ID = "linux-do";

export const SPORE_RUNTIMES = Object.freeze([
  Object.freeze({
    id: "linux-do",
    label: "Linux 7.3 · Durable Object",
    kind: "kernel",
    kernel: "Linux 7.3",
    arch: "aarch64",
    engine: "Durable Object + unkernel (jit: false)",
    bootMs: null,
    bootLabel: "unmeasured",
    bootMeasured: false,
    containers: 0,
    egress: "edge",
    tether: "none",
    partnerUrl: null,
    summary: "Static aarch64 Linux 7.3 guest booted inside a single Durable Object with DO SQLite and alarms.",
  }),
  Object.freeze({
    id: "darwin-xnu",
    label: "Darwin 25.6 · XNU Wasm",
    kind: "kernel",
    kernel: "Darwin 25.6",
    arch: "aarch64",
    engine: "XNU Wasm + kwemu in a browser Web Worker",
    bootMs: null,
    bootLabel: "unmeasured",
    bootMeasured: false,
    containers: 0,
    egress: "browser",
    tether: "hibernatable-websocket",
    partnerUrl: XNU_PARTNER_ORIGIN,
    summary: "Darwin 25.6 XNU runs in the visitor browser and is tethered to a Durable Object over a hibernatable WebSocket relay.",
  }),
  Object.freeze({
    id: "v8-isolate",
    label: "V8 Isolate · Dynamic Worker",
    kind: "isolate",
    kernel: null,
    arch: "wasm32",
    engine: "Cloudflare Dynamic Worker Loader (env.LOADER)",
    bootMs: null,
    bootLabel: "unmeasured",
    bootMeasured: false,
    containers: 0,
    egress: "zero",
    tether: "none",
    partnerUrl: null,
    summary: "Zero-egress dynamic Worker modules loaded on demand through env.LOADER with no guest kernel at all.",
  }),
  Object.freeze({
    id: "mario-vm",
    label: "Mario VM · MVM1 Bytecode",
    kind: "bytecode",
    kernel: null,
    arch: "mvm1",
    engine: "Deterministic zero-dep MVM1 interpreter",
    bootMs: null,
    bootLabel: "unmeasured",
    bootMeasured: false,
    containers: 0,
    egress: "zero",
    tether: "none",
    partnerUrl: null,
    gasMetered: true,
    freezable: true,
    summary: "Deterministic MVM1 bytecode VM with gas metering, taint verdicts, and freezable continuations.",
  }),
  Object.freeze({
    id: "circuit-box",
    label: "Circuit Box · Branchless Float32",
    kind: "circuit",
    kernel: null,
    arch: "f32-circuit",
    engine: "Branchless sum+ReLU+select Float32Array machine",
    bootMs: null,
    bootLabel: "unmeasured",
    bootMeasured: false,
    containers: 0,
    egress: "zero",
    tether: "none",
    partnerUrl: null,
    deterministic: true,
    freezable: true,
    summary: "Branchless Float32Array state machine inside a DO with input journal, microsecond RAM-copy fork/rewind, and bit-exact replay receipts.",
  }),
]);

const RUNTIME_BY_ID = new Map(SPORE_RUNTIMES.map((runtime) => [runtime.id, runtime]));
const MAX_BOOT_SAMPLES = 64;
const RUNTIME_BOOT_SAMPLES = new Map();

export function recordRuntimeBootTelemetry(id, bootMs) {
  const cleanId = normalizeRuntimeId(id);
  const measured = Number(bootMs);
  if (!Number.isFinite(measured) || measured < 0) {return null;}
  const rounded = Math.round(measured);
  let bucket = RUNTIME_BOOT_SAMPLES.get(cleanId);
  if (!bucket) {
    bucket = { samples: [], lastBootMs: null, measuredAt: null };
    RUNTIME_BOOT_SAMPLES.set(cleanId, bucket);
  }
  bucket.samples.push(rounded);
  if (bucket.samples.length > MAX_BOOT_SAMPLES) {
    bucket.samples.shift();
  }
  bucket.lastBootMs = rounded;
  bucket.measuredAt = Date.now();
  return getRuntimeBootTelemetry(cleanId);
}

export function getRuntimeBootTelemetry(id) {
  const cleanId = normalizeRuntimeId(id);
  const bucket = RUNTIME_BOOT_SAMPLES.get(cleanId);
  if (!bucket || bucket.samples.length === 0) {
    return {
      measured: false,
      samples: 0,
      lastBootMs: null,
      minBootMs: null,
      p50BootMs: null,
      maxBootMs: null,
      measuredAt: null,
    };
  }
  const sorted = [...bucket.samples].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return {
    measured: true,
    samples: sorted.length,
    lastBootMs: bucket.lastBootMs,
    minBootMs: sorted[0],
    p50BootMs: sorted[mid],
    maxBootMs: sorted.at(-1),
    measuredAt: bucket.measuredAt,
  };
}

export function resetRuntimeBootTelemetry() {
  RUNTIME_BOOT_SAMPLES.clear();
}

function byteLength(text) {
  return ENC.encode(text).length;
}

function deliver(peer, payload) {
  const socket = peer?.socket;
  if (!socket || typeof socket.send !== "function") {return false;}
  try {
    socket.send(JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

function sanitizeStatusValue(value) {
  if (typeof value === "string") {return value.slice(0, MAX_STATUS_TEXT);}
  if (typeof value === "number" && Number.isFinite(value)) {return value;}
  if (typeof value === "boolean") {return value;}
  return undefined;
}

function sanitizeStatusPatch(source) {
  const patch = {};
  if (!source || typeof source !== "object") {return patch;}
  for (const key of Object.keys(source)) {
    if (POLLUTION_KEYS.has(key)) {continue;}
    const value = sanitizeStatusValue(source[key]);
    if (value !== undefined) {patch[key] = value;}
  }
  return patch;
}

function clampOutput(value) {
  if (typeof value !== "string") {return "";}
  if (byteLength(value) <= MAX_OUTPUT_BYTES) {return value;}
  const encoded = ENC.encode(value);
  return DEC.decode(encoded.slice(encoded.length - MAX_OUTPUT_BYTES));
}

export function normalizeRuntimeId(id) {
  const raw = typeof id === "string" ? id.trim().toLowerCase() : "";
  if (raw === "") {return DEFAULT_RUNTIME_ID;}
  if (POLLUTION_KEYS.has(raw)) {return DEFAULT_RUNTIME_ID;}
  if (!RUNTIME_BY_ID.has(raw)) {return DEFAULT_RUNTIME_ID;}
  return raw;
}

export function getRuntimeMeta(id) {
  const raw = typeof id === "string" ? id.trim().toLowerCase() : "";
  if (raw === "" || POLLUTION_KEYS.has(raw)) {return null;}
  return RUNTIME_BY_ID.get(raw) ?? null;
}

export function listRuntimes() {
  return SPORE_RUNTIMES.map((runtime) => {
    const telemetry = getRuntimeBootTelemetry(runtime.id);
    if (!telemetry.measured) {
      return {
        ...runtime,
        bootMs: null,
        bootLabel: "unmeasured",
        bootMeasured: false,
        bootTelemetry: telemetry,
      };
    }
    return {
      ...runtime,
      bootMs: telemetry.lastBootMs,
      bootLabel: `${telemetry.lastBootMs}ms`,
      bootMeasured: true,
      bootTelemetry: telemetry,
    };
  });
}

export class TetherRelayHub {
  constructor(options = {}) {
    const boxName = options.boxName;
    const execTimeoutMs = options.execTimeoutMs;
    const maxConsoleBytes = options.maxConsoleBytes;
    this.boxName = normalizeBoxName(boxName);
    this.allowViewerInput = options.allowViewerInput === true;
    this.execTimeoutMs =
      typeof execTimeoutMs === "number" && Number.isFinite(execTimeoutMs) && execTimeoutMs > 0
        ? execTimeoutMs
        : DEFAULT_EXEC_TIMEOUT_MS;
    this.maxConsoleBytes =
      typeof maxConsoleBytes === "number" && Number.isFinite(maxConsoleBytes) && maxConsoleBytes > 0
        ? Math.min(maxConsoleBytes, MAX_CONSOLE_BYTES)
        : MAX_CONSOLE_BYTES;
    this.peers = new Map();
    this.nextPeerId = 1;
    this.nextExecId = 1;
    this.consoleChunks = [];
    this.consoleBytes = 0;
    this.consoleSeq = 0;
    this.pending = new Map();
    this.status = { state: "idle", kernel: "Darwin 25.6", updatedAt: 0 };
    this.stats = { frames: 0, framesDropped: 0, inputs: 0, execs: 0, execFailures: 0 };
  }

  get peerCount() {
    return this.peers.size;
  }

  get viewerCount() {
    let count = 0;
    for (const peer of this.peers.values()) {
      if (peer.role === "viewer") {count += 1;}
    }
    return count;
  }

  get host() {
    for (const peer of this.peers.values()) {
      if (peer.role === "host") {return peer;}
    }
    return null;
  }

  get agent() {
    for (const peer of this.peers.values()) {
      if (peer.role === "agent") {return peer;}
    }
    return null;
  }

  attachPeer(options = {}) {
    const role = options.role;
    const socket = options.socket;
    if (!ROLES.includes(role)) {
      throw new TypeError("unknown tether role: " + String(role));
    }
    if (!socket || typeof socket.send !== "function") {
      throw new TypeError("tether peer requires a socket with send()");
    }
    const id = "peer-" + String(this.nextPeerId);
    this.nextPeerId += 1;
    const peer = { id, role, socket, attachedAt: Date.now() };
    this.peers.set(id, peer);
    if (role === "host") {
      this.status = { ...this.status, state: "connected", updatedAt: Date.now() };
      this.broadcast({ type: "status", status: { ...this.status } }, id);
    }
    return { id, role, viewerCount: this.viewerCount, peerCount: this.peerCount };
  }

  detachPeer(peerId) {
    const peer = this.peers.get(peerId);
    if (!peer) {return { ok: false, error: "unknown_peer" };}
    this.peers.delete(peerId);
    this.rejectPendingFor(peerId, "peer_detached");
    if (peer.role === "host") {
      this.status = { ...this.status, state: "disconnected", updatedAt: Date.now() };
      this.broadcast({ type: "status", status: { ...this.status } });
    }
    return { ok: true, id: peerId, role: peer.role, viewerCount: this.viewerCount, peerCount: this.peerCount };
  }

  setAllowViewerInput(allow) {
    this.allowViewerInput = allow === true;
    this.status = { ...this.status, allowViewerInput: this.allowViewerInput, updatedAt: Date.now() };
    this.broadcast({ type: "status", status: { ...this.status } });
    return this.allowViewerInput;
  }

  broadcast(payload, exceptId) {
    let delivered = 0;
    for (const peer of this.peers.values()) {
      if (peer.id === exceptId) {continue;}
      if (deliver(peer, payload)) {delivered += 1;}
    }
    return delivered;
  }

  appendConsole(text) {
    if (typeof text !== "string" || text === "") {return { dropped: 0, bytes: this.consoleBytes };}
    let chunk = text;
    let chunkBytes = byteLength(chunk);
    if (chunkBytes > this.maxConsoleBytes) {
      const encoded = ENC.encode(chunk);
      chunk = DEC.decode(encoded.slice(encoded.length - this.maxConsoleBytes));
      chunkBytes = byteLength(chunk);
    }
    this.consoleChunks.push({ seq: this.consoleSeq, text: chunk, bytes: chunkBytes });
    this.consoleSeq += 1;
    this.consoleBytes += chunkBytes;
    let dropped = 0;
    while (this.consoleBytes > this.maxConsoleBytes && this.consoleChunks.length > 0) {
      const front = this.consoleChunks[0];
      if (this.consoleChunks.length === 1) {
        const encoded = ENC.encode(front.text);
        const tail = DEC.decode(encoded.slice(encoded.length - this.maxConsoleBytes));
        const tailBytes = byteLength(tail);
        this.consoleChunks[0] = { seq: front.seq, text: tail, bytes: tailBytes };
        this.consoleBytes = tailBytes;
        break;
      }
      this.consoleChunks.shift();
      this.consoleBytes -= front.bytes;
      dropped += 1;
    }
    return { dropped, bytes: this.consoleBytes };
  }

  getConsole() {
    return this.consoleChunks.map((chunk) => chunk.text).join("");
  }

  snapshot() {
    return {
      boxName: this.boxName,
      peerCount: this.peerCount,
      viewerCount: this.viewerCount,
      allowViewerInput: this.allowViewerInput,
      consoleBytes: this.consoleBytes,
      consoleChunks: this.consoleChunks.length,
      pendingExecs: this.pending.size,
      status: { ...this.status },
      stats: { ...this.stats },
    };
  }

  rejectPendingFor(peerId, reason) {
    for (const [reqId, entry] of [...this.pending.entries()]) {
      if (entry.peerId !== peerId) {continue;}
      this.pending.delete(reqId);
      if (entry.timer !== null) {clearTimeout(entry.timer);}
      this.stats.execFailures += 1;
      deliver(entry.peer, { type: "exec_res", reqId, ok: false, error: reason, stdout: "", stderr: "", code: -1 });
      entry.reject(Object.assign(new Error(reason), { code: reason, reqId }));
    }
  }

  dispose() {
    for (const [reqId, entry] of [...this.pending.entries()]) {
      this.pending.delete(reqId);
      if (entry.timer !== null) {clearTimeout(entry.timer);}
      entry.reject(Object.assign(new Error("hub_disposed"), { code: "hub_disposed", reqId }));
    }
    this.peers.clear();
  }

  handleMessage(peerId, rawJson) {
    const peer = this.peers.get(peerId);
    if (!peer) {return { ok: false, error: "unknown_peer" };}
    let message = rawJson;
    if (typeof rawJson === "string") {
      try {
        message = JSON.parse(rawJson);
      } catch {
        return { ok: false, error: "invalid_json" };
      }
    }
    if (!message || typeof message !== "object" || Array.isArray(message)) {
      return { ok: false, error: "invalid_message" };
    }
    const type = message.type;
    if (typeof type !== "string" || !MESSAGE_TYPES.includes(type)) {
      return { ok: false, error: "unsupported_type", type: typeof type === "string" ? type : null };
    }
    if (type === "console") {return this.handleConsole(peer, message);}
    if (type === "status") {return this.handleStatus(peer, message);}
    if (type === "frame") {return this.handleFrame(peer, message);}
    if (type === "input") {return this.handleInput(peer, message);}
    if (type === "exec_req") {return this.handleExecRequest(peer, message);}
    return this.handleExecResponse(peer, message);
  }

  handleConsole(peer, message) {
    const text = typeof message.text === "string" ? message.text : typeof message.data === "string" ? message.data : "";
    if (text === "") {return { ok: false, error: "invalid_console" };}
    const appended = this.appendConsole(text);
    const delivered = this.broadcast({ type: "console", text, from: peer.role }, peer.id);
    return { ok: true, type: "console", bytes: appended.bytes, dropped: appended.dropped, delivered };
  }

  handleStatus(peer, message) {
    const source = message.status && typeof message.status === "object" ? message.status : message;
    const patch = sanitizeStatusPatch(source);
    this.status = { ...this.status, ...patch, updatedAt: Date.now() };
    const delivered = this.broadcast({ type: "status", status: { ...this.status }, from: peer.role }, peer.id);
    return { ok: true, type: "status", status: { ...this.status }, delivered };
  }

  handleFrame(peer, message) {
    const data = typeof message.data === "string" ? message.data : "";
    if (data === "") {return { ok: false, error: "invalid_frame" };}
    const bytes = byteLength(data);
    if (bytes > MAX_FRAME_BYTES) {
      this.stats.framesDropped += 1;
      return { ok: false, error: "frame_too_large", bytes };
    }
    this.stats.frames += 1;
    const delivered = this.broadcast({ type: "frame", data, bytes, from: peer.role }, peer.id);
    return { ok: true, type: "frame", bytes, delivered, viewers: this.viewerCount };
  }

  handleInput(peer, message) {
    const data = typeof message.data === "string" ? message.data : "";
    if (data === "") {return { ok: false, error: "invalid_input" };}
    if (byteLength(data) > MAX_INPUT_BYTES) {return { ok: false, error: "input_too_large" };}
    if (peer.role === "viewer" && this.allowViewerInput !== true) {
      return { ok: false, error: "viewer_input_blocked" };
    }
    const host = this.host;
    if (!host) {return { ok: false, error: "host_unavailable" };}
    this.stats.inputs += 1;
    const delivered = deliver(host, { type: "input", data, from: peer.role });
    return { ok: true, type: "input", delivered, bytes: byteLength(data) };
  }

  handleExecRequest(peer, message) {
    if (peer.role === "viewer" && this.allowViewerInput !== true) {
      return { ok: false, error: "viewer_input_blocked" };
    }
    const reqId = typeof message.reqId === "string" ? message.reqId.trim() : "";
    if (reqId === "" || reqId.length > MAX_REQ_ID) {return { ok: false, error: "invalid_req_id" };}
    const command = typeof message.command === "string" ? message.command : "";
    if (command.trim() === "") {return { ok: false, error: "invalid_command" };}
    if (byteLength(command) > MAX_COMMAND_BYTES) {return { ok: false, error: "command_too_large" };}
    if (this.pending.has(reqId)) {return { ok: false, error: "duplicate_req_id", reqId };}
    if (this.pending.size >= MAX_PENDING_EXEC) {return { ok: false, error: "exec_queue_full" };}
    const host = this.host;
    if (!host) {return { ok: false, error: "host_unavailable" };}
    let resolveEntry;
    let rejectEntry;
    const result = new Promise((resolve, reject) => {
      resolveEntry = resolve;
      rejectEntry = reject;
    });
    result.catch(() => {});
    const timeoutMs =
      typeof message.timeoutMs === "number" && Number.isFinite(message.timeoutMs) && message.timeoutMs > 0
        ? Math.min(message.timeoutMs, this.execTimeoutMs)
        : this.execTimeoutMs;
    const timer = setTimeout(() => {
      const entry = this.pending.get(reqId);
      if (!entry) {return;}
      this.pending.delete(reqId);
      this.stats.execFailures += 1;
      deliver(entry.peer, { type: "exec_res", reqId, ok: false, error: "exec_timeout", stdout: "", stderr: "", code: -1 });
      entry.reject(Object.assign(new Error("exec_timeout"), { code: "exec_timeout", reqId }));
    }, timeoutMs);
    if (timer && typeof timer.unref === "function") {timer.unref();}
    this.pending.set(reqId, { reqId, peerId: peer.id, peer, resolve: resolveEntry, reject: rejectEntry, timer, createdAt: Date.now() });
    this.stats.execs += 1;
    const forwarded = deliver(host, { type: "exec_req", reqId, command, from: peer.role, box: this.boxName });
    if (!forwarded) {
      this.pending.delete(reqId);
      clearTimeout(timer);
      this.stats.execFailures += 1;
      return { ok: false, error: "host_unreachable", reqId };
    }
    return { ok: true, type: "exec_req", reqId, result };
  }

  handleExecResponse(peer, message) {
    if (peer.role !== "host") {return { ok: false, error: "exec_res_from_non_host" };}
    const reqId = typeof message.reqId === "string" ? message.reqId.trim() : "";
    const entry = this.pending.get(reqId);
    if (!entry) {return { ok: false, error: "unknown_req_id", reqId };}
    this.pending.delete(reqId);
    if (entry.timer !== null) {clearTimeout(entry.timer);}
    const code = Number(message.code);
    const payload = {
      type: "exec_res",
      reqId,
      ok: message.ok !== false,
      code: Number.isFinite(code) ? code : 0,
      stdout: clampOutput(message.stdout),
      stderr: clampOutput(message.stderr),
    };
    if (message.ok === false) {this.stats.execFailures += 1;}
    deliver(entry.peer, payload);
    entry.resolve(payload);
    return { ok: true, type: "exec_res", reqId, resolved: true };
  }

  requestExec(command, options = {}) {
    const explicitPeer = typeof options.peerId === "string" ? this.peers.get(options.peerId) : null;
    const peer = explicitPeer ?? this.agent;
    if (!peer) {return { ok: false, error: "agent_unavailable" };}
    let reqId = typeof options.reqId === "string" ? options.reqId.trim() : "";
    if (reqId === "") {
      reqId = "exec-" + String(this.nextExecId);
      this.nextExecId += 1;
    }
    return this.handleMessage(peer.id, { type: "exec_req", reqId, command });
  }
}
