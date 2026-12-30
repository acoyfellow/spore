import bloodWardenWasm from "./blood_warden_wasm.wasm";

let cachedInstance = null;

function getWardenInstance() {
  if (!cachedInstance) {
    cachedInstance = new WebAssembly.Instance(bloodWardenWasm, {});
  }
  return cachedInstance;
}

export function shadowCheckWardenPath(pathStr) {
  let trapped = false;
  try {
    const inst = getWardenInstance();
    const { memory, blood_alloc, blood_free, warden_check_path } = inst.exports;
    if (typeof warden_check_path !== "function" || typeof blood_alloc !== "function" || typeof blood_free !== "function" || !memory) {
      return { ok: false, code: -1 };
    }
    const bytes = new TextEncoder().encode(String(pathStr ?? ""));
    const ptr = blood_alloc(bytes.length || 1, 1);
    try {
      new Uint8Array(memory.buffer, ptr, bytes.length).set(bytes);
      const code = warden_check_path(ptr, bytes.length);
      return { ok: code === 0, code };
    } catch (err) {
      trapped = true;
      cachedInstance = null;
      throw err;
    } finally {
      if (!trapped) {
        try {
          blood_free(ptr, bytes.length || 1, 1);
        } catch {
          cachedInstance = null;
        }
      }
    }
  } catch {
    cachedInstance = null;
    return { ok: false, code: -1 };
  }
}

function readVarUint32(bytes, state) {
  let result = 0;
  let shift = 0;
  while (state.offset < bytes.length) {
    const byte = bytes[state.offset++];
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return result >>> 0;
    }
    shift += 7;
    if (shift > 35) {
      throw new Error("Invalid LEB128 varuint32");
    }
  }
  throw new Error("Unexpected EOF in LEB128");
}

function readWasmString(bytes, state) {
  const len = readVarUint32(bytes, state);
  if (state.offset + len > bytes.length) {
    throw new Error("Unexpected EOF in Wasm string");
  }
  const str = new TextDecoder().decode(bytes.subarray(state.offset, state.offset + len));
  state.offset += len;
  return str;
}

export function scanWasmImports(rawBytes) {
  const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
  if (bytes.length < 8 || bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) {
    throw new Error("Invalid Wasm magic header");
  }
  const state = { offset: 8 };
  const imports = [];
  while (state.offset < bytes.length) {
    const sectionId = bytes[state.offset++];
    const sectionLen = readVarUint32(bytes, state);
    const sectionEnd = state.offset + sectionLen;
    if (sectionEnd > bytes.length) {
      throw new Error("Truncated Wasm section");
    }
    if (sectionId === 2) {
      const count = readVarUint32(bytes, state);
      for (let i = 0; i < count; i++) {
        const mod = readWasmString(bytes, state);
        const name = readWasmString(bytes, state);
        const kind = bytes[state.offset++];
        if (kind === 0) {
          readVarUint32(bytes, state);
        } else if (kind === 1) {
          state.offset += 1;
          const flags = readVarUint32(bytes, state);
          readVarUint32(bytes, state);
          if (flags & 1) {
            readVarUint32(bytes, state);
          }
        } else if (kind === 2) {
          const flags = readVarUint32(bytes, state);
          readVarUint32(bytes, state);
          if (flags & 1) {
            readVarUint32(bytes, state);
          }
        } else if (kind === 3) {
          state.offset += 2;
        }
        imports.push(`${mod}.${name}`);
      }
      return imports.sort((a, b) => a.localeCompare(b));
    }
    state.offset = sectionEnd;
  }
  return imports;
}

function collectMatches(text, regex) {
  const out = new Set();
  for (const m of String(text || "").matchAll(regex)) {
    const inner = String(m[1] || "");
    for (const part of inner.split(",")) {
      const clean = part.trim();
      if (clean) {
        out.add(clean);
      }
    }
  }
  return Array.from(out).sort((a, b) => a.localeCompare(b));
}

export function extractBloodPermissions({ source = "", manifest = "", wasmBytes = null } = {}) {
  const src = String(source || "");
  const man = String(manifest || "");
  const needs = collectMatches(src, /\bneeds\s*\{([^}]*)\}/g);
  const fails = collectMatches(src, /\bfails\s*\{([^}]*)\}/g);
  const ffiSymbols = collectMatches(man, /symbols\s*:\s*\[([^\]]*)\]/g)
    .map((s) => s.replace(/^["']|["']$/g, "").trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
  const usesUnsafe = /\bstd\.Unsafe\b/.test(src) || /\bstd\.Unsafe\b/.test(man);
  const wasmImports = wasmBytes ? scanWasmImports(wasmBytes) : [];
  return { needs, fails, ffiSymbols, usesUnsafe, wasmImports };
}

export function diffBloodPermissions(before, after) {
  const added = (a, b) => {
    const prev = new Set(a || []);
    return (b || []).filter((x) => !prev.has(x));
  };
  const addedNeeds = added(before?.needs, after?.needs);
  const addedFfiSymbols = added(before?.ffiSymbols, after?.ffiSymbols);
  const addedWasmImports = added(before?.wasmImports, after?.wasmImports);
  const addedUnsafe = Boolean(!before?.usesUnsafe && after?.usesUnsafe);
  const reasons = [];
  if (addedNeeds.length > 0) {reasons.push(`+needs ${addedNeeds.join(", ")}`);}
  if (addedFfiSymbols.length > 0) {reasons.push(`+ffi ${addedFfiSymbols.join(", ")}`);}
  if (addedWasmImports.length > 0) {reasons.push(`+wasm_imports ${addedWasmImports.join(", ")}`);}
  if (addedUnsafe) {reasons.push("+std.Unsafe");}
  const autoApprove = reasons.length === 0;
  return {
    autoApprove,
    addedNeeds,
    addedFfiSymbols,
    addedWasmImports,
    addedUnsafe,
    summary: autoApprove ? "auto-approve: 0 new permissions" : `review required: ${reasons.join("; ")}`,
  };
}
