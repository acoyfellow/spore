import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID || "29db7c74093386544fed8046ef083a4b";
const BUCKET = process.env.SPORE_BINS_BUCKET || "spore-bins";
const CACHE_DIR = path.resolve(process.cwd(), ".cache/blood-r2");
const SKIP_R2 = process.argv.includes("--no-r2");
const BLOOD_TOOLS = ["bgrep", "bfd", "bdu", "bjq", "bawk"];
const SLASH = String.fromCharCode(47);
const HTTPS = ["https:", "", ""].join(SLASH);

mkdirSync(CACHE_DIR, { recursive: true });

function sha256Hex(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

async function fetchBytes(url) {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

async function fetchText(url) {
  return (await fetchBytes(url)).toString("utf8");
}

function findFileRecursive(dir, predicate) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = lstatSync(full);
    if (st.isDirectory()) {
      const nested = findFileRecursive(full, predicate);
      if (nested) {return nested;}
    } else if (predicate(name, full, st)) {
      return full;
    }
  }
  return null;
}

const staged = [];

for (const tool of BLOOD_TOOLS) {
  const ver = (await fetchText(`${HTTPS}blood-lang.org/releases/${tool}/latest`)).trim();
  const baseUrl = `${HTTPS}blood-lang.org/releases/${tool}/v${ver}`;
  const archive = `${tool}-${ver}-linux-arm64.tar.gz`;
  const sumsText = await fetchText(`${baseUrl}/SHA256SUMS.txt`);
  const expectedLine = sumsText
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.endsWith(` ${archive}`) || l.endsWith(`\t${archive}`));
  if (!expectedLine) {
    throw new Error(`SHA256 entry missing for ${archive}`);
  }
  const expectedHash = expectedLine.split(/\s+/)[0].toLowerCase();
  const archiveBytes = await fetchBytes(`${baseUrl}/${archive}`);
  const actualHash = sha256Hex(archiveBytes);
  if (actualHash !== expectedHash) {
    throw new Error(`SHA256 mismatch for ${archive}: expected ${expectedHash}, got ${actualHash}`);
  }
  const toolDir = path.join(CACHE_DIR, `extract-${tool}`);
  mkdirSync(toolDir, { recursive: true });
  const archivePath = path.join(CACHE_DIR, archive);
  writeFileSync(archivePath, archiveBytes);
  execFileSync("tar", ["-xzf", archivePath, "-C", toolDir], { stdio: "inherit" });
  const binSrc = findFileRecursive(toolDir, (name) => name === tool);
  if (!binSrc) {
    throw new Error(`Binary ${tool} not found in ${archive}`);
  }
  const outPath = path.join(CACHE_DIR, tool);
  copyFileSync(binSrc, outPath);
  const binBytes = readFileSync(outPath);
  staged.push({
    name: tool,
    key: tool,
    file: outPath,
    size: binBytes.byteLength,
    mode: 0o755,
    sha256: sha256Hex(binBytes),
    version: ver,
  });
  console.log(`verified ${tool} v${ver} (${binBytes.byteLength} bytes)`);
}

console.log("Fetching Debian bookworm arm64 libc6 index...");
const pkgGz = await fetchBytes(`${HTTPS}deb.debian.org/debian/dists/bookworm/main/binary-arm64/Packages.gz`);
const pkgText = gunzipSync(pkgGz).toString("utf8");
const stanzas = pkgText.split("\n\n");
const libcStanza = stanzas.find((s) => /^Package:\s*libc6$/m.test(s));
if (!libcStanza) {
  throw new Error("Could not find Package: libc6 in Debian bookworm arm64 Packages.gz");
}
const debFilename = (/^Filename:\s*(\S+)$/m.exec(libcStanza) || [])[1];
const debSha256 = (/^SHA256:\s*([0-9a-f]{64})$/im.exec(libcStanza) || [])[1]?.toLowerCase();
if (!debFilename || !debSha256) {
  throw new Error("Missing Filename or SHA256 for libc6");
}
const debBytes = await fetchBytes(`${HTTPS}deb.debian.org/debian/${debFilename}`);
if (sha256Hex(debBytes) !== debSha256) {
  throw new Error("SHA256 mismatch for Debian libc6 .deb");
}
const debDir = path.join(CACHE_DIR, "extract-libc6");
mkdirSync(debDir, { recursive: true });
const debPath = path.join(debDir, "libc6.deb");
writeFileSync(debPath, debBytes);
execFileSync("ar", ["x", debPath], { cwd: debDir, stdio: "inherit" });
const dataTar = readdirSync(debDir).find((n) => n.startsWith("data.tar."));
if (!dataTar) {
  throw new Error("data.tar.* not found inside libc6.deb");
}
const rootfsDir = path.join(debDir, "rootfs");
mkdirSync(rootfsDir, { recursive: true });
execFileSync("tar", ["-xf", path.join(debDir, dataTar), "-C", rootfsDir], { stdio: "inherit" });

for (const libName of ["ld-linux-aarch64.so.1", "libc.so.6", "libm.so.6"]) {
  const found = findFileRecursive(rootfsDir, (name) => name === libName);
  if (!found) {
    throw new Error(`Missing ${libName} inside libc6.deb`);
  }
  const realSrc = realpathSync(found);
  const outPath = path.join(CACHE_DIR, libName);
  copyFileSync(realSrc, outPath);
  const bytes = readFileSync(outPath);
  staged.push({
    name: libName,
    key: libName,
    file: outPath,
    size: bytes.byteLength,
    mode: 0o755,
    sha256: sha256Hex(bytes),
    version: "glibc-2.36-debian12",
  });
  console.log(`verified ${libName} (${bytes.byteLength} bytes)`);
}

if (!SKIP_R2) {
  const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID };
  const existingManifestPath = path.join(CACHE_DIR, "existing-manifest.json");
  let existingEntries = [];
  try {
    const relManifestRes = await fetch(
      `${HTTPS}github.com/acoyfellow/spore/releases/download/spore-bins-v1/manifest.json`
    );
    if (relManifestRes.ok) {
      const parsed = await relManifestRes.json();
      if (Array.isArray(parsed.entries)) {
        existingEntries = parsed.entries;
      }
    }
  } catch {}
  try {
    execFileSync(
      "npx",
      ["wrangler", "r2", "object", "get", `${BUCKET}/manifest.json`, "--file", existingManifestPath, "--remote"],
      { stdio: "inherit", env }
    );
    if (existsSync(existingManifestPath)) {
      const parsed = JSON.parse(readFileSync(existingManifestPath, "utf8"));
      if (Array.isArray(parsed.entries)) {
        const merged = new Map(existingEntries.map((e) => [e.name, e]));
        for (const e of parsed.entries) {
          merged.set(e.name, e);
        }
        existingEntries = [...merged.values()];
      }
    }
  } catch {}

  const byName = new Map(existingEntries.map((e) => [e.name, e]));
  for (const item of staged) {
    console.log(`uploading r2://${BUCKET}/${item.key} (${statSync(item.file).size} bytes)...`);
    execFileSync(
      "npx",
      ["wrangler", "r2", "object", "put", `${BUCKET}/${item.key}`, "--file", item.file, "--remote"],
      { stdio: "inherit", env }
    );
    byName.set(item.name, {
      name: item.name,
      key: item.key,
      size: item.size,
      mode: item.mode,
      sha256: item.sha256,
    });
  }

  const manifest = {
    tag: "spore-bins-v1",
    generatedAt: new Date().toISOString(),
    entries: [...byName.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
  };
  const manifestPath = path.join(CACHE_DIR, "manifest.json");
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  execFileSync(
    "npx",
    ["wrangler", "r2", "object", "put", `${BUCKET}/manifest.json`, "--file", manifestPath, "--remote"],
    { stdio: "inherit", env }
  );
}

console.log(JSON.stringify({ ok: true, count: staged.length, staged: staged.map(({ file: _f, ...rest }) => rest) }, null, 2));
