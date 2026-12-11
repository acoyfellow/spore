const SLASH = String.fromCharCode(47);
const DO86_ORIGIN = ["https:", "", "do86-engine.internal"].join(SLASH);
const ALLOWED_ACTIONS = new Set(["save", "sleep", "reboot", "optimize"]);
const ACTION_ALIASES = {
  checkpoint: "save",
  pause: "sleep",
  reset: "reboot",
};

export function hasDo86Engine(env) {
  return Boolean(env?.DO86 && typeof env.DO86.fetch === "function");
}

export function normalizeDo86MachineId(boxName) {
  const cleaned = String(boxName || "")
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 56);
  const base = cleaned || "machine";
  const prefixed = base.startsWith("sp-") ? base : `sp-${base}`;
  return prefixed.length >= 4 ? prefixed : `${prefixed}-x86`;
}

export async function getDo86Health(env) {
  if (!hasDo86Engine(env)) {
    return { ok: true, bound: false, persistent: false, engine: "unbound" };
  }
  try {
    const res = await env.DO86.fetch(new Request(`${DO86_ORIGIN}/health`, { method: "GET" }));
    if (!res.ok) {
      return { ok: false, bound: true, status: res.status, error: "do86 health check failed" };
    }
    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(data?.ok),
      bound: true,
      persistent: Boolean(data?.persistent),
      worker: String(data?.worker || "spore-do86"),
      engine: String(data?.engine || "stratum-v86-wasm"),
      catalogCount: Number(data?.catalogCount || 0),
    };
  } catch (err) {
    return { ok: false, bound: true, error: String(err?.message || "do86 unreachable") };
  }
}

export async function getDo86Catalog(env) {
  if (!hasDo86Engine(env)) {
    return { ok: false, status: 503, systems: [], snapshots: [], error: "DO86 service binding is not configured." };
  }
  try {
    const [catRes, snapRes] = await Promise.all([
      env.DO86.fetch(new Request(`${DO86_ORIGIN}/api/catalog`, { method: "GET" })),
      env.DO86.fetch(new Request(`${DO86_ORIGIN}/api/snapshots`, { method: "GET" })),
    ]);
    const catData = await catRes.json().catch(() => ({}));
    const snapData = await snapRes.json().catch(() => []);
    return {
      ok: catRes.ok,
      status: catRes.status,
      systems: Array.isArray(catData?.systems) ? catData.systems : [],
      snapshots: Array.isArray(snapData) ? snapData : [],
    };
  } catch (err) {
    return { ok: false, status: 502, systems: [], snapshots: [], error: String(err?.message || "do86 catalog failed") };
  }
}

export async function bootDo86Machine(env, boxName, { os = "linux", cold = false } = {}) {
  if (!hasDo86Engine(env)) {
    return { ok: false, status: 503, error: "DO86 service binding is not configured." };
  }
  const machineId = normalizeDo86MachineId(boxName);
  const cleanOs = String(os || "linux").trim().toLowerCase();
  try {
    const res = await env.DO86.fetch(
      new Request(`${DO86_ORIGIN}/api/machines/${encodeURIComponent(machineId)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ os: cleanOs, cold: Boolean(cold) }),
      })
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        machineId,
        error: String(data?.error || "failed to boot x86 machine"),
      };
    }
    return {
      ok: true,
      status: 200,
      machineId,
      os: cleanOs,
      persistent: true,
      deleted: false,
      spec: data?.spec || null,
      engine: "stratum-v86-wasm",
    };
  } catch (err) {
    return { ok: false, status: 502, machineId, error: String(err?.message || "do86 boot failed") };
  }
}

export async function getDo86MachineInfo(env, boxName) {
  if (!hasDo86Engine(env)) {
    return { ok: false, status: 503, exists: false, error: "DO86 service binding is not configured." };
  }
  const machineId = normalizeDo86MachineId(boxName);
  try {
    const res = await env.DO86.fetch(
      new Request(`${DO86_ORIGIN}/api/machines/${encodeURIComponent(machineId)}`, { method: "GET" })
    );
    if (res.status === 404) {
      return { ok: true, status: 200, exists: false, machineId, persistent: true, deleted: false };
    }
    const data = await res.json().catch(() => ({}));
    return {
      ok: res.ok,
      status: res.status,
      exists: res.ok,
      machineId,
      persistent: true,
      deleted: false,
      info: data,
    };
  } catch (err) {
    return { ok: false, status: 502, exists: false, machineId, error: String(err?.message || "do86 info failed") };
  }
}

export async function runDo86MachineAction(env, boxName, action) {
  if (!hasDo86Engine(env)) {
    return { ok: false, status: 503, error: "DO86 service binding is not configured." };
  }
  const rawAction = String(action || "").trim().toLowerCase();
  const cleanAction = ACTION_ALIASES[rawAction] || rawAction;
  if (!ALLOWED_ACTIONS.has(cleanAction)) {
    return { ok: false, status: 400, error: "Unsupported x86 action. Allowed: save, sleep, reboot, optimize." };
  }
  const machineId = normalizeDo86MachineId(boxName);
  try {
    const res = await env.DO86.fetch(
      new Request(`${DO86_ORIGIN}/api/machines/${encodeURIComponent(machineId)}/${cleanAction}`, {
        method: "POST",
      })
    );
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return { ok: false, status: res.status, machineId, action: cleanAction, error: String(data?.error || "action failed") };
    }
    return { ok: true, status: 200, machineId, action: cleanAction, persistent: true };
  } catch (err) {
    return { ok: false, status: 502, machineId, action: cleanAction, error: String(err?.message || "do86 action failed") };
  }
}

export async function proxyDo86Socket(env, boxName, request) {
  if (!hasDo86Engine(env)) {
    return Response.json({ ok: false, error: "DO86 service binding is not configured." }, { status: 503 });
  }
  const machineId = encodeURIComponent(normalizeDo86MachineId(boxName));
  return env.DO86.fetch(new Request(`${DO86_ORIGIN}/api/machines/${machineId}/socket`, request));
}
