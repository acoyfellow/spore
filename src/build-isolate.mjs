const CPU_LIMIT_MS = 15_000;
const TIMEOUT_MS = 25_000;

export const decode = (value) => (typeof value === "string" ? value : new TextDecoder().decode(value));
export const toWasm = (bytes) => ({ wasm: bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer });

export async function runBuildTool({ loader, name, main, modules, input, compatibilityDate = "2026-11-01", timeoutMs = TIMEOUT_MS }) {
  const worker = loader.get(`spore-${name}-${crypto.randomUUID()}`, () => ({
    compatibilityDate,
    mainModule: "main.js",
    modules: { "main.js": main, ...modules },
    env: {},
    globalOutbound: null,
    limits: { cpuMs: CPU_LIMIT_MS },
  }));
  let timer;
  const expired = new Promise((_resolve, reject) => {timer = setTimeout(() => reject(new Error(`The ${name} step did not finish within ${timeoutMs} ms`)), timeoutMs);});
  try {
    const output = await Promise.race([worker.getEntrypoint().fetch("https://build.internal/", { method: "POST", body: JSON.stringify(input) }).then((response) => response.json()), expired]);
    if (output?.error) {throw new Error(output.error);}
    return output;
  } finally {
    clearTimeout(timer);
  }
}
