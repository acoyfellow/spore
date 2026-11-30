import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { MemoryFs } from "../vendor/web.mjs";
import {
  buildExecMarkers,
  buildExecScript,
  clampTimeoutMs,
  normalizeWorkspacePath,
  parseExecOutput,
  sanitizeBoxName,
  stripAnsi,
} from "../src/shell.mjs";
import { WorkspaceStore } from "../src/workspace-store.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function createFakeSql() {
  const rows = new Map();
  return {
    rows,
    exec(sql, ...params) {
      const q = sql.trim();
      if (q.startsWith("CREATE TABLE")) return [];
      if (q.startsWith("SELECT path, kind, mode, data, target")) {
        return [...rows.values()].sort((a, b) => a.path.length - b.path.length || a.path.localeCompare(b.path));
      }
      if (q.startsWith("INSERT OR REPLACE")) {
        const isDir = q.includes("'dir'");
        const isSym = q.includes("'symlink'");
        if (isDir) {
          rows.set(params[0], { path: params[0], kind: "dir", mode: params[1], data: null, target: null, updated_at: params[2] });
        } else if (isSym) {
          rows.set(params[0], { path: params[0], kind: "symlink", mode: params[1], data: null, target: params[2], updated_at: params[3] });
        } else {
          rows.set(params[0], { path: params[0], kind: "file", mode: params[1], data: new Uint8Array(params[2]), target: null, updated_at: params[3] });
        }
        return [];
      }
      if (q.startsWith("DELETE FROM workspace_entries WHERE path = ?")) {
        const [exact, prefix] = params;
        const starts = prefix.slice(0, -1);
        for (const key of [...rows.keys()]) {
          if (key === exact || key.startsWith(starts)) rows.delete(key);
        }
        return [];
      }
      if (q === "DELETE FROM workspace_entries") {
        rows.clear();
        return [];
      }
      if (q.startsWith("SELECT path, kind, LENGTH(data)")) {
        return [...rows.values()]
          .sort((a, b) => a.path.localeCompare(b.path))
          .map((r) => ({ path: r.path, kind: r.kind, size: r.data ? r.data.byteLength : 0, updated_at: r.updated_at }));
      }
      if (q.startsWith("SELECT COUNT(*)")) {
        let count = 0;
        let bytes = 0;
        for (const r of rows.values()) {
          if (r.kind === "file") {
            count += 1;
            bytes += r.data ? r.data.byteLength : 0;
          }
        }
        return [{ count, bytes }];
      }
      throw new Error(`Unexpected SQL: ${q}`);
    },
  };
}

test("stripAnsi removes escape codes and carriage returns", () => {
  assert.equal(stripAnsi("\x1b[32mhello\x1b[0m\r\nworld\r\n"), "hello\nworld\n");
});

test("sanitizeBoxName trims input and defaults when empty", () => {
  assert.equal(sanitizeBoxName(""), "default");
  assert.equal(sanitizeBoxName("   "), "default");
  assert.equal(sanitizeBoxName(" agent-42 "), "agent-42");
});

test("normalizeWorkspacePath normalizes slashes and blocks traversal", () => {
  assert.equal(normalizeWorkspacePath("a/b/c.txt"), "/a/b/c.txt");
  assert.equal(normalizeWorkspacePath("/./dir//file.json"), "/dir/file.json");
  assert.equal(normalizeWorkspacePath(""), "/");
  assert.throws(() => normalizeWorkspacePath("../etc/passwd"), /traversal/i);
  assert.throws(() => normalizeWorkspacePath("/ok/../../escape"), /traversal/i);
});

test("clampTimeoutMs enforces bounds and fallback", () => {
  assert.equal(clampTimeoutMs(undefined, 15000), 15000);
  assert.equal(clampTimeoutMs(-5, 15000), 15000);
  assert.equal(clampTimeoutMs(10, 15000), 100);
  assert.equal(clampTimeoutMs(999999, 15000, 30000), 30000);
  assert.equal(clampTimeoutMs(4500, 15000), 4500);
});

test("parseExecOutput extracts clean stdout between start and end markers", () => {
  const { startMark, endMark } = buildExecMarkers("abc_123");
  const script = buildExecScript("uname -a", startMark, endMark);
  assert.match(script, /__SPORE_S_abc_123__/);
  assert.match(script, /__SPORE_E_abc_123__/);
  const raw = `noise\r\n${startMark}\r\nLinux unkernel 7.3.4+ aarch64\r\n${endMark}:0\r\n`;
  assert.equal(parseExecOutput(raw, startMark, endMark), "Linux unkernel 7.3.4+ aarch64\n");
});

test("WorkspaceStore persists files across MemoryFs re-hydration and handles guest changes", () => {
  const sql = createFakeSql();
  const fs1 = new MemoryFs();
  const store1 = new WorkspaceStore(sql, fs1);

  store1.putFile("/nested/data.json", new TextEncoder().encode('{"ok":true}'));
  assert.equal(store1.stats().files, 1);

  fs1.writeFile("/guest.txt", "hello from linux\n");
  store1.applyFsChange({ type: "write", path: "/guest.txt" });
  fs1.move("/guest.txt", "/moved.txt");
  store1.applyFsChange({ type: "rename", path: "/guest.txt", to: "/moved.txt" });

  const fs2 = new MemoryFs();
  const store2 = new WorkspaceStore(sql, fs2);
  assert.equal(new TextDecoder().decode(store2.readFile("/nested/data.json")), '{"ok":true}');
  assert.equal(new TextDecoder().decode(store2.readFile("/moved.txt")), "hello from linux\n");
  assert.equal(store2.readFile("/guest.txt"), null);
  assert.equal(store2.stats().files, 2);

  store2.clearAll();
  assert.equal(store2.stats().files, 0);
  assert.equal(store2.listFiles().length, 0);
});

test("vendor assets and static aarch64 binaries are staged", () => {
  assert.equal(existsSync(join(root, "vendor", "unkernel.wasm")), true);
  assert.equal(existsSync(join(root, "vendor", "web.mjs")), true);
  const webBundle = readFileSync(join(root, "vendor", "web.mjs"), "utf8");
  assert.equal(webBundle.includes("createKernelOn"), true);
  assert.equal(webBundle.includes("MemoryFs"), true);
  assert.equal(webBundle.includes("Telemetry"), true);
  assert.equal(existsSync(join(root, "vendor", "bin", "jq.bin")), true);
  assert.equal(existsSync(join(root, "vendor", "bin", "qjs.bin")), true);
  assert.equal(existsSync(join(root, "src", "fonts", "ObelMono-VF.woff2")), true);
  assert.equal(existsSync(join(root, "src", "fonts", "OFL.txt")), true);
});
