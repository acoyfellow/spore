import { execFileSync } from "node:child_process";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { SELF_DEPLOY_VENDOR_ASSETS, SELF_DEPLOY_VENDOR_PREFIX } from "../src/self-deploy.mjs";

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID || "29db7c74093386544fed8046ef083a4b";
const BUCKET = process.env.SPORE_BINS_BUCKET || "spore-bins";
const CACHE_DIR = path.resolve(process.cwd(), ".cache/self-deploy-vendor");
const SKIP_R2 = process.argv.includes("--no-r2");
const ESBUILD = path.resolve(process.cwd(), "node_modules/.bin/esbuild");

mkdirSync(path.join(CACHE_DIR, "vendor"), { recursive: true });

const effectEntry = path.join(CACHE_DIR, "entry-effect.mjs");
const httpApiEntry = path.join(CACHE_DIR, "entry-effect-http-api.mjs");
writeFileSync(effectEntry, 'export { Context, Data, Effect, Layer, Schema } from "effect";\n');
writeFileSync(
  httpApiEntry,
  'export { HttpApi, HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api";\n'
);

const effectOut = path.join(CACHE_DIR, "vendor/effect.mjs");
const httpApiOut = path.join(CACHE_DIR, "vendor/effect-http-api.mjs");

execFileSync(
  ESBUILD,
  [
    effectEntry,
    "--bundle",
    "--format=esm",
    "--platform=neutral",
    "--conditions=workerd,worker,browser,import",
    "--minify",
    `--outfile=${effectOut}`,
  ],
  { stdio: "inherit" }
);

execFileSync(
  ESBUILD,
  [
    httpApiEntry,
    "--bundle",
    "--format=esm",
    "--platform=neutral",
    "--conditions=workerd,worker,browser,import",
    "--minify",
    `--outfile=${httpApiOut}`,
  ],
  { stdio: "inherit" }
);

const resolvedFiles = SELF_DEPLOY_VENDOR_ASSETS.map((asset) => {
  const localPath =
    asset.key === "vendor/effect.mjs"
      ? effectOut
      : asset.key === "vendor/effect-http-api.mjs"
        ? httpApiOut
        : path.resolve(process.cwd(), asset.key);
  const st = statSync(localPath);
  return {
    ...asset,
    localPath,
    r2Key: `${SELF_DEPLOY_VENDOR_PREFIX}${asset.key}`,
    size: st.size,
  };
});

if (!SKIP_R2) {
  const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID };
  for (const item of resolvedFiles) {
    console.log(`uploading r2://${BUCKET}/${item.r2Key} (${item.size} bytes)...`);
    execFileSync(
      "npx",
      ["wrangler", "r2", "object", "put", `${BUCKET}/${item.r2Key}`, "--file", item.localPath, "--remote"],
      { stdio: "inherit", env }
    );
  }
}

console.log(
  JSON.stringify(
    {
      ok: true,
      count: resolvedFiles.length,
      totalBytes: resolvedFiles.reduce((acc, item) => acc + item.size, 0),
      files: resolvedFiles.map(({ r2Key, size, mime }) => ({ r2Key, size, mime })),
    },
    null,
    2
  )
);
