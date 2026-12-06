import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { runAdrGuards } from "./check-adr-guards.mjs";
import { runTestHygieneAudit } from "./check-test-hygiene.mjs";

const VERSION = "v0.1.0";
const CACHE_DIR = path.resolve(".cache/semguard-local");
const LOCAL_BIN = path.join(CACHE_DIR, "semguard");

function hasCmd(cmd) {
  const res = spawnSync(cmd, ["--version"], { stdio: "ignore" });
  return res.status === 0;
}

function resolveAsset() {
  const p = process.platform;
  const a = process.arch;
  if (p === "darwin" && a === "arm64") return "semguard-aarch64-apple-darwin.tar.gz";
  if (p === "darwin" && a === "x64") return "semguard-x86_64-apple-darwin.tar.gz";
  if (p === "linux" && a === "x64") return "semguard-x86_64-unknown-linux-musl.tar.gz";
  if (p === "linux" && a === "arm64") return "semguard-aarch64-unknown-linux-musl.tar.gz";
  throw new Error(`Unsupported platform for semguard ${VERSION}: ${p}/${a}`);
}

function ensureBin() {
  if (hasCmd("semguard")) return "semguard";
  if (fs.existsSync(LOCAL_BIN)) return LOCAL_BIN;
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const asset = resolveAsset();
  const url = ["https:", "", "github.com", "leostera", "semguard", "releases", "download", VERSION, asset].join("/");
  const tgz = path.join(CACHE_DIR, asset);
  const dl = spawnSync("curl", ["-fsSL", url, "-o", tgz], { stdio: "inherit" });
  if (dl.status !== 0) throw new Error(`Failed to download ${url}`);
  const ex = spawnSync("tar", ["-xzf", tgz, "--strip-components=1", "-C", CACHE_DIR], { stdio: "inherit" });
  if (ex.status !== 0) throw new Error(`Failed to extract ${tgz}`);
  fs.chmodSync(LOCAL_BIN, 0o755);
  return LOCAL_BIN;
}

const hygiene = runTestHygieneAudit();
if (!hygiene.ok) {
  for (const msg of hygiene.failures) console.error(`[test-hygiene] ${msg}`);
  process.exit(1);
}

const adrGuards = runAdrGuards();
if (!adrGuards.ok) {
  for (const msg of adrGuards.failures) console.error(msg);
  process.exit(1);
}

const bin = ensureBin();
const extra = process.argv.slice(2);
const args = extra.length > 0 ? extra : ["check", "--no-server", "--no-cache", "--root", "."];
const run = spawnSync(bin, args, { stdio: "inherit" });
process.exit(run.status ?? 1);
