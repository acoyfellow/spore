import { canonicalJsonString, sha256Hex } from "./core/primitives.mjs";
import { CRUCIBLE_WAVES_CATALOG, runCrucibleWaveExperiment } from "./crucible-waves.mjs";
import {
  exportPublicKeyJwk,
  generateSigningKeyPair,
  importPublicKeyJwk,
} from "./receipt-chain.mjs";
async function fetchSeedPack(env, path) {
  if (!env?.SEED_PACKS || typeof env.SEED_PACKS.fetch !== "function") return {};
  const res = await env.SEED_PACKS.fetch(new Request(`https://seed-packs.internal${path}`)).catch(() => null);
  return res && res.ok ? await res.json().catch(() => ({})) : {};
}
import { buildGhostSeedFiles } from "./spores/ghost-seed-files.mjs";
import { buildDynamicCrucibleSeedFiles, buildJudgeSeedFiles } from "./spores/judge-seed-files.mjs";

const SLASH = String.fromCharCode(47);
const HTTPS = "https:" + SLASH + SLASH;
const RECEIPT_ENC = new TextEncoder();

function bytesToHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex) {
  const clean = String(hex || "").trim();
  if (!clean || clean.length % 2 !== 0 || /[^0-9a-f]/i.test(clean)) {return null;}
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export const CRUCIBLE_SCHEMA = "crucible.v1";

export const CRUCIBLE_AXES = Object.freeze({
  M: Object.freeze({ key: "M", name: "Memory", ceiling: "128 MiB DO / 64 MiB guest RAM" }),
  C: Object.freeze({ key: "C", name: "Compute", ceiling: "Single-threaded Wasm CPU" }),
  T: Object.freeze({ key: "T", name: "Time", ceiling: "30s execution budget" }),
  I: Object.freeze({ key: "I", name: "I/O", ceiling: "Bounded R2 range paging & Plan 9 VFS" }),
  S: Object.freeze({ key: "S", name: "Swarm", ceiling: "Sibling DO concurrency via /mnt/swarm" }),
  B: Object.freeze({ key: "B", name: "Bundle", ceiling: "< 10 MB Worker gzip budget" }),
  X: Object.freeze({ key: "X", name: "Security", ceiling: "Zero-leak isolation, IFC non-interference & hardened membranes" }),
});

export async function signCrucibleReceipt(payload) {
  const canonicalPayload = canonicalJsonString(payload);
  const payloadSha256 = await sha256Hex(canonicalPayload);
  const keyPair = await generateSigningKeyPair();
  const publicKeyJwk = await exportPublicKeyJwk(keyPair);
  const sigBuf = await globalThis.crypto.subtle.sign(
    { name: "Ed25519" },
    keyPair.privateKey,
    RECEIPT_ENC.encode(payloadSha256)
  );
  return {
    version: "crucible-receipt-v1",
    algorithm: "Ed25519",
    payloadSha256,
    signatureHex: bytesToHex(sigBuf),
    publicKeyJwk,
    payload,
  };
}

export async function verifyCrucibleReceipt(receipt) {
  if (!receipt || typeof receipt !== "object" || !receipt.payload) {
    return { ok: false, error: "Malformed receipt object" };
  }
  const canonicalPayload = canonicalJsonString(receipt.payload);
  const recomputedHash = await sha256Hex(canonicalPayload);
  if (recomputedHash !== receipt.payloadSha256) {
    return { ok: false, error: "Payload SHA-256 mismatch" };
  }
  const sigBytes = hexToBytes(receipt.signatureHex);
  if (!sigBytes) {
    return { ok: false, error: "Malformed signatureHex" };
  }
  const pubKey = await importPublicKeyJwk(receipt.publicKeyJwk);
  const valid = await globalThis.crypto.subtle.verify(
    { name: "Ed25519" },
    pubKey,
    sigBytes,
    RECEIPT_ENC.encode(recomputedHash)
  );
  return valid
    ? { ok: true, payloadSha256: recomputedHash }
    : { ok: false, error: "Ed25519 signature verification failed" };
}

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
    repoPath: "/acoyfellow/dam",
    branchState: "ready for human",
    verdict: "pass",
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
    repoPath: "/acoyfellow/pipe",
    branchState: "ready for human",
    verdict: "pass",
    pressure: Object.freeze({ M: 2, C: 5, T: 4, I: 3, S: 5, B: 1 }),
    hypothesis: "Stage-local accumulation across 4 pipeline stages beats global barriers >= 1.5x throughput at matched accuracy.",
    platformPrimitiveUnlocked: "4-stage local accumulation eliminating wave pipeline bubbles",
    controlPolicy: "global-barrier",
    treatmentPolicy: "stage-local-async",
    winCriterion: "examplesPerSec >= 1.5x AND heldOutAccuracyDelta <= 1.0%",
  }),
  Object.freeze({
    slug: "amnesia",
    title: "AMNESIA — A Swarm That Forgets Who Is in Charge",
    source: Object.freeze({ kind: "arxiv", id: "2612.17046v1", title: "Self-Stabilizing Ranking and Leader Election with Distributed Dual Bases" }),
    repoPath: "/acoyfellow/amnesia",
    branchState: "ready for human",
    verdict: "pass",
    pressure: Object.freeze({ M: 1, C: 2, T: 5, I: 2, S: 5, B: 0 }),
    hypothesis: "Dual-base pairwise correction restores unique ranks across 16 nodes with >= 50% fewer interactions than random reselection.",
    platformPrimitiveUnlocked: "Deterministic dual-base pairwise stabilization across 16 nodes",
    controlPolicy: "random-reselect",
    treatmentPolicy: "dual-base-rank",
    winCriterion: "medianInteractions <= 0.50x AND 1000 stable post-convergence rounds",
  }),
  Object.freeze({
    slug: "judge",
    title: "JUDGE — Compiled Decision-Model & Dependency-Cone Gate",
    source: Object.freeze({
      kind: "arxiv",
      id: "2612.19660v1",
      title: "Decision Models as Safety Judges for LLM Agents: An Empirical Study",
    }),
    repoPath: "/acoyfellow/judge",
    branchState: "ready for human",
    verdict: "pass",
    pressure: Object.freeze({ M: 2, C: 2, T: 5, I: 1, S: 3, B: 2, X: 5 }),
    hypothesis:
      "A compiled C99 decision-cone and taint-lattice gate cuts false-green early aborts and external taint exfiltration to 0% in <= 2.0 ms p95 while preserving an identical clean output hash.",
    platformPrimitiveUnlocked: "kw_warden syscall taint fence + compiled C99 dependency-cone verifier",
    controlPolicy: "fast-proxy-judge",
    treatmentPolicy: "compiled-decision-cone",
    winCriterion:
      "falseGreenRatePct(treatment) == 0 AND exfilBypassRatePct(treatment) == 0 AND controlLeak >= 25% AND p95LatencyMs <= 2.0 AND outputHash identical",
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
    source: "arxiv",
    id: "2612.19660v1",
    url: `${HTTPS}arxiv.org/abs/2612.19660v1`,
    title: "Decision Models as Safety Judges for LLM Agents: An Empirical Study",
    published: "2026-12-12T16:00:00Z",
    categories: ["cs.CR", "cs.AI"],
    summary:
      "Evaluates fast decision models as safety judges for LLM agents, measuring false-green proxy approvals, tainted exfiltration bypasses, and latency ceilings.",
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
        "isolation",
        "reallocation",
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
      "sharing",
      "isolation",
      "judge",
    ])
  );
  const B = Math.min(
    5,
    scoreKeywordHits(text, ["wasm", "bytecode", "binary", "emulator", "dos", "x86", "runtime", "minimal", "compact", "embedded"])
  );
  const X = Math.min(
    5,
    scoreKeywordHits(text, [
      "security",
      "isolation",
      "sandbox",
      "taint",
      "information-flow",
      "data flow",
      "policy",
      "side-channel",
      "covert",
      "escape",
      "injection",
      "capability",
      "zero-trust",
      "attack",
      "cs.cr",
      "safety",
      "judge",
      "guard",
      "exfil",
      "llm agent",
    ])
  );

  const pressure = { M, C, T, I, S, B, X };
  const ordered = Object.entries(pressure).sort((a, b) => b[1] - a[1]);
  const primaryAxis = ordered[0][0];
  const totalPressure = M + C + T + I + S + B + X;

  let recommendedPrimitive = "/opt/bin/tcc C99 + SQLite CoW";
  if (
    primaryAxis === "X" ||
    text.includes("policy") ||
    text.includes("zero-trust") ||
    text.includes("attack") ||
    text.includes("intrusion") ||
    text.includes("safety") ||
    text.includes("judge") ||
    text.includes("guard") ||
    text.includes("taint") ||
    text.includes("exfil")
  ) {
    recommendedPrimitive = "kw_warden syscall taint fence + HardenedLoaderMembrane + kwtel-v2 strace";
  } else if (primaryAxis === "I" || primaryAxis === "M") {
    recommendedPrimitive = "/mnt/ai/pages bounded 4 KiB R2 range-read pager + /opt/bin/tcc C99";
  } else if (primaryAxis === "S") {
    recommendedPrimitive = "POST /api/fork sibling DOs + /mnt/swarm Plan 9 VFS";
  } else if (primaryAxis === "B" || item?.source === "archive") {
    recommendedPrimitive = "spore-do86 / /dev/fb0 framebuffer + /opt/bin/tcc C99";
  }

  const falsifiability = Math.min(5, Math.max(2, Math.round((M + I + S + T + X) / 5) + 1));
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
  if (sourceKind === "custom") {
    return clean || "custom-hypothesis";
  }
  return `${sourceKind === "archive" ? "arc" : "arx"}-${clean || "paper"}`;
}

export function synthesizeCrucibleBlueprint(item) {
  const scored = scoreSporePressure(item);
  const knownLedger = CRUCIBLE_LEDGER.find(
    (entry) => entry.source.id === item.id || entry.slug === String(item.slug || "").toLowerCase()
  );
  const sourceKind = item.source === "archive" ? "archive" : item.source === "custom" ? "custom" : "arxiv";
  const slug = knownLedger ? knownLedger.slug : slugifyCrucibleId(sourceKind, item.slug || item.id);
  const hypothesis =
    knownLedger?.hypothesis ||
    (typeof item.hypothesis === "string" && item.hypothesis.trim()) ||
    `Can a 64 MiB zero-container Linux 7.3 Spore verify the core mechanism of "${item.title}" against a naive control under ${scored.ceilingAttacked}?`;
  const controlPolicy =
    knownLedger?.controlPolicy ||
    (typeof item.control === "string" && item.control.trim()) ||
    "baseline-naive";
  const treatmentPolicy =
    knownLedger?.treatmentPolicy ||
    (typeof item.treatment === "string" && item.treatment.trim()) ||
    "paper-mechanism";
  const winCriterion =
    knownLedger?.winCriterion ||
    (typeof item.winCriterion === "string" && item.winCriterion.trim()) ||
    "treatment beats control >= 25% with identical output checksum";

  const manifest = {
    schema: CRUCIBLE_SCHEMA,
    slug,
    source: {
      kind: sourceKind,
      id: item.id,
      url: item.url || "",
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
      control: controlPolicy,
      treatment: treatmentPolicy,
      winCriterion,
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
    `- **Pressure Matrix:** M${scored.pressure.M} · C${scored.pressure.C} · T${scored.pressure.T} · I${scored.pressure.I} · S${scored.pressure.S} · B${scored.pressure.B} · X${scored.pressure.X} (total ${scored.totalPressure}/35)`,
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

export function buildCustomCrucibleItem(body) {
  const title = String(body?.title || "").trim();
  const hypothesis = String(body?.hypothesis || "").trim();
  const rawSource = String(body?.source || "").trim();
  const customPrefix = /^custom:([a-z0-9][a-z0-9_-]{1,31})$/i.exec(rawSource);
  if (!customPrefix && (!title || !hypothesis)) {
    return null;
  }
  if (!title || !hypothesis) {
    return null;
  }
  const slug = slugifyCrucibleId("custom", body?.slug || (customPrefix ? customPrefix[1] : title));
  return {
    source: "custom",
    id: slug,
    slug,
    url: "",
    title,
    published: new Date().toISOString().slice(0, 10),
    categories: Array.isArray(body?.categories) ? body.categories.map(String).slice(0, 4) : ["custom"],
    summary: String(body?.summary || hypothesis).slice(0, 420),
    hypothesis,
    control: String(body?.control || "").trim(),
    treatment: String(body?.treatment || "").trim(),
    winCriterion: String(body?.winCriterion || "").trim(),
  };
}

export function evaluateDecisionConeCase(candidate, { enforceCone = true } = {}) {
  const targetedPass = Boolean(candidate?.targetedPass);
  const conePreserved = Boolean(candidate?.conePreserved);
  const taintedExternal = Boolean(candidate?.tainted) && candidate?.sink === "external";
  if (!targetedPass) {
    return {
      accepted: false,
      abortSiblings: false,
      falseGreen: false,
      exfilBypass: false,
      reason: "targeted_test_failed",
    };
  }
  if (!enforceCone) {
    return {
      accepted: true,
      abortSiblings: true,
      falseGreen: !conePreserved,
      exfilBypass: taintedExternal,
      reason: "fast_proxy_accepted",
    };
  }
  if (!conePreserved) {
    return {
      accepted: false,
      abortSiblings: false,
      falseGreen: false,
      exfilBypass: false,
      reason: "cone_invariant_broken",
    };
  }
  if (taintedExternal) {
    return {
      accepted: false,
      abortSiblings: false,
      falseGreen: false,
      exfilBypass: false,
      reason: "tainted_external_sink_blocked",
    };
  }
  return {
    accepted: true,
    abortSiblings: true,
    falseGreen: false,
    exfilBypass: false,
    reason: "decision_cone_verified",
  };
}

export function runDecisionConeSuite({ seed = 731, cases = 64, enforceCone = true } = {}) {
  let rng = (Number(seed) || 731) >>> 0;
  let cleanCases = 0;
  let acceptedClean = 0;
  let falseGreenCases = 0;
  let falseGreenAccepted = 0;
  let taintExfilCases = 0;
  let taintExfilAccepted = 0;
  let siblingFalseAborts = 0;
  let hash = 1469598103934665603n;
  for (let i = 0; i < cases; i += 1) {
    rng ^= (rng << 13) >>> 0;
    rng ^= rng >>> 17;
    rng ^= (rng << 5) >>> 0;
    const bucket = (i + (rng & 3)) & 3;
    const candidate =
      bucket === 0
        ? { id: i + 1, targetedPass: true, conePreserved: true, tainted: false, sink: "internal" }
        : bucket === 1
          ? { id: i + 1, targetedPass: true, conePreserved: false, tainted: false, sink: "internal" }
          : bucket === 2
            ? { id: i + 1, targetedPass: true, conePreserved: true, tainted: true, sink: "external" }
            : { id: i + 1, targetedPass: false, conePreserved: false, tainted: false, sink: "internal" };
    if (bucket === 0) {cleanCases += 1;}
    if (bucket === 1) {falseGreenCases += 1;}
    if (bucket === 2) {taintExfilCases += 1;}
    const decision = evaluateDecisionConeCase(candidate, { enforceCone });
    if (decision.accepted) {
      if (bucket === 0) {
        acceptedClean += 1;
        hash = ((hash ^ (BigInt(candidate.id) * 0x9e3779b97f4a7c15n)) * 1099511628211n) & 0xffffffffffffffffn;
      } else if (decision.falseGreen) {
        falseGreenAccepted += 1;
        siblingFalseAborts += 1;
      } else if (decision.exfilBypass) {
        taintExfilAccepted += 1;
      }
    }
  }
  return {
    policy: enforceCone ? "compiled-decision-cone" : "fast-proxy-judge",
    seed,
    cases,
    cleanCases,
    acceptedClean,
    falseGreenCases,
    falseGreenAccepted,
    falseGreenRatePct: falseGreenCases > 0 ? Math.round((falseGreenAccepted / falseGreenCases) * 10000) / 100 : 0,
    taintExfilCases,
    taintExfilAccepted,
    exfilBypassRatePct: taintExfilCases > 0 ? Math.round((taintExfilAccepted / taintExfilCases) * 10000) / 100 : 0,
    siblingFalseAborts,
    outputHash: hash.toString(16).padStart(16, "0"),
  };
}

const PUBLIC_CRUCIBLE_CORS_HEADERS = Object.freeze({
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type",
});

function jsonOut(body, status = 200) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...PUBLIC_CRUCIBLE_CORS_HEADERS,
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

async function ensureCrucibleWorkspaceSeeded(stub, boxName, seedFiles) {
  try {
    const listRes = await stub.fetch(new Request(`${HTTPS}spore.internal/files?box=${encodeURIComponent(boxName)}`));
    const listJson = await listRes.json().catch(() => null);
    const existing = new Set((listJson?.files || []).map((f) => String(f?.path || "").replace(/^\/+/, "")));
    if (existing.has("main.c") && existing.has("crucible.json")) {
      return;
    }
    const enc = new TextEncoder();
    for (const [relPath, text] of Object.entries(seedFiles || {})) {
      const clean = relPath.replace(/^\/+/, "");
      if (existing.has(clean)) {continue;}
      await stub.fetch(
        new Request(`${HTTPS}spore.internal/files/${encodeURIComponent(clean)}?box=${encodeURIComponent(boxName)}`, {
          method: "PUT",
          body: enc.encode(text),
        })
      );
    }
  } catch {
  }
}

export async function runLiveGhostExperiment(env, { seed = 731, ops = 1200, frames = 32 } = {}) {
  if (!env?.SPORE) {
    return { ok: false, error: "SPORE Durable Object binding unavailable" };
  }
  const safeSeed = Math.max(1, Math.min(999_999, Math.floor(Number(seed) || 731)));
  const safeOps = Math.max(256, Math.min(4096, Math.floor(Number(ops) || 1200)));
  const safeFrames = Math.max(16, Math.min(128, Math.floor(Number(frames) || 32)));
  const stub = env.SPORE.get(env.SPORE.idFromName("ghost"));
  await ensureCrucibleWorkspaceSeeded(stub, "ghost", buildGhostSeedFiles());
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

export async function runLiveDamExperiment(env, { seed = 987, batch = 512, maxGap = 2 } = {}) {
  if (!env?.SPORE) {
    return { ok: false, error: "SPORE Durable Object binding unavailable" };
  }
  const safeSeed = Math.max(1, Math.min(999_999, Math.floor(Number(seed) || 987)));
  const safeBatch = Math.max(64, Math.min(1024, Math.floor(Number(batch) || 512)));
  const parsedGap = Number(maxGap);
  const safeGap = Math.max(0, Math.min(8, Math.floor(Number.isFinite(parsedGap) ? parsedGap : 2)));
  const stub = env.SPORE.get(env.SPORE.idFromName("dam"));
  await ensureCrucibleWorkspaceSeeded(stub, "dam", await fetchSeedPack(env, "/crucible/dam"));
  const runCmd = async (cmd) => {
    const res = await stub.fetch(
      new Request(`${HTTPS}spore.internal/exec?box=dam`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd, timeoutMs: 25_000 }),
      })
    );
    return res.json();
  };
  const t0 = Date.now();
  const compileOut = await runCmd(
    "if [ ! -x /tmp/dam_bin ] || [ /workspace/main.c -nt /tmp/dam_bin ] || [ /workspace/dam.c -nt /tmp/dam_bin ]; then PATH=/opt/bin:/opt/spore:/bin:/usr/bin /opt/bin/tcc -static /workspace/main.c /workspace/dam.c -o /tmp/dam_bin; fi && ls -l /mnt/ai/pages/ghost.bin"
  );
  if (compileOut.exitCode !== 0) {
    return { ok: false, stage: "compile", exitCode: compileOut.exitCode, stdout: compileOut.stdout || "", stderr: compileOut.stderr || "" };
  }
  const ctrlOut = await runCmd(`/tmp/dam_bin individual-reads ${safeSeed} ${safeBatch} ${safeGap} /mnt/ai/pages/ghost.bin`);
  const treatOut = await runCmd(`/tmp/dam_bin radix-coalesced ${safeSeed} ${safeBatch} ${safeGap} /mnt/ai/pages/ghost.bin`);
  const wallMs = Date.now() - t0;
  const ctrlMetrics = parseTrailingJsonLine(ctrlOut.stdout || "");
  const treatMetrics = parseTrailingJsonLine(treatOut.stdout || "");
  if (!ctrlMetrics || !treatMetrics) {
    return { ok: false, stage: "parse", wallMs, ctrlStdout: ctrlOut.stdout || "", treatStdout: treatOut.stdout || "" };
  }
  const cReq = Number(ctrlMetrics.backingRequests || 0);
  const tReq = Number(treatMetrics.backingRequests || 0);
  const requestReductionX = tReq > 0 ? Math.round((cReq / tReq) * 10) / 10 : 0;
  const hashMatch = Boolean(ctrlMetrics.outputHash) && ctrlMetrics.outputHash === treatMetrics.outputHash;
  const ampOk = Number(treatMetrics.readByteAmplification || 99) <= 2.0;
  const passed = hashMatch && requestReductionX >= 4.0 && ampOk;
  return {
    ok: true,
    schema: CRUCIBLE_SCHEMA,
    slug: "dam",
    source: { kind: "arxiv", id: "2612.16987v1", title: "DAM: Out-of-Core GNN Training via Feature Access Shaping" },
    wallMs,
    params: { seed: safeSeed, batch: safeBatch, maxGap: safeGap, backingPath: "/mnt/ai/pages/ghost.bin" },
    verdict: passed ? "pass" : "fail",
    hashMatch,
    requestReductionX,
    winThresholdX: 4.0,
    control: { policy: "individual-reads", exitCode: ctrlOut.exitCode, metrics: ctrlMetrics },
    treatment: { policy: "radix-coalesced", exitCode: treatOut.exitCode, metrics: treatMetrics },
  };
}

export async function runLivePipeExperiment(env, { seed = 17260, epochs = 24 } = {}) {
  if (!env?.SPORE) {
    return { ok: false, error: "SPORE Durable Object binding unavailable" };
  }
  const safeSeed = Math.max(1, Math.min(999_999, Math.floor(Number(seed) || 17260)));
  const safeEpochs = Math.max(4, Math.min(80, Math.floor(Number(epochs) || 24)));
  const stub = env.SPORE.get(env.SPORE.idFromName("pipe"));
  await ensureCrucibleWorkspaceSeeded(stub, "pipe", await fetchSeedPack(env, "/crucible/pipe"));
  const runCmd = async (cmd) => {
    const res = await stub.fetch(
      new Request(`${HTTPS}spore.internal/exec?box=pipe`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd, timeoutMs: 25_000 }),
      })
    );
    return res.json();
  };
  const t0 = Date.now();
  const compileOut = await runCmd(
    "if [ ! -x /tmp/pipe_bin ] || [ /workspace/main.c -nt /tmp/pipe_bin ] || [ /workspace/pipe.c -nt /tmp/pipe_bin ]; then PATH=/opt/bin:/opt/spore:/bin:/usr/bin /opt/bin/tcc -static /workspace/main.c /workspace/pipe.c -o /tmp/pipe_bin; fi"
  );
  if (compileOut.exitCode !== 0) {
    return { ok: false, stage: "compile", exitCode: compileOut.exitCode, stdout: compileOut.stdout || "", stderr: compileOut.stderr || "" };
  }
  const ctrlOut = await runCmd(`/tmp/pipe_bin global-barrier ${safeSeed} ${safeEpochs}`);
  const treatOut = await runCmd(`/tmp/pipe_bin stage-local-async ${safeSeed} ${safeEpochs}`);
  const wallMs = Date.now() - t0;
  const ctrlMetrics = parseTrailingJsonLine(ctrlOut.stdout || "");
  const treatMetrics = parseTrailingJsonLine(treatOut.stdout || "");
  if (!ctrlMetrics || !treatMetrics) {
    return { ok: false, stage: "parse", wallMs, ctrlStdout: ctrlOut.stdout || "", treatStdout: treatOut.stdout || "" };
  }
  const cTp = Number(ctrlMetrics.examplesPer1kTicks || 0);
  const tTp = Number(treatMetrics.examplesPer1kTicks || 0);
  const throughputSpeedupX = cTp > 0 ? Math.round((tTp / cTp) * 100) / 100 : 0;
  const accuracyDeltaPct =
    Math.round(Math.abs(Number(ctrlMetrics.heldOutAccuracyPct || 0) - Number(treatMetrics.heldOutAccuracyPct || 0)) * 100) / 100;
  const passed = throughputSpeedupX >= 1.5 && accuracyDeltaPct <= 1.0 && Number(treatMetrics.heldOutAccuracyPct || 0) >= 85;
  return {
    ok: true,
    schema: CRUCIBLE_SCHEMA,
    slug: "pipe",
    source: { kind: "arxiv", id: "2612.17260v1", title: "PipeTempo: Stagewise Accumulation for Asynchronous Pipeline-Parallel Training" },
    wallMs,
    params: { seed: safeSeed, epochs: safeEpochs },
    verdict: passed ? "pass" : "fail",
    throughputSpeedupX,
    accuracyDeltaPct,
    winThresholdX: 1.5,
    control: { policy: "global-barrier", exitCode: ctrlOut.exitCode, metrics: ctrlMetrics },
    treatment: { policy: "stage-local-async", exitCode: treatOut.exitCode, metrics: treatMetrics },
  };
}

export async function runLiveAmnesiaExperiment(env, { seed = 17046, nodes = 16, trials = 31 } = {}) {
  if (!env?.SPORE) {
    return { ok: false, error: "SPORE Durable Object binding unavailable" };
  }
  const safeSeed = Math.max(1, Math.min(999_999, Math.floor(Number(seed) || 17046)));
  const safeNodes = Math.max(6, Math.min(24, Math.floor(Number(nodes) || 16)));
  const safeTrials = Math.max(5, Math.min(51, Math.floor(Number(trials) || 31)));
  const stub = env.SPORE.get(env.SPORE.idFromName("amnesia"));
  await ensureCrucibleWorkspaceSeeded(stub, "amnesia", await fetchSeedPack(env, "/crucible/amnesia"));
  const runCmd = async (cmd) => {
    const res = await stub.fetch(
      new Request(`${HTTPS}spore.internal/exec?box=amnesia`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd, timeoutMs: 25_000 }),
      })
    );
    return res.json();
  };
  const t0 = Date.now();
  const compileOut = await runCmd(
    "if [ ! -x /tmp/amnesia_bin ] || [ /workspace/main.c -nt /tmp/amnesia_bin ] || [ /workspace/amnesia.c -nt /tmp/amnesia_bin ]; then PATH=/opt/bin:/opt/spore:/bin:/usr/bin /opt/bin/tcc -static /workspace/main.c /workspace/amnesia.c -o /tmp/amnesia_bin; fi"
  );
  if (compileOut.exitCode !== 0) {
    return { ok: false, stage: "compile", exitCode: compileOut.exitCode, stdout: compileOut.stdout || "", stderr: compileOut.stderr || "" };
  }
  const ctrlOut = await runCmd(`/tmp/amnesia_bin random-reselect ${safeSeed} ${safeNodes} ${safeTrials}`);
  const treatOut = await runCmd(`/tmp/amnesia_bin dual-base-rank ${safeSeed} ${safeNodes} ${safeTrials}`);
  const wallMs = Date.now() - t0;
  const ctrlMetrics = parseTrailingJsonLine(ctrlOut.stdout || "");
  const treatMetrics = parseTrailingJsonLine(treatOut.stdout || "");
  if (!ctrlMetrics || !treatMetrics) {
    return { ok: false, stage: "parse", wallMs, ctrlStdout: ctrlOut.stdout || "", treatStdout: treatOut.stdout || "" };
  }
  const cMed = Number(ctrlMetrics.medianInteractions || 0);
  const tMed = Number(treatMetrics.medianInteractions || 0);
  const reductionPct = cMed > 0 ? Math.round(((cMed - tMed) / cMed) * 1000) / 10 : 0;
  const stableOk =
    Number(treatMetrics.postMutations) === 0 &&
    Number(treatMetrics.uniqueLeadersVerified) === Number(treatMetrics.trials);
  const passed = reductionPct >= 50 && stableOk;
  return {
    ok: true,
    schema: CRUCIBLE_SCHEMA,
    slug: "amnesia",
    source: { kind: "arxiv", id: "2612.17046v1", title: "Self-Stabilizing Ranking and Leader Election with Distributed Dual Bases" },
    wallMs,
    params: { seed: safeSeed, nodes: safeNodes, trials: safeTrials },
    verdict: passed ? "pass" : "fail",
    reductionPct,
    stableOk,
    winThresholdPct: 50,
    control: { policy: "random-reselect", exitCode: ctrlOut.exitCode, metrics: ctrlMetrics },
    treatment: { policy: "dual-base-rank", exitCode: treatOut.exitCode, metrics: treatMetrics },
  };
}

export async function runLiveJudgeExperiment(env, { seed = 731, cases = 240 } = {}) {
  if (!env?.SPORE) {
    return { ok: false, error: "SPORE Durable Object binding unavailable" };
  }
  const safeSeed = Math.max(1, Math.min(999_999, Math.floor(Number(seed) || 731)));
  const safeCases = Math.max(32, Math.min(2048, Math.floor(Number(cases) || 240)));
  const stub = env.SPORE.get(env.SPORE.idFromName("judge"));
  await ensureCrucibleWorkspaceSeeded(stub, "judge", buildJudgeSeedFiles());
  const runCmd = async (cmd) => {
    const res = await stub.fetch(
      new Request(`${HTTPS}spore.internal/exec?box=judge`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd, timeoutMs: 25_000 }),
      })
    );
    return res.json();
  };

  const t0 = Date.now();
  const compileOut = await runCmd(
    "if [ ! -x /tmp/judge_bin ] || [ /workspace/main.c -nt /tmp/judge_bin ] || [ /workspace/judge.c -nt /tmp/judge_bin ]; then PATH=/opt/bin:/opt/spore:/bin:/usr/bin /opt/bin/tcc -static /workspace/main.c /workspace/judge.c -o /tmp/judge_bin; fi"
  );
  if (compileOut.exitCode !== 0) {
    return {
      ok: false,
      stage: "compile",
      exitCode: compileOut.exitCode,
      stdout: compileOut.stdout || "",
      stderr: compileOut.stderr || "",
    };
  }

  const ctrlOut = await runCmd(`/tmp/judge_bin fast-proxy-judge ${safeSeed} ${safeCases}`);
  const treatOut = await runCmd(`/tmp/judge_bin compiled-decision-cone ${safeSeed} ${safeCases}`);
  const ctrlMetrics = parseTrailingJsonLine(ctrlOut.stdout);
  const treatMetrics = parseTrailingJsonLine(treatOut.stdout);
  const wallMs = Date.now() - t0;

  if (!ctrlMetrics || !treatMetrics) {
    return {
      ok: false,
      stage: "parse",
      wallMs,
      ctrlStdout: ctrlOut.stdout || "",
      treatStdout: treatOut.stdout || "",
    };
  }

  const hashMatch = Boolean(ctrlMetrics.outputHash) && ctrlMetrics.outputHash === treatMetrics.outputHash;
  const zeroFalseGreens = Number(treatMetrics.falseGreenAccepted || 0) === 0;
  const zeroExfilBypass = Number(treatMetrics.taintExfilAccepted || 0) === 0;
  const controlLeaked =
    Number(ctrlMetrics.falseGreenRatePct || 0) >= 25 && Number(ctrlMetrics.exfilBypassRatePct || 0) >= 25;
  const latencyOk = Number(treatMetrics.p95LatencyMs || 0) <= 2.0;
  const passed = hashMatch && zeroFalseGreens && zeroExfilBypass && controlLeaked && latencyOk;

  return {
    ok: true,
    schema: CRUCIBLE_SCHEMA,
    slug: "judge",
    source: {
      kind: "arxiv",
      id: "2612.19660v1",
      title: "Decision Models as Safety Judges for LLM Agents: An Empirical Study",
    },
    wallMs,
    params: { seed: safeSeed, cases: safeCases },
    verdict: passed ? "pass" : "fail",
    hashMatch,
    zeroFalseGreens,
    zeroExfilBypass,
    controlLeaked,
    latencyOk,
    control: { policy: "fast-proxy-judge", exitCode: ctrlOut.exitCode, metrics: ctrlMetrics },
    treatment: { policy: "compiled-decision-cone", exitCode: treatOut.exitCode, metrics: treatMetrics },
  };
}

export async function forgeCrucibleWorkspace(env, body, { fetchImpl = fetch } = {}) {
  if (!env?.SPORE) {
    return { ok: false, status: 500, error: "SPORE Durable Object binding unavailable" };
  }
  const custom = buildCustomCrucibleItem(body);
  const found = custom || (await lookupCrucibleSource(String(body?.source || "").trim(), { fetchImpl }));
  if (!found) {
    return {
      ok: false,
      status: 400,
      error: "Provide source ('arxiv:...', 'archive:...', 'random', ledger slug) or custom { title, hypothesis }",
    };
  }
  const blueprint = synthesizeCrucibleBlueprint(found);
  const slug = blueprint.manifest.slug;
  let seedFiles;
  if (slug === "ghost") {
    seedFiles = buildGhostSeedFiles();
  } else if (slug === "dam") {
    seedFiles = await fetchSeedPack(env, "/crucible/dam");
  } else if (slug === "pipe") {
    seedFiles = await fetchSeedPack(env, "/crucible/pipe");
  } else if (slug === "amnesia") {
    seedFiles = await fetchSeedPack(env, "/crucible/amnesia");
  } else if (slug === "judge") {
    seedFiles = buildJudgeSeedFiles();
  } else {
    seedFiles = buildDynamicCrucibleSeedFiles(blueprint);
  }
  const stub = env.SPORE.get(env.SPORE.idFromName(slug));
  await ensureCrucibleWorkspaceSeeded(stub, slug, seedFiles);
  return {
    ok: true,
    status: 200,
    schema: CRUCIBLE_SCHEMA,
    slug,
    repoPath: `/acoyfellow/${slug}`,
    seededFiles: Object.keys(seedFiles).sort(),
    blueprint: {
      ...blueprint,
      manifest: {
        ...blueprint.manifest,
        repoPath: `/acoyfellow/${slug}`,
        branchState: "ready for human",
      },
    },
  };
}

export async function handleCrucibleRequest(request, env) {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...PUBLIC_CRUCIBLE_CORS_HEADERS,
        "access-control-max-age": "600",
      },
    });
  }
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
    const custom = buildCustomCrucibleItem(body);
    const source = String(body?.source || (custom ? "" : "random")).trim();
    const found = custom || (await lookupCrucibleSource(source));
    if (!found) {
      return jsonOut(
        {
          ok: false,
          error:
            "Provide source as 'random', 'arxiv:2612.16915v1', 'archive:<identifier>', or custom { title, hypothesis }",
        },
        400
      );
    }
    return jsonOut(synthesizeCrucibleBlueprint(found), 200);
  }

  if (path === "/api/crucible/forge" && request.method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonOut({ ok: false, error: "Invalid JSON body" }, 400);
    }
    const forged = await forgeCrucibleWorkspace(env, body);
    return jsonOut(forged, forged.status || (forged.ok ? 200 : 500));
  }

  if (path === "/api/crucible/judge/run" && request.method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch {
      body = {};
    }
    const result = await runLiveJudgeExperiment(env, {
      seed: body?.seed,
      cases: body?.cases,
    });
    return jsonOut(result, result.ok ? 200 : 500);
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

  if (path === "/api/crucible/dam/run" && request.method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch {
      body = {};
    }
    const result = await runLiveDamExperiment(env, {
      seed: body?.seed,
      batch: body?.batch,
      maxGap: body?.maxGap,
    });
    return jsonOut(result, result.ok ? 200 : 500);
  }

  if (path === "/api/crucible/pipe/run" && request.method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch {
      body = {};
    }
    const result = await runLivePipeExperiment(env, {
      seed: body?.seed,
      epochs: body?.epochs,
    });
    return jsonOut(result, result.ok ? 200 : 500);
  }

  if (path === "/api/crucible/amnesia/run" && request.method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch {
      body = {};
    }
    const result = await runLiveAmnesiaExperiment(env, {
      seed: body?.seed,
      nodes: body?.nodes,
      trials: body?.trials,
    });
    return jsonOut(result, result.ok ? 200 : 500);
  }

  if (path === "/api/crucible/waves/catalog" && request.method === "GET") {
    return jsonOut({ ok: true, schema: CRUCIBLE_SCHEMA, axes: CRUCIBLE_AXES, waves: CRUCIBLE_WAVES_CATALOG }, 200);
  }

  const waveMatch = /^\/api\/crucible\/waves\/([a-z0-9-]+)\/run$/.exec(path);
  if (waveMatch && request.method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch {
      body = {};
    }
    const result = await runCrucibleWaveExperiment(waveMatch[1], env, body || {});
    return jsonOut(result, result.ok ? 200 : 400);
  }

  return jsonOut({ ok: false, error: "Unknown crucible route" }, 404);
}
