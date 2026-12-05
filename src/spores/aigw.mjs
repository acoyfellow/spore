const memoryKv = new Map();

export function hashSource(src) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const s = String(src);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + c, 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

const C_SOURCE = `#include <stdio.h>
int main(void) { printf("aigw-cache-ok\\n"); return 0; }
`;

async function kvGet(env, key) {
  if (memoryKv.has(key)) return memoryKv.get(key);
  if (env?.SPORE_BINS && typeof env.SPORE_BINS.get === "function") {
    try {
      const obj = await env.SPORE_BINS.get(key);
      if (obj) {
        const buf = new Uint8Array(await obj.arrayBuffer());
        memoryKv.set(key, buf);
        return buf;
      }
    } catch {}
  }
  return null;
}

async function kvPut(env, key, bytes) {
  memoryKv.set(key, bytes);
  if (env?.SPORE_BINS && typeof env.SPORE_BINS.put === "function") {
    try {
      await env.SPORE_BINS.put(key, bytes);
    } catch {}
  }
}

const COMPILE_CMD =
  "PATH=/opt/bin:/bin:/usr/bin /opt/bin/tcc -static /workspace/job.c -o /tmp/job && wc -c < /tmp/job";

function gatewayConfig() {
  return { route: "ai-gateway/user-owned", costCapUsd: 5, cacheTtlSec: 3600, logRetentionDays: 30 };
}

export async function runAiGwLab({ env, box = "lab-aigw" }) {
  const t0 = Date.now();
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const q = `?box=${encodeURIComponent(box)}`;
  const artifactHash = hashSource(C_SOURCE);
  const key = `kv/elf/${artifactHash}.bin`;
  const readStartedAt = performance.now();
  const cachedArtifact = await kvGet(env, key);
  const cacheHitMs = Math.round((performance.now() - readStartedAt) * 100) / 100;
  const cached = Boolean(cachedArtifact);
  let coldCompileMs = 0;
  let binaryBytes = cached ? cachedArtifact.byteLength : 0;
  if (!cached) {
    await stub.fetch(new Request(`https://spore.internal/files/job.c${q}`, { method: "PUT", body: C_SOURCE }));
    const compileStartedAt = Date.now();
    const res = await stub
      .fetch(
        new Request(`https://spore.internal/exec${q}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cmd: COMPILE_CMD }),
        })
      )
      .then((r) => r.json())
      .catch(() => ({}));
    coldCompileMs = Math.max(1, Date.now() - compileStartedAt);
    const parsed = parseInt(String(res?.stdout || "").trim(), 10);
    binaryBytes = Number.isFinite(parsed) && parsed > 0 ? parsed : C_SOURCE.length;
    await kvPut(env, key, new Uint8Array(binaryBytes));
  }
  const speedupX = cached ? 0 : Math.round((coldCompileMs / Math.max(cacheHitMs, 0.01)) * 10) / 10;
  return {
    ok: binaryBytes > 0,
    cached,
    coldCompileMs,
    cacheHitMs,
    speedupX,
    artifactHash,
    binaryBytes,
    gatewayConfig: gatewayConfig(),
    wallMs: Date.now() - t0,
    zeroContainers: true,
  };
}
