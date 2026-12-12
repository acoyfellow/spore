const REGIONS = ["sjc", "ewr", "lhr", "fra", "nrt", "sin"];
const STATUSES = [200, 200, 200, 201, 204, 404, 500];

function buildSampleNdjson() {
  const lines = [];
  for (let i = 0; i < 2000; i += 1) {
    const status = STATUSES[i % STATUSES.length];
    lines.push(
      JSON.stringify({
        id: i + 1,
        region: REGIONS[i % REGIONS.length],
        status,
        ms: ((i * 37) % 180) + 5,
        ok: status < 400,
      })
    );
  }
  return `${lines.join("\n")}\n`;
}

function buildDataCsv() {
  const lines = ["id,region,status,ms,bytes"];
  for (let i = 0; i < 2000; i += 1) {
    const region = REGIONS[i % REGIONS.length];
    const status = STATUSES[i % STATUSES.length];
    const ms = ((i * 37) % 180) + 5;
    const bytes = ((i * 131) % 4096) + 64;
    lines.push(`${i + 1},${region},${status},${ms},${bytes}`);
  }
  return `${lines.join("\n")}\n`;
}

const HELLO_BLOOD = `module hello

effect Console {
  op println(msg: String) -> Unit
}

struct EdgeRun {
  region: String,
  latency_ms: u32,
  memory_safe: bool,
}

fn format_summary(run: EdgeRun) -> String {
  run.region
}

fn greet_spore(region: String) -> u32 / {Console} {
  let run = EdgeRun {
    region: region,
    latency_ms: 4,
    memory_safe: true,
  }
  perform Console.println(format_summary(run))
  run.latency_ms
}

fn main() -> u32 {
  handle greet_spore("ewr") with {
    Console.println(msg) -> resume(())
  }
}
`;

const EFFECTS_BLOOD = `module effects

effect Log {
  op info(topic: String, msg: String) -> Unit
  op warn(topic: String, msg: String) -> Unit
}

effect Metrics {
  op count(name: String, delta: u64) -> Unit
  op timing(name: String, ms: u32) -> Unit
}

struct AuditEvent {
  seq: u64,
  box_name: String,
  syscalls: u32,
}

fn record_audit(ev: AuditEvent) -> u64 / {Log, Metrics} {
  perform Log.info("audit", ev.box_name)
  perform Metrics.count("syscalls_total", ev.syscalls as u64)
  ev.seq + 1
}
`;

const PACKETS_BLOOD = `module packets

effect NetGuard {
  op deny_egress(dest: String) -> Unit
}

struct Frame {
  id: u64,
  region: String,
  status: u16,
  bytes: u32,
}

fn is_error_status(frame: Frame) -> bool {
  frame.status >= 400
}

fn inspect_frame(frame: Frame) -> u32 / {NetGuard} {
  if is_error_status(frame) {
    perform NetGuard.deny_egress(frame.region)
    return 0
  }
  frame.bytes
}
`;

function buildBloodModuleSource(dirIdx, fileIdx) {
  const lines = [`module mod${dirIdx}_f${fileIdx}`];
  for (let r = 0; r < 24; r += 1) {
    lines.push(`effect Log${r} { op emit(msg: String) -> Unit }`);
    lines.push(`struct Packet${dirIdx}_${fileIdx}_${r} { id: u64, bytes: u32 }`);
    lines.push(
      `fn handle_${dirIdx}_${fileIdx}_${r}(x: u64) -> u64 / {Log${r}} { x + ${r + 1} }`
    );
  }
  return `${lines.join("\n")}\n`;
}

const BLOOD_README = `# Blood in a Durable Object

Five memory-safe CLI tools written end-to-end in **Blood** (\`zero unsafe\`, refinement types, typed effects, no GC) running natively on **Linux 7.3 aarch64** inside a zero-container Cloudflare Durable Object.

## Repository Layout (All Live & Editable)

- \`examples/hello.blood\` — entry-point Blood module with \`effect Console\` and algebraic \`handle ... with\`.
- \`examples/effects.blood\` — composable \`Log\` and \`Metrics\` effect declarations.
- \`examples/packets.blood\` — zero-unsafe packet inspection with \`NetGuard\` effect.
- \`src/mod0/file0.blood\` … \`src/mod7/file4.blood\` — 40 live Blood modules (960 functions, 960 structs, 960 effects) searched directly by \`bgrep\`, \`bfd\`, and \`bdu\`.
- \`cfg/svc0.json\` … \`cfg/svc7.json\` — service config JSON fixtures.
- \`data.csv\` & \`sample.ndjson\` — 2,000-row structured telemetry datasets queried directly by \`bawk\` and \`bjq\`.
- \`bench.sh\` & \`index.html\` — head-to-head parity suite and interactive runner.

## Installed Blood Tools (\`/opt/spore\`)

| Tool | Version | Replaces | Workloads in \`bench.sh\` |
| :--- | :--- | :--- | :--- |
| \`bgrep\` | \`0.1.7\` | \`rg\` / \`grep\` | literal \`fn \`, \`-l\`, \`-c\`, 3-way alternation, \`--files\` |
| \`bfd\` | \`0.1.2\` | \`fd\` / \`find\` | full tree walk, \`-e blood\`, \`-t d\` |
| \`bdu\` | \`0.1.1\` | \`du\` / \`dust\` | \`--json\` byte-exact total, \`--by-ext\` |
| \`bjq\` | \`0.1.1\` | \`jq\` (streaming JSON) | \`select(>=400)\`, \`-s\` slurp sum, \`group_by\`, pure-Blood \`test()\` |
| \`bawk\` | \`0.1.1\` | \`awk\` (POSIX + SIMD) | CSV column sum, regex count, assoc array group, \`gsub()\` |

## Try It Live

Edit any \`.blood\` file above, then run:

\`\`\`sh
sh bench.sh all
sh bench.sh bgrep
sh bench.sh bfd
sh bench.sh bdu
sh bench.sh bjq
sh bench.sh bawk
\`\`\`
`;

const BLOOD_BENCH_SH = `#!/bin/sh
set -eu
MODE="\${1:-all}"

run_versions() {
  echo "=== Blood Tools Versions ==="
  bjq --version
  bgrep --version
  bawk --version
  bfd --version
  bdu --version
}

run_bgrep() {
  echo ""
  echo "=== bgrep vs rg (40 live Blood modules in ./src) ==="
  echo "literal 'fn '    bgrep=$(bgrep -c 'fn ' src | awk -F: '{s+=$NF} END{print s}')  rg=$(rg -c 'fn ' src | awk -F: '{s+=$NF} END{print s}')"
  echo "-l 'effect '     bgrep=$(bgrep -l 'effect ' src | sort | wc -l | tr -d ' ')  rg=$(rg -l 'effect ' src | sort | wc -l | tr -d ' ')"
  echo "3-way regex      bgrep=$(bgrep 'fn |struct |effect ' src | wc -l | tr -d ' ')  rg=$(rg 'fn |struct |effect ' src | wc -l | tr -d ' ')"
  echo "--files          bgrep=$(bgrep --files . | wc -l | tr -d ' ')  rg=$(rg --files . | wc -l | tr -d ' ')"
}

run_bfd() {
  echo ""
  echo "=== bfd vs find (live workspace tree) ==="
  echo "full tree walk   bfd=$(bfd -H -I '' src examples cfg | wc -l | tr -d ' ')  find=$(find src examples cfg -mindepth 1 | wc -l | tr -d ' ')"
  echo "-e blood         bfd=$(bfd -H -I -e blood '' . | wc -l | tr -d ' ')  find=$(find . -name '*.blood' | wc -l | tr -d ' ')"
  echo "-t d dirs        bfd=$(bfd -H -I -t d '' src examples cfg | wc -l | tr -d ' ')  find=$(find src examples cfg -mindepth 1 -type d | wc -l | tr -d ' ')"
}

run_bdu() {
  echo ""
  echo "=== bdu vs du (live workspace bytes) ==="
  echo "--json bytes     bdu=$(bdu --no-tui --json src examples cfg | bjq '.total_bytes')  du_est=$(du -sk src examples cfg | awk '{s+=$1} END{print s * 1024}')"
  bdu --no-tui --by-ext . | head -n 6
}

run_bjq() {
  echo ""
  echo "=== bjq vs jq (2000-line sample.ndjson) ==="
  echo "select >= 400    bjq=$(bjq -c 'select(.status >= 400)' sample.ndjson | wc -l | tr -d ' ')  jq=$(jq -c 'select(.status >= 400)' sample.ndjson | wc -l | tr -d ' ')"
  echo "-s slurp sum     bjq=$(bjq -s 'map(select(.status == 200) | .ms) | add' sample.ndjson)  jq=$(jq -s 'map(select(.status == 200) | .ms) | add' sample.ndjson)"
  echo "group_by(.region) bjq=$(bjq -s -c 'group_by(.region) | map({r:.[0].region,n:length})' sample.ndjson)"
  echo "pure-Blood regex bjq=$(bjq -c 'select(.region | test("^(sjc|ewr)$"))' sample.ndjson | wc -l | tr -d ' ')  jq=$(jq -c 'select(.region | test("^(sjc|ewr)$"))' sample.ndjson | wc -l | tr -d ' ')"
}

run_bawk() {
  echo ""
  echo "=== bawk vs awk (2000-row data.csv + sample.ndjson) ==="
  echo "CSV sum col 4    bawk=$(bawk -F, 'NR>1{s+=$4} END{print s}' data.csv)  awk=$(awk -F, 'NR>1{s+=$4} END{print s}' data.csv)"
  echo "regex status=200 bawk=$(bawk -F, '/"status":200/{c+=1} END{print c}' sample.ndjson)  awk=$(awk -F, '/"status":200/{c+=1} END{print c}' sample.ndjson)"
  echo "assoc group      bawk=$(bawk -F, 'NR>1{a[$2]+=$4} END{for(k in a) print k,a[k]}' data.csv | sort | tr '\\n' ';')"
  echo "gsub() rewrites  bawk=$(bawk '{n+=gsub(/sjc/,"SJC")} END{print n}' data.csv)  awk=$(awk '{n+=gsub(/sjc/,"SJC")} END{print n}' data.csv)"
}

case "$MODE" in
  bgrep) run_bgrep ;;
  bfd) run_bfd ;;
  bdu) run_bdu ;;
  bjq) run_bjq ;;
  bawk) run_bawk ;;
  all|*)
    run_versions
    run_bgrep
    run_bfd
    run_bdu
    run_bjq
    run_bawk
    ;;
esac
`;

const BLOOD_INDEX_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Blood in a Durable Object — acoyfellow/blood</title>
  <style>
    :root { color-scheme: dark; --bg: #0a0a0a; --fg: #f2f2f2; --muted: #8a8a8a; --red: #dc1f3a; --panel: #121212; --line: #232323; }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--bg); color: var(--fg); font: 14px/1.55 ui-monospace, SFMono-Regular, Menlo, monospace; padding: 32px 20px; }
    main { max-width: 860px; margin: 0 auto; }
    h1 { margin: 0 0 8px; font-size: 24px; letter-spacing: 0.02em; }
    .tag { display: inline-block; color: var(--red); border: 1px solid #3c141b; background: #1d0b0e; padding: 2px 8px; font-size: 12px; margin-bottom: 14px; }
    p { color: var(--muted); margin: 0 0 20px; }
    .bar { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
    button { background: var(--panel); color: var(--fg); border: 1px solid var(--line); padding: 8px 13px; font: inherit; cursor: pointer; }
    button:hover { border-color: var(--red); }
    button.primary { background: var(--red); border-color: var(--red); color: #fff; }
    pre { margin: 0; background: var(--panel); border: 1px solid var(--line); padding: 16px; min-height: 240px; overflow-x: auto; white-space: pre-wrap; }
    .meta { margin-top: 10px; font-size: 12px; color: var(--muted); }
  </style>
</head>
<body>
  <main>
    <div class="tag">BLOOD × LINUX 7.3 AARCH64 DO · 43 LIVE .BLOOD FILES · 5 TOOLS</div>
    <h1>Blood CLI Tools Live in a Durable Object</h1>
    <p>Real <code>bgrep</code>, <code>bfd</code>, <code>bdu</code>, <code>bjq</code>, and <code>bawk</code> aarch64 ELF binaries running directly over the editable <code>.blood</code> files in this workspace.</p>
    <div class="bar">
      <button class="primary" data-cmd="sh bench.sh all">Run All 5 Tools</button>
      <button data-cmd="sh bench.sh bgrep">bgrep vs rg</button>
      <button data-cmd="sh bench.sh bfd">bfd vs find</button>
      <button data-cmd="sh bench.sh bdu">bdu vs du</button>
      <button data-cmd="sh bench.sh bjq">bjq vs jq</button>
      <button data-cmd="sh bench.sh bawk">bawk vs awk</button>
    </div>
    <pre id="out">Click any button to execute Blood binaries live against this workspace.</pre>
    <div class="meta" id="meta"></div>
  </main>
  <script>
    const out = document.getElementById("out");
    const meta = document.getElementById("meta");
    async function run(cmd) {
      out.textContent = "$ " + cmd + "\\nRunning inside Linux 7.3 aarch64 DO...";
      meta.textContent = "";
      try {
        const started = performance.now();
        const res = await fetch("/api/exec?box=blood", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cmd, timeoutMs: 30000 }),
        });
        const data = await res.json();
        const wallMs = Math.round(performance.now() - started);
        out.textContent = "$ " + cmd + "\\n\\n" + (data.stdout || "") + (data.stderr ? "\\n[stderr]\\n" + data.stderr : "");
        meta.textContent = "exit=" + data.exitCode + " · wall=" + wallMs + "ms (network+DO) · shadow=" + Boolean(data.shadow) + " · receipt=" + (data.receipt && data.receipt.entryHash ? data.receipt.entryHash.slice(0, 12) : "n/a");
      } catch (err) {
        out.textContent = "Error: " + String(err);
      }
    }
    for (const btn of document.querySelectorAll("button[data-cmd]")) {
      btn.addEventListener("click", () => run(btn.getAttribute("data-cmd")));
    }
  </script>
</body>
</html>
`;

export function buildBloodSeedFiles() {
  const files = {
    "README.md": BLOOD_README,
    "bench.sh": BLOOD_BENCH_SH,
    "index.html": BLOOD_INDEX_HTML,
    "data.csv": buildDataCsv(),
    "sample.ndjson": buildSampleNdjson(),
    "examples/hello.blood": HELLO_BLOOD,
    "examples/effects.blood": EFFECTS_BLOOD,
    "examples/packets.blood": PACKETS_BLOOD,
  };
  for (let d = 0; d < 8; d += 1) {
    for (let f = 0; f < 5; f += 1) {
      files[`src/mod${d}/file${f}.blood`] = buildBloodModuleSource(d, f);
    }
  }
  for (let c = 0; c < 8; c += 1) {
    files[`cfg/svc${c}.json`] = `${JSON.stringify({ id: c, region: REGIONS[c % REGIONS.length], retries: (c % 4) + 1 }, null, 2)}\n`;
  }
  return files;
}
