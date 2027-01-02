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

- **Push code, get a living machine.** `git clone` and `git push` read and write `/workspace` directly in DO SQLite (`spore-git`). Every commit updates the live filesystem, pushes WebSocket events (`/ws/events`), and updates the live app preview (`/apps/<handle>/<name>/`).
- **Fork a workspace.** Sign in and choose **Fork** to copy the current files into a new private Spore. Existing names are rejected.
- **Built for humans and agents on the exact same state.** Open the browser workbench, attach a streaming `/dev/pts/0` terminal, push over Git, hit the OpenAPI HTTP endpoints, or connect any MCP client to `/mcp?box=<handle>/<name>`. Every door mutates the same transactional Durable Object.
- **Scoped agent autonomy.** Issue Ed25519 **Crew Passports** with role ceilings, box patterns, path-glob `allowPaths`/`denyPaths` + TTL grants, and `shellless` mode (read/write/diff/commit without `exec`), plus double-agreement merge gates and GitHub App publishing.
- **Proof at the kernel boundary.** Every execution can be dry-run (`shadow: true`), rewound (`rewind`), gated by whole-program Datalog rules (`semguard`), enforced synchronously at real Linux syscalls (`openat`, `execve`, `connect` via `kw_warden` + 8-byte temporal bitboard), and sealed into an Ed25519 hash-chained receipt.
- **Yours to run anywhere.** Deploy a standalone private cell for yourself or your company with zero dependency on a central hub (`SPORE_PRIVATE_MODE`, `SPORE_ALLOWED_DOMAINS`, `SPORE_ALLOWED_EMAILS`, or Cloudflare Access).

---

## Five Runtimes, Zero Containers

Pick the runtime when creating a Spore at [`/new`](https://spore.customer0.dev/new):

| Runtime | What boots inside your Spore |
| --- | --- |
| **Linux 7.3 DO** | Full Linux 7.3 `aarch64` Wasm guest (`unkernel`), `/dev/pts/0` PTY, DO SQLite `/workspace`, static `jq` / `qjs` / `sqlite3`, plus lazy R2 `/opt/spore` toolchain (`tcc`, `semguard`, `micropython`, `lua`, `janet`, `esbuild`, `rg`, `valkey`, `nats`, `typst`, `cadical`, `opa`, `spored`, `atomvm`). |
| **V8 Worker Loader** | Zero-egress JavaScript/TypeScript dynamic isolate via `env.LOADER` with instant `/apps/<handle>/<name>/` execution. |
| **Mario Bytecode VM** | Zero-JIT, gas-metered, freeze-and-resume bytecode VM compiled live with `tcc` inside Linux 7.3. |
| **Circuit Box** | Deterministic fixed-shape neural & policy circuits with bit-exact rewind and first-divergence verification. |
| **Darwin / XNU Edge** | Browser-tethered Darwin 25.6 (`xnu-edge`) dual-kernel workspace paired with a deterministic Linux DO. |

---

## Five Front Doors, One Durable Object

Every Spore exposes the same Effect v4 core (`src/core/`) over five thin doors:

1. **Web Workbench (`/<handle>/<name>`)** — Pure `effect/ui` + Tailwind v4. Toggle the nested File Explorer (`⌘B`), read/edit/create files, open split Code + Display (`◫`), stream a multi-tab live `/dev/pts/0` terminal (`⌃\``), and manage Git, collaborators, history, RAM snapshots, and traces inside `Settings ⌘K`. Live changes push automatically over `/ws/events`.
2. **Two-Way Git Smart HTTP (`/<handle>/<name>.git`)** — Standard `git clone` and `git push` backed by `spore-git` persistent DO packs.
3. **Streamable HTTP MCP (`/mcp?box=<handle>/<name>`)** — 34 core workspace operations generated from Effect v4 schemas, plus preview, Crew Passport, and GitHub publish tools (with compact 4-tool discovery mode).
4. **HTTP REST + OpenAPI 3.1 (`/api/*`, `/openapi.json`)** — Execute commands, read/write files, fork sibling DOs, rewind history, inspect traces, manage Crew Passports, and verify receipts.
5. **WebSocket PTY & CLI (`/ws/pty`, `/ws`, `bin/spore.mjs`)** — Real interactive terminal streaming, shared rooms (`?session=<room>`), and terminal CLI access.

---

## Try It in 30 Seconds

Set `SPORE_TOKEN` to your Git/API bearer token or Crew Passport (`spk_...`) when mutating your own Spores:

### Push and pull a live Spore over Git

```bash
git clone https://spore.customer0.dev/<handle>/<name>.git
cd <name>
echo "hello from a Durable Object" > hello.txt
git add hello.txt
git commit -m "seed workspace"
git push origin main
```

### Run commands, fork a sibling DO, and verify receipts over HTTP

```bash
URL="https://spore.customer0.dev"
AUTH="Authorization: Bearer $SPORE_TOKEN"

# Write a file into /workspace before the VM even boots
curl -sS -X PUT "$URL/api/files/data.json?box=<name>" \
  -H "$AUTH" -d '{"nums":[10,20,12]}'

# Execute inside Linux 7.3 aarch64
curl -sS -X POST "$URL/api/exec?box=<name>" \
  -H "$AUTH" -H 'content-type: application/json' \
  -d '{"cmd":"uname -srm && jq \".nums | add\" /workspace/data.json"}'

# Fork into a sibling private Spore
curl -sS -X POST "$URL/api/fork?box=<name>&owner=<handle>" \
  -H "$AUTH" -H 'content-type: application/json' \
  -d '{"to":"<name>-experiment"}'

# Run whole-program Datalog checks via /opt/spore/semguard
curl -sS -X POST "$URL/api/semguard/check?box=<name>" \
  -H "$AUTH" -H 'content-type: application/json' \
  -d '{"root":"/workspace"}'
```

### Connect an agent over MCP

Point any Streamable HTTP MCP client at:

```text
https://spore.customer0.dev/mcp?box=<handle>/<name>
```

Inspect every available door and schema at [`/openapi.json`](https://spore.customer0.dev/openapi.json) and [docs/FRONT-DOORS.md](./docs/FRONT-DOORS.md).

---

## Agent Governance, Custom Origins & Publishing

- **Crew Passports (`src/crew-passports.mjs`):** Enroll Ed25519 agent passports (`builder`, `reviewer`, `redteam`, `scout`, `seat`) with box pattern scopes, path-glob `allowPaths`/`denyPaths` + TTL grants (`403 FORBIDDEN_PATH_SCOPE` on out-of-lane reads/writes or `..` traversal), `shellless` mode (`403 FORBIDDEN_SHELLLESS_PASSPORT` on `exec`), signed `record_verdict` attestations, and a double-agreement merge gate.
- **Isolated App Origins (`src/custom-domains.mjs`):** Public previews under `/apps/<handle>/<name>/` run in a `sandbox` CSP so untrusted apps share no origin with `spore.customer0.dev`. Attaching a custom domain (or `*-spore.customer0.dev`) serves the app on its own non-opaque origin without `sandbox` CSP, enabling `getUserMedia()`, `localStorage`, and `ServiceWorker`.
- **GitHub App Publishing (`src/github-publish.mjs`):** Check sync status (`github_sync_status`) and publish clean commits to GitHub (`github_publish`) using per-box App installation metadata.

---

## Product Surface

| Route | Purpose |
| --- | --- |
| `/` | Home dashboard — your Spores, quick-start runtimes, featured live Spores |
| `/explore` | Public community feed — search, sort, star, and fork live Spores |
| `/<handle>` | Public profile — pinned Spores, repositories, starred Spores, clone URLs |
| `/<handle>/<name>` | Unified Spore Workbench — Display, File Tree, Code Editor, Split View, PTY, `Settings ⌘K` |
| `/apps/<handle>/<name>/` | Live app / preview (`index.html`, Vite ESM HMR, or `worker.js` via `env.LOADER`) |
| `/new` | Create a private or public Spore across all 5 runtimes or import from GitHub |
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

`npm install` runs `scripts/prepare.mjs` to stage `vendor/unkernel.wasm`, `vendor/amber/dq.wasm`, and SHA-256-verified static `aarch64` `jq`, `qjs`, and `sqlite3` binaries. The compiled Worker bundle is **`~3.5 MiB` gzipped** (comfortably under the Workers Paid 10 MiB limit).

Production deploys of `spore.customer0.dev` run exclusively from canonical Spore Git via `node scripts/deploy-from-spore.mjs` (plus `workers/site-ssr/wrangler.jsonc` when `site/` changes).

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
                  # semguard (Datalog rules), unit tests, golden E2E/fuzz tests,
                  # site TypeScript check, and Vite production build
```

End-to-end 5-door parity check against any deployed cell:

```bash
node scripts/verify-doors.mjs https://spore.customer0.dev
```

---

## Documentation

- [docs/USING-SPORE.md](./docs/USING-SPORE.md) — Creating Spores, GitHub import vs. lazy `/repo` mount, previews, and filesystem layout
- [docs/FRONT-DOORS.md](./docs/FRONT-DOORS.md) — Effect v4 core, REST/OpenAPI, MCP, WebSocket PTY, and CLI reference
- [docs/POLYGLOT-FIELD-NOTE.md](./docs/POLYGLOT-FIELD-NOTE.md) — Running polyglot toolchains inside Linux 7.3 Wasm
- [docs/cross-cell-branch-pr.md](./docs/cross-cell-branch-pr.md) — Branch Spores, Crew Passports, and merge gates
- [docs/hibernate-design.md](./docs/hibernate-design.md) — Kernel RAM snapshot & hibernation design
- [docs/adr/](./docs/adr/) — Architecture Decision Records (`ADR-001` through `ADR-008`)

---

## Kernel Shrink Sidecar & Plan 9 `/mnt/*` VFS

- **Shrunk Linux 7.3.4+ Wasm (`core-tiny.wasm`):** Built with `kw_tiny.config` (`-Os`, `KWEMU_JIT=0`, desktop/hardware drivers stripped) — **`1.702 MiB` gzip-9** (**−54.7%** vs the `3.76 MiB` stock kernel), `5.86 ms` V8 compile. Live as an opt-in sidecar Worker (`spore-kernel-exec`, **`1.904 MiB` total Worker gzip**, `4 ms` startup) bound via `env.KERNEL_EXEC` (`POST /kernel-exec`). Full benchmarks & live showcase: [`acoyfellow/kernel-lab`](https://spore.customer0.dev/acoyfellow/kernel-lab).
- **`/mnt/typecheck`:** Plan 9 TypeScript 7.1 type-checker delegating to `env.TSRS` (`tsc-rs-worker` / `@tsrs/wasm@7.1.0`) with **`0 B` Wasm** in the main Worker. Write TS to `/mnt/typecheck/check` or `'workspace'` to `/mnt/typecheck/run`, then read `/mnt/typecheck/summary` and `/mnt/typecheck/diagnostics.json`.
- **`/mnt/tts`:** Zero-egress MIT `snt_tiny` speech synthesis (`53 KB` f16 weights pinned by SHA-256 in R2).
- **`/mnt/adapter`:** Zero-diff `PTE1` / `QRP1` hot-swap weight/steering cartridges.
- **`cap-os` Runtime Integration (`src/cap-os-runtime.mjs`, `github:acoyfellow/cap-os`):**
  - **Bound Keyring (`/mnt/keyring`):** Mounted in `LinuxBox` and exposed at `GET/POST /api/keyring`. Non-extractable WebCrypto Ed25519 keys (`/mnt/keyring/private` always refuses with `-EPERM`), domain-separated `/mnt/keyring/sign` & `/mnt/keyring/mint`, SHA-256 hash-chained receipts, and sticky egress taint wired directly into `/mnt/net` (`NetVfs` refuses `/dgram` and `/stream` writes with `-EPERM` once tainted).
  - **Warden + Tarpit Admission Gate (`cap-os/warden-slot` + `cap-os/tarpit-warden`):** Active on `LinuxBox` `POST /exec` before guest execution. Blocks destructive commands and trips on repeated tarpit loops/token burn, latching abort and emitting SHA-256 hash-chained receipts at `GET /api/cap-os/receipts`.
  - **Zero-Ambient `env.LOADER` Room (`cap-os/cf-loader-room` + `CapOsBrokerEntrypoint`):** Exposed at `POST /api/cap-os/room` and via `evalInV8Loader({ zeroAmbient: true })`. Runs untrusted user/agent code inside a real Cloudflare V8 isolate with `globalOutbound: null` (blocking ambient `fetch()` and `process.env`) and passes single-use, target-attenuated capabilities exclusively over a narrow `WorkerEntrypoint` RPC stub (`env.CAP_BROKER`).
  - Verify all boundaries locally (including real `workerd` `env.LOADER` tests): `node --test test/cap-os-integration.test.mjs`.

---

## Honest Limits

- **Cloudflare Workers Paid plan** is required for SQLite Durable Objects and the `~3.5 MiB` gzipped Worker bundle (10 MiB limit).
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
