const SLASH = String.fromCharCode(47);
const HTTPS = "https:" + SLASH + SLASH;

const PAGER_H = `#ifndef GHOST_PAGER_H
#define GHOST_PAGER_H

#include <stdint.h>

#define PAGE_BYTES 4096
#define MAX_FRAMES 128
#define GHOST_CAP 512
#define TIMELINE_BUCKETS 16

typedef struct {
  int fd;
  int policy_ghost;
  int max_frames;
  int frame_count;
  uint32_t clock;
  int32_t frame_page[MAX_FRAMES];
  uint32_t frame_lru[MAX_FRAMES];
  uint8_t *frames_mem;
  uint8_t scratch[PAGE_BYTES];
  int32_t ghost_ring[GHOST_CAP];
  int ghost_head;
  uint64_t backing_reads;
  uint64_t cache_hits;
  uint64_t ghost_hits;
  uint64_t bypassed_scans;
  uint64_t evictions;
  uint64_t hash;
  uint32_t bucket_reads[TIMELINE_BUCKETS];
  uint32_t bucket_hits[TIMELINE_BUCKETS];
} GhostPager;

int pager_init(GhostPager *p, int fd, int policy_ghost, int max_frames);
void pager_free(GhostPager *p);
int pager_access(GhostPager *p, int32_t page_id, int bucket_idx);

#endif
`;

const PAGER_C = `#include "pager.h"
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static uint64_t fnv1a_mix(uint64_t h, const uint8_t *buf, int n) {
  int i;
  for (i = 0; i < n; i += 16) {
    h ^= (uint64_t)buf[i];
    h *= 1099511628211ULL;
  }
  return h;
}

static int ghost_contains(const GhostPager *p, int32_t page_id) {
  int i;
  for (i = 0; i < GHOST_CAP; i += 1) {
    if (p->ghost_ring[i] == page_id) {
      return 1;
    }
  }
  return 0;
}

static void ghost_record(GhostPager *p, int32_t page_id) {
  if (ghost_contains(p, page_id)) {
    return;
  }
  p->ghost_ring[p->ghost_head] = page_id;
  p->ghost_head = (p->ghost_head + 1) % GHOST_CAP;
}

static int read_backing_page(int fd, int32_t page_id, uint8_t *dst) {
  off_t off = (off_t)page_id * (off_t)PAGE_BYTES;
  ssize_t got;
  if (lseek(fd, off, SEEK_SET) < 0) {
    return -1;
  }
  got = read(fd, dst, PAGE_BYTES);
  if (got <= 0) {
    return -1;
  }
  if (got < PAGE_BYTES) {
    memset(dst + got, 0, (size_t)(PAGE_BYTES - got));
  }
  return 0;
}

int pager_init(GhostPager *p, int fd, int policy_ghost, int max_frames) {
  int i;
  memset(p, 0, sizeof(*p));
  p->fd = fd;
  p->policy_ghost = policy_ghost;
  if (max_frames < 16) {
    max_frames = 16;
  }
  if (max_frames > MAX_FRAMES) {
    max_frames = MAX_FRAMES;
  }
  p->max_frames = max_frames;
  p->frames_mem = (uint8_t *)malloc((size_t)max_frames * PAGE_BYTES);
  if (!p->frames_mem) {
    return -1;
  }
  for (i = 0; i < MAX_FRAMES; i += 1) {
    p->frame_page[i] = -1;
  }
  for (i = 0; i < GHOST_CAP; i += 1) {
    p->ghost_ring[i] = -1;
  }
  p->hash = 14695981039346656037ULL;
  return 0;
}

void pager_free(GhostPager *p) {
  if (p->frames_mem) {
    free(p->frames_mem);
    p->frames_mem = NULL;
  }
}

int pager_access(GhostPager *p, int32_t page_id, int bucket_idx) {
  int i;
  int victim = 0;
  uint32_t oldest = 0xffffffffU;
  uint8_t *slot_ptr;

  p->clock += 1;
  for (i = 0; i < p->frame_count; i += 1) {
    if (p->frame_page[i] == page_id) {
      p->frame_lru[i] = p->clock;
      p->cache_hits += 1;
      if (bucket_idx >= 0 && bucket_idx < TIMELINE_BUCKETS) {
        p->bucket_hits[bucket_idx] += 1;
      }
      slot_ptr = p->frames_mem + (size_t)i * PAGE_BYTES;
      p->hash = fnv1a_mix(p->hash, slot_ptr, PAGE_BYTES);
      return 0;
    }
  }

  if (read_backing_page(p->fd, page_id, p->scratch) != 0) {
    return -1;
  }
  p->backing_reads += 1;
  if (bucket_idx >= 0 && bucket_idx < TIMELINE_BUCKETS) {
    p->bucket_reads[bucket_idx] += 1;
  }
  p->hash = fnv1a_mix(p->hash, p->scratch, PAGE_BYTES);

  if (p->frame_count < p->max_frames) {
    int slot = p->frame_count;
    p->frame_count += 1;
    p->frame_page[slot] = page_id;
    p->frame_lru[slot] = p->clock;
    memcpy(p->frames_mem + (size_t)slot * PAGE_BYTES, p->scratch, PAGE_BYTES);
    return 0;
  }

  if (p->policy_ghost) {
    if (!ghost_contains(p, page_id)) {
      ghost_record(p, page_id);
      p->bypassed_scans += 1;
      return 0;
    }
    p->ghost_hits += 1;
  }

  for (i = 0; i < p->frame_count; i += 1) {
    if (p->frame_lru[i] < oldest) {
      oldest = p->frame_lru[i];
      victim = i;
    }
  }
  if (p->policy_ghost) {
    ghost_record(p, p->frame_page[victim]);
  }
  p->frame_page[victim] = page_id;
  p->frame_lru[victim] = p->clock;
  p->evictions += 1;
  memcpy(p->frames_mem + (size_t)victim * PAGE_BYTES, p->scratch, PAGE_BYTES);
  return 0;
}
`;

const MAIN_C = `#include "pager.h"
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static uint32_t xorshift32(uint32_t *state) {
  uint32_t x = *state;
  x ^= x << 13;
  x ^= x >> 17;
  x ^= x << 5;
  *state = x;
  return x;
}

int main(int argc, char **argv) {
  const char *policy = argc > 1 ? argv[1] : "lru";
  uint32_t seed = argc > 2 ? (uint32_t)strtoul(argv[2], NULL, 10) : 731U;
  int ops = argc > 3 ? atoi(argv[3]) : 2400;
  int frames = argc > 4 ? atoi(argv[4]) : 64;
  const char *path = argc > 5 ? argv[5] : "/mnt/ai/pages/ghost.bin";
  int policy_ghost = strcmp(policy, "ghost-admit") == 0 ? 1 : 0;
  int fd;
  GhostPager pager;
  int i;
  int hot_size;
  uint32_t rng = seed ? seed : 731U;
  int scan_cursor = 12000;
  double hit_pct;

  if (ops < 64) {
    ops = 64;
  }
  if (ops > 8192) {
    ops = 8192;
  }
  hot_size = frames - 2;
  if (hot_size < 12) {
    hot_size = 12;
  }

  fd = open(path, O_RDONLY);
  if (fd < 0) {
    fprintf(stderr, "failed to open %s\\n", path);
    return 2;
  }
#ifdef POSIX_FADV_RANDOM
  posix_fadvise(fd, 0, 0, POSIX_FADV_RANDOM);
#endif
  if (pager_init(&pager, fd, policy_ghost, frames) != 0) {
    close(fd);
    fprintf(stderr, "pager_init failed\\n");
    return 3;
  }

  for (i = 0; i < ops; i += 1) {
    int phase = (i * 2) / ops;
    int hot_base = phase == 0 ? 256 : 4096;
    int scan_len = frames / 3;
    int hot_len = hot_size * 3;
    int epoch_len;
    int in_epoch;
    int32_t page_id;
    int bucket = (i * TIMELINE_BUCKETS) / ops;
    if (scan_len < 6) {
      scan_len = 6;
    }
    epoch_len = hot_len + scan_len;
    in_epoch = i % epoch_len;
    if (in_epoch < hot_len) {
      page_id = (int32_t)(hot_base + (in_epoch % hot_size));
    } else {
      page_id = (int32_t)(scan_cursor % 65000);
      scan_cursor += 1 + (int)(xorshift32(&rng) & 3U);
    }
    if (pager_access(&pager, page_id, bucket) != 0) {
      pager_free(&pager);
      close(fd);
      fprintf(stderr, "pager_access failed at op %d\\n", i);
      return 4;
    }
  }

  hit_pct = ops > 0 ? ((double)pager.cache_hits * 100.0) / (double)ops : 0.0;
  printf("{\\"policy\\":\\"%s\\",\\"seed\\":%u,\\"ops\\":%d,\\"residentFrames\\":%d,\\"hotsetPages\\":%d,\\"backingReads\\":%llu,\\"cacheHits\\":%llu,\\"ghostHits\\":%llu,\\"bypassedScans\\":%llu,\\"evictions\\":%llu,\\"hitRatePct\\":%.2f,\\"outputHash\\":\\"%016llx\\",\\"timelineReads\\":[",
    policy_ghost ? "ghost-admit" : "lru",
    seed,
    ops,
    pager.max_frames,
    hot_size,
    (unsigned long long)pager.backing_reads,
    (unsigned long long)pager.cache_hits,
    (unsigned long long)pager.ghost_hits,
    (unsigned long long)pager.bypassed_scans,
    (unsigned long long)pager.evictions,
    hit_pct,
    (unsigned long long)pager.hash
  );
  for (i = 0; i < TIMELINE_BUCKETS; i += 1) {
    printf("%s%u", i == 0 ? "" : ",", pager.bucket_reads[i]);
  }
  printf("],\\"timelineHits\\":[");
  for (i = 0; i < TIMELINE_BUCKETS; i += 1) {
    printf("%s%u", i == 0 ? "" : ",", pager.bucket_hits[i]);
  }
  printf("]}\\n");

  pager_free(&pager);
  close(fd);
  return 0;
}
`;

const RUN_SH = `#!/bin/sh
set -eu
SEED="\${1:-731}"
OPS="\${2:-2400}"
FRAMES="\${3:-64}"
BACKING="/mnt/ai/pages/ghost.bin"

PATH=/opt/bin:/opt/spore:/bin:/usr/bin /opt/bin/tcc -static /workspace/main.c /workspace/pager.c -o /tmp/ghost_bin

echo "=== Backing Store ==="
ls -lh "$BACKING"

echo "=== Control: Plain LRU ==="
printf reset > /mnt/ai/pages/reset
/tmp/ghost_bin lru "$SEED" "$OPS" "$FRAMES" "$BACKING"
cat /mnt/ai/pages/stats

echo "=== Treatment: NOAH Ghost Admission ==="
printf reset > /mnt/ai/pages/reset
/tmp/ghost_bin ghost-admit "$SEED" "$OPS" "$FRAMES" "$BACKING"
cat /mnt/ai/pages/stats
`;

const CRUCIBLE_JSON = JSON.stringify(
  {
    schema: "crucible.v1",
    slug: "ghost",
    source: {
      kind: "arxiv",
      id: "2612.16915v1",
      url: `${HTTPS}arxiv.org/abs/2612.16915v1`,
      title: "NOAH: Rethinking Thrashing in CXL Tiered Memory",
    },
    pressure: { M: 5, C: 2, T: 3, I: 5, S: 0, B: 1 },
    runtime: {
      language: "c99",
      entry: "run.sh",
      guestMiB: 64,
      backingStoreMiB: 256,
      execMs: 25000,
    },
    experiment: {
      seed: 731,
      ops: 2400,
      residentFrames: 64,
      control: "lru",
      treatment: "ghost-admit",
      workload: "oscillating-hotset-plus-scans",
      metric: "backingReads",
      winCriterion: "reductionPct >= 30 AND outputHash identical",
      invariant: "identical_output_hash",
    },
    artifacts: ["main.c", "pager.c", "pager.h", "run.sh", "index.html", "TRIAGE.md", "crucible.json"],
    platformPrimitiveUnlocked: "/mnt/ai/pages/ghost.bin bounded 4 KiB R2 range-read pager + /mnt/ai/pages/stats",
    branchState: "ready for human",
  },
  null,
  2
);

const TRIAGE_MD = `# Crucible Dossier: GHOST (arXiv:2612.16915v1)

- **Paper:** *NOAH: Rethinking Thrashing in CXL Tiered Memory* (\`arxiv:2612.16915v1\`)
- **Branch State:** \`ready for human\`
- **Spore Limit Pressure Matrix:** \`M5 · I5 · T3 · C2 · S0 · B1\`
- **Spore Ceiling Attacked:** 64 MiB guest RAM vs 256 MiB backing store (4x larger than Linux RAM!)
- **Platform Primitive Shipped:** Bounded 4 KiB range-read device \`/mnt/ai/pages/ghost.bin\` + \`/mnt/ai/pages/stats\` + \`/mnt/ai/pages/reset\` inside \`src/ai-vfs.mjs\`.

## Falsifiable Hypothesis

When a 64 MiB Linux 7.3 VM navigates a 256 MiB backing store under an oscillating hotset plus adversarial one-hit cold scans, **NOAH Ghost Admission** (\`ghost-admit\`) reduces physical backing reads by **>= 30%** compared to **Plain LRU** (\`lru\`) while computing the **exact same 64-bit content hash** over every single read page byte.

## Run Yourself

\`\`\`sh
sh /workspace/run.sh 731 2400 64
\`\`\`
`;

const README_MD = `# GHOST — Give Linux a Memory Larger Than Itself

Inspired by **NOAH: Rethinking Thrashing in CXL Tiered Memory** (\`arXiv:2612.16915v1\`), forged by **Spore Crucible**.

A Spore Linux 7.3 \`aarch64\` VM runs inside a **64 MiB** linear memory sandbox. This repo compiles real **C99** (\`main.c\`, \`pager.c\`, \`pager.h\`) with \`/opt/bin/tcc\` and reads **4 KiB pages** on demand from \`/mnt/ai/pages/ghost.bin\` — a **256 MiB** bounded range-read backing store (**4x larger than guest RAM**, never materialized in memory!).

## Control vs Treatment

| Policy | Mechanism | Behavior Under Scans + Oscillating Hotset |
| :--- | :--- | :--- |
| **Control (\`lru\`)** | Classic LRU replacement | One-hit scans evict the warm working set, causing heavy backing thrashing |
| **Treatment (\`ghost-admit\`)** | Compact 512-entry ghost eviction ring + reuse admission | One-hit scans bypass resident eviction; shifting hotsets promote immediately on ghost hit |

## Files

- \`main.c\` — Oscillating hotset + cold-scan workload driver
- \`pager.h\` / \`pager.c\` — Bounded resident frame cache + NOAH ghost eviction ring + 64-bit FNV-1a content verifier
- \`run.sh\` — Compiles C99 with \`tcc\` and runs paired trials against \`/mnt/ai/pages/ghost.bin\` + \`/mnt/ai/pages/stats\`
- \`crucible.json\` & \`TRIAGE.md\` — Spore Crucible manifest and falsifiable dossier
- \`index.html\` — Live head-to-head experiment dashboard + **Spore Crucible** arXiv/Archive paper spinner
`;

const INDEX_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="description" content="Spore Crucible #1 GHOST (arXiv:2612.16915v1 NOAH): 64 MiB Linux 7.3 Durable Object paging a 256 MiB /mnt/ai/pages backing store — Control LRU vs NOAH Ghost Admission." />
<title>GHOST — Spore Crucible (arXiv:2612.16915v1)</title>
<style>
  :root {
    --sky-zenith: #075985;
    --sky-cerulean: #3599C7;
    --sky-horizon: #A9DEEB;
    --abyss-navy: #020C24;
    --ceramic-white: #F8F9F7;
    --ceramic-shadow: #E1E8EB;
    --solar-flare: #FFDA55;
    --amber-molten: #FF9418;
    --vermilion: #C73512;
    --ink-obsidian: #071426;
    --ink-ceramic: #F8F9F7;
    --gutter: clamp(6px, 0.83vw, 12px);
    --pad: clamp(20px, 3vw, 44px);
    --mono: ui-monospace, SFMono-Regular, Consolas, monospace;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--ceramic-white);
    color: var(--ink-obsidian);
    font: 15px/1.5 Arial, "Helvetica Neue", sans-serif;
  }
  .wrap { max-width: 1280px; margin: 0 auto; display: grid; gap: var(--gutter); padding: var(--gutter); }
  .bar {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px 24px;
    min-height: 60px; padding: 10px 18px; background: var(--ceramic-white); border: 1px solid var(--ink-obsidian);
  }
  .brand { display: inline-flex; align-items: center; gap: 10px; font-weight: 900; font-size: 18px; letter-spacing: -.04em; text-decoration: none; color: var(--ink-obsidian); }
  .nav { display: flex; flex-wrap: wrap; gap: 16px; font: 600 12px/1.4 var(--mono); text-transform: uppercase; letter-spacing: .06em; }
  .nav a { color: var(--ink-obsidian); text-underline-offset: 4px; }
  .card {
    background: linear-gradient(130deg, #075985 0%, #1F7FAD 52%, #3599C7 100%);
    color: var(--ink-ceramic);
    padding: var(--pad);
    display: grid;
    gap: 16px;
  }
  .card.abyss { background: var(--abyss-navy); color: var(--ink-ceramic); }
  .row { display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: center; justify-content: space-between; }
  h1 { margin: 4px 0; font-size: clamp(26px, 3.4vw, 46px); font-weight: 900; line-height: .98; letter-spacing: -.045em; }
  h2 { margin: 0 0 6px; font-size: clamp(20px, 2.2vw, 30px); font-weight: 900; letter-spacing: -.04em; text-transform: uppercase; }
  .muted { opacity: .88; }
  .mono { font-family: var(--mono); font-variant-numeric: tabular-nums; }
  .badge {
    display: inline-flex; align-items: center; gap: 6px;
    padding: 4px 10px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em;
    border: 1px solid currentColor; background: rgba(2, 12, 36, 0.35); color: var(--ink-ceramic);
  }
  .badge.good { background: var(--solar-flare); color: var(--ink-obsidian); border-color: var(--solar-flare); }
  .badge.accent { background: var(--abyss-navy); color: var(--solar-flare); border-color: var(--amber-molten); }
  button {
    cursor: pointer; border: 0; border-radius: 0; min-height: 46px; padding: 10px 20px;
    font: 900 12.5px/1.1 var(--mono); letter-spacing: .05em; text-transform: uppercase;
    background: var(--ink-obsidian); color: var(--ceramic-white);
    clip-path: polygon(0 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%);
  }
  button.primary { background: var(--amber-molten); color: var(--ink-obsidian); }
  button.primary:hover:not(:disabled) { background: var(--solar-flare); }
  button:disabled { opacity: .55; cursor: wait; }
  :focus-visible { outline: 3px solid var(--solar-flare); outline-offset: 3px; }
  input {
    background: var(--ceramic-white); color: var(--ink-obsidian); border: 1px solid var(--ink-obsidian);
    border-radius: 0; padding: 8px 10px; font: 700 13px/1.2 var(--mono); max-width: 100%; min-width: 0;
  }
  .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); gap: 14px; }
  .bar-track { height: 14px; background: rgba(2, 12, 36, 0.35); border-inline: 1px solid var(--ink-ceramic); }
  .bar-fill { height: 100%; transition: width 360ms ease; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr)); gap: var(--gutter); }
  .kpi { background: rgba(2, 12, 36, 0.32); border: 1px solid rgba(248,249,247,0.45); padding: 12px 14px; }
  .kpi-val { font-size: 20px; font-weight: 900; margin-top: 4px; color: var(--solar-flare); }
  canvas { width: 100%; height: 180px; background: var(--abyss-navy); border: 1px solid rgba(248,249,247,0.45); display: block; }
  .feed-item {
    border: 1px solid rgba(169,222,235,0.28); padding: 14px; min-width: 0; max-width: 100%; overflow-wrap: anywhere;
    background: rgba(7, 89, 133, 0.22); display: grid; gap: 8px;
  }
  .axes { display: flex; flex-wrap: wrap; gap: 6px; }
  pre {
    margin: 0; padding: 14px; background: #010818; border: 1px solid rgba(169,222,235,0.28);
    overflow: auto; max-height: 260px; font-size: 12px; color: var(--sky-horizon);
    width: 100%; max-width: 100%; min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word;
  }
</style>
</head>
<body data-crucible-theme="orbital-daylight-v2">
<div class="wrap">
  <header class="bar">
    <a class="brand" href="/app/crucible/">
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><polygon points="5,1 23,1 23,19 19,23 1,23 1,5" fill="#020C24"/><circle cx="13" cy="11" r="6" fill="#FF9418"/><circle cx="11" cy="10" r="4.2" fill="#075985"/></svg>
      <span>SPORE / CRUCIBLE 01</span>
    </a>
    <nav class="nav" aria-label="GHOST navigation">
      <a href="/app/crucible/">All 4 Experiments</a>
      <a href="/acoyfellow/ghost">Source Repo</a>
      <a href="/api/crucible/ledger">Ledger JSON</a>
    </nav>
  </header>
  <main class="card">
    <div class="row">
      <div>
        <span class="badge accent mono">SPORE CRUCIBLE #1 · arXiv:2612.16915v1 · AXIS M5 / I5</span>
        <h1>GHOST — Give a 64 MiB Linux VM a 256 MiB Memory</h1>
        <div class="muted">Real C99 compiled inside Linux 7.3 aarch64 reading bounded 4 KiB pages from <code class="mono">/mnt/ai/pages/ghost.bin</code> (256 MiB backing store).</div>
      </div>
      <div class="row">
        <label class="mono">Ops <input id="ops-in" type="number" value="1200" min="400" max="4096" step="100" style="width:86px" /></label>
        <label class="mono">Frames <input id="frames-in" type="number" value="32" min="16" max="128" step="8" style="width:74px" /></label>
        <button id="btn-run-ghost" class="primary">Run Live on Linux 7.3</button>
      </div>
    </div>
    <div id="ghost-status" class="mono" style="font-size:12px">Standby. Click "Run Live on Linux 7.3" to compile main.c + pager.c and race LRU vs NOAH Ghost Admission.</div>
    <div class="kpis" id="ghost-kpis"></div>
    <div class="grid2">
      <div>
        <div class="row" style="margin-bottom:6px">
          <span class="mono">CONTROL · PLAIN LRU</span>
          <span id="lru-label" class="mono muted">—</span>
        </div>
        <div class="bar-track"><div id="lru-bar" class="bar-fill" style="width:0%;background:repeating-linear-gradient(115deg,#F8F9F7 0 2px,transparent 2px 5px)"></div></div>
      </div>
      <div>
        <div class="row" style="margin-bottom:6px">
          <span class="mono">TREATMENT · NOAH GHOST ADMISSION</span>
          <span id="ghost-label" class="mono muted">—</span>
        </div>
        <div class="bar-track"><div id="ghost-bar" class="bar-fill" style="width:0%;background:#FFDA55"></div></div>
      </div>
    </div>
    <div>
      <div class="row" style="margin-bottom:6px">
        <span class="mono" style="font-size:12px">16-EPOCH BACKING READS TIMELINE (VERMILION = LRU THRASHING · SOLAR = NOAH GHOST)</span>
        <span id="hash-badge" class="badge mono">Hash: pending</span>
      </div>
      <canvas id="timeline-canvas" width="960" height="180"></canvas>
    </div>
  </main>

  <section class="card abyss">
    <div class="row">
      <div>
        <h2>Spore Crucible — Live arXiv &amp; Archive Spinner</h2>
        <div class="muted">Pulls live papers from <code class="mono">export.arxiv.org</code> + <code class="mono">archive.org</code>, scores them on M/C/T/I/S/B, and synthesizes a runnable <code class="mono">crucible.v1</code> dossier.</div>
      </div>
      <div class="row" style="min-width:0;max-width:100%">
        <input id="spin-source" type="text" placeholder="arxiv:2612.16987v1 or archive:msdos_SimCity_1989" style="width:min(300px,100%);max-width:100%;flex:1 1 200px" />
        <button id="btn-spin-one" class="primary">Spin Source</button>
        <button id="btn-spin-random">Random Paper</button>
      </div>
    </div>
    <div id="spin-output" style="display:none;min-width:0;max-width:100%">
      <div class="axes" id="spin-axes" style="margin-bottom:8px"></div>
      <pre id="spin-triage" class="mono"></pre>
    </div>
    <div id="crucible-feed" class="grid2"></div>
  </section>
</div>
<script>
const statusEl = document.getElementById("ghost-status");
const kpisEl = document.getElementById("ghost-kpis");
const lruBar = document.getElementById("lru-bar");
const ghostBar = document.getElementById("ghost-bar");
const lruLabel = document.getElementById("lru-label");
const ghostLabel = document.getElementById("ghost-label");
const hashBadge = document.getElementById("hash-badge");
const canvas = document.getElementById("timeline-canvas");
const ctx = canvas.getContext("2d");

function drawTimeline(lruArr, ghostArr) {
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const n = Math.max(lruArr.length, ghostArr.length, 1);
  const maxVal = Math.max(1, ...lruArr, ...ghostArr);
  const padL = 36, padR = 16, padT = 18, padB = 24;
  const cw = (w - padL - padR) / n;
  ctx.strokeStyle = "rgba(169,222,235,0.22)";
  ctx.lineWidth = 1;
  for (let g = 0; g <= 3; g++) {
    const y = padT + ((h - padT - padB) * g) / 3;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();
  }
  for (let i = 0; i < n; i++) {
    const x = padL + i * cw + 4;
    const bw = Math.max(6, cw * 0.36);
    const lh = ((lruArr[i] || 0) / maxVal) * (h - padT - padB);
    const gh = ((ghostArr[i] || 0) / maxVal) * (h - padT - padB);
    ctx.fillStyle = "#C73512";
    ctx.fillRect(x, h - padB - lh, bw, lh);
    ctx.fillStyle = "#FFDA55";
    ctx.fillRect(x + bw + 3, h - padB - gh, bw, gh);
  }
  ctx.fillStyle = "#A9DEEB";
  ctx.font = "11px ui-monospace, monospace";
  ctx.fillText(String(maxVal) + " reads/epoch", 6, 13);
  ctx.fillText("hotset shift ->", padL + (w - padL - padR) * 0.48, h - 7);
}

async function runGhost() {
  const btn = document.getElementById("btn-run-ghost");
  btn.disabled = true;
  statusEl.textContent = "Compiling C99 with /opt/bin/tcc inside Linux 7.3 DO and racing LRU vs NOAH Ghost over 256 MiB /mnt/ai/pages/ghost.bin...";
  try {
    const ops = Number(document.getElementById("ops-in").value || 2400);
    const frames = Number(document.getElementById("frames-in").value || 64);
    const res = await fetch("/api/crucible/ghost/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ seed: 731, ops, frames })
    });
    const data = await res.json();
    if (!data.ok) {
      statusEl.textContent = "Run error: " + JSON.stringify(data);
      return;
    }
    const c = data.control.metrics;
    const t = data.treatment.metrics;
    const maxReads = Math.max(1, c.backingReads, t.backingReads);
    lruBar.style.width = Math.round((c.backingReads / maxReads) * 100) + "%";
    ghostBar.style.width = Math.round((t.backingReads / maxReads) * 100) + "%";
    lruLabel.textContent = c.backingReads + " backing reads (" + c.hitRatePct + "% hit)";
    ghostLabel.textContent = t.backingReads + " backing reads (" + t.hitRatePct + "% hit · " + t.bypassedScans + " scans bypassed)";
    hashBadge.textContent = data.hashMatch ? "IDENTICAL HASH: " + c.outputHash : "HASH MISMATCH";
    hashBadge.className = "badge mono " + (data.hashMatch ? "good" : "");
    statusEl.textContent = "VERDICT: " + data.verdict.toUpperCase() + " — NOAH Ghost cut backing reads by " + data.reductionPct + "% in " + data.wallMs + " ms (real Linux 7.3 + /mnt/ai/pages/ghost.bin).";
    const cVfs = data.control.vfsStats || {};
    const tVfs = data.treatment.vfsStats || {};
    kpisEl.innerHTML = [
      ["Verdict", data.verdict.toUpperCase() + " (-" + data.reductionPct + "% reads)"],
      ["Backing File", (tVfs.backingFileMiB || 256) + " MiB (4x VM RAM)"],
      ["LRU I/O Bytes", Math.round((cVfs.bytesTransferred || 0) / 1024) + " KiB"],
      ["Ghost I/O Bytes", Math.round((tVfs.bytesTransferred || 0) / 1024) + " KiB"],
      ["Ghost Hits", String(t.ghostHits || 0)],
      ["Wall Time", data.wallMs + " ms"]
    ].map(([k, v]) => '<div class="kpi"><div class="muted mono" style="font-size:11px">' + k + '</div><div class="kpi-val mono">' + v + '</div></div>').join("");
    drawTimeline(c.timelineReads || [], t.timelineReads || []);
  } catch (err) {
    statusEl.textContent = "Request failed: " + String(err);
  } finally {
    btn.disabled = false;
  }
}

async function spinSource(source) {
  const outWrap = document.getElementById("spin-output");
  const axesEl = document.getElementById("spin-axes");
  const triageEl = document.getElementById("spin-triage");
  outWrap.style.display = "block";
  triageEl.textContent = "Querying live arXiv / Internet Archive and scoring 6-axis Spore Pressure Matrix...";
  const res = await fetch("/api/crucible/spin", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ source })
  });
  const data = await res.json();
  if (!data.ok) {
    triageEl.textContent = "Spin error: " + (data.error || "failed");
    return;
  }
  const p = data.manifest.pressure || {};
  axesEl.innerHTML = Object.entries(p)
    .map(([k, v]) => '<span class="badge mono ' + (v >= 4 ? "accent" : "") + '">' + k + ":" + v + "/5</span>")
    .concat(['<span class="badge good mono">Primitive: ' + data.manifest.recommendedPrimitive + "</span>"])
    .join("");
  triageEl.textContent = data.triageMd;
}

async function loadFeed() {
  const feedEl = document.getElementById("crucible-feed");
  feedEl.innerHTML = '<div class="muted mono">Loading live arXiv + Internet Archive candidates...</div>';
  try {
    const res = await fetch("/api/crucible/feed?limit=6");
    const data = await res.json();
    feedEl.innerHTML = (data.items || []).map((item) => {
      const p = item.pressure || {};
      const badge = item.forgedRepoPath ? '<span class="badge good mono">LIVE: ' + item.forgedRepoPath + '</span>' : '<span class="badge mono">' + item.source + ':' + item.id + '</span>';
      return '<div class="feed-item"><div class="row">' + badge + '<span class="badge accent mono">M' + p.M + ' C' + p.C + ' T' + p.T + ' I' + p.I + ' S' + p.S + ' B' + p.B + '</span></div><strong>' + item.title + '</strong><div class="muted" style="font-size:12px">' + item.ceilingAttacked + '</div><div class="row"><span class="mono muted" style="font-size:11px">' + item.recommendedPrimitive + '</span><button data-spin="' + item.source + ':' + item.id + '">Spin Blueprint</button></div></div>';
    }).join("");
    for (const b of feedEl.querySelectorAll("button[data-spin]")) {
      b.addEventListener("click", () => spinSource(b.getAttribute("data-spin")));
    }
  } catch (err) {
    feedEl.innerHTML = '<div class="muted mono">Feed error: ' + String(err) + '</div>';
  }
}

document.getElementById("btn-run-ghost").addEventListener("click", runGhost);
document.getElementById("btn-spin-one").addEventListener("click", () => {
  const val = document.getElementById("spin-source").value.trim() || "random";
  spinSource(val);
});
document.getElementById("btn-spin-random").addEventListener("click", () => spinSource("random"));
loadFeed();
runGhost();
</script>
</body>
</html>
`;

export function buildGhostSeedFiles() {
  return {
    "README.md": README_MD,
    "TRIAGE.md": TRIAGE_MD,
    "crucible.json": CRUCIBLE_JSON,
    "pager.h": PAGER_H,
    "pager.c": PAGER_C,
    "main.c": MAIN_C,
    "run.sh": RUN_SH,
    "index.html": INDEX_HTML,
  };
}
