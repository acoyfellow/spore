// Immutable Base + CoW Delta Overlays
// Content-addressed, reversible 4 KiB page deltas on top of immutable 64 MiB bases.

const PAGE_BYTES = 4096;

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function createDeltaOverlay(base, modified, meta = {}) {
  if (!(base instanceof Uint8Array) || !(modified instanceof Uint8Array)) {
    throw new Error("base and modified must be Uint8Array");
  }
  if (base.byteLength !== modified.byteLength) {
    throw new Error(`length mismatch: ${base.byteLength} !== ${modified.byteLength}`);
  }
  const pages = [];
  const totalPages = Math.ceil(base.byteLength / PAGE_BYTES);
  for (let p = 0; p < totalPages; p++) {
    const start = p * PAGE_BYTES;
    const end = Math.min(start + PAGE_BYTES, base.byteLength);
    let dirty = false;
    for (let i = start; i < end; i++) {
      if (base[i] !== modified[i]) {
        dirty = true;
        break;
      }
    }
    if (dirty) {
      pages.push({
        page: p,
        after: modified.slice(start, end),
      });
    }
  }
  const baseSha256 = await sha256Hex(base);
  const idParts = new Uint8Array(pages.reduce((acc, x) => acc + 4 + x.after.byteLength, 0));
  const dv = new DataView(idParts.buffer);
  let off = 0;
  for (const entry of pages) {
    dv.setUint32(off, entry.page, true);
    off += 4;
    idParts.set(entry.after, off);
    off += entry.after.byteLength;
  }
  const overlaySha256 = await sha256Hex(idParts);
  return {
    version: 1,
    baseSha256,
    overlaySha256,
    totalBytes: base.byteLength,
    pageBytes: PAGE_BYTES,
    dirtyPages: pages.length,
    meta,
    pages,
  };
}

// O(1) toggleable overlay view over an immutable base (0 base mutation, 0 64 MiB copy).
export function mountDeltaOverlay(base, overlay) {
  if (!(base instanceof Uint8Array)) {
    throw new Error("base must be Uint8Array");
  }
  if (!overlay || overlay.totalBytes !== base.byteLength) {
    throw new Error("overlay totalBytes mismatch");
  }
  const pageMap = new Map(overlay.pages.map((p) => [p.page, p.after]));
  let enabled = true;
  return {
    get enabled() {
      return enabled;
    },
    toggle(next) {
      enabled = typeof next === "boolean" ? next : !enabled;
      return enabled;
    },
    readByte(offset) {
      if (!enabled) return base[offset];
      const p = Math.floor(offset / PAGE_BYTES);
      const patch = pageMap.get(p);
      return patch ? patch[offset - p * PAGE_BYTES] : base[offset];
    },
    readPage(pageIdx) {
      const start = pageIdx * PAGE_BYTES;
      const end = Math.min(start + PAGE_BYTES, base.byteLength);
      if (enabled && pageMap.has(pageIdx)) {
        return pageMap.get(pageIdx);
      }
      return base.subarray(start, end);
    },
  };
}

// Content-addressed reversible overlay for kw_warden policies (O(1) toggle, 0 base mutation).
export async function createPolicyOverlay(basePolicy, patch = {}, meta = {}) {
  const baseObj = basePolicy && typeof basePolicy === "object" ? basePolicy : {};
  const delta = {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (JSON.stringify(baseObj[k]) !== JSON.stringify(v)) {
      delta[k] = v;
    }
  }
  const enc = new TextEncoder();
  const baseSha256 = await sha256Hex(enc.encode(JSON.stringify(baseObj)));
  const overlaySha256 = await sha256Hex(enc.encode(JSON.stringify(delta)));
  return {
    version: 1,
    kind: "kw_warden_policy",
    baseSha256,
    overlaySha256,
    keysChanged: Object.keys(delta).length,
    meta,
    delta,
  };
}

export function mountPolicyOverlay(basePolicy, overlay) {
  const baseObj = Object.freeze({ ...(basePolicy || {}) });
  const delta = overlay?.delta || {};
  let enabled = true;
  return {
    get enabled() {
      return enabled;
    },
    toggle(next) {
      enabled = typeof next === "boolean" ? next : !enabled;
      return enabled;
    },
    resolve() {
      return enabled ? { ...baseObj, ...delta } : { ...baseObj };
    },
  };
}

export function createVirtualPageTable(totalPages = 16384) {
  const table = new Uint32Array(totalPages);
  for (let i = 0; i < totalPages; i++) table[i] = i;
  return table;
}

function validatePageSwaps(vpt, swaps) {
  const len = vpt.length;
  for (let i = 0; i < swaps.length; i++) {
    const pair = swaps[i];
    if (!pair || pair.length < 2) {
      throw new RangeError(`Invalid page swap entry at index ${i}`);
    }
    const [a, b] = pair;
    if (!Number.isInteger(a) || a < 0 || a >= len || !Number.isInteger(b) || b < 0 || b >= len) {
      throw new RangeError(`Page swap out of bounds: [${a}, ${b}] for table length ${len}`);
    }
  }
}

export function applyPageSwaps(vpt, swaps) {
  validatePageSwaps(vpt, swaps);
  for (let i = 0; i < swaps.length; i++) {
    const [a, b] = swaps[i];
    const tmp = vpt[a];
    vpt[a] = vpt[b];
    vpt[b] = tmp;
  }
  return vpt;
}

export function revertPageSwaps(vpt, swaps) {
  validatePageSwaps(vpt, swaps);
  for (let i = swaps.length - 1; i >= 0; i--) {
    const [a, b] = swaps[i];
    const tmp = vpt[a];
    vpt[a] = vpt[b];
    vpt[b] = tmp;
  }
  return vpt;
}

export class DirtyPageBitset {
  constructor(totalPages = 16384) {
    this.totalPages = totalPages;
    this.words = new Uint32Array(Math.ceil(totalPages / 32));
    this.count = 0;
  }

  markDirty(pageIndex) {
    if (pageIndex < 0 || pageIndex >= this.totalPages) {
      return false;
    }
    const wordIdx = pageIndex >>> 5;
    const mask = 1 << (pageIndex & 31);
    if ((this.words[wordIdx] & mask) === 0) {
      this.words[wordIdx] |= mask;
      this.count += 1;
      return true;
    }
    return false;
  }

  isDirty(pageIndex) {
    if (pageIndex < 0 || pageIndex >= this.totalPages) {
      return false;
    }
    return (this.words[pageIndex >>> 5] & (1 << (pageIndex & 31))) !== 0;
  }

  dirtyPages() {
    const out = [];
    for (let w = 0; w < this.words.length; w += 1) {
      let bits = this.words[w];
      if (bits === 0) {
        continue;
      }
      const base = w << 5;
      while (bits !== 0) {
        const lsb = bits & -bits;
        const tz = 31 - Math.clz32(lsb);
        out.push(base + tz);
        bits ^= lsb;
      }
    }
    return out;
  }

  restoreDirtyPagesFrom(source, target, pageSize = 4096) {
    let restored = 0;
    for (let w = 0; w < this.words.length; w += 1) {
      let bits = this.words[w];
      if (bits === 0) {
        continue;
      }
      const base = w << 5;
      while (bits !== 0) {
        const lsb = bits & -bits;
        const page = base + (31 - Math.clz32(lsb));
        const off = page * pageSize;
        if (off + pageSize <= target.byteLength && off + pageSize <= source.byteLength) {
          target.set(source.subarray(off, off + pageSize), off);
          restored += 1;
        }
        bits ^= lsb;
      }
      this.words[w] = 0;
    }
    this.count = 0;
    return restored;
  }

  clear() {
    this.words.fill(0);
    this.count = 0;
  }
}
