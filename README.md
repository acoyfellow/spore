# spore

**Open-source, zero-container Durable Object compute platform and decentralized GitHub alternative, built in pure Effect (`effect/ui`).** Spore explores what one Cloudflare Durable Object can do at the kernel layer: a Linux 7.3 `aarch64` Wasm guest, DO SQLite, Alarms, V8 Dynamic Worker Loaders (`env.LOADER`), parallel DO forking, Plan 9 projections of every non-Container binding, native Git Smart HTTP (`git clone` / `git push`) on live boxes, public `/u/:handle` profiles, an `/explore` community feed, and 1-click user-owned `spore-cell` deployment.

Powered by [`unkernel`](https://github.com/pithings/unkernel) (Linux compiled to WebAssembly + JSPI) running inside `workerd` — no containers to schedule, no Docker daemon, and every file in `/workspace` persists in DO SQLite across VM reboots and evictions.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/acoyfellow/spore)

**Public demo (fork & self-host):** [spore.customer0.dev](https://spore.customer0.dev) · **33 Interactive Labs:** [`/labs`](https://spore.customer0.dev/labs) · **OpenAPI 3.1 (27 paths):** [`/openapi.json`](https://spore.customer0.dev/openapi.json) · **MCP (27 tools):** `POST https://spore.customer0.dev/mcp?box=<name>` · **Front Doors:** [docs/FRONT-DOORS.md](./docs/FRONT-DOORS.md)

![spore running Linux 7.3 aarch64 inside a Cloudflare Durable Object](./assets/demo.png)

---

## What's inside

- **Live streaming Linux 7.3 PTY over WebSocket (`/ws/pty`):** Real `/dev/pts/0` interactive shell via `unkernel`'s `kwtty` vsock PTY streaming straight into `cloudterm` — live byte-by-byte output, `SIGWINCH` resize, shared multiplayer rooms (`?session=<room>`), responsive mobile terminal (`11px` auto font, `A-`/`A+` zoom, `100dvh`/`visualViewport`, touch keybar), and `~62–70 ms` boot on edge.
- **Durable & transactional `/workspace` in DO SQLite:** Every exec and file write records a snapshot (last 25 steps) with `history`, `rewind`, `shadow: true` dry-run + auto-rollback, and parallel DO `fork` (`POST /api/fork`).
- **Compressed VM RAM page-delta snapshots (`src/hibernate-snapshot.mjs`):** Incremental 4 KiB page-hash diffs with deflate compression and SHA-256 verification stored in DO SQLite, powering fast RAM hibernation, restore, and cross-DO forks.
- **In-kernel security & verification stack:**
  - **`kw_warden` + 8-byte temporal bitboard (`src/kw-warden-host.mjs`, `src/bitboard-gate.mjs`):** Enforces capability policies synchronously at real Linux syscalls (`openat`, `execve`, `connect`) using a zero-`BigInt` 2×32-bit temporal bitboard (`~0.02 µs/flow`), gated on policy updates by a DPLL UNSAT prover + pure-ALU WASM opcode verifier (`0/65,536` mismatches) and `workerd`-safe `Uint8Array` weight swaps.
  - **`kwtel v2` kernel telemetry & unified Ed25519 receipts (`src/kwtel-receipt.mjs`, `src/receipt-chain.mjs`):** Hash-chained Ed25519 receipts committing workspace tree hashes, syscall traces, grounding verdicts, `semguard` checks, and `/mnt/mcp/flight.jsonl`.
  - **Claim-Before-Act Grounding Gate (`src/grounding-gate.mjs`):** Verifies agent state claims against live `/workspace`, exit codes, and stderr before execution (`HTTP 409` on contradiction) and exports GPL DPO counterfactual pairs.
  - **Whole-program Datalog commit gates via [`semguard`](https://semguard.leostera.dev/) (`src/semguard.mjs`):** Lazy-mounted at `/opt/spore/semguard`, available as `semguard_check`, transactional `exec({ semguardGate: true })` auto-rollback, and fork-tournament disqualification. Spore also dogfoods `semguard` on its own codebase (`npm run semguard`).
  - **Kernel-enforced Tool Passports (`src/mcp-trust.mjs`):** One-shot Ed25519 passports + taint-tracked write fences on `/mnt/mcp`.
- **Plan 9 virtual filesystems mounted inside Linux:**
  - `/workspace` — persistent DO SQLite filesystem
  - `/opt/bin` — bundled static `aarch64` `jq` 1.8.2, `qjs` (QuickJS-NG), and `sqlite3`
  - `/opt/spore` — lazy-loaded static `aarch64-linux-musl` binaries from R2 `spore-bins` (`0` bytes in Worker bundle): `spored` (1.03 MB Rust + QuickJS-NG nested Workers & `DurableObject` runtime in `crates/spored/`), `atomvm` (BEAM), `semguard`, `tcc` + `tcc -run`, `micropython`, `lua`, `janet`, `rg`, `esbuild`, `mlr`, `valkey`, `nats`, `typst`, `cadical`, `opa`, `hello-rs`, `hello-go`
  - `/repo` — zero-clone lazy 9p GitHub repo mount with copy-on-write diff (`src/git-lazy-fs.mjs`)
  - `/mnt/mcp` — mount local or remote HTTPS MCP servers as plain files (`src/mcp-fs.mjs`)
  - `/mnt/r2` — writable Cloudflare R2 bucket mount (`src/r2-rw-fs.mjs`)
  - `/mnt/swarm` — sibling Durable Object files over namespace RPC (`src/swarm-fs.mjs`)
  - `/mnt/llm` — taint-tracked multi-model Unix pipes (`untrusted` / `privileged` + clearance, `src/llm-fs.mjs`)
  - `/mnt/faultdisk` — injectable power-failure journal disk (`src/fault-disk-fs.mjs`)
- **One Effect v4 core (`src/core/`), 5 thin front doors:**
  1. **Browser & PWA** (`site/`, pure `effect/ui` + Tailwind v4 + `cloudterm`, light/dark mode, offline PWA manifest + service worker)
  2. **HTTP REST + OpenAPI 3.1** (`/api`, `/openapi.json`, 27 operations)
  3. **Streamable HTTP MCP** (`/mcp`, 27 tools with generated JSON schemas)
  4. **WebSocket interactive shell & live PTY** (`/ws` command door + `/ws/pty` raw `/dev/pts/0` stream)
  5. **CLI / SSH** (`bin/spore.mjs`)
- **Pure-DO Linux `/dev/fb0` Framebuffer + `evdev` Display (`/ws/display`, [`?lab=gui`](https://spore.customer0.dev/labs?lab=gui)):** Real Linux 7.3 `480×320 XRGB8888` framebuffer + keyboard/mouse `/dev/input/event*` streamed straight out of a Durable Object (0 containers) with live `tcc` hot-reload, atomic compile rollback, Workers AI (`env.AI`) C generation, and an inline `Display` tab inside every `/box/<name>` workspace.
- **Console-first multi-console `/box/<name>` + URL-validated Allowlist CRUD + Cloudflare SSO:** Up to 6 independent `/ws/pty` consoles per box, slide-over Workspace Drawer (`Allowlist` with strict `https://` origin+path+method validation, host-injected secret headers, and live outbound request log; `Mounts`; `Snapshots`; `Settings` with Private/Public RBAC, invited collaborator email sharing, and progressive `customer0.dev` OAuth scopes), plus SSR auth hydration and Cloudflare Workers Analytics Engine (`env.ANALYTICS`, dataset `spore_events`).
- **33 interactive `/labs` experiments** across **Live PTY**, **Security & Trust**, **Time-Travel & Rewind**, **Plan 9 & Filesystems**, and **Compilers & Runtimes** — including the 7 separated research spores (`synth` C Audio DSP, `kpatch` Zero-Reboot Kernel Policy Swap, `savetree` Branching DO Save-State Tree, `browserfs` Plan 9 `/mnt/browser` + Taint Fence, `oscilloscope` Live `/dev/fb0` Kernel Scope, `cam` Virtual `/dev/video0` Vision Shader, and `proof` Verifiable R2 `/p/<hash>` Compute Links), [`?lab=gui`](https://spore.customer0.dev/labs?lab=gui) (Self-Evolving Linux OS), [`?lab=thesis`](https://spore.customer0.dev/labs?lab=thesis) (4-in-1 Spore Thesis), and the Wave 3 Live PTY labs:
  - [`?lab=timetravel`](https://spore.customer0.dev/labs?lab=timetravel) — Forkable Asciinema (record steps + RAM snapshots, scrub, click **Take Over Here** to fork a live PTY at that frame)
  - [`?lab=tui`](https://spore.customer0.dev/labs?lab=tui) — Hibernating BusyBox `vi` & ANSI TUI (snapshot RAM to DO SQLite, drop PTY, Wake & Resume live)
  - [`?lab=multiplayer`](https://spore.customer0.dev/labs?lab=multiplayer) — Multiplayer Shared PTY (two side-by-side terminals on one `/dev/pts/0` + **Fork My Universe** into a private sibling DO)
  - [`?lab=skin`](https://spore.customer0.dev/labs?lab=skin) — Self-Rewriting Page (live DO HTML preview beside a PTY editor with automatic RAM rewind if a handler bricks)

---

## Community, Git, Cell & Offline

| Route | What it does |
| --- | --- |
| `/explore` | Community feed of public boxes. Search, sort, star, and fork. |
| `/u/:handle` | Public profile with bio, public boxes, clone URLs, and `/p/<hash>` proofs. |
| `/git/:box.git` | Git Smart HTTP. `git clone` and `git push` read and write `/workspace` in DO SQLite. |
| `/cell` | 1-click deploy of a `spore-cell` Worker + SQLite DO into your own Cloudflare account, with progressive OAuth bindings. |
| `/offline` | Local shell in the browser tab (OPFS). Press Sync to cell to send files to your cell. |

```bash
git clone https://spore.customer0.dev/git/demo.git
cd demo
echo "hello" > hello.txt
git add hello.txt
git commit -m "hello from a Durable Object"
git push origin main
```

### Non-Container binding labs

Each lab mounts a binding as files in Linux 7.3 and returns a receipt: `workflows` (Workflows), `memfs` (Vectorize + Workers AI), `queues` (Queues + dead-letter), `browserfs` (Browser Rendering), `iceberg` (Pipelines + R2), `mailfs` (Email Routing), `aigw` (AI Gateway + KV), `v8sidecar` (Worker Loader at `/mnt/v8`), `grovefs`, `deterministic`, `dual-verify`, `apk-path`, `qjs-snap`, and `ifc-verify`. See [`/docs/bindings`](https://spore.customer0.dev/docs/bindings), [`/docs/git`](https://spore.customer0.dev/docs/git), and [`/docs/cell`](https://spore.customer0.dev/docs/cell).

---

## Quickstart (self-host on your own Cloudflare account)

```bash
git clone https://github.com/acoyfellow/spore.git
cd spore
npm install
npm run deploy
```

`npm install` runs `scripts/prepare.mjs` to stage `vendor/unkernel.wasm`, `vendor/amber/dq.wasm`, and SHA-256-verified static `aarch64` `jq`, `qjs`, and `sqlite3` binaries (~8.1 MiB gzipped total, fits under the Workers Paid 10 MiB cap).

Optional self-host security:

```bash
npx wrangler secret put SPORE_AUTH_TOKEN
```

When `SPORE_AUTH_TOKEN` is set, `/api/*`, `/mcp`, and `/ws*` require `Authorization: Bearer <token>` (or `x-spore-token`). When Cloudflare Access sits in front, `Cf-Access-Authenticated-User-Email` automatically scopes `?box=<name>` per authenticated user (`src/auth.mjs`).

Local dev:

```bash
npm run dev
```

---

## Try it with `curl` or WebSocket

```bash
URL="https://spore.customer0.dev"

# 1. Upload a file into /workspace before the VM boots
curl -s -X PUT "$URL/api/files/data.json?box=demo" \
  -d '{"nums":[10,20,12]}'

# 2. Run jq inside Linux 7.3 aarch64
curl -s -X POST "$URL/api/exec?box=demo" \
  -H 'content-type: application/json' \
  -d '{"cmd":"uname -srm && jq \".nums | add\" /workspace/data.json"}'

# 3. Run untrusted JS inside QuickJS-NG
curl -s -X POST "$URL/api/js?box=demo" \
  -H 'content-type: application/json' \
  -d '{"code":"const x = JSON.parse(std.in.readAsString()); console.log(JSON.stringify({ product: x.a * x.b }));","input":{"a":17,"b":23}}'

# 4. Run whole-program Datalog checks via /opt/spore/semguard
curl -s -X POST "$URL/api/semguard/check?box=demo" \
  -H 'content-type: application/json' \
  -d '{"root":"/workspace"}'

# 5. Connect from the CLI
node bin/spore.mjs exec "uname -a" --box demo
```

---

## Architecture

```text
Browser / CLI / MCP / REST / WebSocket (?box=agent-42)
   │
   ▼
Cloudflare Worker (src/index.mjs + Effect v4 SporeBox core in src/core/)
   │  env.SPORE.idFromName(scopedBox)
   ▼
LinuxBox Durable Object
   ├─ DO SQLite: workspace_entries, workspace_steps, workspace_snapshots,
   │             hibernate_generations/pages/chunks, receipts, arena
   ├─ kw_warden + 8-byte temporal bitboard (openat / execve / connect → -EPERM)
   ├─ kwtel v2 syscall ring buffer → Ed25519 signed receipt chain
   ├─ Mounts: /workspace, /opt/bin, /opt/spore (R2), /repo (9p Git),
   │          /mnt/mcp, /mnt/r2, /mnt/swarm, /mnt/llm, /mnt/faultdisk
   └─ Linux 7.3 aarch64 VM (unkernel.wasm, 64 MiB RAM, jit: false)
        ├─ vm.exec() over vsock → transactional subprocess + diffs
        └─ vm.spawn() over kwtty vsock → live /dev/pts/0 PTY (/ws/pty)
```

---

## Key Endpoints

Full OpenAPI 3.1 schema: `GET /openapi.json` (27 core operations) + Wave 1–3 lab routes.

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/`, `/new`, `/box/<name>`, `/labs`, `/explore`, `/u/<handle>`, `/cell`, `/offline`, `/docs/*` | Web UI (`effect/ui` + `cloudterm` + PWA) |
| `GET` | `/ws/pty` | Live bidirectional `/dev/pts/0` WebSocket PTY (`?box=&cols=&rows=&session=`) |
| `GET` | `/ws` | Interactive command/SSH WebSocket door |
| `GET/POST` | `/git/<box>.git` | Git Smart HTTP: `git clone` / `git push` |
| `POST` | `/mcp` | Streamable HTTP MCP server (27 tools) |
| `GET` | `/api`, `/openapi.json` | Front-door discovery & OpenAPI 3.1 spec |
| `POST` | `/api/exec` | Run shell command in `/workspace` (`shadow`, `semguardGate`, `claims` grounding) |
| `POST` | `/api/js` | Run JS in QuickJS-NG inside Linux |
| `GET/PUT/DELETE` | `/api/files`, `/api/files/<path>` | Read/write/delete persistent `/workspace` files |
| `GET/POST` | `/api/history`, `/api/rewind`, `/api/fork` | Workspace time-travel, rollback, and parallel DO cloning |
| `GET/POST` | `/api/snapshot/list`, `/save`, `/restore` | Compressed VM RAM page-delta snapshots in DO SQLite |
| `POST` | `/api/repo/mount`, `/api/bins/warm`, `/api/mcpfs/mount`, `/api/mcpfs/passport` | Lazy Git `/repo`, R2 `/opt/spore`, Plan 9 `/mnt/mcp`, and Ed25519 Tool Passports |
| `POST` | `/api/semguard/check` | Whole-program Datalog check inside the DO |
| `GET/POST` | `/api/status`, `/api/reset` | Inspect VM/bitboard/telemetry status or reboot/wipe |

---

## Development & Verification

```bash
npm run semguard                                    # 4 Datalog architectural rules
npm test                                            # 167 unit & integration tests
npm run site:typecheck                              # TypeScript check for site/
node scripts/verify-doors.mjs https://spore.customer0.dev   # End-to-end 5-door parity check
```

---

## Honest Limits

- **Cloudflare Workers Paid plan** is required for Durable Objects with SQLite storage and the ~8.1 MiB gzipped Worker bundle (10 MiB cap).
- **64 MiB guest RAM & `jit: false`:** Guest binaries in `/opt/spore` must be non-JIT static `aarch64-linux-musl` executables. Heavy JIT/glibc runtimes (full Node/V8, upstream C++ `workerd`, stock Erlang/OTP `beam.smp`, Docker builds) do not fit inside the 64 MiB Wasm DO — use [`cloudflare/sandbox-sdk`](https://github.com/cloudflare/sandbox-sdk) on Cloudflare Containers or Spore's local `gvx` bridge (`scripts/gvx-spore-bridge.mjs`) for those workloads.
- **Only `/workspace` and saved RAM snapshots persist in DO SQLite** — `/tmp` and rootfs edits reset on VM reboot or DO eviction.
- **Airgapped by default** — outbound guest network is blocked unless explicitly allowlisted via the host HTTP proxy (`src/net-proxy.mjs`), which cuts off automatically on taint.

---

## Credits

- Built on [`unkernel`](https://github.com/pithings/unkernel) (`MIT AND GPL-2.0-only`).
- Datalog commit gates powered by [`semguard`](https://semguard.leostera.dev/) ([`leostera/semguard`](https://github.com/leostera/semguard)).
- Temporal bitboard + DPLL UNSAT policy gate inspired by [`bitproof`](https://github.com/acoyfellow/bitproof).
- Terminal emulator powered by [`cloudterm`](https://github.com/acoyfellow/cloudterm) and typeset in [Obel Mono](https://typographic.systems/obel-mono) (`SIL OFL 1.1`).
- Static `aarch64` releases of [`jqlang/jq`](https://github.com/jqlang/jq), [`quickjs-ng/quickjs`](https://github.com/quickjs-ng/quickjs), and SQLite staged with SHA-256 verification.
- `spore` code is licensed under [MIT](./LICENSE).
