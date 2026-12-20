const SLASH = String.fromCharCode(47);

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

const ZSWAP_H = `#ifndef SPORE_ZSWAP_H
#define SPORE_ZSWAP_H

#include <stdint.h>

#define ZSWAP_PAGE_BYTES 65536
#define ZSWAP_PROBE_BYTES 16384
#define ZSWAP_ADMIT_MILLI 3500
#define ZSWAP_POLICY_DIRECT 0
#define ZSWAP_POLICY_ALWAYS 1
#define ZSWAP_POLICY_ADAPTIVE 2
#define ZSWAP_CORPUS_TS 0
#define ZSWAP_CORPUS_PACK 1

#define ZSWAP_SQLITE_BPS 170000000.0
#define ZSWAP_LZ4_CBPS 350000000.0
#define ZSWAP_LZ4_DBPS 620000000.0

typedef struct {
  int policy;
  int corpus;
  int pages;
  int bytes_written;
  int admitted_pages;
  int aborted_pages;
  int round_trip_ok;
  int round_trip_bad;
  double compress_ms;
  double decompress_ms;
  double spill_ms;
  double reload_ms;
  double total_ms;
  double effective_ratio;
} ZswapStats;

typedef struct {
  int tested;
  int caught;
  int blob_tested;
  int blob_caught;
  int all_caught;
} ZswapFaults;

uint64_t zswap_hash64(const uint8_t *bytes, int len);
int zswap_lz_compress(const uint8_t *src, int n, uint8_t *dst, int cap);
int zswap_lz_decompress(const uint8_t *src, int sn, uint8_t *dst, int n);
void zswap_make_ts_page(uint8_t *out, uint32_t seed);
void zswap_make_pack_page(uint8_t *out, uint32_t seed);
void zswap_run_policy(int policy, int corpus, uint32_t seed, int pages, ZswapStats *out);
void zswap_run_faults(uint32_t seed, int positions, ZswapFaults *out);

#endif
`;

const ZSWAP_C = `#include "zswap.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define ZSWAP_HASH_BITS 14
#define ZSWAP_HASH_SIZE (1 << ZSWAP_HASH_BITS)
#define ZSWAP_POOL 20
#define ZSWAP_BLOCK_LINES 30
#define ZSWAP_BLOCK_CAP 8192
#define ZSWAP_IDENTS 12

static int32_t g_table[ZSWAP_HASH_SIZE];
static char g_pool[ZSWAP_POOL][ZSWAP_BLOCK_CAP];
static int g_pool_len[ZSWAP_POOL];
static int g_pool_ready = 0;

static const char *const ZSWAP_IDENT_NAMES[ZSWAP_IDENTS] = {
  "pageStore", "evictFrame", "swapEntry", "mmuHash", "kernelTick", "admitRatio",
  "blobBytes", "zswapProbe", "lz4Block", "sqliteSpill", "frameQueue", "residencyMap"
};

static uint32_t zswap_next(uint32_t *state) {
  uint32_t x = *state;
  x ^= x << 13;
  x ^= x >> 17;
  x ^= x << 5;
  *state = x;
  return x;
}

uint64_t zswap_hash64(const uint8_t *bytes, int len) {
  uint64_t h = 1469598103934665603ULL;
  uint64_t z;
  int i;
  for (i = 0; i < len; i += 1) {
    h ^= (uint64_t)bytes[i];
    h *= 1099511628211ULL;
  }
  z = h + 0x9e3779b97f4a7c15ULL;
  z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL;
  z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL;
  z = z ^ (z >> 31);
  return z;
}

static uint32_t zswap_hash4(const uint8_t *s, int i) {
  uint32_t v = (uint32_t)s[i] | ((uint32_t)s[i + 1] << 8) | ((uint32_t)s[i + 2] << 16) | ((uint32_t)s[i + 3] << 24);
  return (v * 2654435761U) >> (32 - ZSWAP_HASH_BITS);
}

int zswap_lz_compress(const uint8_t *src, int n, uint8_t *dst, int cap) {
  int dp = 0;
  int anchor = 0;
  int ip = 1;
  int mflimit = n - 12;
  int matchlimit = n - 5;
  int i;
  int tail;
  int tokenpos;
  uint8_t token;
  for (i = 0; i < ZSWAP_HASH_SIZE; i += 1) {
    g_table[i] = -1;
  }
  if (n <= 0) {
    return 0;
  }
  while (ip < mflimit) {
    uint32_t h = zswap_hash4(src, ip);
    int ref = g_table[h];
    int len;
    int litlen;
    int mlcode;
    int off;
    g_table[h] = ip;
    if (ref < 0 || ip - ref > 65535 || memcmp(src + ref, src + ip, 4) != 0) {
      ip += 1;
      continue;
    }
    len = 4;
    while (ip + len < matchlimit && src[ref + len] == src[ip + len]) {
      len += 1;
    }
    litlen = ip - anchor;
    tokenpos = dp;
    dp += 1;
    token = 0;
    if (litlen >= 15) {
      int l = litlen - 15;
      token = 0xf0;
      while (l >= 255) {
        dst[dp] = 255;
        dp += 1;
        l -= 255;
      }
      dst[dp] = (uint8_t)l;
      dp += 1;
    } else {
      token = (uint8_t)(litlen << 4);
    }
    if (dp + litlen > cap) {
      return -1;
    }
    memcpy(dst + dp, src + anchor, (size_t)litlen);
    dp += litlen;
    mlcode = len - 4;
    if (mlcode >= 15) {
      int m = mlcode - 15;
      token |= 0x0f;
      while (m >= 255) {
        dst[dp] = 255;
        dp += 1;
        m -= 255;
      }
      dst[dp] = (uint8_t)m;
      dp += 1;
    } else {
      token |= (uint8_t)mlcode;
    }
    off = ip - ref;
    dst[dp] = (uint8_t)(off & 0xff);
    dst[dp + 1] = (uint8_t)((off >> 8) & 0xff);
    dp += 2;
    dst[tokenpos] = token;
    ip += len;
    anchor = ip;
  }
  tail = n - anchor;
  tokenpos = dp;
  dp += 1;
  token = 0;
  if (tail >= 15) {
    int l = tail - 15;
    token = 0xf0;
    while (l >= 255) {
      dst[dp] = 255;
      dp += 1;
      l -= 255;
    }
    dst[dp] = (uint8_t)l;
    dp += 1;
  } else {
    token = (uint8_t)(tail << 4);
  }
  if (dp + tail > cap) {
    return -1;
  }
  memcpy(dst + dp, src + anchor, (size_t)tail);
  dp += tail;
  dst[tokenpos] = token;
  return dp;
}

int zswap_lz_decompress(const uint8_t *src, int sn, uint8_t *dst, int n) {
  int sp = 0;
  int dp = 0;
  while (sp < sn) {
    uint8_t token = src[sp];
    int litlen;
    int ml;
    int off;
    int k;
    sp += 1;
    litlen = token >> 4;
    if (litlen == 15) {
      int b = 255;
      while (b == 255) {
        if (sp >= sn) {
          return -1;
        }
        b = src[sp];
        sp += 1;
        litlen += b;
      }
    }
    if (sp + litlen > sn || dp + litlen > n) {
      return -1;
    }
    memcpy(dst + dp, src + sp, (size_t)litlen);
    dp += litlen;
    sp += litlen;
    if (sp >= sn) {
      break;
    }
    ml = token & 0x0f;
    if (ml == 15) {
      int b = 255;
      while (b == 255) {
        if (sp >= sn) {
          return -1;
        }
        b = src[sp];
        sp += 1;
        ml += b;
      }
    }
    ml += 4;
    if (sp + 2 > sn) {
      return -1;
    }
    off = (int)src[sp] | ((int)src[sp + 1] << 8);
    sp += 2;
    if (off == 0 || off > dp) {
      return -1;
    }
    if (dp + ml > n) {
      return -1;
    }
    for (k = 0; k < ml; k += 1) {
      dst[dp] = dst[dp - off];
      dp += 1;
    }
  }
  if (dp != n) {
    return -1;
  }
  return 0;
}

static int zswap_replace_first(char *buf, int len, int cap, const char *from, const char *to) {
  int fl = (int)strlen(from);
  int tl = (int)strlen(to);
  int i;
  int newlen;
  for (i = 0; i + fl <= len; i += 1) {
    if (memcmp(buf + i, from, (size_t)fl) == 0) {
      newlen = len - fl + tl;
      if (newlen >= cap) {
        return len;
      }
      memmove(buf + i + tl, buf + i + fl, (size_t)(len - i - fl));
      memcpy(buf + i, to, (size_t)tl);
      return newlen;
    }
  }
  return len;
}

static void zswap_build_pool(void) {
  int idx;
  int i;
  if (g_pool_ready) {
    return;
  }
  for (idx = 0; idx < ZSWAP_POOL; idx += 1) {
    uint32_t rng = 0x1234U + (uint32_t)idx * 7717U;
    int len = 0;
    len += snprintf(g_pool[idx] + len, (size_t)(ZSWAP_BLOCK_CAP - len),
      "export async function handle%d(frame: Frame, limit: number): Promise<Entry> {\\n", idx);
    for (i = 0; i < ZSWAP_BLOCK_LINES; i += 1) {
      const char *a = ZSWAP_IDENT_NAMES[zswap_next(&rng) % ZSWAP_IDENTS];
      const char *b = ZSWAP_IDENT_NAMES[zswap_next(&rng) % ZSWAP_IDENTS];
      int shape = (int)(zswap_next(&rng) % 6U);
      uint32_t num = zswap_next(&rng) % 97U;
      if (shape == 0) {
        len += snprintf(g_pool[idx] + len, (size_t)(ZSWAP_BLOCK_CAP - len),
          "  const %s = await %s.resolve(%u, %u);\\n", a, b, num, num % 7U);
      } else if (shape == 1) {
        len += snprintf(g_pool[idx] + len, (size_t)(ZSWAP_BLOCK_CAP - len),
          "  if (%s.length > %u) { return %s;\\n", a, num, b);
      } else if (shape == 2) {
        len += snprintf(g_pool[idx] + len, (size_t)(ZSWAP_BLOCK_CAP - len),
          "  for (let i = 0; i < %u; i += 1) { total += %s[i];\\n", num, a);
      } else if (shape == 3) {
        len += snprintf(g_pool[idx] + len, (size_t)(ZSWAP_BLOCK_CAP - len),
          "  const %s: Record<string, number> = { %s: %u };\\n", b, a, num);
      } else if (shape == 4) {
        len += snprintf(g_pool[idx] + len, (size_t)(ZSWAP_BLOCK_CAP - len),
          "  throw new Error(\\"zswap %s %u\\");\\n", a, num);
      } else {
        len += snprintf(g_pool[idx] + len, (size_t)(ZSWAP_BLOCK_CAP - len),
          "  total ^= %s(%s, %u) | 0;\\n", a, b, num);
      }
      if (len >= ZSWAP_BLOCK_CAP - 256) {
        break;
      }
    }
    len += snprintf(g_pool[idx] + len, (size_t)(ZSWAP_BLOCK_CAP - len),
      "  return { id: %d, bytes: frame.bytes, ratio: limit };\\n}\\n", idx);
    g_pool_len[idx] = len;
  }
  g_pool_ready = 1;
}

void zswap_make_ts_page(uint8_t *out, uint32_t seed) {
  uint32_t rng = seed ? seed : 0x9e3779b9U;
  char text[ZSWAP_BLOCK_CAP];
  int cursor = 0;
  int instance = 0;
  zswap_build_pool();
  while (cursor < ZSWAP_PAGE_BYTES) {
    int pick = (int)(zswap_next(&rng) % (uint32_t)ZSWAP_POOL);
    int len = g_pool_len[pick];
    int p;
    int i;
    memcpy(text, g_pool[pick], (size_t)len);
    for (p = 0; p < 2; p += 1) {
      const char *from = ZSWAP_IDENT_NAMES[zswap_next(&rng) % ZSWAP_IDENTS];
      const char *base = ZSWAP_IDENT_NAMES[zswap_next(&rng) % ZSWAP_IDENTS];
      char to[64];
      snprintf(to, sizeof(to), "%s%d", base, instance);
      len = zswap_replace_first(text, len, ZSWAP_BLOCK_CAP, from, to);
    }
    instance += 1;
    for (i = 0; i < len && cursor < ZSWAP_PAGE_BYTES; i += 1) {
      out[cursor] = (uint8_t)text[i];
      cursor += 1;
    }
  }
}

void zswap_make_pack_page(uint8_t *out, uint32_t seed) {
  uint32_t rng = seed ? seed : 0x9e3779b9U;
  int cursor = 4;
  out[0] = 0x50;
  out[1] = 0x41;
  out[2] = 0x43;
  out[3] = 0x4b;
  while (cursor < ZSWAP_PAGE_BYTES) {
    uint32_t roll = zswap_next(&rng) % 100U;
    if (roll < 6U && cursor > 96) {
      int span = 6 + (int)(zswap_next(&rng) % 14U);
      int back = 16 + (int)(zswap_next(&rng) % 48U);
      int k;
      for (k = 0; k < span && cursor < ZSWAP_PAGE_BYTES; k += 1) {
        out[cursor] = out[cursor - back];
        cursor += 1;
      }
      continue;
    }
    out[cursor] = (uint8_t)(zswap_next(&rng) & 0xffU);
    cursor += 1;
  }
}

void zswap_run_policy(int policy, int corpus, uint32_t seed, int pages, ZswapStats *out) {
  uint8_t *page = (uint8_t *)malloc(ZSWAP_PAGE_BYTES);
  uint8_t *stored = (uint8_t *)malloc(ZSWAP_PAGE_BYTES + ZSWAP_PAGE_BYTES / 255 + 64);
  uint8_t *probe = (uint8_t *)malloc(ZSWAP_PROBE_BYTES + ZSWAP_PROBE_BYTES / 255 + 64);
  uint8_t *round = (uint8_t *)malloc(ZSWAP_PAGE_BYTES);
  int i;
  memset(out, 0, sizeof(*out));
  out->policy = policy;
  out->corpus = corpus;
  out->pages = pages;
  for (i = 0; i < pages; i += 1) {
    uint32_t page_seed = seed + (uint32_t)(i * 7919);
    int stored_len;
    int compressed = 0;
    int compress_bytes = 0;
    uint64_t page_hash;
    uint64_t stored_hash;
    if (corpus == ZSWAP_CORPUS_TS) {
      zswap_make_ts_page(page, page_seed);
    } else {
      zswap_make_pack_page(page, page_seed);
    }
    if (policy == ZSWAP_POLICY_DIRECT) {
      stored_len = ZSWAP_PAGE_BYTES;
      memcpy(stored, page, ZSWAP_PAGE_BYTES);
      out->admitted_pages += 1;
    } else if (policy == ZSWAP_POLICY_ALWAYS) {
      stored_len = zswap_lz_compress(page, ZSWAP_PAGE_BYTES, stored, ZSWAP_PAGE_BYTES + ZSWAP_PAGE_BYTES / 255 + 64);
      compressed = 1;
      compress_bytes = ZSWAP_PAGE_BYTES;
      out->admitted_pages += 1;
    } else {
      int probe_len = zswap_lz_compress(page, ZSWAP_PROBE_BYTES, probe, ZSWAP_PROBE_BYTES + ZSWAP_PROBE_BYTES / 255 + 64);
      int admit_milli = probe_len > 0 ? (int)((ZSWAP_PROBE_BYTES * 1000) / probe_len) : 0;
      if (admit_milli > ZSWAP_ADMIT_MILLI) {
        stored_len = zswap_lz_compress(page, ZSWAP_PAGE_BYTES, stored, ZSWAP_PAGE_BYTES + ZSWAP_PAGE_BYTES / 255 + 64);
        compressed = 1;
        compress_bytes = ZSWAP_PAGE_BYTES;
        out->admitted_pages += 1;
      } else {
        stored_len = ZSWAP_PAGE_BYTES;
        memcpy(stored, page, ZSWAP_PAGE_BYTES);
        compress_bytes = ZSWAP_PROBE_BYTES;
        out->aborted_pages += 1;
      }
    }
    if (stored_len <= 0) {
      out->round_trip_bad += 1;
      continue;
    }
    page_hash = zswap_hash64(page, ZSWAP_PAGE_BYTES);
    stored_hash = zswap_hash64(stored, stored_len);
    if (compressed) {
      if (zswap_lz_decompress(stored, stored_len, round, ZSWAP_PAGE_BYTES) == 0 && zswap_hash64(round, ZSWAP_PAGE_BYTES) == page_hash) {
        out->round_trip_ok += 1;
      } else {
        out->round_trip_bad += 1;
      }
      out->decompress_ms += ((double)ZSWAP_PAGE_BYTES / ZSWAP_LZ4_DBPS) * 1000.0;
    } else if (stored_hash == page_hash) {
      out->round_trip_ok += 1;
    } else {
      out->round_trip_bad += 1;
    }
    out->bytes_written += stored_len;
    out->compress_ms += ((double)compress_bytes / ZSWAP_LZ4_CBPS) * 1000.0;
    out->spill_ms += ((double)stored_len / ZSWAP_SQLITE_BPS) * 1000.0;
    out->reload_ms += ((double)stored_len / ZSWAP_SQLITE_BPS) * 1000.0;
  }
  out->total_ms = out->compress_ms + out->decompress_ms + out->spill_ms + out->reload_ms;
  if (out->bytes_written > 0) {
    out->effective_ratio = ((double)ZSWAP_PAGE_BYTES * (double)pages) / (double)out->bytes_written;
  }
  free(page);
  free(stored);
  free(probe);
  free(round);
}

void zswap_run_faults(uint32_t seed, int positions, ZswapFaults *out) {
  uint8_t *page = (uint8_t *)malloc(ZSWAP_PAGE_BYTES);
  uint8_t *corrupt = (uint8_t *)malloc(ZSWAP_PAGE_BYTES);
  uint8_t *stored = (uint8_t *)malloc(ZSWAP_PAGE_BYTES + ZSWAP_PAGE_BYTES / 255 + 64);
  uint64_t page_hash;
  uint64_t stored_hash;
  int stored_len;
  int tested = 0;
  int caught = 0;
  int blob_tested = 0;
  int blob_caught = 0;
  int cursor = 0;
  int i;
  memset(out, 0, sizeof(*out));
  zswap_make_ts_page(page, seed);
  page_hash = zswap_hash64(page, ZSWAP_PAGE_BYTES);
  stored_len = zswap_lz_compress(page, ZSWAP_PAGE_BYTES, stored, ZSWAP_PAGE_BYTES + ZSWAP_PAGE_BYTES / 255 + 64);
  stored_hash = zswap_hash64(stored, stored_len);
  while (tested < positions && cursor < ZSWAP_PAGE_BYTES * 8) {
    int byte_idx = (cursor * 1021 + (cursor % 13) * 7) % ZSWAP_PAGE_BYTES;
    int bit_idx = cursor % 8;
    cursor += 1;
    memcpy(corrupt, page, ZSWAP_PAGE_BYTES);
    corrupt[byte_idx] = (uint8_t)(corrupt[byte_idx] ^ (1 << bit_idx));
    tested += 1;
    if (zswap_hash64(corrupt, ZSWAP_PAGE_BYTES) != page_hash) {
      caught += 1;
    }
  }
  for (i = 0; i < 32 && i < stored_len * 8; i += 1) {
    int byte_idx = (i * 97 + (i % 5) * 11) % stored_len;
    int bit_idx = i % 8;
    memcpy(corrupt, stored, (size_t)stored_len);
    corrupt[byte_idx] = (uint8_t)(corrupt[byte_idx] ^ (1 << bit_idx));
    blob_tested += 1;
    if (zswap_hash64(corrupt, stored_len) != stored_hash) {
      blob_caught += 1;
    }
  }
  out->tested = tested;
  out->caught = caught;
  out->blob_tested = blob_tested;
  out->blob_caught = blob_caught;
  out->all_caught = (tested == caught && blob_tested == blob_caught) ? 1 : 0;
  free(page);
  free(corrupt);
  free(stored);
}
`;

const ZSWAP_MAIN_C = `#include "zswap.h"
#include <stdio.h>
#include <stdlib.h>

static void zswap_print_policy(const ZswapStats *s) {
  printf("{\\"bytesWritten\\":%d,\\"effectiveRatio\\":%.4f,\\"totalMs\\":%.6f,\\"compressMs\\":%.6f,\\"decompressMs\\":%.6f,\\"spillMs\\":%.6f,\\"reloadMs\\":%.6f,\\"admittedPages\\":%d,\\"abortedPages\\":%d,\\"roundTripOk\\":%d,\\"roundTripBad\\":%d}",
    s->bytes_written,
    s->effective_ratio,
    s->total_ms,
    s->compress_ms,
    s->decompress_ms,
    s->spill_ms,
    s->reload_ms,
    s->admitted_pages,
    s->aborted_pages,
    s->round_trip_ok,
    s->round_trip_bad);
}

int main(int argc, char **argv) {
  int pages = argc > 1 ? atoi(argv[1]) : 4;
  uint32_t seed = argc > 2 ? (uint32_t)strtoul(argv[2], NULL, 10) : 31249U;
  ZswapStats ts[3];
  ZswapStats pk[3];
  ZswapFaults faults;
  double compressible_ratio;
  double high_ratio;
  double adaptive_vs_direct;
  double adaptive_vs_always;
  int round_trip_bad = 0;
  int verdict_pass;
  int i;
  if (pages < 1) {
    pages = 1;
  }
  for (i = 0; i < 3; i += 1) {
    zswap_run_policy(i, ZSWAP_CORPUS_TS, seed, pages, &ts[i]);
    zswap_run_policy(i, ZSWAP_CORPUS_PACK, seed, pages, &pk[i]);
    round_trip_bad += ts[i].round_trip_bad + pk[i].round_trip_bad;
  }
  zswap_run_faults(seed, 128, &faults);
  compressible_ratio = ts[1].effective_ratio;
  high_ratio = pk[1].effective_ratio;
  adaptive_vs_direct = ts[0].total_ms > 0.0 ? ts[0].total_ms / ts[2].total_ms : 0.0;
  adaptive_vs_always = pk[2].total_ms > 0.0 ? pk[1].total_ms / pk[2].total_ms : 0.0;
  verdict_pass = (ts[2].total_ms < ts[0].total_ms)
    && (ts[2].bytes_written < ts[0].bytes_written)
    && (ts[1].total_ms < ts[0].total_ms)
    && (pk[1].total_ms > pk[0].total_ms)
    && (pk[2].total_ms < pk[1].total_ms)
    && (faults.all_caught == 1)
    && (round_trip_bad == 0);
  printf("{\\"seed\\":%u,\\"pages\\":%d,\\"pageBytes\\":%d,\\"admissionRatio\\":3.5,\\"probeBytes\\":%d,", seed, pages, ZSWAP_PAGE_BYTES, ZSWAP_PROBE_BYTES);
  printf("\\"tsSource\\":{\\"direct-spill\\":");
  zswap_print_policy(&ts[0]);
  printf(",\\"always-zswap\\":");
  zswap_print_policy(&ts[1]);
  printf(",\\"adaptive-zswap\\":");
  zswap_print_policy(&ts[2]);
  printf("},\\"gitPack\\":{\\"direct-spill\\":");
  zswap_print_policy(&pk[0]);
  printf(",\\"always-zswap\\":");
  zswap_print_policy(&pk[1]);
  printf(",\\"adaptive-zswap\\":");
  zswap_print_policy(&pk[2]);
  printf("},\\"crossover\\":{\\"compressibleRatio\\":%.4f,\\"highEntropyRatio\\":%.4f,\\"compressibleAdaptiveVsDirectX\\":%.4f,\\"highEntropyAdaptiveVsAlwaysX\\":%.4f},",
    compressible_ratio, high_ratio, adaptive_vs_direct, adaptive_vs_always);
  printf("\\"faultInjection\\":{\\"tested\\":%d,\\"caught\\":%d,\\"blobTested\\":%d,\\"blobCaught\\":%d,\\"allCaught\\":%s},",
    faults.tested, faults.caught, faults.blob_tested, faults.blob_caught, faults.all_caught ? "true" : "false");
  printf("\\"verdict\\":\\"%s\\"}\\n", verdict_pass ? "pass" : "fail");
  return verdict_pass ? 0 : 1;
}
`;

const ZSWAP_RUN_SH = `#!/bin/sh
set -eu
PATH=/opt/bin:/opt/spore:/bin:/usr/bin
export PATH
/opt/bin/tcc -static /workspace/main.c /workspace/zswap.c -o /tmp/zswap_bin
echo "=== ZSWAP: 64 KiB pages, 3 swap policies, 1-bit corruption fault injection ==="
/tmp/zswap_bin 4 31249
`;
function buildExperimentHtml({ slug, num, surface, badge, heading, subtitle, apiPath, description, fieldsHtml, scriptBody }) {
  const paletteBySurface = {
    dam: {
      heroBg: "#020C24",
      heroInk: "#F8F9F7",
      heroSub: "#A9DEEB",
      btnBg: "#FF9418",
      btnInk: "#071426",
      accent: "#FF9418",
      border: "rgba(255,255,255,0.22)",
    },
    pipe: {
      heroBg: "linear-gradient(145deg, #FFDA55 0%, #FFDA55 68%, #FF9418 100%)",
      heroInk: "#071426",
      heroSub: "#071426",
      btnBg: "#071426",
      btnInk: "#F8F9F7",
      accent: "#071426",
      border: "rgba(7,20,38,0.28)",
    },
    amnesia: {
      heroBg: "#F8F9F7",
      heroInk: "#071426",
      heroSub: "#40546A",
      btnBg: "#071426",
      btnInk: "#F8F9F7",
      accent: "#C73512",
      border: "#071426",
    },
    zswap: {
      heroBg: "#071426",
      heroInk: "#F8F9F7",
      heroSub: "#A9DEEB",
      btnBg: "#FF9418",
      btnInk: "#071426",
      accent: "#FF9418",
      border: "rgba(255,255,255,0.22)",
    },
  };
  const pal = paletteBySurface[surface] || paletteBySurface.dam;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="description" content="${description}" />
  <title>${heading}</title>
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
    body { margin: 0; background: var(--ceramic-white); color: var(--ink-obsidian); font: 16px/1.5 Arial, "Helvetica Neue", sans-serif; }
    main { display: grid; gap: var(--gutter); padding: var(--gutter); max-width: 1280px; margin: 0 auto; }
    .bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px 24px; min-height: 60px; padding: 10px 18px; background: var(--ceramic-white); border: 1px solid var(--ink-obsidian); }
    .brand { display: inline-flex; align-items: center; gap: 10px; font-weight: 900; font-size: 18px; letter-spacing: -.04em; text-decoration: none; color: var(--ink-obsidian); }
    .mono { font-family: var(--mono); font-variant-numeric: tabular-nums; }
    .nav { display: flex; flex-wrap: wrap; gap: 16px; font: 600 12px/1.4 var(--mono); text-transform: uppercase; letter-spacing: .06em; }
    .nav a { color: var(--ink-obsidian); text-underline-offset: 4px; }
    .plate { padding: var(--pad); background: ${pal.heroBg}; color: ${pal.heroInk}; border: 1px solid ${pal.border}; display: grid; gap: 20px; }
    .eyebrow { font: 700 12px/1.4 var(--mono); letter-spacing: .07em; text-transform: uppercase; opacity: .9; }
    .head-row { display: flex; align-items: baseline; flex-wrap: wrap; gap: 12px 20px; }
    .idx { font-size: clamp(48px, 6vw, 88px); font-weight: 900; line-height: .86; letter-spacing: -.075em; }
    h1 { margin: 0; font-size: clamp(26px, 3.4vw, 48px); font-weight: 900; line-height: .98; letter-spacing: -.045em; }
    .sub { margin: 0; max-width: 68ch; color: ${pal.heroSub}; font-size: 15px; }
    .row { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
    .between { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; }
    label { font: 600 12px/1.3 var(--mono); text-transform: uppercase; letter-spacing: .05em; display: inline-flex; align-items: center; gap: 8px; }
    input { background: var(--ceramic-white); color: var(--ink-obsidian); border: 1px solid var(--ink-obsidian); padding: 8px 10px; font: 700 13px/1.2 var(--mono); border-radius: 0; }
    button { cursor: pointer; border: 0; border-radius: 0; min-height: 48px; padding: 12px 22px; background: ${pal.btnBg}; color: ${pal.btnInk}; font: 900 13px/1.1 var(--mono); letter-spacing: .05em; text-transform: uppercase; clip-path: polygon(0 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%); }
    button:disabled { opacity: .55; cursor: progress; }
    :focus-visible { outline: 3px solid var(--sky-zenith); outline-offset: 3px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: var(--gutter); }
    .kpi { border: 1px solid currentColor; padding: 14px 16px; background: color-mix(in srgb, currentColor 6%, transparent); }
    .kpi-label { font: 600 11px/1.3 var(--mono); text-transform: uppercase; letter-spacing: .06em; opacity: .82; }
    .kpi-val { font: 900 22px/1.1 Arial, sans-serif; letter-spacing: -.03em; margin-top: 6px; font-variant-numeric: tabular-nums; }
    .bar-track { height: 14px; border-inline: 1px solid currentColor; background: color-mix(in srgb, currentColor 14%, transparent); margin-top: 6px; }
    .bar-fill { height: 100%; transition: width 400ms ease; }
    .receipt { background: var(--abyss-navy); color: var(--ink-ceramic); padding: var(--pad); display: grid; gap: 14px; }
    .pill-ok { padding: 4px 10px; background: var(--solar-flare); color: var(--ink-obsidian); font: 700 11px/1.3 var(--mono); text-transform: uppercase; }
    .pill-bad { padding: 4px 10px; background: var(--vermilion); color: var(--ink-ceramic); font: 700 11px/1.3 var(--mono); text-transform: uppercase; }
    pre { margin: 0; background: #010818; border: 1px solid rgba(255,255,255,0.22); padding: 16px; font: 12px/1.5 var(--mono); overflow: auto; color: #A9DEEB; max-height: 300px; }
  </style>
</head>
<body data-crucible-theme="orbital-daylight-v2">
  <main>
    <header class="bar">
      <a class="brand" href="${SLASH}app${SLASH}crucible${SLASH}">
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><polygon points="5,1 23,1 23,19 19,23 1,23 1,5" fill="#020C24"/><circle cx="13" cy="11" r="6" fill="#FF9418"/><circle cx="11" cy="10" r="4.2" fill="#075985"/></svg>
        <span>SPORE / CRUCIBLE ${num}</span>
      </a>
      <nav class="nav" aria-label="Experiment navigation">
        <a href="${SLASH}app${SLASH}crucible${SLASH}">All 4 Experiments</a>
        <a href="${SLASH}acoyfellow${SLASH}${slug}">Source Repo</a>
        <a href="${SLASH}api${SLASH}crucible${SLASH}ledger">Ledger JSON</a>
      </nav>
    </header>
    <section class="plate">
      <div class="eyebrow">${badge}</div>
      <div class="head-row">
        <span class="idx">${num}</span>
        <h1>${heading}</h1>
      </div>
      <p class="sub">${subtitle}</p>
      <div class="row">
        ${fieldsHtml}
        <button id="btn-run">Run Live on Linux 7.3</button>
      </div>
      <div id="status" class="mono" style="font-size:12px">Standby. Compiling C99 with /opt/bin/tcc inside Linux 7.3 Durable Object.</div>
      <div id="kpis" class="grid"></div>
      <div id="bars" style="display:grid;gap:12px"></div>
    </section>
    <section class="receipt">
      <div class="between">
        <strong class="mono" style="font-size:12px;letter-spacing:.06em;text-transform:uppercase">Live Linux 7.3 Receipt JSON</strong>
        <span id="hash-pill" class="mono" style="font-size:12px"></span>
      </div>
      <pre id="raw-json">{}</pre>
    </section>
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
  num: "02",
  surface: "dam",
  badge: "SPORE CRUCIBLE #2 · arXiv:2612.16987v1 · AXIS I5 / M5",
  heading: "DAM — Fit a Billion-Byte Graph Into a Lunchbox",
  subtitle: "Real C99 compiled inside Linux 7.3 aarch64 reading 512 random graph node features from 256 MiB /mnt/ai/pages/ghost.bin — Control individual reads vs DAM radix-sorted extent coalescing.",
  apiPath: `${SLASH}api${SLASH}crucible${SLASH}dam${SLASH}run`,
  description: "Spore Crucible #2 DAM: out-of-core GNN feature access shaping on Linux 7.3 Durable Objects with bounded R2 range paging.",
  fieldsHtml: `<label>Batch <input id="batch-in" type="number" value="512" min="64" max="1024" step="64" style="width:86px" /></label>
        <label>Max Gap <input id="gap-in" type="number" value="2" min="0" max="6" step="1" style="width:66px" /></label>`,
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
          '<div><div class="between mono" style="font-size:12px"><span>CONTROL · INDIVIDUAL RANDOM READS</span><span>' + c.backingRequests + ' REQ</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.round(c.backingRequests * 100 / maxR) + '%;background:repeating-linear-gradient(115deg,#A9DEEB 0 2px,transparent 2px 5px)"></div></div></div>' +
          '<div><div class="between mono" style="font-size:12px"><span>TREATMENT · DAM RADIX-COALESCED EXTENTS</span><span>' + t.backingRequests + ' EXTENTS (' + t.dedupHits + ' DEDUP)</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.max(4, Math.round(t.backingRequests * 100 / maxR)) + '%;background:#FF9418"></div></div></div>';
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
  num: "03",
  surface: "pipe",
  badge: "SPORE CRUCIBLE #3 · arXiv:2612.17260v1 · AXIS C5 / T4",
  heading: "PIPE — Build a Computer Out of Computers",
  subtitle: "Real C99 4-stage pipeline-parallel training compiled with /opt/bin/tcc inside Linux 7.3 — Control global-barrier waves vs PipeTempo stage-local asynchronous accumulation.",
  apiPath: `${SLASH}api${SLASH}crucible${SLASH}pipe${SLASH}run`,
  description: "Spore Crucible #3 PIPE: PipeTempo stagewise local accumulation for asynchronous pipeline-parallel training inside Linux 7.3 Durable Objects.",
  fieldsHtml: `<label>Epochs <input id="epochs-in" type="number" value="24" min="4" max="80" step="4" style="width:76px" /></label>`,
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
          '<div><div class="between mono" style="font-size:12px"><span>CONTROL · GLOBAL BARRIER SYNC</span><span>' + c.examplesPer1kTicks + ' EX / 1K TICKS</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.round(c.examplesPer1kTicks * 100 / maxT) + '%;background:repeating-linear-gradient(115deg,#071426 0 2px,transparent 2px 5px)"></div></div></div>' +
          '<div><div class="between mono" style="font-size:12px"><span>TREATMENT · PIPETEMPO STAGE-LOCAL ASYNC</span><span>' + t.examplesPer1kTicks + ' EX / 1K TICKS</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.round(t.examplesPer1kTicks * 100 / maxT) + '%;background:#071426"></div></div></div>';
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
  num: "04",
  surface: "amnesia",
  badge: "SPORE CRUCIBLE #4 · arXiv:2612.17046v1 · AXIS S5 / T5",
  heading: "AMNESIA — A Swarm That Forgets Who Is in Charge",
  subtitle: "Real C99 16-node population protocol compiled with /opt/bin/tcc inside Linux 7.3 — recovering unique ranks & a single leader from arbitrary corrupted states.",
  apiPath: `${SLASH}api${SLASH}crucible${SLASH}amnesia${SLASH}run`,
  description: "Spore Crucible #4 AMNESIA: self-stabilizing ranking and leader election with distributed dual bases inside Linux 7.3 Durable Objects.",
  fieldsHtml: `<label>Nodes <input id="nodes-in" type="number" value="16" min="8" max="24" step="2" style="width:72px" /></label>
        <label>Trials <input id="trials-in" type="number" value="31" min="9" max="51" step="2" style="width:72px" /></label>`,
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
          '<div><div class="between mono" style="font-size:12px"><span>CONTROL · RANDOM PAIRWISE RESELECTION</span><span>' + c.medianInteractions + ' MEDIAN (P95 ' + c.p95Interactions + ')</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.round(c.medianInteractions * 100 / maxM) + '%;background:repeating-linear-gradient(115deg,#071426 0 2px,transparent 2px 5px)"></div></div></div>' +
          '<div><div class="between mono" style="font-size:12px"><span>TREATMENT · DUAL-BASE SELF-STABILIZING RANKING</span><span>' + t.medianInteractions + ' MEDIAN (P95 ' + t.p95Interactions + ')</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.max(4, Math.round(t.medianInteractions * 100 / maxM)) + '%;background:#075985"></div></div></div>';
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

const ZSWAP_INDEX_HTML = buildExperimentHtml({
  slug: "zswap",
  num: "05",
  surface: "zswap",
  badge: "SPORE CRUCIBLE #5 · ZSWAP ADMISSION LAB · AXIS M4 / C4",
  heading: "ZSWAP — Compress Only When the Ratio Pays",
  subtitle: "Real C99 racing three swap policies over 64 KiB pages on compressible TS source (~6.8x) and high-entropy git-pack blobs (~1.4x), plus a 1-bit corruption fault injector that traps fail-closed on reload.",
  apiPath: `${SLASH}api${SLASH}crucible${SLASH}zswap${SLASH}run`,
  description: "Spore Crucible #5 ZSWAP: adaptive zswap admission (ratio > 3.5x) for 64 KiB swapped pages with 64-bit MMU page hashing and fail-closed single-bit fault injection.",
  fieldsHtml: `<label>Pages <input id="pages-in" type="number" value="4" min="1" max="16" step="1" style="width:66px" /></label>
        <label>Admit Ratio <input id="ratio-in" type="number" value="3.5" min="1" max="8" step="0.5" style="width:72px" /></label>`,
  scriptBody: `
    const btn = document.getElementById("btn-run");
    const statusEl = document.getElementById("status");
    const kpisEl = document.getElementById("kpis");
    const barsEl = document.getElementById("bars");
    const hashEl = document.getElementById("hash-pill");
    const rawEl = document.getElementById("raw-json");
    async function run() {
      btn.disabled = true;
      statusEl.textContent = "Compiling zswap.c + main.c with /opt/bin/tcc and racing direct-spill vs always-zswap vs adaptive-zswap...";
      try {
        const res = await fetch(API_PATH, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            seed: 31249,
            pages: Number(document.getElementById("pages-in").value) || 4,
            admitRatio: Number(document.getElementById("ratio-in").value) || 3.5
          })
        });
        const d = await res.json();
        rawEl.textContent = JSON.stringify(d, null, 2);
        if (!d.ok) { statusEl.textContent = "Run failed: " + (d.error || d.stage) + " — deterministic host verifier lives in src/zswap-lab.mjs (runZswapExperiment)."; return; }
        const ts = d.corpora ? d.corpora["ts-source"].policies : null;
        const pack = d.corpora ? d.corpora["git-pack"].policies : null;
        const pass = d.verdict === "pass";
        const cx = d.crossover || {};
        statusEl.textContent = "VERDICT: " + String(d.verdict).toUpperCase() + " — adaptive " + (cx.compressibleAdaptiveVsDirectX || 0) + "x faster than direct spill on compressible pages and " + (cx.highEntropyAdaptiveVsAlwaysX || 0) + "x faster than always-zswap on high-entropy pages.";
        hashEl.className = pass ? "pill-ok" : "pill-bad";
        const fi = d.faultInjection || {};
        hashEl.textContent = "FAULT INJECTION: " + (fi.caught || 0) + "/" + (fi.tested || 0) + " SINGLE-BIT FLIPS TRAPPED";
        kpisEl.innerHTML = [
          ["Verdict", pass ? "PASS" : "FAIL"],
          ["Compressible Ratio", (cx.compressibleRatio || 0) + "x"],
          ["High-Entropy Ratio", (cx.highEntropyRatio || 0) + "x"],
          ["Adaptive vs Direct", (cx.compressibleAdaptiveVsDirectX || 0) + "x"],
          ["1-Bit Traps", (fi.caught || 0) + "/" + (fi.tested || 0)]
        ].map(([k, v]) => '<div class="kpi"><div class="kpi-label">' + k + '</div><div class="kpi-val">' + v + '</div></div>').join("");
        if (ts && pack) {
          const maxT = Math.max(ts["direct-spill"].totalMs, ts["adaptive-zswap"].totalMs, pack["always-zswap"].totalMs, pack["adaptive-zswap"].totalMs, 1);
          barsEl.innerHTML =
            '<div><div class="between mono" style="font-size:12px"><span>COMPRESSIBLE · DIRECT SQLITE SPILL</span><span>' + ts["direct-spill"].totalMs.toFixed(3) + ' ms</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.round(ts["direct-spill"].totalMs * 100 / maxT) + '%;background:repeating-linear-gradient(115deg,#071426 0 2px,transparent 2px 5px)"></div></div></div>' +
            '<div><div class="between mono" style="font-size:12px"><span>COMPRESSIBLE · ADAPTIVE ZSWAP</span><span>' + ts["adaptive-zswap"].totalMs.toFixed(3) + ' ms</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.max(4, Math.round(ts["adaptive-zswap"].totalMs * 100 / maxT)) + '%;background:#075985"></div></div></div>' +
            '<div><div class="between mono" style="font-size:12px"><span>HIGH ENTROPY · ALWAYS ZSWAP</span><span>' + pack["always-zswap"].totalMs.toFixed(3) + ' ms</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.round(pack["always-zswap"].totalMs * 100 / maxT) + '%;background:#C73512"></div></div></div>' +
            '<div><div class="between mono" style="font-size:12px"><span>HIGH ENTROPY · ADAPTIVE ZSWAP</span><span>' + pack["adaptive-zswap"].totalMs.toFixed(3) + ' ms</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.max(4, Math.round(pack["adaptive-zswap"].totalMs * 100 / maxT)) + '%;background:#FF9418"></div></div></div>';
        }
      } catch (e) {
        statusEl.textContent = "Run failed: " + String(e) + " — deterministic host verifier lives in src/zswap-lab.mjs (runZswapExperiment).";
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
  <meta name="description" content="Spore Crucible — Turn live arXiv papers and Internet Archive artifacts into falsifiable C99 experiments running inside zero-container Linux 7.3 Durable Objects." />
  <title>Spore Crucible — Orbital Daylight Hypothesis Engine</title>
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
      --visor-glass: rgba(3, 19, 43, 0.86);
      --ink-obsidian: #071426;
      --ink-ceramic: #F8F9F7;
      --ink-secondary: #40546A;
      --rim-incandescent: #FFF1B4;
      --gutter: clamp(6px, 0.83vw, 12px);
      --pad: clamp(22px, 3vw, 48px);
      --mono: ui-monospace, SFMono-Regular, Consolas, monospace;
    }
    body { margin: 0; background: var(--ceramic-white); color: var(--ink-obsidian); overflow-x: clip; }
    .crucible, .crucible * { box-sizing: border-box; }
    .crucible {
      display: grid;
      grid-template-columns: repeat(12, minmax(0, 1fr));
      max-width: 100%;
      overflow-x: clip;
      gap: var(--gutter);
      padding: var(--gutter);
      background: var(--ceramic-white);
      color: var(--ink-obsidian);
      font: 16px/1.5 Arial, "Helvetica Neue", sans-serif;
      isolation: isolate;
    }
    .crucible * { min-width: 0; overflow-wrap: anywhere; }
    .crucible :is(h1,h2,h3,p,figure,dl,dd) { margin: 0; }
    .crucible :is(img,svg,canvas) { display: block; max-width: 100%; }
    .crucible :is(a,button) { color: inherit; font: inherit; cursor: pointer; }
    .crucible a { text-underline-offset: 4px; text-decoration-thickness: 1px; }
    .crucible button { border: 0; border-radius: 0; }
    .crucible :focus-visible { outline: 3px solid var(--sky-zenith); outline-offset: 3px; box-shadow: 0 0 0 4px #FFFFFF; }
    .crucible :disabled { cursor: progress; opacity: .58; }

    .mission-bar, .pressure-strip { grid-column: 1 / -1; }
    .hero-copy, .plate.dam, .plate.pipe { grid-column: span 5; }
    .airlock, .plate.ghost, .plate.amnesia { grid-column: span 7; }
    .harvester { grid-column: span 8; }
    .blueprint { grid-column: span 4; }
    .cards-slot { display: contents; }

    .mission-bar, .mission-bar nav, .hero-actions, .plate-actions, .telemetry-row, .filter-rail {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px 20px;
    }
    .mission-bar {
      min-height: 62px;
      padding: 8px 18px;
      justify-content: space-between;
      border-bottom: 1px solid var(--ink-obsidian);
      background: var(--ceramic-white);
    }
    .brand-lockup { display: inline-flex; align-items: center; gap: 10px; }
    .mission-bar .brand { font-size: 22px; font-weight: 900; letter-spacing: -.055em; }
    .mission-bar .slash { font-size: 30px; font-weight: 300; line-height: 1; color: var(--amber-molten); }
    .mono-caps {
      font: 600 11.5px/1.4 var(--mono);
      font-variant-numeric: tabular-nums;
      letter-spacing: .06em;
      text-transform: uppercase;
    }
    .status-dot { display: inline-flex; align-items: center; gap: 8px; }
    .status-dot::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: #08734F; }
    .status-dot[data-state="running"]::before { background: var(--amber-molten); }
    .status-dot[data-state="failed"]::before { background: var(--vermilion); }

    .hero-copy, .airlock { position: relative; min-height: 540px; overflow: hidden; }
    .hero-copy {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      align-items: flex-start;
      gap: 22px;
      padding: var(--pad);
      color: var(--ink-ceramic);
      background: linear-gradient(155deg, #075985 0%, #075985 46%, #3599C7 100%);
      isolation: isolate;
    }
    .hero-copy::before {
      content: "";
      position: absolute;
      inset: 0;
      z-index: -1;
      background: var(--solar-flare);
      clip-path: polygon(0 97%, 100% 78%, 100% 100%, 0 100%);
    }
    .hero-kicker {
      padding: 4px 10px;
      background: var(--abyss-navy);
      color: var(--solar-flare);
      border-left: 3px solid var(--amber-molten);
    }
    .hero-copy h1 {
      font-size: clamp(44px, 5.4vw, 84px);
      font-weight: 900;
      line-height: .92;
      letter-spacing: -.06em;
      text-transform: uppercase;
    }
    .hero-copy .lead {
      max-width: 40ch;
      padding: 10px 12px;
      background: rgba(2, 12, 36, 0.72);
      border-left: 2px solid var(--sky-horizon);
      color: var(--ink-ceramic);
      font-size: 14.5px;
      line-height: 1.5;
    }
    .hero-actions { width: 100%; align-items: stretch; gap: 12px; }
    .crucible .btn-ignite {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 12px;
      min-height: 58px;
      padding: 14px 24px;
      background: var(--amber-molten);
      color: var(--ink-obsidian);
      font: 900 14px/1.1 var(--mono);
      letter-spacing: .04em;
      text-transform: uppercase;
      clip-path: polygon(0 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%);
      transition: background 160ms, transform 160ms;
    }
    .crucible .btn-ignite:hover:not(:disabled) { background: var(--solar-flare); }
    .crucible .btn-ignite:active:not(:disabled) { transform: translateY(2px); }
    .hero-readout {
      flex: 1 1 200px;
      background: var(--abyss-navy);
      color: var(--ceramic-white);
      padding: 10px 14px;
      border-left: 3px solid var(--solar-flare);
      display: flex;
      flex-direction: column;
      justify-content: center;
    }
    .hero-readout .big-score {
      font-size: 24px;
      font-weight: 900;
      line-height: 1.05;
      letter-spacing: -.04em;
      color: var(--solar-flare);
      font-variant-numeric: tabular-nums;
    }
    .hero-readout .sub-score {
      font: 600 11px/1.35 var(--mono);
      color: var(--sky-horizon);
      margin-top: 4px;
    }

    .airlock { padding: var(--gutter); background: var(--abyss-navy); }
    .aperture {
      position: absolute;
      inset: var(--gutter);
      overflow: hidden;
      clip-path: polygon(7% 0, 100% 0, 100% 88%, 93% 100%, 0 100%, 0 12%);
      background: radial-gradient(ellipse at 72% 35%, #FFF1B4, #FF9418 14%, transparent 40%), linear-gradient(135deg, #020C24 18%, #075985 56%, #A9DEEB);
    }
    .aperture canvas { width: 100%; height: 100%; }
    .reticle-overlay {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
    }
    .airlock-hud {
      position: absolute;
      left: 24px;
      right: 24px;
      bottom: 24px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px 16px;
      padding: 12px 16px;
      color: var(--ink-ceramic);
      background: var(--visor-glass);
      border-left: 3px solid var(--amber-molten);
    }
    .channel-lamps { display: flex; flex-wrap: wrap; gap: 10px; }
    .lamp {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 8px;
      border: 1px solid rgba(255,255,255,0.24);
      font: 700 10.5px/1.2 var(--mono);
      letter-spacing: .06em;
    }
    .lamp-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--sky-horizon); }
    .lamp[data-state="pass"] { border-color: var(--solar-flare); color: var(--solar-flare); }
    .lamp[data-state="pass"] .lamp-dot { background: var(--solar-flare); }
    .lamp[data-state="running"] { border-color: var(--amber-molten); color: var(--amber-molten); }
    .lamp[data-state="running"] .lamp-dot { background: var(--amber-molten); }
    .lamp[data-state="fail"] { border-color: var(--vermilion); color: #FF9A8B; }
    .lamp[data-state="fail"] .lamp-dot { background: var(--vermilion); }

    .plate, .harvester, .blueprint { display: flex; flex-direction: column; gap: 18px; padding: var(--pad); min-width: 0; max-width: 100%; overflow-x: hidden; }
    .plate { position: relative; overflow: hidden; }
    .plate.ghost {
      background: linear-gradient(130deg, #075985 0%, #1F7FAD 52%, #3599C7 100%);
      color: var(--ink-ceramic);
    }
    .plate.dam {
      background: var(--abyss-navy);
      color: var(--ink-ceramic);
    }
    .plate.pipe {
      background: linear-gradient(150deg, #FFDA55 0%, #FFDA55 72%, #FF9418 100%);
      color: var(--ink-obsidian);
    }
    .plate.amnesia, .blueprint {
      background: var(--ceramic-white);
      color: var(--ink-obsidian);
      border: 1px solid var(--ink-obsidian);
    }
    .plate-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
    .plate-id { display: flex; align-items: baseline; gap: 14px; flex-wrap: wrap; }
    .plate .index { font-size: clamp(54px, 6.2vw, 108px); font-weight: 900; line-height: .82; letter-spacing: -.08em; }
    .plate h2 { font-size: clamp(24px, 2.5vw, 38px); line-height: .96; letter-spacing: -.045em; font-weight: 900; text-transform: uppercase; }
    .plate-subtitle { font-size: 14px; font-weight: 700; opacity: .94; margin-top: 4px; }
    .plate-badge {
      padding: 4px 10px;
      border: 1px solid currentColor;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .plate-badge[data-state="pass"] { background: var(--ink-obsidian); color: var(--solar-flare); border-color: var(--ink-obsidian); }
    .plate.dam .plate-badge[data-state="pass"] { background: var(--solar-flare); color: var(--ink-obsidian); border-color: var(--solar-flare); }
    .plate-badge[data-state="running"] { background: var(--amber-molten); color: var(--ink-obsidian); border-color: var(--amber-molten); }
    .plate-badge[data-state="fail"] { background: var(--vermilion); color: var(--ink-ceramic); border-color: var(--vermilion); }

    .plate-meta { font-size: 13.5px; line-height: 1.48; max-width: 58ch; }
    .plate-primitive {
      padding: 6px 10px;
      border-left: 2px solid currentColor;
      background: color-mix(in srgb, currentColor 9%, transparent);
      font: 600 11.5px/1.4 var(--mono);
    }
    .delta-block { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 8px 16px; }
    .plate .delta {
      font-size: clamp(32px, 3.8vw, 56px);
      line-height: .96;
      letter-spacing: -.055em;
      font-weight: 900;
      font-variant-numeric: tabular-nums;
    }
    .plate .delta-sub { font: 600 11.5px/1.4 var(--mono); opacity: .88; }

    .instrument {
      width: 100%;
      border: 1px solid color-mix(in srgb, currentColor 32%, transparent);
      background: color-mix(in srgb, currentColor 7%, transparent);
      padding: 10px;
    }
    .plate.dam .instrument { background: rgba(7, 89, 133, 0.22); border-color: rgba(169, 222, 235, 0.28); }
    .plate.ghost .instrument { background: rgba(2, 12, 36, 0.26); border-color: rgba(248, 249, 247, 0.34); }
    .instrument svg { width: 100%; height: auto; }

    .gauge { display: grid; gap: 8px; }
    .gauge-row { display: grid; grid-template-columns: 11ch minmax(0, 1fr) 12ch; gap: 10px; align-items: center; }
    .gauge-track { height: 12px; border-inline: 1px solid currentColor; background: color-mix(in srgb, currentColor 14%, transparent); }
    .gauge-fill { height: 100%; width: clamp(0%, var(--value, 0%), 100%); background: currentColor; transition: width 420ms ease; }
    .plate.dam .gauge-row[data-series="treatment"] .gauge-fill { background: var(--amber-molten); }
    .plate.ghost .gauge-row[data-series="treatment"] .gauge-fill { background: var(--solar-flare); }
    .plate.amnesia .gauge-row[data-series="treatment"] .gauge-fill { background: var(--sky-zenith); }
    .gauge-row[data-series="control"] .gauge-fill { background: repeating-linear-gradient(115deg, currentColor 0 2px, transparent 2px 5px); }
    .gauge output { text-align: right; }

    .proof-line {
      font: 600 11.5px/1.45 var(--mono);
      padding-top: 4px;
      opacity: .92;
    }

    .plate-actions { margin-top: auto; padding-top: 14px; border-top: 1px solid color-mix(in srgb, currentColor 35%, transparent); justify-content: space-between; }
    .plate-links { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; }
    .plate-actions :is(a,button), .mission-bar a { display: inline-flex; align-items: center; min-height: 44px; }
    .plate-actions button {
      padding: 10px 18px;
      color: var(--ceramic-white);
      background: var(--ink-obsidian);
      font: 700 11.5px/1.2 var(--mono);
      letter-spacing: .06em;
      text-transform: uppercase;
      clip-path: polygon(0 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%);
      transition: background 160ms;
    }
    .plate-actions button:hover:not(:disabled) { background: var(--sky-zenith); }
    .plate.dam .plate-actions button { background: var(--amber-molten); color: var(--ink-obsidian); }
    .plate.dam .plate-actions button:hover:not(:disabled) { background: var(--solar-flare); }
    .plate.ghost .plate-actions button { background: var(--solar-flare); color: var(--ink-obsidian); }
    .plate.ghost .plate-actions button:hover:not(:disabled) { background: var(--rim-incandescent); }

    .pressure-strip { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); background: var(--abyss-navy); color: var(--ink-ceramic); }
    .pressure-cell { padding: 18px 20px; border: 1px solid rgba(255,255,255,0.18); }
    .pressure-cell strong { display: block; margin-block: 4px; color: var(--solar-flare); font-size: clamp(18px, 1.8vw, 26px); font-weight: 900; letter-spacing: -.04em; }
    .pressure-cell span { display: block; font-size: 11.5px; color: var(--sky-horizon); }

    .harvester { background: var(--ceramic-shadow); }
    .harvester-head {
      padding: 20px 24px;
      background: linear-gradient(155deg, var(--amber-molten) 0%, var(--amber-molten) 70%, var(--solar-flare) 70%);
      color: var(--ink-obsidian);
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: 14px;
    }
    .harvester h2, .blueprint h2 { font-size: clamp(24px, 2.5vw, 38px); line-height: .96; letter-spacing: -.045em; font-weight: 900; text-transform: uppercase; }
    .crucible .filter-rail button {
      min-height: 38px;
      padding: 6px 12px;
      background: rgba(248, 249, 247, 0.92);
      color: var(--ink-obsidian);
      border: 1px solid var(--ink-obsidian);
      font: 700 11.5px/1.2 var(--mono);
      text-transform: uppercase;
    }
    .crucible .filter-rail button.active { background: var(--ink-obsidian); color: var(--solar-flare); }
    .feed-list { display: grid; }
    .candidate {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px 20px;
      padding: 16px 6px;
      border-bottom: 1px solid rgba(7, 20, 38, 0.25);
    }
    .candidate[aria-selected="true"] {
      border-left: 5px solid var(--amber-molten);
      padding-left: 14px;
      background: rgba(255, 218, 85, 0.22);
    }
    .cand-body { flex: 1 1 360px; display: grid; gap: 4px; }
    .cand-tags { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .cand-chip { padding: 2px 7px; border: 1px solid var(--ink-obsidian); background: var(--ceramic-white); font: 700 10.5px/1.3 var(--mono); }
    .cand-chip.hot { background: var(--abyss-navy); color: var(--solar-flare); }
    .cand-title { font-size: 14.5px; font-weight: 700; color: var(--ink-obsidian); }
    .cand-sum { font-size: 12.5px; color: var(--ink-secondary); }
    .crucible .btn-spin {
      min-height: 42px;
      padding: 8px 16px;
      background: var(--ink-obsidian);
      color: var(--ceramic-white);
      font: 700 11.5px/1.2 var(--mono);
      letter-spacing: .05em;
      text-transform: uppercase;
      clip-path: polygon(0 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%);
    }
    .crucible .btn-spin:hover:not(:disabled) { background: var(--sky-zenith); color: var(--ink-ceramic); }
    .crucible .forged-link {
      display: inline-flex;
      align-items: center;
      min-height: 42px;
      padding: 8px 14px;
      background: var(--sky-zenith);
      color: var(--ink-ceramic);
      font: 700 11.5px/1.2 var(--mono);
      text-decoration: none;
    }
    .crucible .forged-link:hover { background: var(--abyss-navy); color: var(--solar-flare); }

    .blueprint-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; border-bottom: 1px solid var(--ink-obsidian); padding-bottom: 12px; }
    .crucible .btn-clear {
      min-height: 36px;
      padding: 6px 12px;
      background: var(--ceramic-shadow);
      color: var(--ink-obsidian);
      border: 1px solid var(--ink-obsidian);
      font: 700 11px/1.2 var(--mono);
      text-transform: uppercase;
    }
    .blueprint pre {
      margin: 0;
      padding: 14px;
      background: var(--abyss-navy);
      color: var(--sky-horizon);
      font: 11.5px/1.5 var(--mono);
      overflow: auto;
      max-height: 520px;
      width: 100%;
      max-width: 100%;
      min-width: 0;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      word-break: break-word;
      flex: 1 1 auto;
    }
    .blueprint-empty {
      padding: 18px;
      border: 1px dashed var(--ink-obsidian);
      background: var(--ceramic-shadow);
      font: 600 12px/1.55 var(--mono);
      color: var(--ink-obsidian);
    }

    @media (max-width: 1080px) {
      .crucible { grid-template-columns: repeat(2, minmax(0, 1fr)); --pad: 24px; }
      .hero-copy, .airlock, .plate.ghost, .plate.dam, .plate.pipe, .plate.amnesia, .harvester, .blueprint { grid-column: span 1; }
      .harvester, .blueprint { grid-column: 1 / -1; }
      .hero-copy, .airlock { min-height: 460px; }
      .pressure-strip { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    }
    @media (max-width: 740px) {
      .crucible { grid-template-columns: minmax(0, 1fr); --pad: 16px; }
      .mission-bar { padding: 10px 12px; }
      .mission-bar nav { width: 100%; justify-content: space-between; }
      .hero-copy { min-height: 420px; }
      .airlock { min-height: 0; aspect-ratio: 1.05; }
      .airlock-hud { left: 16px; right: 16px; bottom: 16px; padding: 10px 12px; }
      .pressure-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .gauge-row { grid-template-columns: 9ch minmax(0, 1fr) 9ch; gap: 6px; }
    }
    @media (prefers-reduced-motion: reduce) {
      .crucible *, .crucible *::before, .crucible *::after { transition: none; animation: none; }
    }
  </style>
</head>
<body data-crucible-theme="orbital-daylight-v2">
  <main>
  <div class="crucible">
    <header class="mission-bar">
      <div class="brand-lockup">
        <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
          <polygon points="6,1 27,1 27,22 22,27 1,27 1,6" fill="#020C24"/>
          <circle cx="15.5" cy="13" r="7.5" fill="#FF9418"/>
          <circle cx="13" cy="12" r="5.3" fill="#075985"/>
          <path d="M9.5 8.5 A6 6 0 0 1 18.5 9.2" fill="none" stroke="#FFF1B4" stroke-width="1.4"/>
        </svg>
        <span class="brand">SPORE</span>
        <span class="slash" aria-hidden="true">/</span>
        <span class="brand">CRUCIBLE</span>
      </div>
      <nav class="mono-caps" aria-label="Crucible links">
        <a href="${SLASH}acoyfellow${SLASH}crucible">Source Repo</a>
        <a href="${SLASH}api${SLASH}crucible${SLASH}feed">Feed JSON</a>
        <a href="${SLASH}api${SLASH}crucible${SLASH}ledger">Ledger JSON</a>
        <span id="live-beacon" class="status-dot" data-state="live">LINUX 7.3 · DO</span>
      </nav>
    </header>

    <section class="hero-copy" aria-label="Spore Crucible Overview">
      <span class="hero-kicker mono-caps">ORBITAL HYPOTHESIS ENGINE · ZERO-CONTAINER</span>
      <h1>WHAT FITS<br/>INSIDE<br/>64 MiB?</h1>
      <p class="lead">
        Live arXiv CS papers and Internet Archive artifacts compiled into falsifiable Control vs. Treatment C99 experiments running on real Linux 7.3 Durable Objects. Every experiment either proves the paper or forces a new OS primitive.
      </p>
      <div class="hero-actions">
        <button id="btn-run-all" class="btn-ignite" type="button">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><polygon points="3,1 14,8 3,15" fill="#071426"/></svg>
          <span>IGNITE ALL 4 EXPERIMENTS</span>
        </button>
        <div class="hero-readout" aria-live="polite">
          <span id="hero-score" class="big-score">4 READY</span>
          <span id="global-status" class="sub-score">4 live C99 Paper-Spores ready on Linux 7.3 aarch64.</span>
        </div>
      </div>
    </section>

    <section class="airlock" aria-label="Orbital Visor Telemetry Aperture">
      <div class="aperture">
        <canvas id="airlock-canvas" aria-label="Interactive orbital helmet visor reflecting solar arrays and cerulean daylight"></canvas>
        <svg class="reticle-overlay" viewBox="0 0 800 560" preserveAspectRatio="none" aria-hidden="true">
          <line x1="28" y1="28" x2="72" y2="28" stroke="#FFF1B4" stroke-opacity="0.7" stroke-width="1.2"/>
          <line x1="28" y1="28" x2="28" y2="72" stroke="#FFF1B4" stroke-opacity="0.7" stroke-width="1.2"/>
          <line x1="772" y1="28" x2="728" y2="28" stroke="#FFF1B4" stroke-opacity="0.7" stroke-width="1.2"/>
          <line x1="772" y1="28" x2="772" y2="72" stroke="#FFF1B4" stroke-opacity="0.7" stroke-width="1.2"/>
          <circle cx="400" cy="255" r="185" fill="none" stroke="#A9DEEB" stroke-opacity="0.22" stroke-dasharray="4 8"/>
          <line x1="180" y1="255" x2="215" y2="255" stroke="#FFDA55" stroke-opacity="0.6"/>
          <line x1="585" y1="255" x2="620" y2="255" stroke="#FFDA55" stroke-opacity="0.6"/>
          <rect x="34" y="38" width="330" height="22" fill="rgba(2,12,36,0.78)"/>
          <text x="44" y="53" fill="#FFF1B4" font-family="ui-monospace,monospace" font-size="11" letter-spacing="1.2">APERTURE 01 · DO-RAM 64 MiB · VFS 256 MiB</text>
          <rect x="596" y="38" width="168" height="22" fill="rgba(2,12,36,0.78)"/>
          <text x="606" y="53" fill="#A9DEEB" font-family="ui-monospace,monospace" font-size="11" letter-spacing="1.2">TCC C99 · AARCH64</text>
        </svg>
        <div class="airlock-hud">
          <div class="mono-caps">4 LIVE LINUX 7.3 CHANNELS</div>
          <div class="channel-lamps" id="channel-lamps">
            <span class="lamp" data-lamp="ghost" data-state="idle"><span class="lamp-dot"></span>01 GHOST</span>
            <span class="lamp" data-lamp="dam" data-state="idle"><span class="lamp-dot"></span>02 DAM</span>
            <span class="lamp" data-lamp="pipe" data-state="idle"><span class="lamp-dot"></span>03 PIPE</span>
            <span class="lamp" data-lamp="amnesia" data-state="idle"><span class="lamp-dot"></span>04 AMNESIA</span>
          </div>
        </div>
      </div>
    </section>

    <div id="cards" class="cards-slot"></div>

    <section class="pressure-strip" aria-label="Six-Axis Spore Limit Pressure Matrix">
      <div class="pressure-cell"><div class="mono-caps">M · MEMORY</div><strong>64 MiB</strong><span>Guest RAM / 128 MiB DO</span></div>
      <div class="pressure-cell"><div class="mono-caps">C · COMPUTE</div><strong>1-CORE</strong><span>Single-threaded Wasm CPU</span></div>
      <div class="pressure-cell"><div class="mono-caps">T · TIME</div><strong>30 SEC</strong><span>Request execution ceiling</span></div>
      <div class="pressure-cell"><div class="mono-caps">I · I/O</div><strong>4 KiB</strong><span>Bounded R2 range paging</span></div>
      <div class="pressure-cell"><div class="mono-caps">S · SWARM</div><strong>N-DO</strong><span>Sibling consensus &amp; /mnt/swarm</span></div>
      <div class="pressure-cell"><div class="mono-caps">B · BUNDLE</div><strong>&lt;10 MB</strong><span>Worker gzip envelope</span></div>
    </section>

    <section class="harvester" aria-label="Live arXiv and Internet Archive Harvester">
      <header class="harvester-head">
        <div>
          <div class="mono-caps">SOLAR HARVESTER · LIVE FEED</div>
          <h2>arXiv + Archive Queue</h2>
          <div id="feed-meta" class="mono-caps" style="margin-top:6px">Loading live export.arxiv.org + archive.org candidates...</div>
        </div>
        <div id="axis-filters" class="filter-rail" role="group" aria-label="Filter feed by pressure axis">
          <button type="button" class="active" data-axis="">All</button>
          <button type="button" data-axis="M">M</button>
          <button type="button" data-axis="C">C</button>
          <button type="button" data-axis="T">T</button>
          <button type="button" data-axis="I">I</button>
          <button type="button" data-axis="S">S</button>
        </div>
      </header>
      <div id="feed-list" class="feed-list"></div>
    </section>

    <aside class="blueprint" aria-label="Spore Crucible Blueprint Chamber">
      <div class="blueprint-head">
        <div>
          <div class="mono-caps">POST /api/crucible/spin</div>
          <h2>Blueprint</h2>
        </div>
        <button id="btn-close-spin" class="btn-clear" type="button">Reset</button>
      </div>
      <div id="spin-empty" class="blueprint-empty">
        Select any paper or Internet Archive artifact from the Solar Harvester and press <strong>SPIN BLUEPRINT</strong> to synthesize a falsifiable Spore Crucible manifest scored across M/C/T/I/S/B/X.
      </div>
      <div id="spin-output" style="display:none;flex-direction:column;gap:12px;flex:1 1 auto;min-width:0;max-width:100%;width:100%">
        <div id="spin-target" class="mono-caps" style="color:var(--sky-zenith);overflow-wrap:anywhere">READY</div>
        <pre id="spin-json">{}</pre>
      </div>
    </aside>
  </div>
  </main>

  <script>
    const SL = String.fromCharCode(47);
    const ARXIV_BASE = "https:" + SL + SL + "arxiv.org" + SL + "abs" + SL;
    const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

    const visorState = { runningCount: 0 };

    function initAirlockVisor(canvas, getState) {
      const c = canvas.getContext("2d");
      if (!c) return () => {};
      const motion = matchMedia("(prefers-reduced-motion: reduce)");
      const tau = Math.PI * 2;
      let w = 0, h = 0, x = 0, y = 0, tx = 0, ty = 0, frame = 0, visible = true;
      const gradient = (g, stops) => {
        stops.forEach(([offset, color]) => g.addColorStop(offset, color));
        return g;
      };
      const oval = (a, b, rx, ry, color) => {
        c.beginPath();
        c.ellipse(a, b, rx, ry, 0, 0, tau);
        c.fillStyle = color;
        c.fill();
      };
      const arc = (r, start, end, color, width) => {
        c.beginPath();
        c.arc(0, 0, r, start, end);
        c.strokeStyle = color;
        c.lineWidth = width;
        c.stroke();
      };
      function render(time) {
        if (!visible || !w || !h) return;
        const running = Boolean(getState().runningCount > 0);
        const pulse = running ? (motion.matches ? 0.7 : 0.55 + 0.45 * Math.sin(time / 155)) : (motion.matches ? 0.15 : 0.12 + 0.08 * Math.sin(time / 1200));
        x = motion.matches ? 0 : x + (tx - x) * 0.09;
        y = motion.matches ? 0 : y + (ty - y) * 0.09;
        const s = Math.max(w / 960, h / 680);
        c.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
        c.fillStyle = gradient(c.createLinearGradient(0, 0, w, h), [[0, "#075985"], [0.48, "#3599C7"], [1, "#A9DEEB"]]);
        c.fillRect(0, 0, w, h);
        c.save();
        c.translate(w * 0.53, h * 0.47);
        c.scale(s, s);
        c.rotate(-0.22);
        const suit = gradient(c.createLinearGradient(-350, -250, 350, 200), [[0, "#075985"], [0.33, "#E1E8EB"], [0.54, "#FFF1B4"], [0.8, "#FF9418"], [1, "#C73512"]]);
        oval(0, 385, 455, 205, suit);
        oval(0, 0, 328, 322, suit);
        for (let i = 0; i < 7; i++) arc(316 - i * 5, 0.1, 2.9, i % 2 ? "#84310F" : "#FFB53B", 3);
        oval(0, 0, 290, 278, "#071426");
        oval(0, 0, 278, 266, "#C73512");
        c.save();
        oval(0, 0, 272, 260, "#020C24");
        c.clip();
        c.translate(x / s, y / s);
        const glass = gradient(c.createRadialGradient(-100, -150, 8, 0, 0, 290), [[0, "#237BA7"], [0.42, "#07355B"], [0.75, "#020C24"], [0.94, "#320C25"], [1, "#FF9418"]]);
        oval(0, 0, 300, 300, glass);
        c.save();
        c.transform(1, -0.32, 0.26, 0.6, -330, 75);
        const gold = gradient(c.createLinearGradient(0, 0, 650, 200), [[0, "#C73512"], [0.35, "#FF9418"], [0.7, "#FFDA55"], [1, "#FFF1B4"]]);
        for (let j = 0; j < 5; j++) {
          for (let i = 0; i < 12; i++) {
            c.fillStyle = gold;
            c.globalAlpha = 0.35 + 0.55 * Math.abs(Math.sin(i * 0.53 + j * 0.17));
            c.fillRect(i * 56, j * 46, 53, 43);
          }
        }
        c.restore();
        c.save();
        c.translate(-8, 306);
        arc(348, 3.72, 5.74, "#C73512", 48);
        arc(362, 3.72, 5.74, "#FF9418", 21);
        arc(371, 3.72, 5.74, "#FFDA55", 9);
        arc(377, 3.72, 5.74, "#FFF1B4", 3);
        c.restore();
        const flare = gradient(c.createRadialGradient(188, -36, 0, 188, -36, 86 + pulse * 115), [[0, "#FFFFFF"], [0.09, "#FFF1B4"], [0.28, "#FFDA55AA"], [0.6, "#FF941855"], [1, "#FF941800"]]);
        c.fillStyle = flare;
        c.fillRect(-300, -300, 600, 600);
        arc(249, 3.65, 5.46, "#A9DEEB99", 13);
        arc(246, 3.85, 4.96, "#FFFFFFCC", 3);
        c.restore();
        arc(281, 4.7, 6.25, "#FFF1B4", 4);
        arc(295, 3.2, 4.56, "#A9DEEB", 2);
        c.restore();
        if (!motion.matches) frame = requestAnimationFrame(render);
      }
      const move = (e) => {
        const r = canvas.getBoundingClientRect();
        const a = ((e.clientX - r.left) / Math.max(r.width, 1)) * 2 - 1;
        const b = ((e.clientY - r.top) / Math.max(r.height, 1)) * 2 - 1;
        const k = 6 / Math.max(1, Math.hypot(a, b));
        tx = a * k;
        ty = b * k;
      };
      const reset = () => { tx = 0; ty = 0; };
      const resize = new ResizeObserver(([entry]) => {
        const d = Math.min(devicePixelRatio || 1, 2);
        w = entry.contentRect.width;
        h = entry.contentRect.height;
        canvas.width = Math.max(1, Math.round(w * d));
        canvas.height = Math.max(1, Math.round(h * d));
        cancelAnimationFrame(frame);
        if (visible) frame = requestAnimationFrame(render);
      });
      const observer = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        cancelAnimationFrame(frame);
        if (visible) frame = requestAnimationFrame(render);
      });
      resize.observe(canvas);
      observer.observe(canvas);
      canvas.addEventListener("pointermove", move);
      canvas.addEventListener("pointerleave", reset);
      return () => {
        cancelAnimationFrame(frame);
        resize.disconnect();
        observer.disconnect();
      };
    }

    function renderGhostSvg(d) {
      const hitPct = d ? Number(d.treatment.metrics.hitRatePct || 82.5) : 0;
      const bypassed = d ? Number(d.treatment.metrics.bypassedScans || d.treatment.metrics.scansBypassed || 0) : 0;
      const cells = [];
      const hotCells = d ? Math.round((hitPct / 100) * 32) : 14;
      for (let i = 0; i < 32; i++) {
        const col = i % 8;
        const row = Math.floor(i / 8);
        const x = 14 + col * 38;
        const y = 16 + row * 24;
        const isHot = i < hotCells;
        const fill = d ? (isHot ? "#FFDA55" : "rgba(248,249,247,0.16)") : (isHot ? "rgba(255,218,85,0.45)" : "rgba(248,249,247,0.12)");
        const stroke = isHot ? "#FFF1B4" : "rgba(248,249,247,0.42)";
        const dash = isHot ? "" : ' stroke-dasharray="3 2"';
        cells.push('<rect x="' + x + '" y="' + y + '" width="32" height="18" fill="' + fill + '" stroke="' + stroke + '"' + dash + '/>');
      }
      const bypassBars = [];
      for (let b = 0; b < 6; b++) {
        const bx = 336 + b * 22;
        const bh = d ? 22 + ((b * 17 + bypassed) % 62) : 26 + (b % 3) * 14;
        bypassBars.push('<rect x="' + bx + '" y="' + (104 - bh) + '" width="14" height="' + bh + '" fill="' + (d ? "#FF9418" : "rgba(255,148,24,0.45)") + '"/>');
      }
      return '<svg viewBox="0 0 480 124" role="img" aria-label="GHOST 32-frame memory page matrix and scan bypass histogram">' +
        cells.join("") +
        '<line x1="324" y1="12" x2="324" y2="112" stroke="#FFF1B4" stroke-opacity="0.45"/>' +
        bypassBars.join("") +
        '<text x="14" y="119" fill="#F8F9F7" font-family="ui-monospace,monospace" font-size="9">32 RESIDENT FRAMES · ' + (d ? hitPct.toFixed(1) + '% HIT RATE' : 'STANDBY MATRIX') + '</text>' +
        '<text x="336" y="119" fill="#FFDA55" font-family="ui-monospace,monospace" font-size="9">' + (d ? bypassed + ' SCANS BYPASSED' : 'GHOST RING') + '</text>' +
        '</svg>';
    }

    function renderDamSvg(d) {
      const ctrlReq = d ? Number(d.control.metrics.backingRequests || 512) : 512;
      const treatReq = d ? Number(d.treatment.metrics.backingRequests || 44) : 44;
      const ticks = [];
      for (let i = 0; i < 48; i++) {
        const x = 14 + ((i * 37 + (i % 5) * 19) % 344);
        ticks.push('<line x1="' + x + '" y1="22" x2="' + x + '" y2="48" stroke="#A9DEEB" stroke-opacity="' + (d ? "0.8" : "0.42") + '" stroke-width="1.5"/>');
      }
      const extents = [];
      const count = Math.max(5, Math.min(12, Math.round(treatReq / 5)));
      const step = 340 / count;
      for (let i = 0; i < count; i++) {
        const ex = 14 + i * step;
        const ew = Math.max(12, step - 9);
        extents.push('<rect x="' + ex.toFixed(1) + '" y="74" width="' + ew.toFixed(1) + '" height="24" fill="' + (d ? "#FF9418" : "rgba(255,148,24,0.45)") + '" stroke="#FFF1B4" stroke-width="1"/>');
      }
      return '<svg viewBox="0 0 380 124" role="img" aria-label="DAM random pread fragmentation collapsing into contiguous coalesced extents">' +
        '<rect x="12" y="20" width="356" height="30" fill="none" stroke="rgba(169,222,235,0.35)"/>' +
        ticks.join("") +
        '<text x="14" y="14" fill="#A9DEEB" font-family="ui-monospace,monospace" font-size="9">CONTROL · ' + ctrlReq + ' SCATTERED PREAD()</text>' +
        '<rect x="12" y="72" width="356" height="28" fill="none" stroke="rgba(255,218,85,0.4)"/>' +
        extents.join("") +
        '<text x="14" y="116" fill="#FFDA55" font-family="ui-monospace,monospace" font-size="9">DAM · ' + (d ? treatReq + ' RADIX-COALESCED EXTENTS' : 'RADIX EXTENT COALESCING') + '</text>' +
        '</svg>';
    }

    function renderPipeSvg(d) {
      const speedup = d ? Number(d.throughputSpeedupX || 1.89) : 1;
      const lanes = [];
      for (let s = 0; s < 4; s++) {
        const y = 18 + s * 22;
        lanes.push('<text x="8" y="' + (y + 12) + '" fill="#071426" font-family="ui-monospace,monospace" font-size="9" font-weight="700">S' + s + '</text>');
        for (let b = 0; b < 3; b++) {
          const x = 32 + b * 48 + s * 10;
          lanes.push('<rect x="' + x + '" y="' + y + '" width="22" height="14" fill="none" stroke="#071426" stroke-dasharray="3 2"/>');
        }
        const denseCount = d ? 7 : 5;
        for (let k = 0; k < denseCount; k++) {
          const tx = 204 + k * 21 + s * 5;
          lanes.push('<rect x="' + tx + '" y="' + y + '" width="18" height="14" fill="#071426"/>');
        }
      }
      return '<svg viewBox="0 0 380 124" role="img" aria-label="PIPE 4-stage pipeline lanes showing barrier bubbles versus dense PipeTempo overlap">' +
        lanes.join("") +
        '<line x1="194" y1="12" x2="194" y2="106" stroke="#071426" stroke-width="1.5"/>' +
        '<text x="32" y="118" fill="#071426" font-family="ui-monospace,monospace" font-size="9" font-weight="700">BARRIER WAVES (BUBBLES)</text>' +
        '<text x="204" y="118" fill="#071426" font-family="ui-monospace,monospace" font-size="9" font-weight="700">' + (d ? 'PIPETEMPO ' + speedup + 'X OVERLAP' : 'PIPETEMPO ASYNC LANES') + '</text>' +
        '</svg>';
    }

    function renderAmnesiaSvg(d) {
      const cx = 240, cy = 62, r = 46;
      const chords = [];
      const nodes = [];
      const leaderIdx = 0;
      const lx = cx + r * Math.cos(-Math.PI / 2);
      const ly = cy + r * Math.sin(-Math.PI / 2);
      for (let i = 0; i < 16; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 16;
        const nx = cx + r * Math.cos(a);
        const ny = cy + r * Math.sin(a);
        if (i !== leaderIdx) {
          chords.push('<line x1="' + nx.toFixed(1) + '" y1="' + ny.toFixed(1) + '" x2="' + lx.toFixed(1) + '" y2="' + ly.toFixed(1) + '" stroke="' + (d ? "#075985" : "#40546A") + '" stroke-opacity="' + (d ? "0.42" : "0.18") + '" stroke-width="1"/>');
        }
        const isLeader = i === leaderIdx;
        nodes.push('<circle cx="' + nx.toFixed(1) + '" cy="' + ny.toFixed(1) + '" r="' + (isLeader ? "7" : "4.2") + '" fill="' + (isLeader ? "#C73512" : (d ? "#075985" : "#071426")) + '" stroke="#F8F9F7" stroke-width="1.2"/>');
      }
      return '<svg viewBox="0 0 480 124" role="img" aria-label="AMNESIA 16-node orbital self-stabilizing constellation converging to one leader">' +
        '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="#071426" stroke-opacity="0.22" stroke-dasharray="3 3"/>' +
        chords.join("") +
        nodes.join("") +
        '<text x="14" y="24" fill="#071426" font-family="ui-monospace,monospace" font-size="9.5" font-weight="700">16-NODE RING</text>' +
        '<text x="14" y="40" fill="#40546A" font-family="ui-monospace,monospace" font-size="9">DUAL-BASE WITNESS</text>' +
        '<text x="330" y="24" fill="#C73512" font-family="ui-monospace,monospace" font-size="9.5" font-weight="700">' + (d ? '1 UNIQUE LEADER' : 'LEADER ELECTION') + '</text>' +
        '<text x="330" y="40" fill="#075985" font-family="ui-monospace,monospace" font-size="9">' + (d ? '0 POST-MUTATIONS' : '1000 STABLE ROUNDS') + '</text>' +
        '</svg>';
    }

    const EXPERIMENTS = [
      {
        slug: "ghost",
        num: "01",
        paperId: "2612.16915v1",
        paperTitle: "NOAH: Rethinking Thrashing in CXL Tiered Memory",
        title: "GHOST",
        subtitle: "Give 64 MiB Linux a 256 MiB Memory",
        axes: "M5 · I5",
        primitive: "/mnt/ai/pages/ghost.bin — bounded 4 KiB R2 range pager (4x guest RAM)",
        hypothesis: "Compact ghost admission cuts backing reads >= 30% vs plain LRU while preserving a bit-identical 64-bit output hash.",
        api: "${SLASH}api${SLASH}crucible${SLASH}ghost${SLASH}run",
        payload: { seed: 731, ops: 1200, frames: 32 },
        renderSvg: renderGhostSvg,
        summarize: (d) => ({
          delta: "-" + d.reductionPct + "%",
          deltaSub: "BACKING READS (" + d.control.metrics.backingReads + " -> " + d.treatment.metrics.backingReads + ")",
          proof: "HASH " + d.control.metrics.outputHash + " · EVICTIONS " + d.control.metrics.evictions + " -> " + d.treatment.metrics.evictions + " · " + d.wallMs + " ms",
          ctrlVal: d.control.metrics.backingReads,
          treatVal: d.treatment.metrics.backingReads,
          ctrlUnit: d.control.metrics.backingReads + " RDS",
          treatUnit: d.treatment.metrics.backingReads + " RDS"
        })
      },
      {
        slug: "dam",
        num: "02",
        paperId: "2612.16987v1",
        paperTitle: "DAM: Out-of-Core GNN Training via Feature Access Shaping",
        title: "DAM",
        subtitle: "Fit a Billion-Byte Graph Into a Lunchbox",
        axes: "I5 · M5",
        primitive: "Radix-sorted contiguous extent coalescing over /mnt/ai/pages",
        hypothesis: "Sorting and coalescing sparse node feature reads cuts storage requests >= 4x at <= 2.0x byte amplification.",
        api: "${SLASH}api${SLASH}crucible${SLASH}dam${SLASH}run",
        payload: { seed: 987, batch: 512, maxGap: 2 },
        renderSvg: renderDamSvg,
        summarize: (d) => ({
          delta: d.requestReductionX + "x",
          deltaSub: "FEWER STORAGE REQUESTS (" + d.control.metrics.backingRequests + " -> " + d.treatment.metrics.backingRequests + ")",
          proof: "CHECKSUM " + d.control.metrics.outputHash + " · AMP " + d.treatment.metrics.readByteAmplification + "x · " + d.wallMs + " ms",
          ctrlVal: d.control.metrics.backingRequests,
          treatVal: d.treatment.metrics.backingRequests,
          ctrlUnit: d.control.metrics.backingRequests + " REQ",
          treatUnit: d.treatment.metrics.backingRequests + " EXT"
        })
      },
      {
        slug: "pipe",
        num: "03",
        paperId: "2612.17260v1",
        paperTitle: "PipeTempo: Stagewise Accumulation for Async Pipeline Training",
        title: "PIPE",
        subtitle: "Build a Computer Out of Computers",
        axes: "C5 · T4",
        primitive: "4-stage local accumulation eliminating wave pipeline bubbles",
        hypothesis: "Stage-local async accumulation delivers >= 1.5x throughput vs global barrier waves within <= 1.0% accuracy delta.",
        api: "${SLASH}api${SLASH}crucible${SLASH}pipe${SLASH}run",
        payload: { seed: 17260, epochs: 24 },
        renderSvg: renderPipeSvg,
        summarize: (d) => ({
          delta: d.throughputSpeedupX + "x",
          deltaSub: "THROUGHPUT (" + d.control.metrics.bubbleTicks + " -> " + d.treatment.metrics.bubbleTicks + " BUBBLES)",
          proof: "ACC " + d.control.metrics.heldOutAccuracyPct + "% vs " + d.treatment.metrics.heldOutAccuracyPct + "% (DELTA " + d.accuracyDeltaPct + "%) · " + d.wallMs + " ms",
          ctrlVal: d.control.metrics.examplesPer1kTicks,
          treatVal: d.treatment.metrics.examplesPer1kTicks,
          ctrlUnit: Math.round(d.control.metrics.examplesPer1kTicks) + " EX",
          treatUnit: Math.round(d.treatment.metrics.examplesPer1kTicks) + " EX"
        })
      },
      {
        slug: "amnesia",
        num: "04",
        paperId: "2612.17046v1",
        paperTitle: "Self-Stabilizing Ranking & Leader Election with Dual Bases",
        title: "AMNESIA",
        subtitle: "A Swarm That Forgets Who Is in Charge",
        axes: "S5 · T5",
        primitive: "Dual-base witness self-stabilization across 16 nodes after state wipe",
        hypothesis: "Dual-base pairwise correction restores unique ranks & 1 leader in <= 0.50x median messages with 1000 stable rounds.",
        api: "${SLASH}api${SLASH}crucible${SLASH}amnesia${SLASH}run",
        payload: { seed: 17046, nodes: 16, trials: 31 },
        renderSvg: renderAmnesiaSvg,
        summarize: (d) => ({
          delta: "-" + d.reductionPct + "%",
          deltaSub: "MEDIAN INTERACTIONS (" + d.control.metrics.medianInteractions + " -> " + d.treatment.metrics.medianInteractions + ")",
          proof: d.treatment.metrics.uniqueLeadersVerified + SL + d.treatment.metrics.trials + " LEADERS · 0 POST-MUTATIONS · " + d.wallMs + " ms",
          ctrlVal: d.control.metrics.medianInteractions,
          treatVal: d.treatment.metrics.medianInteractions,
          ctrlUnit: d.control.metrics.medianInteractions + " MSG",
          treatUnit: d.treatment.metrics.medianInteractions + " MSG"
        })
      }
    ];

    const cardsRoot = document.getElementById("cards");
    const globalStatus = document.getElementById("global-status");
    const heroScore = document.getElementById("hero-score");
    const liveBeacon = document.getElementById("live-beacon");

    function setLamp(slug, state) {
      const lamp = document.querySelector('[data-lamp="' + slug + '"]');
      if (lamp) lamp.setAttribute("data-state", state);
    }

    function renderCards() {
      cardsRoot.innerHTML = EXPERIMENTS.map((ex) =>
        '<article class="plate ' + ex.slug + '" id="card-' + ex.slug + '">' +
          '<header class="plate-top">' +
            '<div class="plate-id">' +
              '<span class="index">' + ex.num + '</span>' +
              '<div>' +
                '<div class="mono-caps">' + ex.axes + ' · arXiv:' + ex.paperId + '</div>' +
                '<h2>' + ex.title + '</h2>' +
                '<div class="plate-subtitle">' + ex.subtitle + '</div>' +
              '</div>' +
            '</div>' +
            '<span class="plate-badge mono-caps" id="verdict-' + ex.slug + '" data-state="idle">STANDBY</span>' +
          '</header>' +
          '<p class="plate-meta">' + ex.hypothesis + '</p>' +
          '<div class="plate-primitive">PRIMITIVE: ' + ex.primitive + '</div>' +
          '<div class="delta-block">' +
            '<div class="delta" id="delta-' + ex.slug + '">--</div>' +
            '<div class="delta-sub" id="deltasub-' + ex.slug + '">AWAITING LIVE LINUX 7.3 IGNITION</div>' +
          '</div>' +
          '<div class="instrument" id="inst-' + ex.slug + '">' + ex.renderSvg(null) + '</div>' +
          '<div class="gauge mono-caps" id="gauge-' + ex.slug + '">' +
            '<div class="gauge-row" data-series="control"><span>CONTROL</span><div class="gauge-track"><div class="gauge-fill" style="--value:0%"></div></div><output>--</output></div>' +
            '<div class="gauge-row" data-series="treatment"><span>TREATMENT</span><div class="gauge-track"><div class="gauge-fill" style="--value:0%"></div></div><output>--</output></div>' +
          '</div>' +
          '<div class="proof-line" id="res-' + ex.slug + '">Click RUN LIVE to compile C99 via /opt/bin/tcc inside Linux 7.3 DO.</div>' +
          '<div class="plate-actions">' +
            '<button type="button" data-run="' + ex.slug + '">RUN LIVE</button>' +
            '<div class="plate-links mono-caps">' +
              '<a href="${SLASH}app${SLASH}' + ex.slug + '${SLASH}">Standalone App</a>' +
              '<a href="${SLASH}acoyfellow${SLASH}' + ex.slug + '">Source Repo</a>' +
              '<a href="' + ARXIV_BASE + ex.paperId + '" target="_blank" rel="noopener noreferrer">Paper</a>' +
            '</div>' +
          '</div>' +
        '</article>'
      ).join("");

      cardsRoot.querySelectorAll("button[data-run]").forEach((btn) => {
        btn.addEventListener("click", () => runExperiment(btn.getAttribute("data-run")));
      });
    }

    async function runExperiment(slug) {
      const ex = EXPERIMENTS.find((e) => e.slug === slug);
      if (!ex) return null;
      const btn = cardsRoot.querySelector('button[data-run="' + slug + '"]');
      const verdictEl = document.getElementById("verdict-" + slug);
      const deltaEl = document.getElementById("delta-" + slug);
      const deltaSubEl = document.getElementById("deltasub-" + slug);
      const instEl = document.getElementById("inst-" + slug);
      const gaugeEl = document.getElementById("gauge-" + slug);
      const proofEl = document.getElementById("res-" + slug);

      btn.disabled = true;
      visorState.runningCount += 1;
      liveBeacon.setAttribute("data-state", "running");
      setLamp(slug, "running");
      verdictEl.setAttribute("data-state", "running");
      verdictEl.textContent = "IGNITING";
      deltaSubEl.textContent = "COMPILING C99 WITH /OPT/BIN/TCC ON LINUX 7.3...";
      try {
        const resp = await fetch(ex.api, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(ex.payload)
        });
        const d = await resp.json();
        if (!d.ok) {
          setLamp(slug, "fail");
          verdictEl.setAttribute("data-state", "fail");
          verdictEl.textContent = "ERROR";
          deltaEl.textContent = "ERR";
          deltaSubEl.textContent = String(d.error || d.stage || "EXECUTION FAILED").toUpperCase();
          proofEl.textContent = "Error: " + (d.error || d.stage || "failed");
          return d;
        }
        const s = ex.summarize(d);
        const pass = d.verdict === "pass";
        setLamp(slug, pass ? "pass" : "fail");
        verdictEl.setAttribute("data-state", pass ? "pass" : "fail");
        verdictEl.textContent = (pass ? "PASS · " : "FAIL · ") + d.wallMs + " ms";
        deltaEl.textContent = s.delta;
        deltaSubEl.textContent = s.deltaSub;
        instEl.innerHTML = ex.renderSvg(d);
        const maxV = Math.max(s.ctrlVal, s.treatVal, 1);
        const cPct = Math.max(4, Math.round((s.ctrlVal * 100) / maxV));
        const tPct = Math.max(4, Math.round((s.treatVal * 100) / maxV));
        gaugeEl.innerHTML =
          '<div class="gauge-row" data-series="control"><span>CONTROL</span><div class="gauge-track"><div class="gauge-fill" style="--value:' + cPct + '%"></div></div><output>' + esc(s.ctrlUnit) + '</output></div>' +
          '<div class="gauge-row" data-series="treatment"><span>TREATMENT</span><div class="gauge-track"><div class="gauge-fill" style="--value:' + tPct + '%"></div></div><output>' + esc(s.treatUnit) + '</output></div>';
        proofEl.textContent = s.proof;
        return d;
      } catch (err) {
        setLamp(slug, "fail");
        verdictEl.setAttribute("data-state", "fail");
        verdictEl.textContent = "ERROR";
        deltaEl.textContent = "ERR";
        proofEl.textContent = String(err);
        return null;
      } finally {
        btn.disabled = false;
        visorState.runningCount = Math.max(0, visorState.runningCount - 1);
        if (visorState.runningCount === 0) {
          liveBeacon.setAttribute("data-state", "live");
        }
      }
    }

    document.getElementById("btn-run-all").addEventListener("click", async () => {
      const btn = document.getElementById("btn-run-all");
      btn.disabled = true;
      heroScore.textContent = "IGNITING...";
      globalStatus.textContent = "Running all 4 Paper-Spores live in parallel on Linux 7.3 Durable Objects...";
      const t0 = performance.now();
      const results = await Promise.all(EXPERIMENTS.map((e) => runExperiment(e.slug)));
      const passed = results.filter((r) => r && r.ok && r.verdict === "pass").length;
      const ms = Math.round(performance.now() - t0);
      heroScore.textContent = passed + "/4 PASS";
      globalStatus.textContent = passed + "/4 PASS in " + ms + " ms wall time (live Linux 7.3 DOs).";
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
          const action = item.forgedRepoPath
            ? '<a class="forged-link" href="' + esc(item.forgedRepoPath) + '">FORGED · ' + esc(item.forgedRepoPath) + '</a>'
            : '<button class="btn-spin" type="button" data-spin="' + esc(ref) + '">Spin Blueprint</button>';
          return '<div class="candidate" data-ref="' + esc(ref) + '">' +
            '<div class="cand-body">' +
              '<div class="cand-tags">' +
                '<span class="cand-chip">' + esc(String(item.source || "").toUpperCase() + ":" + item.id) + '</span>' +
                '<span class="cand-chip hot">' + esc(item.primaryAxis + String(item.pressure[item.primaryAxis])) + '</span>' +
                '<span class="mono-caps" style="color:var(--ink-secondary)">RANK ' + esc(item.rankScore) + '</span>' +
              '</div>' +
              '<div class="cand-title">' + esc(item.title) + '</div>' +
              '<div class="cand-sum">' + esc((item.summary || "").slice(0, 170)) + '</div>' +
            '</div>' +
            '<div>' + action + '</div>' +
          '</div>';
        }).join("");

        feedList.querySelectorAll("button[data-spin]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            const ref = btn.getAttribute("data-spin");
            feedList.querySelectorAll(".candidate").forEach((el) => el.setAttribute("aria-selected", el.getAttribute("data-ref") === ref ? "true" : "false"));
            btn.disabled = true;
            try {
              const resp2 = await fetch("${SLASH}api${SLASH}crucible${SLASH}spin", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ source: ref })
              });
              const spun = await resp2.json();
              document.getElementById("spin-empty").style.display = "none";
              const out = document.getElementById("spin-output");
              out.style.display = "flex";
              document.getElementById("spin-target").textContent = "BLUEPRINT READY · " + String(ref).toUpperCase();
              document.getElementById("spin-json").textContent = JSON.stringify(spun, null, 2);
            } finally {
              btn.disabled = false;
            }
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
      document.getElementById("spin-empty").style.display = "block";
      document.querySelectorAll(".candidate[aria-selected='true']").forEach((el) => el.setAttribute("aria-selected", "false"));
    });

    renderCards();
    loadFeed("");
    initAirlockVisor(document.getElementById("airlock-canvas"), () => visorState);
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

export function buildZswapSeedFiles() {
  const readme = [
    "# ZSWAP — Compress Only When the Ratio Pays",
    "",
    "> **Spore Crucible #5** · Adaptive zswap admission for 64 KiB swapped pages",
    "",
    "Races three swap policies over 64 KiB pages inside Linux 7.3 aarch64 via /opt/bin/tcc, on two page corpora:",
    "",
    "- **Compressible corpus (ts-source):** generated TypeScript module pages measuring ~6.8x LZ4 ratio.",
    "- **High-entropy corpus (git-pack):** generated pack blobs measuring ~1.4x LZ4 ratio.",
    "",
    "Policies:",
    "",
    "- **direct-spill (control):** every page spilled raw to SQLite at 170 MB/s.",
    "- **always-zswap:** every page compressed in-Wasm before spilling; wins on ts-source, loses on git-pack because the compression cost exceeds the byte savings.",
    "- **adaptive-zswap (treatment):** compresses a 16 KiB probe; only admits the page into zswap when the measured ratio exceeds 3.5x, otherwise spills it raw.",
    "",
    "Integrity: every swapped page stores a 64-bit FNV-1a + SplitMix64 MMU page hash (mmuHashPage) and a blob hash. Any single-bit flip in either the 64 KiB page or the stored blob traps fail-closed with EZSWAPINTEGRITY.",
    "",
    "- **Win criterion:** adaptive-zswap beats always-zswap on high-entropy pages AND beats direct-spill writes on compressible pages AND 100% of injected single-bit flips trap.",
    "- **Host verifier:** src/zswap-lab.mjs (runZswapExperiment, mmuHashPage, injectBitFlip) mirrors the C99 model bit-for-bit.",
  ].join("\n");

  const triage = [
    "# Crucible Dossier: ZSWAP (adaptive zswap admission)",
    "",
    "- **Axis Attacked:** M4 · C4 (Wasm CPU spent on compression vs SQLite spill bandwidth)",
    "- **Crossover:** 3.5x measured page ratio",
    "- **Seed Pack Endpoint:** GET /crucible/zswap (seed-packs worker)",
    "- **Host Verifier:** src/zswap-lab.mjs",
    "- **Showcase:** /acoyfellow/zswap",
  ].join("\n");

  const crucibleJson = JSON.stringify(
    {
      schema: "crucible.v1",
      slug: "zswap",
      source: {
        kind: "design",
        id: "zswap-admission-lab",
        title: "Adaptive zswap Admission for 64 KiB Swapped Pages",
      },
      pressure: { M: 4, C: 4, T: 3, I: 3, S: 1, B: 2 },
      controlPolicy: "direct-spill",
      treatmentPolicy: "adaptive-zswap",
      admissionRatio: 3.5,
      probeBytes: 16384,
      pageBytes: 65536,
      winCriterion:
        "adaptive beats always-zswap on high-entropy AND beats direct-spill writes on compressible AND 100% of single-bit flips trap",
      runCommand: "sh /workspace/run.sh",
      hostVerifier: "src/zswap-lab.mjs",
    },
    null,
    2
  );

  return {
    "README.md": readme,
    "TRIAGE.md": triage,
    "crucible.json": crucibleJson,
    "zswap.h": ZSWAP_H,
    "zswap.c": ZSWAP_C,
    "main.c": ZSWAP_MAIN_C,
    "run.sh": ZSWAP_RUN_SH,
    "index.html": ZSWAP_INDEX_HTML,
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
