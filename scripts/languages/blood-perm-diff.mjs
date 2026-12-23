import { createHash } from "node:crypto";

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
  return Array.from(out).sort();
}

export function extractBloodPermissions({ source = "", manifest = "", wasmBytes = null } = {}) {
  const src = String(source || "");
  const man = String(manifest || "");
  const needs = collectMatches(src, /\bneeds\s*\{([^}]*)\}/g);
  const fails = collectMatches(src, /\bfails\s*\{([^}]*)\}/g);
  const ffiSymbols = collectMatches(man, /symbols\s*:\s*\[([^\]]*)\]/g).map((s) =>
    s.replace(/^["']|["']$/g, "").trim(),
  ).filter(Boolean).sort();
  const usesUnsafe = /\bstd\.Unsafe\b/.test(src) || /\bstd\.Unsafe\b/.test(man);
  let wasmImports = [];
  if (wasmBytes) {
    const mod = new WebAssembly.Module(wasmBytes);
    wasmImports = WebAssembly.Module.imports(mod)
      .map((imp) => `${imp.module}.${imp.name}`)
      .sort();
  }
  return { needs, fails, ffiSymbols, usesUnsafe, wasmImports };
}

function addedItems(beforeList, afterList) {
  const prev = new Set(beforeList || []);
  return (afterList || []).filter((x) => !prev.has(x));
}

export function diffBloodPermissions(before, after) {
  const addedNeeds = addedItems(before?.needs, after?.needs);
  const addedFfiSymbols = addedItems(before?.ffiSymbols, after?.ffiSymbols);
  const addedWasmImports = addedItems(before?.wasmImports, after?.wasmImports);
  const addedUnsafe = Boolean(!before?.usesUnsafe && after?.usesUnsafe);
  const reasons = [];
  if (addedNeeds.length > 0) {
    reasons.push(`+needs ${addedNeeds.join(", ")}`);
  }
  if (addedFfiSymbols.length > 0) {
    reasons.push(`+ffi ${addedFfiSymbols.join(", ")}`);
  }
  if (addedWasmImports.length > 0) {
    reasons.push(`+wasm_imports ${addedWasmImports.join(", ")}`);
  }
  if (addedUnsafe) {
    reasons.push("+std.Unsafe");
  }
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

function sha256Hex(data) {
  return createHash("sha256").update(data).digest("hex");
}

function invokePureWasm(wasmBytes, exportName, { inputBytes = null, args = [] } = {}) {
  const mod = new WebAssembly.Module(wasmBytes);
  const imports = WebAssembly.Module.imports(mod);
  if (imports.length > 0) {
    throw new Error(`Refusing impure Wasm module with ${imports.length} host imports`);
  }
  const inst = new WebAssembly.Instance(mod, {});
  const fn = inst.exports[exportName];
  if (typeof fn !== "function") {
    throw new Error(`Missing Wasm export: ${exportName}`);
  }
  if (inputBytes !== null) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new TextEncoder().encode(String(inputBytes));
    const alloc = inst.exports.blood_alloc;
    const free = inst.exports.blood_free;
    const mem = inst.exports.memory;
    if (typeof alloc !== "function" || typeof free !== "function" || !mem) {
      throw new Error("Missing blood_alloc/blood_free/memory exports");
    }
    const ptr = alloc(bytes.length || 1, 1);
    try {
      new Uint8Array(mem.buffer, ptr, bytes.length).set(bytes);
      const output = fn(ptr, bytes.length, ...args);
      return { output: String(output), inputHex: Buffer.from(bytes).toString("hex") };
    } finally {
      free(ptr, bytes.length || 1, 1);
    }
  }
  const output = fn(...args);
  return { output: String(output), inputHex: "" };
}

export function createWasmDecisionReceipt({ wasmBytes, exportName, inputBytes = null, args = [] }) {
  const wasmSha256 = sha256Hex(wasmBytes);
  const { output, inputHex } = invokePureWasm(wasmBytes, exportName, { inputBytes, args });
  const serializedArgs = args.map((a) => String(a));
  const payload = JSON.stringify({ wasmSha256, exportName, inputHex, args: serializedArgs, output });
  return {
    version: 1,
    wasmSha256,
    exportName,
    inputHex,
    args: serializedArgs,
    output,
    receiptSha256: sha256Hex(payload),
  };
}

export function verifyWasmDecisionReceipt(receipt, wasmBytes) {
  const wasmSha256 = sha256Hex(wasmBytes);
  if (wasmSha256 !== receipt.wasmSha256) {
    return { ok: false, reason: "wasm_hash_mismatch" };
  }
  const inputBytes = receipt.inputHex ? Uint8Array.from(Buffer.from(receipt.inputHex, "hex")) : null;
  const parsedArgs = (receipt.args || []).map((a) => (/^-?\d+$/.test(a) ? BigInt(a) : a));
  const replay = invokePureWasm(wasmBytes, receipt.exportName, {
    inputBytes,
    args: parsedArgs,
  });
  const payload = JSON.stringify({
    wasmSha256,
    exportName: receipt.exportName,
    inputHex: replay.inputHex,
    args: receipt.args || [],
    output: replay.output,
  });
  const expectedSha = sha256Hex(payload);
  if (replay.output !== receipt.output || expectedSha !== receipt.receiptSha256) {
    return { ok: false, reason: "decision_mismatch", expected: receipt.output, actual: replay.output };
  }
  return { ok: true, wasmSha256, output: replay.output, receiptSha256: expectedSha };
}
