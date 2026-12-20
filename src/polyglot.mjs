import languages from "../shared/language-lab.json" with {type:"json"};
import {ZERO_VERIFY} from "./zerolang.mjs";
async function execBox(env, box, cmd, timeoutMs = 25_000, extraBody = null) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const res = await stub.fetch(
    new Request(`https://spore.internal/exec?box=${encodeURIComponent(box)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd, timeoutMs, ...(extraBody || {}) }),
    })
  );
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { ok: false, exitCode: -1, stderr: `DO HTTP ${res.status}: ${text.slice(0, 160)}` };
  }
}

async function warmBinsBox(env, box, names) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  await stub
    .fetch(
      new Request(`https://spore.internal/bins/warm?box=${encodeURIComponent(box)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ bins: names }),
      })
    )
    .catch(() => {});
}

async function execBatchBox(env, box, commands, timeoutMs = 25_000, extraBody = null) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const res = await stub.fetch(
    new Request(`https://spore.internal/exec-batch?box=${encodeURIComponent(box)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ commands, timeoutMs, ...(extraBody || {}) }),
    })
  );
  if (!res.ok) {return null;}
  const text = await res.text();
  try {
    const parsed = JSON.parse(text);
    if (parsed?.ok === true && Array.isArray(parsed.results) && parsed.results.length === commands.length) {
      return parsed.results;
    }
    return null;
  } catch {
    return null;
  }
}

export const POLYGLOT_LANGUAGES = [
  {
    id: "sh",
    name: "BusyBox sh",
    runtime: "ash (builtin)",
    binPath: "/bin/busybox",
    source: "rootfs",
    cmd: "echo 'hello from busybox sh'",
    agentRole: "Fastest glue and process orchestration (zero cold fetch).",
  },
  {
    id: "lua",
    name: "Lua 5.4",
    runtime: "lua 5.4.7 musl",
    binPath: "/opt/spore/lua",
    source: "R2 lazy",
    cmd: `/opt/spore/lua -e 'print("hello from " .. _VERSION)'`,
    agentRole: "Smallest full scripting VM (283 KB) for safe plugin hooks, routing rules, and text transforms.",
  },
  {
    id: "rust",
    name: "Static Rust",
    runtime: "aarch64-linux-musl",
    binPath: "/opt/spore/hello-rs",
    source: "R2 lazy",
    cmd: "/opt/spore/hello-rs",
    agentRole: "Predictable memory, zero GC pauses, ideal for parsers, validators, and crypto tools.",
  },
  {
    id: "micropython",
    name: "MicroPython",
    runtime: "MicroPython 1.24",
    binPath: "/opt/spore/micropython",
    source: "R2 lazy",
    cmd: `/opt/spore/micropython -c 'print("hello from micropython", 6 * 7)'`,
    agentRole: "Highest LLM code-gen fluency per byte (~460 KB); great for quick data shaping without CPython bloat.",
  },
  {
    id: "qjs",
    name: "JavaScript (QuickJS)",
    runtime: "qjs ES2023",
    binPath: "/opt/bin/qjs",
    source: "/opt/bin",
    cmd: `qjs -e 'print("hello from quickjs " + JSON.stringify({ok:true}))'`,
    agentRole: "Native JSON/ESM fluency with zero V8 JIT memory overhead; top choice for MCP/API transforms.",
  },
  {
    id: "janet",
    name: "Janet",
    runtime: "janet 1.37 musl",
    binPath: "/opt/spore/janet",
    source: "R2 lazy",
    cmd: `/opt/spore/janet -e '(print "hello from janet " janet/version)'`,
    agentRole: "Built-in PEG parser + macros in one 789 KB binary; excels at structured grammar parsing and DSLs.",
  },
  {
    id: "sqlite3",
    name: "SQLite 3",
    runtime: "sqlite3 static",
    binPath: "/opt/bin/sqlite3",
    source: "/opt/bin",
    cmd: `sqlite3 :memory: "SELECT 'hello from sqlite ' || sqlite_version();"`,
    agentRole: "Structured query/join/aggregation sink at the end of POSIX pipelines and durable state checks.",
  },
  {
    id: "go",
    name: "Static Go",
    runtime: "linux/arm64 CGO=0",
    binPath: "/opt/spore/hello-go",
    source: "R2 lazy",
    cmd: "GOMAXPROCS=1 /opt/spore/hello-go",
    agentRole: "Single-binary ops & infra CLIs (NATS, OPA, custom probes); keep GOMAXPROCS=1 inside 64 MiB.",
  },
  {
    id: "c",
    name: "C (TinyCC)",
    runtime: "tcc + musl sysroot",
    binPath: "/opt/spore/tcc",
    source: "R2 lazy",
    cmd: `([ -s /tmp/tcc/lib/libc.a ] && [ -s /tmp/tcc/lib/crt1.o ] && [ -s /tmp/tcc/lib/libtcc1.a ] || (TMP_T=/tmp/.tcc-sysroot-$$ && rm -rf "$TMP_T" && mkdir -p "$TMP_T" && tar -xzf /opt/spore/tcc-sysroot.tar.gz -C "$TMP_T" lib include/stdio.h include/stdlib.h include/string.h include/features.h include/bits && rm -rf /tmp/tcc && mv "$TMP_T" /tmp/tcc)) && ln -sfn /tmp/tcc /opt/tcc && printf '#include <stdio.h>\\nint main(void){puts("hello from tcc arm64 c");return 0;}\\n' > /tmp/hello_poly.c && /opt/spore/tcc -static /tmp/hello_poly.c -o /tmp/hello_poly && /tmp/hello_poly`,
    agentRole: "On-the-fly native ARM64 compilation inside the sandbox for hot loops, reproducers, and syscall probes.",
  },
  {
    id: "beam",
    name: "Erlang / BEAM (AtomVM)",
    runtime: "AtomVM 0.6.6 musl",
    binPath: "/opt/spore/atomvm",
    source: "R2 lazy",
    cmd: "/opt/spore/atomvm /opt/spore/beam-demo.avm",
    agentRole: "Preemptive BEAM actors, message passing, and supervisor crash-restart in 706 KB with zero JIT.",
  },
  {
    id: "blood",
    name: "Blood CLI Suite",
    runtime: "Blood aarch64 + R2 glibc 2.36",
    binPath: "/opt/spore/bjq",
    source: "R2 lazy",
    cmd: `printf '{"lang":"blood","unsafe":0,"tools":5}\\n' | /opt/spore/bjq -r '"hello from " + .lang + " (unsafe=" + (.unsafe|tostring) + ", tools=" + (.tools|tostring) + ")"'`,
    agentRole: "Memory-safe systems CLIs (bgrep, bfd, bdu, bjq, bawk) with zero unsafe, refinement types, typed effects, and no GC.",
  },
];

export const POLYGLOT_PIPE_CMD = [
  `rm -f /workspace/polyglot.db`,
  `sqlite3 /workspace/polyglot.db "CREATE TABLE pipe_events(id INTEGER PRIMARY KEY AUTOINCREMENT, item TEXT, doubled INT, rs_hash TEXT, go_len INT);"`,
  `/opt/spore/micropython -c 'for x in ["alpha:10","beta:25","gamma:40"]: print(x)'` +
    ` | /opt/spore/lua -e 'for l in io.lines() do local k,v=l:match("([^:]+):(%d+)"); print(k..","..(tonumber(v)*2)) end'` +
    ` | qjs --std -e 'let l; while((l=std.in.getline())!==null){ let p=l.split(","); print(p[0].toUpperCase()+","+p[1]); }'` +
    ` | /opt/spore/hello-rs --pipe` +
    ` | GOMAXPROCS=1 /opt/spore/hello-go --pipe` +
    ` | awk -F'|' 'BEGIN{q=sprintf("%c",39)}{split($5,a,","); printf "INSERT INTO pipe_events(item,doubled,rs_hash,go_len) VALUES(%s%s%s,%s,%s%s%s,%s);\\n", q, a[1], q, a[2], q, $4, q, $2}'` +
    ` | sqlite3 /workspace/polyglot.db`,
  `sqlite3 -header -column /workspace/polyglot.db "SELECT item, doubled, rs_hash, go_len FROM pipe_events ORDER BY id;"`,
].join(" && ");

export const POLYGLOT_FIELD_NOTE = [
  {
    tier: "Tier 1 — Core Agent Workhorses",
    langs: "QuickJS (JS), MicroPython, SQLite3, BusyBox sh",
    why: "Highest LLM first-shot accuracy, lowest syscall tax, zero JIT overhead. QuickJS handles JSON/MCP schemas cleanly; MicroPython covers Pythonic data shaping in ~460 KB; SQLite3 gives agents deterministic relational storage and query verification.",
  },
  {
    tier: "Tier 2 — Embedded Specialist Power",
    langs: "Lua 5.4 (283 KB), Janet (789 KB), TinyCC (C)",
    why: "Lua is the smallest full language VM for sandboxed user hooks and config filters. Janet ships a built-in PEG parser that beats fragile regexes for log/protocol extraction. TinyCC lets agents synthesize and run real ARM64 C repros in milliseconds.",
  },
  {
    tier: "Tier 3 — Prebuilt Static & Safe Systems Tools",
    langs: "Blood (bgrep/bfd/bdu/bjq/bawk), Static Rust (355 KB), Static Go (1.5 MB)",
    why: "In a 64 MiB no-JIT VM, ship compact prebuilt ARM64 binaries via R2 lazy mounts. Blood delivers zero-unsafe drop-in replacements for rg, fd, du, jq, and awk over a minimal 3-file lazy glibc 2.36 overlay; Rust wins on minimal musl footprint (355 KB); Go unlocks existing infra CLIs when pinned to GOMAXPROCS=1.",
  },
];

const POLYGLOT_PIPE_BINS = ["micropython", "lua", "hello-rs", "hello-go"];

const LANG_WARM_BINS = {
  lua: ["lua"],
  rust: ["hello-rs"],
  micropython: ["micropython"],
  janet: ["janet"],
  go: ["hello-go"],
  c: ["tcc", "tcc-sysroot.tar.gz"],
  beam: ["atomvm", "beam-demo.avm"],
  zero: ["zero"],
  ultra: ["ultra"],
  blood: ["bgrep", "bfd", "bdu", "bjq", "bawk"],
};

export const BLOOD_TOOL_IDS = ["bgrep", "bfd", "bdu", "bjq", "bawk"];

export const BLOOD_BENCH_SETUP_CMD = [
  `if [ ! -f /workspace/blood_bench/ready.txt ]; then`,
  `rm -rf /workspace/blood_bench && mkdir -p /workspace/blood_bench/src /workspace/blood_bench/cfg &&`,
  `qjs --std -e '
const dirs = 8, perDir = 5;
const regions = ["sjc","ewr","lhr","fra","nrt","sin"];
const statuses = [200,200,200,201,204,404,500];
for (let d = 0; d < dirs; d++) {
  os.mkdir("/workspace/blood_bench/src/mod" + d);
  for (let f = 0; f < perDir; f++) {
    let body = "module mod" + d + "_f" + f + "\\n";
    for (let r = 0; r < 24; r++) {
      body += "effect Log" + r + " { op emit(msg: String) -> Unit }\\n";
      body += "struct Packet" + d + "_" + f + "_" + r + " { id: u64, bytes: u32 }\\n";
      body += "fn handle_" + d + "_" + f + "_" + r + "(x: u64) -> u64 / {Log" + r + "} { x + " + (r + 1) + " }\\n";
    }
    const fd = std.open("/workspace/blood_bench/src/mod" + d + "/file" + f + ".blood", "w");
    fd.puts(body);
    fd.close();
  }
}
for (let c = 0; c < 24; c++) {
  const fd = std.open("/workspace/blood_bench/cfg/svc" + c + ".json", "w");
  fd.puts(JSON.stringify({ id: c, region: regions[c % regions.length], retries: (c % 4) + 1 }) + "\\n");
  fd.close();
}
const nd = std.open("/workspace/blood_bench/sample.ndjson", "w");
const csv = std.open("/workspace/blood_bench/data.csv", "w");
csv.puts("id,region,status,ms,bytes\\n");
for (let i = 0; i < 2000; i++) {
  const region = regions[i % regions.length];
  const status = statuses[i % statuses.length];
  const ms = ((i * 37) % 180) + 5;
  const bytes = ((i * 131) % 4096) + 64;
  nd.puts(JSON.stringify({ id: i + 1, region, status, ms, ok: status < 400 }) + "\\n");
  csv.puts((i + 1) + "," + region + "," + status + "," + ms + "," + bytes + "\\n");
}
nd.close();
csv.close();
const done = std.open("/workspace/blood_bench/ready.txt", "w");
done.puts("ok\\n");
done.close();
';`,
  `fi`,
].join(" ");

export const BLOOD_SUITE_BENCHMARKS = [
  {
    id: "bgrep-literal",
    tool: "bgrep",
    baselineTool: "rg",
    label: "literal 'fn ' count",
    desc: "Count literal 'fn ' matches across 40 Blood source modules",
    bloodCmd: `/opt/spore/bgrep -c 'fn ' blood_bench/src | awk -F: '{s+=$NF} END{print s}'`,
    baseCmd: `/opt/spore/rg -c 'fn ' blood_bench/src | awk -F: '{s+=$NF} END{print s}'`,
    checkParity: true,
  },
  {
    id: "bgrep-files",
    tool: "bgrep",
    baselineTool: "rg",
    label: "-l 'effect ' files",
    desc: "List files matching 'effect ' sorted",
    bloodCmd: `/opt/spore/bgrep -l 'effect ' blood_bench/src | sort | wc -l`,
    baseCmd: `/opt/spore/rg -l 'effect ' blood_bench/src | sort | wc -l`,
    checkParity: true,
  },
  {
    id: "bgrep-alternation",
    tool: "bgrep",
    baselineTool: "rg",
    label: "3-way alternation",
    desc: "Regex alternation 'fn |struct |effect ' total lines",
    bloodCmd: `/opt/spore/bgrep 'fn |struct |effect ' blood_bench/src | wc -l`,
    baseCmd: `/opt/spore/rg 'fn |struct |effect ' blood_bench/src | wc -l`,
    checkParity: true,
  },
  {
    id: "bgrep-list-files",
    tool: "bgrep",
    baselineTool: "rg",
    label: "--files tree scan",
    desc: "Enumerate all searchable files in corpus",
    bloodCmd: `/opt/spore/bgrep --files blood_bench | wc -l`,
    baseCmd: `/opt/spore/rg --files blood_bench | wc -l`,
    checkParity: true,
  },
  {
    id: "bfd-walk",
    tool: "bfd",
    baselineTool: "find",
    label: "full tree walk",
    desc: "Walk every file & directory under corpus",
    bloodCmd: `/opt/spore/bfd -H -I '' blood_bench | wc -l`,
    baseCmd: `find blood_bench -mindepth 1 | wc -l`,
    checkParity: true,
  },
  {
    id: "bfd-ext",
    tool: "bfd",
    baselineTool: "find",
    label: "-e blood filter",
    desc: "Find all .blood source files",
    bloodCmd: `/opt/spore/bfd -H -I -e blood '' blood_bench | wc -l`,
    baseCmd: `find blood_bench -name '*.blood' | wc -l`,
    checkParity: true,
  },
  {
    id: "bfd-dirs",
    tool: "bfd",
    baselineTool: "find",
    label: "-t d directories",
    desc: "List all subdirectories under corpus",
    bloodCmd: `/opt/spore/bfd -H -I -t d '' blood_bench | wc -l`,
    baseCmd: `find blood_bench -mindepth 1 -type d | wc -l`,
    checkParity: true,
  },
  {
    id: "bdu-json",
    tool: "bdu",
    baselineTool: "du",
    label: "--json disk total",
    desc: "Byte-exact JSON tree summary vs POSIX du -sk",
    bloodCmd: `/opt/spore/bdu --no-tui --json blood_bench | /opt/spore/bjq '.total_bytes'`,
    baseCmd: `du -sk blood_bench | awk '{print $1 * 1024}'`,
    checkParity: false,
  },
  {
    id: "bdu-by-ext",
    tool: "bdu",
    baselineTool: "du",
    label: "--by-ext breakdown",
    desc: "Group disk usage by file extension",
    bloodCmd: `/opt/spore/bdu --no-tui --by-ext blood_bench | head -n 4`,
    baseCmd: `du -sk blood_bench/src blood_bench/cfg`,
    checkParity: false,
  },
  {
    id: "bjq-filter",
    tool: "bjq",
    baselineTool: "jq",
    label: "NDJSON select>=400",
    desc: "Stream-filter error rows across 2,000 NDJSON records",
    bloodCmd: `/opt/spore/bjq -c 'select(.status >= 400)' blood_bench/sample.ndjson | wc -l`,
    baseCmd: `jq -c 'select(.status >= 400)' blood_bench/sample.ndjson | wc -l`,
    checkParity: true,
  },
  {
    id: "bjq-slurp-sum",
    tool: "bjq",
    baselineTool: "jq",
    label: "-s slurp sum(ms)",
    desc: "Slurp 2,000 records, filter status==200, sum ms",
    bloodCmd: `/opt/spore/bjq -s 'map(select(.status == 200) | .ms) | add' blood_bench/sample.ndjson`,
    baseCmd: `jq -s 'map(select(.status == 200) | .ms) | add' blood_bench/sample.ndjson`,
    checkParity: true,
  },
  {
    id: "bjq-group-by",
    tool: "bjq",
    baselineTool: "jq",
    label: "group_by(.region)",
    desc: "Group 2,000 records by region and count each bucket",
    bloodCmd: `/opt/spore/bjq -s -c 'group_by(.region) | map({r:.[0].region,n:length})' blood_bench/sample.ndjson`,
    baseCmd: `jq -s -c 'group_by(.region) | map({r:.[0].region,n:length})' blood_bench/sample.ndjson`,
    checkParity: true,
  },
  {
    id: "bjq-regex",
    tool: "bjq",
    baselineTool: "jq",
    label: "pure-Blood test()",
    desc: "Regex match region ^(sjc|ewr)$ in pure Blood",
    bloodCmd: `/opt/spore/bjq -c 'select(.region | test("^(sjc|ewr)$"))' blood_bench/sample.ndjson | wc -l`,
    baseCmd: `jq -c 'select(.region | test("^(sjc|ewr)$"))' blood_bench/sample.ndjson | wc -l`,
    checkParity: true,
  },
  {
    id: "bawk-sum-col",
    tool: "bawk",
    baselineTool: "awk",
    label: "CSV sum column $4",
    desc: "Sum latency column across 2,000 CSV rows",
    bloodCmd: `/opt/spore/bawk -F, 'NR>1{s+=$4} END{print s}' blood_bench/data.csv`,
    baseCmd: `awk -F, 'NR>1{s+=$4} END{print s}' blood_bench/data.csv`,
    checkParity: true,
  },
  {
    id: "bawk-regex-count",
    tool: "bawk",
    baselineTool: "awk",
    label: "regex status==200",
    desc: "Match regex and count matching NDJSON lines",
    bloodCmd: `/opt/spore/bawk -F, '/"status":200/{c+=1} END{print c}' blood_bench/sample.ndjson`,
    baseCmd: `awk -F, '/"status":200/{c+=1} END{print c}' blood_bench/sample.ndjson`,
    checkParity: true,
  },
  {
    id: "bawk-group",
    tool: "bawk",
    baselineTool: "awk",
    label: "assoc array group",
    desc: "Aggregate latency per region in associative array",
    bloodCmd: `/opt/spore/bawk -F, 'NR>1{a[$2]+=$4} END{for(k in a) print k,a[k]}' blood_bench/data.csv | sort | tr '\\n' ';'`,
    baseCmd: `awk -F, 'NR>1{a[$2]+=$4} END{for(k in a) print k,a[k]}' blood_bench/data.csv | sort | tr '\\n' ';'`,
    checkParity: true,
  },
  {
    id: "bawk-gsub",
    tool: "bawk",
    baselineTool: "awk",
    label: "gsub() rewrite",
    desc: "Global regex substitution across 2,000 CSV rows",
    bloodCmd: `/opt/spore/bawk '{n+=gsub(/sjc/,"SJC")} END{print n}' blood_bench/data.csv`,
    baseCmd: `awk '{n+=gsub(/sjc/,"SJC")} END{print n}' blood_bench/data.csv`,
    checkParity: true,
  },
];

export async function runBloodSuiteBenchmark({ env, box = null, tool = "all" }) {
  const startedAt = Date.now();
  const cleanTool = String(tool || "all").trim().toLowerCase();
  const selected =
    cleanTool === "all"
      ? BLOOD_SUITE_BENCHMARKS
      : BLOOD_SUITE_BENCHMARKS.filter((b) => b.tool === cleanTool);
  if (selected.length === 0) {
    return {
      ok: false,
      error: `Unknown Blood tool filter: ${cleanTool}`,
      tool: cleanTool,
      results: [],
      wallMs: Date.now() - startedAt,
    };
  }
  const targetBox = box || "polyglot-blood-bench";
  try {
    const warmBins = [...new Set([...BLOOD_TOOL_IDS, "rg"])];
    const batchCommands = [
      { cmd: BLOOD_BENCH_SETUP_CMD, shadow: false, timeoutMs: 25_000 },
      ...selected.flatMap((item) => [
        { cmd: item.bloodCmd, shadow: true, timeoutMs: 20_000 },
        { cmd: item.baseCmd, shadow: true, timeoutMs: 20_000 },
      ]),
    ];
    let batchResults = await execBatchBox(env, targetBox, batchCommands, 25_000, { warmBins });
    if (!batchResults) {
      const setupRes = await execBox(env, targetBox, BLOOD_BENCH_SETUP_CMD, 25_000, { warmBins });
      if ((setupRes?.exitCode ?? -1) !== 0) {
        return {
          ok: false,
          tool: cleanTool,
          error: `Corpus setup failed: ${String(setupRes?.stderr || setupRes?.stdout || "unknown error").slice(0, 200)}`,
          results: [],
          wallMs: Date.now() - startedAt,
        };
      }
      batchResults = [setupRes];
      for (const item of selected) {
        batchResults.push(await execBox(env, targetBox, item.bloodCmd, 20_000));
        batchResults.push(await execBox(env, targetBox, item.baseCmd, 20_000));
      }
    } else if ((batchResults[0]?.exitCode ?? -1) !== 0) {
      return {
        ok: false,
        tool: cleanTool,
        error: `Corpus setup failed: ${String(batchResults[0]?.stderr || batchResults[0]?.stdout || "unknown error").slice(0, 200)}`,
        results: [],
        wallMs: Date.now() - startedAt,
      };
    }

    const results = [];
    for (let idx = 0; idx < selected.length; idx += 1) {
      const item = selected[idx];
      const bloodRes = batchResults[1 + idx * 2];
      const baseRes = batchResults[2 + idx * 2];
      const bloodOut = String(bloodRes?.stdout || "").trim();
      const baseOut = String(baseRes?.stdout || "").trim();
      const bloodOk = (bloodRes?.exitCode ?? -1) === 0;
      const baseOk = (baseRes?.exitCode ?? -1) === 0;
      const bloodMs = Number(bloodRes?.execMs ?? 0);
      const baseMs = Number(baseRes?.execMs ?? 0);
      const parityOk = item.checkParity ? bloodOk && baseOk && bloodOut === baseOut : bloodOk && bloodOut.length > 0;
      const speedup = bloodMs > 0 && baseMs > 0 ? Math.round((baseMs / bloodMs) * 100) / 100 : null;
      results.push({
        id: item.id,
        tool: item.tool,
        baselineTool: item.baselineTool,
        label: item.label,
        desc: item.desc,
        bloodOk,
        baseOk,
        parityOk,
        checkParity: item.checkParity,
        bloodMs,
        baseMs,
        speedup,
        bloodSyscalls: Number(bloodRes?.kernel?.syscalls?.total ?? 0),
        baseSyscalls: Number(baseRes?.kernel?.syscalls?.total ?? 0),
        bloodOut: bloodOut.slice(0, 120),
        baseOut: baseOut.slice(0, 120),
        bloodErr: String(bloodRes?.stderr || bloodRes?.error || "").trim().slice(0, 160),
        baseErr: String(baseRes?.stderr || baseRes?.error || "").trim().slice(0, 160),
      });
    }

    return {
      ok: results.every((r) => r.bloodOk && r.parityOk),
      tool: cleanTool,
      count: results.length,
      passed: results.filter((r) => r.bloodOk && r.parityOk).length,
      wallMs: Date.now() - startedAt,
      results,
    };
  } catch (error) {
    return {
      ok: false,
      tool: cleanTool,
      error: `Blood benchmark suite failed: ${String(error?.message || error)}`,
      results: [],
      wallMs: Date.now() - startedAt,
    };
  }
}

function buildLibcfSearchPayload(n = 1024, d = 128, q = 1) {
  const buf = new Uint8Array((n + q) * d);
  for (let i = 0; i < buf.length; i++) {
    buf[i] = (i * 37 + 13) & 0x7f;
  }
  return buf;
}

export async function runPolyglotPing({ env, box = null, langId = "sh" }) {
  const startedAt = Date.now();
  const cleanId = String(langId || "sh").trim().toLowerCase();
  if (cleanId === "libcf" || cleanId === "libcf-simd") {
    const isSimd = cleanId === "libcf-simd";
    const meta = isSimd
      ? {
          id: "libcf-simd",
          name: "libcf C++23 SIMD128",
          runtime: "C++23 Wasm simd128 (leostera/libcf)",
          source: "env.LIBCF",
          binPath: "service:spore-libcf/search",
        }
      : {
          id: "libcf",
          name: "libcf C++23 Wasm",
          runtime: "C++23 Wasm (leostera/libcf)",
          source: "env.LIBCF",
          binPath: "service:spore-libcf/digest/1",
        };
    if (!env?.LIBCF || typeof env.LIBCF.fetch !== "function") {
      return {
        ...meta,
        ok: false,
        exitCode: 1,
        execMs: 0,
        wallMs: Date.now() - startedAt,
        syscallsTotal: 0,
        syscallsUnique: 0,
        faults: 0,
        stdout: "",
        stderr: "env.LIBCF service binding is not bound in this runtime.",
        ts: Date.now(),
      };
    }
    const t0 = performance.now();
    const targetUrl = isSimd
      ? ["https:", "", "spore-libcf.internal", "search?n=1024&d=128&q=1&k=4"].join("/")
      : ["https:", "", "spore-libcf.internal", "digest", "1"].join("/");
    const res = await env.LIBCF.fetch(
      new Request(targetUrl, {
        method: "POST",
        body: isSimd ? buildLibcfSearchPayload(1024, 128, 1) : "hello from spore",
      })
    );
    let stdout = "";
    let stderr = "";
    if (res.ok) {
      if (isSimd) {
        const out = new Uint8Array(await res.arrayBuffer());
        const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
        const topId = out.byteLength >= 4 ? view.getUint32(0, true) : 0;
        const topScore = out.byteLength >= 8 ? view.getInt32(4, true) : 0;
        stdout = `1024x128 int8 SIMD top-4 -> id=${topId} score=${topScore} (${out.byteLength}B)`;
      } else {
        const digest = (await res.text()).trim();
        stdout = `sha256=${digest.slice(0, 24)}...`;
      }
    } else {
      stderr = `libcf HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`;
    }
    const execMs = Math.max(0, Math.round((performance.now() - t0) * 10) / 10);
    return {
      ...meta,
      ok: res.ok,
      exitCode: res.ok ? 0 : res.status,
      execMs,
      wallMs: Date.now() - startedAt,
      syscallsTotal: 0,
      syscallsUnique: 0,
      faults: 0,
      stdout,
      stderr,
      ts: Date.now(),
    };
  }
  if (cleanId === "pipe") {
    const pipeBox = box || "polyglot-pipe";
    const pipeRes = await execBox(env, pipeBox, POLYGLOT_PIPE_CMD, 25_000, { warmBins: POLYGLOT_PIPE_BINS });
    const pipeK = pipeRes?.kernel || {};
    return {
      ok: (pipeRes?.exitCode ?? -1) === 0,
      id: "pipe",
      name: "7-Stage POSIX Pipe",
      runtime: "py | lua | qjs | rs | go | awk | sqlite",
      source: "pipeline",
      exitCode: pipeRes?.exitCode ?? -1,
      execMs: Number(pipeRes?.execMs ?? 0),
      wallMs: Date.now() - startedAt,
      syscallsTotal: Number(pipeK.syscalls?.total ?? 0),
      syscallsUnique: Number(pipeK.syscalls?.unique ?? 0),
      faults: Number(pipeK.faults ?? 0),
      stdout: String(pipeRes?.stdout || "").trim().slice(0, 260),
      stderr: String(pipeRes?.stderr || "").trim().slice(0, 160),
      ts: Date.now(),
    };
  }
  const custom=languages.find(l=>l.id===cleanId);
  if(custom?.phase==="unavailable") {
    return {ok:false,id:cleanId,phase:custom.phase,executed:false,exitCode:null,stderr:custom.detail,code:"RUNNER_UNAVAILABLE"};
  }
  const lang = cleanId === "ultra" ? {
    id:"ultra",name:"Ultra",runtime:"Ultra ARM64 JIT",source:"SHA-256 pinned R2",binPath:"/opt/spore/ultra",
    cmd:`d=$(mktemp -d) && printf '%s\\n' 'extern "libc"' 'ext puts (s:str) -> i32' '' 'io main ()' '  _ = puts "hello from ultra on spore"' '  0' > "$d/main.ultra" && /opt/spore/ultra run "$d/main.ultra"`,
    agentRole:"Run Ultra source under the ARM64 JIT.",
  } : cleanId === "zero" ? {
    id:"zero", name:"Zerolang · verify only", runtime:"Zero 0.14.0 ARM64 verifier + AArch64 emulator + wasm32 interpreter",
    binPath:"/opt/spore/zero",source:"SHA-256 pinned release",cmd:ZERO_VERIFY,
    agentRole:"Verify a constant-return leaf. No guest execution or runtime score.",
  } : POLYGLOT_LANGUAGES.find((l) => l.id === cleanId);
  if (!lang) {return {ok:false,id:cleanId,executed:false,code:"UNKNOWN_LANGUAGE",stderr:"Unknown language"};}
  const targetBox = box || `polyglot-lang-${lang.id}`;
  const bins = LANG_WARM_BINS[lang.id];
  const res = await execBox(env, targetBox, lang.cmd, 20_000, bins?.length ? { warmBins: bins, ...(lang.id==="ultra"?{shadow:true}:{}) } : null);
  const k = res?.kernel || {};
  return {
    ok: (res?.exitCode ?? -1) === 0,
    id: lang.id,
    ...(lang.id === "zero" ? { phase:"verify", executed:false } : {}),
    name: lang.name,
    runtime: lang.runtime,
    source: lang.source,
    binPath: lang.binPath,
    exitCode: res?.exitCode ?? -1,
    execMs: Number(res?.execMs ?? 0),
    wallMs: Date.now() - startedAt,
    syscallsTotal: Number(k.syscalls?.total ?? 0),
    syscallsUnique: Number(k.syscalls?.unique ?? 0),
    faults: Number(k.faults ?? 0),
    stdout: String(res?.stdout || "").trim().slice(0, 160),
    stderr: String(res?.stderr || "").trim().slice(0, 160),
    agentRole: lang.agentRole,
    ts: Date.now(),
  };
}

export async function runPolyglotBenchmark({ env, box = null }) {
  const startedAt = Date.now();

  try {
    const runOne = async (lang) => {
      const targetBox = box || `polyglot-lang-${lang.id}`;
      const bins = LANG_WARM_BINS[lang.id];
      if (bins?.length) {await warmBinsBox(env, targetBox, bins);}
      const sizeRes = await execBox(
        env,
        targetBox,
        `stat -c%s '${lang.binPath}' 2>/dev/null || wc -c < '${lang.binPath}'`,
        15_000
      );
      const parsedBytes = Number(String(sizeRes?.stdout || "").trim().split(/\s+/)[0]);
      const binaryBytes = Number.isFinite(parsedBytes) && parsedBytes > 0 ? parsedBytes : null;
      const res = await execBox(env, targetBox, lang.cmd, 20_000);
      const k = res?.kernel || {};
      return {
        id: lang.id,
        name: lang.name,
        runtime: lang.runtime,
        source: lang.source,
        binPath: lang.binPath,
        binaryBytes,
        exitCode: res?.exitCode ?? -1,
        ok: (res?.exitCode ?? -1) === 0,
        execMs: Number(res?.execMs ?? 0),
        syscallsTotal: Number(k.syscalls?.total ?? 0),
        syscallsUnique: Number(k.syscalls?.unique ?? 0),
        faults: Number(k.faults ?? 0),
        stdout: String(res?.stdout || "").trim().slice(0, 160),
        stderr: String(res?.stderr || "").trim().slice(0, 160),
        agentRole: lang.agentRole,
      };
    };

    const runPipe = async () => {
      const pipeBox = box || "polyglot-pipe";
      await warmBinsBox(env, pipeBox, POLYGLOT_PIPE_BINS);
      return execBox(env, pipeBox, POLYGLOT_PIPE_CMD, 25_000);
    };

    const [results, pipeRes] = await Promise.all([
      Promise.all(POLYGLOT_LANGUAGES.map((lang) => runOne(lang))),
      runPipe(),
    ]);
    const pipeK = pipeRes?.kernel || {};

    return {
      ok: results.every((r) => r.ok) && (pipeRes?.exitCode ?? -1) === 0,
      wallMs: Date.now() - startedAt,
      count: results.length,
      results,
      pipe: {
        stages: ["micropython", "lua", "qjs", "hello-rs", "hello-go", "awk", "sqlite3"],
        exitCode: pipeRes?.exitCode ?? -1,
        ok: (pipeRes?.exitCode ?? -1) === 0,
        execMs: Number(pipeRes?.execMs ?? 0),
        syscallsTotal: Number(pipeK.syscalls?.total ?? 0),
        execveCount: Array.isArray(pipeK.execs) ? pipeK.execs.length : 0,
        stdout: String(pipeRes?.stdout || "").trim(),
        stderr: String(pipeRes?.stderr || "").trim(),
      },
      fieldNote: POLYGLOT_FIELD_NOTE,
    };
  } catch (error) {
    return {
      ok: false,
      wallMs: Date.now() - startedAt,
      error: `Polyglot benchmark failed inside Durable Object: ${String(error?.message || error)}`,
      results: [],
    };
  }
}
