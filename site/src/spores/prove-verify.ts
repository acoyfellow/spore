export const SCHEMA_VERSION = "prove.receipt.v1";
export const MAX_COSM_CARD_BYTES = 220;
export const MAX_FUTURE_SKEW_MS = 60_000;

export interface ProveReceiptSignature {
  readonly alg: string;
  readonly keyId?: string;
  readonly payloadSha256?: string;
  readonly sig: string;
}

export interface ProveReceiptControls {
  readonly blinded: boolean;
  readonly planted: number;
  readonly caught: number;
  readonly ids?: ReadonlyArray<string>;
}

export interface ProveReceipt {
  readonly schema: string;
  readonly id: string;
  readonly issuedAt: string;
  readonly expiresAt?: string;
  readonly issuer?: string;
  readonly subject: Record<string, unknown>;
  readonly verdict: string;
  readonly controls: ProveReceiptControls;
  readonly limitations: ReadonlyArray<string>;
  readonly cosmCard: string;
  readonly signature: ProveReceiptSignature;
  readonly challenges?: ReadonlyArray<{ id?: string; status?: string; reason?: string }>;
}

export interface ProveReceiptRecord {
  readonly receipt?: ProveReceipt | null;
  readonly publicKey?: string;
  readonly receiptId?: string;
  readonly receiptUrl?: string;
  readonly attachedAt?: string;
}

export interface VerifyReceiptResult {
  readonly ok: boolean;
  readonly code: string;
  readonly reason?: string;
  readonly receiptId?: string;
  readonly payloadSha256?: string;
  readonly issuedAt?: string;
  readonly cosmCardBytes?: number;
  readonly controls?: { readonly blinded: boolean; readonly planted: number; readonly caught: number };
  readonly verifyMs: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const ED25519_SPKI_PREFIX = new Uint8Array([0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00]);

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("WebCrypto crypto.subtle is not available");
  }
  return subtle;
}

function nowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  if (typeof hex !== "string" || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
    throw new Error("Invalid hex string");
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, "");
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function base64UrlToBytes(b64url: string): Uint8Array {
  if (typeof b64url !== "string" || !/^[A-Za-z0-9_-]+$/.test(b64url)) {
    throw new Error("Invalid base64url string");
  }
  const padLen = (4 - (b64url.length % 4)) % 4;
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(padLen);
  return base64ToBytes(b64);
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function fromPem(pem: string): Uint8Array {
  const body = pem
    .replace(/-----BEGIN [A-Z0-9 ]+-----/g, "")
    .replace(/-----END [A-Z0-9 ]+-----/g, "")
    .replace(/\s+/g, "");
  return base64ToBytes(body);
}

export function canonicalize(value: unknown): string {
  if (value === null) {
    return "null";
  }
  const t = typeof value;
  if (t === "boolean") {
    return value ? "true" : "false";
  }
  if (t === "number") {
    if (!Number.isFinite(value)) {
      throw new Error("Non-finite numbers are forbidden in canonical JSON");
    }
    return JSON.stringify(value);
  }
  if (t === "string") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    let out = "[";
    for (let i = 0; i < value.length; i++) {
      if (i > 0) {
        out += ",";
      }
      const item = value[i];
      out += item === undefined ? "null" : canonicalize(item);
    }
    return out + "]";
  }
  if (t === "object") {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    let out = "{";
    for (let i = 0; i < keys.length; i++) {
      if (i > 0) {
        out += ",";
      }
      out += JSON.stringify(keys[i]) + ":" + canonicalize(obj[keys[i]]);
    }
    return out + "}";
  }
  throw new Error(`Unsupported value type in canonical JSON: ${t}`);
}

export function canonicalReceiptPayload(receipt: Record<string, unknown>): string {
  const payload: Record<string, unknown> = {};
  for (const key of Object.keys(receipt)) {
    if (key === "signature" || key === "challenges") {
      continue;
    }
    payload[key] = receipt[key];
  }
  return canonicalize(payload);
}

export async function sha256(input: string | Uint8Array): Promise<Uint8Array> {
  const bytes = typeof input === "string" ? encoder.encode(input) : input;
  const buf = await getSubtle().digest("SHA-256", bytes as BufferSource);
  return new Uint8Array(buf);
}

export async function importPublicKey(keyInput: string | Uint8Array | CryptoKey): Promise<CryptoKey> {
  if (!keyInput) {
    throw new Error("Missing public key");
  }
  if (typeof CryptoKey !== "undefined" && keyInput instanceof CryptoKey) {
    return keyInput;
  }
  let spkiBytes: Uint8Array;
  if (typeof keyInput === "string") {
    const trimmed = keyInput.trim();
    if (trimmed.includes("BEGIN PUBLIC KEY")) {
      spkiBytes = fromPem(trimmed);
    } else if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
      spkiBytes = concatBytes(ED25519_SPKI_PREFIX, hexToBytes(trimmed));
    } else {
      const raw = base64UrlToBytes(trimmed);
      spkiBytes = raw.length === 32 ? concatBytes(ED25519_SPKI_PREFIX, raw) : raw;
    }
  } else if (keyInput instanceof Uint8Array) {
    spkiBytes = keyInput.length === 32 ? concatBytes(ED25519_SPKI_PREFIX, keyInput) : keyInput;
  } else {
    throw new Error("Unsupported public key format");
  }
  return getSubtle().importKey("spki", spkiBytes as BufferSource, { name: "Ed25519" }, true, ["verify"]);
}

export function decodeReceiptHeader(value: string | Record<string, unknown>): Record<string, unknown> {
  if (!value) {
    throw new Error("Empty receipt value");
  }
  if (typeof value === "object") {
    return value;
  }
  const trimmed = String(value).trim();
  if (trimmed.startsWith("{")) {
    return JSON.parse(trimmed) as Record<string, unknown>;
  }
  const bytes = base64UrlToBytes(trimmed);
  return JSON.parse(decoder.decode(bytes)) as Record<string, unknown>;
}

export async function verifyReceipt(
  receiptInput: string | Record<string, unknown>,
  options: {
    publicKey?: string | Uint8Array | CryptoKey;
    publicKeyPem?: string;
    now?: number;
    maxAgeSecs?: number;
    rejectChallenged?: boolean;
    externalChallenges?: ReadonlyArray<{ id?: string; status?: string }>;
  } = {}
): Promise<VerifyReceiptResult> {
  const t0 = nowMs();
  const fail = (code: string, reason: string): VerifyReceiptResult => ({
    ok: false,
    code,
    reason,
    verifyMs: Number((nowMs() - t0).toFixed(3)),
  });

  let receipt: Record<string, unknown>;
  try {
    receipt = typeof receiptInput === "string" ? decodeReceiptHeader(receiptInput) : receiptInput;
  } catch (err) {
    return fail("MALFORMED_RECEIPT", `Failed to parse receipt: ${(err as Error).message}`);
  }

  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) {
    return fail("MALFORMED_RECEIPT", "Receipt must be a JSON object");
  }
  if (receipt.schema !== SCHEMA_VERSION) {
    return fail("UNSUPPORTED_SCHEMA", `Expected schema "${SCHEMA_VERSION}", got "${String(receipt.schema)}"`);
  }
  if (typeof receipt.id !== "string" || receipt.id.trim().length === 0) {
    return fail("MALFORMED_RECEIPT", "Receipt id must be a non-empty string");
  }
  const issuedAtMs = typeof receipt.issuedAt === "string" ? Date.parse(receipt.issuedAt) : NaN;
  if (!Number.isFinite(issuedAtMs)) {
    return fail("MALFORMED_RECEIPT", "Receipt issuedAt must be a valid ISO-8601 timestamp");
  }
  if (!receipt.subject || typeof receipt.subject !== "object" || Array.isArray(receipt.subject)) {
    return fail("MALFORMED_RECEIPT", "Receipt subject must be an object");
  }

  const sigObj = receipt.signature as Record<string, unknown> | undefined;
  if (!sigObj || typeof sigObj !== "object" || sigObj.alg !== "Ed25519" || typeof sigObj.sig !== "string") {
    return fail("BAD_SIG", "Missing or malformed Ed25519 signature block");
  }

  let publicKey: CryptoKey;
  try {
    const keyInput = options.publicKey ?? options.publicKeyPem;
    if (!keyInput) {
      throw new Error("Missing public key");
    }
    publicKey = await importPublicKey(keyInput);
  } catch (err) {
    return fail("BAD_SIG", `Invalid verifier public key: ${(err as Error).message}`);
  }

  let digest: Uint8Array;
  let digestHex: string;
  try {
    const canonical = canonicalReceiptPayload(receipt);
    digest = await sha256(canonical);
    digestHex = bytesToHex(digest);
  } catch (err) {
    return fail("MALFORMED_RECEIPT", `Canonicalization failed: ${(err as Error).message}`);
  }

  if (sigObj.payloadSha256 && sigObj.payloadSha256 !== digestHex) {
    return fail("BAD_SIG", "Canonical payload SHA-256 digest mismatch");
  }

  let sigBytes: Uint8Array;
  try {
    sigBytes = base64UrlToBytes(sigObj.sig);
  } catch {
    return fail("BAD_SIG", "Signature is not valid base64url");
  }
  if (sigBytes.length !== 64) {
    return fail("BAD_SIG", `Ed25519 signature must be 64 bytes, got ${sigBytes.length}`);
  }

  let sigValid: boolean;
  try {
    sigValid = await getSubtle().verify({ name: "Ed25519" }, publicKey, sigBytes as BufferSource, digest as BufferSource);
  } catch {
    sigValid = false;
  }
  if (!sigValid) {
    return fail("BAD_SIG", "Ed25519 signature verification failed");
  }

  if (receipt.verdict !== "PASS") {
    return fail("VERDICT_FAIL", `Receipt verdict is "${String(receipt.verdict)}", expected "PASS"`);
  }

  const limitations = receipt.limitations;
  if (
    !Array.isArray(limitations) ||
    limitations.length === 0 ||
    !limitations.every((item) => typeof item === "string" && item.trim().length > 0 && item.length <= 280)
  ) {
    return fail("MISSING_LIMITATIONS", "Receipt must include at least one non-empty limitation string (<= 280 chars)");
  }

  if (typeof receipt.cosmCard !== "string" || !receipt.cosmCard.startsWith("COSM/2")) {
    return fail("INVALID_COSM_CARD", 'Receipt cosmCard must be a string starting with "COSM/2"');
  }
  const cosmBytes = encoder.encode(receipt.cosmCard).length;
  if (cosmBytes > MAX_COSM_CARD_BYTES) {
    return fail("INVALID_COSM_CARD", `Receipt cosmCard is ${cosmBytes} bytes, exceeding ${MAX_COSM_CARD_BYTES} B limit`);
  }

  const controls = receipt.controls as Record<string, unknown> | undefined;
  if (
    !controls ||
    typeof controls !== "object" ||
    controls.blinded !== true ||
    typeof controls.planted !== "number" ||
    typeof controls.caught !== "number" ||
    !Number.isInteger(controls.planted) ||
    !Number.isInteger(controls.caught) ||
    controls.planted < 1 ||
    controls.caught < controls.planted
  ) {
    return fail("WEAK_CHECK", "Blinded control invariant violated");
  }

  const now = typeof options.now === "number" ? options.now : Date.now();
  if (issuedAtMs - now > MAX_FUTURE_SKEW_MS) {
    return fail("EXPIRED", "Receipt issuedAt is too far in the future");
  }
  if (receipt.expiresAt !== undefined) {
    const expiresAtMs = typeof receipt.expiresAt === "string" ? Date.parse(receipt.expiresAt) : NaN;
    if (!Number.isFinite(expiresAtMs)) {
      return fail("MALFORMED_RECEIPT", "Receipt expiresAt must be a valid ISO-8601 timestamp");
    }
    if (now > expiresAtMs) {
      return fail("EXPIRED", `Receipt expired at ${String(receipt.expiresAt)}`);
    }
  }
  if (typeof options.maxAgeSecs === "number" && options.maxAgeSecs >= 0) {
    const ageSecs = (now - issuedAtMs) / 1000;
    if (ageSecs > options.maxAgeSecs) {
      return fail("EXPIRED", `Receipt age ${ageSecs.toFixed(1)}s exceeds maxAgeSecs ${options.maxAgeSecs}s`);
    }
  }

  const rejectChallenged = options.rejectChallenged !== false;
  if (rejectChallenged) {
    const inlineChallenges = Array.isArray(receipt.challenges) ? receipt.challenges : [];
    const extChallenges = Array.isArray(options.externalChallenges) ? options.externalChallenges : [];
    const allChallenges = [...inlineChallenges, ...extChallenges] as Array<{ id?: string; status?: string }>;
    const active = allChallenges.find((c) => !c || c.status !== "dismissed");
    if (active) {
      return fail("CHALLENGED", `Receipt has unresolved challenge ${active?.id || "unknown"}`);
    }
  }

  return {
    ok: true,
    code: "PASS",
    receiptId: receipt.id,
    payloadSha256: digestHex,
    issuedAt: String(receipt.issuedAt),
    cosmCardBytes: cosmBytes,
    controls: {
      blinded: controls.blinded,
      planted: controls.planted,
      caught: controls.caught,
    },
    verifyMs: Number((nowMs() - t0).toFixed(3)),
  };
}
