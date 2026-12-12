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

const BLOOD_README = `# Blood in a Durable Object

Five memory-safe CLI tools written end-to-end in **Blood** (\`zero unsafe\`, refinement types, typed effects, no GC) running natively on **Linux 7.3 aarch64** inside a zero-container Cloudflare Durable Object.

## Installed Blood Tools (\`/opt/spore\`)

| Tool | Version | Replaces | Workloads in \`bench.sh\` |
| :--- | :--- | :--- | :--- |
| \`bgrep\` | \`0.1.7\` | \`rg\` / \`grep\` | literal \`fn \`, \`-l\`, \`-c\`, 3-way alternation, \`--files\` |
| \`bfd\` | \`0.1.2\` | \`fd\` / \`find\` | full tree walk, \`-e blood\`, \`-t d\` |
| \`bdu\` | \`0.1.1\` | \`du\` / \`dust\` | \`--json\` byte-exact total, \`--by-ext\` |
| \`bjq\` | \`0.1.1\` | \`jq\` (streaming JSON) | \`select(>=400)\`, \`-s\` slurp sum, \`group_by\`, pure-Blood \`test()\` |
| \`bawk\` | \`0.1.1\` | \`awk\` (POSIX + SIMD) | CSV column sum, regex count, assoc array group, \`gsub()\` |

## How It Works (Zero Containers)

- Spore's \`LinuxBox\` Durable Object runs an unmodified Linux 7.3 \`aarch64\` kernel (\`unkernel\`).
- Blood's official \`linux-arm64\` PIE binaries are stored in R2 \`SPORE_BINS\` and mounted lazily at \`/opt/spore\`.
- A minimal 3-file Debian 12 \`glibc 2.36\` \`aarch64\` runtime (\`ld-linux-aarch64.so.1\`, \`libc.so.6\`, \`libm.so.6\`) is mounted lazily at \`/lib\` and \`/lib/aarch64-linux-gnu\` — **0 bytes added to the Worker bundle**.
- Sync binaries into your R2 bucket with \`npm run sync:blood-bins\` (\`scripts/sync-blood-bins-to-r2.mjs\`).

## Try It Live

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

ensure_corpus() {
  if [ -f /tmp/blood-suite/.ready-v2 ]; then
    return 0
  fi
  rm -rf /tmp/blood-suite
  mkdir -p /tmp/blood-suite/src /tmp/blood-suite/cfg
  qjs --std -e '
const dirs = 8, perDir = 5;
const regions = ["sjc","ewr","lhr","fra","nrt","sin"];
const statuses = [200,200,200,201,204,404,500];
for (let d = 0; d < dirs; d++) {
  os.mkdir("/tmp/blood-suite/src/mod" + d);
  for (let f = 0; f < perDir; f++) {
    let body = "module mod" + d + "_f" + f + "\\n";
    for (let r = 0; r < 24; r++) {
      body += "effect Log" + r + " { op emit(msg: String) -> Unit }\\n";
      body += "struct Packet" + d + "_" + f + "_" + r + " { id: u64, bytes: u32 }\\n";
      body += "fn handle_" + d + "_" + f + "_" + r + "(x: u64) -> u64 / {Log" + r + "} { x + " + (r + 1) + " }\\n";
    }
    const fd = std.open("/tmp/blood-suite/src/mod" + d + "/file" + f + ".blood", "w");
    fd.puts(body);
    fd.close();
  }
}
for (let c = 0; c < 24; c++) {
  const fd = std.open("/tmp/blood-suite/cfg/svc" + c + ".json", "w");
  fd.puts(JSON.stringify({ id: c, region: regions[c % regions.length], retries: (c % 4) + 1 }) + "\\n");
  fd.close();
}
const csv = std.open("/tmp/blood-suite/data.csv", "w");
csv.puts("id,region,status,ms,bytes\\n");
for (let i = 0; i < 2000; i++) {
  const region = regions[i % regions.length];
  const status = statuses[i % statuses.length];
  const ms = ((i * 37) % 180) + 5;
  const bytes = ((i * 131) % 4096) + 64;
  csv.puts((i + 1) + "," + region + "," + status + "," + ms + "," + bytes + "\\n");
}
csv.close();
const done = std.open("/tmp/blood-suite/.ready-v2", "w");
done.puts("ok\\n");
done.close();
'
}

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
  echo "=== bgrep vs rg (40 Blood modules) ==="
  echo "literal 'fn '    bgrep=$(bgrep -c 'fn ' /tmp/blood-suite/src | awk -F: '{s+=$NF} END{print s}')  rg=$(rg -c 'fn ' /tmp/blood-suite/src | awk -F: '{s+=$NF} END{print s}')"
  echo "-l 'effect '     bgrep=$(bgrep -l 'effect ' /tmp/blood-suite/src | sort | wc -l | tr -d ' ')  rg=$(rg -l 'effect ' /tmp/blood-suite/src | sort | wc -l | tr -d ' ')"
  echo "3-way regex      bgrep=$(bgrep 'fn |struct |effect ' /tmp/blood-suite/src | wc -l | tr -d ' ')  rg=$(rg 'fn |struct |effect ' /tmp/blood-suite/src | wc -l | tr -d ' ')"
  echo "--files          bgrep=$(bgrep --files /tmp/blood-suite | wc -l | tr -d ' ')  rg=$(rg --files /tmp/blood-suite | wc -l | tr -d ' ')"
}

run_bfd() {
  echo ""
  echo "=== bfd vs find ==="
  echo "full tree walk   bfd=$(bfd -H -I '' /tmp/blood-suite | wc -l | tr -d ' ')  find=$(find /tmp/blood-suite -mindepth 1 | wc -l | tr -d ' ')"
  echo "-e blood         bfd=$(bfd -H -I -e blood '' /tmp/blood-suite | wc -l | tr -d ' ')  find=$(find /tmp/blood-suite -name '*.blood' | wc -l | tr -d ' ')"
  echo "-t d dirs        bfd=$(bfd -H -I -t d '' /tmp/blood-suite | wc -l | tr -d ' ')  find=$(find /tmp/blood-suite -mindepth 1 -type d | wc -l | tr -d ' ')"
}

run_bdu() {
  echo ""
  echo "=== bdu vs du ==="
  echo "--json bytes     bdu=$(bdu --no-tui --json /tmp/blood-suite | bjq '.total_bytes')  du_est=$(du -sk /tmp/blood-suite | awk '{print $1 * 1024}')"
  bdu --no-tui --by-ext /tmp/blood-suite | head -n 5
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
  echo "=== bawk vs awk (2000-row CSV + NDJSON) ==="
  echo "CSV sum col 4    bawk=$(bawk -F, 'NR>1{s+=$4} END{print s}' /tmp/blood-suite/data.csv)  awk=$(awk -F, 'NR>1{s+=$4} END{print s}' /tmp/blood-suite/data.csv)"
  echo "regex status=200 bawk=$(bawk -F, '/"status":200/{c+=1} END{print c}' sample.ndjson)  awk=$(awk -F, '/"status":200/{c+=1} END{print c}' sample.ndjson)"
  echo "assoc group      bawk=$(bawk -F, 'NR>1{a[$2]+=$4} END{for(k in a) print k,a[k]}' /tmp/blood-suite/data.csv | sort | tr '\\n' ';')"
  echo "gsub() rewrites  bawk=$(bawk '{n+=gsub(/sjc/,"SJC")} END{print n}' /tmp/blood-suite/data.csv)  awk=$(awk '{n+=gsub(/sjc/,"SJC")} END{print n}' /tmp/blood-suite/data.csv)"
}

ensure_corpus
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
    <div class="tag">BLOOD × LINUX 7.3 AARCH64 DO · 5 TOOLS · 17 WORKLOADS</div>
    <h1>Blood CLI Tools Live in a Durable Object</h1>
    <p>Real <code>bgrep</code>, <code>bfd</code>, <code>bdu</code>, <code>bjq</code>, and <code>bawk</code> aarch64 ELF binaries running head-to-head inside Spore via lazy R2 glibc 2.36.</p>
    <div class="bar">
      <button class="primary" data-cmd="sh bench.sh all">Run All 5 Tools</button>
      <button data-cmd="sh bench.sh bgrep">bgrep vs rg</button>
      <button data-cmd="sh bench.sh bfd">bfd vs find</button>
      <button data-cmd="sh bench.sh bdu">bdu vs du</button>
      <button data-cmd="sh bench.sh bjq">bjq vs jq</button>
      <button data-cmd="sh bench.sh bawk">bawk vs awk</button>
    </div>
    <pre id="out">Click any button to execute Blood binaries live inside this Durable Object.</pre>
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
  return {
    "README.md": BLOOD_README,
    "bench.sh": BLOOD_BENCH_SH,
    "index.html": BLOOD_INDEX_HTML,
    "sample.ndjson": buildSampleNdjson(),
  };
}
