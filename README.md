# spore

**A repository that is already running.**

Every Spore is a Git repository, a persistent Linux machine, a live preview, an MCP server, and a cryptographically verifiable execution record — unified inside a single Cloudflare Durable Object. Zero containers. Zero build queues to wait on. No central host required.

Open [`spore.customer0.dev`](https://spore.customer0.dev) to fork a live Spore in one click, or deploy your own private cell onto your Cloudflare account in under a minute.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/acoyfellow/spore)

![Spore Workbench running split code, file explorer, live preview, and Durable Object terminal](./assets/demo.png)

---

## Why Spore

Code hosting stopped at static files. Everything that makes software real — booting a shell, editing and running code, previewing a build, forking a working environment, verifying security invariants, letting an agent touch a workspace safely — was bolted on afterward as separate SaaS products, slow containers, and glue scripts.

Spore collapses the entire stack into **one primitive**:

> **Spore = Repo = Box** — one URL (`/<handle>/<name>`), backed by one Durable Object.

- **Push code, get a living machine.** `git clone` and `git push` read and write `/workspace` directly in DO SQLite. Every commit updates the live filesystem, triggers WebSocket push events (`/ws/events`), and can promote through a gated live preview (`/preview/<name>`, `/live/<name>`).
- **Fork a workspace.** Sign in and choose **Fork** to copy the current files into a new private spore. Commit history and running processes are not copied. Existing names are rejected.
- **Built for humans and agents on the exact same state.** Open the browser workbench, attach a streaming `/dev/pts/0` terminal, push over Git, hit the OpenAPI HTTP endpoints, or connect any MCP client to `/mcp?box=<name>`. Every door mutates the same transactional Durable Object.
- **Proof at the kernel boundary.** Every execution can be dry-run (`shadow: true`), rewound (`rewind`), gated by whole-program Datalog rules (`semguard`), enforced synchronously at real Linux syscalls (`openat`, `execve`, `connect` via `kw_warden` + 8-byte temporal bitboard), and sealed into an Ed25519 hash-chained receipt.
- **Yours to run anywhere.** Deploy a standalone private cell for yourself or your company with zero dependency on a central hub (`SPORE_PRIVATE_MODE`, `SPORE_ALLOWED_DOMAINS`, `SPORE_ALLOWED_EMAILS`, or Cloudflare Access).

---

## Five Runtimes, Zero Containers

Pick the runtime when creating a Spore at [`/new`](https://spore.customer0.dev/new):

| Runtime | What boots inside your Spore |
| --- | --- |
| **Linux 7.3 DO** | Full Linux 7.3 `aarch64` Wasm guest (`unkernel`), `/dev/pts/0` PTY, DO SQLite `/workspace`, static `jq` / `qjs` / `sqlite3`, plus lazy R2 `/opt/spore` toolchain (`tcc`, `semguard`, `micropython`, `lua`, `janet`, `esbuild`, `rg`, `valkey`, `nats`, `typst`, `cadical`, `opa`, `spored`, `atomvm`). |
| **V8 Worker Loader** | Zero-egress JavaScript/TypeScript dynamic isolate via `env.LOADER` with instant `/preview/<name>` execution. |
| **Mario Bytecode VM** | Zero-JIT, gas-metered, freeze-and-resume bytecode VM compiled live with `tcc` inside Linux 7.3. |
| **Circuit Box** | Deterministic fixed-shape neural & policy circuits with bit-exact rewind and first-divergence verification. |
| **Darwin / XNU Edge** | Browser-tethered Darwin 25.6 (`xnu-edge`) dual-kernel workspace paired with a deterministic Linux DO. |

---

## Five Front Doors, One Durable Object

Every Spore exposes the same Effect v4 core (`src/core/`) over five thin doors:

1. **Web Workbench (`/<handle>/<name>`)** — Pure `effect/ui` + Tailwind v4. Toggle the nested File Explorer (`⌘B`), read/edit/create files, open split Code + Display (`◫`), stream a multi-tab live `/dev/pts/0` terminal (`⌃\``), and manage Git, collaborators, history, RAM snapshots, and traces inside one unified `Settings ⌘K` modal. Live changes push automatically over `/ws/events` — zero refresh buttons.
2. **Two-Way Git Smart HTTP (`/git/<name>.git`)** — Standard `git clone` and `git push` directly against DO SQLite.
3. **Streamable HTTP MCP (`/mcp?box=<name>`)** — 27 typed tools with generated JSON schemas for coding agents.
4. **HTTP REST + OpenAPI 3.1 (`/api/*`, `/openapi.json`)** — Execute commands, read/write files, fork sibling DOs, rewind history, inspect traces, and verify receipts.
5. **WebSocket PTY & CLI (`/ws/pty`, `/ws`, `bin/spore.mjs`)** — Real interactive terminal streaming, shared rooms (`?session=<room>`), and terminal CLI access.

---

## Try It in 30 Seconds

### Push and pull a live Spore over Git

```bash
git clone https://spore.customer0.dev/git/demo.git
cd demo
echo "hello from a Durable Object" > hello.txt
git add hello.txt
git commit -m "seed workspace"
git push origin main
```

### Run commands, fork a sibling DO, and verify receipts over HTTP

```bash
URL="https://spore.customer0.dev"

# Write a file into /workspace before the VM even boots
curl -sS -X PUT "$URL/api/files/data.json?box=demo" \
  -d '{"nums":[10,20,12]}'

# Execute inside Linux 7.3 aarch64
curl -sS -X POST "$URL/api/exec?box=demo" \
  -H 'content-type: application/json' \
  -d '{"cmd":"uname -srm && jq \".nums | add\" /workspace/data.json"}'

# From an authenticated client, replace OWNER with the source profile handle
curl -sS -X POST "$URL/api/fork?box=demo&owner=OWNER" \
  -H 'content-type: application/json' \
  -d '{"to":"demo-experiment"}'

# Run whole-program Datalog checks via /opt/spore/semguard
curl -sS -X POST "$URL/api/semguard/check?box=demo" \
  -H 'content-type: application/json' \
  -d '{"root":"/workspace"}'
```

### Connect an agent over MCP

Point any Streamable HTTP MCP client at:

```text
https://spore.customer0.dev/mcp?box=demo
```

Inspect every available door and schema at [`/openapi.json`](https://spore.customer0.dev/openapi.json) and [docs/FRONT-DOORS.md](./docs/FRONT-DOORS.md).

---

## Product Surface (7 Clean Routes)

| Route | Purpose |
| --- | --- |
| `/` | Home dashboard — your Spores, quick-start runtimes, featured live Spores |
| `/explore` | Public community feed — search, sort, star, and fork live Spores |
| `/<handle>` | Public profile — pinned Spores, repositories, starred Spores, clone URLs |
| `/<handle>/<name>` | Unified Spore Workbench — Display, File Tree, Code Editor, Split View, PTY, `Settings ⌘K` |
| `/new` | Create a private or public Spore across all 5 runtimes |
| `/account` | Profile settings, Light/Dark appearance, and Private Cell configuration |
| `/docs` | Front doors, Plan 9 mounts, bindings, Git Smart HTTP, and self-hosting guide |

Interactive security proof demo: [`/demo`](https://spore.customer0.dev/demo) (`POST /api/verified-run` — normal vs. red-team exfiltration blocked at the kernel syscall boundary with Ed25519 receipts).

---

## Self-Host a Private Cell

Run Spore completely standalone on your own Cloudflare account — for solo use or an entire company — with zero dependency on `spore.customer0.dev`:

```bash
git clone https://github.com/acoyfellow/spore.git
cd spore
npm install
npm run deploy
```

`npm install` runs `scripts/prepare.mjs` to stage `vendor/unkernel.wasm`, `vendor/amber/dq.wasm`, and SHA-256-verified static `aarch64` `jq`, `qjs`, and `sqlite3` binaries (`~8.1 MiB` gzipped total — fits comfortably under the Workers Paid 10 MiB limit).

### Lock down your cell

Configure private access via Wrangler secrets or environment variables (`src/auth.mjs`):

```bash
# Require signed-in access for every route and API
npx wrangler secret put SPORE_PRIVATE_MODE       # set to "1"

# Restrict access by email domain or explicit allowlist
npx wrangler secret put SPORE_ALLOWED_DOMAINS    # e.g. "yourcompany.com"
npx wrangler secret put SPORE_ALLOWED_EMAILS     # e.g. "alice@example.com,bob@example.com"

# Optional bearer token for headless CI / CLI / MCP access
npx wrangler secret put SPORE_AUTH_TOKEN
```

Cloudflare Access (`Cf-Access-Authenticated-User-Email`) is also supported out of the box and automatically scopes workspaces per authenticated user.

---

## Architecture

```text
Browser Workbench · Git Smart HTTP · MCP · HTTP REST · WebSocket PTY · CLI
   │
   ▼
Cloudflare Worker (src/index.mjs · Effect v4 core in src/core/)
   │  env.SPORE.idFromName(box)
   ▼
LinuxBox Durable Object
   ├─ DO SQLite: workspace_entries, 25-step transactional history & rewind,
   │             RAM page-delta snapshots, Ed25519 receipt chain, arena
   ├─ Live Push: BoxEventsHub (/ws/events → files_changed, step_changed, snapshot_changed)
   ├─ Kernel Security: kw_warden + 8-byte temporal bitboard (openat/execve/connect → -EPERM),
   │                   kwtel v2 syscall ring buffer, Claim-Before-Act grounding, semguard
   ├─ Plan 9 Mounts: /workspace, /opt/bin, /opt/spore (R2), /repo,
   │                 /mnt/mcp, /mnt/r2, /mnt/swarm, /mnt/llm, /mnt/v8, /mnt/browser
   └─ Runtimes: Linux 7.3 aarch64 Wasm (64 MiB, jit: false), env.LOADER V8 isolates,
                Mario Bytecode VM, Circuit Box, Darwin 25.6 xnu-edge tether
```

---

## Development & Verification

```bash
npm run dev       # Local Worker + Vite frontend
npm run verify    # Full gate: oxlint, ADR guards, formal model specs, drift lock,
                  # semguard (4 Datalog rules), 562 unit tests, 17 golden E2E/fuzz tests,
                  # site TypeScript check, and Vite production build
```

End-to-end 5-door parity check against any deployed cell:

```bash
node scripts/verify-doors.mjs https://spore.customer0.dev
```

---

## Kernel Shrink Sidecar & Plan 9 `/mnt/*` VFS

- **Shrunk Linux 7.3.4+ Wasm (`core-tiny.wasm`):** Built with `kw_tiny.config` (`-Os`, `KWEMU_JIT=0`, desktop/hardware drivers stripped) — **`1.702 MiB` gzip-9** (**−54.7%** vs the `3.76 MiB` stock kernel), `5.86 ms` V8 compile. Live as an opt-in sidecar Worker (`spore-kernel-exec`, **`1.904 MiB` total Worker gzip**, `4 ms` startup) bound via `env.KERNEL_EXEC` (`POST /kernel-exec`). Full benchmarks & live showcase: [`acoyfellow/kernel-lab`](https://spore.customer0.dev/acoyfellow/kernel-lab).
- **`/mnt/typecheck`:** Plan 9 TypeScript 7.1 type-checker delegating to `env.TSRS` (`tsc-rs-worker` / `@tsrs/wasm@7.1.0`) with **`0 B` Wasm** in the main Worker. Write TS to `/mnt/typecheck/check` or `'workspace'` to `/mnt/typecheck/run`, then read `/mnt/typecheck/summary` and `/mnt/typecheck/diagnostics.json`.
- **`/mnt/tts`:** Zero-egress MIT `snt_tiny` speech synthesis (`53 KB` f16 weights pinned by SHA-256 in R2).
- **`/mnt/adapter`:** Zero-diff `PTE1` / `QRP1` hot-swap weight/steering cartridges.

---

## Honest Limits

- **Cloudflare Workers Paid plan** is required for SQLite Durable Objects and the `~4.96 MiB` gzipped Worker bundle (10 MiB limit).
- **64 MiB guest RAM & `jit: false`:** Binaries inside the Linux Wasm guest (`/opt/spore`) must be static `aarch64-linux-musl` executables without JIT. Heavy native/JIT workloads belong on dedicated compute or Spore's local `gvx` bridge (`scripts/gvx-spore-bridge.mjs`).
- **Persistence boundary:** `/workspace`, commit history, and saved RAM page-delta snapshots persist in DO SQLite; `/tmp` and ephemeral rootfs changes reset on VM reboot or DO eviction.
- **Airgapped by default:** Outbound guest network is denied unless explicitly allowlisted through the host HTTP proxy (`src/net-proxy.mjs`), which cuts off automatically on secret taint.

---

## Credits & License

- Linux-in-Wasm guest powered by [`unkernel`](https://github.com/pithings/unkernel) (`MIT AND GPL-2.0-only`).
- Whole-program Datalog verification powered by [`semguard`](https://semguard.leostera.dev/).
- Terminal emulator powered by [`cloudterm`](https://github.com/acoyfellow/cloudterm), typeset in [Obel Mono](https://typographic.systems/obel-mono) (`SIL OFL 1.1`).
- Static `aarch64` builds of `jq`, `quickjs-ng`, and `sqlite3` staged with SHA-256 verification.
- Spore is open source under the [MIT License](./LICENSE).
