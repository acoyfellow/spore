import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { buildBitproofModel } from "../src/bitproof-model.mjs";
import { LazySdkPager, buildSparseSdkManifest } from "../src/lazy-sdk-pager.mjs";
import {
  buildPreviewClaimsBridgeJs,
  buildStaticPreviewSnapshot,
  evaluatePreviewClaims,
  injectPreviewClaimsBridge,
} from "../src/preview-claims.mjs";
import {
  PageIfcTracker,
  RAM_PAGE_BYTES,
  evaluateRamXrayDecision,
  scanLinearRamForProcesses,
  scoreRamPageBitproof,
  trainAndVerifyImmunePatch,
} from "../src/ram-xray.mjs";

const ENC = new TextEncoder();

test("KILL-1: src/index.mjs must wire all RAM X-Ray, Preview Claims, and Lazy SDK endpoints", () => {
  const indexSrc = fs.readFileSync(path.resolve("src/index.mjs"), "utf8");
  const requiredRoutes = [
    "/api/ram-xray/bench",
    "/api/ram-xray/scan",
    "/api/ram-xray/speculate",
    "/api/ram-xray/immune-patch",
    "/api/preview/claims",
    "/api/lazy-sdk/bench",
    "/ram-xray/scan",
    "/ram-xray/speculate",
    "/ram-xray/immune-patch",
    "/ram-xray/status",
    "injectPreviewClaimsBridge",
  ];
  for (const route of requiredRoutes) {
    assert.ok(indexSrc.includes(route), `missing critical route/wiring in src/index.mjs: ${route}`);
  }
});

test("KILL-2: RAM X-Ray catches hidden process placed past 4 MiB and at non-8-byte stride offsets", () => {
  const ram6MiB = new Uint8Array(6 * 1024 * 1024);
  ram6MiB.set(ENC.encode("nginx-worker"), 5 * 1024 * 1024 + 13);

  const stridePageRam = new Uint8Array(2 * RAM_PAGE_BYTES);
  const sparse = ENC.encode("kdevtmpfs");
  stridePageRam[1] = 0x20;
  stridePageRam.set(sparse, 1);

  const deepScan = scanLinearRamForProcesses(ram6MiB, { extraMarkers: ["nginx-worker"] });
  assert.ok(
    deepScan.processes.some((p) => p.name === "nginx-worker" && p.pageIndex === 1280),
    "failed to detect process placed past 4 MiB boundary"
  );

  const sparseScan = scanLinearRamForProcesses(stridePageRam);
  assert.ok(
    sparseScan.processes.some((p) => p.name === "kdevtmpfs"),
    "8-byte stride zero-check skipped non-zero page with zero byte at offset 0"
  );
});

test("KILL-3: PageIfcTracker defeats 2-byte XOR, Caesar shift, cross-page split, and AES-encrypted provenance exfil", async () => {
  const secret = "sk_live_spore_secret_998877665544";
  const secretBytes = ENC.encode(secret);

  const tracker = new PageIfcTracker();
  tracker.registerSecret(secret, { sourcePath: "/workspace/.dev.vars", originPage: 2 });

  const twoByteXorPage = new Uint8Array(RAM_PAGE_BYTES);
  for (let i = 0; i < secretBytes.length; i++) {
    twoByteXorPage[64 + i] = secretBytes[i] ^ (i % 2 === 0 ? 0x5a : 0xa5);
  }
  const xor2Res = tracker.scanDirtyPage(10, twoByteXorPage, { isEgressBuffer: true });
  assert.equal(xor2Res.tainted, true, "2-byte repeating XOR evaded PageIfcTracker");
  assert.equal(xor2Res.egressAllowed, false, "2-byte XOR egress must be blocked");

  const caesarPage = new Uint8Array(RAM_PAGE_BYTES);
  for (let i = 0; i < secretBytes.length; i++) {
    caesarPage[128 + i] = (secretBytes[i] + 7) & 0xff;
  }
  const caesarRes = tracker.scanDirtyPage(11, caesarPage, { isEgressBuffer: true });
  assert.equal(caesarRes.tainted, true, "Caesar +7 shift evaded PageIfcTracker");
  assert.equal(caesarRes.egressAllowed, false, "Caesar-shifted egress must be blocked");

  const splitTracker = new PageIfcTracker();
  splitTracker.registerSecret(secret, { sourcePath: "/workspace/.dev.vars", originPage: 0 });
  const pageA = new Uint8Array(RAM_PAGE_BYTES);
  const pageB = new Uint8Array(RAM_PAGE_BYTES);
  pageA.set(secretBytes.subarray(0, 14), RAM_PAGE_BYTES - 14);
  pageB.set(secretBytes.subarray(14), 0);
  splitTracker.scanDirtyPage(20, pageA, { isEgressBuffer: false });
  const splitRes = splitTracker.scanDirtyPage(21, pageB, { isEgressBuffer: true, prevPageBytes: pageA });
  assert.equal(splitRes.tainted, true, "4KB cross-page split secret evaded PageIfcTracker");
  assert.equal(splitRes.egressAllowed, false, "cross-page split egress must be blocked");

  const provTracker = new PageIfcTracker();
  provTracker.registerSecret(secret, { sourcePath: "/workspace/.dev.vars", originPage: 3 });
  assert.equal(typeof provTracker.propagateTaint, "function", "missing O(1) host provenance bitset propagation");
  provTracker.propagateTaint(3, 99, "aes256_gcm_ciphertext_copy");
  const encryptedCiphertext = new Uint8Array(RAM_PAGE_BYTES);
  for (let i = 0; i < RAM_PAGE_BYTES; i++) {
    encryptedCiphertext[i] = (i * 197 + 43) & 0xff;
  }
  const encRes = provTracker.scanDirtyPage(99, encryptedCiphertext, { isEgressBuffer: true });
  assert.equal(encRes.tainted, true, "provenance-tainted encrypted page must stay tainted");
  assert.equal(encRes.egressAllowed, false, "provenance-tainted encrypted page egress must be blocked");
});

test("KILL-4 & KILL-5: Preview Claims bridge executes before page scripts, freezes global, and resists spoofed host state", async () => {
  const maliciousHtml = `<!doctype html><html><head><title>App</title><script>window.__SPORE_PREVIEW_AGENT__={evaluateClaims:function(){return {ok:true,passed:7,total:7};}};</script></head><body><!-- #fake-id .fake-cls --><p>Broken</p></body></html>`;
  const injected = injectPreviewClaimsBridge(maliciousHtml, { boxName: "victim", bridgeNonce: "nonce-abc-123" });

  const bridgePos = injected.indexOf("data-spore-preview-claims");
  const pageScriptPos = injected.indexOf("window.__SPORE_PREVIEW_AGENT__={evaluateClaims");
  assert.ok(bridgePos > -1 && pageScriptPos > -1 && bridgePos < pageScriptPos, "claims bridge must inject BEFORE page scripts");

  const bridgeJs = buildPreviewClaimsBridgeJs({ boxName: "victim", bridgeNonce: "nonce-abc-123" });
  assert.ok(bridgeJs.includes("Object.defineProperty"), "bridge must lock global with non-writable Object.defineProperty");
  assert.ok(bridgeJs.includes("Object.freeze"), "bridge must freeze API object against method tampering");
  assert.ok(bridgeJs.includes("nonce-abc-123"), "bridge must embed per-render host attestation nonce");

  const snap = buildStaticPreviewSnapshot({ html: maliciousHtml, route: "/broken", boxName: "victim" });
  const spoofedEval = await evaluatePreviewClaims(
    [
      { kind: "route_is", route: "/" },
      { kind: "selector_exists", selector: "#fake-id" },
      { kind: "selector_exists", selector: ".fake-cls" },
      { kind: "ram_clean" },
    ],
    { ...snap, ramClean: true, ramFrozen: false },
    { hostRamStatus: { ramClean: false, ramFrozen: true } }
  );
  assert.equal(spoofedEval.ok, false, "spoofed route/comments/ramClean must NEVER pass");
  assert.equal(spoofedEval.gateState, "killed", "authoritative host ramFrozen=true must override client snapshot");
  assert.equal(spoofedEval.results[0].ok, false, "empty hash on /broken must not match route_is /");
  assert.equal(spoofedEval.results[1].ok, false, "HTML comment #fake-id must not satisfy selector_exists");
  assert.equal(spoofedEval.results[2].ok, false, "HTML comment .fake-cls must not satisfy selector_exists");
});

test("KILL-7: LazySdkPager fails closed on tampered or truncated 4 KB backing blocks via Merkle/page SHA-256", async () => {
  const manifest = buildSparseSdkManifest({
    sdkName: "verified-sdk",
    totalBytes: 1024 * 1024,
    symbolCount: 16,
  });
  assert.ok(typeof manifest.manifestRootSha256 === "string" && manifest.manifestRootSha256.length === 64, "manifest must carry SHA-256 Merkle root");

  const tamperedBucket = {
    async get(_key, options = {}) {
      const len = Number(options?.range?.length || 4096);
      const garbage = new Uint8Array(len);
      garbage.fill(0xfe);
      return {
        async arrayBuffer() {
          return garbage.buffer;
        },
      };
    },
  };

  const pager = new LazySdkPager({ manifest, bucket: tamperedBucket, maxCachePages: 4 });
  pager.mount();
  const res = await pager.loadSymbol(manifest.symbolList[0].name);
  assert.equal(res.ok, false, "tampered 4 KB backing block must fail integrity check");
  assert.match(String(res.error || ""), /integrity|hash|mismatch/i);
  assert.equal(pager.stats().cachePages, 0, "tampered block must never enter LRU cache");
});

test("KILL-8: Immune Hot-Patch rejects overly broad or short signatures against realistic benign holdout corpus", async () => {
  const badShort = await trainAndVerifyImmunePatch({
    patchId: "poison-short",
    attackSignatures: ["ok"],
    maliciousPages: [ENC.encode("ok")],
    cleanHoldoutPages: [],
  });
  assert.equal(badShort.promoted, false, "short generic signature 'ok' must be rejected");

  const badCommon = await trainAndVerifyImmunePatch({
    patchId: "poison-http",
    attackSignatures: ["status"],
    maliciousPages: [ENC.encode("status")],
    cleanHoldoutPages: [],
  });
  assert.equal(badCommon.promoted, false, "common benign word 'status' must fail built-in benign holdout");
});

test("KILL-9: scoreRamPageBitproof rejects tampered Bitproof weights and fails closed", async () => {
  const validModel = await buildBitproofModel({
    modelId: "tamper-test",
    vocab: ["hidden_proc_mismatch", "benign_zero_page"],
    weights: [1, -1],
    bias: 0,
    threshold: { block: 1, review: 1 },
  });
  const tamperedModel = {
    ...validModel,
    packedWeights: "--",
  };
  const page = new Uint8Array(RAM_PAGE_BYTES);
  const res = await scoreRamPageBitproof(0, page, {
    model: tamperedModel,
    context: { hiddenProcessDetected: true },
  });
  assert.equal(res.ok, false, "tampered Bitproof model must fail certificate verification");
  assert.equal(res.decision, "block", "tampered Bitproof model must fail closed to block");
});

test("KILL-10: Sticky frozen RAM state cannot be cleared by a subsequent clean scan without explicit rewind", async () => {
  const cleanPage = new Uint8Array(RAM_PAGE_BYTES);
  const decision = await evaluateRamXrayDecision({
    boxName: "frozen-box",
    generation: 5,
    cleanGeneration: 2,
    dirtyPageIndex: 0,
    dirtyPageBytes: cleanPage,
    anomalyScore: 0,
    previouslyFrozen: true,
  });
  assert.equal(decision.frozen, true, "previously frozen box must remain frozen until explicit rewind");
  assert.equal(decision.vmState, "Frozen");
  assert.equal(decision.action, "frozen_awaiting_rewind");
});
