import { loadPrebuiltFiles, readPrebuiltEntries, sha256Hex } from "./preview-prebuilt.mjs";

const CACHE_NAME = "preview-pin-packs";
const PACK_URL = "https://spore.customer0.dev/__preview-pins/v1/";
const PACK_HEADERS = Object.freeze({ "cache-control": "public, max-age=604800", "content-type": "application/octet-stream" });

async function openCache() {
  return globalThis.caches?.open?.(CACHE_NAME);
}

async function readPack(cache, url, entries) {
  const response = await cache.match(url);
  if (!response) {return null;}
  const pack = new Uint8Array(await response.arrayBuffer());
  if (pack.byteLength !== entries.reduce((sum, { bytes }) => sum + bytes, 0)) {return null;}
  let end = 0;
  const files = entries.map(({ path, sha256, bytes }) => {
    end += bytes;
    return { path, sha256, content: pack.subarray(end - bytes, end) };
  });
  const hashes = await Promise.all(files.map(({ content }) => sha256Hex(content)));
  return hashes.every((hash, index) => hash === files[index].sha256) ? new Map(files.map(({ path, content }) => [path, content])) : null;
}

function writePack(cache, url, entries, files) {
  const body = new Blob(entries.map(({ path }) => files.get(path)));
  return cache.put(url, new Response(body, { headers: PACK_HEADERS }));
}

export async function loadPinnedFiles(workspace, bucket, { waitUntil, timing, open = openCache } = {}) {
  const entries = readPrebuiltEntries(workspace);
  const cache = waitUntil && entries.length > 1 ? await open().catch(() => null) : null;
  if (!cache) {return loadPrebuiltFiles(workspace, bucket);}
  const url = `${PACK_URL}${await sha256Hex(new TextEncoder().encode(JSON.stringify(entries.map(({ sha256, bytes }) => [sha256, bytes]))))}`;
  const packed = await readPack(cache, url, entries).catch(() => null);
  timing?.mark("pack");
  if (packed) {return packed;}
  const files = await loadPrebuiltFiles(workspace, bucket);
  timing?.mark("pins");
  waitUntil(writePack(cache, url, entries, files).catch(() => null));
  return files;
}
