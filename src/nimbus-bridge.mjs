const SLASH = String.fromCharCode(47);
const NIMBUS_ORIGIN = ["https:", "", "nimbus-engine.internal"].join(SLASH);

export function hasNimbusEngine(env) {
  return Boolean(env?.NIMBUS && typeof env.NIMBUS.fetch === "function");
}

export function normalizeNimbusSandboxId(boxName) {
  const cleaned = String(boxName || "")
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return cleaned.length >= 2 ? cleaned : "spore-default";
}

function sandboxPath(boxName, action, query = "") {
  const sid = encodeURIComponent(normalizeNimbusSandboxId(boxName));
  return `${NIMBUS_ORIGIN}/spore/${sid}/${action}${query}`;
}

export async function getNimbusHealth(env) {
  if (!hasNimbusEngine(env)) {
    return { ok: true, bound: false, persistent: false, engine: "unbound" };
  }
  try {
    const res = await env.NIMBUS.fetch(new Request(`${NIMBUS_ORIGIN}/health`, { method: "GET" }));
    if (!res.ok) {
      return { ok: false, bound: true, status: res.status, error: "nimbus health check failed" };
    }
    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(data?.ok),
      bound: true,
      persistent: Boolean(data?.persistent),
      worker: String(data?.worker || "spore-nimbus"),
      engine: String(data?.engine || "nimbus-posix-do"),
      features: Array.isArray(data?.features) ? data.features : [],
    };
  } catch (err) {
    return { ok: false, bound: true, error: String(err?.message || "nimbus unreachable") };
  }
}

export async function execNimbusCommand(env, boxName, { command, cwd = "", timeoutMs = 30000 }) {
  if (!hasNimbusEngine(env)) {
    return { ok: false, status: 503, error: "NIMBUS service binding is not configured." };
  }
  const cleanCommand = String(command || "").trim();
  if (!cleanCommand) {
    return { ok: false, status: 400, error: "command is required" };
  }
  try {
    const res = await env.NIMBUS.fetch(
      new Request(sandboxPath(boxName, "exec"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          command: cleanCommand,
          cwd: String(cwd || "").trim() || undefined,
          timeoutMs: Math.max(500, Math.min(120000, Number(timeoutMs) || 30000)),
        }),
      })
    );
    const data = await res.json().catch(() => ({}));
    return {
      status: res.status,
      ok: Boolean(data?.ok),
      id: String(data?.id || normalizeNimbusSandboxId(boxName)),
      persistent: Boolean(data?.persistent),
      deleted: Boolean(data?.deleted),
      command: cleanCommand,
      exitCode: Number(data?.exitCode ?? (res.ok ? 0 : 1)),
      stdout: String(data?.stdout ?? ""),
      stderr: String(data?.stderr ?? data?.error ?? ""),
      durationMs: Number(data?.durationMs || 0),
    };
  } catch (err) {
    return { ok: false, status: 502, error: String(err?.message || "nimbus exec failed") };
  }
}

export async function runNimbusCode(env, boxName, { language = "javascript", code = "" }) {
  if (!hasNimbusEngine(env)) {
    return { ok: false, status: 503, error: "NIMBUS service binding is not configured." };
  }
  const cleanCode = String(code || "");
  if (!cleanCode) {
    return { ok: false, status: 400, error: "code is required" };
  }
  try {
    const res = await env.NIMBUS.fetch(
      new Request(sandboxPath(boxName, "run"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ language: String(language || "javascript").trim(), code: cleanCode }),
      })
    );
    const data = await res.json().catch(() => ({}));
    return {
      status: res.status,
      ok: Boolean(data?.ok),
      id: String(data?.id || normalizeNimbusSandboxId(boxName)),
      persistent: Boolean(data?.persistent),
      language: String(data?.language || language),
      exitCode: Number(data?.exitCode ?? (res.ok ? 0 : 1)),
      stdout: String(data?.stdout ?? ""),
      stderr: String(data?.stderr ?? data?.error ?? ""),
      durationMs: Number(data?.durationMs || 0),
    };
  } catch (err) {
    return { ok: false, status: 502, error: String(err?.message || "nimbus runCode failed") };
  }
}

export async function readNimbusPath(env, boxName, targetPath = "/home/user") {
  if (!hasNimbusEngine(env)) {
    return { ok: false, status: 503, error: "NIMBUS service binding is not configured." };
  }
  const cleanPath = String(targetPath || "/home/user").trim() || "/home/user";
  try {
    const res = await env.NIMBUS.fetch(
      new Request(sandboxPath(boxName, "files", `?path=${encodeURIComponent(cleanPath)}`), { method: "GET" })
    );
    const data = await res.json().catch(() => ({}));
    return { status: res.status, ...data };
  } catch (err) {
    return { ok: false, status: 502, error: String(err?.message || "nimbus file read failed") };
  }
}

export async function writeNimbusFile(env, boxName, targetPath, content) {
  if (!hasNimbusEngine(env)) {
    return { ok: false, status: 503, error: "NIMBUS service binding is not configured." };
  }
  const cleanPath = String(targetPath || "").trim();
  if (!cleanPath) {
    return { ok: false, status: 400, error: "path is required" };
  }
  try {
    const res = await env.NIMBUS.fetch(
      new Request(sandboxPath(boxName, "files", `?path=${encodeURIComponent(cleanPath)}`), {
        method: "PUT",
        headers: { "content-type": "text/plain; charset=utf-8" },
        body: String(content ?? ""),
      })
    );
    const data = await res.json().catch(() => ({}));
    return { status: res.status, ...data };
  } catch (err) {
    return { ok: false, status: 502, error: String(err?.message || "nimbus file write failed") };
  }
}

export async function getNimbusStatus(env, boxName) {
  if (!hasNimbusEngine(env)) {
    return { ok: false, status: 503, available: false, error: "NIMBUS service binding is not configured." };
  }
  try {
    const res = await env.NIMBUS.fetch(new Request(sandboxPath(boxName, "status"), { method: "GET" }));
    const data = await res.json().catch(() => ({}));
    return { status: res.status, available: true, ...data };
  } catch (err) {
    return { ok: false, status: 502, available: true, error: String(err?.message || "nimbus status failed") };
  }
}

export async function proxyNimbusWebSocket(env, boxName, request) {
  if (!hasNimbusEngine(env)) {
    return Response.json({ ok: false, error: "NIMBUS service binding is not configured." }, { status: 503 });
  }
  const sid = encodeURIComponent(normalizeNimbusSandboxId(boxName));
  const incoming = new URL(request.url);
  const target = new URL(`${NIMBUS_ORIGIN}/s/${sid}/ws${incoming.search || ""}`);
  return env.NIMBUS.fetch(new Request(target.toString(), request));
}
