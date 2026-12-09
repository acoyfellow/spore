import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/index.mjs" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "spore",
    entrypoint,
    compatibilityDate: "2026-11-01",
    compatibilityFlags: ["nodejs_compat"],
    workersDev: true,
    observability: { enabled: true },
    env: {
      SPORE_BINS: bindings.r2({ name: "spore-bins" }),
      ARTIFACTS: bindings.artifacts({ namespace: "spore" }),
      ANALYTICS: bindings.analyticsEngineDataset({ name: "spore_events" }),
      AI: bindings.ai(),
      LOADER: bindings.workerLoader(),
      BROWSER: bindings.browser(),
      CF_VERSION_METADATA: bindings.versionMetadata(),
      ASSETS: bindings.assets(),
    },
    exports: {
      LinuxBox: exports.durableObject({ storage: "sqlite" }),
      BoxRegistry: exports.durableObject({ storage: "sqlite" }),
    },
  },
});
