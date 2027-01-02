import { applyGitDelta, bytesToHex, hashGitObject, inflateZlibChunk } from "./git-smart-http.mjs";

const TYPES = { 1: "commit", 2: "tree", 3: "blob", 4: "tag" };
const OFS_DELTA = 6;
const REF_DELTA = 7;
const EMPTY = new Uint8Array(0);
export const PACK_READER_LIMITS = Object.freeze({
  packBytes: 40 * 1024 * 1024,
  objects: 50_000,
  objectBytes: 24 * 1024 * 1024,
  cacheBytes: 8 * 1024 * 1024,
  files: 5000,
  fileBytes: 1500 * 1024,
  totalBytes: 24 * 1024 * 1024,
});

function createSink(capacity, limit) {
  let buffer = new Uint8Array(Math.min(Math.max(capacity, 65_536), limit));
  let length = 0;
  return {
    push(bytes) {
      const needed = length + bytes.length;
      if (needed > limit) {throw new Error("Git pack is too large");}
      if (needed > buffer.length) {
        const grown = new Uint8Array(Math.min(limit, Math.max(needed, buffer.length * 2)));
        grown.set(buffer.subarray(0, length));
        buffer = grown;
      }
      buffer.set(bytes, length);
      length = needed;
    },
    finish: () => buffer.subarray(0, length),
  };
}

export async function readUploadPackStream(response, limit = PACK_READER_LIMITS.packBytes, expectedBytes = 0) {
  const sink = createSink(Number(response.headers.get("content-length") || expectedBytes), limit);
  const reader = response.body.getReader();
  const header = new Uint8Array(4);
  let headerSize = 0;
  let left = 0;
  let band = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {break;}
      let at = 0;
      while (at < value.length) {
        if (left === 0) {
          header[headerSize++] = value[at++];
          if (headerSize < 4) {continue;}
          headerSize = 0;
          const size = Number.parseInt(String.fromCharCode(...header), 16);
          if (!Number.isInteger(size) || (size > 0 && size < 4)) {throw new Error("Git response framing is invalid");}
          left = Math.max(0, size - 4);
          band = 0;
          continue;
        }
        if (band === 0) {
          band = value[at++];
          left -= 1;
          continue;
        }
        const take = Math.min(left, value.length - at);
        if (band === 1) {sink.push(value.subarray(at, at + take));}
        if (band === 3) {throw new Error("Git engine reported an error");}
        at += take;
        left -= take;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (left > 0 || headerSize > 0) {throw new Error("Git response is truncated");}
  return sink.finish();
}

function createContentCache(limit) {
  const items = new Map();
  let used = 0;
  return {
    get(key) {
      const value = items.get(key);
      if (value) {
        items.delete(key);
        items.set(key, value);
      }
      return value;
    },
    set(key, value) {
      if (items.has(key) || value.length > limit) {return;}
      items.set(key, value);
      used += value.length;
      for (const [oldest, bytes] of items) {
        if (used <= limit) {break;}
        items.delete(oldest);
        used -= bytes.length;
      }
    },
  };
}

function readEntryHeader(pack, start) {
  let at = start;
  const next = () => {
    if (at >= pack.length) {throw new Error("Git pack is truncated");}
    return pack[at++];
  };
  let byte = next();
  const code = (byte >>> 4) & 7;
  let size = byte & 15;
  let scale = 16;
  while (byte & 0x80) {
    byte = next();
    size += (byte & 0x7f) * scale;
    scale *= 128;
  }
  let baseOffset = -1;
  let baseOid = "";
  if (code === OFS_DELTA) {
    byte = next();
    let distance = byte & 0x7f;
    while (byte & 0x80) {
      byte = next();
      distance = (distance + 1) * 128 + (byte & 0x7f);
    }
    baseOffset = start - distance;
  } else if (code === REF_DELTA) {
    if (at + 20 > pack.length) {throw new Error("Git pack is truncated");}
    baseOid = bytesToHex(pack.subarray(at, at + 20));
    at += 20;
  } else if (!TYPES[code]) {
    throw new Error("Git pack has an unsupported object");
  }
  return { code, size, baseOffset, baseOid, dataStart: at };
}

export async function indexPack(pack, limits = PACK_READER_LIMITS) {
  const view = new DataView(pack.buffer, pack.byteOffset, pack.byteLength);
  if (pack.length < 32 || view.getUint32(0) !== 0x5041434b || view.getUint32(4) !== 2) {throw new Error("Git pack header is invalid");}
  const count = view.getUint32(8);
  if (count > limits.objects) {throw new Error("Git pack has too many objects");}
  const cache = createContentCache(limits.cacheBytes);
  const offsets = new Map();
  const entries = new Map();

  const inflate = async (entry) => {
    if (entry.size > limits.objectBytes) {throw new Error("Git object is too large");}
    const chunk = await inflateZlibChunk(pack, entry.dataStart, entry.size);
    if (chunk.inflated.length !== entry.size) {throw new Error("Git object size does not match");}
    return chunk;
  };

  const contentAt = async (offset) => {
    const deltas = [];
    let cursor = offset;
    let content = cache.get(cursor);
    while (!content) {
      const entry = entries.get(cursor);
      if (!entry) {throw new Error("Git delta base is missing");}
      const { inflated } = await inflate(entry);
      if (entry.base === -1) {
        content = inflated;
      } else {
        deltas.push(inflated);
        cursor = entry.base;
        content = cache.get(cursor);
      }
    }
    while (deltas.length > 0) {content = applyGitDelta(content, deltas.pop());}
    cache.set(offset, content);
    return content;
  };

  let at = 12;
  for (let index = 0; index < count; index += 1) {
    const header = readEntryHeader(pack, at);
    const isDelta = header.code === OFS_DELTA || header.code === REF_DELTA;
    const base = header.code === REF_DELTA ? offsets.get(header.baseOid) ?? -1 : header.baseOffset;
    if (isDelta && !entries.has(base)) {throw new Error("Git delta base is missing");}
    const entry = { size: header.size, dataStart: header.dataStart, base, type: isDelta ? entries.get(base).type : TYPES[header.code] };
    const chunk = await inflate(entry);
    const content = isDelta ? applyGitDelta(await contentAt(base), chunk.inflated) : chunk.inflated;
    if (content.length > limits.objectBytes) {throw new Error("Git object is too large");}
    entry.length = content.length;
    cache.set(at, content);
    entries.set(at, entry);
    const { hash } = await hashGitObject(entry.type, content);
    entry.at = at;
    entry.end = header.dataStart + chunk.bytesConsumed;
    entry.sameAs = offsets.get(hash) ?? -1;
    if (entry.sameAs === -1) {offsets.set(hash, at);}
    at = entry.end;
  }
  return {
    entries: () => [...entries.values()],
    has: (oid) => offsets.has(oid),
    oids: () => [...offsets.keys()],
    async read(oid) {
      const offset = offsets.get(oid);
      if (offset === undefined) {return null;}
      const { type, length } = entries.get(offset);
      return { type, length, content: await contentAt(offset) };
    },
    stat(oid) {
      const entry = entries.get(offsets.get(oid));
      return entry ? { type: entry.type, length: entry.length } : null;
    },
  };
}

export function parseTree(content) {
  const out = [];
  let at = 0;
  while (at < content.length) {
    const space = content.indexOf(32, at);
    const nul = content.indexOf(0, space);
    if (space < 0 || nul < 0 || nul + 21 > content.length) {throw new Error("Git tree is malformed");}
    const name = new TextDecoder().decode(content.subarray(space + 1, nul));
    if (!name || name === "." || name === ".." || name === ".git" || name.includes("/")) {throw new Error("Git tree has an unsafe name");}
    out.push({ mode: new TextDecoder().decode(content.subarray(at, space)), name, oid: bytesToHex(content.subarray(nul + 1, nul + 21)) });
    at = nul + 21;
  }
  return out;
}

export async function readCommitTree(index, commitOid, limits = PACK_READER_LIMITS) {
  const commit = await index.read(commitOid);
  if (commit?.type !== "commit") {throw new Error("Git commit is missing from the pack");}
  const root = /^tree ([0-9a-f]{40})\n/.exec(new TextDecoder().decode(commit.content.subarray(0, 64)))?.[1];
  const files = new Map();
  const skipped = [];
  const queue = [{ oid: root, prefix: "" }];
  let total = 0;
  for (const { oid, prefix } of queue) {
    if (queue.length > limits.files * 4) {throw new Error("Git tree has too many folders");}
    const tree = await index.read(oid);
    if (tree?.type !== "tree") {throw new Error("Git tree is missing from the pack");}
    for (const entry of parseTree(tree.content)) {
      const path = `${prefix}${entry.name}`;
      if (entry.mode === "40000") {
        queue.push({ oid: entry.oid, prefix: `${path}/` });
        continue;
      }
      if (!entry.mode.startsWith("100") || path.startsWith(".spore/")) {continue;}
      const blob = index.stat(entry.oid);
      if (blob?.type !== "blob") {throw new Error("Git blob is missing from the pack");}
      if (blob.length > limits.fileBytes) {
        skipped.push(path);
        continue;
      }
      total += blob.length;
      if (files.size >= limits.files) {throw new Error(`This repo has more than ${limits.files.toLocaleString("en-US")} files, the most a workspace holds`);}
      if (total > limits.totalBytes) {throw new Error(`This repo has more than ${Math.floor(limits.totalBytes / 1024 / 1024)} MB of files, the most a workspace holds`);}
      files.set(path, entry.oid);
    }
  }
  return { files, skipped, bytes: total };
}

async function findConflict({ readBase, next, local }) {
  if (local.length === 0) {return "";}
  const base = await readBase();
  if (!base) {return local[0];}
  const folders = new Set();
  for (const path of [...next.files.keys(), ...next.skipped]) {
    for (let at = path.indexOf("/"); at > 0; at = path.indexOf("/", at + 1)) {folders.add(path.slice(0, at));}
  }
  const oversized = new Set([...base.skipped, ...next.skipped]);
  const isBlocked = (path) => oversized.has(path) || folders.has(path) || base.files.get(path) !== next.files.get(path) || path.split("/").some((_, at, parts) => at > 0 && next.files.has(parts.slice(0, at).join("/")));
  return local.find(isBlocked) ?? "";
}

export async function planWorkspaceSync({ index, commitOid, baseOid = "", current, overwrite = false, limits = PACK_READER_LIMITS }) {
  return planTreeSync({
    current,
    overwrite,
    next: await readCommitTree(index, commitOid, limits),
    readBase: () => (index.stat(baseOid)?.type === "commit" ? readCommitTree(index, baseOid, limits) : null),
    isCommitted: (hash) => index.has(hash),
    readBlob: async (oid) => (await index.read(oid)).content,
  });
}

export async function planTreeSync({ next, readBase, isCommitted, readBlob, current, overwrite = false }) {
  const { files, skipped, bytes: total } = next;
  const kept = new Set(skipped);
  const deletes = [];
  const unchanged = new Set();
  const local = [];
  for (const [path, bytes] of current) {
    const { hash } = await hashGitObject("blob", bytes ?? EMPTY);
    if (files.get(path) === hash) {unchanged.add(path);}
    else if (!overwrite && !(await isCommitted(hash))) {
      local.push(path);
      continue;
    }
    if (!files.has(path) && !kept.has(path)) {deletes.push(path);}
  }
  const conflict = await findConflict({ readBase, next, local });
  if (conflict) {return { ok: false, skipped: "local_modifications", path: conflict };}
  const readCommitted = async (path) => (files.has(path) ? readBlob(files.get(path)) : null);
  const committed = new Map();
  for (const path of local) {committed.set(path, await readCommitted(path));}
  const writes = new Map();
  for (const path of files.keys()) {
    if (!unchanged.has(path) && !committed.has(path)) {writes.set(path, await readCommitted(path));}
  }
  return { ok: true, writes, local: committed, deletes, unchanged: unchanged.size, oversized: skipped, total: files.size, bytes: total };
}
