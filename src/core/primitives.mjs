const TEXT_ENCODER = new TextEncoder();

export function bytesToHex(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export async function sha256Hex(input) {
  const bytes =
    typeof input === "string"
      ? TEXT_ENCODER.encode(input)
      : input instanceof Uint8Array
        ? input
        : input instanceof ArrayBuffer
          ? new Uint8Array(input)
          : ArrayBuffer.isView(input)
            ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
            : TEXT_ENCODER.encode(String(input ?? ""));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return bytesToHex(new Uint8Array(digest));
}

export function canonicalizeJsonValue(value, opts = {}) {
  const { strictNumbers = false, omitUndefined = true } = opts;
  if (value === null || value === undefined) {
    return null;
  }
  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : canonicalizeJsonValue(item, opts)));
  }
  if (value instanceof Uint8Array) {
    return bytesToHex(value);
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (typeof value === "number") {
    if (strictNumbers && !Number.isFinite(value)) {
      throw new Error("non-finite number in canonical payload");
    }
    return value;
  }
  if (typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      const next = value[key];
      if (omitUndefined && next === undefined) {
        continue;
      }
      out[key] = canonicalizeJsonValue(next, opts);
    }
    return out;
  }
  return value;
}

export function canonicalJsonString(value, opts = {}) {
  return JSON.stringify(canonicalizeJsonValue(value, opts));
}

export function sanitizeBoxName(raw) {
  const trimmed = String(raw ?? "").trim();
  return trimmed || "default";
}

export function normalizeBoxKey(raw) {
  return String(raw ?? "").trim().toLowerCase().slice(0, 64);
}

export function sanitizeRegistryBoxName(raw) {
  const cleaned = String(raw || "")
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9._-]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, 48);
  return cleaned || "";
}

export function normalizeWorkspacePath(raw, opts = {}) {
  const { allowRoot = true, leadingSlash = true, rejectEncodedTraversal = false } = opts;
  const input = String(raw ?? "");
  if (input.includes("\0")) {
    throw new RangeError("NUL byte in path is not allowed");
  }
  const normalized = input.replaceAll("\\", "/");
  const segments = [];
  for (const part of normalized.split("/")) {
    if (!part || part === ".") {
      continue;
    }
    if (part === ".." || (rejectEncodedTraversal && part.toLowerCase() === "%2e%2e")) {
      throw new RangeError("Path traversal is not allowed");
    }
    segments.push(part);
  }
  if (segments.length === 0) {
    if (!allowRoot) {
      throw new RangeError("Empty path is not allowed");
    }
    return leadingSlash ? "/" : "";
  }
  const joined = segments.join("/");
  return leadingSlash ? `/${joined}` : joined;
}
