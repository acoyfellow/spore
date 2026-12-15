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

const SPARSE_BOOT_MAGIC = 0x31304253;
const SPARSE_PAGE_BYTES = 4096;
const MAX_SPARSE_BOOT_BYTES = 256 * 1024 * 1024;
export const GOLDEN_BOOT_R2_KEY = "snapshots/boot0-v1-64m.snap";

export function computeKernelSnapshotKey(kernelSha256) {
  const clean = String(kernelSha256 || "").trim().toLowerCase().replace(/[^a-f0-9]/g, "");
  if (clean.length < 12) {return GOLDEN_BOOT_R2_KEY;}
  return `snapshots/boot0-v2-${clean.slice(0, 16)}.snap`;
}

async function sha256HexBytes(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function packSparseBootMemory(memoryBytes) {
  const bytes = memoryBytes instanceof Uint8Array ? memoryBytes : new Uint8Array(memoryBytes);
  const totalBytes = bytes.byteLength;
  const pageCount = Math.ceil(totalBytes / SPARSE_PAGE_BYTES);
  const nonZeroIndices = [];
  for (let p = 0; p < pageCount; p += 1) {
    const start = p * SPARSE_PAGE_BYTES;
    const end = Math.min(totalBytes, start + SPARSE_PAGE_BYTES);
    const len = end - start;
    let nonZero = false;
    const alignedLen = len & ~3;
    if ((bytes.byteOffset + start) % 4 === 0 && alignedLen > 0) {
      const words = new Uint32Array(bytes.buffer, bytes.byteOffset + start, alignedLen >>> 2);
      for (let i = 0; i < words.length; i += 1) {
        if (words[i] !== 0) {
          nonZero = true;
          break;
        }
      }
      if (!nonZero) {
        for (let i = alignedLen; i < len; i += 1) {
          if (bytes[start + i] !== 0) {
            nonZero = true;
            break;
          }
        }
      }
    } else {
      for (let i = start; i < end; i += 1) {
        if (bytes[i] !== 0) {
          nonZero = true;
          break;
        }
      }
    }
    if (nonZero) {
      nonZeroIndices.push(p);
    }
  }
  const headerBytes = 12 + nonZeroIndices.length * 4;
  let dataBytes = 0;
  for (let i = 0; i < nonZeroIndices.length; i += 1) {
    const start = nonZeroIndices[i] * SPARSE_PAGE_BYTES;
    dataBytes += Math.min(SPARSE_PAGE_BYTES, totalBytes - start);
  }
  const packed = new Uint8Array(headerBytes + dataBytes);
  const view = new DataView(packed.buffer, packed.byteOffset, packed.byteLength);
  view.setUint32(0, SPARSE_BOOT_MAGIC, true);
  view.setUint32(4, totalBytes, true);
  view.setUint32(8, nonZeroIndices.length, true);
  let idxOff = 12;
  let dataOff = headerBytes;
  for (let i = 0; i < nonZeroIndices.length; i += 1) {
    const p = nonZeroIndices[i];
    view.setUint32(idxOff, p, true);
    idxOff += 4;
    const start = p * SPARSE_PAGE_BYTES;
    const end = Math.min(totalBytes, start + SPARSE_PAGE_BYTES);
    packed.set(bytes.subarray(start, end), dataOff);
    dataOff += end - start;
  }
  return {
    packed,
    totalBytes,
    pageCount,
    nonZeroPages: nonZeroIndices.length,
  };
}

export function unpackSparseBootMemory(packedBytes) {
  const bytes = packedBytes instanceof Uint8Array ? packedBytes : new Uint8Array(packedBytes);
  if (bytes.byteLength < 12) {
    throw new Error("Invalid sparse boot snapshot: header too short");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== SPARSE_BOOT_MAGIC) {
    throw new Error("Invalid sparse boot snapshot magic");
  }
  const totalBytes = view.getUint32(4, true);
  const nonZeroCount = view.getUint32(8, true);
  if (totalBytes > MAX_SPARSE_BOOT_BYTES) {
    throw new Error("Invalid sparse boot snapshot: totalBytes exceeds cap");
  }
  const maxPages = Math.ceil(totalBytes / SPARSE_PAGE_BYTES);
  if (nonZeroCount > maxPages) {
    throw new Error("Invalid sparse boot snapshot: nonZeroCount exceeds page count");
  }
  const headerBytes = 12 + nonZeroCount * 4;
  if (bytes.byteLength < headerBytes) {
    throw new Error("Invalid sparse boot snapshot: index table truncated");
  }
  const memory = new Uint8Array(totalBytes);
  let idxOff = 12;
  let dataOff = headerBytes;
  for (let i = 0; i < nonZeroCount; i += 1) {
    const p = view.getUint32(idxOff, true);
    idxOff += 4;
    const start = p * SPARSE_PAGE_BYTES;
    const len = Math.min(SPARSE_PAGE_BYTES, totalBytes - start);
    if (start >= totalBytes || dataOff + len > bytes.byteLength) {
      throw new Error("Invalid sparse boot snapshot: page payload out of bounds");
    }
    memory.set(bytes.subarray(dataOff, dataOff + len), start);
    dataOff += len;
  }
  return memory;
}

function encodeEnvelopeBytes(meta, gzBytes) {
  const metaBytes = new TextEncoder().encode(JSON.stringify(meta));
  const out = new Uint8Array(8 + metaBytes.byteLength + gzBytes.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, SPARSE_BOOT_MAGIC, true);
  view.setUint32(4, metaBytes.byteLength, true);
  out.set(metaBytes, 8);
  out.set(gzBytes, 8 + metaBytes.byteLength);
  return out;
}

function decodeEnvelopeBytes(envelopeBytes) {
  const bytes = envelopeBytes instanceof Uint8Array ? envelopeBytes : new Uint8Array(envelopeBytes);
  if (bytes.byteLength < 8) {
    throw new Error("Invalid boot0 envelope");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== SPARSE_BOOT_MAGIC) {
    throw new Error("Invalid boot0 envelope magic");
  }
  const metaLen = view.getUint32(4, true);
  if (8 + metaLen > bytes.byteLength) {
    throw new Error("Truncated boot0 envelope");
  }
  const meta = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + metaLen)));
  const gz = bytes.slice(8 + metaLen);
  return { meta, gz };
}

export function createGoldenBootSnapshotCache() {
  let entry = null;
  let capturing = null;
  let hydratingR2 = null;
  let restores = 0;
  let r2Hits = 0;
  let r2Writes = 0;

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
          const packedInfo = packSparseBootMemory(memory);
          const gz = await gzipSnapshotMemory(packedInfo.packed);
          entry = {
            meta,
            gz,
            sparse: true,
            rawBytes: packedInfo.totalBytes,
            sparseBytes: packedInfo.packed.byteLength,
            nonZeroPages: packedInfo.nonZeroPages,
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
    async persistToR2(bucket, key = GOLDEN_BOOT_R2_KEY, options = {}) {
      if (!entry || !bucket || typeof bucket.put !== "function") {return false;}
      try {
        const payloadSha256 = await sha256HexBytes(entry.gz);
        const kernelSha256 = typeof options?.kernelSha256 === "string" ? options.kernelSha256.trim() : "";
        const envelope = encodeEnvelopeBytes(
          {
            meta: entry.meta,
            rawBytes: entry.rawBytes,
            sparseBytes: entry.sparseBytes,
            nonZeroPages: entry.nonZeroPages,
            kernelSha256,
            payloadSha256,
          },
          entry.gz
        );
        await bucket.put(key, envelope, {
          httpMetadata: { contentType: "application/octet-stream" },
        });
        r2Writes += 1;
        return true;
      } catch {
        return false;
      }
    },
    async hydrateFromR2(bucket, key = GOLDEN_BOOT_R2_KEY, options = {}) {
      const expectedKernelSha256 =
        typeof options?.expectedKernelSha256 === "string" ? options.expectedKernelSha256.trim() : "";
      if (entry !== null) {
        if (expectedKernelSha256 && entry.kernelSha256 && entry.kernelSha256 !== expectedKernelSha256) {
          entry = null;
        } else {
          return this.hydrate();
        }
      }
      if (!bucket || typeof bucket.get !== "function") {return null;}
      if (!hydratingR2) {
        hydratingR2 = (async () => {
          try {
            const obj = await bucket.get(key);
            if (!obj) {return false;}
            const raw = new Uint8Array(await obj.arrayBuffer());
            const decoded = decodeEnvelopeBytes(raw);
            if (!decoded?.meta?.meta || !decoded.gz?.byteLength) {return false;}
            const storedKernelSha = String(decoded.meta.kernelSha256 || "").trim();
            if (expectedKernelSha256 && storedKernelSha !== expectedKernelSha256) {
              return false;
            }
            const storedPayloadSha = String(decoded.meta.payloadSha256 || "").trim();
            if (storedPayloadSha) {
              const actualPayloadSha = await sha256HexBytes(decoded.gz);
              if (actualPayloadSha !== storedPayloadSha) {
                return false;
              }
            } else if (expectedKernelSha256) {
              return false;
            }
            entry = {
              meta: decoded.meta.meta,
              gz: decoded.gz,
              sparse: true,
              kernelSha256: storedKernelSha,
              rawBytes: Number(decoded.meta.rawBytes || 0),
              sparseBytes: Number(decoded.meta.sparseBytes || 0),
              nonZeroPages: Number(decoded.meta.nonZeroPages || 0),
              gzBytes: decoded.gz.byteLength,
              capturedAt: Date.now(),
            };
            r2Hits += 1;
            return true;
          } catch {
            return false;
          } finally {
            hydratingR2 = null;
          }
        })();
      }
      const loaded = await hydratingR2;
      return loaded ? this.hydrate() : null;
    },
    async hydrate() {
      if (entry === null) {return null;}
      const raw = await gunzipSnapshotMemory(entry.gz);
      const memory = entry.sparse ? unpackSparseBootMemory(raw) : raw;
      restores += 1;
      return { ...entry.meta, memory };
    },
    stats() {
      return {
        ready: entry !== null,
        rawBytes: entry?.rawBytes ?? 0,
        sparseBytes: entry?.sparseBytes ?? 0,
        nonZeroPages: entry?.nonZeroPages ?? 0,
        gzBytes: entry?.gzBytes ?? 0,
        restores,
        r2Hits,
        r2Writes,
      };
    },
    clear() {
      entry = null;
      capturing = null;
      hydratingR2 = null;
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
