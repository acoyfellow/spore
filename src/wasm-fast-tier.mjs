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

export async function runWasmWithHostIO(bytes, { files = new Map() } = {}) {
  if (!isWasmBinary(bytes)) {
    throw new Error('Invalid WebAssembly binary header');
  }
  const t0 = performance.now();
  const mod = await WebAssembly.compile(bytes);
  const imports = WebAssembly.Module.imports(mod);
  if (imports.length === 0) {
    return runPureWasmLeaf(bytes);
  }
  // Only allow safe read-only host.* imports
  const allowed = new Set(['host_stat_size', 'host_read_file']);
  if (imports.some((imp) => imp.module !== 'host' || !allowed.has(imp.name))) {
    return { supported: false, reason: 'unsupported_imports' };
  }
  let mem = null;
  const readStr = (ptr, len) => new TextDecoder().decode(new Uint8Array(mem.buffer, ptr, len));
  const inst = await WebAssembly.instantiate(mod, {
    host: {
      host_stat_size(ptr, len) {
        const key = readStr(ptr, len);
        const data = files.get(key);
        return data ? data.byteLength : -2;
      },
      host_read_file(ptr, len, dstPtr, dstLen) {
        const key = readStr(ptr, len);
        const data = files.get(key);
        if (!data) return -2;
        const n = Math.min(data.byteLength, dstLen);
        new Uint8Array(mem.buffer, dstPtr, n).set(data.subarray(0, n));
        return n;
      },
    },
  });
  mem = inst.exports.memory || null;
  const fn =
    typeof inst.exports.main === 'function'
      ? inst.exports.main
      : typeof inst.exports._start === 'function'
        ? inst.exports._start
        : Object.values(inst.exports).find((v) => typeof v === 'function');
  if (typeof fn !== 'function') {
    throw new Error('No exported function found in Wasm module');
  }
  const result = fn();
  const execMs = Number((performance.now() - t0).toFixed(3));
  return { supported: true, ok: true, stdout: result === undefined ? '' : String(result), execMs };
}
