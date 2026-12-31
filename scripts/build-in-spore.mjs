import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { readWranglerConfig } from "../src/box-preview.mjs";
import { BUILD_RECEIPT_SCHEMA, SITE_TARGET } from "../src/preview-build.mjs";
import { verifyDetachedReceipt } from "../src/receipt-chain.mjs";
import { withSporeAuth } from "./run-suite-in-spore.mjs";

const SAFE_PATH = /^(?:worker|assets)(?:\/[\w@+.-]+)+$/;
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

export async function readDeployment(bytes, { publicKey, commit, script, site = "" }) {
  const end = bytes.indexOf(10);
  const signed = JSON.parse(new TextDecoder().decode(bytes.subarray(0, end < 0 ? bytes.length : end)));
  const { receipt, index } = signed;
  if (!receipt) {throw new Error(signed.error || "Spore returned no build receipt");}
  if (!(await verifyDetachedReceipt(signed, publicKey).catch(() => false))) {throw new Error("The build receipt was not signed by this Spore");}
  if (receipt.schema !== BUILD_RECEIPT_SCHEMA || receipt.ok !== true || receipt.commit !== commit) {throw new Error(`This is not a build of ${commit}`);}
  if ((receipt.site === "source") !== (site === "source")) {throw new Error(`This build has a ${receipt.site || "pinned"} site`);}
  if (receipt.script !== script) {throw new Error(`This is a build of ${receipt.script}, not ${script}`);}
  const files = new Map();
  let offset = end + 1;
  for (const { path: name, bytes: size, sha256: expected } of index) {
    const content = bytes.subarray(offset, offset + size);
    offset += size;
    if (!SAFE_PATH.test(name) || name.split("/").some((part) => part === "." || part === "..")) {throw new Error(`Unsafe build path ${name}`);}
    if (content.length !== size || sha256(content) !== expected) {throw new Error(`${name} does not match its hash`);}
    files.set(name, content);
  }
  if (offset !== bytes.length || sha256(index.map((file) => `${file.sha256}  ${file.path}\n`).join("")) !== receipt.outputSha256) {throw new Error("The build files do not match the build receipt");}
  return { signed: { receipt, receiptSha256: signed.receiptSha256, signature: signed.signature }, index, files };
}

export function createDeployConfig(config, { main, index }) {
  const { $schema: _schema, minify: _minify, rules: _rules, ...rest } = config;
  const types = new Map();
  for (const { path: name, type } of index) {
    if (type === "Asset") {continue;}
    const glob = `**/*${path.posix.extname(name)}`;
    if (types.has(glob) && types.get(glob) !== type) {throw new Error(`${glob} files have more than one module type`);}
    types.set(glob, type);
  }
  const rules = [...new Set(types.values())].map((type) => ({ type, globs: [...types].filter(([, value]) => value === type).map(([glob]) => glob), fallthrough: false }));
  return { ...rest, main, base_dir: "worker", no_bundle: true, find_additional_modules: true, rules, ...(rest.assets ? { assets: { ...rest.assets, directory: "assets" } } : {}) };
}

export async function buildInSpore(base, { commit, publicKey, config, script = config?.name, out, target = "", site = "", fetchImpl = fetch }) {
  const url = `${base.replace(/\/+$/, "")}/__spore/test?build&commit=${commit}${target ? `&target=${encodeURIComponent(target)}` : ""}${site ? `&site=${encodeURIComponent(site)}` : ""}`;
  const response = await fetchImpl(url, withSporeAuth(url, { method: "POST" }));
  const { signed, index, files } = await readDeployment(new Uint8Array(await response.arrayBuffer()), { publicKey, commit, script, site });
  rmSync(out, { recursive: true, force: true });
  for (const [name, content] of files) {
    mkdirSync(path.dirname(path.join(out, name)), { recursive: true });
    writeFileSync(path.join(out, name), content);
  }
  writeFileSync(path.join(out, "build.json"), JSON.stringify({ ...signed, index }));
  if (config) {writeFileSync(path.join(out, "wrangler.json"), `${JSON.stringify(createDeployConfig(config, { main: signed.receipt.main, index }), null, 2)}\n`);}
  return signed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string", default: ".cache/spore-build" }, commit: { type: "string" }, key: { type: "string" }, target: { type: "string", default: "" }, site: { type: "string", default: "" } } });
  const root = path.resolve(import.meta.dirname, "..");
  const startedAt = Date.now();
  const { receipt, receiptSha256 } = await buildInSpore(positionals[0] || "https://spore.customer0.dev/apps/acoyfellow/spore", {
    commit: values.commit || execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
    publicKey: values.key ? JSON.parse(values.key) : JSON.parse(readFileSync(path.join(root, "spore-release.json"), "utf8")).publicKey,
    ...(values.target === SITE_TARGET ? { script: "spore-site" } : { config: readWranglerConfig(new Map([["wrangler.jsonc", readFileSync(path.join(root, values.target ? `workers/${values.target}` : "", "wrangler.jsonc"))]])) }),
    target: values.target,
    site: values.site,
    out: path.resolve(values.out),
  });
  console.log(`built ${receipt.script} ${receipt.commit} in Spore: ${receipt.modules} modules, ${receipt.assets} assets${receipt.site ? ` (${receipt.site} site)` : ""}, ${receipt.bytes} bytes, ${Date.now() - startedAt}ms`);
  console.log(`output ${receipt.outputSha256}, build receipt ${receiptSha256} on ${receipt.worker}`);
}
