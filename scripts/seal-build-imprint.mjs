import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readWranglerConfig } from "../src/box-preview.mjs";
import { computeSiteBuildImprint } from "../src/deploy-cas.mjs";
import { hashSettings } from "../src/deploy-settings.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function gitBin() {
  return fs.existsSync("/opt/homebrew/bin/git") ? "/opt/homebrew/bin/git" : "git";
}

export function resolveHeadGitSha(cwd = REPO_ROOT) {
  try {
    return execFileSync(gitBin(), ["rev-parse", "HEAD"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

function sha256File(filePath) {
  if (!fs.existsSync(filePath)) {
    return "";
  }
  return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function collectFilesRecursive(dir, relPrefix, out) {
  if (!fs.existsSync(dir)) {
    return;
  }
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      collectFilesRecursive(abs, rel, out);
    } else if (entry.isFile()) {
      out.set(rel, new Uint8Array(fs.readFileSync(abs)));
    }
  }
}

export async function collectSiteSourceImprint(repoRoot = REPO_ROOT) {
  const siteRoot = path.join(repoRoot, "site");
  const files = new Map();
  collectFilesRecursive(path.join(siteRoot, "src"), "site/src", files);
  collectFilesRecursive(path.join(siteRoot, "public"), "site/public", files);
  for (const extra of ["index.html", "package.json", "vite.config.ts", "vite.ssr.config.ts"]) {
    const abs = path.join(siteRoot, extra);
    if (fs.existsSync(abs)) {
      files.set(`site/${extra}`, new Uint8Array(fs.readFileSync(abs)));
    }
  }
  return computeSiteBuildImprint(files);
}

export async function readDeploySettings(repoRoot = REPO_ROOT) {
  const file = path.join(repoRoot, "wrangler.jsonc");
  return hashSettings(fs.existsSync(file) ? readWranglerConfig(new Map([["wrangler.jsonc", fs.readFileSync(file)]])) : null);
}

export async function sealBuildImprint(repoRoot = REPO_ROOT) {
  const siteImprint = await collectSiteSourceImprint(repoRoot);
  const gitSha = resolveHeadGitSha(repoRoot);
  const ssrSha256 = sha256File(path.join(repoRoot, "vendor", "site-ssr.mjs"));
  const distIndexSha256 = sha256File(path.join(repoRoot, "site", "dist", "index.html"));
  const manifest = {
    schema: "spore.build-imprint.v1",
    gitSha,
    sourceImprintSha: siteImprint.sourceImprintSha,
    fileCount: siteImprint.fileCount,
    ssrSha256,
    distIndexSha256,
    settings: await readDeploySettings(repoRoot),
    builtAt: new Date().toISOString(),
  };

  fs.mkdirSync(path.join(repoRoot, "site", "dist"), { recursive: true });
  fs.mkdirSync(path.join(repoRoot, "vendor"), { recursive: true });
  fs.writeFileSync(path.join(repoRoot, "site", "dist", "imprint.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  const modSource = `export const BUILD_IMPRINT = Object.freeze(${JSON.stringify(manifest, null, 2)});\n`;
  fs.writeFileSync(path.join(repoRoot, "vendor", "build-imprint.mjs"), modSource);
  return manifest;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sealed = await sealBuildImprint(REPO_ROOT);
  console.log(
    `[seal-build-imprint] gitSha=${sealed.gitSha.slice(0, 12) || "none"} sourceImprint=${sealed.sourceImprintSha.slice(0, 12)} files=${sealed.fileCount} ssr=${sealed.ssrSha256.slice(0, 12)}`,
  );
}
