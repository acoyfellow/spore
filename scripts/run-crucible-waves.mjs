import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { signCrucibleReceipt, verifyCrucibleReceipt } from "../src/crucible.mjs";
import { CRUCIBLE_WAVES_CATALOG } from "../src/crucible-waves.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
const RECEIPT_PATH = path.join(REPO, ".context", "crucible-waves-receipt.json");
const REPORT_PATH = path.join(REPO, ".context", "crucible-waves-report.md");

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function waitForWorkerd(baseUrl, child, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`wrangler dev exited early with code ${child.exitCode}`);
    }
    try {
      const res = await fetch(`${baseUrl}/api/version`);
      if (res.ok) {return;}
    } catch {}
    await sleep(250);
  }
  throw new Error(`Timed out waiting for workerd at ${baseUrl}`);
}

function measureBundleGzipMiB() {
  const out = execFileSync("npx", ["wrangler", "deploy", "--dry-run", "--outdir", "/tmp/crucible-waves/dry-run"], {
    cwd: REPO,
    encoding: "utf8",
    env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const m = /Total Upload:\s*([0-9.]+)\s*KiB\s*\/\s*gzip:\s*([0-9.]+)\s*KiB/i.exec(out);
  if (!m) {
    throw new Error(`Could not parse wrangler dry-run bundle size from output:\n${out.slice(0, 600)}`);
  }
  const rawKiB = Number(m[1]);
  const gzipKiB = Number(m[2]);
  return {
    rawKiB,
    gzipKiB,
    gzipMiB: Number((gzipKiB / 1024).toFixed(3)),
    underLimit: gzipKiB / 1024 < 9.0,
  };
}

async function verifySpinBlueprintNoOverflow(baseUrl) {
  const browser = await chromium.launch({ channel: "chrome" });
  const checks = [];
  const viewports = [
    { label: "desktop-1440", width: 1440, height: 900, mobile: false },
    { label: "mobile-390", width: 390, height: 844, mobile: true },
  ];

  try {
    for (const vp of viewports) {
      const page = await browser.newPage({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.mobile,
        isMobile: vp.mobile,
        serviceWorkers: "block",
      });
      page.setDefaultTimeout(20_000);

      await page.goto(`${baseUrl}/app/crucible/`, { waitUntil: "domcontentloaded" });
      await page.locator("button[data-spin]").first().waitFor({ state: "visible" });
      await page.locator("button[data-spin]").first().click();
      await page.waitForFunction(() => {
        const pre = document.getElementById("spin-json");
        return pre && pre.textContent && pre.textContent.length > 80;
      });
      const crucibleMeasure = await page.evaluate(() => {
        const pre = document.getElementById("spin-json");
        const preRect = pre ? pre.getBoundingClientRect() : null;
        return {
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          bodyScrollWidth: document.body.scrollWidth,
          preRight: preRect ? Math.round(preRect.right) : 0,
          preTextLen: pre ? pre.textContent.length : 0,
          ok: document.documentElement.scrollWidth <= window.innerWidth && (!preRect || Math.round(preRect.right) <= window.innerWidth + 1),
        };
      });
      checks.push({ page: "/app/crucible/", viewport: vp.label, ...crucibleMeasure });

      await page.goto(`${baseUrl}/app/ghost/`, { waitUntil: "domcontentloaded" });
      await page.locator("#btn-spin-random").waitFor({ state: "visible" });
      await page.locator("#btn-spin-random").click();
      await page.waitForFunction(() => {
        const pre = document.getElementById("spin-triage");
        return pre && pre.textContent && pre.textContent.includes("Crucible Dossier");
      });
      const ghostMeasure = await page.evaluate(() => {
        const pre = document.getElementById("spin-triage");
        const preRect = pre ? pre.getBoundingClientRect() : null;
        return {
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          bodyScrollWidth: document.body.scrollWidth,
          preRight: preRect ? Math.round(preRect.right) : 0,
          preTextLen: pre ? pre.textContent.length : 0,
          ok: document.documentElement.scrollWidth <= window.innerWidth && (!preRect || Math.round(preRect.right) <= window.innerWidth + 1),
        };
      });
      checks.push({ page: "/app/ghost/", viewport: vp.label, ...ghostMeasure });

      await page.close();
    }
  } finally {
    await browser.close();
  }

  return {
    allPassed: checks.every((c) => c.ok),
    checks,
  };
}

function keyMetricSummary(exp) {
  const m = exp.metrics || {};
  if (exp.slug === "smuggle") {return `-${m.leakedBitsReductionPct}% leaked bits (${m.controlBitsLeaked} -> ${m.treatmentBitsLeaked}), overhead ${m.benignOverheadPct}%`;}
  if (exp.slug === "glassroom") {return `${m.treatmentBlocked}/${m.corpusSize} blocked (ctrl ${m.controlBlocked}/${m.corpusSize}), ${m.membraneOverheadMs}ms RPC, LOADER=${m.loaderLiveVerified ? (m.loaderEgressBlocked ? "egress-blocked" : "egress-open") : "unbound"}`;}
  if (exp.slug === "snapwarp") {return `${m.coldHydrateSpeedupX}x faster hydrate (${m.controlMs}ms -> ${m.treatmentMs}ms), RAM ${Math.round(m.peakBootRamRatio * 100)}%`;}
  if (exp.slug === "polyglot-siege") {return `${m.treatmentEmittedInjections}/${m.injectionPayloads} injections emitted, -${m.retryTokenReductionPct}% tokens`;}
  if (exp.slug === "specfork") {return `${m.speedupX}x faster (${m.controlMs}ms -> ${m.treatmentMs}ms), orphans=${m.orphanedLosers}, DO=${m.executedInDo}`;}
  if (exp.slug === "simd-pack") {return `${m.throughputSpeedupX}x (${m.controlMs}ms -> ${m.treatmentMs}ms), parity=${m.byteParityExact}`;}
  if (exp.slug === "timechain") {return `step ${m.foundStep}/${m.totalSteps} in ${m.treatmentRestores} restores (${m.speedupX}x faster), ${m.totalDeltaMiB} MiB`;}
  if (exp.slug === "edge-build-farm") {return `${m.incrementalSpeedupX}x incr (${m.controlMs}ms -> ${m.treatmentMs}ms), rebuilt=${m.rebuiltOnEdit}/${m.modules}, DO=${m.executedInDo}`;}
  if (exp.slug === "live-shadow-canary") {return `${m.caughtMutants}/${m.mutantsTested} mutants caught, leaks=${m.leakedSideEffects}, +${m.addedProdPathMs}ms`;}
  return JSON.stringify(m);
}

function renderLedgerTable(results) {
  const header = [
    "| Wave | Slug | Pillar | Verdict | Key Measured Result | Wall (ms) |",
    "| ---: | :--- | :--- | :--- | :--- | ---: |",
  ];
  const rows = results.map(
    (r) => `| ${r.wave} | ${r.slug} | ${r.pillar} | **${r.verdict.toUpperCase()}** | ${keyMetricSummary(r)} | ${r.wallMs} |`
  );
  return [...header, ...rows].join("\n");
}

async function verifySavedReceipt() {
  if (!fs.existsSync(RECEIPT_PATH)) {
    throw new Error(`Missing Crucible waves receipt: ${RECEIPT_PATH}`);
  }
  const receipt = JSON.parse(fs.readFileSync(RECEIPT_PATH, "utf8"));
  const sig = await verifyCrucibleReceipt(receipt);
  if (!sig.ok) {
    throw new Error(`Crucible receipt verification failed: ${sig.error}`);
  }
  const p = receipt.payload;
  if (!p?.overflowProof?.allPassed) {
    throw new Error("Spin Blueprint horizontal overflow proof did not pass all viewports");
  }
  if (!p?.bundleSize?.underLimit || Number(p?.bundleSize?.gzipMiB) >= 9.0) {
    throw new Error(`Worker bundle gzip ${p?.bundleSize?.gzipMiB} MiB exceeds 9.0 MiB guard`);
  }
  if (!Array.isArray(p.experiments) || p.experiments.length !== 9) {
    throw new Error(`Expected 9 Crucible wave experiments, got ${p.experiments?.length}`);
  }
  for (const exp of p.experiments) {
    if (exp.verdict !== "pass" && exp.verdict !== "killed") {
      throw new Error(`Invalid verdict for ${exp.slug}: ${exp.verdict}`);
    }
  }
  console.log("VERIFIED CRUCIBLE WAVES 0-3 RECEIPT");
  console.log(`Receipt SHA-256 (Ed25519): ${receipt.payloadSha256}`);
  console.log(`Bundle Gzip: ${p.bundleSize.gzipMiB} MiB (${p.bundleSize.gzipKiB} KiB < 9.0 MiB guard)`);
  console.log(
    `Spin Blueprint Overflow Proof: ${p.overflowProof.checks
      .map((c) => `${c.page}@${c.viewport}=${c.scrollWidth}/${c.innerWidth}px`)
      .join(" | ")}`
  );
  console.log("");
  console.log(renderLedgerTable(p.experiments));
}

async function runAllWaves() {
  fs.mkdirSync("/tmp/crucible-waves", { recursive: true });
  const bundleSize = measureBundleGzipMiB();
  if (!bundleSize.underLimit) {
    throw new Error(`Worker gzip ${bundleSize.gzipMiB} MiB exceeded 9.0 MiB guard!`);
  }

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const persistDir = path.join("/tmp/crucible-waves", `workerd-${Date.now()}-${port}`);
  fs.mkdirSync(persistDir, { recursive: true });

  const safePath = `/opt/homebrew/bin:${process.env.PATH || ""}`;
  const child = spawn(
    "npx",
    [
      "wrangler",
      "dev",
      "--local",
      "--ip",
      "127.0.0.1",
      "--port",
      String(port),
      "--inspector-port",
      "0",
      "--persist-to",
      persistDir,
      "--show-interactive-dev-session=false",
    ],
    {
      cwd: REPO,
      detached: true,
      env: { ...process.env, PATH: safePath, CI: "1", WRANGLER_SEND_METRICS: "false" },
      stdio: ["ignore", "pipe", "pipe"],
    }
  );
  const logs = [];
  child.stdout.on("data", (d) => logs.push(String(d)));
  child.stderr.on("data", (d) => logs.push(String(d)));

  try {
    try {
      await waitForWorkerd(baseUrl, child, 45_000);
    } catch (err) {
      throw new Error(`${err.message}\n${logs.join("").slice(-2000)}`);
    }
    const overflowProof = await verifySpinBlueprintNoOverflow(baseUrl);
    if (!overflowProof.allPassed) {
      throw new Error(`Spin Blueprint overflow check failed: ${JSON.stringify(overflowProof, null, 2)}`);
    }

    const experiments = [];
    for (const item of CRUCIBLE_WAVES_CATALOG) {
      console.log(`[wave ${item.wave}] running ${item.slug} inside live workerd...`);
      const res = await fetch(`${baseUrl}/api/crucible/waves/${item.slug}/run`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(`Wave experiment ${item.slug} failed HTTP ${res.status}: ${JSON.stringify(data)}`);
      }
      experiments.push(data);
    }

    const payload = {
      schemaVersion: "crucible-waves-0-3-v1",
      generatedAt: new Date().toISOString(),
      bundleSize,
      overflowProof,
      passedCount: experiments.filter((e) => e.verdict === "pass").length,
      killedCount: experiments.filter((e) => e.verdict === "killed").length,
      experiments,
    };

    const receipt = await signCrucibleReceipt(payload);
    fs.mkdirSync(path.dirname(RECEIPT_PATH), { recursive: true });
    fs.writeFileSync(RECEIPT_PATH, `${JSON.stringify(receipt, null, 2)}\n`);

    const reportMd = [
      "# Spore Crucible Waves 0–3 — Live Verification Report",
      "",
      `- **Generated:** ${payload.generatedAt}`,
      `- **Signed Receipt SHA-256 (Ed25519):** \`${receipt.payloadSha256}\``,
      `- **Worker Bundle Gzip:** \`${bundleSize.gzipMiB} MiB\` (\`${bundleSize.gzipKiB} KiB\` / \`${bundleSize.rawKiB} KiB\` raw — strictly < 9.0 MiB)`,
      `- **Spin Blueprint Overflow Proof (Chrome):** ${overflowProof.checks.map((c) => `\`${c.page}@${c.viewport}\`: \`${c.scrollWidth}px/${c.innerWidth}px\``).join(" · ")}`,
      `- **Summary:** **${payload.passedCount} PASS** / **${payload.killedCount} KILLED** (honest real measurements, zero mocked wins)`,
      "",
      renderLedgerTable(experiments),
      "",
    ].join("\n");
    fs.writeFileSync(REPORT_PATH, reportMd);

    console.log("\n=== CRUCIBLE WAVES 0-3 COMPLETE ===");
    console.log(reportMd);
  } finally {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {}
    try {
      fs.rmSync(persistDir, { recursive: true, force: true });
    } catch {}
  }
}

if (process.argv.includes("--verify")) {
  await verifySavedReceipt();
} else {
  await runAllWaves();
}
