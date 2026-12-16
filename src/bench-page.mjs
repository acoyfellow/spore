import { renderHeadMeta } from "./seo.mjs";

// Serialized into the browser runner as well as used by the CLI. Keep self-contained.
export async function parallelReadback(base,box) {
  const start=performance.now();
  const rows=await Promise.all(Array.from({length:5},async (_,i)=>{
    const res=await fetch(base+'/api/files/base.txt?box='+encodeURIComponent(box)+'&sample='+i,{cache:'no-store',credentials:'omit',redirect:'error'});
    return {status:res.status,text:await res.text()};
  }));
  for(const row of rows) {
    if(row.status!==200 || row.text!=='seed\n') {throw new Error('Post-rewind content mismatch');}
  }
  return {wallMs:Math.round(performance.now()-start),verified:rows.length};
}

export function renderBenchHtml(origin) {
  const base = String(origin || "https://spore.customer0.dev").replace(/\/+$/, "");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
${renderHeadMeta(base)}
<link rel="preload" href="/fonts/ObelMono-VF.woff2" as="font" type="font/woff2" crossorigin>
<style>
  @font-face{font-family:"Obel Mono";font-style:normal;font-weight:100 900;font-display:swap;src:url("/fonts/ObelMono-VF.woff2") format("woff2")}
  *{box-sizing:border-box}
  body{margin:0;background:#090b0f;color:#e5eaf2;font-family:"Obel Mono",ui-monospace,SFMono-Regular,Menlo,monospace;font-feature-settings:"ss01";min-height:100vh}
  header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-bottom:1px solid #1d2330;background:#0e1118;flex-wrap:wrap}
  .brand{display:flex;align-items:center;gap:8px;font-weight:700;font-size:14px}
  .dot{width:8px;height:8px;border-radius:99px;background:#22c55e;box-shadow:0 0 8px #22c55e}
  .nav{display:flex;gap:10px;align-items:center;font-size:12px}
  a{color:#93c5fd;text-decoration:none}
  a:hover{text-decoration:underline}
  main{max-width:960px;margin:0 auto;padding:20px 16px 48px}
  h1{font-size:18px;margin:0 0 8px}
  h2{font-size:14px;margin:26px 0 10px;color:#93c5fd}
  p{font-size:12.5px;line-height:1.6;color:#9aa7bd;margin:0 0 14px}
  .bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:16px}
  button{background:#151b26;border:1px solid #283245;color:#dbe4f3;padding:7px 12px;border-radius:7px;font:inherit;font-size:12px;cursor:pointer}
  button:hover:not(:disabled){border-color:#3b82f6;color:#fff}
  button:disabled{opacity:.55;cursor:wait}
  .status{font-size:12px;color:#8c98ae}
  table{width:100%;border-collapse:collapse;font-size:12px;margin-bottom:16px}
  th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #1d2330;vertical-align:top}
  th{color:#8c98ae;font-weight:600;background:#0e1118}
  .num{text-align:right;white-space:nowrap}
  .ok{color:#4ade80}
  .warn{color:#fbbf24}
  .box{background:#0e1118;border:1px solid #1d2330;border-radius:8px;padding:12px 14px;font-size:12px;line-height:1.6;color:#cbd5e1;overflow-x:auto}
  code{color:#e5eaf2}
  .note{font-size:11.5px;color:#64748b}
</style>
</head>
<body>
<header>
  <div class="brand"><span class="dot"></span><span>spore / bench</span></div>
  <div class="nav">
    <a href="/">Terminal</a>
    <a href="/mcp">MCP</a>
    <a href="https://github.com/acoyfellow/spore">GitHub</a>
  </div>
</header>
<main>
  <h1>Live edge benchmark &amp; honest comparison</h1>
  <p>Click <strong>Run live benchmark</strong> to measure fresh Durable Objects on this exact edge deployment from your browser. Uses anonymous scratch boxes subject to the server’s expiry policy. Private fork timing is measured separately in the signed-in local fixture.</p>
  <div class="bar">
    <button id="run">Run live benchmark</button>
    <span class="status" id="status">Idle — or run locally: <code>node scripts/bench.mjs ${base}</code></span>
  </div>
  <table>
    <thead>
      <tr>
        <th>Workload</th>
        <th class="num">Wall p50</th>
        <th class="num">Server execMs</th>
        <th>Verified output / invariant</th>
      </tr>
    </thead>
    <tbody id="rows">
      <tr><td colspan="4" class="note">Click "Run live benchmark" to measure live latencies against fresh boxes.</td></tr>
    </tbody>
  </table>

  <h2>Honest comparison vs. container &amp; microVM sandboxes</h2>
  <p class="note">Spore numbers come from the live run above (0 container-seconds). Other sandboxes below show published vendor documentation ranges, not head-to-head runs from this page — because they solve a bigger class of workloads.</p>
  <table>
    <thead>
      <tr>
        <th>Runtime</th>
        <th>Cold start</th>
        <th>RAM / tools</th>
        <th>State &amp; rollback</th>
        <th>Best fit</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>spore</strong> (this DO)</td>
        <td>~3–4 s fresh DO wall (~200–250 ms warm; 0 container-seconds)</td>
        <td>64 MiB · BusyBox, jq, qjs, sqlite3</td>
        <td>DO SQLite /workspace · transactional rewind &amp; fork · inline 16 KB Warden</td>
        <td>Airgapped JS/jq/sqlite transforms, MCP micro-box, shadow-run diffs</td>
      </tr>
      <tr>
        <td>Cloudflare Sandbox SDK (Containers)</td>
        <td>~1–4 s (container)</td>
        <td>Multi-GB · full Docker, Git, Node, Python</td>
        <td>Container disk + R2/snapshots</td>
        <td>Full coding repos, builds, package installs, outbound net</td>
      </tr>
      <tr>
        <td>E2B (Firecracker)</td>
        <td>~150–400 ms (template resume)</td>
        <td>Multi-GB · full Linux, Python, Node</td>
        <td>MicroVM snapshots</td>
        <td>General-purpose code interpreter with internet &amp; packages</td>
      </tr>
      <tr>
        <td>Modal Sandboxes</td>
        <td>~500 ms–2 s (container)</td>
        <td>Multi-GB + GPUs · full Linux/Python</td>
        <td>Volumes &amp; image cache</td>
        <td>Heavy Python, ML, GPU compute, long-running builds</td>
      </tr>
      <tr>
        <td>Fly Machines</td>
        <td>~300 ms–1 s (Firecracker)</td>
        <td>256 MiB–64 GiB · full Docker</td>
        <td>Persistent NVMe volumes</td>
        <td>Long-lived regional services &amp; full container apps</td>
      </tr>
    </tbody>
  </table>

  <h2>Where spore loses (by design)</h2>
  <div class="box">
    1. <strong>64 MiB guest RAM</strong> — cannot run npm/cargo/webpack/vitest or clone large repos.<br>
    2. <strong>No JIT (jit: false)</strong> — CPU-heavy guest loops run in kwemu's interpreter, slower than native KVM/Firecracker.<br>
    3. <strong>Airgapped by default</strong> — no guest eth0 / outbound internet unless you add an allowlisted host command.<br>
    4. <strong>Minimal userland</strong> — BusyBox + static jq, QuickJS-NG, and SQLite 3.54.1 (no Git, Node, or Python).
  </div>

  <h2>Connect any MCP client</h2>
  <div class="box"><code>POST ${base}/mcp?box=my-agent</code><br>Tools: <code>exec</code> (supports <code>shadow: true</code>), <code>eval_js</code>, <code>read_file</code>, <code>write_file</code>, <code>list_files</code>, <code>history</code>, <code>rewind</code>, <code>fork</code>.</div>
</main>
<script>
  const readback = ${parallelReadback.toString()};
  const runBtn = document.getElementById('run');
  const rowsEl = document.getElementById('rows');
  const statusEl = document.getElementById('status');

  function esc(s) { return String(s ?? '').replace(/</g, '&lt;'); }
  function p50(nums) { const s = [...nums].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] ?? 0; }
  function addRow(name, wall, exec, detail, ok = true) {
    const tr = document.createElement('tr');
    tr.innerHTML = \`<td>\${esc(name)}</td><td class="num">\${wall} ms</td><td class="num">\${exec}</td><td class="\${ok ? 'ok' : 'warn'}">\${esc(detail)}</td>\`;
    rowsEl.appendChild(tr);
  }

  async function timedJson(url, init) {
    const t0 = performance.now();
    const res = await fetch(url, {...init,credentials:'omit',redirect:'error'});
    const data = await res.json();
    if (!res.ok || data.ok===false || data.error || (data.exitCode!=null && data.exitCode!==0)) throw new Error(url+' failed (HTTP '+res.status+')');
    return { ms: Math.round(performance.now() - t0), status: res.status, data };
  }

  runBtn.addEventListener('click', async () => {
    runBtn.disabled = true;
    rowsEl.innerHTML = '';
    const prefix = 'b-' + crypto.randomUUID().slice(0,18);
    const scratch = [];
    const step = (msg) => { statusEl.textContent = msg; };
    try {
      step('1/7 Measuring cold boot + uname (2 fresh DOs)...');
      const coldWalls = [], coldExecs = [];
      for (let i = 0; i < 2; i++) {
        const b = prefix + '-c' + i;
        scratch.push(b);
        const r = await timedJson('/api/exec?box=' + b, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cmd: 'uname -m' }) });
        if (r.data.stdout?.trim()!=='aarch64') throw new Error('Unexpected uname result');
        coldWalls.push(r.ms);
        coldExecs.push(r.data.execMs ?? 0);
      }
      addRow('Cold boot + uname (2 fresh DOs)', p50(coldWalls), p50(coldExecs) + ' ms', 'aarch64 · fresh names');

      const mainBox = prefix + '-main';
      scratch.push(mainBox);
      await timedJson('/api/exec?box=' + mainBox, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cmd: 'echo seed > /workspace/base.txt' }) });

      step('2/7 Measuring warm exec (3 runs)...');
      const warmWalls = [], warmExecs = [];
      for (let i = 0; i < 3; i++) {
        const r = await timedJson('/api/exec?box=' + mainBox, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cmd: 'echo ok' }) });
        if (r.data.stdout?.trim()!=='ok') throw new Error('Unexpected echo result');
        warmWalls.push(r.ms);
        warmExecs.push(r.data.execMs ?? 0);
      }
      addRow('Warm shell exec (3 runs)', p50(warmWalls), p50(warmExecs) + ' ms', 'stdout="ok"');

      step('3/7 Measuring static jq + QuickJS-NG...');
      const toolBox = prefix + '-tools';
      scratch.push(toolBox);
      await timedJson('/api/files/nums.json?box=' + toolBox, { method: 'PUT', body: '{"n":[10,20,12]}' });
      await timedJson('/api/exec?box=' + toolBox, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cmd: 'true' }) });
      const jqR = await timedJson('/api/exec?box=' + toolBox, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cmd: 'jq ".n | add" /workspace/nums.json' }) });
      addRow('Static aarch64 jq transform', jqR.ms, (jqR.data.execMs ?? 0) + ' ms', 'stdout=' + JSON.stringify((jqR.data.stdout || '').trim()));

      const jsBox = prefix + '-js';
      scratch.push(jsBox);
      await timedJson('/api/exec?box=' + jsBox, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cmd: 'true' }) });
      const jsR = await timedJson('/api/js?box=' + jsBox, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: 'const x = JSON.parse(std.in.readAsString()); console.log(x.a * x.b);', input: { a: 17, b: 23 } }) });
      addRow('Airgapped QuickJS-NG (/api/js)', jsR.ms, (jsR.data.execMs ?? 0) + ' ms', '17*23=' + (jsR.data.stdout || '').trim());

      step('4/7 Measuring Warden shadow-run (speculative diff + rollback)...');
      const txBox = prefix + '-tx';
      scratch.push(txBox);
      await timedJson('/api/exec?box=' + txBox, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cmd: 'echo seed > /workspace/base.txt' }) });
      const shR = await timedJson('/api/exec?box=' + txBox, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cmd: 'echo sneaky > /workspace/shadow.txt && rm /workspace/base.txt', shadow: true }) });
      const checkAfterShadow = await timedJson('/api/files?box=' + txBox);
      const stillHasBase = (checkAfterShadow.data.files || []).some((f) => f.path === '/base.txt');
      addRow('Shadow-run diff + rollback', shR.ms, (shR.data.execMs ?? 0) + ' ms', 'added=' + JSON.stringify(shR.data.diff?.added) + ' deleted=' + JSON.stringify(shR.data.diff?.deleted) + ' · rolledBack=' + stillHasBase, stillHasBase);

      step('5/7 Measuring transactional rewind...');
      const stepBefore = shR.data.step;
      if (!Number.isInteger(stepBefore) || !stillHasBase) throw new Error('Shadow rollback not confirmed');
      await timedJson('/api/exec?box=' + txBox, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cmd: 'echo mutated > /workspace/base.txt && echo extra > /workspace/extra.txt' }) });
      const rwR = await timedJson('/api/rewind?box=' + txBox, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ step: stepBefore }) });
      addRow('Transactional rewind (DO SQLite)', rwR.ms, 'n/a', 'rewound to step ' + rwR.data.step + ' · files=' + rwR.data.files);

      step('6/7 Checking parallel reads after rewind...');
      const reads=await readback('',txBox);
      addRow('5 concurrent file reads (one workspace)',reads.wallMs,'n/a',reads.verified+'/5 matched seed');
      step('7/7 Measuring MCP initialization...');
      const rpc = await timedJson('/mcp', {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize'})});
      if(rpc.data.result?.serverInfo?.name!=='spore') throw new Error('MCP initialization failed');
      addRow('MCP initialize',rpc.ms,'n/a',rpc.data.result.serverInfo.name);
      step('Done · '+scratch.length+' scratch boxes subject to expiry');
    } catch (err) {
      step('Benchmark error: ' + String(err));
    } finally {
      runBtn.disabled = false;
    }
  });
</script>
</body>
</html>`;
}
