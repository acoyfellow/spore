import { canonicalJsonString, canonicalizeJsonValue, sha256Hex } from "./core/primitives.mjs";

const subtle = globalThis.crypto.subtle;
const CANONICAL_OPTS = Object.freeze({ strictNumbers: true, omitUndefined: true });
const canonicalValue = (value) => canonicalizeJsonValue(value, CANONICAL_OPTS);
const encoder = new TextEncoder();
const ED25519 = { name: "Ed25519" };

export const GENESIS_HASH = "0".repeat(64);
export const RECEIPT_VERSION = "kwtel-v2";

const SCHEMA_SQL = [
  `CREATE TABLE IF NOT EXISTS receipt_keys (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    public_jwk TEXT NOT NULL,
    private_jwk TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS receipt_chain (
    idx INTEGER PRIMARY KEY,
    entry_hash TEXT NOT NULL,
    receipt_json TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
];

function toHex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex) {
  if (typeof hex !== "string" || hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) {return null;}
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);}
  return out;
}

function toBytes(raw) {
  if (raw instanceof Uint8Array) {return raw;}
  if (raw instanceof ArrayBuffer) {return new Uint8Array(raw);}
  if (ArrayBuffer.isView(raw)) {return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);}
  if (typeof raw === "string") {return encoder.encode(raw);}
  return new Uint8Array(0);
}

function uint32Be(value) {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value >>> 0, false);
  return out;
}

function concatBytes(parts) {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

export async function generateSigningKeyPair() {
  return subtle.generateKey(ED25519, true, ["sign", "verify"]);
}

export async function exportPublicKeyJwk(keyPairOrPublicKey) {
  const key = keyPairOrPublicKey?.publicKey ?? keyPairOrPublicKey;
  const jwk = await subtle.exportKey("jwk", key);
  return { kty: jwk.kty, crv: jwk.crv, x: jwk.x };
}

export async function exportPrivateKeyJwk(keyPairOrPrivateKey) {
  const key = keyPairOrPrivateKey?.privateKey ?? keyPairOrPrivateKey;
  return subtle.exportKey("jwk", key);
}

export async function importPublicKeyJwk(jwk) {
  const { kty, crv, x } = jwk;
  return subtle.importKey("jwk", { kty, crv, x }, ED25519, true, ["verify"]);
}

export async function importSigningKeyPair(privateJwk) {
  if (!privateJwk?.d) {throw new Error("private JWK with 'd' is required");}
  const privateKey = await subtle.importKey("jwk", privateJwk, ED25519, true, ["sign"]);
  const publicKey = await importPublicKeyJwk(privateJwk);
  return { privateKey, publicKey };
}

export async function hashWorkspaceEntries(entries) {
  const list = [...(entries ?? [])]
    .map((entry) => ({ path: String(entry.path), bytes: toBytes(entry.bytes ?? entry.data) }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const parts = [uint32Be(list.length)];
  for (const { path, bytes } of list) {
    const pathBytes = encoder.encode(path);
    parts.push(uint32Be(pathBytes.byteLength), pathBytes, uint32Be(bytes.byteLength), bytes);
  }
  return sha256Hex(concatBytes(parts));
}

export function canonicalizeReceiptPayload(payload) {
  return canonicalJsonString(payload, { strictNumbers: true, omitUndefined: true });
}

function payloadOf(receipt) {
  const base = {
    version: receipt.version,
    index: receipt.index,
    ts: receipt.ts,
    prevHash: receipt.prevHash,
    beforeTreeHash: receipt.beforeTreeHash,
    cmd: receipt.cmd,
    exitCode: receipt.exitCode,
    kernelSummary: receipt.kernelSummary,
    wardenVerdict: receipt.wardenVerdict,
    afterTreeHash: receipt.afterTreeHash,
  };
  if (receipt.proofs !== undefined) {
    base.proofs = receipt.proofs;
  }
  return base;
}

export async function summarizeProofBundle({ grounding = null, semguard = null, mcpFlight = null } = {}) {
  const bundle = {};
  if (grounding) {
    bundle.grounding = {
      grounded: Boolean(grounding.grounded),
      checkedCount: Number(grounding.checkedCount ?? 0),
      contradictionCount: Number(grounding.contradictionCount ?? 0),
    };
  }
  if (semguard) {
    bundle.semguard = {
      passed: Boolean(semguard.passed),
      violations: Number(semguard.violations?.length ?? semguard.counts?.errors ?? 0),
      symbols: Number(semguard.symbols ?? 0),
      facts: Number(semguard.facts ?? 0),
    };
  }
  if (Array.isArray(mcpFlight) && mcpFlight.length > 0) {
    const flightText = mcpFlight.map((e) => canonicalizeReceiptPayload(e)).join("\n");
    bundle.mcpFlight = {
      events: mcpFlight.length,
      denied: mcpFlight.filter((e) => e.decision === "DENY").length,
      allowed: mcpFlight.filter((e) => e.decision === "ALLOW").length,
      digest: await sha256Hex(encoder.encode(flightText)),
    };
  }
  return Object.keys(bundle).length > 0 ? canonicalValue(bundle) : undefined;
}

export async function computeEntryHash(receipt) {
  return sha256Hex(encoder.encode(canonicalizeReceiptPayload(payloadOf(receipt))));
}

export function summarizeKernelReceipt(kernel) {
  if (!kernel) {return null;}
  return canonicalValue({
    armed: Boolean(kernel.armed),
    version: Number(kernel.version ?? 0),
    records: Number(kernel.records ?? 0),
    dropped: Number(kernel.dropped ?? 0),
    execs: (kernel.execs ?? []).map((ex) => ({ pid: ex.pid, comm: ex.comm, path: ex.path })),
    files: (kernel.files ?? []).map((f) => ({ pid: f.pid, syscall: f.syscall, path: f.path })),
    networkAttempts: (kernel.networkAttempts ?? []).map((n) => ({ pid: n.pid, op: n.op, family: n.family, target: n.target, ret: n.ret })),
    syscalls: {
      total: Number(kernel.syscalls?.total ?? 0),
      unique: Number(kernel.syscalls?.unique ?? 0),
      top: kernel.syscalls?.top ?? [],
    },
    clones: Number(kernel.clones ?? 0),
    exits: Number(kernel.exits ?? 0),
    faults: Number(kernel.faults ?? 0),
    majorFaults: Number(kernel.majorFaults ?? 0),
  });
}

async function resolveTreeHash(hash, entries) {
  if (typeof hash === "string") {return hash;}
  return hashWorkspaceEntries(entries ?? []);
}

export async function appendSignedReceipt(chain, entry, privateKey) {
  const previous = chain.length ? chain.at(-1) : null;
  const receipt = {
    version: RECEIPT_VERSION,
    index: previous ? previous.index + 1 : 0,
    ts: Number(entry.ts ?? Date.now()),
    prevHash: previous ? previous.entryHash : GENESIS_HASH,
    beforeTreeHash: await resolveTreeHash(entry.beforeTreeHash, entry.beforeEntries),
    cmd: String(entry.cmd ?? ""),
    exitCode: Number(entry.exitCode ?? 0),
    kernelSummary: canonicalValue(entry.kernelSummary ?? null),
    wardenVerdict: canonicalValue(entry.wardenVerdict ?? null),
    afterTreeHash: await resolveTreeHash(entry.afterTreeHash, entry.afterEntries),
    ...(entry.proofs !== undefined ? { proofs: canonicalValue(entry.proofs) } : {}),
  };
  const entryHash = await computeEntryHash(receipt);
  const signature = toHex(await subtle.sign(ED25519, privateKey, encoder.encode(entryHash)));
  return { ...receipt, entryHash, signature };
}

function broken(verifiedCount, reason) {
  return { ok: false, verifiedCount, brokenAt: verifiedCount, reason };
}

export async function verifyReceiptChain(receipts, publicKeyJwk) {
  if (!Array.isArray(receipts)) {return broken(0, "receipts must be an array");}
  let publicKey;
  try {
    publicKey = await importPublicKeyJwk(publicKeyJwk);
  } catch (error) {
    return { ok: false, verifiedCount: 0, brokenAt: null, reason: `invalid public key: ${error.message}` };
  }
  let prevHash = GENESIS_HASH;
  for (let i = 0; i < receipts.length; i++) {
    const receipt = receipts[i];
    if (!receipt || typeof receipt !== "object") {return broken(i, "receipt is not an object");}
    if (receipt.index !== i) {return broken(i, `index mismatch: expected ${i}, got ${receipt.index}`);}
    if (receipt.prevHash !== prevHash) {return broken(i, "prevHash does not match previous entryHash");}
    const recomputed = await computeEntryHash(receipt);
    if (recomputed !== receipt.entryHash) {return broken(i, "entryHash does not match receipt contents");}
    const signature = fromHex(receipt.signature);
    if (!signature) {return broken(i, "signature is not valid hex");}
    const valid = await subtle.verify(ED25519, publicKey, signature, encoder.encode(receipt.entryHash));
    if (!valid) {return broken(i, "Ed25519 signature verification failed");}
    prevHash = receipt.entryHash;
  }
  return { ok: true, verifiedCount: receipts.length, brokenAt: null, reason: null };
}

export async function verifyDetachedReceipt({ receipt, receiptSha256, signature }, publicKeyJwk) {
  const bytes = fromHex(signature);
  if (!bytes || (await sha256Hex(encoder.encode(canonicalizeReceiptPayload(receipt)))) !== receiptSha256) {return false;}
  return subtle.verify(ED25519, await importPublicKeyJwk(publicKeyJwk), bytes, encoder.encode(receiptSha256));
}

export class ReceiptChainStore {
  constructor(sql) {
    this.sql = sql;
    this.keyPair = null;
    this.publicKeyJwk = null;
    this.keysReady = null;
    for (const stmt of SCHEMA_SQL) {this.sql.exec(stmt);}
  }

  ensureKeys() {
    this.keysReady ||= this.loadKeys().catch((error) => {
      this.keysReady = null;
      throw error;
    });
    return this.keysReady;
  }

  async loadKeys() {
    const readRow = () => [...this.sql.exec("SELECT public_jwk, private_jwk FROM receipt_keys WHERE id = 1")][0];
    if (!readRow()) {await this.createKeys();}
    const row = readRow();
    this.keyPair = await importSigningKeyPair(JSON.parse(String(row.private_jwk)));
    this.publicKeyJwk = JSON.parse(String(row.public_jwk));
    return this.keyPair;
  }

  async createKeys() {
    const keyPair = await generateSigningKeyPair();
    const publicJwk = await exportPublicKeyJwk(keyPair);
    const privateJwk = await exportPrivateKeyJwk(keyPair);
    this.sql.exec(
      "INSERT OR IGNORE INTO receipt_keys (id, public_jwk, private_jwk, created_at) VALUES (1, ?, ?, ?)",
      JSON.stringify(publicJwk),
      JSON.stringify(privateJwk),
      Date.now(),
    );
  }

  async publicKey() {
    await this.ensureKeys();
    return this.publicKeyJwk;
  }

  list() {
    const rows = [...this.sql.exec("SELECT receipt_json FROM receipt_chain ORDER BY idx ASC")];
    return rows.map((row) => JSON.parse(String(row.receipt_json)));
  }

  tail() {
    const row = [...this.sql.exec("SELECT receipt_json FROM receipt_chain ORDER BY idx DESC LIMIT 1")][0];
    return row ? [JSON.parse(String(row.receipt_json))] : [];
  }

  async append(entry) {
    const { privateKey } = await this.ensureKeys();
    const receipt = await appendSignedReceipt(this.tail(), entry, privateKey);
    this.sql.exec(
      "INSERT INTO receipt_chain (idx, entry_hash, receipt_json, created_at) VALUES (?, ?, ?, ?)",
      receipt.index,
      receipt.entryHash,
      JSON.stringify(receipt),
      Date.now(),
    );
    return receipt;
  }

  async signDetached(payload) {
    const { privateKey } = await this.ensureKeys();
    const receipt = canonicalValue(payload);
    const receiptSha256 = await sha256Hex(encoder.encode(canonicalizeReceiptPayload(receipt)));
    const signature = toHex(await subtle.sign(ED25519, privateKey, encoder.encode(receiptSha256)));
    return { receipt, receiptSha256, signature, algorithm: "Ed25519", publicKey: await this.publicKey() };
  }

  async verifyDetached(signed) {
    try {
      return await verifyDetachedReceipt(signed, await this.publicKey());
    } catch {
      return false;
    }
  }

  async exportBundle() {
    const publicKey = await this.publicKey();
    const receipts = this.list();
    return {
      version: RECEIPT_VERSION,
      algorithm: "Ed25519",
      hash: "SHA-256",
      publicKey,
      headHash: receipts.length ? receipts.at(-1).entryHash : GENESIS_HASH,
      receipts,
    };
  }

  async verify() {
    return verifyReceiptChain(this.list(), await this.publicKey());
  }
}
