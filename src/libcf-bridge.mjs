import { sha256Hex } from "./core/primitives.mjs";

const ENCODER = new TextEncoder();
const LIBCF_ORIGIN = ["https:", "", "spore-libcf.internal"].join("/");

export function isLibcfBound(env) {
  return Boolean(env?.LIBCF && typeof env.LIBCF.fetch === "function");
}

function writeU32Le(buf, offset, value) {
  buf[offset] = value & 0xff;
  buf[offset + 1] = (value >>> 8) & 0xff;
  buf[offset + 2] = (value >>> 16) & 0xff;
  buf[offset + 3] = (value >>> 24) & 0xff;
}

export function padDimTo16(dim) {
  const n = Math.max(16, Math.min(256, Number(dim) || 16));
  return Math.ceil(n / 16) * 16;
}

export function quantizeUnitVectorInt8(vec, paddedDim) {
  const out = new Int8Array(paddedDim);
  const n = Math.min(paddedDim, Array.isArray(vec) ? vec.length : 0);
  let maxAbs = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(Number(vec[i]) || 0);
    if (a > maxAbs) {maxAbs = a;}
  }
  const scale = maxAbs > 0 ? 127 / maxAbs : 0;
  for (let i = 0; i < n; i++) {
    const q = Math.round((Number(vec[i]) || 0) * scale);
    out[i] = Math.max(-127, Math.min(127, q));
  }
  return out;
}

export async function libcfDigest(env, payload) {
  if (!isLibcfBound(env)) {
    return { ok: false, error: "env.LIBCF is not bound" };
  }
  const t0 = performance.now();
  const res = await env.LIBCF.fetch(
    new Request(`${LIBCF_ORIGIN}/digest/1`, {
      method: "POST",
      body: typeof payload === "string" ? payload : payload,
    })
  );
  const text = (await res.text()).trim();
  const execMs = Math.round((performance.now() - t0) * 100) / 100;
  if (!res.ok) {
    return { ok: false, status: res.status, error: text.slice(0, 160), execMs };
  }
  return { ok: true, sha256: text, execMs };
}

export async function libcfSearchVectors(env, { vectors, query, topK = 5 }) {
  if (!isLibcfBound(env)) {
    return { ok: false, error: "env.LIBCF is not bound" };
  }
  if (!Array.isArray(vectors) || vectors.length === 0 || !Array.isArray(query) || query.length === 0) {
    return { ok: false, error: "vectors and query are required" };
  }
  const n = vectors.length;
  const d = padDimTo16(query.length);
  const k = Math.max(1, Math.min(100, Math.min(n, Number(topK) || 5)));
  const totalBytes = (n + 1) * d;
  if (totalBytes > 1024 * 1024) {
    return { ok: false, error: "payload exceeds 1 MiB libcf wire limit" };
  }

  const packed = new Uint8Array(totalBytes);
  const qInt8 = quantizeUnitVectorInt8(query, d);
  for (let i = 0; i < n; i++) {
    const vInt8 = quantizeUnitVectorInt8(vectors[i], d);
    packed.set(new Uint8Array(vInt8.buffer, vInt8.byteOffset, vInt8.byteLength), i * d);
  }
  packed.set(new Uint8Array(qInt8.buffer, qInt8.byteOffset, qInt8.byteLength), n * d);

  const t0 = performance.now();
  const res = await env.LIBCF.fetch(
    new Request(`${LIBCF_ORIGIN}/search?n=${n}&d=${d}&q=1&k=${k}`, {
      method: "POST",
      body: packed,
    })
  );
  if (!res.ok) {
    return { ok: false, status: res.status, error: (await res.text()).slice(0, 160) };
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  const execMs = Math.round((performance.now() - t0) * 100) / 100;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const hits = [];
  for (let i = 0; i + 8 <= buf.byteLength; i += 8) {
    hits.push({
      index: view.getUint32(i, true),
      rawScore: view.getInt32(i + 4, true),
    });
  }
  return { ok: true, engine: "libcf-cpp23-simd128", n, d, k, execMs, hits };
}

export function packPageDeltaPayload(prevBytes, nextBytes) {
  const prev = prevBytes instanceof Uint8Array ? prevBytes : new Uint8Array(prevBytes || 0);
  const next = nextBytes instanceof Uint8Array ? nextBytes : new Uint8Array(nextBytes || 0);
  const out = new Uint8Array(4 + prev.byteLength + next.byteLength);
  writeU32Le(out, 0, prev.byteLength);
  if (prev.byteLength > 0) {out.set(prev, 4);}
  if (next.byteLength > 0) {out.set(next, 4 + prev.byteLength);}
  return out;
}

export async function libcfPageDelta(env, { prev, next, pageSize = 4096 }) {
  if (!isLibcfBound(env)) {
    return { ok: false, error: "env.LIBCF is not bound" };
  }
  const packed = packPageDeltaPayload(prev, next);
  if (packed.byteLength > 1024 * 1024) {
    return { ok: false, error: "payload exceeds 1 MiB libcf wire limit" };
  }
  const t0 = performance.now();
  const res = await env.LIBCF.fetch(
    new Request(`${LIBCF_ORIGIN}/page-delta?pageSize=${pageSize}`, {
      method: "POST",
      body: packed,
    })
  );
  const execMs = Math.round((performance.now() - t0) * 100) / 100;
  if (!res.ok) {
    return { ok: false, status: res.status, error: (await res.text()).slice(0, 160), execMs };
  }
  const data = await res.json();
  return { ...data, execMs };
}

export function packTreeHashPayload(commitOid, entries) {
  const commitBytes = ENCODER.encode(String(commitOid || ""));
  let est = 4 + commitBytes.byteLength + 4;
  for (let i = 0; i < entries.length; i++) {
    const [p, content] = entries[i];
    const pLen = String(p).length * 3;
    const cLen = typeof content === "string" ? content.length * 3 : content.byteLength;
    est += 8 + pLen + cLen;
  }
  const out = new Uint8Array(est);
  let pos = 0;
  writeU32Le(out, pos, commitBytes.byteLength);
  pos += 4;
  out.set(commitBytes, pos);
  pos += commitBytes.byteLength;
  writeU32Le(out, pos, entries.length);
  pos += 4;
  for (let i = 0; i < entries.length; i++) {
    const [p, content] = entries[i];
    const pStart = pos + 4;
    const pRes = ENCODER.encodeInto(String(p), out.subarray(pStart));
    writeU32Le(out, pos, pRes.written);
    pos = pStart + pRes.written;
    const bStart = pos + 4;
    if (typeof content === "string") {
      const bRes = ENCODER.encodeInto(content, out.subarray(bStart));
      writeU32Le(out, pos, bRes.written);
      pos = bStart + bRes.written;
    } else {
      const bytes = content instanceof Uint8Array ? content : new Uint8Array(content);
      writeU32Le(out, pos, bytes.byteLength);
      out.set(bytes, bStart);
      pos = bStart + bytes.byteLength;
    }
  }
  return out.subarray(0, pos);
}

export async function libcfTreeHash(env, { commitOid, entries }) {
  if (!isLibcfBound(env)) {
    return { ok: false, error: "env.LIBCF is not bound" };
  }
  const packed = packTreeHashPayload(commitOid, entries);
  if (packed.byteLength > 1024 * 1024) {
    return { ok: false, error: "payload exceeds 1 MiB libcf wire limit" };
  }
  const t0 = performance.now();
  const res = await env.LIBCF.fetch(
    new Request(`${LIBCF_ORIGIN}/tree-hash`, {
      method: "POST",
      body: packed,
    })
  );
  const execMs = Math.round((performance.now() - t0) * 100) / 100;
  if (!res.ok) {
    return { ok: false, status: res.status, error: (await res.text()).slice(0, 160), execMs };
  }
  const data = await res.json();
  return { ...data, execMs };
}

function jsInt8TopK(packed, n, d, k) {
  const qOff = n * d;
  const scores = [];
  for (let i = 0; i < n; i++) {
    let dot = 0;
    const base = i * d;
    for (let j = 0; j < d; j++) {
      const a = packed[base + j] << 24 >> 24;
      const b = packed[qOff + j] << 24 >> 24;
      dot += a * b;
    }
    scores.push({ index: i, rawScore: dot });
  }
  scores.sort((a, b) => (b.rawScore !== a.rawScore ? b.rawScore - a.rawScore : a.index - b.index));
  return scores.slice(0, k);
}

export async function runLibcfSingleWorkload(env, { workload = "memfs", engine = "libcf", rounds = 4 } = {}) {
  const cleanWorkload = String(workload || "memfs").toLowerCase();
  const cleanEngine = String(engine || "libcf").toLowerCase();
  const iter = Math.max(1, Math.min(12, Number(rounds) || 4));
  if (cleanEngine === "libcf" && !isLibcfBound(env)) {
    return { ok: false, error: "env.LIBCF is not bound" };
  }

  if (cleanWorkload === "memfs") {
    const nVec = 3800;
    const dim = 256;
    const k = 5;
    const searchBuf = new Uint8Array((nVec + 1) * dim);
    for (let i = 0; i < searchBuf.length; i++) {
      searchBuf[i] = ((i * 73 + 19) % 251) - 125;
    }
    let lastTop = null;
    for (let r = 0; r < iter; r++) {
      if (cleanEngine === "js") {
        lastTop = jsInt8TopK(searchBuf, nVec, dim, k);
      } else {
        const res = await env.LIBCF.fetch(
          new Request(`${LIBCF_ORIGIN}/search?n=${nVec}&d=${dim}&q=1&k=${k}`, {
            method: "POST",
            body: searchBuf,
          })
        );
        const bytes = new Uint8Array(await res.arrayBuffer());
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        lastTop = [];
        for (let i = 0; i + 8 <= bytes.byteLength; i += 8) {
          lastTop.push({ index: view.getUint32(i, true), rawScore: view.getInt32(i + 4, true) });
        }
      }
    }
    return {
      ok: true,
      workload: "memfs",
      engine: cleanEngine,
      rounds: iter,
      totalMacs: nVec * dim * iter,
      topHit: lastTop?.[0] || null,
      topHits: lastTop,
    };
  }

  if (cleanWorkload === "imprint") {
    const treeEntries = [];
    for (let i = 0; i < 600; i++) {
      const p = `src/mod-${String(i).padStart(4, "0")}.mjs`;
      const body = `export const id = ${i};\nexport const sum = (a, b) => a + b + ${i};\n`;
      treeEntries.push([p, body]);
    }
    const commitOid = "commit-bench-001";
    let sealHash = "";
    for (let r = 0; r < iter; r++) {
      if (cleanEngine === "js") {
        const leaves = [];
        for (const [p, body] of treeEntries) {
          leaves.push(`${p}\0${await sha256Hex(body)}`);
        }
        sealHash = await sha256Hex(`imprint-v1\n${commitOid}\n${leaves.join("\n")}`);
      } else {
        const res = await libcfTreeHash(env, { commitOid, entries: treeEntries });
        if (!res.ok) {return res;}
        sealHash = res.sealHash;
      }
    }
    return {
      ok: true,
      workload: "imprint",
      engine: cleanEngine,
      rounds: iter,
      totalFilesHashed: treeEntries.length * iter,
      sealHash,
    };
  }

  if (cleanWorkload === "hibernate") {
    const pageBytes = 4096;
    const totalPages = 120;
    const prevMem = new Uint8Array(totalPages * pageBytes);
    const nextMem = new Uint8Array(totalPages * pageBytes);
    for (let p = 0; p < totalPages; p++) {
      if (p < 40) {continue;}
      const base = p * pageBytes;
      for (let j = 0; j < pageBytes; j++) {
        prevMem[base + j] = (p * 31 + j * 7) & 0xff;
        nextMem[base + j] = p >= 100 ? ((p * 31 + j * 7 + 1) & 0xff) : prevMem[base + j];
      }
    }
    let dirtyCount = 0;
    let memorySha256 = "";
    for (let r = 0; r < iter; r++) {
      if (cleanEngine === "js") {
        dirtyCount = 0;
        for (let p = 0; p < totalPages; p++) {
          const start = p * pageBytes;
          const np = nextMem.subarray(start, start + pageBytes);
          let zero = true;
          for (let j = 0; j < pageBytes; j++) {
            if (np[j] !== 0) {zero = false; break;}
          }
          if (zero) {continue;}
          const pp = prevMem.subarray(start, start + pageBytes);
          let same = true;
          for (let j = 0; j < pageBytes; j++) {
            if (pp[j] !== np[j]) {same = false; break;}
          }
          if (!same) {
            dirtyCount++;
            await sha256Hex(np);
          }
        }
        memorySha256 = await sha256Hex(nextMem);
      } else {
        const res = await libcfPageDelta(env, { prev: prevMem, next: nextMem, pageSize: pageBytes });
        if (!res.ok) {return res;}
        dirtyCount = res.dirtyCount;
        memorySha256 = res.memorySha256;
      }
    }
    return {
      ok: true,
      workload: "hibernate",
      engine: cleanEngine,
      rounds: iter,
      totalPagesScanned: totalPages * iter,
      dirtyCount,
      memorySha256,
    };
  }

  return { ok: false, error: `Unknown workload: ${cleanWorkload}` };
}

function jsInt8TopKBatch(packed, n, d, q, k) {
  const results = [];
  for (let qi = 0; qi < q; qi++) {
    const qOff = (n + qi) * d;
    const scores = [];
    for (let i = 0; i < n; i++) {
      let dot = 0;
      const base = i * d;
      for (let j = 0; j < d; j++) {
        const a = packed[base + j] << 24 >> 24;
        const b = packed[qOff + j] << 24 >> 24;
        dot += a * b;
      }
      scores.push({ index: i, rawScore: dot });
    }
    scores.sort((a, b) => (b.rawScore !== a.rawScore ? b.rawScore - a.rawScore : a.index - b.index));
    results.push(...scores.slice(0, k));
  }
  return results;
}

export async function runLibcfBatchedWorkload(env, { workload = "memfs", engine = "libcf", rounds = 1 } = {}) {
  const cleanWorkload = String(workload || "memfs").toLowerCase();
  const cleanEngine = String(engine || "libcf").toLowerCase();
  if (cleanEngine === "libcf" && !isLibcfBound(env)) {
    return { ok: false, error: "env.LIBCF is not bound" };
  }

  if (cleanWorkload === "memfs") {
    const nVec = 3800;
    const dim = 256;
    const q = Math.max(1, Math.min(32, Number(rounds) || 32));
    const k = 5;
    const searchBuf = new Uint8Array((nVec + q) * dim);
    for (let i = 0; i < searchBuf.length; i++) {
      searchBuf[i] = ((i * 73 + 19) % 251) - 125;
    }
    let topHits;
    if (cleanEngine === "js") {
      topHits = jsInt8TopKBatch(searchBuf, nVec, dim, q, k);
    } else {
      topHits = [];
      const corpusBytes = nVec * dim;
      for (let qOffset = 0; qOffset < q; qOffset += 16) {
        const chunkQ = Math.min(16, q - qOffset);
        const chunkBuf = new Uint8Array((nVec + chunkQ) * dim);
        chunkBuf.set(searchBuf.subarray(0, corpusBytes), 0);
        chunkBuf.set(searchBuf.subarray((nVec + qOffset) * dim, (nVec + qOffset + chunkQ) * dim), corpusBytes);
        const res = await env.LIBCF.fetch(
          new Request(`${LIBCF_ORIGIN}/search?n=${nVec}&d=${dim}&q=${chunkQ}&k=${k}`, {
            method: "POST",
            body: chunkBuf,
          })
        );
        if (!res.ok) {return { ok: false, error: `libcf search HTTP ${res.status}` };}
        const bytes = new Uint8Array(await res.arrayBuffer());
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        for (let i = 0; i + 8 <= bytes.byteLength; i += 8) {
          topHits.push({ index: view.getUint32(i, true), rawScore: view.getInt32(i + 4, true) });
        }
      }
    }
    return {
      ok: true,
      workload: "memfs",
      engine: cleanEngine,
      queries: q,
      totalMacs: nVec * dim * q,
      topHit: topHits[0] || null,
      topHits: topHits.slice(0, 10),
    };
  }

  if (cleanWorkload === "imprint") {
    const fileCount = Math.max(100, Math.min(8000, Number(rounds) || 8000));
    const treeEntries = [];
    for (let i = 0; i < fileCount; i++) {
      const p = `src/mod-${String(i).padStart(4, "0")}.mjs`;
      const body = `export const id = ${i};\nexport const sum = (a, b) => a + b + ${i};\n`;
      treeEntries.push([p, body]);
    }
    const commitOid = "commit-bench-001";
    let sealHash;
    if (cleanEngine === "js") {
      const leaves = [];
      for (const [p, body] of treeEntries) {
        leaves.push(`${p}\0${await sha256Hex(body)}`);
      }
      sealHash = await sha256Hex(`imprint-v1\n${commitOid}\n${leaves.join("\n")}`);
    } else {
      const res = await libcfTreeHash(env, { commitOid, entries: treeEntries });
      if (!res.ok) {return res;}
      sealHash = res.sealHash;
    }
    return {
      ok: true,
      workload: "imprint",
      engine: cleanEngine,
      totalFilesHashed: treeEntries.length,
      sealHash,
    };
  }

  if (cleanWorkload === "hibernate") {
    const pageBytes = 4096;
    const totalPages = 120;
    const iters = Math.max(1, Math.min(240, Number(rounds) || 240));
    const prevMem = new Uint8Array(totalPages * pageBytes);
    const nextMem = new Uint8Array(totalPages * pageBytes);
    for (let p = 0; p < totalPages; p++) {
      if (p < 40) {continue;}
      const base = p * pageBytes;
      for (let j = 0; j < pageBytes; j++) {
        prevMem[base + j] = (p * 31 + j * 7) & 0xff;
        nextMem[base + j] = p >= 100 ? ((p * 31 + j * 7 + 1) & 0xff) : prevMem[base + j];
      }
    }
    let dirtyCount = 0;
    let zeroCount = 0;
    let unchangedCount = 0;
    if (cleanEngine === "js") {
      for (let it = 0; it < iters; it++) {
        dirtyCount = 0;
        zeroCount = 0;
        unchangedCount = 0;
        for (let p = 0; p < totalPages; p++) {
          const start = p * pageBytes;
          const np = nextMem.subarray(start, start + pageBytes);
          let zero = true;
          for (let j = 0; j < pageBytes; j++) {
            if (np[j] !== 0) {zero = false; break;}
          }
          if (zero) {zeroCount++; continue;}
          const pp = prevMem.subarray(start, start + pageBytes);
          let same = true;
          for (let j = 0; j < pageBytes; j++) {
            if (pp[j] !== np[j]) {same = false; break;}
          }
          if (same) {unchangedCount++;} else {dirtyCount++;}
        }
      }
    } else {
      const packed = packPageDeltaPayload(prevMem, nextMem);
      const res = await env.LIBCF.fetch(
        new Request(`${LIBCF_ORIGIN}/page-delta?pageSize=${pageBytes}&scanOnly=1&iters=${iters}`, {
          method: "POST",
          body: packed,
        })
      );
      if (!res.ok) {return { ok: false, error: `libcf page-delta HTTP ${res.status}` };}
      const data = await res.json();
      dirtyCount = data.dirtyCount;
      zeroCount = data.zeroCount;
      unchangedCount = data.unchangedCount;
    }
    const memorySha256 = await sha256Hex(nextMem);
    return {
      ok: true,
      workload: "hibernate",
      engine: cleanEngine,
      iters,
      totalPagesScanned: totalPages * iters,
      dirtyCount,
      zeroCount,
      unchangedCount,
      memorySha256,
    };
  }

  return { ok: false, error: `Unknown workload: ${cleanWorkload}` };
}

export async function runLibcfGainsBenchmark(env) {
  if (!isLibcfBound(env)) {
    return { ok: false, error: "env.LIBCF is not bound" };
  }

  const nVec = 3800;
  const dim = 256;
  const k = 5;
  const searchBuf = new Uint8Array((nVec + 1) * dim);
  for (let i = 0; i < searchBuf.length; i++) {
    searchBuf[i] = ((i * 73 + 19) % 251) - 125;
  }
  const tJsSearch0 = performance.now();
  const jsTop = jsInt8TopK(searchBuf, nVec, dim, k);
  const jsSearchMs = Math.round((performance.now() - tJsSearch0) * 100) / 100;

  const tCfSearch0 = performance.now();
  const cfSearchRes = await env.LIBCF.fetch(
    new Request(`${LIBCF_ORIGIN}/search?n=${nVec}&d=${dim}&q=1&k=${k}`, {
      method: "POST",
      body: searchBuf,
    })
  );
  const cfSearchBytes = new Uint8Array(await cfSearchRes.arrayBuffer());
  const cfSearchMs = Math.round((performance.now() - tCfSearch0) * 100) / 100;
  const cfSearchView = new DataView(cfSearchBytes.buffer, cfSearchBytes.byteOffset, cfSearchBytes.byteLength);
  const cfTop = [];
  for (let i = 0; i + 8 <= cfSearchBytes.byteLength; i += 8) {
    cfTop.push({ index: cfSearchView.getUint32(i, true), rawScore: cfSearchView.getInt32(i + 4, true) });
  }
  const searchParity = JSON.stringify(jsTop) === JSON.stringify(cfTop);

  const treeEntries = [];
  for (let i = 0; i < 600; i++) {
    const p = `src/mod-${String(i).padStart(4, "0")}.mjs`;
    const body = `export const id = ${i};\nexport const sum = (a, b) => a + b + ${i};\n`;
    treeEntries.push([p, body]);
  }
  const commitOid = "commit-bench-001";
  const tJsTree0 = performance.now();
  const jsLeaves = [];
  for (const [p, body] of treeEntries) {
    jsLeaves.push(`${p}\0${await sha256Hex(body)}`);
  }
  const jsSealHash = await sha256Hex(`imprint-v1\n${commitOid}\n${jsLeaves.join("\n")}`);
  const jsTreeMs = Math.round((performance.now() - tJsTree0) * 100) / 100;

  const cfTree = await libcfTreeHash(env, { commitOid, entries: treeEntries });
  const treeParity = Boolean(cfTree.ok && cfTree.sealHash === jsSealHash);

  const pageBytes = 4096;
  const totalPages = 120;
  const prevMem = new Uint8Array(totalPages * pageBytes);
  const nextMem = new Uint8Array(totalPages * pageBytes);
  for (let p = 0; p < totalPages; p++) {
    if (p < 40) {continue;}
    const base = p * pageBytes;
    for (let j = 0; j < pageBytes; j++) {
      prevMem[base + j] = (p * 31 + j * 7) & 0xff;
      nextMem[base + j] = p >= 100 ? ((p * 31 + j * 7 + 1) & 0xff) : prevMem[base + j];
    }
  }
  const tJsDelta0 = performance.now();
  let jsDirty = 0;
  for (let p = 0; p < totalPages; p++) {
    const start = p * pageBytes;
    const np = nextMem.subarray(start, start + pageBytes);
    let zero = true;
    for (let j = 0; j < pageBytes; j++) {
      if (np[j] !== 0) {
        zero = false;
        break;
      }
    }
    if (zero) {continue;}
    const pp = prevMem.subarray(start, start + pageBytes);
    let same = true;
    for (let j = 0; j < pageBytes; j++) {
      if (pp[j] !== np[j]) {
        same = false;
        break;
      }
    }
    if (!same) {
      jsDirty++;
      await sha256Hex(np);
    }
  }
  const jsMemSha = await sha256Hex(nextMem);
  const jsDeltaMs = Math.round((performance.now() - tJsDelta0) * 100) / 100;

  const cfDelta = await libcfPageDelta(env, { prev: prevMem, next: nextMem, pageSize: pageBytes });
  const deltaParity = Boolean(cfDelta.ok && cfDelta.dirtyCount === jsDirty && cfDelta.memorySha256 === jsMemSha);

  const ratio = (js, cf) => (cf > 0 ? Math.round((js / cf) * 100) / 100 : null);

  return {
    ok: searchParity && treeParity && deltaParity,
    service: "spore-libcf",
    memfsVectorSearch: {
      workload: `${nVec}x${dim} int8 top-${k} (${(nVec * dim).toLocaleString("en-US")} MACs)`,
      jsMs: jsSearchMs,
      libcfMs: cfSearchMs,
      speedupX: ratio(jsSearchMs, cfSearchMs),
      parity: searchParity,
    },
    imprintTreeHash: {
      workload: `${treeEntries.length} files batch SHA-256 + imprint-v1 seal`,
      jsMs: jsTreeMs,
      libcfMs: cfTree.execMs,
      speedupX: ratio(jsTreeMs, cfTree.execMs),
      parity: treeParity,
      sealHash: cfTree.sealHash,
    },
    hibernatePageDelta: {
      workload: `${totalPages} x 4 KiB pages (${jsDirty} dirty, 40 zero, 60 unchanged)`,
      jsMs: jsDeltaMs,
      libcfMs: cfDelta.execMs,
      speedupX: ratio(jsDeltaMs, cfDelta.execMs),
      parity: deltaParity,
      dirtyCount: cfDelta.dirtyCount,
    },
  };
}
