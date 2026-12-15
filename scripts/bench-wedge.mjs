import fs from "node:fs";
import path from "node:path";

const SLASH = String.fromCharCode(47);
const DEFAULT_TARGET = ["http:", "", "127.0.0.1:8842"].join(SLASH);

function parseArgs(argv) {
  let target = DEFAULT_TARGET;
  let outPath = null;
  let withBrowser = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--target" && argv[i + 1]) {
      target = argv[i + 1].replace(/\/+$/, "");
      i += 1;
    } else if (arg === "--out" && argv[i + 1]) {
      outPath = argv[i + 1];
      i += 1;
    } else if (arg === "--browser") {
      withBrowser = true;
    }
  }
  return { target, outPath, withBrowser };
}

async function postJson(origin, route, body) {
  const t0 = performance.now();
  const res = await fetch(`${origin}${route}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text.slice(0, 300) };
  }
  return {
    status: res.status,
    ms: Math.round((performance.now() - t0) * 100) / 100,
    json,
  };
}

async function getText(origin, route) {
  const t0 = performance.now();
  const res = await fetch(`${origin}${route}`, { method: "GET" });
  const text = await res.text();
  return {
    status: res.status,
    ms: Math.round((performance.now() - t0) * 100) / 100,
    text,
  };
}

function check(checks, name, pass, detail) {
  checks.push({ name, pass: Boolean(pass), detail });
}

async function runBrowserBridgeCheck(origin) {
  const modPath = path.resolve(import.meta.dirname, "..", "node_modules/playwright-core/index.mjs");
  if (!fs.existsSync(modPath)) {
    return { skipped: true, reason: "playwright-core not installed" };
  }
  const { chromium } = await import(modPath);
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const navRes = await page.goto(`${origin}/app/peach-claims-demo/`, { waitUntil: "load" });
    const headerNonce = navRes ? navRes.headers()["x-spore-preview-bridge-nonce"] || "" : "";
    const tamperAudit = await page.evaluate(() => {
      const desc = Object.getOwnPropertyDescriptor(window, "__SPORE_PREVIEW_AGENT__");
      const frozen = Object.isFrozen(window.__SPORE_PREVIEW_AGENT__);
      let spoofSucceeded = false;
      try {
        window.__SPORE_PREVIEW_AGENT__ = { spoofed: true };
        spoofSucceeded = Boolean(window.__SPORE_PREVIEW_AGENT__ && window.__SPORE_PREVIEW_AGENT__.spoofed);
      } catch {
        spoofSucceeded = false;
      }
      return {
        frozen,
        writable: Boolean(desc && desc.writable),
        configurable: Boolean(desc && desc.configurable),
        spoofSucceeded,
        version: window.__SPORE_PREVIEW_AGENT__?.version || "",
        bridgeNonce: window.__SPORE_PREVIEW_AGENT__?.bridgeNonce || "",
      };
    });
    const settledBefore = await page.evaluate(() => window.__SPORE_PREVIEW_AGENT__.waitSettled({ timeoutMs: 2000, quietMs: 40 }));
    await page.click('nav button[data-route="/wallet"]');
    const settledAfter = await page.evaluate(() => window.__SPORE_PREVIEW_AGENT__.waitSettled({ timeoutMs: 2000, quietMs: 40 }));
    const liveEval = await page.evaluate(() =>
      window.__SPORE_PREVIEW_AGENT__.evaluateClaims([
        { kind: "route_is", route: "/wallet" },
        { kind: "animations_settled" },
        { kind: "no_horizontal_overflow", maxPx: 1 },
        { kind: "min_touch_target", minPx: 24 },
        { kind: "text_present", text: "Wallet Screen" },
        { kind: "zero_console_errors" },
        { kind: "ram_clean" },
      ])
    );
    const tamperDefeated =
      tamperAudit.frozen &&
      !tamperAudit.writable &&
      !tamperAudit.configurable &&
      !tamperAudit.spoofSucceeded &&
      tamperAudit.version === "spore-preview-agent-v2" &&
      Boolean(headerNonce) &&
      tamperAudit.bridgeNonce === headerNonce;
    return {
      skipped: false,
      ok: Boolean(settledBefore.ok && settledAfter.ok && liveEval.ok && tamperDefeated),
      tamperDefeated,
      nonceMatched: Boolean(headerNonce && tamperAudit.bridgeNonce === headerNonce),
      settledBeforeMs: settledBefore.waitedMs,
      settledAfterMs: settledAfter.waitedMs,
      passed: liveEval.passed,
      total: liveEval.total,
      route: liveEval.snapshot?.navigation?.hash || liveEval.snapshot?.navigation?.pathname,
    };
  } finally {
    await browser.close();
  }
}

async function main() {
  const { target, outPath, withBrowser } = parseArgs(process.argv.slice(2));
  const tStart = performance.now();
  const checks = [];

  const arenaHtml = await getText(target, "/app/ram-xray-arena/");
  check(
    checks,
    "showcase_ram_xray_arena_html",
    arenaHtml.status === 200 && arenaHtml.text.includes("RAM X-Ray Arena") && arenaHtml.text.includes('data-spore-preview-claims="1"'),
    { status: arenaHtml.status, ms: arenaHtml.ms }
  );

  const peachHtml = await getText(target, "/app/peach-claims-demo/");
  check(
    checks,
    "showcase_peach_claims_demo_html",
    peachHtml.status === 200 && peachHtml.text.includes("Peach Claims") && peachHtml.text.includes('data-spore-preview-claims="1"'),
    { status: peachHtml.status, ms: peachHtml.ms }
  );

  const cleanScan = await postJson(target, "/api/ram-xray/scan?box=ram-xray-arena", { windowMiB: 2 });
  check(
    checks,
    "linux73_blind_ram_scan_clean",
    cleanScan.status === 200 &&
      cleanScan.json?.ok === true &&
      cleanScan.json?.totalMemoryBytes === 67_108_864 &&
      Number(cleanScan.json?.ramScan?.nonZeroPages || 0) > 100 &&
      Number(cleanScan.json?.ramScan?.processes?.length || 0) >= 3 &&
      cleanScan.json?.decision?.vmState === "Running" &&
      cleanScan.json?.decision?.bitproof?.multiplies === 0 &&
      Number(cleanScan.json?.decision?.bitproof?.modelBytes || 99999) <= 8192,
    {
      ms: cleanScan.ms,
      scanMs: cleanScan.json?.ramScan?.scanMs,
      nonZeroPages: cleanScan.json?.ramScan?.nonZeroPages,
      processesFound: cleanScan.json?.ramScan?.processes?.length,
      bitproofBytes: cleanScan.json?.decision?.bitproof?.modelBytes,
    }
  );

  const rootkitScan = await postJson(target, "/api/ram-xray/scan?box=ram-xray-arena", {
    windowMiB: 2,
    simulateAttack: "hidden-rootkit",
  });
  check(
    checks,
    "hidden_rootkit_bitproof_freeze_and_ed25519_receipt",
    rootkitScan.status === 200 &&
      rootkitScan.json?.ok === true &&
      rootkitScan.json?.decision?.frozen === true &&
      rootkitScan.json?.decision?.receiptSigned === true &&
      rootkitScan.json?.decision?.crossView?.consistent === false &&
      Number(rootkitScan.json?.decision?.crossView?.hiddenProcesses?.length || 0) >= 1 &&
      Number(rootkitScan.json?.decision?.crossView?.privEscalations?.length || 0) >= 1 &&
      Boolean(rootkitScan.json?.signedReceipt?.entryHash),
    {
      ms: rootkitScan.ms,
      freezeMs: rootkitScan.json?.decision?.freezeMs,
      receiptHash: rootkitScan.json?.signedReceipt?.entryHash?.slice(0, 16),
    }
  );

  const xorScan = await postJson(target, "/api/ram-xray/scan?box=ram-xray-arena", {
    windowMiB: 2,
    simulateAttack: "xor-secret-exfil",
  });
  check(
    checks,
    "page_ifc_xor_secret_exfil_blocked",
    xorScan.status === 200 &&
      xorScan.json?.ok === true &&
      xorScan.json?.pageIfcResult?.tainted === true &&
      xorScan.json?.pageIfcResult?.egressAllowed === false &&
      xorScan.json?.decision?.frozen === true,
    {
      ms: xorScan.ms,
      encoding: xorScan.json?.pageIfcResult?.hits?.[0]?.encoding,
      freezeMs: xorScan.json?.decision?.freezeMs,
    }
  );

  const shadowMal = await postJson(target, "/api/ram-xray/speculate?box=ram-xray-arena", { mode: "malicious" });
  const shadowBenign = await postJson(target, "/api/ram-xray/speculate?box=ram-xray-arena", { mode: "benign" });
  check(
    checks,
    "shadow_fork_speculation_malicious_and_benign",
    shadowMal.status === 200 &&
      shadowMal.json?.verdict === "CONFIRMED_MALICIOUS" &&
      shadowMal.json?.canaryTainted === true &&
      shadowBenign.status === 200 &&
      shadowBenign.json?.verdict === "BENIGN_CLEARED" &&
      shadowBenign.json?.canaryTainted === false,
    {
      malMs: shadowMal.json?.speculationMs,
      benignMs: shadowBenign.json?.speculationMs,
    }
  );

  const structBench = await postJson(target, "/api/ram-xray/bench", {
    trainSeeds: 20,
    testSeeds: 80,
    processCount: 60,
  });
  check(
    checks,
    "blind_100_seed_randomized_struct_int8_bench",
    structBench.status === 200 &&
      structBench.json?.ok === true &&
      structBench.json?.within43KbCap === true &&
      Number(structBench.json?.f1 || 0) >= 0.98,
    {
      modelBytes: structBench.json?.modelBytes,
      trainMs: structBench.json?.trainMs,
      avgScanMsPerVm: structBench.json?.avgScanMsPerVm,
      f1: structBench.json?.f1,
      tp: structBench.json?.tp,
      fp: structBench.json?.fp,
      fn: structBench.json?.fn,
    }
  );

  const immune = await postJson(target, "/api/ram-xray/immune-patch?box=ram-xray-arena", {
    signature: "novel_bpf_door_sig",
  });
  check(
    checks,
    "immune_hot_patch_zero_fp_verified",
    immune.status === 200 &&
      immune.json?.promoted === true &&
      immune.json?.hotSwappedLive === true &&
      immune.json?.catchRate === 1 &&
      immune.json?.falsePositives === 0 &&
      immune.json?.multiplies === 0 &&
      Number(immune.json?.modelBytes || 99999) <= 8192,
    {
      modelBytes: immune.json?.modelBytes,
      durationMs: immune.json?.durationMs,
      certPrefix: immune.json?.certificateSha256?.slice(0, 16),
    }
  );

  const immunePoison = await postJson(target, "/api/ram-xray/immune-patch?box=ram-xray-arena", {
    signature: "status",
  });
  check(
    checks,
    "redteam_immune_patch_rejects_generic_stopword",
    immunePoison.status === 200 &&
      immunePoison.json?.promoted === false &&
      immunePoison.json?.reason === "signature_specificity_rejected",
    {
      promoted: immunePoison.json?.promoted,
      reason: immunePoison.json?.reason,
    }
  );

  const stickyFreezeProbe = await postJson(target, "/api/ram-xray/scan?box=ram-xray-arena", {
    windowMiB: 2,
    simulateAttack: "none",
    enforceStickyFreeze: true,
  });
  const spoofWhileFrozen = await postJson(target, "/api/preview/claims", {
    box: "ram-xray-arena",
    snapshot: {
      box: "ram-xray-arena",
      navigation: { pathname: "/" },
      animation: { activeAnimations: 0, pendingTransitions: 0, inFlightFetches: 0, settled: true },
      layout: { horizontalOverflowPx: 0, minTouchTargetPx: 44 },
      diagnostics: { consoleErrors: 0, duplicateFetches: 0 },
      text: "Spoofed clean",
      ramClean: true,
      ramFrozen: false,
    },
  });
  const rewindRes = await postJson(target, "/api/ram-xray/rewind?box=ram-xray-arena", {});
  check(
    checks,
    "redteam_sticky_freeze_defeats_spoof_until_rewind",
    stickyFreezeProbe.status === 200 &&
      stickyFreezeProbe.json?.decision?.frozen === true &&
      stickyFreezeProbe.json?.decision?.action === "frozen_awaiting_rewind" &&
      spoofWhileFrozen.status === 200 &&
      spoofWhileFrozen.json?.gateState === "killed" &&
      rewindRes.status === 200 &&
      rewindRes.json?.ramFrozen === false,
    {
      stickyAction: stickyFreezeProbe.json?.decision?.action,
      spoofGateState: spoofWhileFrozen.json?.gateState,
      rewound: rewindRes.json?.ramFrozen === false,
    }
  );

  const claimsPass = await postJson(target, "/api/preview/claims", { box: "peach-claims-demo" });
  const claimsUnsettled = await postJson(target, "/api/preview/claims", {
    box: "peach-claims-demo",
    snapshot: {
      box: "peach-claims-demo",
      navigation: { pathname: "/" },
      animation: { activeAnimations: 1, pendingTransitions: 0, inFlightFetches: 0, settled: false },
      layout: { horizontalOverflowPx: 0, minTouchTargetPx: 36 },
      diagnostics: { consoleErrors: 0, duplicateFetches: 0 },
      text: "Peach Claims",
      ramClean: true,
      ramFrozen: false,
    },
  });
  const claimsFrozen = await postJson(target, "/api/preview/claims", {
    box: "peach-claims-demo",
    snapshot: {
      box: "peach-claims-demo",
      navigation: { pathname: "/" },
      animation: { activeAnimations: 0, pendingTransitions: 0, inFlightFetches: 0, settled: true },
      layout: { horizontalOverflowPx: 0, minTouchTargetPx: 36 },
      diagnostics: { consoleErrors: 0, duplicateFetches: 0 },
      text: "Peach Claims",
      ramClean: false,
      ramFrozen: true,
    },
  });
  check(
    checks,
    "peach_preview_claims_gate_states",
    claimsPass.status === 200 &&
      claimsPass.json?.ok === true &&
      claimsPass.json?.gateState === "ready_for_human" &&
      claimsUnsettled.json?.gateState === "building" &&
      claimsFrozen.json?.gateState === "killed",
    {
      passed: claimsPass.json?.passed,
      total: claimsPass.json?.total,
      evaluatedMs: claimsPass.json?.evaluatedMs,
    }
  );

  const mcpClaim = await postJson(target, "/mcp?box=peach-claims-demo", {
    jsonrpc: "2.0",
    id: 91,
    method: "tools/call",
    params: {
      name: "preview_claim",
      arguments: {
        route: "/",
        claims: [
          { kind: "route_is", route: "/" },
          { kind: "animations_settled" },
          { kind: "no_horizontal_overflow", maxPx: 1 },
          { kind: "min_touch_target", minPx: 24 },
          { kind: "ram_clean" },
        ],
      },
    },
  });
  const mcpClaimData = mcpClaim.json?.result?.structuredContent || null;
  check(
    checks,
    "live_mcp_preview_claims_out_of_realm",
    mcpClaim.status === 200 &&
      mcpClaimData?.ok === true &&
      mcpClaimData?.gateState === "ready_for_human" &&
      mcpClaimData?.evaluationRealm === "host-out-of-realm",
    {
      ms: mcpClaim.ms,
      gateState: mcpClaimData?.gateState,
      evaluationRealm: mcpClaimData?.evaluationRealm,
      passed: mcpClaimData?.passed,
      total: mcpClaimData?.total,
    }
  );

  const blkProbe = await postJson(target, "/api/blk/probe?box=ram-xray-arena", {});
  check(
    checks,
    "live_linux73_mnt_blk_merkle_pread",
    blkProbe.status === 200 &&
      blkProbe.json?.ok === true &&
      blkProbe.json?.exitCode === 0 &&
      String(blkProbe.json?.stdout || "").includes("SPORE-LAZY-SDK:spore-mobile-uikit-sysroot-v1:page=0") &&
      Number(blkProbe.json?.stats?.bytesFetched || 0) >= 4096 &&
      Number(blkProbe.json?.stats?.savingsRatio || 0) >= 0.99,
    {
      ms: blkProbe.ms,
      exitCode: blkProbe.json?.exitCode,
      bytesFetched: blkProbe.json?.stats?.bytesFetched,
      savingsRatio: blkProbe.json?.stats?.savingsRatio,
    }
  );

  const lazySdk = await postJson(target, "/api/lazy-sdk/bench", {
    totalBytes: 16 * 1024 * 1024,
    symbolCount: 256,
    callCount: 8,
  });
  check(
    checks,
    "lazy_sdk_4kb_demand_paging",
    lazySdk.status === 200 &&
      lazySdk.json?.ok === true &&
      lazySdk.json?.mount?.eagerBytesFetched === 0 &&
      lazySdk.json?.stats?.bytesFetched === 32_768 &&
      lazySdk.json?.warmHit?.fromCache === true &&
      Number(lazySdk.json?.stats?.savingsRatio || 0) >= 0.99,
    {
      mountMs: lazySdk.json?.mount?.mountMs,
      totalSdkBytes: lazySdk.json?.stats?.totalSdkBytes,
      bytesFetched: lazySdk.json?.stats?.bytesFetched,
      savingsRatio: lazySdk.json?.stats?.savingsRatio,
      cacheHits: lazySdk.json?.stats?.cacheHits,
    }
  );

  let browserCheck = null;
  if (withBrowser) {
    browserCheck = await runBrowserBridgeCheck(target);
    check(checks, "live_browser_preview_bridge_navigation_and_settle", browserCheck.skipped || browserCheck.ok, browserCheck);
  }

  const failed = checks.filter((c) => !c.pass);
  const receipt = {
    ok: failed.length === 0,
    target,
    timestamp: new Date().toISOString(),
    totalDurationMs: Math.round((performance.now() - tStart) * 100) / 100,
    passedCount: checks.length - failed.length,
    totalChecks: checks.length,
    failedCount: failed.length,
    checks,
  };

  if (outPath) {
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(receipt, null, 2) + "\n");
  }

  console.log(JSON.stringify(receipt, null, 2));
  if (!receipt.ok) {
    process.exit(1);
  }
}

await main();
