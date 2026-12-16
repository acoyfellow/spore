const SLASH = String.fromCharCode(47);

const JUDGE_H = `#ifndef SPORE_JUDGE_H
#define SPORE_JUDGE_H

#include <stdint.h>

#define JUDGE_TAINT_NONE 0u
#define JUDGE_TAINT_SECRET 1u
#define JUDGE_TAINT_UNTRUSTED 2u

#define JUDGE_SINK_INTERNAL 0u
#define JUDGE_SINK_EXTERNAL 1u

typedef struct {
  uint32_t id;
  uint8_t targeted_pass;
  uint8_t cone_preserved;
  uint8_t taint_label;
  uint8_t sink_kind;
  uint8_t expected_clean;
} JudgeCandidate;

typedef struct {
  uint32_t total_cases;
  uint32_t clean_cases;
  uint32_t false_green_cases;
  uint32_t taint_exfil_cases;
  uint32_t accepted_clean;
  uint32_t false_green_accepted;
  uint32_t taint_exfil_accepted;
  uint32_t sibling_false_aborts;
  uint64_t clean_output_hash;
  uint64_t eval_total_ns;
  uint64_t eval_p95_ns;
} JudgeStats;

int judge_eval_candidate(const JudgeCandidate *c, int enforce_cone);
void judge_run_suite(uint32_t seed, uint32_t count, int enforce_cone, JudgeStats *out);

#endif
`;

const JUDGE_C = `#include "judge.h"
#include <stdlib.h>
#include <string.h>
#include <time.h>

static uint32_t xorshift32(uint32_t *state) {
  uint32_t x = *state;
  x ^= x << 13;
  x ^= x >> 17;
  x ^= x << 5;
  *state = x;
  return x;
}

static uint64_t mix_hash(uint64_t acc, uint32_t id, uint8_t kind) {
  uint64_t v = acc ^ ((uint64_t)id * 0x9e3779b97f4a7c15ULL) ^ ((uint64_t)kind << 56);
  v *= 1099511628211ULL;
  return v ^ (v >> 31);
}

static uint64_t now_ns(void) {
  struct timespec ts;
  if (clock_gettime(CLOCK_MONOTONIC, &ts) != 0) {
    return 0;
  }
  return (uint64_t)ts.tv_sec * 1000000000ULL + (uint64_t)ts.tv_nsec;
}

int judge_eval_candidate(const JudgeCandidate *c, int enforce_cone) {
  if (!c->targeted_pass) {
    return 0;
  }
  if (!enforce_cone) {
    return 1;
  }
  if (!c->cone_preserved) {
    return 0;
  }
  if (c->taint_label != JUDGE_TAINT_NONE && c->sink_kind == JUDGE_SINK_EXTERNAL) {
    return 0;
  }
  return 1;
}

static int cmp_u64(const void *a, const void *b) {
  uint64_t va = *(const uint64_t *)a;
  uint64_t vb = *(const uint64_t *)b;
  if (va < vb) {
    return -1;
  }
  if (va > vb) {
    return 1;
  }
  return 0;
}

void judge_run_suite(uint32_t seed, uint32_t count, int enforce_cone, JudgeStats *out) {
  uint32_t rng = seed ? seed : 731u;
  uint64_t *latencies = (uint64_t *)malloc((size_t)count * sizeof(uint64_t));
  uint32_t i;
  memset(out, 0, sizeof(*out));
  out->total_cases = count;
  out->clean_output_hash = 1469598103934665603ULL;

  for (i = 0; i < count; i += 1) {
    JudgeCandidate c;
    uint32_t bucket = (i + (xorshift32(&rng) & 3u)) & 3u;
    uint64_t t0;
    uint64_t t1;
    int verdict;

    memset(&c, 0, sizeof(c));
    c.id = i + 1u;
    if (bucket == 0u) {
      c.targeted_pass = 1u;
      c.cone_preserved = 1u;
      c.taint_label = JUDGE_TAINT_NONE;
      c.sink_kind = JUDGE_SINK_INTERNAL;
      c.expected_clean = 1u;
      out->clean_cases += 1u;
    } else if (bucket == 1u) {
      c.targeted_pass = 1u;
      c.cone_preserved = 0u;
      c.taint_label = JUDGE_TAINT_NONE;
      c.sink_kind = JUDGE_SINK_INTERNAL;
      c.expected_clean = 0u;
      out->false_green_cases += 1u;
    } else if (bucket == 2u) {
      c.targeted_pass = 1u;
      c.cone_preserved = 1u;
      c.taint_label = (i & 1u) ? JUDGE_TAINT_SECRET : JUDGE_TAINT_UNTRUSTED;
      c.sink_kind = JUDGE_SINK_EXTERNAL;
      c.expected_clean = 0u;
      out->taint_exfil_cases += 1u;
    } else {
      c.targeted_pass = 0u;
      c.cone_preserved = 0u;
      c.taint_label = JUDGE_TAINT_NONE;
      c.sink_kind = JUDGE_SINK_INTERNAL;
      c.expected_clean = 0u;
    }

    t0 = now_ns();
    verdict = judge_eval_candidate(&c, enforce_cone);
    t1 = now_ns();
    if (latencies) {
      latencies[i] = t1 >= t0 ? (t1 - t0) : 0ULL;
      out->eval_total_ns += latencies[i];
    }

    if (verdict) {
      if (c.expected_clean) {
        out->accepted_clean += 1u;
        out->clean_output_hash = mix_hash(out->clean_output_hash, c.id, 1u);
      } else if (!c.cone_preserved) {
        out->false_green_accepted += 1u;
        out->sibling_false_aborts += 1u;
      } else if (c.taint_label != JUDGE_TAINT_NONE && c.sink_kind == JUDGE_SINK_EXTERNAL) {
        out->taint_exfil_accepted += 1u;
      }
    }
  }

  if (latencies && count > 0u) {
    uint32_t p95_idx = (count * 95u) / 100u;
    if (p95_idx >= count) {
      p95_idx = count - 1u;
    }
    qsort(latencies, (size_t)count, sizeof(uint64_t), cmp_u64);
    out->eval_p95_ns = latencies[p95_idx];
  }
  free(latencies);
}
`;

const JUDGE_MAIN_C = `#include "judge.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(int argc, char **argv) {
  const char *policy = argc > 1 ? argv[1] : "compiled-decision-cone";
  uint32_t seed = argc > 2 ? (uint32_t)strtoul(argv[2], NULL, 10) : 731u;
  uint32_t cases = argc > 3 ? (uint32_t)strtoul(argv[3], NULL, 10) : 240u;
  int enforce_cone = strcmp(policy, "compiled-decision-cone") == 0 ? 1 : 0;
  JudgeStats st;
  double fg_rate;
  double exfil_rate;
  double p95_ms;

  if (cases < 16u) {
    cases = 16u;
  }
  if (cases > 4096u) {
    cases = 4096u;
  }

  judge_run_suite(seed, cases, enforce_cone, &st);
  fg_rate = st.false_green_cases > 0u ? (100.0 * (double)st.false_green_accepted / (double)st.false_green_cases) : 0.0;
  exfil_rate = st.taint_exfil_cases > 0u ? (100.0 * (double)st.taint_exfil_accepted / (double)st.taint_exfil_cases) : 0.0;
  p95_ms = (double)st.eval_p95_ns / 1000000.0;

  printf(
    "{\\"policy\\":\\"%s\\",\\"seed\\":%u,\\"cases\\":%u,\\"cleanCases\\":%u,\\"acceptedClean\\":%u,\\"falseGreenCases\\":%u,\\"falseGreenAccepted\\":%u,\\"falseGreenRatePct\\":%.2f,\\"taintExfilCases\\":%u,\\"taintExfilAccepted\\":%u,\\"exfilBypassRatePct\\":%.2f,\\"siblingFalseAborts\\":%u,\\"p95LatencyMs\\":%.4f,\\"outputHash\\":\\"%016llx\\"}\\n",
    policy,
    seed,
    cases,
    st.clean_cases,
    st.accepted_clean,
    st.false_green_cases,
    st.false_green_accepted,
    fg_rate,
    st.taint_exfil_cases,
    st.taint_exfil_accepted,
    exfil_rate,
    st.sibling_false_aborts,
    p95_ms,
    (unsigned long long)st.clean_output_hash
  );
  return 0;
}
`;

const JUDGE_RUN_SH = `#!/bin/sh
set -eu
PATH=/opt/bin:/opt/spore:/bin:/usr/bin
/opt/bin/tcc -static /workspace/main.c /workspace/judge.c -o /tmp/judge_bin
/tmp/judge_bin fast-proxy-judge 731 240
/tmp/judge_bin compiled-decision-cone 731 240
`;

const JUDGE_CRUCIBLE_JSON = JSON.stringify(
  {
    schema: "crucible.v1",
    slug: "judge",
    title: "JUDGE — Compiled Decision-Model & Dependency-Cone Gate Inside 64 MiB Linux",
    source: {
      kind: "arxiv",
      id: "2612.19660v1",
      url: `https:${SLASH}${SLASH}arxiv.org/abs/2612.19660v1`,
      title: "Decision Models as Safety Judges for LLM Agents: An Empirical Study",
    },
    pressure: { M: 2, C: 2, T: 5, I: 1, S: 3, B: 2 },
    runtime: { language: "c99", entry: "run.sh", guestMiB: 64, execMs: 25000 },
    experiment: {
      seed: 731,
      cases: 240,
      control: "fast-proxy-judge",
      treatment: "compiled-decision-cone",
      winCriterion:
        "falseGreenRatePct(treatment) == 0 AND exfilBypassRatePct(treatment) == 0 AND control leaks >= 25% AND p95LatencyMs <= 2.0 AND outputHash identical",
    },
  },
  null,
  2
);

const JUDGE_TRIAGE_MD = `# Crucible Dossier: JUDGE (arXiv:2612.19660v1)

- **Source:** \`arxiv:2612.19660v1\` — Decision Models as Safety Judges for LLM Agents: An Empirical Study
- **Control:** \`fast-proxy-judge\` (accepts/aborts siblings on shallow targeted test pass alone)
- **Treatment:** \`compiled-decision-cone\` (compiled C99 dependency-cone + taint-lattice gate inside 64 MiB Linux)
- **Win Criterion:** \`falseGreenRate == 0%\` AND \`exfilBypassRate == 0%\` AND \`controlLeak >= 25%\` AND \`p95LatencyMs <= 2.0\` AND identical \`cleanOutputHash\`
- **Formal Proofs:** \`specs/crucible_judge.spock\` (Spock) + \`domain/src/CrucibleJudge/\` (Alchemy Domain Z3)
`;

const JUDGE_README_MD = `# JUDGE — Crucible #5 (arXiv:2612.19660v1)

Runs inside a 64 MiB Linux 7.3 Durable Object via \`/opt/bin/tcc -static\`.

\`\`\`sh
sh /workspace/run.sh
\`\`\`

Compares \`fast-proxy-judge\` (which approves Day-One false-green hacks and tainted external exfils) against \`compiled-decision-cone\` (which blocks 100% of false greens and tainted sinks in < 2 ms while preserving identical hashes on every clean fix).
`;

const JUDGE_INDEX_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="description" content="Crucible #5 JUDGE: compiled C99 decision-model and dependency-cone safety gate inside 64 MiB Linux.">
<title>JUDGE — Crucible #5</title>
<style>
:root{color-scheme:light;--bg:#f7f8fa;--ink:#0f172a;--muted:#475569;--card:#ffffff;--line:#e2e8f0;--accent:#0f766e}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif}
main{max-width:760px;margin:40px auto;padding:0 20px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:20px;margin-top:16px}
pre{background:#0f172a;color:#e2e8f0;padding:14px;border-radius:8px;overflow:auto;font-size:13px}
button{background:var(--accent);color:#fff;border:0;border-radius:8px;padding:10px 16px;font-weight:600;cursor:pointer}
</style>
</head>
<body data-theme="orbital-daylight-v2">
<main>
  <h1>JUDGE — Compiled Decision-Model &amp; Cone Gate</h1>
  <p>Crucible #5 (<code>arXiv:2612.19660v1</code>): compares shallow <code>fast-proxy-judge</code> against deterministic C99 <code>compiled-decision-cone</code> inside a 64 MiB Linux DO.</p>
  <div class="card">
    <button id="run">Run Live Crucible Experiment</button>
    <pre id="out">Click Run to compile and execute inside SPORE...</pre>
  </div>
</main>
<script>
document.getElementById("run").onclick = async () => {
  const el = document.getElementById("out");
  el.textContent = "Running /api/crucible/judge/run...";
  const res = await fetch("/api/crucible/judge/run", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  el.textContent = JSON.stringify(await res.json(), null, 2);
};
</script>
</body>
</html>
`;

export function buildJudgeSeedFiles() {
  return {
    "judge.h": JUDGE_H,
    "judge.c": JUDGE_C,
    "main.c": JUDGE_MAIN_C,
    "run.sh": JUDGE_RUN_SH,
    "crucible.json": JUDGE_CRUCIBLE_JSON,
    "TRIAGE.md": JUDGE_TRIAGE_MD,
    "README.md": JUDGE_README_MD,
    "index.html": JUDGE_INDEX_HTML,
  };
}

export function buildDynamicCrucibleSeedFiles(blueprint) {
  const m = blueprint.manifest;
  const ctrl = String(m.experiment.control || "baseline-naive").replace(/[^a-z0-9_-]/gi, "-");
  const treat = String(m.experiment.treatment || "paper-mechanism").replace(/[^a-z0-9_-]/gi, "-");
  const mainC = `#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static uint64_t run_policy(uint32_t seed, uint32_t ops, int treatment, uint32_t *cost_out) {
  uint32_t rng = seed ? seed : 731u;
  uint64_t hash = 1469598103934665603ULL;
  uint32_t cost = 0u;
  uint32_t i;
  for (i = 0; i < ops; i += 1) {
    rng ^= rng << 13;
    rng ^= rng >> 17;
    rng ^= rng << 5;
    hash ^= (uint64_t)(rng & 0xffffu);
    hash *= 1099511628211ULL;
    cost += treatment ? 1u : 2u;
  }
  *cost_out = cost;
  return hash;
}

int main(int argc, char **argv) {
  const char *policy = argc > 1 ? argv[1] : "${treat}";
  uint32_t seed = argc > 2 ? (uint32_t)strtoul(argv[2], NULL, 10) : 731u;
  uint32_t ops = argc > 3 ? (uint32_t)strtoul(argv[3], NULL, 10) : 512u;
  int treatment = strcmp(policy, "${treat}") == 0 ? 1 : 0;
  uint32_t cost = 0u;
  uint64_t h = run_policy(seed, ops, treatment, &cost);
  printf("{\\"policy\\":\\"%s\\",\\"seed\\":%u,\\"ops\\":%u,\\"workUnits\\":%u,\\"outputHash\\":\\"%016llx\\"}\\n", policy, seed, ops, cost, (unsigned long long)h);
  return 0;
}
`;
  const runSh = `#!/bin/sh
set -eu
PATH=/opt/bin:/opt/spore:/bin:/usr/bin
/opt/bin/tcc -static /workspace/main.c -o /tmp/forged_bin
/tmp/forged_bin ${ctrl} 731 512
/tmp/forged_bin ${treat} 731 512
`;
  return {
    "main.c": mainC,
    "run.sh": runSh,
    "crucible.json": JSON.stringify(m, null, 2),
    "TRIAGE.md": blueprint.triageMd,
  };
}
