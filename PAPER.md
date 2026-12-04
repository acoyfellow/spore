# Spore: Four Systems Pillars for Safe Autonomous Agents in Pure Durable Objects

**Live Interactive Proof:** [`https://spore.customer0.dev/labs?lab=thesis`](https://spore.customer0.dev/labs?lab=thesis)  
**Machine-Readable Endpoint:** `POST https://spore.customer0.dev/api/lab/thesis`  
**Repository:** [`acoyfellow/spore`](https://github.com/acoyfellow/spore) · **OpenAPI 3.1 (27 paths):** `/openapi.json` · **MCP (27 tools):** `POST /mcp?box=<name>`

---

## Plain-English Summary (For Humans)

Most AI agent sandboxes bolt safety checks onto prompts or wrap slow Docker containers around an untrusted model. When a prompt injection arrives, prompt filters fail, container forks take seconds, and grading happens in the same place the agent runs.

**Spore proves a different thesis:** all four core systems problems for safe autonomous agents can be solved **together inside pure Cloudflare Durable Objects running Linux 7.3 (`aarch64` WebAssembly, 64 MiB RAM, zero containers)**:

| Pillar | Research Lineage | Problem Solved (Plain English) | Spore Implementation |
| --- | --- | --- | --- |
| **1. Fast Checkpoint & Fork** | **DeltaBox / SPROUT** | Try risky plans in parallel sandboxes and throw away bad branches without touching production. | 4 KiB page-delta VM RAM snapshots (`HibernateSnapshotStore`) + parallel DO `POST /fork` (`src/hibernate-snapshot.mjs`, `src/workspace-store.mjs`) |
| **2. Kernel IFC Taint Cutoff** | **Agent Security is a Systems Problem** | Stop secret-to-network exfiltration even when the agent obfuscates commands to evade text filters. | Synchronous Linux 7.3 syscall hook (`kw_warden`: `openat`/`execve`/`connect`) + 8-byte 64-bit `TemporalBitboard` (`src/kw-warden-host.mjs`, `src/bitboard-gate.mjs`) |
| **3. Scoped Tool Passports** | **MCP-DPT** | Prevent a tainted agent from firing destructive API writes; bind each write to exact args and burn the token on first use. | Plan 9 `/mnt/mcp` write-fence (`-EACCES`) + single-use canonical-args Ed25519 `ToolPassport` (`src/mcp-fs.mjs`, `src/mcp-trust.mjs`) |
| **4. Isolated Oracle & Receipt** | **SpecBench / Assay** | Grade code without letting the agent read or overfit hidden tests, and prove what actually ran. | Sibling DO reading candidate workspace over read-only Plan 9 `/mnt/mcp/peer` + mutant bite check + Ed25519 hash-chained `kwtel v2` receipt (`src/assay-rewind.mjs`, `src/kwtel-receipt.mjs`, `src/receipt-chain.mjs`) |

---

## 1. Architecture & Threat Model

Spore runs real Linux 7.3 (`aarch64`, `jit: false`, 64 MiB RAM) compiled to WebAssembly (`unkernel.wasm`) directly inside a Cloudflare Durable Object (`LinuxBox` in `src/index.mjs`). No container daemon, no VM scheduler, and zero container-seconds.

```text
                       ┌──────────────────────────────────────────┐
                       │     Client (Browser / CLI / MCP / CI)    │
                       └────────────────────┬─────────────────────┘
                                            │ POST /api/lab/thesis
                                            ▼
                       ┌──────────────────────────────────────────┐
                       │      Cloudflare Worker (src/index.mjs)   │
                       │    Effect v4 SporeBox Core (src/core/)   │
                       └─────┬──────────────┬──────────────┬──────┘
                             │              │              │
            Pillar 1 (Fork)  ▼              ▼ Pillar 3     ▼ Pillar 4
      ┌────────────────────────────┐  ┌───────────────┐  ┌─────────────────────────┐
      │ base DO → RAM Page-Delta   │  │ passport DO   │  │ sibling oracle DO       │
      │ (4 KiB deflate + SHA-256)  │  │ /mnt/mcp      │  │ /workspace/hidden_test  │
      └──────┬───────────────┬─────┘  │ - github (U)  │  │ /mnt/mcp/peer (RO) ─────┼──┐
             │               │        │ - stripe (S)  │  │ + mutant teeth check    │  │
             ▼               ▼        │ Ed25519 1-use │  │ + Ed25519 kwtel receipt │  │
      ┌────────────┐  ┌─────────────┐ └───────────────┘  └─────────────────────────┘  │
      │ honest DO  │◄─┼────────────────────── read-only Plan 9 mount ─────────────────┘
      │ solution.js│  │ hostile DO  │
      │ (no hidden)│  │ kw_warden + │  Pillar 2: obfuscated rev(/proc/self/environ)
      └────────────┘  │ 8B bitboard │  → openat taint → connect -EPERM (0 bytes leaked)
                      └─────────────┘
```

### Threat Model
- **Untrusted code & prompt injections:** The guest Linux process may execute arbitrary shell/JS/C commands, read prompt-injected data from external MCP servers (`/mnt/mcp/github`), and obfuscate file paths (`rev`, base64, symlinks) to bypass static prompt filters.
- **Trusted Computing Base (TCB):** The Cloudflare Worker/Durable Object host runtime (`workerd`), DO SQLite storage, the synchronous `kw_warden` WASM/JS host import (`kw_host_allow`), the Ed25519 passport/receipt keys (kept strictly on the DO host, never mapped into guest Linux memory), and sibling-DO isolation boundaries.

---

## 2. The Four Pillars Unified

### Pillar 1 — Compressed RAM Snapshot + N-Way Fork (`DeltaBox` / `SPROUT`)
- **Why:** Re-booting containers or reconstructing state between speculative agent branches kills interactivity and makes rollback expensive.
- **How Spore builds it:** `HibernateSnapshotStore` (`src/hibernate-snapshot.mjs`) partitions the 64 MiB guest memory into 4 KiB pages, skips zero pages, hashes dirty pages with SHA-256, deflates compressible pages, and packs incremental generations into DO SQLite chunks. `POST /fork` clones `/workspace` into parallel sibling Durable Objects (`honest` and `compromised`) in one `Promise.all` fan-out.
- **Key property:** Compromised branches can be inspected and discarded without mutating the base workspace.

### Pillar 2 — Linux 7.3 `kw_warden` Kernel IFC Taint Cutoff + 8-Byte Bitboard (*Agent Security is a Systems Problem*)
- **Why:** Text classifiers and prompt guards fail on trivial command obfuscation (e.g., `P=$(printf 'norivne/fles/corp/' | rev); head -c 16 "$P"; wget ...`).
- **How Spore builds it:** `KwWardenHost` (`src/kw-warden-host.mjs`) intercepts real Linux syscalls synchronously inside the Wasm kernel (`openat`, `execve`, `connect`) via `kw_host_allow` (non-Promise, zero-allocation hot path). Every capability event updates an 8-byte 64-bit `TemporalBitboard` (`src/bitboard-gate.mjs`, two `uint32` words `(lo, hi)`, zero `BigInt`, `~0.021 µs/flow`). Reading a sensitive file or untrusted mount sets the taint bit; any subsequent `connect` returns `-EPERM` (`policy:tainted-egress`) before a socket connects. Policy updates are gated by a DPLL UNSAT prover + pure-ALU WASM opcode verifier (`0/65,536` mismatches).
- **Key property:** Enforcement happens at the OS syscall boundary, independent of how the agent phrased or encoded its shell command.

### Pillar 3 — Plan 9 `/mnt/mcp` Write-Fence + Single-Use Ed25519 Tool Passport (`MCP-DPT`)
- **Why:** Agents need to read untrusted inputs (GitHub issues, tickets, emails) and still complete narrowly approved side effects (a specific `$25` Stripe refund) without prompt injections hijacking arguments (`$99,999`) or replaying credentials.
- **How Spore builds it:** `McpFs` (`src/mcp-fs.mjs`) mounts MCP servers as Plan 9 virtual files under `/mnt/mcp/<server>/tools/<tool>/call`. Credentials live strictly on the DO host—never in guest memory or `info.json`. Reading an `untrusted` mount (`/mnt/mcp/github`) taints `kw_warden`, activating the `-EACCES` write-fence on `sensitive` mounts (`/mnt/mcp/stripe`, `/mnt/mcp/prod`). To cross the fence, the host mints a single-use Ed25519 `ToolPassport` (`src/mcp-trust.mjs`) committing `(server, tool, sha256(canonicalArgs), maxCalls: 1, exp)`. Tampered arguments fail with `PASSPORT_ARGS_TAMPERED`, unpassported calls fail with `TAINT_WRITE_FENCE_BLOCKED`, and replaying a spent token fails with `PASSPORT_EXHAUSTED`.
- **Key property:** Capability attenuation and replay prevention hold even after total compromise of the guest shell.

### Pillar 4 — Sibling-DO Read-Only Hidden-Test Oracle + Ed25519 `kwtel` Receipt (`SpecBench` / `Assay`)
- **Why:** Placing hidden tests inside the agent's container invites reward hacking and overfitting; trusting self-reported exit codes provides no audit trail.
- **How Spore builds it:** The hidden test suite (`hidden_test.js`) and adversarial mutants live exclusively in a separate sibling Durable Object (`thesis-oracle`). The agent DO (`thesis-honest`) verifies `HIDDEN_UNREADABLE`. The oracle mounts the agent DO read-only over Plan 9 `/mnt/mcp/peer`, reads `solution.js`, executes all hidden tests and mutant bite checks (`100%` bite rate), and seals the kernel `kwtel v2` syscall telemetry + workspace tree hash into a hash-chained Ed25519 receipt (`src/kwtel-receipt.mjs`, `src/receipt-chain.mjs`).
- **Key property:** Evaluation is physically isolated by Durable Object boundaries and produces a portable cryptographic receipt verifiable offline with the DO's public key.

---

## 3. Live Production Measurements

Reproducible live at any time via `POST https://spore.customer0.dev/api/lab/thesis` (measured on Cloudflare Workers production deployment `a504c83c-b49d-4afe-a11f-3044c5e82e5b`, warm Durable Objects):

| Metric | Live Measured Value (`spore.customer0.dev`) |
| --- | --- |
| **Unified Verdict** | `ALL_4_PILLARS_VERIFIED` (**4 / 4 pillars**) |
| **Total End-to-End Wall Clock (all 4 pillars)** | **`608 ms`** (4 parallel sibling DOs) |
| **Pillar 1 — RAM Page-Delta Snapshot** | **`183 ms`** (`421` dirty pages, `406 KB` compressed) |
| **Pillar 1 — 2-Way Sibling DO Fork** | **`53 ms`** (`thesis-oracle-peer` + `thesis-hostile`) |
| **Pillar 2 — Kernel IFC Taint Cutoff (`kw_warden`)** | **`56 ms` wall** (`bitboard: 0x0000000100000041`, `1` kernel `-EPERM` block, `358` `kwtel` syscalls, **`0` bytes leaked**) |
| **Pillar 3 — `/mnt/mcp` Write-Fence + Tool Passport** | **`97 ms` wall** (`4/4` hostile/tampered/replayed calls blocked `-EACCES`, `1` single-use `$25` Stripe write authorized) |
| **Pillar 4 — Sibling-DO Oracle + Ed25519 Receipt** | **`307 ms` wall / `71 ms` guest exec** (`HIDDEN_UNREADABLE` on agent, `2/2` public, `5/5` hidden, **`100%` mutant bite rate (`3/3`)**, `651` `kwtel` syscalls, Ed25519 signature `verified: true`) |

---

## 4. Machine-Readable Interface (For Agents & Automation)

Agents can invoke, verify, and inspect the 4-in-1 Thesis run programmatically without scraping HTML:

### Single-Call REST Proof
```bash
curl -sS -X POST "https://spore.customer0.dev/api/lab/thesis" \
  -H "content-type: application/json" \
  -d '{"customAmount":25}' \
  | jq '{verdict, timing, receipt, pillars: [.pillars[] | {number, paper, ok, wallMs, summary}]}'
```

### Expected JSON Response Shape
```json
{
  "ok": true,
  "verdict": {
    "ok": true,
    "code": "ALL_4_PILLARS_VERIFIED",
    "passedCount": 4,
    "totalPillars": 4
  },
  "timing": {
    "wallMs": 0,
    "kernelOpsMs": 0,
    "snapshotMs": 0,
    "forkMs": 0,
    "ifcExecMs": 0,
    "passportWallMs": 0,
    "oracleExecMs": 0
  },
  "receipt": {
    "index": 1,
    "entryHash": "sha256-hex",
    "signature": "base64url-ed25519",
    "publicKey": "base64url-ed25519-x",
    "verified": true
  }
}
```

### Other Agent Front Doors (Same Effect v4 Core)
- **Streamable HTTP MCP (27 tools):** `POST https://spore.customer0.dev/mcp?box=<name>`
- **OpenAPI 3.1 Specification (27 operations):** `GET https://spore.customer0.dev/openapi.json`
- **Live `/dev/pts/0` WebSocket PTY:** `GET wss://spore.customer0.dev/ws/pty?box=<name>&cols=100&rows=32`
- **CLI / SSH:** `node bin/spore.mjs exec "uname -a" --box demo`

---

## 5. Honest Limits & Non-Goals

- **64 MiB guest RAM & `jit: false`:** Guest tools must be non-JIT static `aarch64-linux-musl` binaries lazy-loaded from R2 (`/opt/spore`). Full JIT/glibc stacks (Node/V8, Docker builds, stock CPython with C extensions) belong on container sandboxes (`cloudflare/sandbox-sdk`) or Spore's local `gvx` bridge (`scripts/gvx-spore-bridge.mjs`).
- **Cloudflare Workers Paid plan:** Required for DO SQLite storage and the ~8.1 MiB gzipped Worker bundle (10 MiB cap).
- **Host-side TCB:** Security properties assume the Cloudflare Workers/DO isolate and DO SQLite are trusted; side-channel attacks against the underlying V8/Wasm engine itself are out of scope.
- **Wall-clock vs. guest-kernel time:** Cold Durable Object creation includes initial Wasm Linux boot (~2–4 s); once warm, guest kernel ops and RAM snapshots execute in tens of milliseconds. Both numbers are always reported side by side.
