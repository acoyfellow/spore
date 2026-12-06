import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import type { Plugin } from "vite";

const NODE_BUILTINS_RE = /^(?:node:)?(fs|os|path|child_process|module|url|perf_hooks|readline|tty|events|crypto)$/;

function piNodeShimPlugin(): Plugin {
  const prefix = "\0pi-browser-shim:";
  return {
    name: "pi-tui-browser-shims",
    enforce: "pre",
    resolveId(source) {
      const match = NODE_BUILTINS_RE.exec(source);
      if (match) {
        return `${prefix}${match[1]}`;
      }
      return null;
    },
    load(id) {
      if (!id.startsWith(prefix)) {return null;}
      const mod = id.slice(prefix.length);
      if (mod === "perf_hooks") {
        return "export const performance = globalThis.performance; export default { performance };";
      }
      if (mod === "path") {
        return [
          'export const sep = "/";',
          String.raw`export const join = (...p) => p.filter(Boolean).join("/").replace(/\x2f+/g, "/");`,
          'export const dirname = (p) => { const i = String(p).lastIndexOf("/"); return i <= 0 ? "/" : String(p).slice(0, i); };',
          'export const basename = (p) => String(p).split("/").pop() || "";',
          "export const resolve = (...p) => join(...p);",
          'export const isAbsolute = (p) => String(p).startsWith("/");',
          "export default { sep, join, dirname, basename, resolve, isAbsolute };",
        ].join("\n");
      }
      if (mod === "os") {
        return 'export const homedir = () => "/"; export const tmpdir = () => "/tmp"; export const platform = () => "browser"; export default { homedir, tmpdir, platform };';
      }
      if (mod === "fs") {
        return 'export const existsSync = () => false; export const readFileSync = () => ""; export const writeFileSync = () => {}; export const writeSync = () => {}; export const mkdirSync = () => {}; export const appendFileSync = () => {}; export const readdirSync = () => []; export const statSync = () => ({ isDirectory: () => false }); export default { existsSync, readFileSync, writeFileSync, writeSync, mkdirSync, appendFileSync, readdirSync, statSync };';
      }
      if (mod === "child_process") {
        return 'export const spawn = () => ({ stdout: { on(){} }, stderr: { on(){} }, on(){}, kill(){} }); export const execSync = () => ""; export const spawnSync = () => ({ status: 1, stdout: "", stderr: "" }); export default { spawn, execSync, spawnSync };';
      }
      if (mod === "module") {
        return 'export const createRequire = () => () => { throw new Error("native module unavailable in browser"); }; export default { createRequire };';
      }
      if (mod === "url") {
        return 'export const fileURLToPath = (u) => String(u); export const pathToFileURL = (p) => new URL("file:" + p); export default { fileURLToPath, pathToFileURL };';
      }
      if (mod === "crypto") {
        return [
          "export const randomUUID = () => globalThis.crypto.randomUUID();",
          "export const randomBytes = (n) => { const b = new Uint8Array(n); globalThis.crypto.getRandomValues(b); return b; };",
          'export const createHash = () => { let s = ""; return { update(v) { s += String(v); return this; }, digest() { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).padStart(8, "0"); } }; };',
          "export default { randomUUID, randomBytes, createHash };",
        ].join("\n");
      }
      if (mod === "events") {
        return "export class EventEmitter { constructor() { this._l = new Map(); } on(e, f) { const a = this._l.get(e) || []; a.push(f); this._l.set(e, a); return this; } off(e, f) { const a = this._l.get(e); if (a) this._l.set(e, a.filter((x) => x !== f)); return this; } emit(e, ...args) { for (const f of this._l.get(e) || []) f(...args); return true; } removeAllListeners() { this._l.clear(); return this; } } export default EventEmitter;";
      }
      return "export default {};";
    },
  };
}

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [piNodeShimPlugin(), tailwindcss()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    assetsDir: "assets",
  },
});
