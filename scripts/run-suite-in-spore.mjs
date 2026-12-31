import { createHash } from "node:crypto";
import { realpathSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { verifyDetachedReceipt } from "../src/receipt-chain.mjs";

const ATTEMPTS = 8;
const SPORE_ORIGIN = "https://spore.customer0.dev";
export const wait = (ms) => new Promise((resolve) => {setTimeout(resolve, ms);});

export function withSporeAuth(url, init = {}, env = process.env) {
  const token = String(env.SPORE_AUTH_TOKEN || env.SPORE_TOKEN || "").trim();
  if (!token || new URL(url).origin !== SPORE_ORIGIN) {return init;}
  return { ...init, redirect: "error", headers: { ...init.headers, authorization: `Bearer ${token}` } };
}

export async function request(fetchImpl, url, init, sleep) {
  let failure;
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    let answer = null;
    try {
      const response = await fetchImpl(url, withSporeAuth(url, init));
      answer = { status: response.status, retryAfter: Number(response.headers.get("retry-after")) || 2, body: await response.json() };
    } catch (error) {
      failure = String(error?.message || error);
    }
    if (answer?.status === 401 || answer?.status === 403) {throw new Error(`${url} refused access: ${answer.body?.error || `HTTP ${answer.status}`}. Set SPORE_AUTH_TOKEN to an owner token for ${SPORE_ORIGIN}`);}
    if (answer && answer.status !== 429 && answer.status < 500) {return answer.body;}
    if (answer) {failure = `HTTP ${answer.status}`;}
    await sleep((answer?.retryAfter || 2) * 1000);
  }
  throw new Error(`${url} kept failing: ${failure}`);
}

export async function runSuite(base, { fetchImpl = fetch, concurrency = 3, sleep = wait, onFile = () => {} } = {}) {
  const endpoint = `${base.replace(/\/+$/, "")}/__spore/test`;
  const { files } = await request(fetchImpl, endpoint, {}, sleep);
  if (!files?.length) {throw new Error(`${endpoint} lists no test files`);}
  const queue = [...files];
  const runs = new Map();
  await Promise.all(Array.from({ length: concurrency }, async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      const run = await request(fetchImpl, `${endpoint}?file=${encodeURIComponent(file)}`, { method: "POST" }, sleep);
      if (!run.receipt) {throw new Error(`${file} returned no receipt: ${run.error || "unknown error"}`);}
      runs.set(file, run);
      onFile(file, run);
    }
  }));
  const receipts = [...runs.values()].map(({ receipt, receiptSha256, signature }) => ({ receipt, receiptSha256, signature }));
  const suite = await request(fetchImpl, `${endpoint}?suite`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ receipts }) }, sleep);
  if (!suite.receipt) {throw new Error(`${suite.error || "No suite receipt"}${suite.files ? `: ${suite.files.join(", ")}` : ""}`);}
  const lines = files.map((file) => `${runs.get(file).receiptSha256}  ${file}\n`).join("");
  if (createHash("sha256").update(lines).digest("hex") !== suite.receipt.receiptsSha256) {throw new Error("The suite receipt does not cover these file receipts");}
  if (!(await verifyDetachedReceipt(suite, suite.publicKey))) {throw new Error("The suite receipt has an invalid signature");}
  return { suite, runs: Object.fromEntries(runs) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string" }, concurrency: { type: "string", default: "3" } } });
  const startedAt = Date.now();
  const { suite, runs } = await runSuite(positionals[0] || "https://spore.customer0.dev/apps/acoyfellow/spore", {
    concurrency: Math.min(8, Math.max(1, Number(values.concurrency) || 3)),
    onFile: (file, run) => {if (!run.ok) {console.log(`FAIL ${file}: ${run.receipt.error || run.results.find(({ status }) => status === "fail")?.error || ""}`.replace(/\s+/g, " ").slice(0, 200));}},
  });
  if (values.out) {writeFileSync(values.out, JSON.stringify({ suite, runs }));}
  const { receipt } = suite;
  console.log(`${receipt.filesOk} of ${receipt.files} files passed, ${receipt.pass} of ${receipt.tests} tests passed, ${Math.round((Date.now() - startedAt) / 1000)}s`);
  console.log(`suite receipt ${suite.receiptSha256} covers repo ${receipt.repoSha256} on ${receipt.worker}`);
  process.exitCode = receipt.ok ? 0 : 1;
}
