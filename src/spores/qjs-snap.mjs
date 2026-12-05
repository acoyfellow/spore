const SLASH = String.fromCharCode(47);
const INTERNAL_ORIGIN = `https:${SLASH}${SLASH}spore.internal`;
const ENC = new TextEncoder();

export const QJS_STATE_PATH = "/workspace/qjs_state.json";
export const QJS_SCRIPT_PATH = "/workspace/qjs_reducer.js";
export const QJS_LINUX_RAM_BYTES = 67_108_864;
export const QJS_CHECKPOINT_STEP = 3;
export const QJS_FINAL_STEP = 6;

export const QJS_REDUCER_SOURCE = [
  'const STATE_PATH = "/workspace/qjs_state.json";',
  "const args = typeof scriptArgs === \"undefined\" ? [] : scriptArgs;",
  "const offset = args[0] && String(args[0]).endsWith(\".js\") ? 1 : 0;",
  'const mode = args[offset] || "start";',
  "const target = Number(args[offset + 1] || 3);",
  "const outPath = args[offset + 2] || STATE_PATH;",
  "let state;",
  'if (mode === "resume") {',
  "  const raw = std.loadFile(STATE_PATH);",
  "  if (!raw) {",
  '    print(JSON.stringify({ ok: false, error: "missing continuation" }));',
  "    std.exit(2);",
  "  }",
  "  state = JSON.parse(raw);",
  "} else {",
  '  state = { step: 0, acc: 0, rng: 2463534242, trail: "" };',
  "}",
  "let s = state.rng >>> 0;",
  "function next() {",
  "  s ^= s << 13;",
  "  s >>>= 0;",
  "  s ^= s >>> 17;",
  "  s ^= s << 5;",
  "  s >>>= 0;",
  "  return s;",
  "}",
  "function fnv(text) {",
  "  let h = 2166136261 >>> 0;",
  "  for (let i = 0; i < text.length; i++) {",
  "    h ^= text.charCodeAt(i);",
  "    h = Math.imul(h, 16777619) >>> 0;",
  "  }",
  "  return h.toString(16).padStart(8, \"0\");",
  "}",
  "function stepOnce() {",
  "  const r = next();",
  "  state.step = state.step + 1;",
  "  state.acc = (state.acc + (r % 1000) * state.step) >>> 0;",
  "  state.trail = state.trail + (r % 16).toString(16);",
  "}",
  "while (state.step < target) stepOnce();",
  "state.rng = s >>> 0;",
  "const body = { step: state.step, acc: state.acc, rng: state.rng, trail: state.trail };",
  "const payload = { step: body.step, acc: body.acc, rng: body.rng, trail: body.trail, digest: fnv(JSON.stringify(body)) };",
  "const text = JSON.stringify(payload);",
  'const handle = std.open(outPath, "w");',
  "handle.puts(text);",
  "handle.close();",
  "print(text);",
].join("\n");

function internalUrl(box, path) {
  return `${INTERNAL_ORIGIN}${path}?box=${encodeURIComponent(box)}`;
}

function stubFor(env, box) {
  return env.SPORE.get(env.SPORE.idFromName(box));
}

function labBox(baseBox, tag) {
  return `${baseBox}-${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", ENC.encode(String(text)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function resetBox(env, box) {
  const stub = stubFor(env, box);
  await stub.fetch(new Request(`${internalUrl(box, "/reset")}&wipe=1`, { method: "POST" })).catch(() => null);
  return stub;
}

async function putFile(stub, box, path, body) {
  const res = await stub
    .fetch(new Request(internalUrl(box, `/files/${path}`), { method: "PUT", body }))
    .catch(() => null);
  return Boolean(res && res.ok);
}

async function getFileText(stub, box, path) {
  const res = await stub.fetch(new Request(internalUrl(box, `/files/${path}`))).catch(() => null);
  if (!res || !res.ok) {return "";}
  return res.text();
}

async function execIn(stub, box, cmd) {
  const started = Date.now();
  const res = await stub
    .fetch(
      new Request(internalUrl(box, "/exec"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd, cwd: "/workspace" }),
      })
    )
    .then((r) => r.json())
    .catch((error) => ({ exitCode: -1, stdout: "", stderr: String(error) }));
  return {
    box,
    code: Number(res?.exitCode ?? res?.code ?? -1),
    stdout: String(res?.stdout || "").trim(),
    stderr: String(res?.stderr || "").trim(),
    execMs: Date.now() - started,
  };
}

async function takeSnapshot(stub, box, label) {
  const started = Date.now();
  const res = await stub
    .fetch(
      new Request(internalUrl(box, "/snapshot/save"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ windowMiB: 4, compress: true, label }),
      })
    )
    .then((r) => r.json())
    .catch(() => ({}));
  return {
    ok: Boolean(res?.ok),
    label,
    generation: Number(res?.generation ?? 0),
    totalMemoryBytes: Number(res?.totalMemoryBytes ?? QJS_LINUX_RAM_BYTES),
    windowBytes: Number(res?.windowBytes ?? 0),
    dirtyPages: Number(res?.dirtyPages ?? 0),
    compressedBytes: Number(res?.compressedBytes ?? 0),
    compressionRatio: Number(res?.compressionRatio ?? 0),
    memorySha256: res?.memorySha256 || null,
    saveMs: Number(res?.saveMs ?? Date.now() - started),
  };
}

function parseState(text) {
  const line = String(text || "")
    .split("\n")
    .map((row) => row.trim())
    .filter((row) => row.startsWith("{") && row.endsWith("}"))
    .pop();
  if (!line) {return null;}
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

export async function runQjsSnapLab({ env, box = "lab-qjs-snap" } = {}) {
  const started = Date.now();
  const boxA = labBox(box, "a");
  const boxB = labBox(box, "b");

  const stubA = await resetBox(env, boxA);
  await putFile(stubA, boxA, "qjs_reducer.js", QJS_REDUCER_SOURCE);

  const checkpointRun = await execIn(
    stubA,
    boxA,
    `qjs --std ${QJS_SCRIPT_PATH} start ${QJS_CHECKPOINT_STEP} ${QJS_STATE_PATH}`
  );
  const checkpointText = await getFileText(stubA, boxA, "qjs_state.json");
  const checkpointBytes = ENC.encode(checkpointText).byteLength;
  const checkpointState = parseState(checkpointText);

  const snapshot = await takeSnapshot(stubA, boxA, "qjs-continuation");

  const finalRunA = await execIn(
    stubA,
    boxA,
    `qjs --std ${QJS_SCRIPT_PATH} resume ${QJS_FINAL_STEP} /workspace/qjs_final_a.json`
  );
  const finalTextA = await getFileText(stubA, boxA, "qjs_final_a.json");

  const stubB = await resetBox(env, boxB);
  await putFile(stubB, boxB, "qjs_reducer.js", QJS_REDUCER_SOURCE);
  await putFile(stubB, boxB, "qjs_state.json", checkpointText);

  const finalRunB = await execIn(
    stubB,
    boxB,
    `qjs --std ${QJS_SCRIPT_PATH} resume ${QJS_FINAL_STEP} /workspace/qjs_final_b.json`
  );
  const finalTextB = await getFileText(stubB, boxB, "qjs_final_b.json");

  const digestA = await sha256Hex(finalTextA);
  const digestB = await sha256Hex(finalTextB);
  const stateMatch = Boolean(finalTextA) && digestA === digestB;
  const compressionRatio =
    checkpointBytes > 0 ? Number((QJS_LINUX_RAM_BYTES / checkpointBytes).toFixed(2)) : 0;

  return {
    ok:
      stateMatch &&
      checkpointRun.code === 0 &&
      finalRunA.code === 0 &&
      finalRunB.code === 0 &&
      checkpointState?.step === QJS_CHECKPOINT_STEP,
    box,
    boxes: { checkpoint: boxA, resume: boxB },
    checkpoint: {
      path: QJS_STATE_PATH,
      bytes: checkpointBytes,
      text: checkpointText,
      state: checkpointState,
    },
    resumeFromCheckpointOnly: true,
    restoredRamBytes: 0,
    finalA: { path: "/workspace/qjs_final_a.json", text: finalTextA, digest: digestA, state: parseState(finalTextA) },
    finalB: { path: "/workspace/qjs_final_b.json", text: finalTextB, digest: digestB, state: parseState(finalTextB) },
    stateMatch,
    qjsCheckpointBytes: checkpointBytes,
    linuxRamBytes: QJS_LINUX_RAM_BYTES,
    compressionRatio,
    snapshot,
    runs: {
      checkpoint: { code: checkpointRun.code, execMs: checkpointRun.execMs, stdout: checkpointRun.stdout },
      finalA: { code: finalRunA.code, execMs: finalRunA.execMs, stdout: finalRunA.stdout },
      finalB: { code: finalRunB.code, execMs: finalRunB.execMs, stdout: finalRunB.stdout },
    },
    wallMs: Date.now() - started,
    zeroContainers: true,
  };
}
