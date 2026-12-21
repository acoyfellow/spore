import { Effect } from "effect";
import { forkWorkspaceEffect } from "./core/live.mjs";
import { canonicalJsonString, sha256Hex } from "./core/primitives.mjs";
import { createDeltaOverlay, mountDeltaOverlay } from "./delta-overlay.mjs";
import {
  appendSignedReceipt,
  computeEntryHash,
  exportPublicKeyJwk,
  generateSigningKeyPair,
  hashWorkspaceEntries,
  verifyReceiptChain,
} from "./receipt-chain.mjs";
import { runSporeScoutCheck } from "./scout-engine.mjs";
import { TypecheckFs } from "./typecheck-fs.mjs";

export const SCOUT_WARM_FORK_VERSION = "scout-warm-fork/v1";

const PAGE_BYTES = 4096;
const SLOT_HEADER_BYTES = 8;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBytes(value) {
  if (value instanceof Uint8Array) {return value;}
  if (value instanceof ArrayBuffer) {return new Uint8Array(value);}
  return encoder.encode(String(value ?? ""));
}

function toFileRecord(files) {
  const out = {};
  if (!files) {return out;}
  const entries = files instanceof Map ? [...files.entries()] : Object.entries(files);
  for (const [path, value] of entries) {
    out[String(path)] = value instanceof Uint8Array ? value : String(value ?? "");
  }
  return out;
}

function toEntries(record) {
  return Object.entries(record).map(([path, value]) => ({ path, bytes: toBytes(value) }));
}

function pagesFor(byteLength) {
  return Math.max(1, Math.ceil((byteLength + SLOT_HEADER_BYTES) / PAGE_BYTES));
}

export function planPageLayout(baseRecord, headRecord) {
  const paths = [...new Set([...Object.keys(baseRecord), ...Object.keys(headRecord)])].sort();
  const slots = [];
  let page = 0;
  for (const path of paths) {
    const baseLen = path in baseRecord ? toBytes(baseRecord[path]).byteLength : 0;
    const headLen = path in headRecord ? toBytes(headRecord[path]).byteLength : 0;
    const pages = pagesFor(Math.max(baseLen, headLen));
    slots.push({ path, page, pages });
    page += pages;
  }
  return { slots, totalPages: page, totalBytes: page * PAGE_BYTES };
}

export function encodeWithLayout(layout, record) {
  const out = new Uint8Array(layout.totalBytes);
  const view = new DataView(out.buffer);
  for (const slot of layout.slots) {
    if (!(slot.path in record)) {continue;}
    const bytes = toBytes(record[slot.path]);
    const off = slot.page * PAGE_BYTES;
    view.setUint32(off, 1, true);
    view.setUint32(off + 4, bytes.byteLength, true);
    out.set(bytes, off + SLOT_HEADER_BYTES);
  }
  return out;
}

export function readFileFromView(layout, view, path) {
  const slot = layout.slots.find((s) => s.path === path);
  if (!slot) {return null;}
  const first = view.readPage(slot.page);
  const dv = new DataView(first.buffer, first.byteOffset, first.byteLength);
  if (dv.getUint32(0, true) !== 1) {return null;}
  const len = dv.getUint32(4, true);
  const out = new Uint8Array(len);
  let written = 0;
  let cursor = SLOT_HEADER_BYTES;
  for (let p = 0; p < slot.pages && written < len; p += 1) {
    const page = p === 0 ? first : view.readPage(slot.page + p);
    const take = Math.min(page.byteLength - cursor, len - written);
    out.set(page.subarray(cursor, cursor + take), written);
    written += take;
    cursor = 0;
  }
  return decoder.decode(out);
}

export async function computeWarmKey({ repoHeadSha, overlaySha }) {
  if (!repoHeadSha || !overlaySha) {
    throw new Error("repoHeadSha and overlaySha are required");
  }
  return sha256Hex(
    encoder.encode(
      canonicalJsonString({ version: SCOUT_WARM_FORK_VERSION, repoHeadSha: String(repoHeadSha), overlaySha: String(overlaySha) })
    )
  );
}

export class WarmTypecheckFs extends TypecheckFs {
  constructor({ env = null, listWorkspaceFiles = null, warmResult = null, warmTreeHash = "", stats = null } = {}) {
    super({ env, listWorkspaceFiles });
    this.warmResult = warmResult;
    this.warmTreeHash = warmTreeHash;
    this.lastResult = warmResult ? { ...warmResult, diagnostics: [...warmResult.diagnostics], warm: true } : null;
    this.runCount = Number(warmResult?.runCount ?? 0);
    this.recomputeCount = 0;
    this.warmHitCount = 0;
    this.stats = stats;
  }

  async runCheck(files) {
    const treeHash = await hashWorkspaceEntries(toEntries(toFileRecord(files)));
    if (this.warmResult && treeHash === this.warmTreeHash) {
      this.warmHitCount += 1;
      if (this.stats) {this.stats.typecheckWarmHits += 1;}
      this.lastResult = { ...this.warmResult, diagnostics: [...this.warmResult.diagnostics], warm: true };
      return this.lastResult;
    }
    this.recomputeCount += 1;
    if (this.stats) {this.stats.typecheckRecomputes += 1;}
    return super.runCheck(files);
  }
}

export class ScoutWarmForkCache {
  constructor({ env = null, signingKeyPair = null, now = () => Date.now() } = {}) {
    this.env = env;
    this.signingKeyPair = signingKeyPair;
    this.now = now;
    this.refs = new Map();
    this.chain = [];
    this.stats = {
      warmComputes: 0,
      forkHits: 0,
      forkMisses: 0,
      invalidations: 0,
      typecheckWarmHits: 0,
      typecheckRecomputes: 0,
    };
  }

  async keyPair() {
    if (!this.signingKeyPair) {
      this.signingKeyPair = await generateSigningKeyPair();
    }
    return this.signingKeyPair;
  }

  async publicKeyJwk() {
    return exportPublicKeyJwk(await this.keyPair());
  }

  async warm({ repoHeadSha, baseFiles, files, boxName = "scout", owner = "" }) {
    const t0 = performance.now();
    const baseRecord = toFileRecord(baseFiles);
    const headRecord = toFileRecord(files);
    const layout = planPageLayout(baseRecord, headRecord);
    const baseBytes = encodeWithLayout(layout, baseRecord);
    const headBytes = encodeWithLayout(layout, headRecord);
    const overlay = await createDeltaOverlay(baseBytes, headBytes, { kind: "scout_warm_fork", repoHeadSha });
    const overlaySha = overlay.overlaySha256;
    const key = await computeWarmKey({ repoHeadSha, overlaySha });
    const fileMap = new Map(Object.entries(headRecord));
    const scout = await runSporeScoutCheck({
      env: this.env,
      boxName,
      owner,
      fileMap,
      preferBrowser: false,
      isPrivate: true,
      persist: false,
    });
    const typecheck = new TypecheckFs({ env: this.env, listWorkspaceFiles: async () => headRecord });
    const tcResult = await typecheck.checkWorkspace();
    const baseTreeHash = await hashWorkspaceEntries(toEntries(baseRecord));
    const treeHash = await hashWorkspaceEntries(toEntries(headRecord));
    const { privateKey } = await this.keyPair();
    const receipt = await appendSignedReceipt(
      this.chain,
      {
        ts: this.now(),
        cmd: `scout_warm_fork:warm ${key}`,
        exitCode: tcResult.ok ? 0 : 1,
        beforeTreeHash: baseTreeHash,
        afterTreeHash: treeHash,
        proofs: {
          warmKey: key,
          repoHeadSha: String(repoHeadSha),
          overlaySha,
          dirtyPages: overlay.dirtyPages,
          scoutGrade: String(scout?.grade ?? scout?.scoutGrade ?? ""),
          scoutFindings: Array.isArray(scout?.findings) ? scout.findings.length : 0,
          typecheckOk: Boolean(tcResult.ok),
          typecheckDiagnostics: tcResult.diagnostics.length,
          typecheckEngine: String(tcResult.engine),
        },
      },
      privateKey
    );
    this.chain.push(receipt);
    this.stats.warmComputes += 1;
    const ref = Object.freeze({
      key,
      repoHeadSha: String(repoHeadSha),
      overlaySha,
      treeHash,
      baseTreeHash,
      layout: Object.freeze(layout),
      baseBytes,
      overlay: Object.freeze(overlay),
      scout: Object.freeze(scout),
      typecheck: Object.freeze({ ...tcResult, diagnostics: Object.freeze([...tcResult.diagnostics]) }),
      receipt: Object.freeze(receipt),
      warmMs: Number((performance.now() - t0).toFixed(3)),
    });
    this.refs.set(key, ref);
    return ref;
  }

  invalidate({ repoHeadSha }) {
    let dropped = 0;
    for (const [key, ref] of this.refs) {
      if (ref.repoHeadSha !== String(repoHeadSha)) {
        this.refs.delete(key);
        dropped += 1;
      }
    }
    this.stats.invalidations += dropped;
    return dropped;
  }

  async lookup({ repoHeadSha, overlaySha }) {
    const key = await computeWarmKey({ repoHeadSha, overlaySha });
    return { key, ref: this.refs.get(key) || null };
  }

  async fork({ repoHeadSha, overlaySha }) {
    const { key, ref } = await this.lookup({ repoHeadSha, overlaySha });
    if (!ref) {
      this.stats.forkMisses += 1;
      return { hit: false, key, reason: "warm_ref_missing_or_invalidated" };
    }
    this.stats.forkHits += 1;
    const view = mountDeltaOverlay(ref.baseBytes, ref.overlay);
    const readFile = (path) => readFileFromView(ref.layout, view, path);
    const listWorkspaceFiles = async () => {
      const out = {};
      for (const slot of ref.layout.slots) {
        const text = readFile(slot.path);
        if (text !== null) {out[slot.path] = text;}
      }
      return out;
    };
    const typecheckFs = new WarmTypecheckFs({
      env: this.env,
      listWorkspaceFiles,
      warmResult: ref.typecheck,
      warmTreeHash: ref.treeHash,
      stats: this.stats,
    });
    return {
      hit: true,
      key,
      ref,
      view,
      readFile,
      typecheckFs,
      scout: ref.scout,
      overlayBytes: ref.overlay.pages.reduce((acc, p) => acc + p.after.byteLength, 0),
      baseBytesShared: ref.baseBytes.byteLength,
    };
  }

  async verify(ref) {
    const publicKey = await this.publicKeyJwk();
    const chainCheck = await verifyReceiptChain(this.chain, publicKey);
    const recomputedEntryHash = await computeEntryHash(ref.receipt);
    const recomputedKey = await computeWarmKey({ repoHeadSha: ref.repoHeadSha, overlaySha: ref.overlaySha });
    return {
      ok: chainCheck.ok && recomputedEntryHash === ref.receipt.entryHash && recomputedKey === ref.key && ref.receipt.proofs?.warmKey === ref.key,
      chain: chainCheck,
      entryHash: ref.receipt.entryHash,
      recomputedEntryHash,
      key: ref.key,
      recomputedKey,
    };
  }
}

export async function handoffScoutWarmFork({ env, cache, sourceBox, repoHeadSha, overlaySha, targets }) {
  const warm = await cache.lookup({ repoHeadSha, overlaySha });
  if (!warm.ref) {
    cache.stats.forkMisses += 1;
    return { ok: false, hit: false, key: warm.key, reason: "warm_ref_missing_or_invalidated" };
  }
  const items = (targets || []).map((t) => ({ box: t.box, fresh: t.fresh === true }));
  const forked = await Effect.runPromise(forkWorkspaceEffect(env, sourceBox, items));
  const forks = [];
  for (const f of forked.forks) {
    const lane = await cache.fork({ repoHeadSha, overlaySha });
    forks.push({ box: f.box, imported: f.imported, typecheckFs: lane.typecheckFs, view: lane.view, readFile: lane.readFile });
  }
  return { ok: true, key: warm.key, receipt: warm.ref.receipt, sourceStep: forked.sourceStep, forks };
}
