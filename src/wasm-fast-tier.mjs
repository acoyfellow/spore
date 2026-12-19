// Zero-kernel Wasm fast-tier (Track B / Track D):
// Executes pure-leaf .wasm and .wasm.hex directly in V8 WebAssembly without booting Linux.

export function parseWasmHex(text) {
  const cleaned = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, ''))
    .join('')
    .replace(/\s+/g, '');
  if (!cleaned || cleaned.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(cleaned)) {
    throw new Error('Invalid .wasm.hex payload');
  }
  const out = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function isWasmBinary(bytes) {
  return (
    bytes instanceof Uint8Array &&
    bytes.byteLength >= 8 &&
    bytes[0] === 0x00 &&
    bytes[1] === 0x61 &&
    bytes[2] === 0x73 &&
    bytes[3] === 0x6d &&
    bytes[4] === 0x01 &&
    bytes[5] === 0x00 &&
    bytes[6] === 0x00 &&
    bytes[7] === 0x00
  );
}

export async function runPureWasmLeaf(bytes) {
  if (!isWasmBinary(bytes)) {
    throw new Error('Invalid WebAssembly binary header');
  }
  const t0 = performance.now();
  const mod = await WebAssembly.compile(bytes);
  // Fail-closed: only pure zero-import leaves run on the fast tier.
  if (WebAssembly.Module.imports(mod).length > 0) {
    return { supported: false, reason: 'has_imports' };
  }
  const inst = await WebAssembly.instantiate(mod, {});
  const exports = inst.exports || {};
  const fn =
    typeof exports.main === 'function'
      ? exports.main
      : typeof exports._start === 'function'
        ? exports._start
        : Object.values(exports).find((v) => typeof v === 'function');
  if (typeof fn !== 'function') {
    throw new Error('No exported function found in Wasm leaf');
  }
  const result = fn();
  const execMs = Number((performance.now() - t0).toFixed(3));
  const stdout = result === undefined ? '' : String(result);
  return { supported: true, ok: true, stdout, execMs };
}
