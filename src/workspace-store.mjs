import { normalizeWorkspacePath } from "./shell.mjs";

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS workspace_entries (
  path TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  mode INTEGER NOT NULL,
  data BLOB,
  target TEXT,
  updated_at INTEGER NOT NULL
)`;

export class WorkspaceStore {
  constructor(sql, fs) {
    this.sql = sql;
    this.fs = fs;
    this.sql.exec(SCHEMA_SQL);
    this.hydrate();
  }

  hydrate() {
    const rows = [...this.sql.exec("SELECT path, kind, mode, data, target FROM workspace_entries ORDER BY LENGTH(path) ASC, path ASC")];
    for (const row of rows) {
      const path = String(row.path);
      const kind = String(row.kind);
      const mode = Number(row.mode ?? 0o644);
      if (kind === "dir") {
        this.fs.mkdirp(path, { mode });
      } else if (kind === "symlink") {
        this.fs.writeLink(path, String(row.target ?? ""));
      } else {
        const raw = row.data instanceof ArrayBuffer
          ? new Uint8Array(row.data)
          : row.data instanceof Uint8Array
            ? row.data
            : new Uint8Array(0);
        this.fs.writeFile(path, raw, { mode });
      }
    }
  }

  syncEntryFromFs(rawPath) {
    const path = normalizeWorkspacePath(rawPath);
    if (path === "/") return;
    const attr = this.fs.stat(path);
    if (!attr) {
      this.deleteTreeFromSql(path);
      return;
    }
    const now = Date.now();
    const mode = Number(attr.mode ?? (attr.type === "dir" ? 0o755 : 0o644));
    if (attr.type === "dir") {
      this.sql.exec(
        "INSERT OR REPLACE INTO workspace_entries (path, kind, mode, data, target, updated_at) VALUES (?, 'dir', ?, NULL, NULL, ?)",
        path,
        mode,
        now,
      );
      return;
    }
    if (attr.type === "symlink") {
      const target = this.fs.readlink(path);
      this.sql.exec(
        "INSERT OR REPLACE INTO workspace_entries (path, kind, mode, data, target, updated_at) VALUES (?, 'symlink', ?, NULL, ?, ?)",
        path,
        mode,
        target,
        now,
      );
      return;
    }
    const bytes = this.fs.readFile(path);
    this.sql.exec(
      "INSERT OR REPLACE INTO workspace_entries (path, kind, mode, data, target, updated_at) VALUES (?, 'file', ?, ?, NULL, ?)",
      path,
      mode,
      bytes,
      now,
    );
  }

  syncTreeFromFs(rawPath) {
    const path = normalizeWorkspacePath(rawPath);
    if (path === "/") return;
    const attr = this.fs.stat(path);
    if (!attr) {
      this.deleteTreeFromSql(path);
      return;
    }
    this.syncEntryFromFs(path);
    if (attr.type === "dir") {
      for (const name of this.fs.list(path)) {
        this.syncTreeFromFs(`${path}/${name}`);
      }
    }
  }

  deleteTreeFromSql(path) {
    this.sql.exec(
      "DELETE FROM workspace_entries WHERE path = ? OR path LIKE ?",
      path,
      `${path}/%`,
    );
  }

  applyFsChange(change) {
    if (!change || !change.path) return;
    const path = normalizeWorkspacePath(change.path);
    if (change.type === "remove") {
      this.deleteTreeFromSql(path);
      return;
    }
    if (change.type === "rename") {
      this.deleteTreeFromSql(path);
      if (change.to) this.syncTreeFromFs(change.to);
      return;
    }
    this.syncEntryFromFs(path);
  }

  putFile(rawPath, bytes, mode = 0o644) {
    const path = normalizeWorkspacePath(rawPath);
    if (path === "/") throw new Error("Cannot write to workspace root");
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const parts = path.split("/").filter(Boolean);
    let prefix = "";
    for (let i = 0; i < parts.length - 1; i++) {
      prefix += `/${parts[i]}`;
      if (!this.fs.exists(prefix)) {
        this.fs.mkdirp(prefix, { mode: 0o755 });
      }
      this.syncEntryFromFs(prefix);
    }
    this.fs.writeFile(path, data, { mode });
    this.syncEntryFromFs(path);
    return { path, size: data.byteLength };
  }

  readFile(rawPath) {
    const path = normalizeWorkspacePath(rawPath);
    if (path === "/") return null;
    const attr = this.fs.stat(path);
    if (!attr || attr.type !== "file") return null;
    return this.fs.readFile(path);
  }

  deletePath(rawPath) {
    const path = normalizeWorkspacePath(rawPath);
    if (path === "/") throw new Error("Cannot delete workspace root");
    const existed = this.fs.exists(path);
    if (existed) this.fs.rm(path, { recursive: true, force: true });
    this.deleteTreeFromSql(path);
    return existed;
  }

  clearAll() {
    for (const name of this.fs.list("/")) {
      this.fs.rm(`/${name}`, { recursive: true, force: true });
    }
    this.sql.exec("DELETE FROM workspace_entries");
  }

  listFiles() {
    const rows = [...this.sql.exec("SELECT path, kind, LENGTH(data) AS size, updated_at FROM workspace_entries ORDER BY path ASC")];
    return rows.map((row) => ({
      path: String(row.path),
      kind: String(row.kind),
      size: Number(row.size ?? 0),
      updatedAt: Number(row.updated_at ?? 0),
    }));
  }

  stats() {
    const row = [...this.sql.exec("SELECT COUNT(*) AS count, COALESCE(SUM(LENGTH(data)), 0) AS bytes FROM workspace_entries WHERE kind = 'file'")][0];
    return {
      files: Number(row?.count ?? 0),
      bytes: Number(row?.bytes ?? 0),
    };
  }
}
