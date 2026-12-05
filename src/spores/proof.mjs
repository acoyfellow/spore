const ENC = new TextEncoder();

export const PROOF_PRESETS = {
  primes: {
    id: "primes",
    label: "Deterministic Prime Sieve (C / tcc)",
    cmd: `cat << 'EOF' > /workspace/job.c
#include <stdio.h>
int main(void) {
  int n = 2000, count = 0, sum = 0;
  for (int i = 2; i <= n; i++) {
    int p = 1;
    for (int d = 2; d * d <= i; d++) if (i % d == 0) { p = 0; break; }
    if (p) { count++; sum += i; }
  }
  printf("primes<=2000: count=%d sum=%d\\n", count, sum);
  return 0;
}
EOF
PATH=/opt/bin:/opt/spore:/bin:/usr/bin /opt/bin/tcc -static /workspace/job.c -o /tmp/job && /tmp/job`,
  },
  sqlite: {
    id: "sqlite",
    label: "Deterministic Ledger Audit (SQLite)",
    cmd: `sqlite3 :memory: "CREATE TABLE tx(id INT, amt INT); INSERT INTO tx VALUES (1,1200),(2,-450),(3,890),(4,-140); SELECT count(*) AS rows, sum(amt) AS balance FROM tx;"`,
  },
  qjs: {
    id: "qjs",
    label: "Deterministic Fibonacci Hash (QuickJS)",
    cmd: `qjs -e 'let a=0n,b=1n; for(let i=0;i<90;i++){[a,b]=[b,a+b]} print("fib(90)=" + a.toString());'`,
  },
};

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", ENC.encode(String(text)));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function signProofPayload(payloadStr, env) {
  const secret = String(env?.C0_SESSION_SECRET || env?.SPORE_SESSION_SECRET || "spore-public-proof-key-v1");
  const key = await crypto.subtle.importKey(
    "raw",
    ENC.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, ENC.encode(payloadStr));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

const memoryProofStore = new Map();

export async function saveProofBundle(env, bundle) {
  memoryProofStore.set(bundle.hash, bundle);
  if (env?.SPORE_BINS && typeof env.SPORE_BINS.put === "function") {
    try {
      await env.SPORE_BINS.put(`proofs/${bundle.hash}.json`, JSON.stringify(bundle, null, 2), {
        httpMetadata: { contentType: "application/json" },
      });
    } catch {}
  }
}

export async function loadProofBundle(env, hash) {
  const clean = String(hash || "").replaceAll(/[^a-f0-9]/gi, "").slice(0, 64);
  if (!clean) {return null;}
  if (memoryProofStore.has(clean)) {return memoryProofStore.get(clean);}
  if (env?.SPORE_BINS && typeof env.SPORE_BINS.get === "function") {
    try {
      const obj = await env.SPORE_BINS.get(`proofs/${clean}.json`);
      if (obj) {
        const parsed = await obj.json();
        memoryProofStore.set(clean, parsed);
        return parsed;
      }
    } catch {}
  }
  return null;
}

export async function mintProofOfExecution({ env, preset = "primes", cmd = "", origin = "" }) {
  const chosen = PROOF_PRESETS[preset] || PROOF_PRESETS.primes;
  const runCmd = String(cmd || chosen.cmd).trim().slice(0, 2000);
  const t0 = Date.now();
  const box = `proof-run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const q = `?box=${encodeURIComponent(box)}`;

  const execRes = await stub
    .fetch(
      new Request(`https://spore.internal/exec${q}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd: runCmd }),
      })
    )
    .then((r) => r.json());

  const stdout = String(execRes?.stdout || "");
  const stderr = String(execRes?.stderr || "");
  const code = Number(execRes?.exitCode ?? execRes?.code ?? -1);
  const inputHash = await sha256Hex(runCmd);
  const outputHash = await sha256Hex(`${code}\n${stdout}\n${stderr}`);
  const canonical = JSON.stringify({
    v: 1,
    runtime: "linux-7.3-aarch64-wasm-do",
    inputHash,
    outputHash,
    code,
    stdout,
  });
  const hash = (await sha256Hex(canonical)).slice(0, 24);
  const signature = await signProofPayload(canonical, env);

  const bundle = {
    v: 1,
    hash,
    createdAt: new Date().toISOString(),
    runtime: "linux-7.3-aarch64-wasm-do",
    zeroContainers: true,
    box,
    cmd: runCmd,
    code,
    stdout,
    stderr,
    inputHash,
    outputHash,
    signature,
    bootMs: execRes?.bootMs ?? null,
    wallMs: Date.now() - t0,
    shareUrl: origin ? `${origin}/p/${hash}` : `/p/${hash}`,
  };

  await saveProofBundle(env, bundle);
  return { ok: code === 0, bundle, presets: Object.values(PROOF_PRESETS) };
}

export async function verifyAndRerunProof({ env, hash }) {
  const bundle = await loadProofBundle(env, hash);
  if (!bundle) {
    return { ok: false, error: `Proof ${hash} not found.` };
  }
  const canonical = JSON.stringify({
    v: bundle.v,
    runtime: bundle.runtime,
    inputHash: bundle.inputHash,
    outputHash: bundle.outputHash,
    code: bundle.code,
    stdout: bundle.stdout,
  });
  const expectedSig = await signProofPayload(canonical, env);
  const signatureValid = expectedSig === bundle.signature;

  const t0 = Date.now();
  const verifyBox = `proof-verify-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const stub = env.SPORE.get(env.SPORE.idFromName(verifyBox));
  const execRes = await stub
    .fetch(
      new Request(`https://spore.internal/exec?box=${encodeURIComponent(verifyBox)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd: bundle.cmd }),
      })
    )
    .then((r) => r.json());

  const rerunStdout = String(execRes?.stdout || "");
  const rerunStderr = String(execRes?.stderr || "");
  const rerunCode = Number(execRes?.exitCode ?? execRes?.code ?? -1);
  const rerunOutputHash = await sha256Hex(`${rerunCode}\n${rerunStdout}\n${rerunStderr}`);
  const bitIdentical = rerunOutputHash === bundle.outputHash && rerunCode === bundle.code;

  return {
    ok: signatureValid && bitIdentical,
    verdict: signatureValid && bitIdentical ? "BIT_IDENTICAL_MATCH" : "MISMATCH",
    signatureValid,
    bitIdentical,
    original: bundle,
    rerun: {
      box: verifyBox,
      code: rerunCode,
      stdout: rerunStdout,
      outputHash: rerunOutputHash,
      wallMs: Date.now() - t0,
    },
  };
}
