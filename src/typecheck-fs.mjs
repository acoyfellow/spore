import { typecheckWorkspaceWithTscRs } from "./vite-bridge.mjs";

function fsErr(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

function normalizePath(raw) {
  const parts = String(raw || "/")
    .replaceAll("\\", "/")
    .split("/")
    .filter((p) => p && p !== ".");
  for (const p of parts) {
    if (p === "..") {
      throw fsErr("EACCES", "path traversal blocked");
    }
  }
  return parts;
}

const STATIC_FILES = ["README", "status", "diagnostics.json", "summary", "check", "run"];
const README_BYTES = new TextEncoder().encode(
  "Plan 9 /mnt/typecheck VFS backed by env.TSRS (@tsrs/wasm 7.1 service binding, 0 B Wasm in main Worker).\n" +
    "Write TypeScript code to /mnt/typecheck/check or write 'workspace' to /mnt/typecheck/run, then read /mnt/typecheck/diagnostics.json and /mnt/typecheck/summary.\n"
);

export class TypecheckFs {
  constructor({ env = null, listWorkspaceFiles = null } = {}) {
    this.env = env;
    this.listWorkspaceFiles = listWorkspaceFiles;
    this.lastResult = null;
    this.runCount = 0;
  }

  async runCheck(files) {
    const t0 = performance.now();
    const res = await typecheckWorkspaceWithTscRs({ env: this.env, files });
    const elapsedMs = Number((performance.now() - t0).toFixed(2));
    this.runCount += 1;
    this.lastResult = {
      ok: Boolean(res?.ok),
      engine: res?.engine || "tsrs-service-binding",
      exitCode: Number(res?.exitCode ?? (res?.ok ? 0 : 1)),
      diagnostics: Array.isArray(res?.diagnostics) ? res.diagnostics : [],
      skipped: Boolean(res?.skipped),
      fileCount: Object.keys(files || {}).length,
      elapsedMs,
      runCount: this.runCount,
      checkedAt: new Date().toISOString(),
    };
    return this.lastResult;
  }

  async checkInline(raw) {
    const code = String(raw || "");
    if (!code.trim()) {
      throw fsErr("EINVAL", "empty_typecheck_input");
    }
    return this.runCheck({ "inline.ts": code });
  }

  async checkWorkspace() {
    if (typeof this.listWorkspaceFiles !== "function") {
      throw fsErr("ENODEV", "workspace_file_provider_unavailable");
    }
    const files = await this.listWorkspaceFiles();
    return this.runCheck(files || {});
  }

  statusBytes() {
    return new TextEncoder().encode(
      JSON.stringify(
        {
          ready: Boolean(this.env?.TSRS),
          binding: "env.TSRS (tsc-rs-worker)",
          wasmInMainWorkerBytes: 0,
          runCount: this.runCount,
          lastOk: this.lastResult?.ok ?? null,
          lastDiagnosticsCount: this.lastResult?.diagnostics?.length ?? 0,
          lastElapsedMs: this.lastResult?.elapsedMs ?? 0,
          lastEngine: this.lastResult?.engine ?? null,
        },
        null,
        2
      ) + "\n"
    );
  }

  diagnosticsBytes() {
    return new TextEncoder().encode(
      JSON.stringify(this.lastResult || { ok: true, diagnostics: [], runCount: 0 }, null, 2) + "\n"
    );
  }

  summaryBytes() {
    if (!this.lastResult) {
      return new TextEncoder().encode("no checks run yet\n");
    }
    const r = this.lastResult;
    const head = `${r.ok ? "PASS" : "FAIL"} (${r.engine}, ${r.fileCount} files, ${r.diagnostics.length} diagnostics, ${r.elapsedMs}ms)\n`;
    const lines = r.diagnostics.slice(0, 20).map((d) =>
      typeof d === "string" ? d : `${d.file || "inline.ts"}:${d.line || 0} ${d.message || JSON.stringify(d)}`
    );
    return new TextEncoder().encode(head + (lines.length ? lines.join("\n") + "\n" : ""));
  }

  readStatic(name) {
    if (name === "README") return README_BYTES;
    if (name === "status") return this.statusBytes();
    if (name === "diagnostics.json") return this.diagnosticsBytes();
    if (name === "summary") return this.summaryBytes();
    if (name === "check" || name === "run") return new Uint8Array(0);
    throw fsErr("ENOENT", name);
  }

  async getattr(rawPath) {
    const parts = normalizePath(rawPath);
    if (parts.length === 0) {
      return { type: "dir", mode: 0o755, size: 0, mtimeMs: Date.now() };
    }
    if (parts.length === 1 && STATIC_FILES.includes(parts[0])) {
      const name = parts[0];
      const writable = name === "check" || name === "run";
      const bytes = this.readStatic(name);
      return {
        type: "file",
        mode: writable ? 0o666 : 0o444,
        size: bytes.byteLength,
        mtimeMs: Date.now(),
        version: this.runCount,
      };
    }
    throw fsErr("ENOENT", rawPath);
  }

  async readdir(rawPath) {
    const parts = normalizePath(rawPath);
    if (parts.length !== 0) {
      throw fsErr("ENOTDIR", rawPath);
    }
    return STATIC_FILES.map((name) => ({ name, type: "file" }));
  }

  async open(rawPath) {
    const parts = normalizePath(rawPath);
    if (parts.length !== 1 || !STATIC_FILES.includes(parts[0])) {
      throw fsErr("ENOENT", rawPath);
    }
    return this.makeHandle(parts[0]);
  }

  async create(rawPath) {
    const parts = normalizePath(rawPath);
    if (parts.length !== 1 || (parts[0] !== "check" && parts[0] !== "run")) {
      throw fsErr("EACCES", rawPath);
    }
    return this.makeHandle(parts[0]);
  }

  makeHandle(name) {
    const self = this;
    const writable = name === "check" || name === "run";
    let writeBuf = new Uint8Array(0);
    let dirty = false;
    const readSnapshot = writable ? new Uint8Array(0) : self.readStatic(name);
    const commit = async () => {
      if (!writable || !dirty) {
        return;
      }
      dirty = false;
      if (name === "run") {
        await self.checkWorkspace();
        return;
      }
      const text = new TextDecoder().decode(writeBuf);
      if (text.trim()) {
        await self.checkInline(text);
      }
    };
    return {
      read(offset, length) {
        const src = writable ? writeBuf : readSnapshot;
        if (offset >= src.byteLength) {
          return new Uint8Array(0);
        }
        return src.slice(offset, Math.min(src.byteLength, offset + length));
      },
      write(offset, data) {
        if (!writable) {
          throw fsErr("EACCES", `${name} is read-only`);
        }
        const chunk = data instanceof Uint8Array ? data : new Uint8Array(data);
        const end = offset + chunk.byteLength;
        if (end > writeBuf.byteLength) {
          const grown = new Uint8Array(end);
          grown.set(writeBuf, 0);
          writeBuf = grown;
        }
        writeBuf.set(chunk, offset);
        dirty = true;
        return chunk.byteLength;
      },
      getattr() {
        const src = writable ? writeBuf : readSnapshot;
        return {
          type: "file",
          mode: writable ? 0o666 : 0o444,
          size: src.byteLength,
          mtimeMs: Date.now(),
          version: self.runCount,
        };
      },
      setattr(attr = {}) {
        if (writable && typeof attr.size === "number" && attr.size === 0) {
          writeBuf = new Uint8Array(0);
          dirty = false;
        }
      },
      async fsync() {
        await commit();
      },
      async close() {
        await commit();
      },
    };
  }
}
