export const WORKSPACE_BUNDLE_ROUTE = "/_workspace/bundle";
export const WORKSPACE_BUNDLE_CONTENT_TYPE = "application/x-spore-workspace-bundle";
export const MAX_BUNDLE_PATHS = 512;
export const MAX_BUNDLE_BYTES = 8 * 1024 * 1024;
const BUNDLE_CONCURRENCY = 3;
const PREFIX_BYTES = 4;
const INTERNAL_ORIGIN = ["https:", "", "spore.internal"].join("/");

export function encodeWorkspaceBundle(entries) {
  const index = [];
  const bodies = [];
  let bodyBytes = 0;
  for (const entry of entries) {
    const bytes = entry.status === 200 ? entry.bytes : new Uint8Array(0);
    index.push([entry.path, entry.status, bytes.byteLength]);
    bodies.push(bytes);
    bodyBytes += bytes.byteLength;
  }
  const header = new TextEncoder().encode(JSON.stringify(index));
  const out = new Uint8Array(PREFIX_BYTES + header.byteLength + bodyBytes);
  new DataView(out.buffer).setUint32(0, header.byteLength);
  out.set(header, PREFIX_BYTES);
  let offset = PREFIX_BYTES + header.byteLength;
  for (const bytes of bodies) {
    out.set(bytes, offset);
    offset += bytes.byteLength;
  }
  return out;
}

export function decodeWorkspaceBundle(raw) {
  const bundle = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  if (bundle.byteLength < PREFIX_BYTES) {throw new Error("Workspace bundle is truncated");}
  const headerBytes = new DataView(bundle.buffer, bundle.byteOffset, bundle.byteLength).getUint32(0);
  let offset = PREFIX_BYTES + headerBytes;
  if (offset > bundle.byteLength) {throw new Error("Workspace bundle is truncated");}
  const index = JSON.parse(new TextDecoder().decode(bundle.subarray(PREFIX_BYTES, offset)));
  if (!Array.isArray(index)) {throw new Error("Workspace bundle index is invalid");}
  const entries = [];
  for (const [path, status, size] of index) {
    if (!Number.isSafeInteger(size) || size < 0 || offset + size > bundle.byteLength) {
      throw new Error("Workspace bundle is truncated");
    }
    entries.push({ path, status, bytes: bundle.slice(offset, offset + size) });
    offset += size;
  }
  if (offset !== bundle.byteLength) {throw new Error("Workspace bundle has trailing bytes");}
  return entries;
}

export function planWorkspaceBundles(files, { maxPaths = MAX_BUNDLE_PATHS, maxBytes = MAX_BUNDLE_BYTES } = {}) {
  const batches = [];
  let batch = [];
  let batchBytes = 0;
  for (const file of files) {
    const size = Math.max(0, Number(file.size) || 0);
    if (batch.length > 0 && (batch.length >= maxPaths || batchBytes + size > maxBytes)) {
      batches.push(batch);
      batch = [];
      batchBytes = 0;
    }
    batch.push(file.path);
    batchBytes += size;
  }
  if (batch.length > 0) {batches.push(batch);}
  return batches;
}

async function readSingleFile(stub, box, path) {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const res = await stub
    .fetch(new Request(`${INTERNAL_ORIGIN}/files${encoded}?box=${encodeURIComponent(box)}`, { method: "GET" }))
    .catch(() => null);
  if (!res || !res.ok) {return { path, status: res?.status || "network", bytes: null };}
  return { path, status: 200, bytes: new Uint8Array(await res.arrayBuffer()) };
}

async function readBatch(stub, box, paths) {
  const res = await stub
    .fetch(
      new Request(`${INTERNAL_ORIGIN}${WORKSPACE_BUNDLE_ROUTE}?box=${encodeURIComponent(box)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ paths }),
      })
    )
    .catch(() => null);
  if (res?.ok && res.headers.get("content-type") === WORKSPACE_BUNDLE_CONTENT_TYPE) {
    const entries = await res.arrayBuffer().then(decodeWorkspaceBundle).catch(() => null);
    if (entries && entries.length === paths.length && entries.every((entry, i) => entry.path === paths[i])) {
      return entries;
    }
  }
  const entries = [];
  for (const path of paths) {entries.push(await readSingleFile(stub, box, path));}
  return entries;
}

export async function readWorkspaceFiles({ stub, box, files, strict = false, problems = [] }) {
  const batches = planWorkspaceBundles(files);
  const results = [];
  for (let i = 0; i < batches.length; i += BUNDLE_CONCURRENCY) {
    const group = batches.slice(i, i + BUNDLE_CONCURRENCY);
    results.push(...(await Promise.all(group.map((paths) => readBatch(stub, box, paths)))));
  }
  const out = new Map();
  for (const entry of results.flat()) {
    if (entry.status === 200) {
      out.set(entry.path.replace(/^\/+/, ""), entry.bytes);
    } else if (strict) {
      throw new Error(`Workspace read failed for ${entry.path} (${entry.status})`);
    } else {
      problems.push({ kind: "file", path: entry.path });
    }
  }
  return out;
}
