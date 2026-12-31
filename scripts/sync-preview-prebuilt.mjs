import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { hashSiteSources } from "../src/preview-build.mjs";
import { PREBUILT_MANIFEST, PREBUILT_PREFIX, hashSources, sha256Hex } from "../src/preview-prebuilt.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID || "29db7c74093386544fed8046ef083a4b";
const BUCKET = process.env.SPORE_BINS_BUCKET || "spore-bins";
const PACKAGES = [
  { name: "effect", entries: { index: 'export * from "effect";', "http-api": 'export * from "effect/http-api";' } },
  { name: "sucrase", entries: { index: 'export { transform } from "sucrase";' } },
];
const SITE_EFFECT = { name: "effect", root: "site", entries: Object.fromEntries(["index", "ui", "ui/html", "ui/html/Html", "Schema", "Effect", "Scope"].map((entry) => [entry, `export * from "effect${entry === "index" ? "" : `/${entry}`}";`])) };
const SCRATCH_SECRETS = ["SPORE_SESSION_SECRET"];
const BUCKET_FILES = ["manifest.json", "unkernel/initrd-f0758ed6.cpio", "qjs", "jq", "sqlite3"];
const IMPRINT_STUB = 'export const BUILD_IMPRINT = Object.freeze({ schema: "spore.build-imprint.v1", gitSha: "", sourceImprintSha: "", fileCount: 0, ssrSha256: "", distIndexSha256: "", builtAt: "" });\n';

function bundlePackage({ name, entries, root = "" }, work) {
  const entryDir = root ? path.join(ROOT, root, ".cache", path.basename(work), name) : path.join(work, "entries", name);
  const outDir = path.join(work, "out", root, name);
  mkdirSync(entryDir, { recursive: true });
  const names = Object.keys(entries);
  for (const entry of names) {
    mkdirSync(path.dirname(path.join(entryDir, entry)), { recursive: true });
    writeFileSync(path.join(entryDir, `${entry}.mjs`), `${entries[entry]}\n`);
  }
  execFileSync(path.join(ROOT, "node_modules/.bin/esbuild"), [
    ...names.map((entry) => path.join(entryDir, `${entry}.mjs`)),
    "--bundle",
    "--splitting",
    "--format=esm",
    "--platform=neutral",
    "--main-fields=module,main",
    "--conditions=workerd,worker,browser,import",
    "--minify",
    "--preserve-symlinks",
    "--log-level=error",
    `--outbase=${entryDir}`,
    `--outdir=${outDir}`,
    "--out-extension:.js=.mjs",
  ], { cwd: ROOT, stdio: "inherit" });
  const { version } = JSON.parse(readFileSync(path.join(ROOT, root, "node_modules", name, "package.json"), "utf8"));
  const exports = Object.fromEntries(names.map((entry) => [entry === "index" ? "." : `./${entry}`, `./${entry}.mjs`]));
  const prefix = `${root ? `${root}/` : ""}node_modules/${name}`;
  const files = readdirSync(outDir, { recursive: true })
    .filter((file) => file.endsWith(".mjs") && !/^httpApi(?:Scalar|Swagger)-/.test(file))
    .map((file) => [`${prefix}/${file.split(path.sep).join("/")}`, readFileSync(path.join(outDir, file))]);
  return [[`${prefix}/package.json`, Buffer.from(`${JSON.stringify({ name, version, type: "module", exports })}\n`)], ...files];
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
  const testOutputs = [await buildSiteSsr(work), ...bundlePackage(SITE_EFFECT, work).map(([file, bytes]) => [file, bytes, ["package-lock.json", "site/package-lock.json"]])];
  const testFiles = {};
  for (const [file, bytes, inputs] of testOutputs) {
    const { sourcesSha256 } = await hashSources(new Map(inputs.map((input) => [input, readFileSync(path.join(ROOT, input))])));
    testFiles[file] = { sha256: await sha256Hex(bytes), bytes: bytes.length, inputsSha256: sourcesSha256, inputs };
  }
  const siteFiles = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "site"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter((file) => file && existsSync(path.join(ROOT, file)) && statSync(path.join(ROOT, file)).isFile());
  const { sourceImprintSha: siteSourcesSha256 } = await hashSiteSources(new Map(siteFiles.map((file) => [file, readFileSync(path.join(ROOT, file))])));
  const seeds = {};
  for (const [key, bytes] of bucketOutputs) {seeds[key] = { sha256: await sha256Hex(bytes), bytes: bytes.length };}
  const manifest = `${JSON.stringify({ schema: "spore.preview-prebuilt.v1", scratchSecrets: SCRATCH_SECRETS, buckets: { SPORE_BINS: seeds }, siteSourcesSha256, files, testFiles }, null, 2)}\n`;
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
  rmSync(path.join(ROOT, "site/.cache", path.basename(work)), { recursive: true, force: true });
}
