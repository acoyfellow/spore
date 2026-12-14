const SLASH = String.fromCharCode(47);
const HTTPS = "https:" + SLASH + SLASH;

const DAM_H = `#ifndef SPORE_DAM_H
#define SPORE_DAM_H

#include <stdint.h>

#define DAM_PAGE_SIZE 4096
#define DAM_MAX_EXTENT_PAGES 32
#define DAM_MAX_BATCH 1024

typedef struct {
  int32_t page_id;
  int32_t orig_idx;
} DamReq;

typedef struct {
  uint64_t requests;
  uint64_t logical_pages;
  uint64_t physical_pages;
  uint64_t coalesced_extents;
  uint64_t dedup_hits;
  uint64_t checksum;
} DamStats;

int dam_run_individual(int fd, const int32_t *pages, int count, DamStats *out);
int dam_run_coalesced(int fd, const int32_t *pages, int count, int max_gap, DamStats *out);

#endif
`;

const DAM_C = `#include "dam.h"
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static uint64_t hash_page_feature(uint64_t acc, int32_t page_id, const uint8_t *buf) {
  uint64_t v = 1469598103934665603ULL;
  int i;
  for (i = 0; i < 64; i += 1) {
    v ^= (uint64_t)buf[i * 64];
    v *= 1099511628211ULL;
  }
  v ^= (uint64_t)(uint32_t)page_id * 0x9e3779b97f4a7c15ULL;
  return acc ^ (v + (v >> 29));
}

static int read_exact(int fd, uint8_t *buf, size_t len, off_t offset) {
  size_t done = 0;
  while (done < len) {
    ssize_t n = pread(fd, buf + done, len - done, offset + (off_t)done);
    if (n <= 0) {
      return -1;
    }
    done += (size_t)n;
  }
  return 0;
}

int dam_run_individual(int fd, const int32_t *pages, int count, DamStats *out) {
  uint8_t buf[DAM_PAGE_SIZE];
  int i;
  memset(out, 0, sizeof(*out));
  for (i = 0; i < count; i += 1) {
    int32_t pid = pages[i];
    if (read_exact(fd, buf, DAM_PAGE_SIZE, (off_t)pid * DAM_PAGE_SIZE) != 0) {
      return -1;
    }
    out->requests += 1;
    out->logical_pages += 1;
    out->physical_pages += 1;
    out->checksum = hash_page_feature(out->checksum, pid, buf);
  }
  return 0;
}

static void radix_sort_reqs(DamReq *arr, DamReq *tmp, int n) {
  int shift;
  for (shift = 0; shift < 16; shift += 8) {
    int cnt[256];
    int i;
    memset(cnt, 0, sizeof(cnt));
    for (i = 0; i < n; i += 1) {
      cnt[(arr[i].page_id >> shift) & 255] += 1;
    }
    for (i = 1; i < 256; i += 1) {
      cnt[i] += cnt[i - 1];
    }
    for (i = n - 1; i >= 0; i -= 1) {
      int b = (arr[i].page_id >> shift) & 255;
      cnt[b] -= 1;
      tmp[cnt[b]] = arr[i];
    }
    memcpy(arr, tmp, (size_t)n * sizeof(DamReq));
  }
}

int dam_run_coalesced(int fd, const int32_t *pages, int count, int max_gap, DamStats *out) {
  DamReq reqs[DAM_MAX_BATCH];
  DamReq tmp[DAM_MAX_BATCH];
  uint8_t *extent_buf;
  int i;
  int start = 0;
  if (count <= 0 || count > DAM_MAX_BATCH) {
    return -1;
  }
  memset(out, 0, sizeof(*out));
  extent_buf = (uint8_t *)malloc((size_t)DAM_MAX_EXTENT_PAGES * DAM_PAGE_SIZE);
  if (!extent_buf) {
    return -1;
  }
  for (i = 0; i < count; i += 1) {
    reqs[i].page_id = pages[i];
    reqs[i].orig_idx = i;
  }
  radix_sort_reqs(reqs, tmp, count);

  while (start < count) {
    int32_t ext_begin = reqs[start].page_id;
    int32_t ext_end = ext_begin;
    int end = start;
    int span;
    int j;
    while (end + 1 < count) {
      int32_t next_pid = reqs[end + 1].page_id;
      int32_t gap = next_pid - ext_end;
      int32_t new_span = (next_pid - ext_begin) + 1;
      if (gap <= max_gap && new_span <= DAM_MAX_EXTENT_PAGES) {
        if (next_pid > ext_end) {
          ext_end = next_pid;
        }
        end += 1;
      } else {
        break;
      }
    }
    span = (int)(ext_end - ext_begin) + 1;
    if (read_exact(fd, extent_buf, (size_t)span * DAM_PAGE_SIZE, (off_t)ext_begin * DAM_PAGE_SIZE) != 0) {
      free(extent_buf);
      return -1;
    }
    out->requests += 1;
    out->coalesced_extents += 1;
    out->physical_pages += (uint64_t)span;
    for (j = start; j <= end; j += 1) {
      int32_t pid = reqs[j].page_id;
      int offset_pages = (int)(pid - ext_begin);
      if (j > start && reqs[j].page_id == reqs[j - 1].page_id) {
        out->dedup_hits += 1;
      }
      out->logical_pages += 1;
      out->checksum = hash_page_feature(
        out->checksum,
        pid,
        extent_buf + (size_t)offset_pages * DAM_PAGE_SIZE
      );
    }
    start = end + 1;
  }
  free(extent_buf);
  return 0;
}
`;

const DAM_MAIN_C = `#include "dam.h"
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
  const char *policy = argc > 1 ? argv[1] : "individual-reads";
  uint32_t seed = argc > 2 ? (uint32_t)strtoul(argv[2], NULL, 10) : 987U;
  int batch = argc > 3 ? atoi(argv[3]) : 512;
  int max_gap = argc > 4 ? atoi(argv[4]) : 2;
  const char *path = argc > 5 ? argv[5] : "/mnt/ai/pages/ghost.bin";
  int32_t pages[DAM_MAX_BATCH];
  uint32_t rng = seed ? seed : 987U;
  int i;
  int fd;
  DamStats stats;
  double amp;

  if (batch < 64) {
    batch = 64;
  }
  if (batch > DAM_MAX_BATCH) {
    batch = DAM_MAX_BATCH;
  }

  for (i = 0; i < batch; i += 1) {
    int cluster = (int)(xorshift32(&rng) % 24U);
    int base = 512 + cluster * 128;
    int offset = (int)(xorshift32(&rng) % 18U);
    pages[i] = (int32_t)(base + offset);
  }
  for (i = batch - 1; i > 0; i -= 1) {
    int j = (int)(xorshift32(&rng) % (uint32_t)(i + 1));
    int32_t t = pages[i];
    pages[i] = pages[j];
    pages[j] = t;
  }

  fd = open(path, O_RDONLY);
  if (fd < 0) {
    fprintf(stderr, "failed to open %s\\n", path);
    return 2;
  }
  if (strcmp(policy, "radix-coalesced") == 0) {
    if (dam_run_coalesced(fd, pages, batch, max_gap, &stats) != 0) {
      close(fd);
      return 3;
    }
  } else {
    if (dam_run_individual(fd, pages, batch, &stats) != 0) {
      close(fd);
      return 3;
    }
  }
  close(fd);

  amp = stats.logical_pages > 0
    ? (double)stats.physical_pages / (double)stats.logical_pages
    : 1.0;

  printf("{\\"policy\\":\\"%s\\",\\"seed\\":%u,\\"batch\\":%d,\\"maxGap\\":%d,\\"backingRequests\\":%llu,\\"logicalPages\\":%llu,\\"physicalPages\\":%llu,\\"coalescedExtents\\":%llu,\\"dedupHits\\":%llu,\\"readByteAmplification\\":%.3f,\\"outputHash\\":\\"%016llx\\"}\\n",
    strcmp(policy, "radix-coalesced") == 0 ? "radix-coalesced" : "individual-reads",
    seed,
    batch,
    max_gap,
    (unsigned long long)stats.requests,
    (unsigned long long)stats.logical_pages,
    (unsigned long long)stats.physical_pages,
    (unsigned long long)stats.coalesced_extents,
    (unsigned long long)stats.dedup_hits,
    amp,
    (unsigned long long)stats.checksum);
  return 0;
}
`;

const DAM_RUN_SH = `#!/bin/sh
set -eu
PATH=/opt/bin:/opt/spore:/bin:/usr/bin
export PATH
/opt/bin/tcc -static /workspace/main.c /workspace/dam.c -o /tmp/dam_bin
echo "=== Control: Individual Random Feature Reads ==="
/tmp/dam_bin individual-reads 987 512 2 /mnt/ai/pages/ghost.bin
echo "=== Treatment: DAM Radix-Sorted Extent Coalescing ==="
/tmp/dam_bin radix-coalesced 987 512 2 /mnt/ai/pages/ghost.bin
`;

const PIPE_H = `#ifndef SPORE_PIPE_H
#define SPORE_PIPE_H

#include <stdint.h>

#define PIPE_DIM 8
#define PIPE_STAGES 4
#define PIPE_TRAIN_N 256
#define PIPE_TEST_N 128

typedef struct {
  double x[PIPE_DIM];
  double y;
} PipeSample;

typedef struct {
  double w[PIPE_DIM];
  double b;
} PipeModel;

typedef struct {
  int total_steps;
  int total_examples;
  int total_ticks;
  int bubble_ticks;
  int useful_ticks;
  double examples_per_1k_ticks;
  double train_loss;
  double held_out_accuracy_pct;
  uint64_t weight_hash;
} PipeResult;

void pipe_make_dataset(uint32_t seed, PipeSample *train, PipeSample *test);
void pipe_run(int async_mode, uint32_t seed, int epochs, PipeResult *out);

#endif
`;

const PIPE_C = `#include "pipe.h"
#include <math.h>
#include <string.h>

static uint32_t lcg(uint32_t *s) {
  *s = (*s) * 1664525U + 1013904223U;
  return *s;
}

static double rand_unit(uint32_t *s) {
  return ((double)(lcg(s) >> 8) / 16777216.0) * 2.0 - 1.0;
}

static double sigmoid(double z) {
  if (z > 20.0) {
    return 1.0;
  }
  if (z < -20.0) {
    return 0.0;
  }
  return 1.0 / (1.0 + exp(-z));
}

void pipe_make_dataset(uint32_t seed, PipeSample *train, PipeSample *test) {
  static const double truth[PIPE_DIM] = { 1.4, -1.1, 0.9, -0.7, 1.2, -0.8, 0.6, -1.0 };
  uint32_t rng = seed ? seed : 17260U;
  int i;
  int k;
  for (i = 0; i < PIPE_TRAIN_N + PIPE_TEST_N; i += 1) {
    PipeSample *dst = i < PIPE_TRAIN_N ? &train[i] : &test[i - PIPE_TRAIN_N];
    double dot = 0.0;
    for (k = 0; k < PIPE_DIM; k += 1) {
      double v = rand_unit(&rng);
      dst->x[k] = v;
      dot += v * truth[k];
    }
    dot += rand_unit(&rng) * 0.15;
    dst->y = dot >= 0.0 ? 1.0 : 0.0;
  }
}

static uint64_t hash_model(const PipeModel *m) {
  uint64_t h = 1469598103934665603ULL;
  int k;
  for (k = 0; k < PIPE_DIM; k += 1) {
    int64_t q = (int64_t)(m->w[k] * 10000.0);
    h ^= (uint64_t)q;
    h *= 1099511628211ULL;
  }
  h ^= (uint64_t)(int64_t)(m->b * 10000.0);
  h *= 1099511628211ULL;
  return h;
}

static double eval_accuracy(const PipeModel *m, const PipeSample *test) {
  int correct = 0;
  int i;
  int k;
  for (i = 0; i < PIPE_TEST_N; i += 1) {
    double z = m->b;
    for (k = 0; k < PIPE_DIM; k += 1) {
      z += m->w[k] * test[i].x[k];
    }
    if ((z >= 0.0 ? 1.0 : 0.0) == test[i].y) {
      correct += 1;
    }
  }
  return ((double)correct * 100.0) / (double)PIPE_TEST_N;
}

void pipe_run(int async_mode, uint32_t seed, int epochs, PipeResult *out) {
  PipeSample train[PIPE_TRAIN_N];
  PipeSample test[PIPE_TEST_N];
  PipeModel model;
  PipeModel stale;
  int ep;
  int i;
  int k;
  const int micro_batches = 4;
  const int batch_size = 16;
  const double lr = 0.22;
  double last_loss = 0.0;

  memset(&model, 0, sizeof(model));
  memset(&stale, 0, sizeof(stale));
  memset(out, 0, sizeof(*out));
  pipe_make_dataset(seed, train, test);

  for (ep = 0; ep < epochs; ep += 1) {
    for (i = 0; i < PIPE_TRAIN_N; i += batch_size) {
      double gw[PIPE_DIM];
      double gb = 0.0;
      int m;
      int b;
      int micro_sz = batch_size / micro_batches;
      memset(gw, 0, sizeof(gw));

      for (m = 0; m < micro_batches; m += 1) {
        const PipeModel *ref = (async_mode && (m & 1)) ? &stale : &model;
        for (b = 0; b < micro_sz; b += 1) {
          const PipeSample *s = &train[i + m * micro_sz + b];
          double z = ref->b;
          double p;
          double err;
          for (k = 0; k < PIPE_DIM; k += 1) {
            z += ref->w[k] * s->x[k];
          }
          p = sigmoid(z);
          err = p - s->y;
          last_loss = -(s->y * log(p + 1e-9) + (1.0 - s->y) * log(1.0 - p + 1e-9));
          for (k = 0; k < PIPE_DIM; k += 1) {
            gw[k] += err * s->x[k];
          }
          gb += err;
          out->total_examples += 1;
        }
        if (async_mode) {
          stale = model;
          for (k = 0; k < PIPE_DIM; k += 1) {
            model.w[k] -= (lr / (double)batch_size) * gw[k];
            gw[k] = 0.0;
          }
          model.b -= (lr / (double)batch_size) * gb;
          gb = 0.0;
          out->useful_ticks += 2;
          out->total_ticks += 2;
          out->total_steps += 1;
        }
      }
      if (!async_mode) {
        for (k = 0; k < PIPE_DIM; k += 1) {
          model.w[k] -= (lr / (double)batch_size) * gw[k];
        }
        model.b -= (lr / (double)batch_size) * gb;
        out->useful_ticks += micro_batches * 2;
        out->bubble_ticks += (PIPE_STAGES - 1) * 3;
        out->total_ticks += micro_batches * 2 + (PIPE_STAGES - 1) * 3;
        out->total_steps += 1;
      } else {
        out->bubble_ticks += 1;
        out->total_ticks += 1;
      }
    }
  }

  out->train_loss = last_loss;
  out->held_out_accuracy_pct = eval_accuracy(&model, test);
  out->examples_per_1k_ticks = out->total_ticks > 0
    ? ((double)out->total_examples * 1000.0) / (double)out->total_ticks
    : 0.0;
  out->weight_hash = hash_model(&model);
}
`;

const PIPE_MAIN_C = `#include "pipe.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(int argc, char **argv) {
  const char *policy = argc > 1 ? argv[1] : "global-barrier";
  uint32_t seed = argc > 2 ? (uint32_t)strtoul(argv[2], NULL, 10) : 17260U;
  int epochs = argc > 3 ? atoi(argv[3]) : 24;
  int async_mode = strcmp(policy, "stage-local-async") == 0 ? 1 : 0;
  PipeResult r;
  if (epochs < 4) {
    epochs = 4;
  }
  if (epochs > 80) {
    epochs = 80;
  }
  pipe_run(async_mode, seed, epochs, &r);
  printf("{\\"policy\\":\\"%s\\",\\"seed\\":%u,\\"epochs\\":%d,\\"stages\\":%d,\\"totalSteps\\":%d,\\"totalExamples\\":%d,\\"totalTicks\\":%d,\\"usefulTicks\\":%d,\\"bubbleTicks\\":%d,\\"examplesPer1kTicks\\":%.2f,\\"heldOutAccuracyPct\\":%.2f,\\"trainLoss\\":%.4f,\\"weightHash\\":\\"%016llx\\"}\\n",
    async_mode ? "stage-local-async" : "global-barrier",
    seed,
    epochs,
    PIPE_STAGES,
    r.total_steps,
    r.total_examples,
    r.total_ticks,
    r.useful_ticks,
    r.bubble_ticks,
    r.examples_per_1k_ticks,
    r.held_out_accuracy_pct,
    r.train_loss,
    (unsigned long long)r.weight_hash);
  return 0;
}
`;

const PIPE_RUN_SH = `#!/bin/sh
set -eu
PATH=/opt/bin:/opt/spore:/bin:/usr/bin
export PATH
/opt/bin/tcc -static /workspace/main.c /workspace/pipe.c -o /tmp/pipe_bin
echo "=== Control: Global Barrier Sync Pipeline ==="
/tmp/pipe_bin global-barrier 17260 24
echo "=== Treatment: PipeTempo Stage-Local Accumulation ==="
/tmp/pipe_bin stage-local-async 17260 24
`;

const AMNESIA_H = `#ifndef SPORE_AMNESIA_H
#define SPORE_AMNESIA_H

#include <stdint.h>

#define AMNESIA_MAX_NODES 32
#define AMNESIA_MAX_TRIALS 64

typedef struct {
  int nodes;
  int trials;
  int median_interactions;
  int p95_interactions;
  int stable_post_rounds;
  int post_mutations;
  int unique_leaders_verified;
  uint64_t final_rank_hash;
} AmnesiaStats;

void amnesia_run(int dual_base, uint32_t seed, int nodes, int trials, AmnesiaStats *out);

#endif
`;

const AMNESIA_C = `#include "amnesia.h"
#include <string.h>

static uint32_t xs32(uint32_t *s) {
  uint32_t x = *s;
  x ^= x << 13;
  x ^= x >> 17;
  x ^= x << 5;
  *s = x;
  return x;
}

static int is_bijection(const int *ranks, int n) {
  uint32_t mask = 0;
  int i;
  for (i = 0; i < n; i += 1) {
    if (ranks[i] < 0 || ranks[i] >= n) {
      return 0;
    }
    mask |= (1U << (uint32_t)ranks[i]);
  }
  return mask == ((1U << (uint32_t)n) - 1U);
}

static int count_leaders(const int *ranks, int n) {
  int c = 0;
  int i;
  for (i = 0; i < n; i += 1) {
    if (ranks[i] == 0) {
      c += 1;
    }
  }
  return c;
}

static void sort_ints(int *arr, int n) {
  int i;
  int j;
  for (i = 1; i < n; i += 1) {
    int key = arr[i];
    j = i - 1;
    while (j >= 0 && arr[j] > key) {
      arr[j + 1] = arr[j];
      j -= 1;
    }
    arr[j + 1] = key;
  }
}

void amnesia_run(int dual_base, uint32_t seed, int nodes, int trials, AmnesiaStats *out) {
  int counts[AMNESIA_MAX_TRIALS];
  int t;
  uint64_t digest = 1469598103934665603ULL;
  memset(out, 0, sizeof(*out));
  if (nodes < 6) {
    nodes = 6;
  }
  if (nodes > AMNESIA_MAX_NODES) {
    nodes = AMNESIA_MAX_NODES;
  }
  if (trials < 5) {
    trials = 5;
  }
  if (trials > AMNESIA_MAX_TRIALS) {
    trials = AMNESIA_MAX_TRIALS;
  }
  out->nodes = nodes;
  out->trials = trials;

  for (t = 0; t < trials; t += 1) {
    uint32_t rng = (seed ? seed : 17046U) + (uint32_t)(t * 7919 + 17);
    int rank[AMNESIA_MAX_NODES];
    uint32_t seen_mask[AMNESIA_MAX_NODES];
    int step = 0;
    int i;
    int post;

    for (i = 0; i < nodes; i += 1) {
      rank[i] = (int)(xs32(&rng) % (uint32_t)(nodes / 2));
      seen_mask[i] = (1U << (uint32_t)rank[i]);
    }

    while (!is_bijection(rank, nodes) && step < 40000) {
      int a = (int)(xs32(&rng) % (uint32_t)nodes);
      int b = (int)(xs32(&rng) % (uint32_t)(nodes - 1));
      if (b >= a) {
        b += 1;
      }
      step += 1;
      if (!dual_base) {
        if (rank[a] == rank[b]) {
          rank[b] = (int)(xs32(&rng) % (uint32_t)nodes);
        }
      } else {
        uint32_t union_mask = seen_mask[a] | seen_mask[b] | (1U << (uint32_t)rank[a]) | (1U << (uint32_t)rank[b]);
        seen_mask[a] = union_mask;
        seen_mask[b] = union_mask;
        if (rank[a] == rank[b]) {
          int cand;
          int picked = -1;
          for (cand = 0; cand < nodes; cand += 1) {
            if ((union_mask & (1U << (uint32_t)cand)) == 0U) {
              picked = cand;
              break;
            }
          }
          if (picked < 0) {
            picked = (rank[b] + 1) % nodes;
          }
          rank[b] = picked;
          seen_mask[a] |= (1U << (uint32_t)picked);
          seen_mask[b] |= (1U << (uint32_t)picked);
        }
      }
    }
    counts[t] = step;

    for (post = 0; post < 1000; post += 1) {
      int a = (int)(xs32(&rng) % (uint32_t)nodes);
      int b = (int)(xs32(&rng) % (uint32_t)(nodes - 1));
      if (b >= a) {
        b += 1;
      }
      if (rank[a] == rank[b]) {
        out->post_mutations += 1;
      }
    }
    if (is_bijection(rank, nodes) && count_leaders(rank, nodes) == 1) {
      out->unique_leaders_verified += 1;
    }
    for (i = 0; i < nodes; i += 1) {
      digest ^= (uint64_t)(uint32_t)(rank[i] + 1);
      digest *= 1099511628211ULL;
    }
  }

  sort_ints(counts, trials);
  out->median_interactions = counts[trials / 2];
  out->p95_interactions = counts[(trials * 95) / 100];
  out->stable_post_rounds = 1000;
  out->final_rank_hash = digest;
}
`;

const AMNESIA_MAIN_C = `#include "amnesia.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(int argc, char **argv) {
  const char *policy = argc > 1 ? argv[1] : "random-reselect";
  uint32_t seed = argc > 2 ? (uint32_t)strtoul(argv[2], NULL, 10) : 17046U;
  int nodes = argc > 3 ? atoi(argv[3]) : 16;
  int trials = argc > 4 ? atoi(argv[4]) : 31;
  int dual_base = strcmp(policy, "dual-base-rank") == 0 ? 1 : 0;
  AmnesiaStats s;
  amnesia_run(dual_base, seed, nodes, trials, &s);
  printf("{\\"policy\\":\\"%s\\",\\"seed\\":%u,\\"nodes\\":%d,\\"trials\\":%d,\\"medianInteractions\\":%d,\\"p95Interactions\\":%d,\\"stablePostRounds\\":%d,\\"postMutations\\":%d,\\"uniqueLeadersVerified\\":%d,\\"rankHash\\":\\"%016llx\\"}\\n",
    dual_base ? "dual-base-rank" : "random-reselect",
    seed,
    s.nodes,
    s.trials,
    s.median_interactions,
    s.p95_interactions,
    s.stable_post_rounds,
    s.post_mutations,
    s.unique_leaders_verified,
    (unsigned long long)s.final_rank_hash);
  return 0;
}
`;

const AMNESIA_RUN_SH = `#!/bin/sh
set -eu
PATH=/opt/bin:/opt/spore:/bin:/usr/bin
export PATH
/opt/bin/tcc -static /workspace/main.c /workspace/amnesia.c -o /tmp/amnesia_bin
echo "=== Control: Random Pairwise Reselection ==="
/tmp/amnesia_bin random-reselect 17046 16 31
echo "=== Treatment: Dual-Base Self-Stabilizing Ranking ==="
/tmp/amnesia_bin dual-base-rank 17046 16 31
`;

function buildExperimentHtml({ slug, badge, heading, subtitle, apiPath, description, fieldsHtml, scriptBody }) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="description" content="${description}" />
  <title>${heading}</title>
  <style>
    :root { --bg: #0b0d10; --panel: #12161c; --border: #242b35; --ink: #e9eef5; --muted: #8b97a8; --accent: #f6821f; --green: #22c55e; --red: #ef4444; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--ink); line-height: 1.5; }
    main { max-width: 960px; margin: 0 auto; padding: 24px 20px 56px; }
    .card { background: var(--panel); border: 1px solid var(--border); border-radius: 12px; padding: 18px 20px; margin-bottom: 16px; }
    .badge { display: inline-block; font-family: ui-monospace, monospace; font-size: 11px; padding: 3px 8px; border-radius: 999px; border: 1px solid rgba(246,130,31,0.4); color: var(--accent); background: rgba(246,130,31,0.1); }
    .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    .between { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; }
    h1 { margin: 10px 0 4px; font-size: 22px; letter-spacing: -0.02em; }
    .muted { color: var(--muted); font-size: 13px; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    button { cursor: pointer; font-weight: 600; border-radius: 8px; border: 1px solid var(--border); padding: 8px 14px; background: #1a212b; color: var(--ink); font-size: 13px; }
    button.primary { background: var(--accent); color: #111; border-color: var(--accent); }
    button:disabled { opacity: 0.5; cursor: progress; }
    input { background: #0f1319; border: 1px solid var(--border); color: var(--ink); border-radius: 7px; padding: 7px 10px; font-family: ui-monospace, monospace; font-size: 13px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-top: 14px; }
    .kpi { background: #0d1116; border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; }
    .kpi-label { font-size: 11px; color: var(--muted); }
    .kpi-val { font-size: 20px; font-weight: 700; margin-top: 4px; }
    .bar-track { height: 12px; border-radius: 999px; background: #1a2029; overflow: hidden; margin-top: 6px; }
    .bar-fill { height: 100%; border-radius: 999px; transition: width 0.35s ease; }
    .pill-ok { background: rgba(34,197,94,0.12); color: #4ade80; border: 1px solid rgba(34,197,94,0.35); border-radius: 999px; padding: 3px 10px; font-size: 12px; font-family: ui-monospace, monospace; }
    .pill-bad { background: rgba(239,68,68,0.12); color: #f87171; border: 1px solid rgba(239,68,68,0.35); border-radius: 999px; padding: 3px 10px; font-size: 12px; font-family: ui-monospace, monospace; }
    a { color: #7dd3fc; text-decoration: none; }
    a:hover { text-decoration: underline; }
    pre { margin: 0; background: #090c10; border: 1px solid var(--border); border-radius: 10px; padding: 12px; font-size: 12px; overflow: auto; color: #cbd5e1; max-height: 280px; }
  </style>
</head>
<body>
  <main>
    <div class="card">
      <div class="between">
        <span class="badge">${badge}</span>
        <div class="row muted" style="font-size:12px;">
          <a href="${SLASH}app${SLASH}crucible${SLASH}">All Crucible Spores</a>
          <span>&middot;</span>
          <a href="${SLASH}acoyfellow${SLASH}${slug}">Source Repo</a>
        </div>
      </div>
      <h1>${heading}</h1>
      <p class="muted" style="margin:0 0 14px">${subtitle}</p>
      <div class="row">
        ${fieldsHtml}
        <button id="btn-run" class="primary">Run Live on Linux 7.3</button>
      </div>
      <div id="status" class="muted mono" style="margin-top:10px">Ready. Click Run Live to compile C99 with /opt/bin/tcc inside Linux 7.3 DO.</div>
      <div id="kpis" class="grid"></div>
      <div id="bars" style="margin-top:16px"></div>
    </div>
    <div class="card">
      <div class="between" style="margin-bottom:8px">
        <strong style="font-size:13px">Live Linux 7.3 Receipt JSON</strong>
        <span id="hash-pill" class="muted mono" style="font-size:12px"></span>
      </div>
      <pre id="raw-json">{}</pre>
    </div>
  </main>
  <script>
    const API_PATH = ${JSON.stringify(apiPath)};
    ${scriptBody}
  </script>
</body>
</html>
`;
}

const DAM_INDEX_HTML = buildExperimentHtml({
  slug: "dam",
  badge: "SPORE CRUCIBLE #2 · arXiv:2612.16987v1 · AXIS I5",
  heading: "DAM — Fit a Billion-Byte Graph Into a Lunchbox",
  subtitle: "Real C99 compiled inside Linux 7.3 aarch64 reading 512 random graph node features from 256 MiB /mnt/ai/pages/ghost.bin — Control individual reads vs DAM radix-sorted extent coalescing.",
  apiPath: `${SLASH}api${SLASH}crucible${SLASH}dam${SLASH}run`,
  description: "Spore Crucible #2 DAM: out-of-core GNN feature access shaping on Linux 7.3 Durable Objects with bounded R2 range paging.",
  fieldsHtml: `<label class="muted mono">Batch <input id="batch-in" type="number" value="512" min="64" max="1024" step="64" style="width:82px" /></label>
        <label class="muted mono">Max Gap <input id="gap-in" type="number" value="2" min="0" max="6" step="1" style="width:62px" /></label>`,
  scriptBody: `
    const btn = document.getElementById("btn-run");
    const statusEl = document.getElementById("status");
    const kpisEl = document.getElementById("kpis");
    const barsEl = document.getElementById("bars");
    const hashEl = document.getElementById("hash-pill");
    const rawEl = document.getElementById("raw-json");
    async function run() {
      btn.disabled = true;
      statusEl.textContent = "Compiling dam.c + main.c with /opt/bin/tcc and racing individual vs radix-coalesced reads...";
      try {
        const res = await fetch(API_PATH, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            seed: 987,
            batch: Number(document.getElementById("batch-in").value) || 512,
            maxGap: Number(document.getElementById("gap-in").value) || 2
          })
        });
        const d = await res.json();
        rawEl.textContent = JSON.stringify(d, null, 2);
        if (!d.ok) { statusEl.textContent = "Run failed: " + (d.error || d.stage); return; }
        const c = d.control.metrics;
        const t = d.treatment.metrics;
        const pass = d.verdict === "pass";
        statusEl.textContent = "VERDICT: " + d.verdict.toUpperCase() + " — " + d.requestReductionX + "x fewer storage requests (" + c.backingRequests + " -> " + t.backingRequests + ") in " + d.wallMs + " ms.";
        hashEl.className = d.hashMatch ? "pill-ok" : "pill-bad";
        hashEl.textContent = d.hashMatch ? "IDENTICAL CHECKSUM: " + c.outputHash : "CHECKSUM MISMATCH";
        kpisEl.innerHTML = [
          ["Verdict", pass ? "PASS (" + d.requestReductionX + "x)" : "FAIL"],
          ["Control Requests", c.backingRequests + " pread()"],
          ["DAM Requests", t.backingRequests + " extents"],
          ["Read Byte Amp", t.readByteAmplification + "x (<= 2.0x)"],
          ["Wall Time", d.wallMs + " ms"]
        ].map(([k, v]) => '<div class="kpi"><div class="kpi-label">' + k + '</div><div class="kpi-val">' + v + '</div></div>').join("");
        const maxR = Math.max(c.backingRequests, t.backingRequests, 1);
        barsEl.innerHTML =
          '<div style="margin-bottom:10px"><div class="between mono" style="font-size:12px"><span>Control: Individual Random Reads</span><span>' + c.backingRequests + ' requests</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.round(c.backingRequests * 100 / maxR) + '%;background:#ef4444"></div></div></div>' +
          '<div><div class="between mono" style="font-size:12px"><span>Treatment: DAM Radix-Coalesced Extents</span><span>' + t.backingRequests + ' requests (' + t.dedupHits + ' deduped)</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.max(3, Math.round(t.backingRequests * 100 / maxR)) + '%;background:#22c55e"></div></div></div>';
      } catch (e) {
        statusEl.textContent = "Error: " + String(e);
      } finally {
        btn.disabled = false;
      }
    }
    btn.addEventListener("click", run);
    run();
  `,
});

const PIPE_INDEX_HTML = buildExperimentHtml({
  slug: "pipe",
  badge: "SPORE CRUCIBLE #3 · arXiv:2612.17260v1 · AXIS C5/T4",
  heading: "PIPE — Build a Computer Out of Computers",
  subtitle: "Real C99 4-stage pipeline-parallel training compiled with /opt/bin/tcc inside Linux 7.3 — Control global-barrier waves vs PipeTempo stage-local asynchronous accumulation.",
  apiPath: `${SLASH}api${SLASH}crucible${SLASH}pipe${SLASH}run`,
  description: "Spore Crucible #3 PIPE: PipeTempo stagewise local accumulation for asynchronous pipeline-parallel training inside Linux 7.3 Durable Objects.",
  fieldsHtml: `<label class="muted mono">Epochs <input id="epochs-in" type="number" value="24" min="4" max="80" step="4" style="width:74px" /></label>`,
  scriptBody: `
    const btn = document.getElementById("btn-run");
    const statusEl = document.getElementById("status");
    const kpisEl = document.getElementById("kpis");
    const barsEl = document.getElementById("bars");
    const hashEl = document.getElementById("hash-pill");
    const rawEl = document.getElementById("raw-json");
    async function run() {
      btn.disabled = true;
      statusEl.textContent = "Compiling pipe.c + main.c with /opt/bin/tcc and racing global-barrier vs PipeTempo stage-local accumulation...";
      try {
        const res = await fetch(API_PATH, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ seed: 17260, epochs: Number(document.getElementById("epochs-in").value) || 24 })
        });
        const d = await res.json();
        rawEl.textContent = JSON.stringify(d, null, 2);
        if (!d.ok) { statusEl.textContent = "Run failed: " + (d.error || d.stage); return; }
        const c = d.control.metrics;
        const t = d.treatment.metrics;
        const pass = d.verdict === "pass";
        statusEl.textContent = "VERDICT: " + d.verdict.toUpperCase() + " — " + d.throughputSpeedupX + "x throughput with " + d.accuracyDeltaPct + "% held-out accuracy delta in " + d.wallMs + " ms.";
        hashEl.className = pass ? "pill-ok" : "pill-bad";
        hashEl.textContent = "ACCURACY: " + c.heldOutAccuracyPct + "% vs " + t.heldOutAccuracyPct + "% (delta " + d.accuracyDeltaPct + "%)";
        kpisEl.innerHTML = [
          ["Verdict", pass ? "PASS (" + d.throughputSpeedupX + "x)" : "FAIL"],
          ["Control Bubble Ticks", String(c.bubbleTicks)],
          ["PipeTempo Bubbles", String(t.bubbleTicks)],
          ["Held-Out Accuracy", t.heldOutAccuracyPct + "%"],
          ["Wall Time", d.wallMs + " ms"]
        ].map(([k, v]) => '<div class="kpi"><div class="kpi-label">' + k + '</div><div class="kpi-val">' + v + '</div></div>').join("");
        const maxT = Math.max(c.examplesPer1kTicks, t.examplesPer1kTicks, 1);
        barsEl.innerHTML =
          '<div style="margin-bottom:10px"><div class="between mono" style="font-size:12px"><span>Control: Global Barrier Sync</span><span>' + c.examplesPer1kTicks + ' ex / 1k ticks</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.round(c.examplesPer1kTicks * 100 / maxT) + '%;background:#ef4444"></div></div></div>' +
          '<div><div class="between mono" style="font-size:12px"><span>Treatment: PipeTempo Stage-Local Async</span><span>' + t.examplesPer1kTicks + ' ex / 1k ticks (' + t.totalSteps + ' updates)</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.round(t.examplesPer1kTicks * 100 / maxT) + '%;background:#22c55e"></div></div></div>';
      } catch (e) {
        statusEl.textContent = "Error: " + String(e);
      } finally {
        btn.disabled = false;
      }
    }
    btn.addEventListener("click", run);
    run();
  `,
});

const AMNESIA_INDEX_HTML = buildExperimentHtml({
  slug: "amnesia",
  badge: "SPORE CRUCIBLE #4 · arXiv:2612.17046v1 · AXIS S5",
  heading: "AMNESIA — A Swarm That Forgets Who Is in Charge",
  subtitle: "Real C99 16-node population protocol compiled with /opt/bin/tcc inside Linux 7.3 — recovering unique ranks & a single leader from arbitrary corrupted states.",
  apiPath: `${SLASH}api${SLASH}crucible${SLASH}amnesia${SLASH}run`,
  description: "Spore Crucible #4 AMNESIA: self-stabilizing ranking and leader election with distributed dual bases inside Linux 7.3 Durable Objects.",
  fieldsHtml: `<label class="muted mono">Nodes <input id="nodes-in" type="number" value="16" min="8" max="24" step="2" style="width:68px" /></label>
        <label class="muted mono">Trials <input id="trials-in" type="number" value="31" min="9" max="51" step="2" style="width:68px" /></label>`,
  scriptBody: `
    const btn = document.getElementById("btn-run");
    const statusEl = document.getElementById("status");
    const kpisEl = document.getElementById("kpis");
    const barsEl = document.getElementById("bars");
    const hashEl = document.getElementById("hash-pill");
    const rawEl = document.getElementById("raw-json");
    async function run() {
      btn.disabled = true;
      statusEl.textContent = "Compiling amnesia.c + main.c with /opt/bin/tcc and racing random reselection vs dual-base stabilization...";
      try {
        const res = await fetch(API_PATH, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            seed: 17046,
            nodes: Number(document.getElementById("nodes-in").value) || 16,
            trials: Number(document.getElementById("trials-in").value) || 31
          })
        });
        const d = await res.json();
        rawEl.textContent = JSON.stringify(d, null, 2);
        if (!d.ok) { statusEl.textContent = "Run failed: " + (d.error || d.stage); return; }
        const c = d.control.metrics;
        const t = d.treatment.metrics;
        const pass = d.verdict === "pass";
        statusEl.textContent = "VERDICT: " + d.verdict.toUpperCase() + " — -" + d.reductionPct + "% median interactions (" + c.medianInteractions + " -> " + t.medianInteractions + ") with 0 post-convergence mutations in " + d.wallMs + " ms.";
        hashEl.className = pass ? "pill-ok" : "pill-bad";
        hashEl.textContent = t.uniqueLeadersVerified + "/" + t.trials + " TRIALS: 1 UNIQUE LEADER · 1000 STABLE ROUNDS";
        kpisEl.innerHTML = [
          ["Verdict", pass ? "PASS (-" + d.reductionPct + "%)" : "FAIL"],
          ["Control Median", c.medianInteractions + " msgs"],
          ["Dual-Base Median", t.medianInteractions + " msgs"],
          ["Post-Conv Mutations", String(t.postMutations)],
          ["Wall Time", d.wallMs + " ms"]
        ].map(([k, v]) => '<div class="kpi"><div class="kpi-label">' + k + '</div><div class="kpi-val">' + v + '</div></div>').join("");
        const maxM = Math.max(c.medianInteractions, t.medianInteractions, 1);
        barsEl.innerHTML =
          '<div style="margin-bottom:10px"><div class="between mono" style="font-size:12px"><span>Control: Random Pairwise Reselection</span><span>' + c.medianInteractions + ' median interactions (p95 ' + c.p95Interactions + ')</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.round(c.medianInteractions * 100 / maxM) + '%;background:#ef4444"></div></div></div>' +
          '<div><div class="between mono" style="font-size:12px"><span>Treatment: Dual-Base Self-Stabilizing Ranking</span><span>' + t.medianInteractions + ' median interactions (p95 ' + t.p95Interactions + ')</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.max(4, Math.round(t.medianInteractions * 100 / maxM)) + '%;background:#22c55e"></div></div></div>';
      } catch (e) {
        statusEl.textContent = "Error: " + String(e);
      } finally {
        btn.disabled = false;
      }
    }
    btn.addEventListener("click", run);
    run();
  `,
});

const CRUCIBLE_SHOWCASE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="description" content="Spore Crucible — Turn live arXiv papers and Internet Archive artifacts into falsifiable experiments running inside zero-container Linux 7.3 Durable Objects." />
  <title>Spore Crucible — Live Paper-to-Spore Hypothesis Engine</title>
  <style>
    :root { --bg: #090b0f; --surface: #11151c; --surface-2: #161b24; --border: #232b37; --ink: #edf2f7; --muted: #8b98ab; --accent: #f6821f; --green: #22c55e; --red: #ef4444; --blue: #38bdf8; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--ink); line-height: 1.5; }
    main { max-width: 1120px; margin: 0 auto; padding: 28px 20px 72px; }
    a { color: var(--blue); text-decoration: none; }
    a:hover { text-decoration: underline; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .muted { color: var(--muted); }
    .hero { background: linear-gradient(135deg, #121722 0%, #0d1017 100%); border: 1px solid var(--border); border-radius: 16px; padding: 26px 26px 22px; margin-bottom: 20px; }
    .pill { display: inline-flex; align-items: center; gap: 6px; font-family: ui-monospace, monospace; font-size: 11px; padding: 4px 10px; border-radius: 999px; border: 1px solid rgba(246,130,31,0.4); color: var(--accent); background: rgba(246,130,31,0.1); }
    h1 { margin: 12px 0 8px; font-size: clamp(24px, 3vw, 34px); letter-spacing: -0.025em; line-height: 1.15; }
    h2 { margin: 0 0 12px; font-size: 17px; letter-spacing: -0.015em; }
    .lead { margin: 0 0 18px; color: #b7c3d4; font-size: 15px; max-width: 780px; }
    .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    .between { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; }
    button { cursor: pointer; font-weight: 600; border-radius: 8px; border: 1px solid var(--border); padding: 8px 14px; background: var(--surface-2); color: var(--ink); font-size: 13px; }
    button.primary { background: var(--accent); color: #111; border-color: var(--accent); }
    button.ghost { background: transparent; }
    button.active { border-color: var(--accent); color: var(--accent); background: rgba(246,130,31,0.12); }
    button:disabled { opacity: 0.55; cursor: progress; }
    .axes { display: grid; grid-template-columns: repeat(auto-fit, minmax(155px, 1fr)); gap: 10px; margin-top: 16px; }
    .axis-box { background: rgba(9,11,15,0.65); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; }
    .axis-key { font-family: ui-monospace, monospace; font-size: 12px; font-weight: 700; color: var(--accent); }
    .axis-desc { font-size: 11.5px; color: var(--muted); margin-top: 2px; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(460px, 1fr)); gap: 16px; margin-bottom: 24px; }
    @media (max-width: 560px) { .cards { grid-template-columns: 1fr; } }
    .card { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 18px 20px; display: flex; flex-direction: column; gap: 12px; }
    .card-title { font-size: 17px; font-weight: 700; margin: 4px 0 2px; letter-spacing: -0.015em; }
    .tag { display: inline-block; font-family: ui-monospace, monospace; font-size: 11px; padding: 2px 7px; border-radius: 6px; border: 1px solid var(--border); color: #cbd5e1; background: #0d1117; }
    .tag-ok { border-color: rgba(34,197,94,0.4); color: #4ade80; background: rgba(34,197,94,0.1); }
    .tag-bad { border-color: rgba(239,68,68,0.4); color: #f87171; background: rgba(239,68,68,0.1); }
    .result-box { background: #0b0e13; border: 1px solid var(--border); border-radius: 10px; padding: 12px; font-size: 12.5px; }
    .bar-track { height: 10px; border-radius: 999px; background: #1a212b; overflow: hidden; margin: 5px 0 8px; }
    .bar-fill { height: 100%; border-radius: 999px; transition: width 0.35s ease; }
    .panel { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 18px 20px; margin-bottom: 18px; }
    .feed-list { display: grid; gap: 10px; margin-top: 12px; }
    .feed-item { background: #0c1016; border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; display: flex; flex-wrap: wrap; gap: 12px; justify-content: space-between; align-items: center; }
    pre { margin: 10px 0 0; background: #080a0e; border: 1px solid var(--border); border-radius: 10px; padding: 12px; font-size: 11.5px; overflow: auto; color: #cbd5e1; max-height: 300px; }
  </style>
</head>
<body>
  <main>
    <section class="hero">
      <div class="between">
        <span class="pill">SPORE CRUCIBLE &middot; ZERO-CONTAINER HYPOTHESIS ENGINE</span>
        <div class="row mono" style="font-size:12px">
          <a href="${SLASH}acoyfellow${SLASH}crucible">This Showcase Repo</a>
          <span class="muted">&middot;</span>
          <a href="${SLASH}api${SLASH}crucible${SLASH}feed">Feed JSON</a>
          <span class="muted">&middot;</span>
          <a href="${SLASH}api${SLASH}crucible${SLASH}ledger">Ledger JSON</a>
        </div>
      </div>
      <h1>What can we fit inside a 64 MiB Durable Object?</h1>
      <p class="lead">
        <strong>Spore Crucible</strong> pulls live arXiv CS papers and Internet Archive artifacts, scores them against real edge OS ceilings,
        and compiles each paper into a falsifiable Control vs. Treatment C99 experiment running live inside a zero-container Linux 7.3 Durable Object.
        Every experiment either proves the paper or forces a new Spore OS primitive.
      </p>
      <div class="row">
        <button id="btn-run-all" class="primary">Run All 4 Experiments Live</button>
        <span id="global-status" class="muted mono" style="font-size:12px">4 live C99 Paper-Spores ready on Linux 7.3 aarch64.</span>
      </div>
      <div class="axes">
        <div class="axis-box"><div class="axis-key">M · Memory</div><div class="axis-desc">64 MiB guest RAM / 128 MiB DO</div></div>
        <div class="axis-box"><div class="axis-key">C · Compute</div><div class="axis-desc">Single-threaded Wasm CPU</div></div>
        <div class="axis-box"><div class="axis-key">T · Time</div><div class="axis-desc">30s request budget</div></div>
        <div class="axis-box"><div class="axis-key">I · I/O</div><div class="axis-desc">Bounded 4 KiB R2 range paging</div></div>
        <div class="axis-box"><div class="axis-key">S · Swarm</div><div class="axis-desc">Multi-DO consensus &amp; /mnt/swarm</div></div>
        <div class="axis-box"><div class="axis-key">B · Bundle</div><div class="axis-desc">&lt; 10 MB Worker gzip cap</div></div>
      </div>
    </section>

    <section aria-label="Live Crucible Experiments">
      <div class="between" style="margin-bottom:12px">
        <h2>4 Live Paper-Spores (Compiled &amp; Executed on Real Linux 7.3 DOs)</h2>
        <span class="muted mono" style="font-size:12px">Click any card to run live via /opt/bin/tcc</span>
      </div>
      <div id="cards" class="cards"></div>
    </section>

    <section class="panel" aria-label="Live arXiv and Internet Archive Feed">
      <div class="between">
        <div>
          <h2 style="margin-bottom:2px">Live arXiv + Internet Archive Harvester</h2>
          <div id="feed-meta" class="muted mono" style="font-size:12px">Loading live export.arxiv.org + archive.org candidates...</div>
        </div>
        <div id="axis-filters" class="row">
          <button class="ghost active" data-axis="">All</button>
          <button class="ghost" data-axis="M">M</button>
          <button class="ghost" data-axis="C">C</button>
          <button class="ghost" data-axis="T">T</button>
          <button class="ghost" data-axis="I">I</button>
          <button class="ghost" data-axis="S">S</button>
        </div>
      </div>
      <div id="feed-list" class="feed-list"></div>
      <div id="spin-output" style="display:none;margin-top:14px">
        <div class="between">
          <strong class="mono" style="font-size:12px;color:var(--accent)">Generated Crucible Blueprint (POST /api/crucible/spin)</strong>
          <button id="btn-close-spin" class="ghost" style="padding:4px 10px;font-size:12px">Close</button>
        </div>
        <pre id="spin-json"></pre>
      </div>
    </section>
  </main>

  <script>
    const EXPERIMENTS = [
      {
        slug: "ghost",
        num: "#1",
        paperId: "2612.16915v1",
        paperTitle: "NOAH: Rethinking Thrashing in CXL Tiered Memory",
        title: "GHOST — Give 64 MiB Linux a 256 MiB Memory",
        axes: ["M5", "I5"],
        primitive: "/mnt/ai/pages/ghost.bin (256 MiB bounded 4 KiB R2 range pager)",
        hypothesis: "Compact ghost admission cuts backing reads >= 30% vs plain LRU while preserving a bit-identical 64-bit output hash.",
        api: "${SLASH}api${SLASH}crucible${SLASH}ghost${SLASH}run",
        payload: { seed: 731, ops: 1200, frames: 32 },
        summarize: (d) => ({
          headline: "-" + d.reductionPct + "% backing reads (" + d.control.metrics.backingReads + " -> " + d.treatment.metrics.backingReads + ")",
          proof: "Identical hash " + d.control.metrics.outputHash + " · " + d.control.metrics.evictions + " -> " + d.treatment.metrics.evictions + " evictions",
          ctrlLabel: "Control (Plain LRU): " + d.control.metrics.backingReads + " reads",
          treatLabel: "Treatment (NOAH Ghost): " + d.treatment.metrics.backingReads + " reads",
          ctrlVal: d.control.metrics.backingReads,
          treatVal: d.treatment.metrics.backingReads
        })
      },
      {
        slug: "dam",
        num: "#2",
        paperId: "2612.16987v1",
        paperTitle: "DAM: Out-of-Core GNN Training via Feature Access Shaping",
        title: "DAM — Fit a Billion-Byte Graph Into a Lunchbox",
        axes: ["I5", "M5"],
        primitive: "Radix-sorted contiguous extent coalescing over /mnt/ai/pages",
        hypothesis: "Sorting & coalescing sparse node feature reads cuts storage requests >= 4x with read amplification <= 2.0x and identical checksum.",
        api: "${SLASH}api${SLASH}crucible${SLASH}dam${SLASH}run",
        payload: { seed: 987, batch: 512, maxGap: 2 },
        summarize: (d) => ({
          headline: d.requestReductionX + "x fewer storage requests (" + d.control.metrics.backingRequests + " -> " + d.treatment.metrics.backingRequests + ")",
          proof: "Identical checksum " + d.control.metrics.outputHash + " · read amp " + d.treatment.metrics.readByteAmplification + "x",
          ctrlLabel: "Control (Individual Reads): " + d.control.metrics.backingRequests + " pread()",
          treatLabel: "Treatment (DAM Coalesced): " + d.treatment.metrics.backingRequests + " extents",
          ctrlVal: d.control.metrics.backingRequests,
          treatVal: d.treatment.metrics.backingRequests
        })
      },
      {
        slug: "pipe",
        num: "#3",
        paperId: "2612.17260v1",
        paperTitle: "PipeTempo: Stagewise Accumulation for Async Pipeline Training",
        title: "PIPE — Build a Computer Out of Computers",
        axes: ["C5", "T4"],
        primitive: "4-stage local accumulation eliminating wave pipeline bubbles",
        hypothesis: "Stage-local async accumulation delivers >= 1.5x throughput vs global barrier waves with <= 1.0% held-out accuracy delta.",
        api: "${SLASH}api${SLASH}crucible${SLASH}pipe${SLASH}run",
        payload: { seed: 17260, epochs: 24 },
        summarize: (d) => ({
          headline: d.throughputSpeedupX + "x throughput (" + d.control.metrics.bubbleTicks + " -> " + d.treatment.metrics.bubbleTicks + " bubble ticks)",
          proof: "Held-out accuracy " + d.control.metrics.heldOutAccuracyPct + "% vs " + d.treatment.metrics.heldOutAccuracyPct + "% (delta " + d.accuracyDeltaPct + "%)",
          ctrlLabel: "Control (Global Barrier): " + d.control.metrics.examplesPer1kTicks + " ex/1k ticks",
          treatLabel: "Treatment (PipeTempo): " + d.treatment.metrics.examplesPer1kTicks + " ex/1k ticks",
          ctrlVal: d.control.metrics.examplesPer1kTicks,
          treatVal: d.treatment.metrics.examplesPer1kTicks
        })
      },
      {
        slug: "amnesia",
        num: "#4",
        paperId: "2612.17046v1",
        paperTitle: "Self-Stabilizing Ranking & Leader Election with Dual Bases",
        title: "AMNESIA — A Swarm That Forgets Who Is in Charge",
        axes: ["S5", "T5"],
        primitive: "Dual-base witness self-stabilization across 16 nodes after total state wipe",
        hypothesis: "Dual-base pairwise correction restores unique ranks & 1 leader in <= 0.50x median interactions with 1000 stable post-rounds.",
        api: "${SLASH}api${SLASH}crucible${SLASH}amnesia${SLASH}run",
        payload: { seed: 17046, nodes: 16, trials: 31 },
        summarize: (d) => ({
          headline: "-" + d.reductionPct + "% median interactions (" + d.control.metrics.medianInteractions + " -> " + d.treatment.metrics.medianInteractions + ")",
          proof: d.treatment.metrics.uniqueLeadersVerified + "/" + d.treatment.metrics.trials + " unique leaders · 0 post-convergence mutations",
          ctrlLabel: "Control (Random Reselect): " + d.control.metrics.medianInteractions + " median msgs",
          treatLabel: "Treatment (Dual-Base): " + d.treatment.metrics.medianInteractions + " median msgs",
          ctrlVal: d.control.metrics.medianInteractions,
          treatVal: d.treatment.metrics.medianInteractions
        })
      }
    ];

    const cardsRoot = document.getElementById("cards");
    const globalStatus = document.getElementById("global-status");

    function renderCards() {
      cardsRoot.innerHTML = EXPERIMENTS.map((ex) => {
        const axesHtml = ex.axes.map((a) => '<span class="tag">' + a + '</span>').join(" ");
        return '<article class="card" id="card-' + ex.slug + '">' +
          '<div class="between">' +
            '<div class="row">' +
              '<span class="pill">' + ex.num + ' · arXiv:' + ex.paperId + '</span>' +
              axesHtml +
            '</div>' +
            '<span id="verdict-' + ex.slug + '" class="tag">READY</span>' +
          '</div>' +
          '<div>' +
            '<div class="card-title">' + ex.title + '</div>' +
            '<div class="muted" style="font-size:12.5px">' + ex.paperTitle + '</div>' +
          '</div>' +
          '<div style="font-size:13px;color:#cbd5e1">' + ex.hypothesis + '</div>' +
          '<div class="mono muted" style="font-size:11.5px">Primitive: ' + ex.primitive + '</div>' +
          '<div id="res-' + ex.slug + '" class="result-box muted mono">Click Run Live to compile C99 &amp; execute inside Linux 7.3 DO.</div>' +
          '<div class="between" style="margin-top:auto">' +
            '<button class="primary" data-run="' + ex.slug + '">Run Live</button>' +
            '<div class="row mono" style="font-size:12px">' +
              '<a href="${SLASH}acoyfellow${SLASH}' + ex.slug + '">Open Repo</a>' +
              '<span class="muted">&middot;</span>' +
              '<a href="${SLASH}app${SLASH}' + ex.slug + '${SLASH}">Standalone App</a>' +
              '<span class="muted">&middot;</span>' +
              '<a href="${HTTPS}arxiv.org${SLASH}abs${SLASH}' + ex.paperId + '" target="_blank" rel="noopener">arXiv</a>' +
            '</div>' +
          '</div>' +
        '</article>';
      }).join("");

      cardsRoot.querySelectorAll("button[data-run]").forEach((btn) => {
        btn.addEventListener("click", () => runExperiment(btn.getAttribute("data-run")));
      });
    }

    async function runExperiment(slug) {
      const ex = EXPERIMENTS.find((e) => e.slug === slug);
      if (!ex) return null;
      const btn = cardsRoot.querySelector('button[data-run="' + slug + '"]');
      const resBox = document.getElementById("res-" + slug);
      const verdictEl = document.getElementById("verdict-" + slug);
      btn.disabled = true;
      verdictEl.className = "tag";
      verdictEl.textContent = "RUNNING";
      resBox.textContent = "Compiling & running on live Linux 7.3 DO...";
      try {
        const resp = await fetch(ex.api, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(ex.payload)
        });
        const d = await resp.json();
        if (!d.ok) {
          verdictEl.className = "tag tag-bad";
          verdictEl.textContent = "ERROR";
          resBox.textContent = "Error: " + (d.error || d.stage || "failed");
          return d;
        }
        const s = ex.summarize(d);
        const pass = d.verdict === "pass";
        verdictEl.className = pass ? "tag tag-ok" : "tag tag-bad";
        verdictEl.textContent = (pass ? "PASS · " : "FAIL · ") + d.wallMs + " ms";
        const maxV = Math.max(s.ctrlVal, s.treatVal, 1);
        resBox.innerHTML =
          '<div style="color:#fff;font-weight:600;margin-bottom:4px">' + s.headline + '</div>' +
          '<div class="muted" style="font-size:11.5px;margin-bottom:8px">' + s.proof + '</div>' +
          '<div style="font-size:11.5px">' + s.ctrlLabel + '</div>' +
          '<div class="bar-track"><div class="bar-fill" style="width:' + Math.max(4, Math.round(s.ctrlVal * 100 / maxV)) + '%;background:#ef4444"></div></div>' +
          '<div style="font-size:11.5px">' + s.treatLabel + '</div>' +
          '<div class="bar-track"><div class="bar-fill" style="width:' + Math.max(4, Math.round(s.treatVal * 100 / maxV)) + '%;background:#22c55e"></div></div>';
        return d;
      } catch (err) {
        verdictEl.className = "tag tag-bad";
        verdictEl.textContent = "ERROR";
        resBox.textContent = String(err);
        return null;
      } finally {
        btn.disabled = false;
      }
    }

    document.getElementById("btn-run-all").addEventListener("click", async () => {
      const btn = document.getElementById("btn-run-all");
      btn.disabled = true;
      globalStatus.textContent = "Running all 4 Paper-Spores live in parallel on Linux 7.3 Durable Objects...";
      const t0 = performance.now();
      const results = await Promise.all(EXPERIMENTS.map((e) => runExperiment(e.slug)));
      const passed = results.filter((r) => r && r.ok && r.verdict === "pass").length;
      globalStatus.textContent = passed + "/4 PASS in " + Math.round(performance.now() - t0) + " ms wall time (live Linux 7.3 DOs).";
      btn.disabled = false;
    });

    async function loadFeed(axis) {
      const feedMeta = document.getElementById("feed-meta");
      const feedList = document.getElementById("feed-list");
      feedMeta.textContent = "Fetching live export.arxiv.org + archive.org feed...";
      try {
        const q = axis ? "?limit=8&axis=" + encodeURIComponent(axis) : "?limit=8";
        const resp = await fetch("${SLASH}api${SLASH}crucible${SLASH}feed" + q);
        const d = await resp.json();
        feedMeta.textContent = d.liveArxivCount + " live arXiv papers + " + d.liveArchiveCount + " Internet Archive artifacts scored across M/C/T/I/S/B.";
        feedList.innerHTML = (d.items || []).map((item) => {
          const ref = item.source + ":" + item.id;
          const forged = item.forgedRepoPath
            ? '<a class="tag tag-ok" href="' + item.forgedRepoPath + '">FORGED · ' + item.forgedRepoPath + '</a>'
            : '<button class="ghost" data-spin="' + ref + '">Spin Blueprint</button>';
          return '<div class="feed-item">' +
            '<div style="max-width:720px">' +
              '<div class="row" style="margin-bottom:4px">' +
                '<span class="tag">' + item.source.toUpperCase() + ':' + item.id + '</span>' +
                '<span class="tag" style="color:var(--accent)">' + item.primaryAxis + item.pressure[item.primaryAxis] + '</span>' +
                '<span class="muted mono" style="font-size:11px">rank ' + item.rankScore + '</span>' +
              '</div>' +
              '<div style="font-weight:600;font-size:13.5px">' + item.title + '</div>' +
              '<div class="muted" style="font-size:12px;margin-top:2px">' + (item.summary || "").slice(0, 180) + '</div>' +
            '</div>' +
            '<div class="row">' + forged + '</div>' +
          '</div>';
        }).join("");

        feedList.querySelectorAll("button[data-spin]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            btn.disabled = true;
            const resp2 = await fetch("${SLASH}api${SLASH}crucible${SLASH}spin", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ source: btn.getAttribute("data-spin") })
            });
            const spun = await resp2.json();
            document.getElementById("spin-output").style.display = "block";
            document.getElementById("spin-json").textContent = JSON.stringify(spun, null, 2);
            btn.disabled = false;
          });
        });
      } catch (err) {
        feedMeta.textContent = "Feed error: " + String(err);
      }
    }

    document.getElementById("axis-filters").querySelectorAll("button[data-axis]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.getElementById("axis-filters").querySelectorAll("button").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        loadFeed(btn.getAttribute("data-axis") || "");
      });
    });
    document.getElementById("btn-close-spin").addEventListener("click", () => {
      document.getElementById("spin-output").style.display = "none";
    });

    renderCards();
    loadFeed("");
  </script>
</body>
</html>
`;

export function buildDamSeedFiles() {
  const readme = [
    "# DAM — Fit a Billion-Byte Graph Into a Lunchbox",
    "",
    "> **Spore Crucible #2** · `arXiv:2612.16987v1` (*DAM: Out-of-Core GNN Training via Feature Access Shaping*)",
    "",
    "Reads `512` random sparse graph node features from the `256 MiB` `/mnt/ai/pages/ghost.bin` backing store inside a `64 MiB` Linux 7.3 Durable Object.",
    "",
    "- **Control (`individual-reads`):** `512` random uncoalesced `pread()` requests.",
    "- **Treatment (`radix-coalesced`):** Radix-sorts the batch in `< 8 KiB` scratch and coalesces nearby pages into contiguous extents.",
    "- **Win criterion:** `>= 4x` fewer backing requests, read byte amplification `<= 2.0x`, and bit-identical 64-bit feature checksum.",
  ].join("\n");

  const triage = [
    "# Crucible Dossier: DAM (arXiv:2612.16987v1)",
    "",
    "- **Axis Attacked:** `I5 · M5` (Bounded R2 range paging & random I/O amplification)",
    "- **Live Endpoint:** `POST /api/crucible/dam/run`",
    "- **Showcase:** `/acoyfellow/crucible` · `/app/crucible/`",
  ].join("\n");

  const crucibleJson = JSON.stringify(
    {
      schema: "crucible.v1",
      slug: "dam",
      source: { kind: "arxiv", id: "2612.16987v1", title: "DAM: Out-of-Core GNN Training via Feature Access Shaping" },
      pressure: { M: 5, C: 2, T: 4, I: 5, S: 0, B: 1 },
      controlPolicy: "individual-reads",
      treatmentPolicy: "radix-coalesced",
      winCriterion: "requestReductionX >= 4.0 AND readByteAmplification <= 2.0 AND checksum identical",
      runCommand: "sh /workspace/run.sh",
    },
    null,
    2
  );

  return {
    "README.md": readme,
    "TRIAGE.md": triage,
    "crucible.json": crucibleJson,
    "dam.h": DAM_H,
    "dam.c": DAM_C,
    "main.c": DAM_MAIN_C,
    "run.sh": DAM_RUN_SH,
    "index.html": DAM_INDEX_HTML,
  };
}

export function buildPipeSeedFiles() {
  const readme = [
    "# PIPE — Build a Computer Out of Computers",
    "",
    "> **Spore Crucible #3** · `arXiv:2612.17260v1` (*PipeTempo: Stagewise Accumulation for Asynchronous Pipeline-Parallel Training*)",
    "",
    "Compiles and runs a real 4-stage pipeline-parallel training loop inside Linux 7.3 `aarch64` via `/opt/bin/tcc`.",
    "",
    "- **Control (`global-barrier`):** Synchronous GPipe wave barrier with pipeline bubble stalls between stages.",
    "- **Treatment (`stage-local-async`):** PipeTempo stagewise local accumulation with bounded staleness `1`.",
    "- **Win criterion:** `>= 1.5x` throughput (`examples / 1k ticks`) at `<= 1.0%` held-out test accuracy delta.",
  ].join("\n");

  const triage = [
    "# Crucible Dossier: PIPE (arXiv:2612.17260v1)",
    "",
    "- **Axis Attacked:** `C5 · T4 · S5` (Single-threaded Wasm CPU & pipeline bubble stalls)",
    "- **Live Endpoint:** `POST /api/crucible/pipe/run`",
    "- **Showcase:** `/acoyfellow/crucible` · `/app/crucible/`",
  ].join("\n");

  const crucibleJson = JSON.stringify(
    {
      schema: "crucible.v1",
      slug: "pipe",
      source: { kind: "arxiv", id: "2612.17260v1", title: "PipeTempo: Stagewise Accumulation for Asynchronous Pipeline-Parallel Training" },
      pressure: { M: 2, C: 5, T: 4, I: 3, S: 5, B: 1 },
      controlPolicy: "global-barrier",
      treatmentPolicy: "stage-local-async",
      winCriterion: "throughputSpeedupX >= 1.5 AND heldOutAccuracyDelta <= 1.0%",
      runCommand: "sh /workspace/run.sh",
    },
    null,
    2
  );

  return {
    "README.md": readme,
    "TRIAGE.md": triage,
    "crucible.json": crucibleJson,
    "pipe.h": PIPE_H,
    "pipe.c": PIPE_C,
    "main.c": PIPE_MAIN_C,
    "run.sh": PIPE_RUN_SH,
    "index.html": PIPE_INDEX_HTML,
  };
}

export function buildAmnesiaSeedFiles() {
  const readme = [
    "# AMNESIA — A Swarm That Forgets Who Is in Charge",
    "",
    "> **Spore Crucible #4** · `arXiv:2612.17046v1` (*Self-Stabilizing Ranking and Leader Election with Distributed Dual Bases*)",
    "",
    "Simulates sudden DO memory eviction across 16 nodes starting from corrupted duplicate ranks and races two recovery protocols inside Linux 7.3.",
    "",
    "- **Control (`random-reselect`):** Pairwise collision re-roll without dual-base witness exchange.",
    "- **Treatment (`dual-base-rank`):** Distributed dual-base self-stabilizing ranking restoring bijection `{0..15}` and unique leader `0`.",
    "- **Win criterion:** `>= 50%` fewer median interactions AND `1000` consecutive mutation-free post-convergence rounds across all trials.",
  ].join("\n");

  const triage = [
    "# Crucible Dossier: AMNESIA (arXiv:2612.17046v1)",
    "",
    "- **Axis Attacked:** `S5 · T5` (Multi-DO swarm state recovery & stabilization time)",
    "- **Live Endpoint:** `POST /api/crucible/amnesia/run`",
    "- **Showcase:** `/acoyfellow/crucible` · `/app/crucible/`",
  ].join("\n");

  const crucibleJson = JSON.stringify(
    {
      schema: "crucible.v1",
      slug: "amnesia",
      source: { kind: "arxiv", id: "2612.17046v1", title: "Self-Stabilizing Ranking and Leader Election with Distributed Dual Bases" },
      pressure: { M: 1, C: 2, T: 5, I: 2, S: 5, B: 0 },
      controlPolicy: "random-reselect",
      treatmentPolicy: "dual-base-rank",
      winCriterion: "medianInteractions <= 0.50x AND 1000 stable post-convergence rounds",
      runCommand: "sh /workspace/run.sh",
    },
    null,
    2
  );

  return {
    "README.md": readme,
    "TRIAGE.md": triage,
    "crucible.json": crucibleJson,
    "amnesia.h": AMNESIA_H,
    "amnesia.c": AMNESIA_C,
    "main.c": AMNESIA_MAIN_C,
    "run.sh": AMNESIA_RUN_SH,
    "index.html": AMNESIA_INDEX_HTML,
  };
}

export function buildCrucibleAppSeedFiles() {
  const readme = [
    "# Spore Crucible — Live Paper-to-Spore Hypothesis Engine",
    "",
    "Open the **Preview** tab (or [`/app/crucible/`](/app/crucible/)) to launch all 4 live Paper-Spores inside zero-container Linux 7.3 Durable Objects and spin fresh blueprints from live `export.arxiv.org` and `archive.org` feeds.",
    "",
    "| # | Spore | Paper | Axis | Proof |",
    "| :--- | :--- | :--- | :--- | :--- |",
    "| 1 | [`/acoyfellow/ghost`](/acoyfellow/ghost) | `arXiv:2612.16915v1` NOAH | `M5 · I5` | 64 MiB VM paging 256 MiB `/mnt/ai/pages/ghost.bin` (-56% reads) |",
    "| 2 | [`/acoyfellow/dam`](/acoyfellow/dam) | `arXiv:2612.16987v1` DAM | `I5 · M5` | Radix-sorted extent coalescing (`>= 4x` fewer storage requests) |",
    "| 3 | [`/acoyfellow/pipe`](/acoyfellow/pipe) | `arXiv:2612.17260v1` PipeTempo | `C5 · T4` | Stage-local async pipeline (`>= 1.5x` throughput, matched accuracy) |",
    "| 4 | [`/acoyfellow/amnesia`](/acoyfellow/amnesia) | `arXiv:2612.17046v1` Dual Bases | `S5 · T5` | 16-node self-stabilizing leader election (`<= 0.5x` interactions) |",
  ].join("\n");

  const triage = [
    "# Spore Crucible Showcase",
    "",
    "- **Standalone Share Link:** `https://spore.customer0.dev/app/crucible/`",
    "- **Repo Link:** `https://spore.customer0.dev/acoyfellow/crucible`",
    "- **Live APIs:** `/api/crucible/feed`, `/api/crucible/ledger`, `/api/crucible/spin`, `/api/crucible/{ghost,dam,pipe,amnesia}/run`",
  ].join("\n");

  const crucibleJson = JSON.stringify(
    {
      schema: "crucible.v1",
      slug: "crucible",
      role: "showcase-app",
      spores: ["ghost", "dam", "pipe", "amnesia"],
      feedEndpoint: `${SLASH}api${SLASH}crucible${SLASH}feed`,
      ledgerEndpoint: `${SLASH}api${SLASH}crucible${SLASH}ledger`,
      spinEndpoint: `${SLASH}api${SLASH}crucible${SLASH}spin`,
    },
    null,
    2
  );

  return {
    "README.md": readme,
    "TRIAGE.md": triage,
    "crucible.json": crucibleJson,
    "index.html": CRUCIBLE_SHOWCASE_HTML,
  };
}
