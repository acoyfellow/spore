import { runInCfLoaderRoom } from "cap-os/cf-loader-room";
import { sporeCapBrokerRegistry } from "./cap-os-runtime.mjs";

export const V8_PRESETS = {
  sieve: {
    id: "sieve",
    label: "Prime Sieve (N=250,000)",
    desc: "Tight numeric loop comparing V8 JIT isolate (env.LOADER) vs guest Linux QuickJS (jit: false).",
    code: `const N = 250000;
const flags = new Uint8Array(N + 1);
let count = 0;
for (let i = 2; i <= N; i++) {
  if (!flags[i]) {
    count++;
    for (let j = i * 2; j <= N; j += i) flags[j] = 1;
  }
}
return { n: N, primes: count };`,
  },
  json: {
    id: "json",
    label: "10,000-Row JSON Aggregation",
    desc: "High-throughput JSON transform offloaded from 64 MiB Linux guest to V8 sidecar.",
    code: `let sum = 0;
const groups = Object.create(null);
for (let i = 0; i < 10000; i++) {
  const k = "k" + (i % 16);
  const v = (i * 31) % 997;
  groups[k] = (groups[k] || 0) + v;
  sum += v;
}
return { rows: 10000, sum, buckets: Object.keys(groups).length };`,
  },
  egress: {
    id: "egress",
    label: "Zero-Egress Isolation Test",
    desc: "Attempts fetch() inside the Dynamic Worker Loader isolate to verify globalOutbound: null blocks network.",
    code: `try {
  const httpsPrefix = "https:" + String.fromCharCode(47, 47);
  await fetch(httpsPrefix + "example.com");
  return { networkBlocked: false };
} catch (err) {
  return { networkBlocked: true, error: String(err && err.message ? err.message : err) };
}`,
  },
};

function buildSidecarModule(userCode) {
  return `export default {
  async fetch(request) {
    const t0 = Date.now();
    try {
      const fn = async () => {
${userCode}
      };
      const value = await fn();
      return Response.json({ ok: true, value, isolateMs: Date.now() - t0 });
    } catch (err) {
      return Response.json({ ok: false, error: String(err && err.message ? err.message : err), isolateMs: Date.now() - t0 }, { status: 400 });
    }
  }
};`;
}

export async function evalInV8Loader({ env, code, isolateId = "", zeroAmbient = false, capabilities = {}, makeCapBrokerStub = null }) {
  const loader = env?.LOADER;
  const cleanCode = String(code || "").trim();
  if (!cleanCode) {return { ok: false, error: "Code cannot be empty." };}
  if (cleanCode.length > 8000) {return { ok: false, error: "Code exceeds 8 KB limit." };}

  if (!loader || typeof loader.get !== "function") {
    return { ok: false, loaderBound: false, error: "env.LOADER (worker_loaders) is not bound in this environment." };
  }

  if (zeroAmbient || Object.keys(capabilities || {}).length > 0) {
    const t0 = Date.now();
    const res = await runInCfLoaderRoom({
      loader,
      artifactSource: cleanCode,
      capabilities,
      capRegistry: sporeCapBrokerRegistry,
      makeCapBrokerStub,
      isolateId,
    });
    return {
      ...res,
      value: res.result,
      loaderBound: true,
      hostWallMs: Date.now() - t0,
    };
  }

  const id = isolateId || `spore-v8-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const t0 = Date.now();
  try {
    const worker = loader.get(id, async () => ({
      compatibilityDate: "2026-04-01",
      mainModule: "main.js",
      modules: {
        "main.js": buildSidecarModule(cleanCode),
      },
      globalOutbound: null,
    }));
    const ep = worker.getEntrypoint();
    const res = await ep.fetch("https://v8.sidecar/run", { method: "POST" });
    const data = await res.json();
    return {
      ...data,
      loaderBound: true,
      isolateId: id,
      hostWallMs: Date.now() - t0,
      globalOutbound: null,
    };
  } catch (error) {
    return {
      ok: false,
      loaderBound: true,
      isolateId: id,
      hostWallMs: Date.now() - t0,
      error: String(error?.message || error),
    };
  }
}

export async function runV8SidecarLab({ env, preset = "sieve", code = "", box = "lab-v8-sidecar" }) {
  const chosen = V8_PRESETS[preset] || V8_PRESETS.sieve;
  const src = String(code || chosen.code);
  const t0 = Date.now();
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const q = `?box=${encodeURIComponent(box)}`;

  await stub.fetch(new Request(`https://spore.internal/files/v8/job.js${q}`, { method: "PUT", body: src }));

  const v8Res = await evalInV8Loader({ env, code: src });

  await stub.fetch(
    new Request(`https://spore.internal/files/v8/result.json${q}`, {
      method: "PUT",
      body: JSON.stringify(v8Res, null, 2),
    })
  );

  let qjsComparison = null;
  if (chosen.id !== "egress") {
    const qjsScript = `const t0 = Date.now(); const run = () => {\n${src}\n}; const out = run(); print(JSON.stringify({ value: out, qjsMs: Date.now() - t0 }));`;
    await stub.fetch(new Request(`https://spore.internal/files/v8/qjs_bench.js${q}`, { method: "PUT", body: qjsScript }));
    const qStart = Date.now();
    const qRes = await stub
      .fetch(
        new Request(`https://spore.internal/exec${q}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cmd: "qjs /workspace/v8/qjs_bench.js" }),
        })
      )
      .then((r) => r.json());
    let parsed = null;
    try {
      parsed = JSON.parse(String(qRes?.stdout || "").trim());
    } catch {}
    qjsComparison = {
      ok: Boolean(parsed),
      guestWallMs: Date.now() - qStart,
      qjsMs: parsed?.qjsMs ?? null,
      value: parsed?.value ?? null,
    };
  }

  const v8Ms = Number(v8Res?.isolateMs ?? v8Res?.hostWallMs ?? 1);
  const speedupX =
    qjsComparison?.qjsMs && v8Ms >= 0
      ? Math.round((qjsComparison.qjsMs / Math.max(1, v8Ms)) * 10) / 10
      : null;

  return {
    ok: Boolean(v8Res?.ok),
    box,
    preset: chosen.id,
    code: src,
    v8: v8Res,
    qjs: qjsComparison,
    speedupX,
    wallMs: Date.now() - t0,
    zeroContainers: true,
    presets: Object.values(V8_PRESETS),
  };
}
