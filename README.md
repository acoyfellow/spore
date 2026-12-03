# spore

**Real Linux 7.x (`aarch64`) + `jq` + QuickJS-NG + `sqlite3` inside a Cloudflare Durable Object, with transactional `/workspace` storage in DO SQLite and zero container-seconds.**

Powered by [`unkernel`](https://github.com/pithings/unkernel) (Linux compiled to WebAssembly + JSPI) running inside `workerd` — no containers, no VMs to schedule, and files in `/workspace` survive VM reboots and Durable Object evictions.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/acoyfellow/spore)

**Live demo:** [spore.customer0.dev](https://spore.customer0.dev) · **Front doors & OpenAPI:** [`/api`](https://spore.customer0.dev/api) · [`/openapi.json`](https://spore.customer0.dev/openapi.json) · **MCP (26 tools):** `POST https://spore.customer0.dev/mcp?box=<name>` · **Guide:** [docs/FRONT-DOORS.md](./docs/FRONT-DOORS.md)

![spore running Linux 7.3 aarch64, jq, QuickJS-NG, and persistent /workspace inside a Cloudflare Durable Object](./assets/demo.png)

---

## Why spore?

- **No containers to schedule (`0` container-seconds)** — `Linux unkernel 7.3.4+ aarch64`, `64 MiB`, `jit: false`. Measured live on `spore.customer0.dev`: `~3–4 s` fresh-DO cold boot wall clock, `~135–160 ms` warm exec wall clock (HTTPS roundtrip included).
- **Durable `/workspace` backed by DO SQLite** — mounted over 9p/vsock so every file written by Linux or via `PUT /api/files/*` persists across VM reboots and DO eviction.
- **Built-in static `aarch64` `jq` 1.8.2, `qjs` (QuickJS-NG 0.18.0), and `sqlite3` 3.54.1** — mounted read-only at `/opt/bin` for instant JSON transforms, double-sandboxed JS execution, and SQLite databases persisted inside DO SQLite.
- **Real subprocess pipes (`vm.exec`)** — separated `stdout` and `stderr`, real `exitCode`/`signal`, optional `stdin`, custom `env`, and per-call `timeoutMs`.
- **Transactional `/workspace` (`history`, `rewind`, `fork`, `shadow`):** Every command and file write records a snapshot in DO SQLite (last 25 steps). Roll back to any retained step (`~140–210 ms` wall clock), clone `/workspace` across parallel Durable Objects with `POST /api/fork`, or pass `shadow: true` to inspect the exact file diff and auto-rollback (Sundog Warden still enforces `403 EPERM` on blocked commands).
- **One Effect v4 core (`src/core/`), 5 thin front doors ([docs/FRONT-DOORS.md](./docs/FRONT-DOORS.md)):** Browser (`effect/ui` + `cloudterm`), HTTP REST + OpenAPI 3.1 (`/openapi.json`), complete Streamable HTTP MCP (`/mcp`, all 26 tools), WebSocket interactive shell (`/ws`), and CLI/SSH (`bin/spore.mjs`).
- **Whole-program Datalog commit gates via [`semguard`](https://semguard.leostera.dev/) ([`leostera/semguard`](https://github.com/leostera/semguard)):** Lazy-mounted at `/opt/spore/semguard` (~170 ms inside the 64 MiB DO), available across every door via `semguard_check` (`POST /api/semguard/check`), transactional `exec({ semguardGate: true })` auto-rollback, and parallel fork tournament judging (`rankCandidates`). Live lab: [`/labs?lab=semguard`](https://spore.customer0.dev/labs?lab=semguard). Spore also dogfoods `semguard` on its own codebase via `semguard.toml`, `.semguard/rules/`, and `npm run semguard`.
- **Lazy-mounted spores over async 9p (`/opt/spore` from R2 + `/repo` from any public GitHub repo):** `unix-js`, `git-9p`, `warden`, `python` (`micropython` + `rg`), `node-lite` (`esbuild` + `qjs`), `tiny-c` (`tcc` + `tcc -run` + `musl`), `data` (`mlr` + `sqlite3`), `redis` (`valkey`), `broker` (`nats`), `docs` (`typst`), `judge` (`cadical` + `opa`), and `semguard` — fetching 0 bytes until executed.
- **One isolated Linux box per `?box=<name>`** — give every user, chat, recipe, or AI agent its own VM with one URL parameter.

---

## Quickstart (30 seconds)

```bash
git clone https://github.com/acoyfellow/spore.git
cd spore
npm install
npm run deploy
```

`npm install` automatically runs `scripts/prepare.mjs` to stage `vendor/unkernel.wasm` and SHA-256-verified static `aarch64` binaries for `jq`, `qjs`, and `sqlite3` (~7.8 MB gzipped total).

To run locally first:

```bash
npm run dev
```

---

## Try it with `curl`

Replace `URL` with your deployed `*.workers.dev` URL (or `https://spore.customer0.dev`):

```bash
URL="https://spore.customer0.dev"

# 1. Upload a file into /workspace before the VM even boots
curl -s -X PUT "$URL/api/files/data.json?box=demo" \
  -d '{"nums":[10,20,12]}'

# 2. Cold boot and run jq against /workspace/data.json
curl -s -X POST "$URL/api/exec?box=demo" \
  -H 'content-type: application/json' \
  -d '{"cmd":"uname -m && jq \".nums | add\" /workspace/data.json"}'

# 3. Execute untrusted JS inside QuickJS-NG in the airgapped Linux kernel
curl -s -X POST "$URL/api/js?box=demo" \
  -H 'content-type: application/json' \
  -d '{"code":"const x = JSON.parse(std.in.readAsString()); console.log(JSON.stringify({ product: x.a * x.b }));","input":{"a":17,"b":23}}'

# 4. Write from Linux, reboot the VM, and prove /workspace survives
curl -s -X POST "$URL/api/exec?box=demo" \
  -H 'content-type: application/json' \
  -d '{"cmd":"echo durable-edge > /workspace/proof.txt"}'
curl -s -X POST "$URL/api/reset?box=demo"
curl -s -X POST "$URL/api/exec?box=demo" \
  -H 'content-type: application/json' \
  -d '{"cmd":"cat /workspace/proof.txt"}'
```

---

## Whole-Program Datalog Gates with `semguard`

Spore integrates [`semguard`](https://semguard.leostera.dev/) ([github.com/leostera/semguard](https://github.com/leostera/semguard)) in three places:

1. **Inside every Linux box (`/opt/spore/semguard`, 0 bytes in Worker bundle):**
   - **MCP / REST / CLI tool:** call `semguard_check` (`POST /api/semguard/check` or `spore semguard /workspace`) to run whole-program Datalog checks and get structured JSON violations, symbol/fact counts, and timings.
   - **Transactional auto-rollback gate:** pass `semguardGate: true` on `POST /api/exec` (or MCP `exec`, or `spore exec --semguard-gate`). If any `.semguard/rules/*.dl` rule fails after the command runs, Spore automatically restores `/workspace` and drops the guest 9p page cache.
   - **Fork tournament judge:** `rankCandidates()` disqualifies speculative forks with any `semguard` violation (`semguard_violation`).
   - **Interactive live lab:** [`https://spore.customer0.dev/labs?lab=semguard`](https://spore.customer0.dev/labs?lab=semguard).

```bash
# Run semguard against /workspace over REST
curl -s -X POST "https://spore.customer0.dev/api/semguard/check?box=demo" \
  -H 'content-type: application/json' \
  -d '{"root":"/workspace"}'

# Run an edit behind the Datalog commit gate (rolls back automatically on violation)
node bin/spore.mjs exec "sh edit.sh" --box demo --semguard-gate

# Dogfood Spore's own architectural rules locally (runs in ~9 ms)
npm run semguard
```

2. **Dogfooded on `acoyfellow/spore` itself (`semguard.toml` + `.semguard/rules/`):**
   - `core-layer-boundary.dl` — `src/core/` never imports front doors, `src/index.mjs`, or lab runners.
   - `no-host-node-in-worker.dl` — Worker modules in `src/` never import `node:fs`, `node:child_process`, or `node:os`.
   - `no-eval-in-src.dl` — no `eval()` calls inside `src/`.
   - `no-worker-imports-in-site.dl` — browser UI in `site/src/` never imports Worker/DO files from `src/`.

---

## Use from JavaScript / AI Agents

```js
async function runSandboxedJs(baseUrl, box, code, input) {
  const res = await fetch(`${baseUrl}/api/js?box=${encodeURIComponent(box)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code, input }),
  });
  return res.json();
}

const out = await runSandboxedJs(
  "https://spore.customer0.dev",
  "recipe-1",
  "const x = JSON.parse(std.in.readAsString()); console.log(x.a * x.b);",
  { a: 17, b: 23 },
);
console.log(out.stdout); // "391\n"
```

---

## How it works

```text
HTTP Request (?box=agent-42)
   │
   ▼
Cloudflare Worker (src/index.mjs)
   │  env.SPORE.idFromName("agent-42")
   ▼
LinuxBox Durable Object
   ├─ DO SQLite (workspace_entries, workspace_steps, workspace_snapshots) ◄──► MemoryFs at /workspace
   ├─ Inline 16.6 KB INT8 Sundog Warden (warden_state, warden_ringbuf)
   ├─ Read-only MemoryFs mounted at /opt/bin (jq, qjs, sqlite3)
   └─ Warm Linux 7.3 aarch64 VM (unkernel.wasm, 64 MiB, jit: false)
        └─ vm.exec() over vsock → { stdout, stderr, exitCode, signal }
```

---

## API

| Method | Path | Body / Params | Description |
| --- | --- | --- | --- |
| `GET` | `/` | `?box=name` | Built-in Obel Mono web terminal UI |
| `GET` | `/bench` | — | Live browser benchmark runner & honest comparison vs. container sandboxes |
| `POST` | `/mcp` | `?box=name`, JSON-RPC 2.0 | Streamable HTTP MCP server (`exec`, `eval_js`, `read_file`, `write_file`, `list_files`, `history`, `rewind`, `fork`) |
| `POST` | `/api/exec` | `?box=name`, `{ cmd, stdin?, cwd?, env?, timeoutMs?, shadow? }` | Run a shell command in `/workspace`; returns `stdout`, `stderr`, `exitCode`, `step`, `diff`, `warden` |
| `POST` | `/api/js` | `?box=name`, `{ code, input?, timeoutMs?, shadow? }` | Run JavaScript inside QuickJS-NG (`qjs --std`) in the Linux guest |
| `GET` | `/api/history` | `?box=name&limit=25` | List recent transactional `/workspace` steps and diffs |
| `POST` | `/api/rewind` | `?box=name`, `{ step }` | Roll back `/workspace` to an earlier step (`0` clears `/workspace`) |
| `POST` | `/api/fork` | `?box=name`, `{ to, cmd? }` or `{ targets: [{ box, cmd? }] }` | Clone `/workspace` into 1–10 sibling Durable Objects in parallel |
| `GET` | `/api/files` | `?box=name` | List persisted entries in `/workspace` |
| `GET` | `/api/files/<path>` | `?box=name` | Download raw file bytes from `/workspace/<path>` |
| `PUT` | `/api/files/<path>` | `?box=name`, raw body | Write a file into `/workspace/<path>` and persist to DO SQLite |
| `DELETE` | `/api/files/<path>` | `?box=name` | Delete a file or directory from `/workspace` |
| `GET` | `/api/status` | `?box=name` | Return `{ booted, bootMs, uptimeMs, commandsRun, memoryMiB, tools, workspaceFiles, workspaceBytes, workspaceStep, warden }` |
| `POST` | `/api/reset` | `?box=name` (`&wipe=1` optional) | Reboot the VM; keeps `/workspace` unless `wipe=1` is passed |

## Reproduce the benchmark

```bash
node scripts/bench.mjs https://spore.customer0.dev
node scripts/verify-prod.mjs https://spore.customer0.dev
```

---

## Requirements & Limits

- **Cloudflare Workers Paid plan** is required for Durable Objects with SQLite storage and the ~6.6 MB gzipped Worker bundle.
- **64 MiB guest RAM** (`MEMORY_MIB = 64` in `src/index.mjs`).
- **Up to 30 s per command** (default `15 s`, configurable per request via `timeoutMs`).
- **Only `/workspace` is persisted to DO SQLite** — `/tmp` and rootfs changes reset on reboot or DO eviction.
- **Airgapped by default** — no outbound guest network inside the Wasm Linux VM.
- **No built-in auth** — put Cloudflare Access, a bearer token, or your own Worker middleware in front before exposing publicly.

---

## spore vs. Cloudflare Sandbox SDK

- **Need Docker images, Git, Node/Python, builds, or >64 MiB RAM?** Use [`cloudflare/sandbox-sdk`](https://github.com/cloudflare/sandbox-sdk) on Cloudflare Containers.
- **Want an experimental, zero-container micro-box inside a Durable Object?** `spore` boots an airgapped 64 MiB Linux 7.x Wasm VM in milliseconds for shell transforms, `jq`, and sandboxed QuickJS-NG snippets with durable DO SQLite `/workspace` storage.

---

## Credits & Related Work

- Built on [`unkernel`](https://github.com/pithings/unkernel) by Pooya Parsa (`MIT AND GPL-2.0-only`).
- Also see [`oscartbeaumont/unkernel-rust-workers`](https://github.com/oscartbeaumont/unkernel-rust-workers) for running compiled Rust + Axum services inside `unkernel` on Cloudflare Workers.
- Bundles upstream static `aarch64` releases of [`jqlang/jq`](https://github.com/jqlang/jq) (`MIT`) and [`quickjs-ng/quickjs`](https://github.com/quickjs-ng/quickjs) (`MIT`) at install time with SHA-256 verification.
- Web terminal typeset in [Obel Mono](https://typographic.systems/obel-mono) (`SIL OFL 1.1`, self-hosted with `ss01` secret masking enabled).
- `spore` wrapper code is licensed under [MIT](./LICENSE).
