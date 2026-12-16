import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  normalizeGitSha,
  verifyBuildImprintSeal,
  verifyMonotonicDeployCas,
} from "../src/deploy-cas.mjs";
import { collectSiteSourceImprint, resolveHeadGitSha, sealBuildImprint } from "./seal-build-imprint.mjs";
import { runLiveScrollClaimCheck } from "./verify-scroll-claim.mjs";

const SLASH = String.fromCharCode(47);
const DEFAULT_ORIGIN = `https:${SLASH}${SLASH}spore.customer0.dev`;
const DEFAULT_ACCOUNT_ID = "29db7c74093386544fed8046ef083a4b";
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function gitBin() {
  return fs.existsSync("/opt/homebrew/bin/git") ? "/opt/homebrew/bin/git" : "git";
}

function sha256File(filePath) {
  if (!fs.existsSync(filePath)) {
    return "";
  }
  return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function isGitAncestor(ancestorSha, descendantSha, cwd = REPO_ROOT) {
  const res = spawnSync(gitBin(), ["merge-base", "--is-ancestor", ancestorSha, descendantSha], {
    cwd,
    stdio: "ignore",
  });
  return res.status === 0;
}

function isWorkingTreeClean(cwd = REPO_ROOT) {
  const out = execFileSync(gitBin(), ["status", "--porcelain"], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
  return out.length === 0;
}

async function fetchLiveHealth(origin) {
  const res = await fetch(`${origin.replace(/\/+$/, "")}/health`, {
    headers: { "cache-control": "no-cache" },
  });
  const body = await res.json().catch(() => null);
  return {
    ok: res.ok && Boolean(body?.ok),
    status: res.status,
    versionId: res.headers.get("x-spore-version") || body?.versionId || "",
    gitSha: normalizeGitSha(res.headers.get("x-spore-git-sha") || body?.gitSha || ""),
    imprintSha: normalizeGitSha(res.headers.get("x-spore-imprint-sha") || body?.imprintSha || ""),
    body,
  };
}

export async function runCasPreflight({
  repoRoot = REPO_ROOT,
  origin = DEFAULT_ORIGIN,
  allowDirty = false,
  fetchHealth = fetchLiveHealth,
  checkAncestor = (a, b) => isGitAncestor(a, b, repoRoot),
} = {}) {
  if (!allowDirty && !isWorkingTreeClean(repoRoot)) {
    return {
      ok: false,
      status: 409,
      code: "DIRTY_WORKTREE",
      error: "Refusing deploy from dirty git working tree. Commit cleanly first.",
    };
  }

  const headSha = resolveHeadGitSha(repoRoot);
  const live = await fetchHealth(origin);
  if (!live.ok) {
    return {
      ok: false,
      status: 503,
      code: "LIVE_HEALTH_UNREACHABLE",
      error: `Failed to read live /health from ${origin} (HTTP ${live.status}).`,
    };
  }

  const cas = await verifyMonotonicDeployCas({
    liveGitSha: live.gitSha,
    candidateGitSha: headSha,
    isAncestor: checkAncestor,
  });
  if (!cas.ok) {
    return cas;
  }

  const liveSourceImprint = await collectSiteSourceImprint(repoRoot);
  const distImprintPath = path.join(repoRoot, "site", "dist", "imprint.json");
  const distManifest = fs.existsSync(distImprintPath)
    ? JSON.parse(fs.readFileSync(distImprintPath, "utf8"))
    : null;
  let vendorImprintSha = "";
  const vendorImprintPath = path.join(repoRoot, "vendor", "build-imprint.mjs");
  if (fs.existsSync(vendorImprintPath)) {
    const txt = fs.readFileSync(vendorImprintPath, "utf8");
    const m = txt.match(/"sourceImprintSha"\s*:\s*"([a-f0-9]+)"/i);
    vendorImprintSha = m ? m[1] : "";
  }
  const seal = verifyBuildImprintSeal({
    expectedSourceImprintSha: liveSourceImprint.sourceImprintSha,
    distImprintManifest: distManifest,
    ssrImprintSha: vendorImprintSha,
    actualSsrSha256: sha256File(path.join(repoRoot, "vendor", "site-ssr.mjs")),
    actualDistIndexSha256: sha256File(path.join(repoRoot, "site", "dist", "index.html")),
  });
  if (!seal.ok) {
    return seal;
  }

  return {
    ok: true,
    status: 200,
    headSha,
    liveGitSha: live.gitSha,
    liveVersionId: live.versionId,
    sourceImprintSha: seal.sourceImprintSha,
  };
}

async function verifyLiveDeployment({ origin, repoRoot = REPO_ROOT }) {
  const headSha = resolveHeadGitSha(repoRoot);
  const expectedImprint = await collectSiteSourceImprint(repoRoot);
  const live = await fetchLiveHealth(origin);
  if (!live.ok) {
    throw new Error(`Live /health check failed (HTTP ${live.status}).`);
  }
  if (!live.gitSha || live.gitSha !== normalizeGitSha(headSha)) {
    throw new Error(`Live x-spore-git-sha mismatch: expected ${headSha.slice(0, 12)}, got ${live.gitSha.slice(0, 12) || "missing"}.`);
  }
  if (!live.imprintSha || live.imprintSha !== normalizeGitSha(expectedImprint.sourceImprintSha)) {
    throw new Error(
      `Live x-spore-imprint-sha mismatch: expected ${expectedImprint.sourceImprintSha.slice(0, 12)}, got ${live.imprintSha.slice(0, 12) || "missing"}.`,
    );
  }
  const scrollReport = await runLiveScrollClaimCheck({ origin });
  if (!scrollReport.ok) {
    throw new Error(`Live Preview Claims scroll gate failed: ${JSON.stringify(scrollReport.results)}`);
  }
  return {
    ok: true,
    versionId: live.versionId,
    gitSha: live.gitSha,
    imprintSha: live.imprintSha,
    scrollRoutesVerified: scrollReport.results.length,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = new Set(process.argv.slice(2));
  const origin = process.argv.find((a) => a.startsWith("--origin="))?.slice("--origin=".length) || DEFAULT_ORIGIN;
  const allowDirty = args.has("--allow-dirty");
  const dryRun = args.has("--dry-run") || process.env.DRY_RUN === "1";
  const verifyOnly = args.has("--verify-live");
  const reSeal = args.has("--seal");

  if (verifyOnly) {
    const verified = await verifyLiveDeployment({ origin });
    console.log(JSON.stringify({ mode: "verify-live", ...verified }, null, 2));
    process.exit(0);
  }

  if (reSeal) {
    await sealBuildImprint(REPO_ROOT);
  }

  const preflight = await runCasPreflight({ repoRoot: REPO_ROOT, origin, allowDirty });
  if (!preflight.ok) {
    console.error(JSON.stringify(preflight, null, 2));
    process.exit(1);
  }

  const targetAccountId = String(process.env.SPORE_ACCOUNT_ID || DEFAULT_ACCOUNT_ID).trim();
  if (targetAccountId !== DEFAULT_ACCOUNT_ID && process.env.ALLOW_NON_PROD_ACCOUNT !== "1") {
    console.error(`Refusing deploy to non-prod account ${targetAccountId}; expected ${DEFAULT_ACCOUNT_ID}.`);
    process.exit(1);
  }
  const deployArgs = ["wrangler", "deploy", ...(dryRun ? ["--dry-run"] : [])];
  const res = spawnSync("npx", deployArgs, {
    cwd: REPO_ROOT,
    stdio: "inherit",
    env: {
      ...process.env,
      CLOUDFLARE_ACCOUNT_ID: targetAccountId,
    },
  });
  if (res.status !== 0) {
    process.exit(res.status || 1);
  }

  if (!dryRun) {
    const verified = await verifyLiveDeployment({ origin });
    console.log(JSON.stringify({ mode: "cas-deploy", preflight, verified }, null, 2));
  } else {
    console.log(JSON.stringify({ mode: "cas-deploy-dry-run", preflight }, null, 2));
  }
}
