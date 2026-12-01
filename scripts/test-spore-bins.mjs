const BASE = (process.argv[2] || "http://127.0.0.1:8921").replace(/\/+$/, "");
const FILTER = process.argv[3] || "";

async function execInBox(box, cmd, timeoutMs = 25000) {
  const t0 = Date.now();
  const res = await fetch(`${BASE}/api/exec?box=${encodeURIComponent(box)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ cmd, timeoutMs }),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { ok: false, raw: text.slice(0, 200) };
  }
  return { status: res.status, wallMs: Date.now() - t0, ...json };
}

const PROBES = [
  {
    spore: "python",
    bin: "micropython",
    cmd: "micropython -c 'print(sum(x*x for x in range(10)), \"py-ok\")'",
    expect: "285 py-ok",
  },
  {
    spore: "python",
    bin: "rg",
    cmd: "printf 'alpha\\nspore-hit-42\\nbeta\\n' > /tmp/rg.txt && rg 'hit-\\d+' /tmp/rg.txt",
    expect: "spore-hit-42",
  },
  {
    spore: "node-lite",
    bin: "llrt",
    cmd: "llrt --version; llrt -e 'console.log(JSON.stringify({ok:true,n:6*7}))'; echo rc=$?",
    expect: "42",
  },
  {
    spore: "node-lite",
    bin: "esbuild",
    cmd: "printf 'const x: number = 40 + 2; console.log(x);' | esbuild --loader=ts --minify",
    expect: "console.log(42)",
  },
  {
    spore: "tiny-c",
    bin: "tcc",
    cmd: "mkdir -p /workspace/.tcc && tar -xzf /opt/spore/tcc-sysroot.tar.gz -C /workspace/.tcc && ln -sfn /workspace/.tcc /opt/tcc && cat <<'EOF' > /workspace/hello.c\n#include <stdio.h>\nint main(){printf(\"c-ok-%d\\n\",6*7);return 0;}\nEOF\ntcc -static -o /tmp/hello /workspace/hello.c && /tmp/hello",
    expect: "c-ok-42",
  },
  {
    spore: "data",
    bin: "mlr",
    cmd: "printf 'k,v\\na,10\\nb,32\\n' | mlr --csv --opprint stats1 -a sum -f v",
    expect: "42",
  },
  {
    spore: "redis",
    bin: "valkey-unix",
    cmd: "valkey-server --port 0 --unixsocket /tmp/valkey.sock --daemonize yes --save '' --appendonly no --dir /tmp && sleep 0.3 && valkey-cli -s /tmp/valkey.sock SET spore 42 >/dev/null && valkey-cli -s /tmp/valkey.sock GET spore && valkey-cli -s /tmp/valkey.sock SHUTDOWN NOSAVE >/dev/null 2>&1 || true",
    expect: "42",
  },
  {
    spore: "broker",
    bin: "nats-server+nats",
    cmd: "nats-server -p 4222 -a 127.0.0.1 >/tmp/nats.log 2>&1 & NPID=$!; sleep 0.4; nats --server=nats://127.0.0.1:4222 rtt; kill $NPID 2>/dev/null || true",
    expect: "nats://127.0.0.1:4222",
  },
  {
    spore: "docs",
    bin: "typst",
    cmd: "printf '= Spore\\nHello Linux 7.3\\n' > /tmp/doc.typ && typst compile /tmp/doc.typ /tmp/doc.pdf && ls -l /tmp/doc.pdf | awk '{print \"pdf-bytes:\" $5}'",
    expect: "pdf-bytes:",
  },
  {
    spore: "judge",
    bin: "cadical",
    cmd: "printf 'p cnf 2 2\\n1 2 0\\n-1 2 0\\n' > /tmp/sat.cnf && cadical -q /tmp/sat.cnf || true",
    expect: "s SATISFIABLE",
  },
  {
    spore: "judge",
    bin: "opa",
    cmd: "opa eval -f raw '1 + 41'",
    expect: "42",
  },
];

const list = FILTER ? PROBES.filter((p) => p.spore === FILTER || p.bin.includes(FILTER)) : PROBES;
const results = [];
for (const probe of list) {
  const box = `probe-${probe.spore}-${Date.now().toString(36)}`;
  const r = await execInBox(box, probe.cmd);
  const out = `${r.stdout || ""}${r.stderr || ""}`.trim();
  const pass = r.status === 200 && out.includes(probe.expect);
  results.push({ ...probe, pass, r });
  console.log(
    `${pass ? "PASS" : "FAIL"}  ${probe.spore.padEnd(10)} ${probe.bin.padEnd(18)} status=${r.status} exit=${String(r.exitCode ?? "-").padEnd(4)} ${String(r.wallMs).padStart(5)}ms  out=${JSON.stringify((r.stdout || "").trim().slice(0, 100))} err=${JSON.stringify((r.stderr || r.error || "").trim().slice(0, 120))}`
  );
  await fetch(`${BASE}/api/reset?box=${encodeURIComponent(box)}&wipe=1`, { method: "POST" }).catch(() => {});
}

const passed = results.filter((r) => r.pass).length;
console.log(`\nSummary: ${passed}/${results.length} passed against ${BASE}`);
process.exit(passed === results.length ? 0 : 1);
