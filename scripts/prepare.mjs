import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules", "unkernel", "dist");
const dst = join(root, "vendor");

if (!existsSync(join(src, "unkernel.wasm"))) {
  throw new Error("Missing node_modules/unkernel/dist/unkernel.wasm — run npm install first.");
}

mkdirSync(join(dst, "_chunks"), { recursive: true });
copyFileSync(join(src, "unkernel.wasm"), join(dst, "unkernel.wasm"));
for (const chunk of ["core.mjs", "vk-host.mjs", "vk-shader.mjs"]) {
  copyFileSync(join(src, "_chunks", chunk), join(dst, "_chunks", chunk));
}

const web = readFileSync(join(src, "web.mjs"), "utf8").replaceAll(
  "import.meta.url",
  '"https://spore.local/"',
);
writeFileSync(join(dst, "web.mjs"), web);
console.log("prepared vendor/ from unkernel");
