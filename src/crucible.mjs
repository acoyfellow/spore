const SLASH = String.fromCharCode(47);
const HTTPS = "https:" + SLASH + SLASH;

export const CRUCIBLE_SCHEMA = "crucible.v1";

export const CRUCIBLE_AXES = Object.freeze({
  M: Object.freeze({ key: "M", name: "Memory", ceiling: "128 MiB DO / 64 MiB guest RAM" }),
  C: Object.freeze({ key: "C", name: "Compute", ceiling: "Single-threaded Wasm CPU" }),
  T: Object.freeze({ key: "T", name: "Time", ceiling: "30s execution budget" }),
  I: Object.freeze({ key: "I", name: "I/O", ceiling: "Bounded R2 range paging & Plan 9 VFS" }),
  S: Object.freeze({ key: "S", name: "Swarm", ceiling: "Sibling DO concurrency via /mnt/swarm" }),
  B: Object.freeze({ key: "B", name: "Bundle", ceiling: "< 10 MB Worker gzip budget" }),
});

export const CRUCIBLE_LEDGER = Object.freeze([
  Object.freeze({
    slug: "ghost",
    title: "GHOST — Give Linux a Memory Larger Than Itself",
    source: Object.freeze({ kind: "arxiv", id: "2612.16915v1", title: "NOAH: Rethinking Thrashing in CXL Tiered Memory" }),
    repoPath: "/acoyfellow/ghost",
    branchState: "ready for human",
    verdict: "pass",
    pressure: Object.freeze({ M: 5, C: 2, T: 3, I: 5, S: 0, B: 1 }),
    hypothesis: "A 64 MiB Linux 7.3 DO paging a 256 MiB backing store with a compact ghost eviction directory cuts physical backing reads >= 30% vs plain LRU while preserving an identical content hash.",
    platformPrimitiveUnlocked: "/mnt/ai/pages/ghost.bin bounded 4 KiB R2 range-read pager with live /mnt/ai/pages/stats telemetry",
    controlPolicy: "lru",
    treatmentPolicy: "ghost-admit",
    winCriterion: "backingReads(ghost-admit) <= 0.70 * backingReads(lru) AND outputHash identical",
  }),
  Object.freeze({
    slug: "dam",
    title: "DAM — Fit a Billion-Byte Graph Into a Lunchbox",
    source: Object.freeze({ kind: "arxiv", id: "2612.16987v1", title: "DAM: Out-of-Core GNN Training via Feature Access Shaping" }),
    repoPath: null,
    branchState: "building",
    verdict: "queued",
    pressure: Object.freeze({ M: 5, C: 2, T: 4, I: 5, S: 0, B: 1 }),
    hypothesis: "Radix-sorting and coalescing sparse feature reads over R2 cuts backing requests >= 4x in < 8 MiB scratch.",
    platformPrimitiveUnlocked: "Extent coalescing over /mnt/ai/pages range reads",
    controlPolicy: "individual-reads",
    treatmentPolicy: "radix-coalesced",
    winCriterion: "backingRequests <= 0.25x AND readByteAmplification <= 2x AND checksum identical",
  }),
  Object.freeze({
    slug: "pipe",
    title: "PIPE — Build a Computer Out of Computers",
    source: Object.freeze({ kind: "arxiv", id: "2612.17260v1", title: "PipeTempo: Stagewise Accumulation for Asynchronous Pipeline-Parallel Training" }),
    repoPath: null,
    branchState: "building",
    verdict: "queued",
    pressure: Object.freeze({ M: 2, C: 5, T: 4, I: 3, S: 5, B: 1 }),
    hypothesis: "Stage-local accumulation across 4 sibling DOs beats global barriers >= 1.5x throughput at matched accuracy.",
    platformPrimitiveUnlocked: "Multi-DO pipeline ring over /mnt/swarm",
    controlPolicy: "global-barrier",
    treatmentPolicy: "stage-local-async",
    winCriterion: "examplesPerSec >= 1.5x AND heldOutAccuracyDelta <= 1.0%",
  }),
  Object.freeze({
    slug: "amnesia",
    title: "AMNESIA — A Swarm That Forgets Who Is in Charge",
    source: Object.freeze({ kind: "arxiv", id: "2612.17046v1", title: "Self-Stabilizing Ranking and Leader Election with Distributed Dual Bases" }),
    repoPath: null,
    branchState: "building",
    verdict: "queued",
    pressure: Object.freeze({ M: 1, C: 2, T: 5, I: 2, S: 5, B: 0 }),
    hypothesis: "Dual-base pairwise correction restores unique ranks across 16 sibling DOs with >= 50% fewer interactions than random reselection.",
    platformPrimitiveUnlocked: "Deterministic pairwise DO scheduler across 16 sibling boxes",
    controlPolicy: "random-reselect",
    treatmentPolicy: "dual-base-rank",
    winCriterion: "medianInteractions <= 0.50x AND 1000 stable post-convergence rounds",
  }),
  Object.freeze({
    slug: "recall",
    title: "RECALL — Infinite History, Finite Attention",
    source: Object.freeze({ kind: "arxiv", id: "2612.16925v1", title: "Accessible History, Execution Strategy, and Training Energy of Recurrent Attention" }),
    repoPath: null,
    branchState: "building",
    verdict: "queued",
    pressure: Object.freeze({ M: 5, C: 5, T: 3, I: 4, S: 0, B: 1 }),
    hypothesis: "Exponentially spaced R2 summary blocks preserve >= 95% recall@10 with >= 10x fewer scored records inside 4 MiB RAM.",
    platformPrimitiveUnlocked: "Tiered R2 history index over /mnt/ai/pages",
    controlPolicy: "exhaustive-scan",
    treatmentPolicy: "hierarchical-summary",
    winCriterion: "recallAt10 >= 0.95 AND scoredRecords <= 0.10x",
  }),
]);

const CURATED_FALLBACK_FEED = Object.freeze([
  {
    source: "arxiv",
    id: "2612.16915v1",
    url: `${HTTPS}arxiv.org/abs/2612.16915v1`,
    title: "NOAH: Rethinking Thrashing in CXL Tiered Memory",
    published: "2026-12-10T18:00:00Z",
    categories: ["cs.OS"],
    summary: "Tiered memory systems suffer severe thrashing when oscillating hot sets and one-hit scans evict warm pages from small fast tiers. Ghost tracking and reuse-aware admission dramatically reduce backing-tier page faults.",
  },
  {
    source: "arxiv",
    id: "2612.16987v1",
    url: `${HTTPS}arxiv.org/abs/2612.16987v1`,
    title: "DAM: Accelerating Out-of-Core GNN Training by Co-Optimizing Feature Access Shaping and NVMe Command Formation",
    published: "2026-12-10T17:10:00Z",
    categories: ["cs.DC", "cs.OS"],
    summary: "Co-optimizing sparse feature request ordering with block extent coalescing eliminates random storage amplification in out-of-core graph workloads.",
  },
  {
    source: "arxiv",
    id: "2612.17260v1",
    url: `${HTTPS}arxiv.org/abs/2612.17260v1`,
    title: "PipeTempo: Stagewise Accumulation for Asynchronous Pipeline-Parallel Training",
    published: "2026-12-10T18:34:15Z",
    categories: ["cs.LG", "cs.DC"],
    summary: "Stagewise local accumulation allows asynchronous pipeline-parallel workers to bound staleness to one update while executing more frequent optimizer steps than synchronous barriers.",
  },
  {
    source: "arxiv",
    id: "2612.17046v1",
    url: `${HTTPS}arxiv.org/abs/2612.17046v1`,
    title: "Self-Stabilizing Ranking and Leader Election with Distributed Dual Bases",
    published: "2026-12-10T15:00:00Z",
    categories: ["cs.DC"],
    summary: "Distributed agents running pairwise interactions self-stabilize to unique ranks and elect a leader from arbitrary corrupted initial states using dual numerical bases.",
  },
  {
    source: "arxiv",
    id: "2612.17087v1",
    url: `${HTTPS}arxiv.org/abs/2612.17087v1`,
    title: "Fine-Grained Policies for Nested Control and Scoped Data Flow in AI Agents",
    published: "2026-12-10T14:20:00Z",
    categories: ["cs.PL", "cs.AI"],
    summary: "Enforcing scoped information-flow labels across nested tool invocations prevents untrusted inputs from reaching privileged external sinks.",
  },
  {
    source: "archive",
    id: "msdos_SimCity_1989",
    url: `${HTTPS}archive.org/details/msdos_SimCity_1989`,
    title: "SimCity (1989) — Cellular Urban Automaton & Fixed-Point Budget Engine",
    published: "1989",
    categories: ["software", "retro-x86"],
    summary: "Classic 640 KiB real-mode simulation engine modeling land value, power grids, traffic, and municipal taxes in tight fixed-point loops.",
  },
]);

function extractXmlTag(block, tag) {
  const close = "<" + SLASH + tag + ">";
  const openRe = new RegExp(`<${tag}(?:\\s[^>]*)?>`, "i");
  const openMatch = openRe.exec(block);
  if (!openMatch) {return "";}
  const start = openMatch.index + openMatch[0].length;
  const end = block.indexOf(close, start);
  if (end === -1) {return "";}
  return block
    .slice(start, end)
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

export function parseArxivAtomXml(xml) {
  const text = String(xml || "");
  const parts = text.split("<entry>").slice(1);
  const out = [];
  for (const part of parts) {
    const idUrl = extractXmlTag(part, "id");
    const m = /(\d{4}\.\d{4,5}(?:v\d+)?)/.exec(idUrl);
    const id = m ? m[1] : idUrl;
    const title = extractXmlTag(part, "title");
    const summary = extractXmlTag(part, "summary");
    const published = extractXmlTag(part, "published");
    const categories = [];
    const catRe = /<category[^>]*term="([^"]+)"/g;
    let cm = catRe.exec(part);
    while (cm) {
      if (categories.length < 4) {categories.push(cm[1]);}
      cm = catRe.exec(part);
    }
    if (id && title) {
      out.push({
        source: "arxiv",
        id,
        url: `${HTTPS}arxiv.org/abs/${id}`,
        title,
        published,
        categories,
        summary: summary.slice(0, 420),
      });
    }
  }
  return out;
}

function scoreKeywordHits(haystack, words) {
  let hits = 0;
  for (const w of words) {
    if (haystack.includes(w)) {hits += 1;}
  }
  return hits;
}

export function scoreSporePressure(item) {
  const text = `${item?.title || ""} ${item?.summary || ""} ${(item?.categories || []).join(" ")}`.toLowerCase();
  const M = Math.min(
    5,
    1 +
      scoreKeywordHits(text, [
        "memory",
        "cxl",
        "tiered",
        "thrashing",
        "cache",
        "paging",
        "out-of-core",
        "kv",
        "compression",
        "attention",
        "history",
        "640",
        "ram",
      ])
  );
  const C = Math.min(
    5,
    1 +
      scoreKeywordHits(text, [
        "compiler",
        "simd",
        "training",
        "inference",
        "kernel",
        "simulation",
        "parallel",
        "tensor",
        "gpu",
        "automaton",
        "fixed-point",
        "graph",
      ])
  );
  const T = Math.min(
    5,
    1 +
      scoreKeywordHits(text, [
        "latency",
        "convergence",
        "stabilizing",
        "checkpoint",
        "asynchronous",
        "realtime",
        "streaming",
        "elastic",
        "deadline",
        "periodic",
      ])
  );
  const I = Math.min(
    5,
    1 +
      scoreKeywordHits(text, [
        "nvme",
        "storage",
        "disk",
        "page",
        "paging",
        "thrashing",
        "r2",
        "prefetch",
        "coalesc",
        "file",
        "log",
        "index",
        "tiered",
        "feature access",
        "out-of-core",
      ])
  );
  const S = Math.min(
    5,
    scoreKeywordHits(text, [
      "distributed",
      "leader",
      "consensus",
      "pipeline",
      "multi-tenant",
      "swarm",
      "agent",
      "networked",
      "federated",
      "serverless",
      "wide-area",
      "pairwise",
    ])
  );
  const B = Math.min(
    5,
    scoreKeywordHits(text, ["wasm", "bytecode", "binary", "emulator", "dos", "x86", "runtime", "minimal", "compact", "embedded"])
  );

  const pressure = { M, C, T, I, S, B };
  const ordered = Object.entries(pressure).sort((a, b) => b[1] - a[1]);
  const primaryAxis = ordered[0][0];
  const totalPressure = M + C + T + I + S + B;

  let recommendedPrimitive = "/opt/bin/tcc C99 + SQLite CoW";
  if (primaryAxis === "I" || primaryAxis === "M") {
    recommendedPrimitive = "/mnt/ai/pages bounded 4 KiB R2 range-read pager + /opt/bin/tcc C99";
  } else if (primaryAxis === "S") {
    recommendedPrimitive = "POST /api/fork sibling DOs + /mnt/swarm Plan 9 VFS";
  } else if (primaryAxis === "B" || item?.source === "archive") {
    recommendedPrimitive = "spore-do86 / /dev/fb0 framebuffer + /opt/bin/tcc C99";
  } else if (text.includes("policy") || text.includes("zero-trust") || text.includes("attack") || text.includes("intrusion")) {
    recommendedPrimitive = "kw_warden syscall taint fence + kwtel-v2 strace + exec-audit";
  }

  const falsifiability = Math.min(5, Math.max(2, Math.round((M + I + S + T) / 4) + 1));
  const rankScore = totalPressure * falsifiability;

  return {
    pressure,
    totalPressure,
    falsifiability,
    rankScore,
    primaryAxis,
    ceilingAttacked: CRUCIBLE_AXES[primaryAxis].ceiling,
    recommendedPrimitive,
  };
}

export function slugifyCrucibleId(sourceKind, rawId) {
  const clean = String(rawId || "paper")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return `${sourceKind === "archive" ? "arc" : "arx"}-${clean || "paper"}`;
}

export function synthesizeCrucibleBlueprint(item) {
  const scored = scoreSporePressure(item);
  const knownLedger = CRUCIBLE_LEDGER.find(
    (entry) => entry.source.id === item.id || entry.slug === String(item.slug || "").toLowerCase()
  );
  const slug = knownLedger ? knownLedger.slug : slugifyCrucibleId(item.source, item.id);
  const hypothesis = knownLedger
    ? knownLedger.hypothesis
    : `Can a 64 MiB zero-container Linux 7.3 Spore verify the core mechanism of "${item.title}" against a naive control under ${scored.ceilingAttacked}?`;

  const manifest = {
    schema: CRUCIBLE_SCHEMA,
    slug,
    source: {
      kind: item.source === "archive" ? "archive" : "arxiv",
      id: item.id,
      url: item.url,
      title: item.title,
      categories: item.categories || [],
    },
    pressure: scored.pressure,
    totalPressure: scored.totalPressure,
    primaryAxis: scored.primaryAxis,
    ceilingAttacked: scored.ceilingAttacked,
    recommendedPrimitive: scored.recommendedPrimitive,
    runtime: {
      language: "c99",
      entry: "run.sh",
      guestMiB: 64,
      execMs: 25_000,
      siblings: scored.pressure.S >= 3 ? 4 : 2,
    },
    experiment: {
      seed: 731,
      trials: 5,
      control: knownLedger ? knownLedger.controlPolicy : "baseline-naive",
      treatment: knownLedger ? knownLedger.treatmentPolicy : "paper-mechanism",
      winCriterion: knownLedger ? knownLedger.winCriterion : "treatment beats control >= 25% with identical output checksum",
      invariant: "identical_output_hash",
    },
    repoPath: knownLedger ? knownLedger.repoPath : null,
    branchState: knownLedger ? knownLedger.branchState : "building",
    verdict: knownLedger ? knownLedger.verdict : "blueprint",
    hypothesis,
  };

  const triageMd = [
    `# Crucible Dossier: ${item.title}`,
    "",
    `- **Source:** \`${manifest.source.kind}:${manifest.source.id}\` (${manifest.source.url})`,
    `- **Branch State:** \`${manifest.branchState}\``,
    `- **Primary Spore Ceiling Attacked:** \`${manifest.primaryAxis}\` — ${manifest.ceilingAttacked}`,
    `- **Pressure Matrix:** M${scored.pressure.M} · C${scored.pressure.C} · T${scored.pressure.T} · I${scored.pressure.I} · S${scored.pressure.S} · B${scored.pressure.B} (total ${scored.totalPressure}/30)`,
    `- **Spore Primitive:** ${manifest.recommendedPrimitive}`,
    "",
    "## Falsifiable Hypothesis",
    "",
    manifest.hypothesis,
    "",
    "## Control vs Treatment",
    "",
    `- **Control:** \`${manifest.experiment.control}\``,
    `- **Treatment:** \`${manifest.experiment.treatment}\``,
    `- **Win Criterion:** ${manifest.experiment.winCriterion}`,
    "",
    "## Source Abstract",
    "",
    item.summary || "Metadata-only Archive record.",
    "",
  ].join("\n");

  return {
    ok: true,
    manifest,
    triageMd,
    existingSporeUrl: manifest.repoPath || null,
  };
}

export async function fetchCrucibleFeed({ axis = "", limit = 12, fetchImpl = fetch } = {}) {
  const cap = Math.max(1, Math.min(24, Math.floor(Number(limit) || 12)));
  const items = [];
  const seen = new Set();
  const add = (item) => {
    const key = `${item.source}:${item.id}`;
    if (seen.has(key)) {return;}
    seen.add(key);
    items.push(item);
  };

  let liveArxivCount = 0;
  let liveArchiveCount = 0;

  try {
    const arxivUrl = `${HTTPS}export.arxiv.org/api/query?search_query=cat:cs.OS+OR+cat:cs.DC+OR+cat:cs.PL+OR+cat:cs.CR&sortBy=submittedDate&sortOrder=descending&max_results=14`;
    const res = await fetchImpl(arxivUrl, { headers: { "user-agent": "spore-crucible/1.0" } });
    if (res && res.ok) {
      const xml = await res.text();
      const parsed = parseArxivAtomXml(xml);
      for (const p of parsed) {
        add(p);
        liveArxivCount += 1;
      }
    }
  } catch {
  }

  try {
    const archUrl = `${HTTPS}archive.org/advancedsearch.php?q=mediatype:software+AND+collection:softwarelibrary_msdos_games+AND+downloads:%5B100000+TO+999999999%5D&fl[]=identifier,title,year,description&sort[]=downloads+desc&rows=4&output=json`;
    const res = await fetchImpl(archUrl, { headers: { "user-agent": "spore-crucible/1.0" } });
    if (res && res.ok) {
      const json = await res.json();
      for (const doc of json?.response?.docs || []) {
        const id = String(doc.identifier || "").trim();
        if (!id) {continue;}
        const rawDesc = Array.isArray(doc.description) ? doc.description[0] : doc.description;
        add({
          source: "archive",
          id,
          url: `${HTTPS}archive.org/details/${encodeURIComponent(id)}`,
          title: String(doc.title || id),
          published: String(doc.year || ""),
          categories: ["archive", "software"],
          summary: String(rawDesc || "Internet Archive software artifact.").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 320),
        });
        liveArchiveCount += 1;
      }
    }
  } catch {
  }

  for (const fallback of CURATED_FALLBACK_FEED) {
    add(fallback);
  }

  const scored = items.map((item) => {
    const s = scoreSporePressure(item);
    const ledger = CRUCIBLE_LEDGER.find((e) => e.source.id === item.id) || null;
    return {
      ...item,
      ...s,
      forgedRepoPath: ledger?.repoPath || null,
      ledgerSlug: ledger?.slug || null,
      ledgerVerdict: ledger?.verdict || null,
    };
  });

  const cleanAxis = String(axis || "").trim().toUpperCase();
  const filtered = cleanAxis && CRUCIBLE_AXES[cleanAxis]
    ? scored.filter((item) => (item.pressure[cleanAxis] || 0) >= 3)
    : scored;

  filtered.sort((a, b) => {
    if (cleanAxis && CRUCIBLE_AXES[cleanAxis]) {
      const diff = (b.pressure[cleanAxis] || 0) - (a.pressure[cleanAxis] || 0);
      if (diff !== 0) {return diff;}
    }
    return b.rankScore - a.rankScore;
  });

  return {
    ok: true,
    schema: CRUCIBLE_SCHEMA,
    liveArxivCount,
    liveArchiveCount,
    totalCandidates: filtered.length,
    axes: CRUCIBLE_AXES,
    items: filtered.slice(0, cap),
  };
}

export async function lookupCrucibleSource(sourceSpec, { fetchImpl = fetch } = {}) {
  const raw = String(sourceSpec || "random").trim();
  if (!raw || raw.toLowerCase() === "random") {
    const feed = await fetchCrucibleFeed({ limit: 16, fetchImpl });
    const pool = feed.items.length > 0 ? feed.items : CURATED_FALLBACK_FEED;
    const idx = Math.floor(Math.random() * pool.length);
    return pool[idx];
  }

  const arxivMatch = /^(?:arxiv:|https?:\/\/arxiv\.org\/(?:abs|pdf)\/)?(\d{4}\.\d{4,5}(?:v\d+)?)$/i.exec(raw);
  if (arxivMatch) {
    const id = arxivMatch[1];
    try {
      const res = await fetchImpl(`${HTTPS}export.arxiv.org/api/query?id_list=${encodeURIComponent(id)}`, {
        headers: { "user-agent": "spore-crucible/1.0" },
      });
      if (res && res.ok) {
        const parsed = parseArxivAtomXml(await res.text());
        if (parsed.length > 0) {return parsed[0];}
      }
    } catch {
    }
    const fallback = CURATED_FALLBACK_FEED.find((c) => c.source === "arxiv" && c.id === id);
    if (fallback) {return fallback;}
    return {
      source: "arxiv",
      id,
      url: `${HTTPS}arxiv.org/abs/${id}`,
      title: `arXiv:${id}`,
      published: "",
      categories: ["cs.OS"],
      summary: `Direct arXiv hypothesis target ${id}.`,
    };
  }

  const archiveMatch = /^(?:archive:|https?:\/\/archive\.org\/details\/)([A-Za-z0-9._-]+)$/i.exec(raw);
  if (archiveMatch) {
    const id = archiveMatch[1];
    try {
      const res = await fetchImpl(`${HTTPS}archive.org/metadata/${encodeURIComponent(id)}`, {
        headers: { "user-agent": "spore-crucible/1.0" },
      });
      if (res && res.ok) {
        const data = await res.json();
        const meta = data?.metadata || {};
        if (meta.title || data?.dir) {
          const desc = Array.isArray(meta.description) ? meta.description[0] : meta.description;
          return {
            source: "archive",
            id,
            url: `${HTTPS}archive.org/details/${encodeURIComponent(id)}`,
            title: String(meta.title || id),
            published: String(meta.year || meta.date || ""),
            categories: [String(meta.mediatype || "archive")],
            summary: String(desc || "Internet Archive item.").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 360),
          };
        }
      }
    } catch {
    }
    return {
      source: "archive",
      id,
      url: `${HTTPS}archive.org/details/${encodeURIComponent(id)}`,
      title: `Archive:${id}`,
      published: "",
      categories: ["archive"],
      summary: `Direct Internet Archive target ${id}.`,
    };
  }

  const byLedger = CRUCIBLE_LEDGER.find((e) => e.slug === raw.toLowerCase());
  if (byLedger) {
    return lookupCrucibleSource(`${byLedger.source.kind}:${byLedger.source.id}`, { fetchImpl });
  }
  return null;
}

function jsonOut(body, status = 200) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function parseTrailingJsonLine(stdout) {
  const lines = String(stdout || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (lines[i].startsWith("{") && lines[i].endsWith("}")) {
      try {
        return JSON.parse(lines[i]);
      } catch {
      }
    }
  }
  return null;
}

export async function runLiveGhostExperiment(env, { seed = 731, ops = 1200, frames = 32 } = {}) {
  if (!env?.SPORE) {
    return { ok: false, error: "SPORE Durable Object binding unavailable" };
  }
  const safeSeed = Math.max(1, Math.min(999_999, Math.floor(Number(seed) || 731)));
  const safeOps = Math.max(256, Math.min(4096, Math.floor(Number(ops) || 1200)));
  const safeFrames = Math.max(16, Math.min(128, Math.floor(Number(frames) || 32)));
  const stub = env.SPORE.get(env.SPORE.idFromName("ghost"));
  const runCmd = async (cmd) => {
    const res = await stub.fetch(
      new Request(`${HTTPS}spore.internal/exec?box=ghost`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd, timeoutMs: 25_000 }),
      })
    );
    return res.json();
  };

  const t0 = Date.now();
  const compileCmd =
    "if [ ! -x /tmp/ghost_bin ] || [ /workspace/main.c -nt /tmp/ghost_bin ] || [ /workspace/pager.c -nt /tmp/ghost_bin ]; then PATH=/opt/bin:/opt/spore:/bin:/usr/bin /opt/bin/tcc -static /workspace/main.c /workspace/pager.c -o /tmp/ghost_bin; fi && ls -l /mnt/ai/pages/ghost.bin";
  const compileOut = await runCmd(compileCmd);
  if (compileOut.exitCode !== 0) {
    return {
      ok: false,
      stage: "compile",
      exitCode: compileOut.exitCode,
      stdout: compileOut.stdout || "",
      stderr: compileOut.stderr || "",
    };
  }

  const lruOut = await runCmd(
    `printf reset > /mnt/ai/pages/reset && /tmp/ghost_bin lru ${safeSeed} ${safeOps} ${safeFrames} /mnt/ai/pages/ghost.bin && echo __STATS__ && cat /mnt/ai/pages/stats`
  );
  const ghostOut = await runCmd(
    `printf reset > /mnt/ai/pages/reset && /tmp/ghost_bin ghost-admit ${safeSeed} ${safeOps} ${safeFrames} /mnt/ai/pages/ghost.bin && echo __STATS__ && cat /mnt/ai/pages/stats`
  );

  const splitRun = (raw) => {
    const parts = String(raw || "").split("__STATS__");
    const metrics = parseTrailingJsonLine(parts[0] || "");
    let vfsStats = null;
    try {
      vfsStats = parts[1] ? JSON.parse(parts[1].trim()) : null;
    } catch {
    }
    return { metrics, vfsStats };
  };

  const control = splitRun(lruOut.stdout);
  const treatment = splitRun(ghostOut.stdout);
  const wallMs = Date.now() - t0;

  if (!control.metrics || !treatment.metrics) {
    return {
      ok: false,
      stage: "parse",
      wallMs,
      lruStdout: lruOut.stdout || "",
      lruStderr: lruOut.stderr || "",
      ghostStdout: ghostOut.stdout || "",
      ghostStderr: ghostOut.stderr || "",
    };
  }

  const lruReads = Number(control.metrics.backingReads || 0);
  const ghostReads = Number(treatment.metrics.backingReads || 0);
  const reductionPct = lruReads > 0 ? Math.round(((lruReads - ghostReads) / lruReads) * 1000) / 10 : 0;
  const hashMatch = Boolean(control.metrics.outputHash) && control.metrics.outputHash === treatment.metrics.outputHash;
  const passed = hashMatch && reductionPct >= 30;

  return {
    ok: true,
    schema: CRUCIBLE_SCHEMA,
    slug: "ghost",
    source: { kind: "arxiv", id: "2612.16915v1", title: "NOAH: Rethinking Thrashing in CXL Tiered Memory" },
    wallMs,
    params: { seed: safeSeed, ops: safeOps, frames: safeFrames, backingPath: "/mnt/ai/pages/ghost.bin" },
    verdict: passed ? "pass" : "fail",
    hashMatch,
    reductionPct,
    winThresholdPct: 30,
    control: {
      policy: "lru",
      exitCode: lruOut.exitCode,
      metrics: control.metrics,
      vfsStats: control.vfsStats,
    },
    treatment: {
      policy: "ghost-admit",
      exitCode: ghostOut.exitCode,
      metrics: treatment.metrics,
      vfsStats: treatment.vfsStats,
    },
  };
}

export async function handleCrucibleRequest(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/api/crucible/feed" && request.method === "GET") {
    const axis = url.searchParams.get("axis") || "";
    const limit = Number(url.searchParams.get("limit") || 12);
    const feed = await fetchCrucibleFeed({ axis, limit });
    return jsonOut(feed, 200);
  }

  if (path === "/api/crucible/ledger" && request.method === "GET") {
    const axis = String(url.searchParams.get("axis") || "").trim().toUpperCase();
    const entries = axis && CRUCIBLE_AXES[axis]
      ? CRUCIBLE_LEDGER.filter((e) => (e.pressure[axis] || 0) >= 3)
      : CRUCIBLE_LEDGER;
    return jsonOut({ ok: true, schema: CRUCIBLE_SCHEMA, axes: CRUCIBLE_AXES, entries }, 200);
  }

  if (path === "/api/crucible/spin" && request.method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonOut({ ok: false, error: "Invalid JSON body" }, 400);
    }
    const source = String(body?.source || "random").trim();
    const found = await lookupCrucibleSource(source);
    if (!found) {
      return jsonOut(
        {
          ok: false,
          error: "Provide source as 'random', 'arxiv:2612.16915v1', or 'archive:<identifier>'",
        },
        400
      );
    }
    return jsonOut(synthesizeCrucibleBlueprint(found), 200);
  }

  if (path === "/api/crucible/ghost/run" && request.method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch {
      body = {};
    }
    const result = await runLiveGhostExperiment(env, {
      seed: body?.seed,
      ops: body?.ops,
      frames: body?.frames,
    });
    return jsonOut(result, result.ok ? 200 : 500);
  }

  return jsonOut({ ok: false, error: "Unknown crucible route" }, 404);
}
