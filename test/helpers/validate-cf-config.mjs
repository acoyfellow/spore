import { InputConfigSchema } from "@cloudflare/config";
import * as cfPublic from "@cloudflare/config/public";
import * as esbuild from "esbuild";

const WORKER_IMPORT_RE = /^\s*import\s+\*\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)\s+from\s+["']([^"']+)["']\s+with\s*\{\s*type:\s*["']cf-worker["']\s*\}\s*;?\s*$/gm;
const CF_CONFIG_IMPORT_RE = /^\s*import\s*\{([^}]+)\}\s*from\s*["'](?:cf\/config|@cloudflare\/config(?:\/public)?)["']\s*;?\s*$/gm;

export async function evaluateCfConfigTs(source) {
  const entrypointSpecs = [];
  let rewritten = String(source || "");
  rewritten = rewritten.replace(WORKER_IMPORT_RE, (_full, ident, spec) => {
    entrypointSpecs.push({ ident, spec });
    return `const ${ident} = ${JSON.stringify(spec)};`;
  });
  let importedCfConfig = false;
  rewritten = rewritten.replace(CF_CONFIG_IMPORT_RE, (_full, names) => {
    importedCfConfig = true;
    const cleaned = names
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .join(", ");
    return `const { ${cleaned} } = __cfPublic;`;
  });
  if (!importedCfConfig) {
    throw new Error("cloudflare.config.ts must import from cf/config or @cloudflare/config");
  }
  const transformed = await esbuild.transform(rewritten, {
    loader: "ts",
    format: "iife",
    globalName: "__cfMod",
    target: "es2022",
  });
  const fn = new Function("__cfPublic", `${transformed.code}\nreturn __cfMod.default;`);
  const config = fn(cfPublic);
  if (!config || typeof config !== "object") {
    throw new Error("cloudflare.config.ts did not default-export a defineConfig() object");
  }
  const parsed = InputConfigSchema.parse(config);
  return {
    config,
    parsed,
    entrypoints: entrypointSpecs,
  };
}
