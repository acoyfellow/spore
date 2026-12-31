import { createHash } from "node:crypto";
import { realpathSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { verifyDetachedReceipt } from "../src/receipt-chain.mjs";
import { request, wait } from "./run-suite-in-spore.mjs";

const DEFAULT_CHECKS = ["guards", "specs:check", "drift:check"];

export async function runChecks(base, names, { fetchImpl = fetch, sleep = wait } = {}) {
  const endpoint = `${base.replace(/\/+$/, "")}/__spore/test`;
  const runs = [];
  for (const name of names) {
    const run = await request(fetchImpl, `${endpoint}?check=${encodeURIComponent(name)}`, { method: "POST" }, sleep);
    if (!run.receipt) {throw new Error(`${name}: ${run.error || "no receipt"}`);}
    const outputSha256 = createHash("sha256").update(run.output).digest("hex");
    if (run.receipt.check !== name || run.receipt.outputSha256 !== outputSha256 || !(await verifyDetachedReceipt(run, run.publicKey))) {throw new Error(`${name}: the output does not match its receipt`);}
    runs.push(run);
  }
  if (new Set(runs.map(({ receipt }) => `${receipt.repoSha256} ${receipt.worker}`)).size > 1) {throw new Error("The code or the Spore version changed between checks. Run them again");}
  return runs;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { base: { type: "string", default: "https://spore.customer0.dev/apps/acoyfellow/spore" }, out: { type: "string" } } });
  const runs = await runChecks(values.base, positionals.length > 0 ? positionals : DEFAULT_CHECKS);
  if (values.out) {writeFileSync(values.out, JSON.stringify(runs));}
  for (const { ok, output, durationMs, receipt, receiptSha256 } of runs) {
    console.log(`${ok ? "PASS" : "FAIL"} ${receipt.check} exit=${receipt.exitCode} ${durationMs}ms receipt=${receiptSha256}`);
    if (!ok) {console.log(receipt.error || output);}
  }
  console.log(`repo ${runs[0].receipt.repoSha256} on ${runs[0].receipt.worker}`);
  process.exitCode = runs.every(({ ok }) => ok) ? 0 : 1;
}
