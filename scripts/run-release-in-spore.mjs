import { realpathSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { verifyDetachedReceipt } from "../src/receipt-chain.mjs";
import { runChecks } from "./run-checks-in-spore.mjs";
import { request, runSuite, sporeAuthHeaders, wait } from "./run-suite-in-spore.mjs";

const pickSigned = ({ receipt, receiptSha256, signature }) => ({ receipt, receiptSha256, signature });

export async function runRelease(base, { fetchImpl = fetch, sleep = wait, concurrency } = {}) {
  const endpoint = `${base.replace(/\/+$/, "")}/__spore/test`;
  const { policy, error } = await request(fetchImpl, `${endpoint}?release`, {}, sleep);
  if (!policy) {throw new Error(error || `${endpoint} has no release policy`);}
  const checks = await runChecks(base, policy.checks, { fetchImpl, sleep });
  const { runs } = await runSuite(base, { fetchImpl, sleep, concurrency });
  const body = JSON.stringify({ receipts: Object.values(runs).map(pickSigned), checks: checks.map(pickSigned) });
  const release = await request(fetchImpl, `${endpoint}?release`, { method: "POST", headers: { "content-type": "application/json" }, body }, sleep);
  if (!release.receipt) {throw new Error(`${release.error || "No release receipt"}: ${(release.files || release.checks || []).join(", ")}`);}
  if (!(await verifyDetachedReceipt(release, release.publicKey))) {throw new Error("The release receipt has an invalid signature");}
  const sources = await (await fetchImpl(`${endpoint}?repo`, { headers: sporeAuthHeaders(fetchImpl) })).text();
  return { release, sources, checks, runs };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string" }, concurrency: { type: "string", default: "3" } } });
  const startedAt = Date.now();
  const result = await runRelease(positionals[0] || "https://spore.customer0.dev/apps/acoyfellow/spore", { concurrency: Math.min(8, Math.max(1, Number(values.concurrency) || 3)) });
  if (values.out) {writeFileSync(values.out, JSON.stringify(result));}
  const { receipt, receiptSha256 } = result.release;
  for (const blocker of receipt.blockers) {console.log(`BLOCKED ${blocker}`);}
  for (const file of receipt.exceptionsUnused) {console.log(`UNUSED exception for ${file}`);}
  console.log(`${receipt.ok ? "READY" : "BLOCKED"}: ${receipt.suite.filesOk} of ${receipt.suite.files} files passed, ${receipt.exceptionsUsed.length} accepted exceptions, ${Object.keys(receipt.checks).length} checks, ${Math.round((Date.now() - startedAt) / 1000)}s`);
  console.log(`release receipt ${receiptSha256} covers repo ${receipt.repoSha256} on ${receipt.worker}`);
  process.exitCode = receipt.ok ? 0 : 1;
}
