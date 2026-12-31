import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { RELEASE_POLICY_PATH, RELEASE_RECEIPT_SCHEMA, readReleasePolicy } from "../src/preview-release.mjs";
import { verifyDetachedReceipt } from "../src/receipt-chain.mjs";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function findRepoProblem({ sources, files, pinned }) {
  const listed = new Map(sources.split("\n").filter(Boolean).map((line) => [line.slice(66), line.slice(0, 64)]));
  for (const [name, bytes] of files) {
    if (listed.get(name) !== sha256(bytes)) {return `${name} is not the file Spore tested`;}
  }
  for (const [name, hash] of listed) {
    if (!files.has(name) && pinned[name]?.sha256 !== hash) {return `Spore tested ${name}, which is not in this checkout`;}
  }
  return "";
}

export async function verifyRelease({ release, sources, files, worker, box = "spore" }) {
  const refuse = (error) => ({ ok: false, error });
  const { receipt } = release || {};
  if (!receipt || typeof sources !== "string") {return refuse("This is not a release receipt file");}
  const { policy, policySha256 } = await readReleasePolicy(files);
  if (!policy.publicKey || !(await verifyDetachedReceipt(release, policy.publicKey).catch(() => false))) {return refuse(`The signature does not match the key in ${RELEASE_POLICY_PATH}`);}
  if (receipt.schema !== RELEASE_RECEIPT_SCHEMA || receipt.box !== box) {return refuse(`This is not a release receipt for ${box}`);}
  if (receipt.ok !== true) {return refuse(`The release is blocked: ${receipt.blockers.join("; ")}`);}
  if (!worker || receipt.worker !== worker) {return refuse("The receipt is from another Spore version. Run the release checks again");}
  if (sha256(sources) !== receipt.repoSha256 || policySha256 !== receipt.policySha256) {return refuse("The receipt is for other code. Run the release checks again");}
  const manifest = files.has("preview-prebuilt.json") ? JSON.parse(new TextDecoder().decode(files.get("preview-prebuilt.json"))) : {};
  const problem = findRepoProblem({ sources, files, pinned: { ...manifest.files, ...manifest.testFiles } });
  if (problem) {return refuse(problem);}
  return { ok: true, receiptSha256: release.receiptSha256, files: files.size, exceptions: receipt.exceptionsUsed.length };
}

export function verifyReleaseCheckout({ checkout, receiptFile, worker }) {
  const names = execFileSync("git", ["ls-files", "-z"], { cwd: checkout, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\0").filter(Boolean);
  const files = new Map(names.map((name) => [name, readFileSync(path.join(checkout, name))]));
  const { release, sources } = JSON.parse(readFileSync(receiptFile, "utf8"));
  return verifyRelease({ release, sources, files, worker });
}
