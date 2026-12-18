import { isLibcfBound, libcfSearchVectors } from "../libcf-bridge.mjs";

const SLASH = String.fromCharCode(47);
const INTERNAL_ORIGIN = `https:${SLASH}${SLASH}spore.internal`;

export const MEMFS_ENGINE_AI = "@cf/baai/bge-small-en-v1.5";
export const MEMFS_ENGINE_LOCAL = "local-trigram-cosine";
export const MEMFS_EMBED_DIM = 256;
export const DEFAULT_MEMFS_QUERY = "how do we stop secret exfiltration in the kernel";
export const MEMFS_RESULT_PATH = "/workspace/mem/query_result.json";

export const MEMFS_DEMO_DOCS = [
  {
    title: "kw_warden bitboard note",
    body:
      "kw_warden keeps a 64-bit capability bitboard per process. To stop secret exfiltration in the kernel, clear the READ_SECRET and NET_EGRESS bits and deny openat on /workspace/.dev.vars with EPERM before any exec. The bitboard is the single source of truth for every syscall fence decision.",
  },
  {
    title: "tcc musl static compile fix",
    body:
      "Static tcc builds inside Linux 7.3 must target aarch64-linux-musl. Compile with /opt/bin/tcc -static and keep the guest binary under 64 MiB. Any workload that needs JIT or glibc belongs on the local gvx bridge instead of the Durable Object.",
  },
  {
    title: "DO hibernation snapshot recipe",
    body:
      "Take a Durable Object hibernation snapshot by serializing the memfs plus the kernel bitboard into R2 under snapshots/<box>.json, then restore with the snapshot route so the guest resumes without rebooting. Snapshot labels pin a generation number for replay.",
  },
  {
    title: "Plan 9 /mnt/mcp write-fence note",
    body:
      "Writes through /mnt/mcp are fenced by the Plan 9 write-fence. An untrusted web taint sets the MCP_WRITE_FENCE bit so a compromised page cannot exfiltrate secrets through tool calls, and every fenced write leaves a receipt hash.",
  },
];

const memoryIndex = new Map();

function slugify(value) {
  const slug = String(value || "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, 64);
  return slug || "memory";
}

function internalUrl(box, path) {
  return `${INTERNAL_ORIGIN}${path}?box=${encodeURIComponent(box)}`;
}

function stubFor(env, box) {
  return env.SPORE.get(env.SPORE.idFromName(box));
}

async function putFile(stub, box, relPath, body) {
  const clean = String(relPath || "")
    .split("/")
    .filter(Boolean)
    .join("/");
  return stub.fetch(new Request(internalUrl(box, `/files/${clean}`), { method: "PUT", body }));
}

async function execIn(stub, box, cmd) {
  try {
    const res = await stub
      .fetch(
        new Request(internalUrl(box, "/exec"), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cmd }),
        })
      )
      .then((r) => r.json());
    return {
      exitCode: Number(res?.exitCode ?? res?.code ?? -1),
      stdout: String(res?.stdout || ""),
      stderr: String(res?.stderr || ""),
    };
  } catch (error) {
    return { exitCode: -1, stdout: "", stderr: String(error) };
  }
}

function fnv1a(text) {
  let h = 2_166_136_261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16_777_619) >>> 0;
  }
  return h >>> 0;
}

export function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b)) {return 0;}
  const n = Math.min(a.length, b.length);
  if (!n) {return 0;}
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < n; i++) {
    const x = Number(a[i]) || 0;
    const y = Number(b[i]) || 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) {return 0;}
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function fallbackEmbedding(text) {
  const vector = new Array(MEMFS_EMBED_DIM).fill(0);
  const normalized = String(text || "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, " ")
    .trim();
  if (!normalized) {return vector;}
  for (const token of normalized.split(" ")) {
    if (!token) {continue;}
    const padded = `^${token}$`;
    for (let i = 0; i + 3 <= padded.length; i++) {
      const trigram = padded.slice(i, i + 3);
      const index = fnv1a(trigram) % MEMFS_EMBED_DIM;
      vector[index] += 1;
    }
  }
  let norm = 0;
  for (const value of vector) {norm += value * value;}
  norm = Math.sqrt(norm);
  if (!norm) {return vector;}
  return vector.map((value) => value / norm);
}

export async function embedText(env, text) {
  const input = String(text || "");
  if (env?.AI && typeof env.AI.run === "function") {
    try {
      const res = await env.AI.run(MEMFS_ENGINE_AI, { text: [input] });
      const first = Array.isArray(res?.data) ? res.data[0] : null;
      const vector = Array.isArray(first) ? first.map(Number) : null;
      if (vector && vector.length) {return { vector, engine: MEMFS_ENGINE_AI };}
    } catch {}
  }
  return { vector: fallbackEmbedding(input), engine: MEMFS_ENGINE_LOCAL };
}

function docsFor(box) {
  if (!memoryIndex.has(box)) {memoryIndex.set(box, new Map());}
  return memoryIndex.get(box);
}

async function loadIndex(env, box) {
  const docs = docsFor(box);
  if (docs.size) {return docs;}
  if (env?.SPORE_BINS && typeof env.SPORE_BINS.get === "function") {
    try {
      const obj = await env.SPORE_BINS.get(`memfs/${box}/index.json`);
      if (obj) {
        const parsed = await obj.json();
        for (const doc of parsed?.docs || []) {
          if (doc?.slug) {docs.set(doc.slug, doc);}
        }
      }
    } catch {}
  }
  return docs;
}

async function persistIndex(env, box) {
  const docs = docsFor(box);
  if (env?.SPORE_BINS && typeof env.SPORE_BINS.put === "function") {
    try {
      await env.SPORE_BINS.put(
        `memfs/${box}/index.json`,
        JSON.stringify({ v: 1, box, docs: [...docs.values()] }, null, 2),
        { httpMetadata: { contentType: "application/json" } }
      );
    } catch {}
  }
  if (env?.SPORE_VEC && typeof env.SPORE_VEC.upsert === "function") {
    try {
      const vectors = [...docs.values()]
        .filter((d) => Array.isArray(d.vector) && d.vector.length === 384)
        .map((d) => ({
          id: `${box}:${d.slug}`.slice(0, 64),
          values: d.vector,
          metadata: { box, slug: d.slug, title: String(d.title || d.slug).slice(0, 120), path: d.path || "" },
        }));
      if (vectors.length > 0) {
        await env.SPORE_VEC.upsert(vectors);
      }
    } catch {}
  }
}

function snippetOf(body) {
  return String(body || "").replaceAll(/\s+/g, " ").trim().slice(0, 180);
}

function rankMatches(vector, docs) {
  return [...docs.values()]
    .map((doc) => ({
      slug: doc.slug,
      title: doc.title,
      path: doc.path,
      score: Number(cosineSimilarity(vector, doc.vector).toFixed(6)),
      snippet: snippetOf(doc.body),
    }))
    .sort((a, b) => b.score - a.score || a.slug.localeCompare(b.slug));
}

export async function rankMatchesAccelerated(env, vector, docs) {
  const docList = [...docs.values()];
  if (isLibcfBound(env) && docList.length > 0 && Array.isArray(vector) && vector.length <= 256) {
    const res = await libcfSearchVectors(env, {
      vectors: docList.map((d) => d.vector),
      query: vector,
      topK: docList.length,
    });
    if (res.ok && Array.isArray(res.hits) && res.hits.length > 0) {
      const matches = res.hits
        .map((hit) => {
          const doc = docList[hit.index];
          if (!doc) {return null;}
          return {
            slug: doc.slug,
            title: doc.title,
            path: doc.path,
            score: Number(cosineSimilarity(vector, doc.vector).toFixed(6)),
            simdScore: hit.rawScore,
            snippet: snippetOf(doc.body),
          };
        })
        .filter(Boolean);
      return { matches, searchEngine: "libcf-cpp23-simd128", searchMs: res.execMs };
    }
  }
  const t0 = performance.now();
  const matches = rankMatches(vector, docs);
  return { matches, searchEngine: "js-cosine", searchMs: Math.round((performance.now() - t0) * 100) / 100 };
}

export async function runMemFsLab({
  env,
  action = "demo",
  docTitle = "",
  docBody = "",
  query = "",
  box = "lab-memfs",
}) {
  const t0 = Date.now();
  const mode = String(action || "demo").toLowerCase();
  if (mode !== "demo" && mode !== "seed" && mode !== "upsert") {
    return { ok: false, error: `Unknown memfs action ${action}.`, zeroContainers: true };
  }
  if (mode === "upsert" && (!String(docTitle || "").trim() || !String(docBody || "").trim())) {
    return { ok: false, error: "upsert requires docTitle and docBody.", zeroContainers: true };
  }

  const stub = stubFor(env, box);
  const docs = await loadIndex(env, box);
  let engine = MEMFS_ENGINE_LOCAL;

  const indexDoc = async (title, body) => {
    const slug = slugify(title);
    const path = `/workspace/mem/${slug}.txt`;
    const content = `# ${title}\n\n${body}\n`;
    try {
      await putFile(stub, box, `mem/${slug}.txt`, content);
    } catch {}
    const embedded = await embedText(env, `${title}\n${body}`);
    engine = embedded.engine;
    docs.set(slug, {
      slug,
      title,
      path,
      body: String(body || ""),
      vector: embedded.vector,
      engine: embedded.engine,
      indexedAt: new Date().toISOString(),
    });
    return slug;
  };

  let searchEngine = "js-cosine";
  let searchMs = 0;

  const search = async (searchQuery) => {
    const embedded = await embedText(env, searchQuery);
    engine = embedded.engine;
    const ranked = await rankMatchesAccelerated(env, embedded.vector, docs);
    searchEngine = ranked.searchEngine;
    searchMs = ranked.searchMs;
    return ranked.matches;
  };

  const writeResult = async (searchQuery, matches) => {
    const payload = {
      v: 1,
      engine,
      searchEngine,
      searchMs,
      query: searchQuery,
      docCount: docs.size,
      matches,
      generatedAt: new Date().toISOString(),
    };
    const body = JSON.stringify(payload, null, 2);
    try {
      await putFile(stub, box, "mem/query_result.json", body);
    } catch {}
    const pipe = await execIn(stub, box, `cat ${MEMFS_RESULT_PATH} | jq`);
    return {
      payload,
      unixPipeOut: pipe.stdout || body,
      exitCode: pipe.exitCode,
    };
  };

  if (mode === "demo" || mode === "seed") {
    for (const doc of MEMFS_DEMO_DOCS) {await indexDoc(doc.title, doc.body);}
  } else {
    await indexDoc(String(docTitle).trim(), String(docBody).trim());
  }

  const searchQuery = String(query || "").trim() || DEFAULT_MEMFS_QUERY;
  const matches = await search(searchQuery);
  const written = await writeResult(searchQuery, matches);
  await persistIndex(env, box);

  return {
    ok: true,
    action: mode,
    box,
    engine,
    docCount: docs.size,
    query: searchQuery,
    matches,
    topMatch: matches[0] || null,
    resultPath: MEMFS_RESULT_PATH,
    unixPipeOut: written.unixPipeOut,
    pipeExitCode: written.exitCode,
    wallMs: Date.now() - t0,
    zeroContainers: true,
  };
}
