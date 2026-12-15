import { normalizeWorkspacePath } from "./shell.mjs";

const MAX_RETAINED_STEPS = 25;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS workspace_entries (
  path TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  mode INTEGER NOT NULL,
  data BLOB,
  target TEXT,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS workspace_steps (
  step INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  summary TEXT NOT NULL,
  warden_action TEXT,
  created_at INTEGER NOT NULL,
  diff_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workspace_snapshots (
  step INTEGER NOT NULL,
  path TEXT NOT NULL,
  kind TEXT NOT NULL,
  mode INTEGER NOT NULL,
  data BLOB,
  target TEXT,
  PRIMARY KEY (step, path)
)`;

function toBytes(raw) {
  if (raw instanceof Uint8Array) {return new Uint8Array(raw);}
  if (raw instanceof ArrayBuffer) {return new Uint8Array(raw.slice(0));}
  return new Uint8Array(0);
}

function bytesEqual(a, b) {
  if (a.byteLength !== b.byteLength) {return false;}
  for (let i = 0; i < a.byteLength; i++) {
    if (a[i] !== b[i]) {return false;}
  }
  return true;
}

function encodeBase64(bytes) {
  let binary = "";
  const chunk = 0x80_00;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function decodeBase64(b64) {
  if (!b64) {return new Uint8Array(0);}
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {out[i] = binary.charCodeAt(i);}
  return out;
}

export class WorkspaceStore {
  constructor(sql, fs) {
    this.sql = sql;
    this.fs = fs;
    this.suspendSync = false;
    this.hasHistory = false;
    for (const stmt of SCHEMA_SQL.split(";").map((s) => s.trim()).filter(Boolean)) {
      this.sql.exec(stmt);
    }
    try {
      this.sql.exec("ALTER TABLE workspace_steps ADD COLUMN kernel_json TEXT");
    } catch {}
    this.hydrate();
  }

  hydrate() {
    this.suspendSync = true;
    try {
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
          this.fs.writeFile(path, toBytes(row.data), { mode });
        }
      }
    } finally {
      this.suspendSync = false;
    }
  }

  captureMap() {
    const map = new Map();
    const rows = [...this.sql.exec("SELECT path, kind, mode, data, target FROM workspace_entries ORDER BY LENGTH(path) ASC, path ASC")];
    for (const row of rows) {
      map.set(String(row.path), {
        path: String(row.path),
        kind: String(row.kind),
        mode: Number(row.mode ?? 0o644),
        data: row.kind === "file" ? toBytes(row.data) : null,
        target: row.target === null || row.target === undefined ? null : String(row.target),
      });
    }
    return map;
  }

  diffMaps(beforeMap, afterMap) {
    const added = [];
    const modified = [];
    const deleted = [];
    let unchanged = 0;
    let bytesDelta = 0;

    for (const [path, after] of afterMap) {
      const before = beforeMap.get(path);
      if (!before) {
        added.push(path);
        if (after.data) {bytesDelta += after.data.byteLength;}
        continue;
      }
      const sameKind = before.kind === after.kind;
      const sameTarget = before.target === after.target;
      const sameData =
        before.data === null && after.data === null
          ? true
          : before.data !== null && after.data !== null && bytesEqual(before.data, after.data);
      if (sameKind && sameTarget && sameData) {
        unchanged += 1;
      } else {
        modified.push(path);
        bytesDelta += (after.data?.byteLength ?? 0) - (before.data?.byteLength ?? 0);
      }
    }

    for (const [path, before] of beforeMap) {
      if (!afterMap.has(path)) {
        deleted.push(path);
        if (before.data) {bytesDelta -= before.data.byteLength;}
      }
    }

    added.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    modified.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    deleted.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return { added, modified, deleted, unchanged, bytesDelta };
  }

  restoreMap(map) {
    this._exportBundleCache = null;
    this.mutationEpoch = (this.mutationEpoch || 0) + 1;
    this.suspendSync = true;
    try {
      for (const name of this.fs.list("/")) {
        this.fs.rm(`/${name}`, { recursive: true, force: true });
      }
      this.sql.exec("DELETE FROM workspace_entries");
      const now = Date.now();
      const sorted = [...map.values()].sort((a, b) => a.path.length - b.path.length || a.path.localeCompare(b.path));
      for (const entry of sorted) {
        if (entry.kind === "dir") {
          this.fs.mkdirp(entry.path, { mode: entry.mode });
          this.sql.exec(
            "INSERT OR REPLACE INTO workspace_entries (path, kind, mode, data, target, updated_at) VALUES (?, 'dir', ?, NULL, NULL, ?)",
            entry.path,
            entry.mode,
            now,
          );
        } else if (entry.kind === "symlink") {
          this.fs.writeLink(entry.path, entry.target ?? "");
          this.sql.exec(
            "INSERT OR REPLACE INTO workspace_entries (path, kind, mode, data, target, updated_at) VALUES (?, 'symlink', ?, NULL, ?, ?)",
            entry.path,
            entry.mode,
            entry.target ?? "",
            now,
          );
        } else {
          const bytes = entry.data ? toBytes(entry.data) : new Uint8Array(0);
          this.fs.writeFile(entry.path, bytes, { mode: entry.mode });
          this.sql.exec(
            "INSERT OR REPLACE INTO workspace_entries (path, kind, mode, data, target, updated_at) VALUES (?, 'file', ?, ?, NULL, ?)",
            entry.path,
            entry.mode,
            bytes,
            now,
          );
        }
      }
    } finally {
      this.suspendSync = false;
    }
  }

  commitStep(kind, summary, wardenAction, beforeMap, kernelReceipt = null) {
    this.hasHistory = true;
    const afterMap = this.captureMap();
    const diff = this.diffMaps(beforeMap, afterMap);
    const now = Date.now();
    this.sql.exec(
      "INSERT INTO workspace_steps (kind, summary, warden_action, created_at, diff_json, kernel_json) VALUES (?, ?, ?, ?, ?, ?)",
      String(kind),
      String(summary).slice(0, 240),
      wardenAction ? String(wardenAction) : null,
      now,
      JSON.stringify(diff),
      kernelReceipt ? JSON.stringify(kernelReceipt) : null,
    );
    const latestRow = [...this.sql.exec("SELECT MAX(step) AS step FROM workspace_steps")][0];
    const step = Number(latestRow?.step ?? 1);
    for (const entry of afterMap.values()) {
      this.sql.exec(
        "INSERT OR REPLACE INTO workspace_snapshots (step, path, kind, mode, data, target) VALUES (?, ?, ?, ?, ?, ?)",
        step,
        entry.path,
        entry.kind,
        entry.mode,
        entry.kind === "file" ? (entry.data ?? new Uint8Array(0)) : null,
        entry.target,
      );
    }
    const cutoff = step - MAX_RETAINED_STEPS;
    if (cutoff > 0) {
      this.sql.exec("DELETE FROM workspace_snapshots WHERE step <= ?", cutoff);
      this.sql.exec("DELETE FROM workspace_steps WHERE step <= ?", cutoff);
    }
    return { step, diff };
  }

  listHistory(limit = 25) {
    const cap = Math.min(Math.max(1, Number(limit) || 25), MAX_RETAINED_STEPS);
    const rows = [...this.sql.exec(
      "SELECT step, kind, summary, warden_action, created_at, diff_json, kernel_json FROM workspace_steps ORDER BY step DESC LIMIT ?",
      cap,
    )];
    return rows.map((row) => ({
      step: Number(row.step),
      kind: String(row.kind),
      summary: String(row.summary),
      wardenAction: row.warden_action ? String(row.warden_action) : null,
      createdAt: Number(row.created_at),
      diff: JSON.parse(String(row.diff_json || "{}")),
      kernel: row.kernel_json ? JSON.parse(String(row.kernel_json)) : null,
    }));
  }

  currentStep() {
    const row = [...this.sql.exec("SELECT COALESCE(MAX(step), 0) AS step FROM workspace_steps")][0];
    return Number(row?.step ?? 0);
  }

  rewindTo(rawStep) {
    const target = Number(rawStep);
    if (!Number.isInteger(target) || target < 0) {
      throw new Error("step must be a non-negative integer");
    }
    if (target === 0) {
      this.restoreMap(new Map());
      this.sql.exec("DELETE FROM workspace_snapshots");
      this.sql.exec("DELETE FROM workspace_steps");
      return { step: 0, ...this.stats() };
    }
    const stepRows = [...this.sql.exec("SELECT step FROM workspace_steps WHERE step = ?", target)];
    if (!stepRows.length) {
      throw new Error(`Step ${target} not found`);
    }
    const snapRows = [...this.sql.exec(
      "SELECT path, kind, mode, data, target FROM workspace_snapshots WHERE step = ? ORDER BY LENGTH(path) ASC, path ASC",
      target,
    )];
    const map = new Map();
    for (const row of snapRows) {
      map.set(String(row.path), {
        path: String(row.path),
        kind: String(row.kind),
        mode: Number(row.mode ?? 0o644),
        data: row.kind === "file" ? toBytes(row.data) : null,
        target: row.target === null || row.target === undefined ? null : String(row.target),
      });
    }
    this.restoreMap(map);
    this.sql.exec("DELETE FROM workspace_snapshots WHERE step > ?", target);
    this.sql.exec("DELETE FROM workspace_steps WHERE step > ?", target);
    return { step: target, ...this.stats() };
  }

  exportBundle() {
    const step = this.currentStep();
    const epoch = this.mutationEpoch || 0;
    if (
      this._exportBundleCache &&
      this._exportBundleCache.step === step &&
      this._exportBundleCache.epoch === epoch
    ) {
      return this._exportBundleCache.bundle;
    }
    const map = this.captureMap();
    const entries = [...map.values()].map((entry) => ({
      path: entry.path,
      kind: entry.kind,
      mode: entry.mode,
      dataBase64: entry.kind === "file" && entry.data ? encodeBase64(entry.data) : null,
      target: entry.target,
    }));
    const bundle = { step, entries };
    this._exportBundleCache = { step, epoch, bundle };
    return bundle;
  }

  importBundle(bundle, sourceLabel = "fork") {
    const entries = Array.isArray(bundle?.entries) ? bundle.entries : [];
    const map = new Map();
    for (const item of entries) {
      const path = normalizeWorkspacePath(item.path);
      if (path === "/") {continue;}
      map.set(path, {
        path,
        kind: String(item.kind || "file"),
        mode: Number(item.mode ?? 0o644),
        data: item.kind === "file" ? decodeBase64(item.dataBase64) : null,
        target: item.target === null || item.target === undefined ? null : String(item.target),
      });
    }
    const currentMap = this.captureMap();
    const diff = this.diffMaps(currentMap, map);
    const unchanged =
      this.currentStep() > 0 &&
      diff.added.length === 0 &&
      diff.modified.length === 0 &&
      diff.deleted.length === 0;
    if (unchanged) {
      return {
        step: this.currentStep(),
        diff,
        changed: false,
        ...this.stats(),
      };
    }
    const before = new Map();
    this.sql.exec("DELETE FROM workspace_snapshots");
    this.sql.exec("DELETE FROM workspace_steps");
    this.restoreMap(map);
    const committed = this.commitStep("fork", `forked from ${sourceLabel}`, "ALLOW", before);
    return { ...committed, changed: true, ...this.stats() };
  }

  syncEntryFromFs(rawPath) {
    this._exportBundleCache = null;
    this.mutationEpoch = (this.mutationEpoch || 0) + 1;
    const path = normalizeWorkspacePath(rawPath);
    if (path === "/") {return;}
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
    if (path === "/") {return;}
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
    this._exportBundleCache = null;
    this.mutationEpoch = (this.mutationEpoch || 0) + 1;
    this.sql.exec(
      "DELETE FROM workspace_entries WHERE path = ? OR path LIKE ?",
      path,
      `${path}/%`,
    );
  }

  applyFsChange(change) {
    if (this.suspendSync || !change || !change.path) {return;}
    const path = normalizeWorkspacePath(change.path);
    if (change.type === "remove") {
      this.deleteTreeFromSql(path);
      return;
    }
    if (change.type === "rename") {
      this.deleteTreeFromSql(path);
      if (change.to) {this.syncTreeFromFs(change.to);}
      return;
    }
    this.syncEntryFromFs(path);
  }

  putFile(rawPath, bytes, mode = 0o644) {
    const path = normalizeWorkspacePath(rawPath);
    if (path === "/") {throw new Error("Cannot write to workspace root");}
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
    if (path === "/") {return null;}
    const attr = this.fs.stat(path);
    if (!attr || attr.type !== "file") {return null;}
    return this.fs.readFile(path);
  }

  deletePath(rawPath) {
    const path = normalizeWorkspacePath(rawPath);
    if (path === "/") {throw new Error("Cannot delete workspace root");}
    const existed = this.fs.exists(path);
    if (existed) {this.fs.rm(path, { recursive: true, force: true });}
    this.deleteTreeFromSql(path);
    return existed;
  }

  clearAll() {
    this._exportBundleCache = null;
    this.mutationEpoch = (this.mutationEpoch || 0) + 1;
    this.suspendSync = true;
    try {
      for (const name of this.fs.list("/")) {
        this.fs.rm(`/${name}`, { recursive: true, force: true });
      }
      this.sql.exec("DELETE FROM workspace_entries");
      if (this.hasHistory) {
        this.sql.exec("DELETE FROM workspace_snapshots");
        this.sql.exec("DELETE FROM workspace_steps");
        this.hasHistory = false;
      }
    } finally {
      this.suspendSync = false;
    }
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
