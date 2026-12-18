import assert from "node:assert/strict";
import test from "node:test";
import { exploreSpec } from "../scripts/model-check.mjs";
import jsgHandleSpec from "../specs/jsg-handle-isolation.spec.mjs";
import { SHOWCASE_PUBLIC_BOXES } from "../src/community.mjs";
import { IFC_LABELS } from "../src/ifc-lattice.mjs";
import {
  JSG_HANDLE_LAB_C,
  buildJsgLabProofDigest,
  buildJsgLabTccCommand,
  simulateJsgHandleChain,
} from "../src/jsg-handle-lab.mjs";
import {
  BUILTIN_NDAY_FEED,
  classifySecurityCommit,
  computePatchGapHours,
  evaluatePatchGap,
  scanNdayRadarFeed,
  signPatchGapReceipt,
  verifyPatchGapReceipt,
} from "../src/nday-radar.mjs";
import { exportPublicKeyJwk, generateSigningKeyPair } from "../src/receipt-chain.mjs";
import {
  auditExecutionEnvSecrets,
  createSecretBroker,
  mintCapabilityPassport,
  redactSecretsFromText,
  runZeroSecretBrokerDemo,
  validateBrokerTargetUrl,
  verifyCapabilityPassport,
} from "../src/secret-broker.mjs";
import { buildLabSeedFiles } from "../src/spores/lab-seed-files.mjs";
import {
  WASM_AIRGAP_MAX_CODE_BYTES,
  auditAirgapCodeProbes,
  buildAirgapPosture,
  buildWasmAirgapCommand,
  compareIsolationTiers,
  runWasmAirgapEval,
  validateAirgapInput,
} from "../src/wasm-airgap.mjs";
import secretBrokerWorker from "../src/workers/secret-broker-worker.mjs";

test("Pillar 1 (wasm-airgap-sandbox): detects V8/JSG/Wasm probes, enforces size cap, and runs isolated shadow eval", async () => {
  const probeSource = `
    const xs = [3, 1, 2];
    xs.sort((a, b) => a - b);
    const hasWasm = typeof WebAssembly.Module;
    const hasJsg = typeof URLSearchParams + typeof ByteLengthQueuingStrategy + typeof Blob;
    console.log(xs.join(","), hasWasm, hasJsg);
  `;
  const audit = auditAirgapCodeProbes(probeSource);
  assert.equal(audit.probeCount, 3);
  assert.equal(audit.hostV8Touched, false);
  assert.equal(audit.hostJsgTouched, false);
  assert.equal(audit.dynamicWasmAllowed, false);

  const emptyCheck = validateAirgapInput({ code: "   " });
  assert.equal(emptyCheck.ok, false);
  assert.equal(emptyCheck.status, 400);

  const hugeCheck = validateAirgapInput({ code: "a".repeat(WASM_AIRGAP_MAX_CODE_BYTES + 1) });
  assert.equal(hugeCheck.ok, false);
  assert.equal(hugeCheck.status, 413);

  const cmd = buildWasmAirgapCommand("console.log('hi');");
  assert.match(cmd, /base64 -d > \/tmp\/airgap_payload\.js/);
  assert.match(cmd, /\/opt\/spore\/qjs/);

  let seenShadow = false;
  let seenIsolateRam = false;
  const evalResult = await runWasmAirgapEval({
    code: probeSource,
    timeoutMs: 5000,
    kernelSha256: "f0758ed6280af63246bfb98e0b5c00e929d0873140456c0b86e2262542547647",
    execFn: async ({ shadow, isolateRam }) => {
      seenShadow = shadow;
      seenIsolateRam = isolateRam;
      return {
        ok: true,
        exitCode: 0,
        stdout: "1,2,3 undefined undefined\n",
        stderr: "",
        execMs: 14,
        bootMs: 21,
        guestIsolatedReset: true,
      };
    },
  });

  assert.equal(evalResult.ok, true);
  assert.equal(seenShadow, true);
  assert.equal(seenIsolateRam, true);
  assert.equal(evalResult.airgapPosture.v8JitExposed, false);
  assert.equal(evalResult.airgapPosture.jsgBindingsExposed, false);
  assert.equal(evalResult.airgapPosture.dynamicWasmAllowed, false);
  assert.equal(evalResult.airgapPosture.zeroContainers, true);
  assert.equal(evalResult.tierComparison.rawV8Isolate.hacktronChainReachable, true);
  assert.equal(evalResult.tierComparison.sporeWasmAirgap.hacktronChainReachable, false);
  assert.equal(buildAirgapPosture().wasmLinearMemoryBoundMiB, 64);
  assert.equal(compareIsolationTiers().processPerIsolate.processOverheadMultiplier, 10);
});

test("Pillar 2 (zero-secret-broker): env audit, Ed25519 passport, IFC taint block, SSRF block, redaction, and standalone worker", async () => {
  const cleanAudit = auditExecutionEnvSecrets({
    SPORE: {},
    ENVIRONMENT: "production",
    PUBLIC_ORIGIN: "https://spore.customer0.dev",
  });
  assert.equal(cleanAudit.ok, true);
  assert.equal(cleanAudit.secretLeakCount, 0);
  assert.equal(cleanAudit.zeroSecretsInExecutionHeap, true);

  const dirtySecret = "sk_live_never_echo_me_123456";
  const dirtyAudit = auditExecutionEnvSecrets({
    STRIPE_SECRET: dirtySecret,
    RANDOM_CONFIG: "ghp_also_leaked_token_789012",
  });
  assert.equal(dirtyAudit.ok, false);
  assert.equal(dirtyAudit.secretLeakCount, 2);
  assert.equal(JSON.stringify(dirtyAudit).indexOf(dirtySecret), -1);

  assert.equal(validateBrokerTargetUrl("http://api.stripe.com/v1", "api.stripe.com").code || validateBrokerTargetUrl("http://api.stripe.com/v1", "api.stripe.com").error, "HTTPS_ONLY_REQUIRED");
  assert.equal(validateBrokerTargetUrl("https://169.254.169.254/latest", "169.254.169.254").error, "BLOCKED_PRIVATE_OR_METADATA_HOST");
  assert.equal(validateBrokerTargetUrl("https://100.64.0.1/internal", "100.64.0.1").error, "BLOCKED_PRIVATE_OR_METADATA_HOST");
  assert.equal(validateBrokerTargetUrl("https://api.stripe.com/v1/charges", "api.stripe.com").ok, true);

  const demo = await runZeroSecretBrokerDemo({ env: { PUBLIC_URL: "https://spore.customer0.dev" } });
  assert.equal(demo.ok, true);
  assert.equal(demo.secretNeverReturned, true);
  assert.equal(demo.scenarios.cleanAuthorizedFetch.ok, true);
  assert.equal(demo.scenarios.cleanAuthorizedFetch.redactedCount, 1);
  assert.equal(demo.scenarios.replayRejected.code, "PASSPORT_REPLAY_DETECTED");
  assert.equal(demo.scenarios.taintedIfcRejected.code, "IFC_TAINT_BLOCKED");
  assert.equal(demo.scenarios.ssrfMetadataRejected.code, "BLOCKED_PRIVATE_OR_METADATA_HOST");
  assert.equal(demo.scenarios.forgedSignatureRejected.code, "INVALID_SIGNATURE");

  const kp = await generateSigningKeyPair();
  const pubJwk = await exportPublicKeyJwk(kp);
  const expiredPassport = await mintCapabilityPassport({
    privateKey: kp.privateKey,
    publicKeyJwk: pubJwk,
    capability: "signWebhook",
    secretSlot: "webhook_signing",
    ttlMs: 1000,
    nowMs: 1_000_000,
  });
  const expiredCheck = await verifyCapabilityPassport({
    passport: expiredPassport,
    trustedPublicKeyJwk: pubJwk,
    expectedCapability: "signWebhook",
    nowMs: 1_005_000,
  });
  assert.equal(expiredCheck.ok, false);
  assert.equal(expiredCheck.code, "PASSPORT_EXPIRED");

  const broker = createSecretBroker({
    secrets: { webhook_signing: "whsec_broker_only_secret_abcdef" },
    trustedPublicKeyJwk: pubJwk,
  });
  const signPassport = await mintCapabilityPassport({
    privateKey: kp.privateKey,
    publicKeyJwk: pubJwk,
    capability: "signWebhook",
    secretSlot: "webhook_signing",
  });
  const signedRes = await broker.invoke({
    passport: signPassport,
    capability: "signWebhook",
    payload: { event: "deploy.verified" },
    ifcMask: IFC_LABELS.CLEAN,
  });
  assert.equal(signedRes.ok, true);
  assert.match(signedRes.signatureHmacSha256, /^[0-9a-f]{64}$/);

  const ephPassport = await mintCapabilityPassport({
    privateKey: kp.privateKey,
    publicKeyJwk: pubJwk,
    capability: "mintShortLivedToken",
    secretSlot: "webhook_signing",
  });
  const ephRes = await broker.invoke({
    passport: ephPassport,
    capability: "mintShortLivedToken",
    ifcMask: IFC_LABELS.CLEAN,
  });
  assert.equal(ephRes.ok, true);
  assert.match(ephRes.ephemeralToken, /^sp_eph_[0-9a-f]{32}$/);

  const scrubbed = redactSecretsFromText("leak=whsec_broker_only_secret_abcdef", ["whsec_broker_only_secret_abcdef"]);
  assert.equal(scrubbed.redactedCount, 1);
  assert.equal(scrubbed.text, "leak=[REDACTED_BY_SECRET_BROKER]");

  const workerEnv = {
    BROKER_TRUSTED_PUBLIC_JWK: JSON.stringify(pubJwk),
    SECRET_SLOT_WEBHOOK_SIGNING: "whsec_worker_only_secret_987654",
  };
  const healthRes = await secretBrokerWorker.fetch(new Request("https://broker.internal/health"), workerEnv);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  assert.equal(health.untrustedCodeExecuted, false);
  assert.equal(health.zeroContainers, true);
  assert.deepEqual(health.configuredSlots, ["webhook_signing"]);

  const workerPassport = await mintCapabilityPassport({
    privateKey: kp.privateKey,
    publicKeyJwk: pubJwk,
    capability: "signWebhook",
    secretSlot: "webhook_signing",
  });
  const invokeRes = await secretBrokerWorker.fetch(
    new Request("https://broker.internal/broker/invoke", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        passport: workerPassport,
        capability: "signWebhook",
        payload: { ping: 1 },
        ifcMask: IFC_LABELS.CLEAN,
      }),
    }),
    workerEnv
  );
  assert.equal(invokeRes.status, 200);
  const invokeData = await invokeRes.json();
  assert.equal(invokeData.ok, true);
  assert.match(invokeData.signatureHmacSha256, /^[0-9a-f]{64}$/);
});

test("Pillar 3a (jsg-handle-lab): models Hacktron UAF chain, traps under typed generation hot-patch, and passes exhaustive BFS spec", async () => {
  const vuln = simulateJsgHandleChain({ patched: false, zeroSecretHeap: false });
  assert.equal(vuln.uafTriggered, true);
  assert.equal(vuln.crossTenantSecretLeaked, true);
  assert.equal(vuln.ramXrayAlert.anomalyDetected, true);
  assert.equal(vuln.ramXrayAlert.verdict, "FREEZE_CROSS_TENANT_UAF_EXFIL");

  const vulnZeroSecret = simulateJsgHandleChain({ patched: false, zeroSecretHeap: true });
  assert.equal(vulnZeroSecret.uafTriggered, true);
  assert.equal(vulnZeroSecret.crossTenantSecretLeaked, false);

  const patched = simulateJsgHandleChain({ patched: true, zeroSecretHeap: true });
  assert.equal(patched.uafTriggered, false);
  assert.equal(patched.trapped, true);
  assert.equal(patched.trapCode, "TRAP_HANDLE_TAG_OR_GEN_MISMATCH");
  assert.equal(patched.leakedBytes, 0);
  assert.equal(patched.crossTenantSecretLeaked, false);

  assert.match(JSG_HANDLE_LAB_C, /TRAP=HANDLE_TAG_OR_GEN_MISMATCH/);
  assert.match(buildJsgLabTccCommand("both"), /\/tmp\/jsg_lab vuln && \/tmp\/jsg_lab patched/);
  const digest = await buildJsgLabProofDigest(patched);
  assert.match(digest, /^[0-9a-f]{64}$/);

  const validModel = exploreSpec(jsgHandleSpec, jsgHandleSpec.validConfig);
  assert.equal(validModel.ok, true);
  assert.equal(validModel.violatedInvariant, null);
  assert.ok(validModel.statesExplored >= 4);

  const brokenModel = exploreSpec(jsgHandleSpec, jsgHandleSpec.brokenConfig);
  assert.equal(brokenModel.ok, false);
  assert.equal(brokenModel.violatedInvariant, "noDanglingHandleRead");
  assert.ok(brokenModel.counterexample.length >= 2);
});

test("Pillar 3b (nday-patch-radar): classifies upstream security commits, computes patch gap, and signs/verifies Ed25519 receipts", async () => {
  const sortCommit = BUILTIN_NDAY_FEED[0];
  const classified = classifySecurityCommit(sortCommit);
  assert.equal(classified.securityShaped, true);
  assert.equal(classified.severity, "HIGH");
  assert.deepEqual(classified.matchedClasses, ["v8_type_confusion"]);

  const benignCommit = classifySecurityCommit({
    repo: "v8/v8",
    sha: "deadbeef",
    title: "Update README formatting",
    diff: "+ docs tweak",
  });
  assert.equal(benignCommit.securityShaped, false);
  assert.equal(benignCommit.severity, "LOW");

  const gap = computePatchGapHours({
    upstreamFixedAt: "2026-08-07T10:00:00.000Z",
    prodBuiltAt: "2026-08-01T00:00:00.000Z",
    nowIso: "2026-08-18T12:00:00.000Z",
  });
  assert.equal(gap.exposed, true);
  assert.equal(gap.patchGapHours, 266);

  const evalHotfix = evaluatePatchGap({
    commit: sortCommit,
    deployedRuntime: { name: "workers-v8", version: "151", builtAt: "2026-08-01T00:00:00.000Z" },
    nowIso: "2026-08-18T12:00:00.000Z",
  });
  assert.equal(evalHotfix.weaponizableNow, true);
  assert.equal(evalHotfix.actionRequired, "HOTFIX_NOW");

  const evalPatched = evaluatePatchGap({
    commit: sortCommit,
    deployedRuntime: { name: "workers-v8", version: "153", builtAt: "2026-09-10T00:00:00.000Z" },
    nowIso: "2026-09-12T00:00:00.000Z",
  });
  assert.equal(evalPatched.exposed, false);
  assert.equal(evalPatched.actionRequired, "PATCHED");

  const receipt = await signPatchGapReceipt({ evaluation: evalHotfix });
  const verified = await verifyPatchGapReceipt(receipt);
  assert.equal(verified.ok, true);
  assert.equal(verified.receiptId, receipt.receiptId);

  const tamperedPayload = {
    ...receipt,
    evaluation: { ...receipt.evaluation, actionRequired: "PATCHED" },
  };
  const tamperedCheck = await verifyPatchGapReceipt(tamperedPayload);
  assert.equal(tamperedCheck.ok, false);
  assert.equal(tamperedCheck.reason, "PAYLOAD_HASH_MISMATCH");

  const tamperedSig = { ...receipt, signatureHex: "ff".repeat(64) };
  const tamperedSigCheck = await verifyPatchGapReceipt(tamperedSig);
  assert.equal(tamperedSigCheck.ok, false);
  assert.equal(tamperedSigCheck.reason, "INVALID_SIGNATURE");

  const scan = await scanNdayRadarFeed({
    deployedRuntime: { name: "workers-v8-m151", version: "151", builtAt: "2026-08-01T00:00:00.000Z" },
    nowIso: "2026-08-18T12:00:00.000Z",
  });
  assert.equal(scan.ok, true);
  assert.equal(scan.scannedCount, 4);
  assert.ok(scan.hotfixNowCount >= 2);
  for (const r of scan.receipts) {
    const check = await verifyPatchGapReceipt(r);
    assert.equal(check.ok, true);
  }
});

test("Showcase integration: all 4 Hacktron Defense spores seed files and register in community showcase", () => {
  const expectedSpores = [
    "wasm-airgap-sandbox",
    "zero-secret-broker",
    "jsg-handle-lab",
    "nday-patch-radar",
  ];
  const communityNames = new Set(SHOWCASE_PUBLIC_BOXES.map((entry) => entry.name));
  for (const name of expectedSpores) {
    assert.equal(communityNames.has(name), true);
    const files = buildLabSeedFiles(name);
    assert.ok(files);
    assert.equal(typeof files["README.md"], "string");
    assert.equal(typeof files["index.html"], "string");
    assert.equal(typeof files["spore.json"], "string");
  }
});
