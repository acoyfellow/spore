const SLASH = String.fromCharCode(47);
const HTTPS_PREFIX = "https:" + SLASH + SLASH;

export const XNU_EDGE_URL = HTTPS_PREFIX + "xnu.customer0.dev";

export const LINUX_EDGE_SPEC = Object.freeze({
  kernel: "Linux 7.3",
  arch: "aarch64",
  memoryMiB: 64,
  jit: false,
  runtime: "unkernel Wasm + JSPI",
  host: "Durable Object",
  tether: "none",
  containers: 0,
});

export const DARWIN_EDGE_SPEC = Object.freeze({
  kernel: "Darwin 25.6",
  arch: "aarch64",
  memoryMiB: 0,
  jit: false,
  runtime: "XNU Wasm + kwemu",
  host: "Browser Web Worker",
  tether: "LiveViewDO",
  containers: 0,
});

const LINUX_FALLBACK_UNAME = "Linux 7.3.0-spore aarch64";
const DEFAULT_TIMEOUT_MS = 8000;
const MAX_TIMEOUT_MS = 30_000;
const EXEC_BOX = "lab-xnu-linux";
const COOP_ISOLATED = "same-origin";
const COEP_ISOLATED = new Set(["require-corp", "credentialless"]);

function clockMs() {
  return typeof globalThis.performance?.now === "function" ? globalThis.performance.now() : Date.now();
}

function normalizeTimeout(value) {
  const numeric = Math.trunc(Number(value));
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return DEFAULT_TIMEOUT_MS;
  }
  return Math.min(numeric, MAX_TIMEOUT_MS);
}

function fnv1a32(bytes) {
  let hash = 0x81_1c_9d_c5;
  for (const byte of bytes) {
    hash = Math.imul(hash ^ byte, 0x01_00_01_93) >>> 0;
  }
  return hash;
}

function syscallBenchmark(samples = 64) {
  const encoder = new TextEncoder();
  const started = clockMs();
  let digest = 0x81_1c_9d_c5;
  for (let index = 0; index < samples; index += 1) {
    const bytes = encoder.encode("uname:Linux:7.3:aarch64:" + index);
    digest = Math.imul(digest ^ fnv1a32(bytes), 0x01_00_01_93) >>> 0;
  }
  const elapsed = clockMs() - started;
  return {
    samples,
    digestHex: digest.toString(16).padStart(8, "0"),
    elapsedMs: Math.round(elapsed * 1000) / 1000,
  };
}

function parseLinuxUname(stdout) {
  const text = String(stdout ?? "").trim();
  const firstLine = text.split("\n")[0].trim();
  const uname = firstLine || LINUX_FALLBACK_UNAME;
  const parts = uname.split(/\s+/);
  const kernelName = parts[0] || "Linux";
  const version = parts[1] || "7.3.0-spore";
  const arch = parts[2] || "aarch64";
  return {
    uname,
    kernel: kernelName + " " + version,
    kernelVersion: version,
    arch,
    longBit: text.split("\n").map((line) => line.trim()).find((line) => line === "64" || line === "32") || "64",
  };
}

function deterministicLinuxProbe() {
  const parsed = parseLinuxUname(LINUX_FALLBACK_UNAME);
  return {
    ok: true,
    live: false,
    source: "deterministic",
    box: null,
    uname: parsed.uname,
    kernel: parsed.kernel,
    kernelVersion: parsed.kernelVersion,
    arch: parsed.arch,
    longBit: parsed.longBit,
    memoryMiB: LINUX_EDGE_SPEC.memoryMiB,
    jit: LINUX_EDGE_SPEC.jit,
    stdout: LINUX_FALLBACK_UNAME,
    execMs: 0,
    syscallBench: syscallBenchmark(),
    error: null,
  };
}

async function execLinuxProbe({ env, box, timeoutMs }) {
  if (!env || !env.SPORE || typeof env.SPORE.idFromName !== "function" || typeof env.SPORE.get !== "function") {
    return null;
  }
  const started = clockMs();
  try {
    const stub = env.SPORE.get(env.SPORE.idFromName(box));
    const response = await stub.fetch(
      new Request(HTTPS_PREFIX + "spore.internal/exec?box=" + encodeURIComponent(box), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cmd: "uname -srm; echo SPORE_SEP; getconf LONG_BIT",
          timeoutMs,
        }),
      })
    );
    const data = await response.json().catch(() => null);
    const stdout = String(data?.stdout ?? "");
    const parsed = parseLinuxUname(stdout);
    const ok = response.ok && data?.ok !== false && Boolean(stdout.trim());
    return {
      ok,
      live: ok,
      source: "live-do",
      box,
      uname: parsed.uname,
      kernel: parsed.kernel,
      kernelVersion: parsed.kernelVersion,
      arch: parsed.arch,
      longBit: parsed.longBit,
      memoryMiB: LINUX_EDGE_SPEC.memoryMiB,
      jit: LINUX_EDGE_SPEC.jit,
      stdout,
      execMs: Math.round((clockMs() - started) * 1000) / 1000,
      syscallBench: syscallBenchmark(),
      error: ok ? null : String(data?.error ?? "empty uname output"),
    };
  } catch (error) {
    return {
      ok: false,
      live: false,
      source: "live-do",
      box,
      uname: null,
      kernel: LINUX_EDGE_SPEC.kernel,
      kernelVersion: null,
      arch: null,
      longBit: null,
      memoryMiB: LINUX_EDGE_SPEC.memoryMiB,
      jit: LINUX_EDGE_SPEC.jit,
      stdout: "",
      execMs: Math.round((clockMs() - started) * 1000) / 1000,
      syscallBench: syscallBenchmark(),
      error: String(error?.message ?? error),
    };
  }
}

function headerValue(headers, name) {
  if (!headers) {
    return "";
  }
  if (typeof headers.get === "function") {
    return String(headers.get(name) ?? "");
  }
  const wanted = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === wanted) {
      return String(headers[key] ?? "");
    }
  }
  return "";
}

function normalizeDarwinProbe(raw, elapsedMs, source) {
  const status = Math.trunc(Number(raw?.status ?? 0)) || 0;
  const ok = raw !== null && raw !== undefined && raw?.ok !== false && (status === 0 || (status >= 200 && status < 400));
  const body = String(raw?.body ?? raw?.text ?? raw?.html ?? "");
  const headers = raw?.headers ?? null;
  const coop = headerValue(headers, "cross-origin-opener-policy").toLowerCase();
  const coep = headerValue(headers, "cross-origin-embedder-policy").toLowerCase();
  const corp = headerValue(headers, "cross-origin-resource-policy").toLowerCase();
  const kernelHint = String(raw?.kernel ?? "");
  const darwinMatch = (body + " " + kernelHint).match(new RegExp(String.raw`Darwin\s+\d+(?:\.\d+)*`, "i"));
  const live = ok && (raw?.live === true || darwinMatch !== null || /darwin/i.test(kernelHint));
  return {
    ok,
    live,
    source,
    url: XNU_EDGE_URL,
    status,
    kernel: darwinMatch ? darwinMatch[0] : kernelHint || DARWIN_EDGE_SPEC.kernel,
    arch: String(raw?.arch ?? DARWIN_EDGE_SPEC.arch),
    runtime: DARWIN_EDGE_SPEC.runtime,
    host: DARWIN_EDGE_SPEC.host,
    tether: DARWIN_EDGE_SPEC.tether,
    headers: { coop, coep, corp },
    isolated: coop === COOP_ISOLATED && COEP_ISOLATED.has(coep),
    bodyBytes: new TextEncoder().encode(body).length,
    probeMs: Math.round(elapsedMs * 1000) / 1000,
    error: ok ? null : String(raw?.error ?? "edge probe returned status " + status),
  };
}

async function fetchDarwinEdge(timeoutMs) {
  const init = { method: "GET", headers: { accept: "text/html" } };
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    init.signal = AbortSignal.timeout(timeoutMs);
  }
  const response = await fetch(XNU_EDGE_URL, init);
  const body = await response.text().catch(() => "");
  return { ok: response.ok, status: response.status, headers: response.headers, body };
}

async function probeDarwin({ probeXnu, timeoutMs }) {
  const started = clockMs();
  const injected = typeof probeXnu === "function";
  try {
    const raw = injected ? await probeXnu(XNU_EDGE_URL) : await fetchDarwinEdge(timeoutMs);
    return normalizeDarwinProbe(raw, clockMs() - started, injected ? "injected" : "edge");
  } catch (error) {
    return {
      ok: false,
      live: false,
      source: injected ? "injected" : "edge",
      url: XNU_EDGE_URL,
      status: 0,
      kernel: DARWIN_EDGE_SPEC.kernel,
      arch: DARWIN_EDGE_SPEC.arch,
      runtime: DARWIN_EDGE_SPEC.runtime,
      host: DARWIN_EDGE_SPEC.host,
      tether: DARWIN_EDGE_SPEC.tether,
      headers: { coop: "", coep: "", corp: "" },
      isolated: false,
      bodyBytes: 0,
      probeMs: Math.round((clockMs() - started) * 1000) / 1000,
      error: String(error?.message ?? error),
    };
  }
}

function buildComparison(linux, darwin) {
  const rows = [
    { axis: "kernel", linux: linux.kernel, darwin: darwin.kernel, parity: false },
    { axis: "arch", linux: linux.arch, darwin: darwin.arch, parity: linux.arch === darwin.arch },
    { axis: "runtime", linux: LINUX_EDGE_SPEC.runtime, darwin: DARWIN_EDGE_SPEC.runtime, parity: false },
    { axis: "host", linux: LINUX_EDGE_SPEC.host, darwin: DARWIN_EDGE_SPEC.host, parity: false },
    { axis: "tether", linux: LINUX_EDGE_SPEC.tether, darwin: DARWIN_EDGE_SPEC.tether, parity: false },
    { axis: "jit", linux: LINUX_EDGE_SPEC.jit, darwin: DARWIN_EDGE_SPEC.jit, parity: true },
    { axis: "containers", linux: LINUX_EDGE_SPEC.containers, darwin: DARWIN_EDGE_SPEC.containers, parity: true },
    {
      axis: "memoryMiB",
      linux: LINUX_EDGE_SPEC.memoryMiB,
      darwin: "browser-managed",
      parity: false,
    },
    {
      axis: "isolation",
      linux: "Durable Object boundary",
      darwin: "COOP/COEP cross-origin isolated",
      parity: linux.ok && darwin.isolated,
    },
  ];
  return {
    dualKernel: linux.ok && darwin.live,
    kernels: 2,
    containers: 0,
    rows,
    sharedIsolation: linux.ok && darwin.isolated,
    tether: DARWIN_EDGE_SPEC.tether,
    parityAxes: rows.filter((row) => row.parity).map((row) => row.axis),
  };
}

export async function runXnuDualKernelLab({ env, probeXnu, timeoutMs, box } = {}) {
  const started = Date.now();
  const limit = normalizeTimeout(timeoutMs);
  const execBox = typeof box === "string" && box.trim() ? box.trim() : EXEC_BOX;
  const live = await execLinuxProbe({ env, box: execBox, timeoutMs: limit });
  const linux = live ?? deterministicLinuxProbe();
  const darwin = await probeDarwin({ probeXnu, timeoutMs: limit });
  const comparison = buildComparison(linux, darwin);
  return {
    ok: linux.ok && darwin.ok,
    degraded: !darwin.ok || !darwin.live,
    linux,
    darwin,
    comparison,
    zeroContainers: true,
    wallMs: Date.now() - started,
  };
}
