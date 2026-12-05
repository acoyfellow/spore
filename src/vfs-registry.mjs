const VFS_SERVICE_MOUNTPOINTS = Object.freeze({
  memfs: "/mnt/mem",
  mailfs: "/var/mail",
  queues: "/mnt/queues",
  browserfs: "/mnt/browser",
  iceberg: "/mnt/iceberg",
  ai: "/mnt/ai",
});

export const DEFAULT_VFS_SERVICES = Object.freeze(
  Object.entries(VFS_SERVICE_MOUNTPOINTS).map(([name, mountpoint]) =>
    Object.freeze({ name, mountpoint }),
  ),
);

export const VFS_OPS = Object.freeze(["read", "write", "list", "stat", "remove"]);

function vfsErr(code, message) {
  const error = new Error(message || code);
  error.code = code;
  return error;
}

function decodeOnce(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function assertTraversalFree(text, code) {
  const segments = decodeOnce(text)
    .split("/")
    .filter((part) => part.length > 0);
  for (const segment of segments) {
    if (segment === ".." || segment === ".") {
      throw vfsErr(code, `path traversal rejected: ${text}`);
    }
    if (segment.includes("\\")) {
      throw vfsErr(code, `path separator rejected: ${text}`);
    }
  }
  return segments;
}

export function normalizeMountpoint(rawMountpoint) {
  if (typeof rawMountpoint !== "string") {
    throw vfsErr("ERR_VFS_MOUNTPOINT", "mountpoint must be a string");
  }
  const text = rawMountpoint.trim();
  if (!text.startsWith("/")) {
    throw vfsErr("ERR_VFS_MOUNTPOINT", `mountpoint must be absolute: ${text}`);
  }
  const segments = assertTraversalFree(text, "ERR_VFS_MOUNTPOINT");
  if (segments.length === 0) {
    throw vfsErr("ERR_VFS_MOUNTPOINT", "mountpoint must not be the filesystem root");
  }
  return "/" + segments.join("/");
}

function normalizeServiceName(rawName) {
  if (typeof rawName !== "string") {
    throw vfsErr("ERR_VFS_NAME", "service name must be a string");
  }
  const name = rawName.trim();
  if (name.length === 0 || name.length > 64 || /[\s/\\]/.test(name)) {
    throw vfsErr("ERR_VFS_NAME", `invalid service name: ${String(rawName)}`);
  }
  return name;
}

function isVfsHandler(handler) {
  if (typeof handler === "function") {
    return true;
  }
  if (!handler || typeof handler !== "object") {
    return false;
  }
  if (typeof handler.handle === "function") {
    return true;
  }
  return VFS_OPS.some((op) => typeof handler[op] === "function");
}

function invokeHandler(entry, request) {
  const handler = entry.handler;
  if (typeof handler === "function") {
    return handler(request);
  }
  if (typeof handler[request.op] === "function") {
    return handler[request.op](request);
  }
  if (typeof handler.handle === "function") {
    return handler.handle(request);
  }
  throw vfsErr(
    "ERR_VFS_OP_UNSUPPORTED",
    `${entry.name} has no handler for op ${request.op}`,
  );
}

function relativePath(mountpoint, path) {
  if (path === mountpoint) {
    return "/";
  }
  return path.slice(mountpoint.length) || "/";
}

export class HotSwapVfsRegistry {
  constructor({ clock = Date.now } = {}) {
    this.clock = clock;
    this.bootedAt = this.clock();
    this.mounts = new Map();
    this.byMountpoint = new Map();
    this.dispatches = 0;
    this.reboots = 0;
  }

  get size() {
    return this.mounts.size;
  }

  has(name) {
    return this.mounts.has(String(name));
  }

  get(name) {
    const entry = this.mounts.get(String(name));
    if (!entry) {
      return null;
    }
    return this.describe(entry);
  }

  describe(entry) {
    return {
      name: entry.name,
      mountpoint: entry.mountpoint,
      version: entry.version,
      swaps: entry.swaps,
      rollbacks: entry.rollbacks,
      dispatches: entry.dispatches,
      mountedAt: entry.mountedAt,
      bootedAt: this.bootedAt,
      meta: { ...entry.meta },
      rollbackDepth: entry.previous.length,
    };
  }

  mount(name, mountpoint, handler, meta = {}) {
    const serviceName = normalizeServiceName(name);
    const mountPath = normalizeMountpoint(mountpoint);
    if (!isVfsHandler(handler)) {
      throw vfsErr("ERR_VFS_HANDLER", `invalid VFS handler for ${serviceName}`);
    }
    if (this.mounts.has(serviceName)) {
      throw vfsErr("ERR_VFS_ALREADY_MOUNTED", `${serviceName} is already mounted`);
    }
    if (this.byMountpoint.has(mountPath)) {
      throw vfsErr(
        "ERR_VFS_MOUNTPOINT_TAKEN",
        `${mountPath} already serves ${this.byMountpoint.get(mountPath)}`,
      );
    }
    const mountedAt = this.clock();
    const entry = {
      name: serviceName,
      mountpoint: mountPath,
      version: 1,
      swaps: 0,
      rollbacks: 0,
      dispatches: 0,
      handler,
      meta: meta && typeof meta === "object" ? { ...meta } : {},
      mountedAt,
      swappedAt: mountedAt,
      previous: [],
    };
    this.mounts.set(serviceName, entry);
    this.byMountpoint.set(mountPath, serviceName);
    return {
      ok: true,
      name: serviceName,
      mountpoint: mountPath,
      version: entry.version,
      rebooted: false,
      bootedAt: this.bootedAt,
    };
  }

  swap(name, newHandler, meta = null) {
    const entry = this.requireEntry(name);
    if (!isVfsHandler(newHandler)) {
      throw vfsErr("ERR_VFS_HANDLER", `invalid VFS handler for ${entry.name}`);
    }
    const at = this.clock();
    entry.previous.push({
      handler: entry.handler,
      version: entry.version,
      meta: { ...entry.meta },
      at,
    });
    entry.handler = newHandler;
    entry.version += 1;
    entry.swaps += 1;
    entry.swappedAt = at;
    if (meta && typeof meta === "object") {
      entry.meta = { ...meta };
    }
    return {
      ok: true,
      name: entry.name,
      mountpoint: entry.mountpoint,
      version: entry.version,
      swaps: entry.swaps,
      rebooted: false,
      bootedAt: this.bootedAt,
      rollbackDepth: entry.previous.length,
    };
  }

  rollback(name) {
    const entry = this.requireEntry(name);
    const previous = entry.previous.pop();
    if (!previous) {
      throw vfsErr("ERR_VFS_NO_ROLLBACK", `${entry.name} has no previous version`);
    }
    entry.handler = previous.handler;
    entry.version += 1;
    entry.rollbacks += 1;
    entry.meta = { ...previous.meta };
    entry.swappedAt = this.clock();
    return {
      ok: true,
      name: entry.name,
      mountpoint: entry.mountpoint,
      version: entry.version,
      restoredVersion: previous.version,
      rollbacks: entry.rollbacks,
      rebooted: false,
      bootedAt: this.bootedAt,
      rollbackDepth: entry.previous.length,
    };
  }

  unmount(name) {
    const entry = this.requireEntry(name);
    let disposed = false;
    if (typeof entry.handler?.dispose === "function") {
      try {
        entry.handler.dispose();
        disposed = true;
      } catch (cause) {
        const error = vfsErr(
          "ERR_VFS_DISPOSE",
          `dispose failed for ${entry.name}: ${String(cause?.message ?? cause)}`,
        );
        error.cause = cause;
        throw error;
      }
    }
    this.mounts.delete(entry.name);
    this.byMountpoint.delete(entry.mountpoint);
    entry.previous.length = 0;
    return {
      ok: true,
      name: entry.name,
      mountpoint: entry.mountpoint,
      disposed,
      rebooted: false,
      bootedAt: this.bootedAt,
    };
  }

  resolve(mountPath) {
    let best = null;
    for (const entry of this.mounts.values()) {
      const mountpoint = entry.mountpoint;
      const matches = mountPath === mountpoint || mountPath.startsWith(mountpoint + "/");
      if (!matches) {
        continue;
      }
      if (!best || mountpoint.length > best.mountpoint.length) {
        best = entry;
      }
    }
    return best;
  }

  dispatch(mountPath, op, arg) {
    if (typeof mountPath !== "string" || !mountPath.startsWith("/")) {
      throw vfsErr("ERR_VFS_PATH", `dispatch path must be absolute: ${String(mountPath)}`);
    }
    if (!VFS_OPS.includes(op)) {
      throw vfsErr("ERR_VFS_OP", `unknown VFS op: ${String(op)}`);
    }
    assertTraversalFree(mountPath, "ERR_VFS_PATH");
    const entry = this.resolve(mountPath);
    if (!entry) {
      throw vfsErr("ERR_VFS_NO_MOUNT", `no mount serves ${mountPath}`);
    }
    const request = Object.freeze({
      op,
      path: mountPath,
      relPath: relativePath(entry.mountpoint, mountPath),
      arg,
      name: entry.name,
      mountpoint: entry.mountpoint,
      version: entry.version,
      bootedAt: this.bootedAt,
    });
    const result = invokeHandler(entry, request);
    entry.dispatches += 1;
    this.dispatches += 1;
    return result;
  }

  list() {
    return [...this.mounts.values()]
      .map((entry) => this.describe(entry))
      .sort((left, right) =>
        left.mountpoint === right.mountpoint
          ? left.name.localeCompare(right.name)
          : left.mountpoint.localeCompare(right.mountpoint),
      );
  }

  snapshot() {
    return {
      v: 1,
      bootedAt: this.bootedAt,
      rebooted: false,
      reboots: this.reboots,
      dispatches: this.dispatches,
      services: this.list(),
    };
  }

  requireEntry(name) {
    const entry = this.mounts.get(String(name));
    if (!entry) {
      throw vfsErr("ERR_VFS_NOT_MOUNTED", `${String(name)} is not mounted`);
    }
    return entry;
  }
}
