import { execFile, execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { readWranglerConfig } from "../src/box-preview.mjs";
import { PACK_READER_LIMITS } from "../src/git-pack-reader.mjs";
import { findUnresolvedImport } from "../src/preview-build.mjs";
import { PREBUILT_PREFIX, readPrebuiltEntries, sha256Hex } from "../src/preview-prebuilt.mjs";
import { buildPreviewModuleGraph } from "../src/preview-modules.mjs";

const ACCOUNT_ID = "29db7c74093386544fed8046ef083a4b";
const PREVIEW_PATH = "/apps/acoyfellow/spore/?stay";

export function readCommittedFiles(root, limits = PACK_READER_LIMITS) {
  const listing = execFileSync("git", ["ls-tree", "-r", "-l", "-z", "HEAD"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const files = new Map();
  let total = 0;
  for (const line of listing.split("\0")) {
    const [, size, name] = /^100\d+ blob [0-9a-f]+ +(\d+)\t(.+)$/s.exec(line) || [];
    if (!name || name.startsWith(".spore/") || Number(size) > limits.fileBytes) {continue;}
    total += Number(size);
    files.set(name, readFileSync(path.join(root, name)));
  }
  if (files.size > limits.files || total > limits.totalBytes) {throw new Error(`The repo no longer fits in a workspace: ${files.size} files, ${total} bytes`);}
  return files;
}

export async function readStoredFile(root, sha256, attempts = 3) {
  const folder = await mkdtemp(path.join(tmpdir(), "spore-pinned-"));
  const file = path.join(folder, sha256);
  try {
    await promisify(execFile)(path.join(root, "node_modules/.bin/wrangler"), ["r2", "object", "get", `spore-bins/${PREBUILT_PREFIX}${sha256}`, "--file", file, "--remote"], {
      cwd: root,
      env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID || ACCOUNT_ID },
    });
    return await readFile(file);
  } catch (error) {
    if (attempts <= 1) {throw error;}
    return readStoredFile(root, sha256, attempts - 1);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function loadPinnedModules({ root, workspace, config, readStored }) {
  const assets = config?.assets?.directory ? `${config.assets.directory.replace(/^\.\/|\/+$/g, "")}/` : "";
  const entries = readPrebuiltEntries(workspace).filter(({ path: name }) => !assets || !name.startsWith(assets));
  return new Map(await Promise.all(entries.map(async ({ path: name, sha256 }) => {
    const local = await readFile(path.join(root, name)).catch(() => null);
    if (local && (await sha256Hex(local)) === sha256) {return [name, local];}
    const stored = await readStored(root, sha256).catch((error) => {throw new Error(`The pinned file ${name} could not be read from storage`, { cause: error });});
    if ((await sha256Hex(stored)) !== sha256) {throw new Error(`The stored copy of ${name} does not match its sha256`);}
    return [name, stored];
  })));
}

export async function buildSelfPreview(root, { readStored = readStoredFile } = {}) {
  const workspace = readCommittedFiles(root);
  const config = readWranglerConfig(workspace);
  const main = String(config?.main || "").replace(/^\.\//, "");
  if (!workspace.has(main)) {throw new Error("wrangler.jsonc has no committed main file");}
  const prebuilt = await loadPinnedModules({ root, workspace, config, readStored });
  const graph = await buildPreviewModuleGraph(workspace, main, { rules: config.rules, prebuilt });
  const missing = findUnresolvedImport(graph);
  if (missing) {throw new Error(missing);}
  return { files: workspace.size, modules: Object.keys(graph.modules).length };
}

export function findReleaseProblem({ commit, isMain, health, status, headers }) {
  if (health?.gitSha !== commit) {return `/health reports commit ${health?.gitSha || "unknown"} instead of ${commit}`;}
  const fallback = headers.get("x-spore-preview-fallback");
  if (fallback) {return `Spore's preview fell back (${fallback}): ${headers.get("x-spore-preview-reason") || "no reason given"}`;}
  const mode = headers.get("x-spore-preview-mode");
  if (status !== 200 || mode !== "worker-js") {return `Spore's preview returned HTTP ${status} in mode ${mode || "unknown"}`;}
  const sync = headers.get("x-spore-workspace-sync") || "unknown";
  if (isMain && !new RegExp(`^(?:current|synced) ${commit.slice(0, 12)}\\b`).test(sync)) {return `Spore's preview is not on commit ${commit.slice(0, 12)}: ${sync}`;}
  return "";
}

export async function verifySelfPreview({ origin, commit, isMain = true, attempts = 12, waitMs = 5000, fetchImpl = fetch }) {
  let problem = "";
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (attempt > 1) {await delay(waitMs);}
    try {
      const options = { headers: { "cache-control": "no-cache" }, redirect: "manual", signal: AbortSignal.timeout(30_000) };
      const health = await (await fetchImpl(`${origin}/health`, options)).json();
      const response = await fetchImpl(`${origin}${PREVIEW_PATH}`, options);
      await response.body?.cancel();
      problem = findReleaseProblem({ commit, isMain, health, status: response.status, headers: response.headers });
    } catch (error) {
      problem = `Could not check the live preview: ${String(error?.message || error)}`;
    }
    if (!problem) {return { attempt, commit };}
  }
  throw new Error(problem);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { files, modules } = await buildSelfPreview(process.cwd());
    console.log(`[self-preview] Spore's own preview builds: ${files} files, ${modules} modules`);
  } catch (error) {
    console.error(`[self-preview] Spore can no longer preview itself: ${String(error?.message || error)}`);
    process.exitCode = 1;
  }
}
