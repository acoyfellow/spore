import { ExecutionError, FileError, LineScanner, err, ok } from "@earendil-works/pi-durable/env";
import { canonicalizeSporeStep } from "./warden/core.mjs";

const WORKSPACE_ROOT = "/workspace";
const DEFAULT_TIMEOUT_MS = 60_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function normalizeAbsolute(rawPath, cwd = WORKSPACE_ROOT) {
  const input = String(rawPath || "").trim();
  const combined = input.startsWith("/")
    ? input
    : `${String(cwd || WORKSPACE_ROOT).replace(/\/+$/, "")}/${input}`;
  const parts = [];
  for (const part of combined.split("/")) {
    if (!part || part === ".") {continue;}
    if (part === "..") {
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  return `/${parts.join("/")}`;
}

export function toWorkspaceRelative(absPath) {
  const norm = normalizeAbsolute(absPath, WORKSPACE_ROOT);
  if (norm === WORKSPACE_ROOT) {return "/";}
  if (norm.startsWith(`${WORKSPACE_ROOT}/`)) {
    return norm.slice(WORKSPACE_ROOT.length);
  }
  return null;
}

function fileError(code, message, path) {
  return err(new FileError(code, message, path));
}

function notSupported(what) {
  return fileError("not_supported", `${what} is not supported in Spore ExecutionEnv`);
}

function toBytes(content) {
  if (content instanceof Uint8Array) {return content;}
  return encoder.encode(String(content ?? ""));
}

function quoteShell(text) {
  return `'${String(text).replaceAll("'", String.raw`'\''`)}'`;
}

function makeBytesReader(bytes, info) {
  return {
    info: () => Promise.resolve(ok(info)),
    read: (offset, length) => Promise.resolve(ok(bytes.subarray(offset, offset + length))),
    scanLines: (options) => {
      const scanner = new LineScanner(options.startLine, options.endLine);
      scanner.push(bytes);
      return Promise.resolve(ok(scanner.finish()));
    },
    close: () => Promise.resolve(),
  };
}

export function sporeExecutionEnv(box, cwd = WORKSPACE_ROOT) {
  const boxName = String(box?.boxName || "default");
  const resolvePath = (path) => normalizeAbsolute(path, cwd);

  const checkWarden = (action, target) => {
    if (!box?.warden?.inspect) {return { blocked: false, action: "ALLOW" };}
    return box.warden.inspect(canonicalizeSporeStep(action, target));
  };

  const trace = (kind, details) => {
    try {
      box?.tracer?.setBoxId?.(boxName);
      box?.tracer?.record?.(kind, {
        ...details,
        bitboardHex: box?.kwWarden?.bitboard?.snapshot?.()?.hex || "",
      });
    } catch {}
  };

  const statWorkspace = (absPath) => {
    const rel = toWorkspaceRelative(absPath);
    if (!rel) {return null;}
    if (rel === "/") {
      return {
        name: "workspace",
        path: WORKSPACE_ROOT,
        kind: "directory",
        size: 0,
        mtimeMs: Date.now(),
      };
    }
    const entries = box.workspaceStore.listFiles();
    const exact = entries.find((entry) => entry.path === rel);
    if (exact) {
      return {
        name: rel.split("/").at(-1) || rel,
        path: absPath,
        kind: exact.kind === "dir" ? "directory" : exact.kind === "symlink" ? "symlink" : "file",
        size: Number(exact.size || 0),
        mtimeMs: Number(exact.updatedAt || Date.now()),
      };
    }
    const prefix = `${rel}/`;
    const hasChild = entries.some((entry) => entry.path.startsWith(prefix));
    if (hasChild) {
      return {
        name: rel.split("/").at(-1) || rel,
        path: absPath,
        kind: "directory",
        size: 0,
        mtimeMs: Date.now(),
      };
    }
    return null;
  };

  const readWorkspaceBytes = (absPath) => {
    const rel = toWorkspaceRelative(absPath);
    if (!rel || rel === "/") {
      return fileError("is_directory", `Cannot read directory: ${absPath}`, absPath);
    }
    const verdict = checkWarden("read_file", rel);
    if (verdict.blocked) {
      trace("warden_deny", { target: `pi_read:${rel}`, ruleId: verdict.action, verdict: "deny" });
      return fileError("permission_denied", `Blocked by Sundog Warden (-EPERM): ${verdict.action}`, absPath);
    }
    const bytes = box.workspaceStore.readFile(rel);
    if (!bytes) {
      return fileError("not_found", `No such file: ${absPath}`, absPath);
    }
    trace("file_read", { path: absPath, verdict: "ok", bytesOut: bytes.byteLength });
    return ok(bytes);
  };

  const writeWorkspaceBytes = async (absPath, bytes) => {
    const rel = toWorkspaceRelative(absPath);
    if (!rel || rel === "/") {
      return fileError("invalid", `Writes are restricted to ${WORKSPACE_ROOT}: ${absPath}`, absPath);
    }
    const verdict = checkWarden("write_file", rel);
    if (verdict.blocked) {
      trace("warden_deny", { target: `pi_write:${rel}`, ruleId: verdict.action, verdict: "deny" });
      return fileError("permission_denied", `Blocked by Sundog Warden (-EPERM): ${verdict.action}`, absPath);
    }
    const beforeMap = box.workspaceStore.captureMap();
    const saved = box.workspaceStore.putFile(rel, bytes);
    box.workspaceStore.commitStep("pi_write", saved.path, verdict.action || "ALLOW", beforeMap);
    if (box.flushGuestFsCache) {
      await box.flushGuestFsCache();
    }
    trace("file_write", { path: absPath, verdict: "ok", bytesIn: bytes.byteLength });
    return ok(undefined);
  };

  const listWorkspaceDir = (absPath) => {
    const rel = toWorkspaceRelative(absPath);
    if (!rel) {
      return fileError("not_found", `No such directory: ${absPath}`, absPath);
    }
    const entries = box.workspaceStore.listFiles();
    const prefix = rel === "/" ? "/" : `${rel}/`;
    const children = new Map();
    for (const entry of entries) {
      if (!entry.path.startsWith(prefix)) {continue;}
      const tail = entry.path.slice(prefix.length);
      if (!tail) {continue;}
      const slash = tail.indexOf("/");
      if (slash === -1) {
        children.set(tail, {
          name: tail,
          path: `${absPath === "/" ? "" : absPath}/${tail}`,
          kind: entry.kind === "dir" ? "directory" : entry.kind === "symlink" ? "symlink" : "file",
          size: Number(entry.size || 0),
          mtimeMs: Number(entry.updatedAt || Date.now()),
        });
      } else {
        const dirName = tail.slice(0, slash);
        if (!children.has(dirName)) {
          children.set(dirName, {
            name: dirName,
            path: `${absPath === "/" ? "" : absPath}/${dirName}`,
            kind: "directory",
            size: 0,
            mtimeMs: Number(entry.updatedAt || Date.now()),
          });
        }
      }
    }
    return ok([...children.values()].sort((a, b) => a.name.localeCompare(b.name)));
  };

  return {
    id: `spore-box:${boxName}`,
    cwd,
    absolutePath: (path) => Promise.resolve(ok(resolvePath(path))),
    joinPath: (parts) => Promise.resolve(ok(normalizeAbsolute(parts.join("/"), WORKSPACE_ROOT))),
    canonicalPath: (path) => Promise.resolve(ok(resolvePath(path))),
    exists: async (path) => {
      const full = resolvePath(path);
      if (statWorkspace(full)) {return ok(true);}
      if (!box.execShell) {return ok(false);}
      const res = await box.execShell(`test -e ${quoteShell(full)}`, { cwd, timeoutMs: 10_000, quiet: true });
      return ok(Number(res.exitCode) === 0);
    },
    fileInfo: async (path) => {
      const full = resolvePath(path);
      const local = statWorkspace(full);
      if (local) {return ok(local);}
      if (!box.execShell) {return fileError("not_found", `No such file: ${full}`, full);}
      const res = await box.execShell(`stat -c '%F|%s|%Y' ${quoteShell(full)}`, { cwd, timeoutMs: 10_000, quiet: true });
      if (Number(res.exitCode) !== 0) {return fileError("not_found", `No such file: ${full}`, full);}
      const [kindText = "", sizeText = "0", mtimeText = "0"] = String(res.stdout || "").trim().split("|");
      const kind = kindText.includes("directory") ? "directory" : kindText.includes("link") ? "symlink" : "file";
      return ok({
        name: full.split("/").at(-1) || full,
        path: full,
        kind,
        size: Number(sizeText) || 0,
        mtimeMs: (Number(mtimeText) || 0) * 1000,
      });
    },
    listDir: async (path) => {
      const full = resolvePath(path);
      const rel = toWorkspaceRelative(full);
      if (rel) {return listWorkspaceDir(full);}
      if (!box.execShell) {return fileError("not_found", `No such directory: ${full}`, full);}
      const res = await box.execShell(`ls -1A ${quoteShell(full)}`, { cwd, timeoutMs: 10_000, quiet: true });
      if (Number(res.exitCode) !== 0) {return fileError("not_found", `No such directory: ${full}`, full);}
      const items = String(res.stdout || "")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((name) => ({
          name,
          path: `${full === "/" ? "" : full}/${name}`,
          kind: "file",
          size: 0,
          mtimeMs: Date.now(),
        }));
      return ok(items);
    },
    readTextFile: async (path) => {
      const full = resolvePath(path);
      const res = readWorkspaceBytes(full);
      if (res.ok) {return ok(decoder.decode(res.value));}
      if (res.error.code === "permission_denied") {return res;}
      if (!box.execShell) {return res;}
      const out = await box.execShell(`cat ${quoteShell(full)}`, { cwd, timeoutMs: 15_000, quiet: true });
      if (Number(out.exitCode) !== 0) {return fileError("not_found", `No such file: ${full}`, full);}
      return ok(String(out.stdout || ""));
    },
    readBinaryFile: async (path) => {
      const full = resolvePath(path);
      return readWorkspaceBytes(full);
    },
    readTextLines: async (path, options) => {
      const full = resolvePath(path);
      const res = readWorkspaceBytes(full);
      if (!res.ok) {return res;}
      const lines = decoder.decode(res.value).split("\n");
      return ok(options?.maxLines !== undefined ? lines.slice(0, options.maxLines) : lines);
    },
    openBinaryReader: async (path) => {
      const full = resolvePath(path);
      const bytesRes = readWorkspaceBytes(full);
      if (!bytesRes.ok) {return bytesRes;}
      const info = statWorkspace(full) || {
        name: full.split("/").at(-1) || full,
        path: full,
        kind: "file",
        size: bytesRes.value.byteLength,
        mtimeMs: Date.now(),
      };
      return ok(makeBytesReader(bytesRes.value, info));
    },
    writeFile: async (path, content) => {
      const full = resolvePath(path);
      return writeWorkspaceBytes(full, toBytes(content));
    },
    appendFile: async (path, content) => {
      const full = resolvePath(path);
      const rel = toWorkspaceRelative(full);
      if (!rel || rel === "/") {
        return fileError("invalid", `Writes are restricted to ${WORKSPACE_ROOT}: ${full}`, full);
      }
      const existing = box.workspaceStore.readFile(rel) || new Uint8Array(0);
      const extra = toBytes(content);
      const merged = new Uint8Array(existing.byteLength + extra.byteLength);
      merged.set(existing, 0);
      merged.set(extra, existing.byteLength);
      return writeWorkspaceBytes(full, merged);
    },
    truncateFile: async (path, size = 0) => {
      const full = resolvePath(path);
      const rel = toWorkspaceRelative(full);
      if (!rel || rel === "/") {return fileError("invalid", `Invalid path: ${full}`, full);}
      const existing = box.workspaceStore.readFile(rel) || new Uint8Array(0);
      return writeWorkspaceBytes(full, existing.subarray(0, Math.max(0, Number(size) || 0)));
    },
    flushFile: () => Promise.resolve(ok(undefined)),
    createDir: async (path) => {
      const full = resolvePath(path);
      const rel = toWorkspaceRelative(full);
      if (rel && rel !== "/") {
        if (box.workspaceFs?.mkdirp) {
          box.workspaceFs.mkdirp(rel);
        }
        return ok(undefined);
      }
      if (!box.execShell) {return ok(undefined);}
      const res = await box.execShell(`mkdir -p ${quoteShell(full)}`, { cwd, timeoutMs: 10_000, quiet: true });
      return Number(res.exitCode) === 0 ? ok(undefined) : fileError("unknown", res.stderr || "mkdir failed", full);
    },
    remove: async (path) => {
      const full = resolvePath(path);
      const rel = toWorkspaceRelative(full);
      if (!rel || rel === "/") {
        return fileError("invalid", `Cannot remove ${full}`, full);
      }
      const verdict = checkWarden("delete_file", rel);
      if (verdict.blocked) {
        trace("warden_deny", { target: `pi_delete:${rel}`, ruleId: verdict.action, verdict: "deny" });
        return fileError("permission_denied", `Blocked by Sundog Warden (-EPERM): ${verdict.action}`, full);
      }
      const beforeMap = box.workspaceStore.captureMap();
      box.workspaceStore.deletePath(rel);
      box.workspaceStore.commitStep("pi_delete", rel, verdict.action || "ALLOW", beforeMap);
      if (box.flushGuestFsCache) {
        await box.flushGuestFsCache();
      }
      return ok(undefined);
    },
    renameFile: async (source, destination) => {
      const srcFull = resolvePath(source);
      const dstFull = resolvePath(destination);
      const srcBytes = readWorkspaceBytes(srcFull);
      if (!srcBytes.ok) {return srcBytes;}
      const written = await writeWorkspaceBytes(dstFull, srcBytes.value);
      if (!written.ok) {return written;}
      const srcRel = toWorkspaceRelative(srcFull);
      if (srcRel && srcRel !== "/") {
        const beforeMap = box.workspaceStore.captureMap();
        box.workspaceStore.deletePath(srcRel);
        box.workspaceStore.commitStep("pi_rename", `${srcRel} -> ${dstFull}`, "ALLOW", beforeMap);
        if (box.flushGuestFsCache) {
          await box.flushGuestFsCache();
        }
      }
      return ok(undefined);
    },
    exec: async (command, options, context) => {
      const line = Array.isArray(command) ? command.map(quoteShell).join(" ") : String(command || "");
      const verdict = checkWarden("exec", line);
      if (verdict.blocked) {
        trace("warden_deny", { target: `pi_exec:${line.slice(0, 80)}`, ruleId: verdict.action, verdict: "deny" });
        return err(new ExecutionError("spawn_error", `Blocked by Sundog Warden (-EPERM): ${verdict.action}`));
      }
      if (!box.execShell) {
        return err(new ExecutionError("shell_unavailable", "Linux 7.3 shell unavailable"));
      }
      const timeoutMs = options?.timeout === undefined ? DEFAULT_TIMEOUT_MS : Number(options.timeout) * 1000;
      const execCwd = options?.cwd ? resolvePath(options.cwd) : cwd;
      try {
        const result = await box.execShell(line, { cwd: execCwd, timeoutMs, env: options?.env });
        const stdout = String(result?.stdout || "");
        const stderr = String(result?.stderr || "");
        if (stdout.length > 0) {
          options?.onOutput?.(stdout, context, { stream: "stdout" });
        }
        if (stderr.length > 0) {
          options?.onOutput?.(stderr, context, { stream: "stderr" });
        }
        trace("pi_exec", {
          target: line.slice(0, 120),
          verdict: Number(result?.exitCode ?? 0) === 0 ? "ok" : "fail",
          bytesOut: stdout.length + stderr.length,
        });
        return ok({ exitCode: Number(result?.exitCode ?? 0) });
      } catch (cause) {
        return err(new ExecutionError("spawn_error", String(cause?.message || cause)));
      }
    },
    openTextLineReader: () => Promise.resolve(notSupported("openTextLineReader")),
    openDirReader: () => Promise.resolve(notSupported("openDirReader")),
    listFiles: async (path) => {
      const full = resolvePath(path || WORKSPACE_ROOT);
      const rel = toWorkspaceRelative(full);
      if (!rel) {return ok({ entries: [], truncated: false });}
      const prefix = rel === "/" ? "/" : `${rel}/`;
      const files = box.workspaceStore
        .listFiles()
        .filter((f) => f.kind === "file" && f.path.startsWith(prefix))
        .map((f) => ({
          name: f.path.split("/").at(-1) || f.path,
          path: `${WORKSPACE_ROOT}${f.path}`,
          kind: "file",
          size: Number(f.size || 0),
          mtimeMs: Number(f.updatedAt || Date.now()),
        }));
      return ok({ entries: files, truncated: false });
    },
    watch: () => Promise.resolve(notSupported("watch")),
    createTempDir: () => Promise.resolve(ok(`${WORKSPACE_ROOT}/.tmp-${crypto.randomUUID().slice(0, 8)}`)),
    createTempFile: () => Promise.resolve(ok(`${WORKSPACE_ROOT}/.tmp-${crypto.randomUUID().slice(0, 8)}.tmp`)),
    cleanup: () => Promise.resolve(),
  };
}
