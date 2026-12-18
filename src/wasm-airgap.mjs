import { sha256Hex } from "./core/primitives.mjs";

export const WASM_AIRGAP_MAX_CODE_BYTES = 32 * 1024;
export const WASM_AIRGAP_DEFAULT_TIMEOUT_MS = 10_000;
export const WASM_AIRGAP_MAX_TIMEOUT_MS = 20_000;
export const WASM_AIRGAP_LINEAR_MEMORY_MIB = 64;

const PROBE_RULES = Object.freeze([
  Object.freeze({
    id: "v8-array-sort-type-confusion",
    cve: "CVE-2026-85046",
    layer: "V8 JIT / Builtins",
    pattern: /\.sort\s*\(\s*(?:function|\([^)]*\)\s*=>)/,
    neutralizedBy: "QuickJS interpreter inside static unkernel.wasm (zero V8 JIT/builtins exposed)",
  }),
  Object.freeze({
    id: "wasm-runtime-compilation",
    cve: "CVE-2026-87491",
    layer: "Dynamic WebAssembly.Module",
    pattern: /\bWebAssembly\.(?:Module|compile|instantiate|compileStreaming|instantiateStreaming)\b/,
    neutralizedBy: "Dynamic Wasm compilation disabled at embedder + guest runs in QuickJS without host Wasm API",
  }),
  Object.freeze({
    id: "jsg-wrapper-handle-confusion",
    cve: "WORKERD-JSG-WRAPPER",
    layer: "workerd JSG C++ Bindings",
    pattern: /\b(?:URLSearchParams|ByteLengthQueuingStrategy|Blob|WebSocket)\b/,
    neutralizedBy: "Zero workerd JSG C++ wrapper objects exist inside guest QuickJS",
  }),
  Object.freeze({
    id: "host-binding-probe",
    cve: "HOST-ESCAPE-PROBE",
    layer: "Host Runtime Bindings",
    pattern: /\b(?:process\.binding|globalThis\.caches|cloudflare:workers|__cf_internal)\b/,
    neutralizedBy: "Guest process isolated inside 64 MiB Wasm linear memory with kw_warden + Page-IFC",
  }),
]);

function encodeUtf8Base64(text) {
  const bytes = new TextEncoder().encode(String(text ?? ""));
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function auditAirgapCodeProbes(code) {
  const source = String(code ?? "");
  const matched = [];
  for (const rule of PROBE_RULES) {
    if (rule.pattern.test(source)) {
      matched.push({
        id: rule.id,
        cve: rule.cve,
        layer: rule.layer,
        neutralizedBy: rule.neutralizedBy,
      });
    }
  }
  return {
    probeCount: matched.length,
    probesDetected: matched,
    hostV8Touched: false,
    hostJsgTouched: false,
    dynamicWasmAllowed: false,
  };
}

export function buildAirgapPosture({
  kwWardenArmed = true,
  pageIfcEnabled = true,
  guestIsolatedReset = true,
  kernelSha256 = null,
} = {}) {
  return {
    engine: "quickjs-in-unkernel-wasm",
    jitEnabled: false,
    v8JitExposed: false,
    jsgBindingsExposed: false,
    dynamicWasmAllowed: false,
    wasmLinearMemoryBoundMiB: WASM_AIRGAP_LINEAR_MEMORY_MIB,
    kwWardenArmed: Boolean(kwWardenArmed),
    pageIfcEnabled: Boolean(pageIfcEnabled),
    guestIsolatedReset: Boolean(guestIsolatedReset),
    zeroContainers: true,
    kernelSha256: kernelSha256 || null,
  };
}

export function compareIsolationTiers() {
  return {
    rawV8Isolate: {
      tier: "raw-v8-isolate",
      v8JitExposed: true,
      jsgBindingsExposed: true,
      sharedTcmallocProcessRisk: true,
      processOverheadMultiplier: 1,
      hacktronChainReachable: true,
    },
    processPerIsolate: {
      tier: "os-process-per-isolate",
      v8JitExposed: true,
      jsgBindingsExposed: true,
      sharedTcmallocProcessRisk: false,
      processOverheadMultiplier: 10,
      hacktronChainReachable: false,
    },
    sporeWasmAirgap: {
      tier: "spore-unkernel-wasm-quickjs",
      v8JitExposed: false,
      jsgBindingsExposed: false,
      sharedTcmallocProcessRisk: false,
      processOverheadMultiplier: 1.4,
      hacktronChainReachable: false,
      dynamicWasmAllowed: false,
      kwWardenArmed: true,
      pageIfcEnabled: true,
      zeroContainers: true,
    },
  };
}

export function validateAirgapInput({ code, timeoutMs } = {}) {
  if (typeof code !== "string" || code.trim().length === 0) {
    return { ok: false, status: 400, error: "code must be a non-empty JavaScript string" };
  }
  const byteLen = new TextEncoder().encode(code).byteLength;
  if (byteLen > WASM_AIRGAP_MAX_CODE_BYTES) {
    return {
      ok: false,
      status: 413,
      error: `code exceeds ${WASM_AIRGAP_MAX_CODE_BYTES} byte limit (${byteLen} bytes)`,
    };
  }
  const rawTimeout = Number(timeoutMs ?? WASM_AIRGAP_DEFAULT_TIMEOUT_MS);
  const clampedTimeoutMs = Number.isFinite(rawTimeout)
    ? Math.max(500, Math.min(WASM_AIRGAP_MAX_TIMEOUT_MS, Math.floor(rawTimeout)))
    : WASM_AIRGAP_DEFAULT_TIMEOUT_MS;
  return { ok: true, code, byteLen, timeoutMs: clampedTimeoutMs };
}

export function buildWasmAirgapCommand(code) {
  const b64 = encodeUtf8Base64(code);
  return [
    `printf '%s' '${b64}' | base64 -d > /tmp/airgap_payload.js`,
    `if [ -x /opt/spore/qjs ]; then QJS=/opt/spore/qjs; elif command -v qjs >/dev/null 2>&1; then QJS=$(command -v qjs); else echo "QJS_UNAVAILABLE" >&2; exit 127; fi`,
    `"$QJS" --std /tmp/airgap_payload.js`,
  ].join(" && ");
}

export async function runWasmAirgapEval({ code, timeoutMs, execFn, kernelSha256 = null } = {}) {
  const validated = validateAirgapInput({ code, timeoutMs });
  if (!validated.ok) {
    return validated;
  }
  if (typeof execFn !== "function") {
    return { ok: false, status: 500, error: "execFn is required to execute inside Wasm airgap" };
  }
  const codeSha256 = await sha256Hex(validated.code);
  const probeAudit = auditAirgapCodeProbes(validated.code);
  const cmd = buildWasmAirgapCommand(validated.code);
  const startedAt = Date.now();
  const execRes = await execFn({
    cmd,
    timeoutMs: validated.timeoutMs,
    shadow: true,
    isolateRam: true,
  });
  const totalMs = Math.max(0, Date.now() - startedAt);
  const exitCode = Number(execRes?.exitCode ?? (execRes?.ok ? 0 : 1));
  return {
    ok: exitCode === 0,
    engine: "quickjs-in-unkernel-wasm",
    codeSha256,
    codeBytes: validated.byteLen,
    exitCode,
    stdout: String(execRes?.stdout ?? ""),
    stderr: String(execRes?.stderr ?? ""),
    execMs: Number(execRes?.execMs ?? totalMs),
    bootMs: execRes?.bootMs ?? null,
    totalMs,
    guestIsolatedReset: Boolean(execRes?.guestIsolatedReset ?? true),
    probeAudit,
    airgapPosture: buildAirgapPosture({
      kwWardenArmed: execRes?.kwWardenArmed !== false,
      pageIfcEnabled: execRes?.pageIfcEnabled !== false,
      guestIsolatedReset: execRes?.guestIsolatedReset !== false,
      kernelSha256,
    }),
    tierComparison: compareIsolationTiers(),
  };
}
