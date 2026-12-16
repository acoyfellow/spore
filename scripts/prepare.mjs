import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dst = join(root, "vendor");
const binDst = join(dst, "bin");
const cacheDir = join(root, ".cache");

const KERNEL_ASSET = {
  url: "https://github.com/acoyfellow/spore/releases/download/kernel-kw-warden-f96a75b6/unkernel.wasm",
  sha256: "f0758ed6280af63246bfb98e0b5c00e929d0873140456c0b86e2262542547647",
};

const SDK_COMMIT = "f96a75b6b47e3fbaf9b184f32e960801c2b1c91f";
const SDK_TARBALL_URL = `https://github.com/ivarvong/unkernel/archive/${SDK_COMMIT}.tar.gz`;

const AMBER_COMMIT = "3662d9d9ff54105c66359f8a196773a7b551ef75";
const AMBER_TARBALL_URL = `https://github.com/acoyfellow/amber/archive/${AMBER_COMMIT}.tar.gz`;
const AMBER_DQ_WASM_SHA256 = "4039ef60f53bcfb79032ddb394b9d5f6c0d8cae5638e87e94e8a6c343fd35418";
const amberDst = join(dst, "amber");

const STATIC_TOOLS = [
  {
    name: "jq",
    url: "https://github.com/jqlang/jq/releases/download/jq-1.8.2/jq-linux-arm64",
    sha256: "8b85c817833814ddca00a144c33705546355afccf0cf39b188f3cdb48b852309",
  },
  {
    name: "qjs",
    url: "https://github.com/quickjs-ng/quickjs/releases/download/v0.18.0/qjs-linux-aarch64",
    sha256: "2c005c7171424a598d31c53c8dc4a0ae2e4958eb6fbb37908c885a307c78187c",
  },
  {
    name: "sqlite3",
    url: "https://github.com/acoyfellow/spore/releases/download/tools-sqlite-3.54.1/sqlite3-3.54.1-linux-aarch64",
    sha256: "5ead45cc16821d60b85c1ac1375a67b5ff1f87b10a45365f1417fb261ac2d87a",
  },
];

function sha256Of(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

async function downloadVerified(url, expectedSha256, target, label) {
  if (existsSync(target) && sha256Of(readFileSync(target)) === expectedSha256) {
    return;
  }
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) {
    throw new Error(`Failed to download ${label} (${res.status} ${res.statusText})`);
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  const actual = sha256Of(bytes);
  if (actual !== expectedSha256) {
    throw new Error(`SHA-256 mismatch for ${label}: expected ${expectedSha256}, got ${actual}`);
  }
  writeFileSync(target, bytes);
  console.log(`staged ${target} (${bytes.length} bytes)`);
}

async function ensureSdkBundle() {
  const sdkDir = join(cacheDir, `unkernel-${SDK_COMMIT}`);
  const entryFile = join(sdkDir, "spore-entry.ts");
  const outFile = join(dst, "web.mjs");
  if (!existsSync(join(sdkDir, "js", "core", "instance.ts"))) {
    mkdirSync(cacheDir, { recursive: true });
    const tarball = join(cacheDir, `unkernel-${SDK_COMMIT}.tar.gz`);
    if (!existsSync(tarball)) {
      const res = await fetch(SDK_TARBALL_URL, { redirect: "follow" });
      if (!res.ok) {
        throw new Error(`Failed to download unkernel SDK (${res.status} ${res.statusText})`);
      }
      writeFileSync(tarball, Buffer.from(await res.arrayBuffer()));
    }
    execFileSync("tar", ["-xzf", tarball, "-C", cacheDir]);
  }
  const instanceTsPath = join(sdkDir, "js", "core", "instance.ts");
  const instanceSrc = readFileSync(instanceTsPath, "utf8");
  if (!instanceSrc.includes("hostImports:")) {
    writeFileSync(
      instanceTsPath,
      instanceSrc.replace(
        "telemetry: opts.telemetry,",
        "telemetry: opts.telemetry,\n\t\t\thostImports: (opts as any).hostImports,",
      ),
    );
  }
  const kernelTsPath = join(sdkDir, "js", "core", "kernel.ts");
  const kernelSrc = readFileSync(kernelTsPath, "utf8");
  if (!kernelSrc.includes("hostImports")) {
    writeFileSync(
      kernelTsPath,
      kernelSrc.replace(
        "Object.assign(unkernel, this.jit.imports());",
        "Object.assign(unkernel, this.jit.imports());\n\t\tObject.assign(unkernel, (this.opts as any).hostImports || {});",
      ),
    );
  }
  writeFileSync(
    entryFile,
    [
      'export { createKernelOn } from "./js/core/instance.ts";',
      'export { coreDevices } from "./js/core/devices.ts";',
      'export { MemoryFs } from "./js/core/memfs.ts";',
      'export { vclock } from "./js/core/wasi.ts";',
      'export { TEL, Telemetry } from "./js/core/telemetry.ts";',
      "",
    ].join("\n"),
  );
  const esbuildBin = join(root, "node_modules", ".bin", "esbuild");
  execFileSync(esbuildBin, [
    entryFile,
    "--bundle",
    "--minify",
    "--format=esm",
    "--platform=neutral",
    "--target=es2022",
    `--outfile=${outFile}`,
  ]);
}

async function ensureAmberBundle() {
  mkdirSync(amberDst, { recursive: true });
  const amberDir = join(cacheDir, `amber-${AMBER_COMMIT}`);
  if (!existsSync(join(amberDir, "src", "index.ts"))) {
    mkdirSync(cacheDir, { recursive: true });
    const tarball = join(cacheDir, `amber-${AMBER_COMMIT}.tar.gz`);
    if (!existsSync(tarball)) {
      const res = await fetch(AMBER_TARBALL_URL, { redirect: "follow" });
      if (!res.ok) {
        throw new Error(`Failed to download amber SDK (${res.status} ${res.statusText})`);
      }
      writeFileSync(tarball, Buffer.from(await res.arrayBuffer()));
    }
    execFileSync("tar", ["-xzf", tarball, "-C", cacheDir]);
  }
  const dqSrc = join(amberDir, "engine", "dq.wasm");
  const dqTarget = join(amberDst, "dq.wasm");
  const dqBytes = readFileSync(dqSrc);
  const actualSha = sha256Of(dqBytes);
  if (actualSha !== AMBER_DQ_WASM_SHA256) {
    throw new Error(`SHA-256 mismatch for amber dq.wasm: expected ${AMBER_DQ_WASM_SHA256}, got ${actualSha}`);
  }
  if (!existsSync(dqTarget) || sha256Of(readFileSync(dqTarget)) !== AMBER_DQ_WASM_SHA256) {
    writeFileSync(dqTarget, dqBytes);
    console.log(`staged ${dqTarget} (${dqBytes.length} bytes)`);
  }
  const entryFile = join(amberDir, "spore-amber-entry.ts");
  writeFileSync(
    entryFile,
    [
      'export { DurableScript, durableObjectStorage, memoryStorage, write, read, external } from "./src/index.ts";',
      'export { Option, Schema } from "effect";',
      "",
    ].join("\n"),
  );
  const esbuildBin = join(root, "node_modules", ".bin", "esbuild");
  execFileSync(esbuildBin, [
    entryFile,
    "--bundle",
    "--minify",
    "--format=esm",
    "--platform=neutral",
    "--target=es2022",
    `--outfile=${join(amberDst, "amber.mjs")}`,
  ]);
}

function ensureSiteSsrStub() {
  const target = join(dst, "site-ssr.mjs");
  if (!existsSync(target)) {
    writeFileSync(
      target,
      'export async function renderSporeSsr() { return { ok: false, html: "", serializedState: "", failures: 0 }; }\n',
    );
  }
  const imprintTarget = join(dst, "build-imprint.mjs");
  if (!existsSync(imprintTarget)) {
    writeFileSync(
      imprintTarget,
      'export const BUILD_IMPRINT = Object.freeze({ schema: "spore.build-imprint.v1", gitSha: "", sourceImprintSha: "", fileCount: 0, ssrSha256: "", distIndexSha256: "", builtAt: "" });\n',
    );
  }
}

mkdirSync(binDst, { recursive: true });
ensureSiteSsrStub();

await Promise.all([
  downloadVerified(KERNEL_ASSET.url, KERNEL_ASSET.sha256, join(dst, "unkernel.wasm"), "ivarvong/unkernel.wasm"),
  ensureSdkBundle(),
  ensureAmberBundle(),
  ...STATIC_TOOLS.map((tool) =>
    downloadVerified(tool.url, tool.sha256, join(binDst, `${tool.name}.bin`), tool.name),
  ),
]);

console.log("prepared vendor/ from kw_warden + kwtel v2 kernel + amber dq.wasm + static aarch64 tools");
