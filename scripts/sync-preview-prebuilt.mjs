import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { hashSiteSources } from "../src/preview-build.mjs";
import { unpackPackageTarball } from "../src/preview-packages.mjs";
import { EFFECT_SOURCES, ESBUILD_API, ESBUILD_WASM } from "../src/site-bundle.mjs";
import { LIGHTNING_WASM, STYLE_TOOLS } from "../src/site-styles.mjs";
import { PREBUILT_MANIFEST, PREBUILT_PREFIX, hashSources, sha256Hex } from "../src/preview-prebuilt.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID || "29db7c74093386544fed8046ef083a4b";
const BUCKET = process.env.SPORE_BINS_BUCKET || "spore-bins";
const PACKAGES = [
  { name: "effect", entries: { index: 'export * from "effect";', "http-api": 'export * from "effect/http-api";' } },
  { name: "sucrase", entries: { index: 'export { transform } from "sucrase";' } },
];
const SITE_EFFECT = { name: "effect", root: "site", entries: Object.fromEntries(["index", "ui", "ui/html", "ui/html/Html", "Schema", "Effect", "Scope"].map((entry) => [entry, `export * from "effect${entry === "index" ? "" : `/${entry}`}";`])) };
const ESBUILD_TARBALL = {
  url: "https://registry.npmjs.org/esbuild-wasm/-/esbuild-wasm-0.28.2.tgz",
  sha512: "GccVwhv3mmOUVQHCQm2Ox/rby8n/EqUwvZxE6Pjfikrq/lWw9g9WX/u9EykWnpot3Ko6j426DgQdea2xWKIAQA==",
};
const LIGHTNING_TARBALL = {
  url: "https://registry.npmjs.org/lightningcss-wasm/-/lightningcss-wasm-1.33.0.tgz",
  sha512: "OLAtqEyInBSVWjPrTjpLzcZUMUHO0q+2PFBXKr86nxZOu0P38givj/ZMtRaZ0d38pMTb9wQx+LtaLtHclv+sEA==",
};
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

async function downloadTarball({ url, sha512 }, version) {
  if (!url.endsWith(`-${version}.tgz`)) {throw new Error(`${url} must be version ${version}`);}
  const response = await fetch(url);
  const tarball = Buffer.from(await response.arrayBuffer());
  if (createHash("sha512").update(tarball).digest("base64") !== sha512) {throw new Error(`${url} does not match its pinned sha512`);}
  const { files } = await unpackPackageTarball(tarball, { scannedBytes: 2 ** 26, keptBytes: 2 ** 26 });
  return files;
}

async function readStyleTools() {
  const { build } = createRequire(path.join(ROOT, "package.json"))("esbuild");
  const { packages } = JSON.parse(readFileSync(path.join(ROOT, "site/package-lock.json"), "utf8"));
  const lightning = ["node_modules/vite/node_modules/lightningcss", "node_modules/lightningcss"].find((name) => packages[name]);
  const files = await downloadTarball(LIGHTNING_TARBALL, packages[lightning].version);
  const folder = mkdtempSync(path.join(tmpdir(), "spore-style-tools-"));
  try {
    for (const [name, bytes] of files) {
      mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
      writeFileSync(path.join(folder, name), bytes);
    }
    const { outputFiles } = await build({
      stdin: { contents: `export { compile } from ${JSON.stringify(path.join(ROOT, "site/node_modules/tailwindcss/dist/lib.mjs"))};\nexport { default as init, transform } from "./index.mjs";\nexport { Features } from "./flags.js";\n`, resolveDir: folder },
      absWorkingDir: folder,
      bundle: true,
      write: false,
      format: "esm",
      minify: true,
      legalComments: "none",
      logLevel: "error",
    });
    const names = ["node_modules/tailwindcss", "node_modules/cloudterm", lightning];
    const stylesheets = { tailwindcss: "tailwindcss/index.css", "cloudterm/style.css": "cloudterm/dist/style.css" };
    const pinned = {
      integrity: Object.fromEntries(names.map((name) => [name, packages[name].integrity])),
      stylesheets: Object.fromEntries(Object.entries(stylesheets).map(([name, file]) => [name, readFileSync(path.join(ROOT, "site/node_modules", file), "utf8")])),
      script: outputFiles[0].text,
    };
    return [[LIGHTNING_WASM, Buffer.from(files.get("lightningcss_node.wasm"))], [STYLE_TOOLS, Buffer.from(`${JSON.stringify(pinned)}\n`)]];
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

async function readBundler() {
  const { version } = JSON.parse(readFileSync(path.join(ROOT, "node_modules/esbuild/package.json"), "utf8"));
  const files = await downloadTarball(ESBUILD_TARBALL, version);
  return [ESBUILD_API, ESBUILD_WASM].map((file) => [file, Buffer.from(files.get(file.slice("node_modules/esbuild-wasm/".length)))]);
}

async function readEffectSources() {
  const { build, transform } = createRequire(path.join(ROOT, "package.json"))("esbuild");
  const folder = realpathSync(path.join(ROOT, "site/node_modules/effect"));
  const { exports, version } = JSON.parse(readFileSync(path.join(folder, "package.json"), "utf8"));
  const { integrity } = JSON.parse(readFileSync(path.join(ROOT, "site/package-lock.json"), "utf8")).packages["node_modules/effect"];
  const { metafile } = await build({
    stdin: { contents: Object.values(SITE_EFFECT.entries).join("\n"), resolveDir: path.join(ROOT, "site") },
    absWorkingDir: folder,
    bundle: true,
    write: false,
    metafile: true,
    format: "esm",
    outdir: "out",
    conditions: ["production", "browser", "import", "module"],
    logLevel: "error",
  });
  const names = Object.keys(metafile.inputs).filter((name) => name.startsWith("dist/")).sort();
  const modules = {};
  for (const name of names) {
    const { code } = await transform(readFileSync(path.join(folder, name), "utf8"), { format: "esm", legalComments: "none" });
    const bare = metafile.inputs[name].imports.filter(({ original, path: target }) => !/^\.{1,2}\//.test(original || target));
    const outside = bare.find(({ path: target }) => !target.startsWith("dist/"));
    if (outside) {throw new Error(`${name} imports ${outside.path} from outside effect`);}
    modules[name] = bare
      .reduce((text, { original, path: target }) => text.replaceAll(JSON.stringify(original), JSON.stringify(`./${path.posix.relative(path.posix.dirname(name), target)}`)), code);
  }
  return [EFFECT_SOURCES, Buffer.from(`${JSON.stringify({ integrity, manifest: { version, exports }, modules })}\n`)];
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
  const buildOutputs = [...await readBundler(), await readEffectSources(), ...await readStyleTools()];
  const buildFiles = {};
  for (const [file, bytes] of buildOutputs) {buildFiles[file] = { sha256: await sha256Hex(bytes), bytes: bytes.length };}
  const seeds = {};
  for (const [key, bytes] of bucketOutputs) {seeds[key] = { sha256: await sha256Hex(bytes), bytes: bytes.length };}
  const manifest = `${JSON.stringify({ schema: "spore.preview-prebuilt.v1", scratchSecrets: SCRATCH_SECRETS, buckets: { SPORE_BINS: seeds }, siteSourcesSha256, files, testFiles, buildFiles }, null, 2)}\n`;
  const target = path.join(ROOT, PREBUILT_MANIFEST);
  if (process.argv.includes("--check")) {
    if (readFileSync(target, "utf8") !== manifest) {throw new Error(`${PREBUILT_MANIFEST} is out of date: run node scripts/sync-preview-prebuilt.mjs`);}
  } else {
    if (!process.argv.includes("--no-r2")) {
      for (const [name, bytes] of [...bucketOutputs, ...outputs, ...testOutputs, ...buildOutputs]) {
        const { sha256 } = files[name] || testFiles[name] || buildFiles[name] || seeds[name];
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
