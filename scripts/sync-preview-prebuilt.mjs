import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PREBUILT_MANIFEST, PREBUILT_PREFIX, hashSources, sha256Hex } from "../src/preview-prebuilt.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID || "29db7c74093386544fed8046ef083a4b";
const BUCKET = process.env.SPORE_BINS_BUCKET || "spore-bins";
const PACKAGES = [
  { name: "effect", entries: { index: 'export * from "effect";', "http-api": 'export * from "effect/http-api";' } },
  { name: "sucrase", entries: { index: 'export { transform } from "sucrase";' } },
];
const SCRATCH_SECRETS = ["SPORE_SESSION_SECRET"];
const BUCKET_FILES = ["manifest.json", "unkernel/initrd-f0758ed6.cpio", "qjs", "jq", "sqlite3"];
const IMPRINT_STUB = 'export const BUILD_IMPRINT = Object.freeze({ schema: "spore.build-imprint.v1", gitSha: "", sourceImprintSha: "", fileCount: 0, ssrSha256: "", distIndexSha256: "", builtAt: "" });\n';

function bundlePackage({ name, entries }, work) {
  const entryDir = path.join(work, "entries", name);
  const outDir = path.join(work, "out", name);
  mkdirSync(entryDir, { recursive: true });
  const names = Object.keys(entries);
  for (const entry of names) {writeFileSync(path.join(entryDir, `${entry}.mjs`), `${entries[entry]}\n`);}
  execFileSync(path.join(ROOT, "node_modules/.bin/esbuild"), [
    ...names.map((entry) => path.join(entryDir, `${entry}.mjs`)),
    "--bundle",
    "--splitting",
    "--format=esm",
    "--platform=neutral",
    "--main-fields=module,main",
    "--conditions=workerd,worker,browser,import",
    "--minify",
    "--log-level=error",
    `--outbase=${entryDir}`,
    `--outdir=${outDir}`,
    "--out-extension:.js=.mjs",
  ], { cwd: ROOT, stdio: "inherit" });
  const { version } = JSON.parse(readFileSync(path.join(ROOT, "node_modules", name, "package.json"), "utf8"));
  const exports = Object.fromEntries(names.map((entry) => [entry === "index" ? "." : `./${entry}`, `./${entry}.mjs`]));
  const files = readdirSync(outDir)
    .filter((file) => !/^httpApi(?:Scalar|Swagger)-/.test(file))
    .map((file) => [`node_modules/${name}/${file}`, readFileSync(path.join(outDir, file))]);
  return [[`node_modules/${name}/package.json`, Buffer.from(`${JSON.stringify({ name, version, type: "module", exports })}\n`)], ...files];
}

const relative = (file) => path.relative(ROOT, file).split(path.sep).join("/");

async function buildSiteSsr(work) {
  const { build } = await import(pathToFileURL(createRequire(path.join(ROOT, "site/package.json")).resolve("vite")));
  const outDir = path.join(work, "ssr");
  let modules = [];
  await build({
    root: path.join(ROOT, "site"),
    configFile: path.join(ROOT, "site/vite.ssr.config.ts"),
    logLevel: "error",
    build: { outDir },
    plugins: [{ name: "list-inputs", buildEnd() {modules = [...this.getModuleIds()];} }],
  });
  const own = modules.map((id) => id.split("?")[0]).filter((id) => path.isAbsolute(id) && !id.includes("/node_modules/")).map(relative);
  const inputs = [...new Set([...own, "package-lock.json", "site/package-lock.json", "site/tsconfig.json", "site/vite.ssr.config.ts"])].sort();
  return ["vendor/site-ssr.mjs", readFileSync(path.join(outDir, "site-ssr.mjs")), inputs];
}

function runWrangler(args, attempts = 3) {
  try {
    execFileSync(path.join(ROOT, "node_modules/.bin/wrangler"), ["r2", "object", ...args, "--remote"], {
      stdio: ["ignore", "ignore", "inherit"],
      env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID },
    });
  } catch (error) {
    if (attempts <= 1) {throw error;}
    runWrangler(args, attempts - 1);
  }
}

function downloadBucketFiles(work) {
  return BUCKET_FILES.map((key, index) => {
    const file = path.join(work, `bucket-${index}`);
    runWrangler(["get", `${BUCKET}/${key}`, "--file", file]);
    return [key, readFileSync(file)];
  });
}

function readSiteBuild() {
  const base = path.join(ROOT, "site/dist");
  return readdirSync(base, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== "imprint.json")
    .map((entry) => path.join(entry.parentPath, entry.name))
    .map((file) => [path.relative(ROOT, file).split(path.sep).join("/"), readFileSync(file)]);
}

execFileSync(path.join(ROOT, "site/node_modules/.bin/vite"), ["build"], { cwd: path.join(ROOT, "site"), stdio: "inherit" });
mkdirSync(path.join(ROOT, ".cache"), { recursive: true });
const work = mkdtempSync(path.join(ROOT, ".cache/preview-prebuilt-"));
try {
  const outputs = [
    ...PACKAGES.flatMap((item) => bundlePackage(item, work)),
    ...["vendor/unkernel.wasm", "vendor/web.mjs"].map((file) => [file, readFileSync(path.join(ROOT, file))]),
    ...readSiteBuild(),
    ["vendor/build-imprint.mjs", Buffer.from(IMPRINT_STUB)],
  ].sort(([a], [b]) => (a < b ? -1 : 1));
  const files = {};
  for (const [file, bytes] of outputs) {files[file] = { sha256: await sha256Hex(bytes), bytes: bytes.length };}
  const bucketOutputs = downloadBucketFiles(work);
  const testOutputs = [await buildSiteSsr(work)];
  const testFiles = {};
  for (const [file, bytes, inputs] of testOutputs) {
    const { sourcesSha256 } = await hashSources(new Map(inputs.map((input) => [input, readFileSync(path.join(ROOT, input))])));
    testFiles[file] = { sha256: await sha256Hex(bytes), bytes: bytes.length, inputsSha256: sourcesSha256, inputs };
  }
  const seeds = {};
  for (const [key, bytes] of bucketOutputs) {seeds[key] = { sha256: await sha256Hex(bytes), bytes: bytes.length };}
  const manifest = `${JSON.stringify({ schema: "spore.preview-prebuilt.v1", scratchSecrets: SCRATCH_SECRETS, buckets: { SPORE_BINS: seeds }, files, testFiles }, null, 2)}\n`;
  const target = path.join(ROOT, PREBUILT_MANIFEST);
  if (process.argv.includes("--check")) {
    if (readFileSync(target, "utf8") !== manifest) {throw new Error(`${PREBUILT_MANIFEST} is out of date: run node scripts/sync-preview-prebuilt.mjs`);}
  } else {
    if (!process.argv.includes("--no-r2")) {
      for (const [name, bytes] of [...bucketOutputs, ...outputs, ...testOutputs]) {
        const { sha256 } = files[name] || testFiles[name] || seeds[name];
        const blob = path.join(work, sha256);
        writeFileSync(blob, bytes);
        runWrangler(["put", `${BUCKET}/${PREBUILT_PREFIX}${sha256}`, "--file", blob]);
      }
    }
    writeFileSync(target, manifest);
  }
  console.log(`${PREBUILT_MANIFEST}: ${outputs.length} files, ${outputs.reduce((sum, [, bytes]) => sum + bytes.length, 0)} bytes`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
