#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const cliCandidates = [
  process.env.FIRSTLIGHT_CLI,
  resolve(root, "../firstlight/bin/firstlight-verify.mjs"),
  "/home/user/firstlight-action/bin/firstlight-verify.mjs",
].filter(Boolean);

const cli = cliCandidates.find((p) => existsSync(p));
if (!cli) {
  console.error("firstlight-verify.mjs not found. Set FIRSTLIGHT_CLI=/path/to/firstlight/bin/firstlight-verify.mjs");
  process.exit(2);
}

const args = [
  cli,
  root,
  "--files", process.env.FIRSTLIGHT_FILES || "src/bitboard-gate.mjs",
  "--test", process.env.FIRSTLIGHT_TEST_CMD || "node --test test/bitboard-gate.test.mjs",
  "--attest", process.env.FIRSTLIGHT_ATTEST_URL || "https://firstlight.customer0.dev",
  "--ledger", process.env.FIRSTLIGHT_LEDGER || "spore-predeploy",
  ...(process.env.FIRSTLIGHT_FAIL_CLOSED === "1" ? [] : ["--advisory"]),
  ...process.argv.slice(2),
];

const res = spawnSync(process.execPath, args, { stdio: "inherit" });
process.exit(res.status ?? 1);
