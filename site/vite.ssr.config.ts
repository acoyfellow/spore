import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  build: {
    ssr: "src/entry-server.ts",
    outDir: "../vendor",
    emptyOutDir: false,
    target: "es2022",
    minify: "esbuild",
    rollupOptions: {
      output: {
        format: "es",
        inlineDynamicImports: true,
        entryFileNames: "site-ssr.mjs",
      },
    },
  },
  ssr: {
    noExternal: true,
    target: "webworker",
  },
  resolve: {
    alias: {
      cloudterm: fileURLToPath(new URL("./src/ssr-cloudterm-stub.ts", import.meta.url)),
    },
  },
});
