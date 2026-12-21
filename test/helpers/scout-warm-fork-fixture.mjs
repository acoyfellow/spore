import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryFs } from "unkernel";
import { WorkspaceStore } from "../../src/workspace-store.mjs";
import { createTsrsBinding, handleWorkspaceRoute } from "./scout-warm-fork-core.mjs";
import { createSeededDoSqlite } from "./do-sqlite.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, "../..");

export function loadTypescript() {
  const req = createRequire(path.join(REPO, "site", "package.json"));
  return req("typescript");
}

export function typescriptLibDir() {
  const req = createRequire(path.join(REPO, "site", "package.json"));
  return path.dirname(req.resolve("typescript/lib/lib.es2022.d.ts"));
}

export function createNodeTsrsBinding() {
  const ts = loadTypescript();
  const libDir = typescriptLibDir();
  return createTsrsBinding(ts, {
    libDir,
    readLib: (name) => {
      const p = path.join(libDir, name);
      return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : undefined;
    },
  });
}

export function createSporeNamespace() {
  const boxes = new Map();
  const counters = { exports: 0, imports: 0 };
  function boxStore(name) {
    if (!boxes.has(name)) {
      const { sql } = createSeededDoSqlite();
      boxes.set(name, new WorkspaceStore(sql, new MemoryFs()));
    }
    return boxes.get(name);
  }
  return {
    counters,
    boxes,
    store: boxStore,
    idFromName: String,
    get(id) {
      const store = boxStore(String(id));
      return { fetch: (request) => handleWorkspaceRoute(store, request, counters) };
    },
  };
}

export function seedBox(ns, box, files) {
  const store = ns.store(box);
  const enc = new TextEncoder();
  const before = store.captureMap();
  for (const [p, text] of Object.entries(files)) {
    store.putFile(`/${p}`, enc.encode(text));
  }
  store.commitStep("exec", "seed", "ALLOW", before);
  return store;
}
