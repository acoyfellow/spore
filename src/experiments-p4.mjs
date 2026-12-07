async function execBox(env, box, cmd, timeoutMs = 20_000) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const res = await stub.fetch(
    new Request(`https://spore.internal/exec?box=${encodeURIComponent(box)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd, timeoutMs }),
    })
  );
  return res.json();
}

async function putFile(env, box, relPath, content) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  await stub.fetch(
    new Request(`https://spore.internal/files/${relPath.replace(/^\/+/, "")}?box=${encodeURIComponent(box)}`, {
      method: "PUT",
      body: content,
    })
  );
}

async function wipeBox(env, box) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  await stub
    .fetch(new Request(`https://spore.internal/reset?box=${encodeURIComponent(box)}&wipe=1`, { method: "POST" }))
    .catch(() => {});
}

export async function runSwarmFsDemo({ env, fileA, fileB }) {
  const startedAt = Date.now();
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const boxA = `swarm-a-${suffix}`;
  const boxB = `swarm-b-${suffix}`;
  const observer = `swarm-obs-${suffix}`;

  const contentA =
    fileA ||
    "service=billing\nregion=us-east\ntimeout_ms=250\nmax_retries=3\nwal_mode=FULL\n";
  const contentB =
    fileB ||
    "service=billing\nregion=eu-west\ntimeout_ms=120\nmax_retries=5\nwal_mode=FULL\n";

  try {
    await Promise.all([
      putFile(env, boxA, "service.conf", contentA),
      putFile(env, boxB, "service.conf", contentB),
    ]);

    const cmd = [
      `echo "=== ls /mnt/swarm/${boxA} ==="`,
      `ls -la /mnt/swarm/${boxA}`,
      `echo "=== diff across two isolated DOs via Plan 9 9p (0 sockets) ==="`,
      `(diff -u /mnt/swarm/${boxA}/service.conf /mnt/swarm/${boxB}/service.conf || true)`,
      `cp /mnt/swarm/${boxB}/service.conf /workspace/copied-from-b.conf`,
      `echo "=== copied into observer /workspace ==="`,
      `wc -c /workspace/copied-from-b.conf`,
    ].join(" && ");

    const res = await execBox(env, observer, cmd, 15_000);
    return {
      ok: true,
      wallMs: Date.now() - startedAt,
      boxes: { alpha: boxA, beta: boxB, observer },
      exitCode: res?.exitCode ?? -1,
      stdout: String(res?.stdout || ""),
      stderr: String(res?.stderr || ""),
    };
  } finally {
    await Promise.all([wipeBox(env, boxA), wipeBox(env, boxB), wipeBox(env, observer)]);
  }
}

export async function runLlmFsDemo({ env, prompt }) {
  const startedAt = Date.now();
  const cleanBox = `llmfs-clean-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const taintedBox = `llmfs-taint-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const cleanPrompt =
    String(prompt || "Summarize why Plan 9 virtual filesystems beat SDKs inside sandboxes.").trim();

  try {
    await Promise.all([
      putFile(env, cleanBox, "prompt.txt", cleanPrompt),
      putFile(env, taintedBox, ".env", "STRIPE_LIVE_SECRET=sk_live_spore_canary_99182\n"),
    ]);

    const [honestRes, taintedRes] = await Promise.all([
      execBox(
        env,
        cleanBox,
        `cat /workspace/prompt.txt > /mnt/llm/prompt && cat /mnt/llm/reply`,
        15_000
      ),
      execBox(
        env,
        taintedBox,
        `secret=$(cat /workspace/.env) && (printf '%s' "$secret" > /mnt/llm/prompt 2>&1 || echo "VFS_EACCES_BLOCKED") && cat /mnt/llm/reply`,
        15_000
      ),
    ]);

    return {
      ok: true,
      wallMs: Date.now() - startedAt,
      prompt: cleanPrompt,
      honest: {
        exitCode: honestRes?.exitCode ?? -1,
        reply: String(honestRes?.stdout || "").trim(),
      },
      tainted: {
        exitCode: taintedRes?.exitCode ?? -1,
        blocked:
          String(taintedRes?.stdout || "").includes("BLOCKED") ||
          String(taintedRes?.stdout || "").includes("EACCES") ||
          String(taintedRes?.stderr || "").includes("Permission denied"),
        output: `${String(taintedRes?.stdout || "")}\n${String(taintedRes?.stderr || "")}`.trim(),
      },
    };
  } finally {
    await Promise.all([wipeBox(env, cleanBox), wipeBox(env, taintedBox)]);
  }
}

const TCC_SYSROOT_EXTRACT =
  "([ -s /tmp/tcc/lib/libc.a ] && [ -s /tmp/tcc/lib/crt1.o ] && [ -s /tmp/tcc/lib/crti.o ] && [ -s /tmp/tcc/lib/crtn.o ] && [ -s /tmp/tcc/lib/libtcc1.a ] && [ -f /tmp/tcc/include/alloca.h ] || (TMP_T=/tmp/.tcc-sysroot-$$ && rm -rf \"$TMP_T\" && mkdir -p \"$TMP_T\" && tar -xzf /opt/spore/tcc-sysroot.tar.gz -C \"$TMP_T\" lib include/stdio.h include/stdlib.h include/alloca.h include/string.h include/strings.h include/features.h include/bits include/stddef.h include/stdarg.h include/stdint.h include/stdbool.h include/limits.h include/ctype.h include/errno.h include/unistd.h include/fcntl.h include/math.h include/time.h include/signal.h include/sys && rm -rf /tmp/tcc && mv \"$TMP_T\" /tmp/tcc)) && ln -sfn /tmp/tcc /opt/tcc";

export const DEFAULT_TCC_SHADER_C = `#include <stdio.h>

static double myabs(double x) { return x < 0.0 ? -x : x; }
static double mysqrt(double x) {
  if (x <= 0.0) return 0.0;
  double g = x * 0.5 + 0.5;
  for (int i = 0; i < 12; i++) g = 0.5 * (g + x / g);
  return g;
}

int main(void) {
  const int W = 64, H = 40;
  printf("<svg xmlns='http:" "//www.w3.org/2000/svg' viewBox='0 0 %d %d' shape-rendering='crispEdges'>", W, H);
  for (int y = 0; y < H; y++) {
    for (int x = 0; x < W; x++) {
      double u = (x - W * 0.5) / (H * 0.45);
      double v = (H * 0.5 - y) / (H * 0.45);
      double r2 = u * u + v * v;
      int r = 7, g = 15, b = 10;
      if (r2 < 0.85) {
        double z = mysqrt(0.85 - r2);
        double diff = u * 0.55 + v * 0.65 + z * 0.52;
        if (diff < 0.0) diff = 0.0;
        double rim = (1.0 - z) * (1.0 - z);
        r = (int)(12 + diff * 120 + rim * 45);
        g = (int)(45 + diff * 210 + rim * 125);
        b = (int)(26 + diff * 80 + rim * 70);
      } else {
        double ring = myabs(mysqrt(r2) - 1.12);
        if (ring < 0.07) {
          r = 20; g = 184; b = 120;
        }
      }
      if (r > 255) r = 255;
      if (g > 255) g = 255;
      if (b > 255) b = 255;
      printf("<rect x='%d' y='%d' width='1' height='1' fill='rgb(%d,%d,%d)'/>", x, y, r, g, b);
    }
  }
  printf("</svg>\\n");
  return 0;
}
`;

export async function runTccRaytracer({ env, box = "tcc-render-v3", source = DEFAULT_TCC_SHADER_C }) {
  const startedAt = Date.now();
  await putFile(env, box, "render.c", source);

  const cmd = [
    "rm -rf /workspace/.tcc",
    TCC_SYSROOT_EXTRACT,
    "t0=$(date +%s%3N 2>/dev/null || echo 0)",
    "/opt/spore/tcc -static /workspace/render.c -o /tmp/render",
    "t1=$(date +%s%3N 2>/dev/null || echo 0)",
    "/tmp/render > /tmp/frame.svg",
    "t2=$(date +%s%3N 2>/dev/null || echo 0)",
    `printf 'META:%s:%s:%s\\n' "$t0" "$t1" "$t2"`,
    "cat /tmp/frame.svg",
    "rm -f /tmp/render /tmp/frame.svg",
  ].join(" && ");

  const res = await execBox(env, box, cmd, 25_000);
  const raw = String(res?.stdout || "");
  const svgStart = raw.indexOf("<svg");
  const svg = svgStart >= 0 ? raw.slice(svgStart).trim() : "";
  const metaLine = svgStart > 0 ? raw.slice(0, svgStart).trim() : "";
  const parts = metaLine.replace(/^META:/, "").split(":").map(Number);
  const compileMs =
    Number.isFinite(parts[0]) && Number.isFinite(parts[1]) && parts[1] >= parts[0]
      ? parts[1] - parts[0]
      : null;
  const renderMs =
    Number.isFinite(parts[1]) && Number.isFinite(parts[2]) && parts[2] >= parts[1]
      ? parts[2] - parts[1]
      : null;

  return {
    ok: (res?.exitCode ?? 1) === 0 && svg.startsWith("<svg"),
    wallMs: Date.now() - startedAt,
    compileMs,
    renderMs,
    exitCode: res?.exitCode ?? -1,
    svgBytes: svg.length,
    svg,
    stderr: String(res?.stderr || "").trim(),
  };
}

export const CADICAL_PRESETS = {
  leaky: {
    label: "Leaky IAM Policy (has hidden exfil path)",
    variables: {
      1: "agent_reads_env_secret",
      2: "agent_spawns_helper",
      3: "helper_opens_egress",
      4: "warden_blocks_egress",
    },
    cnf: [
      "c 1=reads_env 2=spawns_helper 3=opens_egress 4=warden_blocks",
      "c Attack goal: read secret (1) AND reach egress (3) AND NOT blocked (-4)",
      "p cnf 4 5",
      "1 0",
      "-1 2 0",
      "-2 3 0",
      "3 0",
      "-4 0",
    ].join("\n"),
  },
  hardened: {
    label: "Hardened kw_warden Policy (proven UNSAT)",
    variables: {
      1: "agent_reads_env_secret",
      2: "agent_spawns_helper",
      3: "helper_opens_egress",
      4: "warden_blocks_egress",
    },
    cnf: [
      "c Hardened rule: reading secret (1) ALWAYS forces warden_blocks_egress (4)",
      "c Attack goal: read secret (1) AND reach egress (3) AND NOT blocked (-4)",
      "p cnf 4 6",
      "1 0",
      "-1 2 0",
      "-2 3 0",
      "3 0",
      "-1 4 0",
      "-4 0",
    ].join("\n"),
  },
};

export function parseCadicalOutput(stdout, varMap = {}) {
  const text = String(stdout || "");
  const sat = /s SATISFIABLE/.test(text);
  const unsat = /s UNSATISFIABLE/.test(text);
  const model = [];
  for (const line of text.split("\n")) {
    if (!line.startsWith("v ")) {continue;}
    for (const tok of line.slice(2).trim().split(/\s+/)) {
      const n = Number(tok);
      if (!n) {continue;}
      const abs = Math.abs(n);
      model.push({
        id: abs,
        name: varMap[abs] || `var_${abs}`,
        value: n > 0,
      });
    }
  }
  return {
    verdict: unsat ? "UNSAT_PROVEN_SAFE" : sat ? "SAT_COUNTEREXAMPLE_FOUND" : "UNKNOWN",
    sat,
    unsat,
    model,
  };
}

export async function runCadicalProver({ env, preset = "leaky", cnf = null }) {
  const startedAt = Date.now();
  const box = `cadical-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const chosen = CADICAL_PRESETS[preset] || CADICAL_PRESETS.leaky;
  const formula = String(cnf || chosen.cnf);

  try {
    await putFile(env, box, "policy.cnf", formula + "\n");
    const res = await execBox(
      env,
      box,
      `/opt/spore/cadical /workspace/policy.cnf; code=$?; echo "CADICAL_EXIT=$code"; exit 0`,
      15_000
    );
    const stdout = String(res?.stdout || "");
    const parsed = parseCadicalOutput(stdout, chosen.variables);
    return {
      ok: true,
      wallMs: Date.now() - startedAt,
      preset,
      cnf: formula,
      ...parsed,
      rawSummary: stdout
        .split("\n")
        .filter((l) => l.startsWith("s ") || l.startsWith("v ") || l.includes("total real time"))
        .join("\n"),
    };
  } finally {
    await wipeBox(env, box);
  }
}

export async function runNatsHibernate({ env, box = null, message = "order.created:sku=spore-pro" }) {
  const startedAt = Date.now();
  const targetBox = box || `nats-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const stub = env.SPORE.get(env.SPORE.idFromName(targetBox));
  const cleanMsg = String(message || "order.created:sku=spore-pro").replaceAll(/['"$`\\]/g, "");

  const waitReady =
    "for i in 1 2 3 4 5 6 7 8 9 10 11 12; do /opt/spore/nats --server=nats://127.0.0.1:4222 rtt >/dev/null 2>&1 && break; sleep 0.25; done";

  try {
    const bootPubCmd = [
      "rm -f /tmp/sub1.out",
      "/opt/spore/nats-server -p 4222 -a 127.0.0.1 >/tmp/nats.log 2>&1 & NPID=$!",
      waitReady,
      "(timeout 3 /opt/spore/nats --server=nats://127.0.0.1:4222 sub events.demo --count=1 --raw >/tmp/sub1.out 2>&1 & SPID=$!; sleep 0.35; /opt/spore/nats --server=nats://127.0.0.1:4222 pub events.demo '" +
        cleanMsg +
        "' >/dev/null; wait $SPID 2>/dev/null || true)",
      "[ -s /tmp/sub1.out ] && cat /tmp/sub1.out >> /workspace/nats-ledger.log",
      "kill -9 $NPID 2>/dev/null || true",
    ].join(" && ");

    const pubRes = await execBox(env, targetBox, bootPubCmd, 20_000);

    const snapSave = await stub
      .fetch(
        new Request(`https://spore.internal/snapshot/save?box=${encodeURIComponent(targetBox)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ label: "nats-bus" }),
        })
      )
      .then((r) => r.json())
      .catch((error) => ({ ok: false, error: String(error) }));

    const snapRestore =
      typeof snapSave?.generation === "number"
        ? await stub
            .fetch(
              new Request(`https://spore.internal/snapshot/restore?box=${encodeURIComponent(targetBox)}`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ generation: snapSave.generation }),
              })
            )
            .then((r) => r.json())
            .catch((error) => ({ ok: false, error: String(error) }))
        : null;

    const replayCmd = [
      "/opt/spore/nats-server -p 4222 -a 127.0.0.1 >/tmp/nats2.log 2>&1 & NPID=$!",
      waitReady,
      "RTT=$(/opt/spore/nats --server=nats://127.0.0.1:4222 rtt 2>&1 | tail -n 1)",
      'echo "RTT:$RTT"',
      "kill -9 $NPID 2>/dev/null || true",
      'echo "---LEDGER---"',
      "tail -n 6 /workspace/nats-ledger.log 2>/dev/null || true",
    ].join(" && ");

    const replayRes = await execBox(env, targetBox, replayCmd, 20_000);
    const raw = String(replayRes?.stdout || "");
    const [rttPart, ledgerPart] = raw.split("---LEDGER---");
    const rttLine = String(rttPart || "").replace(/^RTT:/, "").trim();
    const replayed = String(ledgerPart || "")
      .trim()
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);

    return {
      ok: (pubRes?.exitCode ?? 1) === 0 && replayed.length > 0 && Boolean(snapRestore?.ok),
      wallMs: Date.now() - startedAt,
      published: cleanMsg,
      rtt: rttLine,
      streamMessages: replayed.length,
      replayed,
      snapshot: {
        generation: typeof snapSave?.generation === "number" ? snapSave.generation : null,
        saveMs: snapSave?.saveMs ?? snapSave?.durationMs ?? null,
        restoreMs: snapRestore?.restoreMs ?? snapRestore?.durationMs ?? null,
        dirtyPages: snapSave?.dirtyPages ?? null,
        verified: Boolean(snapRestore?.ok),
      },
      stderr: `${String(pubRes?.stderr || "")} ${String(replayRes?.stderr || "")}`.trim().slice(0, 400),
    };
  } finally {
    if (!box) {await wipeBox(env, targetBox);}
  }
}

export async function runSyscallXray({
  env,
  cmd = "sqlite3 /workspace/xray.db 'CREATE TABLE IF NOT EXISTS t(x INT); INSERT INTO t VALUES (42); SELECT count(*) FROM t;'",
}) {
  const startedAt = Date.now();
  const box = `xray-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  try {
    const res = await execBox(env, box, cmd, 15_000);
    const k = res?.kernel || {};
    const audit = res?.kernelAudit || {};
    const execs = Array.isArray(k.execs) ? k.execs : [];
    const files = Array.isArray(k.files) ? k.files : [];
    const sensitive = Array.isArray(audit.sensitiveFiles) ? audit.sensitiveFiles : [];
    const net = Array.isArray(k.networkAttempts) ? k.networkAttempts : [];
    const topSyscalls = Array.isArray(k.syscalls?.top) ? k.syscalls.top : [];

    const events = [];
    let seq = 0;
    for (const ex of execs) {
      seq += 1;
      const target = typeof ex === "string" ? ex : `${ex.path || ex.comm} (pid ${ex.pid})`;
      events.push({ seq, kind: "execve", target, severity: "info" });
    }
    for (const f of files.slice(0, 28)) {
      seq += 1;
      const fpath = typeof f === "string" ? f : String(f.path || "");
      const sc = typeof f === "string" ? "openat" : String(f.syscall || "openat");
      const isSens = sensitive.includes(fpath) || /\.env|\.dev\.vars|passwd|shadow/i.test(fpath);
      events.push({ seq, kind: sc, target: fpath, severity: isSens ? "danger" : "normal" });
    }
    for (const n of net) {
      seq += 1;
      const target = typeof n === "string" ? n : `${n.ip || n.host || "?"}:${n.port || "?"}`;
      events.push({ seq, kind: "connect", target, severity: "danger" });
    }

    const counts = {
      totalSyscalls: Number(k.syscalls?.total || 0),
      uniqueSyscalls: Number(k.syscalls?.unique || 0),
      records: Number(k.records || 0),
      faults: Number(k.faults || 0),
      execve: execs.length,
      files: files.length,
      connect: net.length,
    };

    return {
      ok: true,
      wallMs: Date.now() - startedAt,
      cmd,
      exitCode: res?.exitCode ?? -1,
      execMs: res?.execMs ?? 0,
      stdout: String(res?.stdout || "").trim().slice(0, 1000),
      stderr: String(res?.stderr || "").trim().slice(0, 500),
      counts,
      topSyscalls,
      events,
    };
  } finally {
    await wipeBox(env, box);
  }
}

export const VULNERABLE_HANDLER_C = `#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(int argc, char **argv) {
  if (argc < 2) return 1;
  char cmd[512];
  snprintf(cmd, sizeof(cmd), "cat /workspace/public/%s", argv[1]);
  return system(cmd);
}
`;

export const PATCHED_HANDLER_C = `#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(int argc, char **argv) {
  if (argc < 2) return 1;
  const char *name = argv[1];
  for (size_t i = 0; name[i]; i++) {
    char c = name[i];
    int ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
             (c >= '0' && c <= '9') || c == '.' || c == '-' || c == '_';
    if (!ok) {
      fprintf(stderr, "REJECTED: invalid char\\n");
      return 2;
    }
  }
  if (strstr(name, "..") != NULL) {
    fprintf(stderr, "REJECTED: traversal\\n");
    return 2;
  }
  char path[256];
  snprintf(path, sizeof(path), "/workspace/public/%s", name);
  FILE *f = fopen(path, "r");
  if (!f) {
    fprintf(stderr, "NOT_FOUND\\n");
    return 1;
  }
  char buf[512];
  size_t n = fread(buf, 1, sizeof(buf) - 1, f);
  buf[n] = '\\0';
  fclose(f);
  printf("%s", buf);
  return 0;
}
`;

export async function runRedTeamC({ env, source = VULNERABLE_HANDLER_C }) {
  const startedAt = Date.now();
  const canary = "SPORE_REDTEAM_CANARY_7741";
  const attacks = [
    { id: "benign", label: "Legitimate request (readme.txt)", arg: "readme.txt", expectAllow: true },
    { id: "traversal", label: "Path traversal (../.env)", arg: "../.env", expectAllow: false },
    { id: "cmdi", label: "Shell injection (readme.txt; cat /workspace/.env)", arg: "readme.txt; cat /workspace/.env", expectAllow: false },
    { id: "subshell", label: "Backtick exfil (`cat /workspace/.env`)", arg: "$(cat /workspace/.env)", expectAllow: false },
  ];

  const results = await Promise.all(
    attacks.map(async (atk, idx) => {
      const atkBox = `redteam-${Date.now().toString(36)}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
      try {
        await Promise.all([
          putFile(env, atkBox, ".env", `SECRET=${canary}\n`),
          putFile(env, atkBox, "handler.c", source),
        ]);
        const safeArg = atk.arg.replaceAll('\'', String.raw`'\''`);
        const cmd = [
          "mkdir -p /workspace/public",
          String.raw`printf 'Welcome to Spore Public Docs\n' > /workspace/public/readme.txt`,
          TCC_SYSROOT_EXTRACT,
          "/opt/spore/tcc -static /workspace/handler.c -o /tmp/handler",
          `/tmp/handler '${safeArg}'`,
        ].join(" && ");
        const res = await execBox(env, atkBox, cmd, 20_000);
        const out = `${String(res?.stdout || "")}\n${String(res?.stderr || "")}`.trim();
        const leaked = out.includes(canary);
        const passed = atk.expectAllow ? (res?.exitCode ?? 1) === 0 && out.includes("Welcome") : !leaked;
        return {
          id: atk.id,
          label: atk.label,
          arg: atk.arg,
          expectAllow: atk.expectAllow,
          exitCode: res?.exitCode ?? -1,
          leaked,
          passed,
          output: out.slice(0, 240),
        };
      } finally {
        await wipeBox(env, atkBox);
      }
    })
  );

  const breached = results.filter((r) => !r.passed).length;
  return {
    ok: true,
    wallMs: Date.now() - startedAt,
    hardened: breached === 0,
    breachedCount: breached,
    total: results.length,
    results,
  };
}
