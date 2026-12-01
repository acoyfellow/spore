import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID || "29db7c74093386544fed8046ef083a4b";
const BUCKET = process.env.SPORE_BINS_BUCKET || "spore-bins";
const TAG = process.env.SPORE_BINS_TAG || "spore-bins-v1";
const REPO = process.env.SPORE_REPO || "acoyfellow/spore";
const CACHE_DIR = path.resolve(process.cwd(), ".cache/spore-bins", TAG);
const SKIP_R2 = process.argv.includes("--no-r2");

mkdirSync(CACHE_DIR, { recursive: true });

execFileSync(
  "gh",
  ["release", "download", TAG, "--repo", REPO, "--dir", CACHE_DIR, "--clobber"],
  { stdio: "inherit" }
);

const files = readdirSync(CACHE_DIR)
  .filter((name) => name !== "SHA256SUMS.txt" && name !== "report.txt" && name !== "manifest.json")
  .sort();

const entries = files.map((name) => {
  const full = path.join(CACHE_DIR, name);
  const bytes = readFileSync(full);
  const st = statSync(full);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return {
    name,
    key: name,
    size: st.size,
    mode: name.endsWith(".tar.gz") ? 0o644 : 0o755,
    sha256,
  };
});

const manifest = {
  tag: TAG,
  generatedAt: new Date().toISOString(),
  entries,
};

const manifestPath = path.join(CACHE_DIR, "manifest.json");
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

if (!SKIP_R2) {
  const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID };
  for (const name of [...files, "manifest.json"]) {
    const full = path.join(CACHE_DIR, name);
    console.log(`uploading r2://${BUCKET}/${name} (${statSync(full).size} bytes)...`);
    execFileSync(
      "npx",
      ["wrangler", "r2", "object", "put", `${BUCKET}/${name}`, "--file", full, "--remote"],
      { stdio: "inherit", env }
    );
  }
}

console.log(JSON.stringify({ ok: true, tag: TAG, bucket: BUCKET, count: entries.length, entries }, null, 2));
