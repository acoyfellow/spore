import { sha256Hex } from "./preview-prebuilt.mjs";
import { decodeWorkspaceBundle, encodeWorkspaceBundle } from "./workspace-bundle.mjs";

const CACHE_NAME = "preview-file-packs";
const PACK_URL = "https://spore.customer0.dev/__preview-files/v1/";
const PACK_HEADERS = Object.freeze({ "cache-control": "public, max-age=86400", "content-type": "application/octet-stream" });
const LIMITS = Object.freeze({ minBytes: 256 * 1024, maxBytes: 16 * 1024 * 1024 });

async function openCache() {
  return globalThis.caches?.open?.(CACHE_NAME);
}

async function packUrl({ box, epoch, secret }) {
  return `${PACK_URL}${await sha256Hex(new TextEncoder().encode(JSON.stringify([secret, box, epoch])))}`;
}

export function isPublicWorkspace({ record, owner, name, publicBoxes }) {
  if (record) {return record.visibility === "public";}
  return Boolean(owner && name) && publicBoxes.some((entry) => entry.ownerHandle === owner && entry.name === name);
}

export function createPreviewFilePack({ box, epoch, secret, isPublic, open = openCache, limits = LIMITS }) {
  const isUsable = Boolean(isPublic && box && epoch && secret);
  return {
    async read() {
      if (!isUsable) {return null;}
      try {
        const response = await (await open())?.match(await packUrl({ box, epoch, secret }));
        if (!response) {return null;}
        const entries = decodeWorkspaceBundle(await response.arrayBuffer());
        return entries.length > 0 ? new Map(entries.map(({ path, bytes }) => [path, bytes])) : null;
      } catch {
        return null;
      }
    },
    async write(fileMap) {
      if (!isUsable) {return false;}
      const entries = [...fileMap].map(([path, bytes]) => ({ path, status: 200, bytes }));
      if (!entries.every(({ bytes }) => bytes instanceof Uint8Array)) {return false;}
      const total = entries.reduce((sum, { bytes }) => sum + bytes.byteLength, 0);
      if (total < limits.minBytes || total > limits.maxBytes) {return false;}
      try {
        const cache = await open();
        if (!cache) {return false;}
        await cache.put(await packUrl({ box, epoch, secret }), new Response(encodeWorkspaceBundle(entries), { headers: PACK_HEADERS }));
        return true;
      } catch {
        return false;
      }
    },
  };
}
