export async function gzipSnapshotMemory(memoryBytes) {
  const bytes = memoryBytes instanceof Uint8Array ? memoryBytes : new Uint8Array(memoryBytes);
  const stream = new CompressionStream("gzip");
  const writer = stream.writable.getWriter();
  const writePromise = writer.write(bytes).then(() => writer.close());
  const compressed = new Uint8Array(await new Response(stream.readable).arrayBuffer());
  await writePromise;
  return compressed;
}

export async function gunzipSnapshotMemory(gzipBytes) {
  const bytes = gzipBytes instanceof Uint8Array ? gzipBytes : new Uint8Array(gzipBytes);
  const stream = new DecompressionStream("gzip");
  const writer = stream.writable.getWriter();
  const writePromise = writer.write(bytes).then(() => writer.close());
  const raw = new Uint8Array(await new Response(stream.readable).arrayBuffer());
  await writePromise;
  return raw;
}

export function createGoldenBootSnapshotCache() {
  let entry = null;
  let capturing = null;
  let restores = 0;

  return {
    has() {
      return entry !== null;
    },
    async capture(snapshot) {
      if (entry !== null || !snapshot || !snapshot.memory) {return false;}
      if (capturing) {return capturing;}
      capturing = (async () => {
        try {
          const { memory, ...meta } = snapshot;
          const gz = await gzipSnapshotMemory(memory);
          entry = {
            meta,
            gz,
            rawBytes: memory.byteLength,
            gzBytes: gz.byteLength,
            capturedAt: Date.now(),
          };
          return true;
        } finally {
          capturing = null;
        }
      })();
      return capturing;
    },
    async hydrate() {
      if (entry === null) {return null;}
      const memory = await gunzipSnapshotMemory(entry.gz);
      restores += 1;
      return { ...entry.meta, memory };
    },
    stats() {
      return {
        ready: entry !== null,
        rawBytes: entry?.rawBytes ?? 0,
        gzBytes: entry?.gzBytes ?? 0,
        restores,
      };
    },
    clear() {
      entry = null;
      capturing = null;
      restores = 0;
    },
  };
}

export function createHeadOidCache({ maxEntries = 64 } = {}) {
  const cap = Math.max(1, Math.floor(Number(maxEntries) || 64));
  const store = new Map();

  const makeKey = (repoKey, headOid) => `${String(repoKey || "")}:${String(headOid || "").toLowerCase()}`;

  const touch = (key, value) => {
    store.delete(key);
    store.set(key, value);
    while (store.size > cap) {
      const oldest = store.keys().next().value;
      if (oldest === undefined) {break;}
      store.delete(oldest);
    }
  };

  return {
    get(repoKey, headOid) {
      const key = makeKey(repoKey, headOid);
      const hit = store.get(key);
      if (!hit) {return null;}
      touch(key, hit);
      return new Set(hit);
    },
    set(repoKey, headOid, oidSet) {
      if (!repoKey || !headOid || !oidSet) {return;}
      touch(makeKey(repoKey, headOid), new Set(oidSet));
    },
    recordCommit(repoKey, prevHeadOid, newHeadOid, addedOids = []) {
      if (!repoKey || !newHeadOid) {return false;}
      const base = prevHeadOid ? store.get(makeKey(repoKey, prevHeadOid)) : null;
      if (!base) {return false;}
      const next = new Set(base);
      for (const oid of addedOids) {
        if (typeof oid === "string" && oid) {next.add(oid);}
      }
      touch(makeKey(repoKey, newHeadOid), next);
      return true;
    },
    size() {
      return store.size;
    },
    clear() {
      store.clear();
    },
  };
}
