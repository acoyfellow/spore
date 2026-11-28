import { DurableObject } from "cloudflare:workers";
import kernelMod from "../vendor/unkernel.wasm";
import { createKernel } from "../vendor/web.mjs";
import { buildExecMarkers, buildExecScript, parseExecOutput, sanitizeBoxName } from "./shell.mjs";

const MEMORY_MIB = 64;
const BOOT_TIMEOUT_MS = 12000;
const EXEC_TIMEOUT_MS = 15000;

export class LinuxBox extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.vm = null;
    this.bootPromise = null;
    this.bootedAt = null;
    this.bootMs = null;
    this.commandsRun = 0;
    this.queue = Promise.resolve();
    this.decoder = new TextDecoder();
    this.onChunk = null;
  }

  async ensureBooted() {
    if (this.vm) return { coldBoot: false, bootMs: this.bootMs };
    if (this.bootPromise) {
      await this.bootPromise;
      return { coldBoot: true, bootMs: this.bootMs };
    }

    const t0 = Date.now();
    this.bootPromise = (async () => {
      const vm = await createKernel({
        kernel: kernelMod,
        memoryMiB: MEMORY_MIB,
        jit: false,
      });

      let bootBuf = "";
      let readyResolve;
      const ready = new Promise((resolve, reject) => {
        readyResolve = resolve;
        setTimeout(() => reject(new Error("Linux boot timed out")), BOOT_TIMEOUT_MS);
      });

      vm.onOutput((bytes) => {
        const text = this.decoder.decode(bytes, { stream: true });
        if (this.onChunk) {
          this.onChunk(text);
        } else {
          bootBuf += text;
          if (bootBuf.includes("# ")) {
            readyResolve();
          }
        }
      });

      await ready;
      await new Promise((resolve) => {
        let buf = "";
        const nonce = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const marker = `__SPORE_INIT_${nonce}__`;
        const timer = setTimeout(() => {
          this.onChunk = null;
          resolve();
        }, 5000);
        this.onChunk = (chunk) => {
          buf += chunk;
          if (buf.includes(marker)) {
            clearTimeout(timer);
            this.onChunk = null;
            resolve();
          }
        };
        vm.write(`stty -echo 2>/dev/null; PS1=''; printf '__SPORE_''INIT_%s__\\n' ${nonce}\n`);
      });

      this.vm = vm;
      this.bootedAt = Date.now();
      this.bootMs = this.bootedAt - t0;
      this.bootPromise = null;

      vm.exited.then(() => {
        if (this.vm === vm) {
          this.vm = null;
          this.bootedAt = null;
        }
      });
    })();

    try {
      await this.bootPromise;
      return { coldBoot: true, bootMs: this.bootMs };
    } catch (err) {
      this.bootPromise = null;
      throw err;
    }
  }

  runCommand(cmd) {
    const run = async () => {
      const { coldBoot, bootMs } = await this.ensureBooted();
      const t0 = Date.now();
      const id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      const { startMark, endMark } = buildExecMarkers(id);

      let raw = "";
      let exitCode = 0;

      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.onChunk = null;
          reject(new Error(`Command timed out after ${EXEC_TIMEOUT_MS}ms`));
        }, EXEC_TIMEOUT_MS);

        this.onChunk = (chunk) => {
          raw += chunk;
          const m = raw.match(new RegExp(`${endMark}:(\\d+)\\r?\\n`));
          if (m) {
            exitCode = Number(m[1]);
            clearTimeout(timer);
            this.onChunk = null;
            resolve();
          }
        };

        this.vm.write(buildExecScript(cmd, startMark, endMark));
      });

      const clean = parseExecOutput(raw, startMark, endMark);
      this.commandsRun += 1;
      return {
        ok: true,
        exitCode,
        stdout: clean,
        execMs: Date.now() - t0,
        coldBoot,
        bootMs,
        commandsRun: this.commandsRun,
      };
    };

    const next = this.queue.then(run, run);
    this.queue = next.catch(() => {});
    return next;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/status") {
      return Response.json({
        booted: Boolean(this.vm),
        bootMs: this.bootMs,
        uptimeMs: this.bootedAt ? Date.now() - this.bootedAt : 0,
        commandsRun: this.commandsRun,
        memoryMiB: MEMORY_MIB,
      });
    }

    if (url.pathname === "/reset" && request.method === "POST") {
      if (this.vm) {
        try { this.vm.write("poweroff -f\n"); } catch {}
        this.vm = null;
        this.bootedAt = null;
        this.bootMs = null;
        this.commandsRun = 0;
      }
      return Response.json({ ok: true, reset: true });
    }

    if (url.pathname === "/exec" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const cmd = typeof body.cmd === "string" ? body.cmd.trim() : "";
      if (!cmd) return Response.json({ ok: false, error: "cmd is required" }, { status: 400 });
      try {
        const result = await this.runCommand(cmd);
        return Response.json(result);
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 500 });
      }
    }

    return new Response("Not found", { status: 404 });
  }
}

const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>spore — Linux 7.x inside a Durable Object</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;background:#090b0f;color:#e5eaf2;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;min-height:100vh;display:flex;flex-direction:column}
  header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-bottom:1px solid #1d2330;background:#0e1118;flex-wrap:wrap}
  .brand{display:flex;align-items:center;gap:8px;font-weight:700;font-size:14px}
  .dot{width:8px;height:8px;border-radius:99px;background:#22c55e;box-shadow:0 0 8px #22c55e}
  .meta{font-size:12px;color:#8c98ae}
  .controls{display:flex;gap:6px;align-items:center}
  button{background:#151b26;border:1px solid #283245;color:#dbe4f3;padding:5px 10px;border-radius:7px;font:inherit;font-size:12px;cursor:pointer}
  button:hover{border-color:#3b82f6;color:#fff}
  .presets{display:flex;gap:6px;padding:10px 16px;border-bottom:1px solid #161b25;flex-wrap:wrap}
  main{flex:1;padding:14px 16px;overflow:auto;white-space:pre-wrap;font-size:13px;line-height:1.5}
  .entry{margin-bottom:12px}
  .cmd{color:#93c5fd}
  .timing{color:#64748b;font-size:11px;margin-left:8px}
  .out{color:#d1d9e6;margin-top:2px}
  .err{color:#f87171}
  form{display:flex;gap:8px;padding:12px 16px;border-top:1px solid #1d2330;background:#0e1118}
  input{flex:1;background:#090b0f;border:1px solid #283245;border-radius:8px;padding:8px 10px;color:#fff;font:inherit;font-size:13px;outline:none}
  input:focus{border-color:#3b82f6}
</style>
</head>
<body>
<header>
  <div class="brand"><span class="dot"></span><span>spore</span><span class="meta" id="meta">Linux 7.x in a Durable Object · 64 MB Wasm+JSPI</span></div>
  <div class="controls">
    <button type="button" id="reset">Reset VM</button>
  </div>
</header>
<div class="presets">
  <button data-cmd="uname -a">uname -a</button>
  <button data-cmd="free -m">free -m</button>
  <button data-cmd="ls -la /">ls -la /</button>
  <button data-cmd="echo hello > /tmp/hi && cat /tmp/hi">persist /tmp/hi</button>
  <button data-cmd="cat /proc/uptime">uptime</button>
</div>
<main id="term"></main>
<form id="form">
  <input id="input" placeholder="Run a Linux command inside this Durable Object…" autocomplete="off" autofocus />
  <button type="submit">Run</button>
</form>
<script>
  const box = new URLSearchParams(location.search).get('box') || 'default';
  const term = document.getElementById('term');
  const input = document.getElementById('input');
  const meta = document.getElementById('meta');

  function append(cmd, data) {
    const el = document.createElement('div');
    el.className = 'entry';
    const badge = data.coldBoot ? \`cold boot \${data.bootMs}ms · exec \${data.execMs}ms\` : \`warm · \${data.execMs}ms\`;
    el.innerHTML = \`<div><span class="cmd">$ \${cmd.replace(/</g,'&lt;')}</span><span class="timing">[\${badge} · exit \${data.exitCode ?? '?'}]</span></div><div class="\${data.ok ? 'out' : 'err'}">\${String(data.stdout ?? data.error ?? '').replace(/</g,'&lt;')}</div>\`;
    term.appendChild(el);
    term.scrollTop = term.scrollHeight;
    meta.textContent = \`box=\${box} · \${data.commandsRun || 0} cmds · boot \${data.bootMs || '?'}ms\`;
  }

  async function run(cmd) {
    if (!cmd.trim()) return;
    input.value = '';
    const res = await fetch(\`/api/exec?box=\${encodeURIComponent(box)}\`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ cmd })
    });
    append(cmd, await res.json());
  }

  document.getElementById('form').addEventListener('submit', (e) => { e.preventDefault(); run(input.value); });
  document.querySelectorAll('[data-cmd]').forEach((b) => b.addEventListener('click', () => run(b.dataset.cmd)));
  document.getElementById('reset').addEventListener('click', async () => {
    await fetch(\`/api/reset?box=\${encodeURIComponent(box)}\`, { method: 'POST' });
    meta.textContent = \`box=\${box} · reset\`;
  });
</script>
</body>
</html>`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/") {
      return new Response(HTML, { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    if (url.pathname.startsWith("/api/")) {
      const box = sanitizeBoxName(url.searchParams.get("box"));
      const stub = env.SPORE.get(env.SPORE.idFromName(box));
      const innerPath = url.pathname.slice(4);
      return stub.fetch(new Request(`https://spore.internal${innerPath}`, request));
    }
    return new Response("Not found", { status: 404 });
  },
};
