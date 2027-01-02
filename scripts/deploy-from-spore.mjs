import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runCasPreflight } from "./cas-deploy.mjs";
import { verifySelfPreview } from "./check-self-preview.mjs";
import { verifyReleaseCheckout } from "./verify-release-receipt.mjs";

const SLASH = String.fromCharCode(47);
const HTTPS = `https:${SLASH}${SLASH}`;
export const CANONICAL_SPORE_REPO_URL = `${HTTPS}spore.customer0.dev/acoyfellow/spore.git`;
export const CANONICAL_SPORE_ACCOUNT_ID = "29db7c74093386544fed8046ef083a4b";
export const CANONICAL_SPORE_ORIGIN = `${HTTPS}spore.customer0.dev`;

export function validateSporeDeployRepoUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || "").trim());
  } catch {
    return { ok: false, error: "SPORE_REPO_URL must be a valid HTTPS URL on spore.customer0.dev." };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "SPORE_REPO_URL must use https:." };
  }
  if (parsed.hostname.toLowerCase() !== "spore.customer0.dev") {
    return {
      ok: false,
      error: `Refusing to deploy from non-Spore host "${parsed.hostname}". Prod deploys must clone from spore.customer0.dev.`,
    };
  }
  if (!parsed.pathname.endsWith(".git") || parsed.pathname.includes("..")) {
    return { ok: false, error: "SPORE_REPO_URL must point to a canonical .git repository on spore.customer0.dev." };
  }
  return { ok: true, url: parsed.toString() };
}

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    stdio: "inherit",
    ...opts,
  });
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(" ")}`);
  }
}

function runCapture(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...opts,
  });
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(" ")}\n${res.stderr || res.stdout}`);
  }
  return String(res.stdout || "").trim();
}

async function verifyProdHealth(origin, checks = 3) {
  const results = [];
  for (let i = 0; i < checks; i += 1) {
    const healthRes = await fetch(`${origin}/health`, { headers: { "cache-control": "no-cache" } });
    const healthBody = await healthRes.json().catch(() => null);
    if (!healthRes.ok || !healthBody?.ok) {
      throw new Error(`Prod /health check ${i + 1}/${checks} failed (HTTP ${healthRes.status})`);
    }
    const sporesRes = await fetch(`${origin}/api/spores`, { headers: { "cache-control": "no-cache" } });
    if (!sporesRes.ok) {
      throw new Error(`Prod /api/spores check ${i + 1}/${checks} failed (HTTP ${sporesRes.status})`);
    }
    results.push({ attempt: i + 1, versionId: healthBody.versionId || null });
  }
  return results;
}

async function main() {
  const repoUrl = process.env.SPORE_REPO_URL || CANONICAL_SPORE_REPO_URL;
  const ref = String(process.env.SPORE_REF || "main").trim();
  const dryRun = process.env.DRY_RUN === "1" || process.argv.includes("--dry-run");
  const skipVerify = process.env.SKIP_VERIFY === "1";
  const accountId = String(process.env.SPORE_ACCOUNT_ID || CANONICAL_SPORE_ACCOUNT_ID).trim();
  if (accountId !== CANONICAL_SPORE_ACCOUNT_ID && process.env.ALLOW_NON_PROD_ACCOUNT !== "1") {
    throw new Error(`Refusing deploy to non-prod account ${accountId}; expected ${CANONICAL_SPORE_ACCOUNT_ID}.`);
  }

  const check = validateSporeDeployRepoUrl(repoUrl);
  if (!check.ok) {
    throw new Error(check.error);
  }
  if (!ref || /[\s~^:?*[\\]/.test(ref)) {
    throw new Error(`Invalid SPORE_REF: ${ref}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "spore-deploy-"));
  const env = {
    ...process.env,
    CLOUDFLARE_ACCOUNT_ID: accountId,
  };

  try {
    console.log(`[deploy-from-spore] cloning ${check.url} (ref=${ref}) into ${tmpDir}`);
    const cloneArgs = ["clone", "--branch", ref, "--single-branch"];
  if (process.env.SPORE_CLONE_REFERENCE) {
    cloneArgs.push("--reference", process.env.SPORE_CLONE_REFERENCE);
  }
  cloneArgs.push(check.url, tmpDir);
  run("git", cloneArgs, { env });
    const commitSha = runCapture("git", ["rev-parse", "HEAD"], { cwd: tmpDir, env });
    console.log(`[deploy-from-spore] checked out Spore commit ${commitSha}`);

    if (process.env.SPORE_RELEASE_RECEIPT) {
      const health = await fetch(`${CANONICAL_SPORE_ORIGIN}/health`, { headers: { "cache-control": "no-cache" } }).then((response) => response.json());
      const release = await verifyReleaseCheckout({ checkout: tmpDir, receiptFile: process.env.SPORE_RELEASE_RECEIPT, worker: health.versionId });
      if (!release.ok) {
        throw new Error(`Release receipt refused: ${release.error}`);
      }
      console.log(`[deploy-from-spore] release receipt ${release.receiptSha256} covers ${commitSha}: ${release.files} files, ${release.exceptions} accepted exceptions`);
    }

    run("npm", ["ci"], { cwd: tmpDir, env });
    run("npm", ["--prefix", "site", "ci"], { cwd: tmpDir, env });
    if (!skipVerify) {
      run("npm", ["run", "verify"], { cwd: tmpDir, env });
      run("npm", ["run", "test:workerd"], { cwd: tmpDir, env });
    } else {
      run("npm", ["run", "build"], { cwd: tmpDir, env });
    }
    run("node", ["scripts/check-self-preview.mjs"], { cwd: tmpDir, env });

    if (dryRun) {
      const preflight = await runCasPreflight({ repoRoot: tmpDir, origin: CANONICAL_SPORE_ORIGIN });
      if (!preflight.ok) {
        throw new Error(`CAS preflight rejected (${preflight.code || preflight.status}): ${preflight.error}`);
      }
      run("npx", ["wrangler", "deploy", "--dry-run"], { cwd: tmpDir, env });
      console.log(`[deploy-from-spore] DRY_RUN passed for Spore ${ref}@${commitSha}`);
      return;
    }

    const preflight = await runCasPreflight({ repoRoot: tmpDir, origin: CANONICAL_SPORE_ORIGIN });
    if (!preflight.ok) {
      throw new Error(`CAS preflight rejected (${preflight.code || preflight.status}): ${preflight.error}`);
    }
    const previous = await fetch(`${CANONICAL_SPORE_ORIGIN}/health`).then((response) => response.json()).catch(() => null);
    run("npx", ["wrangler", "deploy"], { cwd: tmpDir, env });
    let verified;
    let preview;
    try {
      preview = await verifySelfPreview({ origin: CANONICAL_SPORE_ORIGIN, commit: commitSha, isMain: ref === "main" });
      verified = await verifyProdHealth(CANONICAL_SPORE_ORIGIN, 3);
    } catch (error) {
      throw new Error(`${commitSha} is live but failed its checks. ${String(error?.message || error)}. To roll back: npx wrangler rollback ${previous?.versionId || "<previous version>"}`, { cause: error });
    }
    console.log(
      JSON.stringify(
        {
          ok: true,
          source: check.url,
          ref,
          commitSha,
          accountId,
          verified,
          preview,
        },
        null,
        2
      )
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  main().catch((err) => {
    console.error(`[deploy-from-spore] FAILED: ${String(err?.message || err)}`);
    process.exit(1);
  });
}
