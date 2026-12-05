function fsErr(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

export function normalizeMountPath(raw) {
  const parts = String(raw || "/")
    .replaceAll('\\', "/")
    .split("/")
    .filter((p) => p && p !== ".");
  for (const p of parts) {
    if (p === "..") {throw fsErr("EINVAL", "path traversal not allowed");}
  }
  return "/" + parts.join("/");
}

function splitParent(path) {
  const idx = path.lastIndexOf("/");
  if (idx <= 0) {return { parent: "/", name: path.slice(1) };}
  return { parent: path.slice(0, idx), name: path.slice(idx + 1) };
}

export function parseImprintManifest(manifest) {
  const raw = Array.isArray(manifest)
    ? manifest
    : Array.isArray(manifest?.files)
      ? manifest.files
      : Array.isArray(manifest?.tree)
        ? manifest.tree
        : [];
  const entries = [];
  for (const item of raw) {
    if (!item || typeof item.path !== "string") {continue;}
    if (item.type && item.type !== "blob" && item.type !== "file") {continue;}
    const path = normalizeMountPath(item.path);
    if (path === "/") {continue;}
    const oid = String(item.oid || item.sha || path);
    const size = Number.isFinite(Number(item.bytes ?? item.size)) ? Number(item.bytes ?? item.size) : 0;
    const mode = Number.isFinite(Number(item.mode)) ? Number(item.mode) : 0o644;
    entries.push({ path, oid, size, mode });
  }
  return entries;
}

export class GitLazyFs {
  constructor(opts = {}) {
    this.repo = String(opts.repo || "repo");
    this.commit = String(opts.commit || "HEAD");
    this.fetchBlob = opts.fetchBlob;
    if (typeof this.fetchBlob !== "function") {
      throw new Error("GitLazyFs requires fetchBlob(oid, path)");
    }
    this.baseFiles = new Map();
    this.baseDirs = new Set(["/"]);
    this.dirChildren = new Map([["/", new Map()]]);
    this.blobCache = new Map();
    this.overlayFiles = new Map();
    this.overlayDirs = new Set();
    this.deletedPaths = new Set();
    this.statsData = {
      totalFiles: 0,
      totalRepoBytes: 0,
      blobsFetched: 0,
      bytesFetched: 0,
      cacheHits: 0,
      fetchedPaths: [],
    };
    this.loadEntries(parseImprintManifest(opts.entries || opts.manifest || []));
  }

  loadEntries(entries) {
    for (const entry of entries) {
      const path = normalizeMountPath(entry.path);
      if (path === "/") {continue;}
      this.baseFiles.set(path, {
        path,
        oid: entry.oid,
        size: entry.size,
        mode: entry.mode || 0o644,
      });
      this.statsData.totalFiles += 1;
      this.statsData.totalRepoBytes += entry.size;
      this.ensureDirIndex(path, "file");
    }
  }

  ensureDirIndex(path, leafType) {
    const parts = path.split("/").filter(Boolean);
    let cur = "/";
    for (let i = 0; i < parts.length; i++) {
      const name = parts[i];
      const next = cur === "/" ? "/" + name : cur + "/" + name;
      const isLast = i === parts.length - 1;
      let kids = this.dirChildren.get(cur);
      if (!kids) {
        kids = new Map();
        this.dirChildren.set(cur, kids);
      }
      kids.set(name, isLast ? leafType : "dir");
      if (!isLast || leafType === "dir") {
        this.baseDirs.add(next);
        if (!this.dirChildren.has(next)) {this.dirChildren.set(next, new Map());}
      }
      cur = next;
    }
  }

  isDeleted(path) {
    if (this.deletedPaths.has(path)) {return true;}
    let cur = path;
    while (cur !== "/") {
      const { parent } = splitParent(cur);
      if (this.deletedPaths.has(parent)) {return true;}
      cur = parent;
    }
    return false;
  }

  hasDir(path) {
    if (path === "/") {return true;}
    if (this.overlayDirs.has(path)) {return true;}
    if (this.isDeleted(path)) {return false;}
    return this.baseDirs.has(path);
  }

  getFileMeta(path) {
    if (this.overlayFiles.has(path)) {
      const ov = this.overlayFiles.get(path);
      return { source: "overlay", bytes: ov.bytes, size: ov.bytes.byteLength, mode: ov.mode };
    }
    if (this.isDeleted(path)) {return null;}
    const base = this.baseFiles.get(path);
    if (!base) {return null;}
    const cached = this.blobCache.get(base.oid);
    return {
      source: "base",
      oid: base.oid,
      size: cached ? cached.byteLength : base.size,
      mode: base.mode,
    };
  }

  async resolveBaseBytes(path, meta) {
    const existing = this.blobCache.get(meta.oid);
    if (existing) {
      this.statsData.cacheHits += 1;
      return existing;
    }
    const raw = await this.fetchBlob(meta.oid, path);
    const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    this.blobCache.set(meta.oid, bytes);
    this.statsData.blobsFetched += 1;
    this.statsData.bytesFetched += bytes.byteLength;
    this.statsData.fetchedPaths.push({ path, oid: meta.oid, bytes: bytes.byteLength });
    return bytes;
  }

  getattr(rawPath) {
    const path = normalizeMountPath(rawPath);
    if (this.hasDir(path)) {
      return { type: "dir", mode: 0o755, size: 0, mtimeMs: Date.now() };
    }
    const meta = this.getFileMeta(path);
    if (!meta) {throw fsErr("ENOENT", `no such file or directory: ${path}`);}
    return { type: "file", mode: meta.mode || 0o644, size: meta.size, mtimeMs: Date.now() };
  }

  readdir(rawPath) {
    const path = normalizeMountPath(rawPath);
    if (!this.hasDir(path)) {
      if (this.getFileMeta(path)) {throw fsErr("ENOTDIR", path);}
      throw fsErr("ENOENT", path);
    }
    const entries = new Map();
    const baseKids = this.dirChildren.get(path);
    if (baseKids) {
      for (const [name, type] of baseKids.entries()) {
        const childPath = path === "/" ? "/" + name : path + "/" + name;
        if (!this.isDeleted(childPath)) {entries.set(name, { name, type });}
      }
    }
    for (const dirPath of this.overlayDirs) {
      if (dirPath === "/") {continue;}
      const { parent, name } = splitParent(dirPath);
      if (parent === path) {entries.set(name, { name, type: "dir" });}
    }
    for (const filePath of this.overlayFiles.keys()) {
      const { parent, name } = splitParent(filePath);
      if (parent === path) {entries.set(name, { name, type: "file" });}
    }
    return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  makeHandle(path, initialBytes, mode) {
    const state = { bytes: initialBytes.slice(), mode: mode || 0o644, dirty: this.overlayFiles.has(path) };
    const commit = () => {
      state.dirty = true;
      this.deletedPaths.delete(path);
      this.overlayFiles.set(path, { bytes: state.bytes, mode: state.mode });
    };
    return {
      read: (offset, length) => {
        if (offset >= state.bytes.byteLength) {return new Uint8Array(0);}
        return state.bytes.slice(offset, Math.min(state.bytes.byteLength, offset + length));
      },
      write: (offset, data) => {
        const chunk = data instanceof Uint8Array ? data : new Uint8Array(data);
        const end = offset + chunk.byteLength;
        if (end > state.bytes.byteLength) {
          const grown = new Uint8Array(end);
          grown.set(state.bytes, 0);
          state.bytes = grown;
        }
        state.bytes.set(chunk, offset);
        commit();
        return chunk.byteLength;
      },
      getattr: () => ({
        type: "file",
        mode: state.mode,
        size: state.bytes.byteLength,
        mtimeMs: Date.now(),
      }),
      setattr: (attr) => {
        if (attr.mode !== undefined) {state.mode = attr.mode;}
        if (attr.size !== undefined) {
          const next = new Uint8Array(attr.size);
          next.set(state.bytes.subarray(0, Math.min(attr.size, state.bytes.byteLength)), 0);
          state.bytes = next;
          commit();
        }
      },
      fsync: () => {},
      close: () => {},
    };
  }

  async open(rawPath, flags = { read: true, write: false, truncate: false, append: false }) {
    const path = normalizeMountPath(rawPath);
    if (this.hasDir(path)) {throw fsErr("EISDIR", path);}
    const meta = this.getFileMeta(path);
    if (!meta) {throw fsErr("ENOENT", path);}
    let bytes;
    if (flags.truncate) {
      bytes = new Uint8Array(0);
    } else if (meta.source === "overlay") {
      bytes = meta.bytes;
    } else {
      bytes = await this.resolveBaseBytes(path, meta);
    }
    const handle = this.makeHandle(path, bytes, meta.mode);
    if (flags.truncate) {
      this.deletedPaths.delete(path);
      this.overlayFiles.set(path, { bytes: new Uint8Array(0), mode: meta.mode });
    }
    return handle;
  }

  create(rawPath, mode = 0o644) {
    const path = normalizeMountPath(rawPath);
    if (this.hasDir(path) || this.getFileMeta(path)) {throw fsErr("EEXIST", path);}
    const { parent } = splitParent(path);
    if (!this.hasDir(parent)) {throw fsErr("ENOENT", parent);}
    this.deletedPaths.delete(path);
    const empty = new Uint8Array(0);
    this.overlayFiles.set(path, { bytes: empty, mode });
    return this.makeHandle(path, empty, mode);
  }

  mkdir(rawPath) {
    const path = normalizeMountPath(rawPath);
    if (this.hasDir(path) || this.getFileMeta(path)) {throw fsErr("EEXIST", path);}
    const { parent } = splitParent(path);
    if (!this.hasDir(parent)) {throw fsErr("ENOENT", parent);}
    this.deletedPaths.delete(path);
    this.overlayDirs.add(path);
  }

  remove(rawPath, isDir) {
    const path = normalizeMountPath(rawPath);
    if (path === "/") {throw fsErr("EBUSY", path);}
    if (isDir) {
      if (!this.hasDir(path)) {throw fsErr("ENOENT", path);}
      if (this.readdir(path).length > 0) {throw fsErr("ENOTEMPTY", path);}
      this.overlayDirs.delete(path);
      this.deletedPaths.add(path);
      return;
    }
    if (!this.getFileMeta(path)) {throw fsErr("ENOENT", path);}
    this.overlayFiles.delete(path);
    if (this.baseFiles.has(path)) {this.deletedPaths.add(path);}
  }

  async rename(rawFrom, rawTo) {
    const from = normalizeMountPath(rawFrom);
    const to = normalizeMountPath(rawTo);
    const meta = this.getFileMeta(from);
    if (!meta) {throw fsErr("ENOENT", from);}
    const { parent } = splitParent(to);
    if (!this.hasDir(parent)) {throw fsErr("ENOENT", parent);}
    const bytes = meta.source === "overlay" ? meta.bytes : await this.resolveBaseBytes(from, meta);
    this.overlayFiles.set(to, { bytes: bytes.slice(), mode: meta.mode });
    this.deletedPaths.delete(to);
    this.overlayFiles.delete(from);
    if (this.baseFiles.has(from)) {this.deletedPaths.add(from);}
  }

  async setattr(rawPath, attr) {
    const path = normalizeMountPath(rawPath);
    const meta = this.getFileMeta(path);
    if (!meta) {throw fsErr("ENOENT", path);}
    const bytes = meta.source === "overlay" ? meta.bytes : await this.resolveBaseBytes(path, meta);
    let nextBytes = bytes.slice();
    if (attr.size !== undefined) {
      const resized = new Uint8Array(attr.size);
      resized.set(nextBytes.subarray(0, Math.min(attr.size, nextBytes.byteLength)), 0);
      nextBytes = resized;
    }
    this.overlayFiles.set(path, { bytes: nextBytes, mode: attr.mode ?? meta.mode });
  }

  diff() {
    const added = [];
    const modified = [];
    const deleted = [];
    const decoder = new TextDecoder();
    for (const [path, ov] of this.overlayFiles.entries()) {
      const entry = {
        path,
        bytes: ov.bytes.byteLength,
        preview: decoder.decode(ov.bytes.subarray(0, 240)),
      };
      if (this.baseFiles.has(path)) {modified.push(entry);}
      else {added.push(entry);}
    }
    for (const path of this.deletedPaths) {
      if (this.baseFiles.has(path) && !this.overlayFiles.has(path)) {
        deleted.push(path);
      }
    }
    return {
      repo: this.repo,
      commit: this.commit,
      added,
      modified,
      deleted,
      dirtyCount: added.length + modified.length + deleted.length,
    };
  }

  stats() {
    const total = this.statsData.totalRepoBytes;
    const fetched = this.statsData.bytesFetched;
    const avoidedPct = total > 0 ? Number((((total - fetched) / total) * 100).toFixed(4)) : 100;
    return {
      repo: this.repo,
      commit: this.commit,
      totalFiles: this.statsData.totalFiles,
      totalRepoBytes: total,
      blobsFetched: this.statsData.blobsFetched,
      bytesFetched: fetched,
      cacheHits: this.statsData.cacheHits,
      avoidedPct,
      fetchedPaths: this.statsData.fetchedPaths,
      dirtyCount: this.overlayFiles.size + this.deletedPaths.size,
    };
  }
}

export function parseGitHubRepoSpec(spec) {
  let cleaned = String(spec || "").trim();
  if (cleaned.startsWith("http:") || cleaned.startsWith("https:")) {
    const parsed = new URL(cleaned);
    if (parsed.hostname.toLowerCase() !== "github.com") {
      throw new Error("repo must be owner/name");
    }
    cleaned = parsed.pathname.replace(/^\/+/, "");
  }
  cleaned = cleaned.replace(/\.git$/i, "");
  const m = cleaned.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (!m) {throw new Error("repo must be owner/name");}
  return { owner: m[1], repo: m[2], slug: `${m[1]}/${m[2]}` };
}

const MAX_TREE_ENTRIES = 50_000;
const MAX_BLOB_BYTES = 8 * 1024 * 1024;

export async function createGitHubLazyFs({ repo, ref = "HEAD", token, fetchImpl = fetch }) {
  const { owner, repo: name, slug } = parseGitHubRepoSpec(repo);
  const headers = {
    accept: "application/vnd.github+json",
    "user-agent": "spore-lazy-fs/1.0",
  };
  if (token) {headers.authorization = `Bearer ${token}`;}

  const treeRes = await fetchImpl(
    `https://api.github.com/repos/${owner}/${name}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
    { headers }
  );
  if (treeRes.status === 403 || treeRes.status === 429) {
    throw new Error(`GitHub rate limit hit (${treeRes.status}) for ${slug}`);
  }
  if (!treeRes.ok) {
    throw new Error(`GitHub tree lookup failed (${treeRes.status}) for ${slug}@${ref}`);
  }
  const treeJson = await treeRes.json();
  const entries = parseImprintManifest(treeJson);
  if (entries.length > MAX_TREE_ENTRIES) {
    throw new Error(`Repo has ${entries.length} files (limit ${MAX_TREE_ENTRIES})`);
  }
  const treeSha = typeof treeJson.sha === "string" && treeJson.sha ? treeJson.sha : ref;

  return new GitLazyFs({
    repo: slug,
    commit: treeSha,
    entries,
    fetchBlob: async (_oid, path) => {
      const rel = path.replace(/^\/+/, "");
      const rawUrl = `https://raw.githubusercontent.com/${owner}/${name}/${encodeURIComponent(ref)}/${rel}`;
      const rawHeaders = token ? { authorization: `Bearer ${token}` } : undefined;
      const res = await fetchImpl(rawUrl, { headers: rawHeaders });
      if (!res.ok) {throw fsErr("EIO", `blob fetch failed (${res.status}) for ${rel}`);}
      const len = Number(res.headers?.get?.("content-length") || 0);
      if (len > MAX_BLOB_BYTES) {throw fsErr("EFBIG", `blob exceeds ${MAX_BLOB_BYTES} byte limit`);}
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.byteLength > MAX_BLOB_BYTES) {throw fsErr("EFBIG", `blob exceeds ${MAX_BLOB_BYTES} byte limit`);}
      return buf;
    },
  });
}
