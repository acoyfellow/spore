import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "src/preview-sqlite");
const TARBALL = "https://registry.npmjs.org/@sqlite.org/sqlite-wasm/-/sqlite-wasm-3.55.0-build1.tgz";
const INTEGRITY = "2ajHNbyUy2uYQRSRJzHOV/AofeV2Cf0EuXg/3oCvlvJa7QXurx2BEn5YiDsCpnUcilXbtc178Tf5um1ZpYZ5BA==";

const response = await fetch(TARBALL);
if (!response.ok) {throw new Error(`SQLite download failed (${response.status})`);}
const tarball = Buffer.from(await response.arrayBuffer());
if (createHash("sha512").update(tarball).digest("base64") !== INTEGRITY) {throw new Error("The SQLite package does not match its pinned sha512");}
mkdirSync(path.join(ROOT, ".cache"), { recursive: true });
const work = mkdtempSync(path.join(ROOT, ".cache/preview-sqlite-"));
try {
  writeFileSync(path.join(work, "sqlite.tgz"), tarball);
  execFileSync("tar", ["xzf", "sqlite.tgz"], { cwd: work });
  const dist = path.join(work, "package/dist");
  const entry = readdirSync(dist).find((file) => /^sqlite3-bundler-friendly-.*\.mjs$/.test(file));
  const compile = "new WebAssembly.Module(new Uint8Array(wasmCode))";
  const parts = readFileSync(path.join(dist, entry), "utf8").split(compile);
  if (parts.length !== 2) {throw new Error("The SQLite driver no longer builds its function wrappers the expected way");}
  const patched = path.join(work, "patched.mjs");
  writeFileSync(patched, `import { wrapperModule } from "./sqlite-wrappers.mjs";\n${parts.join("wrapperModule(wasmCode)")}`);
  execFileSync(path.join(ROOT, "node_modules/.bin/esbuild"), [
    patched,
    "--format=esm",
    "--minify",
    "--legal-comments=inline",
    "--define:import.meta.url=\"file:///sqlite3.mjs\"",
    "--log-level=error",
    `--outfile=${path.join(work, "driver.mjs")}`,
  ], { stdio: "inherit" });
  for (const [name, bytes] of [["driver.bin", readFileSync(path.join(work, "driver.mjs"))], ["engine.bin", readFileSync(path.join(dist, "sqlite3.wasm"))]]) {
    writeFileSync(path.join(OUT, name), bytes);
    console.log(`${createHash("sha256").update(bytes).digest("hex")}  src/preview-sqlite/${name}  ${bytes.length}`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
