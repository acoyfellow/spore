import { DurableObject } from "cloudflare:workers";
import kernelMod from "../vendor/unkernel.wasm";
import jqBin from "../vendor/bin/jq.bin";
import qjsBin from "../vendor/bin/qjs.bin";
import sqlite3Bin from "../vendor/bin/sqlite3.bin";
import { createKernel, MemoryFs } from "../vendor/web.mjs";
import obelMonoWoff2 from "./fonts/ObelMono-VF.woff2";
import icon192Png from "./assets/icon-192.png";
import icon512Png from "./assets/icon-512.png";
import ogPng from "./assets/og.png";
import { buildLlmsTxt, buildManifest, buildRobotsTxt, buildSitemapXml, FAVICON_SVG, renderHeadMeta } from "./seo.mjs";
import { clampTimeoutMs, normalizeWorkspacePath, sanitizeBoxName } from "./shell.mjs";
import { WorkspaceStore } from "./workspace-store.mjs";
import wardenBin from "./warden/warden_gen1.bin";
import { canonicalizeSporeStep, WardenStore } from "./warden/warden.mjs";

const MEMORY_MIB = 64;
const DEFAULT_EXEC_TIMEOUT_MS = 15000;
const MAX_EXEC_TIMEOUT_MS = 30000;
const DEFAULT_PATH = "/opt/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
const BUILTIN_TOOLS = ["jq", "qjs", "sqlite3"];

function createToolsFs() {
  const fs = new MemoryFs();
  fs.writeFile("/jq", new Uint8Array(jqBin), { mode: 0o755 });
  fs.writeFile("/qjs", new Uint8Array(qjsBin), { mode: 0o755 });
  fs.writeFile("/sqlite3", new Uint8Array(sqlite3Bin), { mode: 0o755 });
  return fs;
}

export class LinuxBox extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.vm = null;
    this.bootPromise = null;
    this.bootedAt = null;
    this.bootMs = null;
    this.commandsRun = 0;
    this.queue = Promise.resolve();
    this.workspaceFs = new MemoryFs();
    this.workspaceStore = new WorkspaceStore(ctx.storage.sql, this.workspaceFs);
    this.warden = new WardenStore(ctx.storage.sql, new Uint8Array(wardenBin));
    this.workspaceFs.onChange((change) => {
      try {
        this.workspaceStore.applyFsChange(change);
      } catch (err) {
        console.error("workspace_sync_error", String(err));
      }
    });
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
        vsock: true,
        mounts: {
          "/workspace": this.workspaceFs,
          "/opt/bin": { fs: createToolsFs(), readOnly: true },
        },
        log: () => {},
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

  runSubprocess(file, args = [], options = {}) {
    const run = async () => {
      const { coldBoot, bootMs } = await this.ensureBooted();
      const t0 = Date.now();
      const timeoutMs = clampTimeoutMs(options.timeoutMs, DEFAULT_EXEC_TIMEOUT_MS, MAX_EXEC_TIMEOUT_MS);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      const env = {
        PATH: DEFAULT_PATH,
        HOME: "/workspace",
        ...(options.env && typeof options.env === "object" ? options.env : {}),
      };

      try {
        const res = await this.vm.exec(file, args, {
          cwd: typeof options.cwd === "string" && options.cwd.trim() ? options.cwd.trim() : "/workspace",
          env,
          input: options.stdin,
          signal: controller.signal,
          timeout: timeoutMs,
        });
        this.commandsRun += 1;
        return {
          ok: true,
          exitCode: res.exitCode ?? 0,
          signal: res.signal ?? null,
          stdout: res.stdout,
          stderr: res.stderr,
          execMs: Date.now() - t0,
          coldBoot,
          bootMs,
          commandsRun: this.commandsRun,
        };
      } catch (err) {
        if (controller.signal.aborted) {
          throw new Error(`Command timed out after ${timeoutMs}ms`);
        }
        throw err;
      } finally {
        clearTimeout(timer);
      }
    };

    const next = this.queue.then(run, run);
    this.queue = next.catch(() => {});
    return next;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/status") {
      const ws = this.workspaceStore.stats();
      return Response.json({
        booted: Boolean(this.vm),
        bootMs: this.bootMs,
        uptimeMs: this.bootedAt ? Date.now() - this.bootedAt : 0,
        commandsRun: this.commandsRun,
        memoryMiB: MEMORY_MIB,
        tools: BUILTIN_TOOLS,
        workspaceFiles: ws.files,
        workspaceBytes: ws.bytes,
        warden: this.warden.stats(),
      });
    }

    if (url.pathname === "/warden/ringbuf" && request.method === "GET") {
      return Response.json({ ok: true, warden: this.warden.stats(), events: this.warden.readRingbuf() });
    }

    if (url.pathname === "/warden/swap" && request.method === "POST") {
      try {
        const bytes = new Uint8Array(await request.arrayBuffer());
        return Response.json(this.warden.hotSwap(bytes));
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 400 });
      }
    }

    if (url.pathname === "/reset" && request.method === "POST") {
      const wipe = url.searchParams.get("wipe") === "1" || url.searchParams.get("wipe") === "true";
      if (this.vm) {
        try {
          await this.vm.stop();
        } catch {}
        this.vm = null;
        this.bootedAt = null;
        this.bootMs = null;
        this.commandsRun = 0;
      }
      if (wipe) {
        this.workspaceStore.clearAll();
        this.warden.resetState();
      }
      return Response.json({ ok: true, reset: true, wiped: wipe });
    }

    if (url.pathname === "/files" && request.method === "GET") {
      return Response.json({ ok: true, files: this.workspaceStore.listFiles() });
    }

    if (url.pathname.startsWith("/files/")) {
      const rel = decodeURIComponent(url.pathname.slice("/files".length));
      try {
        normalizeWorkspacePath(rel);
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 400 });
      }
      if (request.method === "GET") {
        const bytes = this.workspaceStore.readFile(rel);
        if (!bytes) return Response.json({ ok: false, error: "File not found" }, { status: 404 });
        const verdict = this.warden.inspect(canonicalizeSporeStep("read_file", rel));
        if (verdict.blocked) {
          return Response.json(
            { ok: false, blocked: true, errno: "EPERM", warden: verdict, error: `Blocked by Sundog Warden (-EPERM): ${verdict.action}` },
            { status: 403, headers: { "x-warden-action": verdict.action, "x-warden-gen": String(verdict.generation) } }
          );
        }
        return new Response(bytes, {
          headers: {
            "content-type": "application/octet-stream",
            "x-warden-action": verdict.action,
            "x-warden-gen": String(verdict.generation),
          },
        });
      }
      if (request.method === "PUT") {
        const bytes = new Uint8Array(await request.arrayBuffer());
        const saved = this.workspaceStore.putFile(rel, bytes);
        return Response.json({ ok: true, ...saved });
      }
      if (request.method === "DELETE") {
        const deleted = this.workspaceStore.deletePath(rel);
        return Response.json({ ok: true, deleted });
      }
      return new Response("Method not allowed", { status: 405 });
    }

    if (url.pathname === "/js" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const code = typeof body.code === "string" ? body.code : "";
      if (!code.trim()) return Response.json({ ok: false, error: "code is required" }, { status: 400 });
      const verdict = this.warden.inspect(canonicalizeSporeStep("js", code));
      if (verdict.blocked) {
        return Response.json(
          { ok: false, blocked: true, errno: "EPERM", warden: verdict, error: `Blocked by Sundog Warden (-EPERM): ${verdict.action}` },
          { status: 403, headers: { "x-warden-action": verdict.action, "x-warden-gen": String(verdict.generation) } }
        );
      }
      const stdin = body.input === undefined ? undefined : typeof body.input === "string" ? body.input : JSON.stringify(body.input);
      try {
        const result = await this.runSubprocess("/opt/bin/qjs", ["--std", "-e", code], {
          stdin,
          cwd: body.cwd,
          env: body.env,
          timeoutMs: body.timeoutMs,
        });
        return Response.json({ ...result, warden: verdict }, {
          headers: { "x-warden-action": verdict.action, "x-warden-gen": String(verdict.generation) },
        });
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 500 });
      }
    }

    if (url.pathname === "/exec" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const cmd = typeof body.cmd === "string" ? body.cmd.trim() : "";
      if (!cmd) return Response.json({ ok: false, error: "cmd is required" }, { status: 400 });
      const verdict = this.warden.inspect(canonicalizeSporeStep("exec", cmd));
      if (verdict.blocked) {
        return Response.json(
          { ok: false, blocked: true, errno: "EPERM", warden: verdict, error: `Blocked by Sundog Warden (-EPERM): ${verdict.action}` },
          { status: 403, headers: { "x-warden-action": verdict.action, "x-warden-gen": String(verdict.generation) } }
        );
      }
      try {
        const result = await this.runSubprocess("/bin/sh", ["-c", cmd], {
          stdin: typeof body.stdin === "string" ? body.stdin : undefined,
          cwd: body.cwd,
          env: body.env,
          timeoutMs: body.timeoutMs,
        });
        return Response.json({ ...result, warden: verdict }, {
          headers: { "x-warden-action": verdict.action, "x-warden-gen": String(verdict.generation) },
        });
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 500 });
      }
    }

    return new Response("Not found", { status: 404 });
  }
}

function renderHtml(origin) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
${renderHeadMeta(origin)}
<link rel="preload" href="/fonts/ObelMono-VF.woff2" as="font" type="font/woff2" crossorigin>
<style>
  @font-face{font-family:"Obel Mono";font-style:normal;font-weight:100 900;font-display:swap;src:url("/fonts/ObelMono-VF.woff2") format("woff2")}
  *{box-sizing:border-box}
  body{margin:0;background:#090b0f;color:#e5eaf2;font-family:"Obel Mono",ui-monospace,SFMono-Regular,Menlo,monospace;font-feature-settings:"ss01";min-height:100vh;display:flex;flex-direction:column}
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
  .err{color:#f87171;margin-top:2px}
  form{display:flex;gap:8px;padding:12px 16px;border-top:1px solid #1d2330;background:#0e1118}
  input{flex:1;background:#090b0f;border:1px solid #283245;border-radius:8px;padding:8px 10px;color:#fff;font:inherit;font-size:13px;outline:none}
  input:focus{border-color:#3b82f6}
</style>
</head>
<body>
<header>
  <div class="brand"><span class="dot"></span><span>spore</span><span class="meta" id="meta">Linux 7.x · jq · QuickJS · durable /workspace</span></div>
  <div class="controls">
    <button type="button" id="reset">Reboot VM</button>
    <button type="button" id="wipe">Wipe /workspace</button>
  </div>
</header>
<div class="presets">
  <button data-cmd="uname -a">uname -a</button>
  <button data-cmd="echo '{&quot;nums&quot;:[10,20,12]}' | jq '.nums | add'">jq add</button>
  <button data-cmd="qjs -e 'console.log(17 * 23)'">qjs 17*23</button>
  <button data-cmd="sqlite3 /workspace/nested.db 'CREATE TABLE IF NOT EXISTS layers(n INT, name TEXT); DELETE FROM layers; INSERT INTO layers VALUES (1,&quot;DO SQLite&quot;),(2,&quot;9p MemoryFs&quot;),(3,&quot;Linux 7.3 Wasm&quot;),(4,&quot;SQLite in /workspace&quot;); SELECT * FROM layers;'">sqlite-in-sqlite</button>
  <button data-cmd="echo durable-sqlite > /workspace/proof.txt && cat /workspace/proof.txt">write /workspace</button>
  <button data-cmd="ls -la /workspace">ls /workspace</button>
</div>
<main id="term"></main>
<form id="form">
  <input id="input" placeholder="Run sh, jq, or qjs inside /workspace…" autocomplete="off" autofocus />
  <button type="submit">Run</button>
</form>
<script>
  const box = new URLSearchParams(location.search).get('box') || 'default';
  const term = document.getElementById('term');
  const input = document.getElementById('input');
  const meta = document.getElementById('meta');

  function esc(s) { return String(s ?? '').replace(/</g, '&lt;'); }

  function append(cmd, data) {
    const el = document.createElement('div');
    el.className = 'entry';
    const badge = data.coldBoot
      ? (data.bootMs ? \`cold boot \${data.bootMs}ms · exec \${data.execMs}ms\` : \`cold · \${data.execMs}ms\`)
      : \`warm · \${data.execMs}ms\`;
    const errPart = data.stderr ? \`<div class="err">\${esc(data.stderr)}</div>\` : '';
    const bodyPart = data.ok ? \`<div class="out">\${esc(data.stdout)}</div>\${errPart}\` : \`<div class="err">\${esc(data.error)}</div>\`;
    const wardenPart = data.warden ? (' · warden:' + data.warden.action + ' g' + data.warden.generation) : '';
    el.innerHTML = \`<div><span class="cmd">$ \${esc(cmd)}</span><span class="timing">[\${badge} · exit \${data.exitCode ?? '?'}\${wardenPart}]</span></div>\${bodyPart}\`;
    term.appendChild(el);
    term.scrollTop = term.scrollHeight;
    meta.textContent = data.bootMs
      ? \`box=\${box} · \${data.commandsRun || 0} cmds · boot \${data.bootMs}ms\`
      : \`box=\${box} · \${data.commandsRun || 0} cmds\`;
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
    meta.textContent = \`box=\${box} · rebooted (/workspace kept)\`;
  });
  document.getElementById('wipe').addEventListener('click', async () => {
    await fetch(\`/api/reset?box=\${encodeURIComponent(box)}&wipe=1\`, { method: 'POST' });
    meta.textContent = \`box=\${box} · wiped\`;
  });
</script>
</body>
</html>`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/") {
      return new Response(renderHtml(url.origin), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    if (url.pathname === "/fonts/ObelMono-VF.woff2") {
      return new Response(obelMonoWoff2, {
        headers: {
          "content-type": "font/woff2",
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    }
    if (url.pathname === "/og.png") {
      return new Response(ogPng, {
        headers: {
          "content-type": "image/png",
          "cache-control": "public, max-age=86400",
        },
      });
    }
    if (url.pathname === "/icon-192.png") {
      return new Response(icon192Png, {
        headers: {
          "content-type": "image/png",
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    }
    if (url.pathname === "/icon-512.png") {
      return new Response(icon512Png, {
        headers: {
          "content-type": "image/png",
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    }
    if (url.pathname === "/favicon.svg" || url.pathname === "/favicon.ico") {
      return new Response(FAVICON_SVG, {
        headers: {
          "content-type": "image/svg+xml; charset=utf-8",
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    }
    if (url.pathname === "/manifest.webmanifest") {
      return new Response(JSON.stringify(buildManifest(), null, 2), {
        headers: {
          "content-type": "application/manifest+json; charset=utf-8",
          "cache-control": "public, max-age=86400",
        },
      });
    }
    if (url.pathname === "/robots.txt") {
      return new Response(buildRobotsTxt(url.origin), {
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=86400" },
      });
    }
    if (url.pathname === "/sitemap.xml") {
      return new Response(buildSitemapXml(url.origin), {
        headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=86400" },
      });
    }
    if (url.pathname === "/llms.txt") {
      return new Response(buildLlmsTxt(url.origin), {
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=86400" },
      });
    }
    if (url.pathname.startsWith("/api/")) {
      const box = sanitizeBoxName(url.searchParams.get("box"));
      const stub = env.SPORE.get(env.SPORE.idFromName(box));
      const innerPath = url.pathname.slice(4);
      return stub.fetch(new Request(`https://spore.internal${innerPath}${url.search}`, request));
    }
    return new Response("Not found", { status: 404 });
  },
};
