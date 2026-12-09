async function execBox(env, box, cmd, timeoutMs = 25_000) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const res = await stub.fetch(
    new Request(`https://spore.internal/exec?box=${encodeURIComponent(box)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd, timeoutMs }),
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
        body: JSON.stringify({ names }),
      })
    )
    .catch(() => {});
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
    tier: "Tier 3 — Prebuilt Static Tools",
    langs: "Static Rust (355 KB), Static Go (1.5 MB)",
    why: "In a 64 MiB no-JIT VM, you do not run rustc or the Go compiler on-box; you ship small static musl/CGO=0 binaries via R2 lazy mounts. Rust wins on footprint and zero-GC determinism (355 KB); Go unlocks huge existing infra CLIs (nats, opa) when pinned to GOMAXPROCS=1.",
  },
];

const POLYGLOT_PIPE_BINS = ["micropython", "lua", "hello-rs", "hello-go"];
const WARMED_BIN_KEYS = new Set();

async function warmBinsBoxOnce(env, box, bins) {
  if (!bins?.length) {return;}
  const key = `${box}:${bins.join(",")}`;
  if (WARMED_BIN_KEYS.has(key)) {return;}
  await warmBinsBox(env, box, bins);
  WARMED_BIN_KEYS.add(key);
}

const LANG_WARM_BINS = {
  lua: ["lua"],
  rust: ["hello-rs"],
  micropython: ["micropython"],
  janet: ["janet"],
  go: ["hello-go"],
  c: ["tcc", "tcc-sysroot.tar.gz"],
  beam: ["atomvm", "beam-demo.avm"],
};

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
    await warmBinsBoxOnce(env, pipeBox, POLYGLOT_PIPE_BINS);
    const pipeRes = await execBox(env, pipeBox, POLYGLOT_PIPE_CMD, 25_000);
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
  const lang = POLYGLOT_LANGUAGES.find((l) => l.id === cleanId) || POLYGLOT_LANGUAGES[0];
  const targetBox = box || `polyglot-lang-${lang.id}`;
  const bins = LANG_WARM_BINS[lang.id];
  if (bins?.length) {await warmBinsBoxOnce(env, targetBox, bins);}
  const res = await execBox(env, targetBox, lang.cmd, 20_000);
  const k = res?.kernel || {};
  return {
    ok: (res?.exitCode ?? -1) === 0,
    id: lang.id,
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
