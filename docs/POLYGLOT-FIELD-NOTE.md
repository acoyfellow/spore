# Field Note: Polyglot Runtimes Inside a 64 MiB No-JIT Linux Durable Object

Spore boots Linux 7.3 (`aarch64` Wasm, `jit: false`, `64 MiB` RAM) inside a Cloudflare Durable Object. Because the Worker bundle is ~8.08 MiB gzipped (near the 10 MiB Workers Paid cap), extra language runtimes live outside the Worker in R2 (`SPORE_BINS` / GitHub Releases `spore-bins-v1`) and load lazily on first `open()` via Plan 9 9p at `/opt/spore`.

## Live Local Benchmarks (`aarch64-linux-musl`, `jit: false`, `<=64 MiB` RAM)

| Language | Runtime | Source | Binary Size | Warm `execMs` | `kwtel` Syscalls | Unique Syscalls | Page Faults |
|---|---|---|---:|---:|---:|---:|---:|
| BusyBox sh | ash (builtin) | rootfs | 1.06 MB | 1 ms | 202 | 37 | 58 |
| Static Rust | aarch64-linux-musl | R2 lazy | 355 KB | 3 ms | 229 | 39 | 73 |
| Lua 5.4 | lua 5.4.7 musl | R2 lazy | 283 KB | 4 ms | 230 | 37 | 78 |
| Static Go | linux/arm64 CGO=0 | R2 lazy | 1.50 MB | 4 ms | 432 | 43 | 223 |
| SQLite 3 | sqlite3 3.54.1 | `/opt/bin` | 1.29 MB | 5 ms | 255 | 39 | 114 |
| MicroPython | MicroPython 1.24 | R2 lazy | 578 KB | 6 ms | 228 | 38 | 80 |
| JavaScript | QuickJS (qjs) | `/opt/bin` | 2.43 MB | 12 ms | 239 | 46 | 332 |
| C (TinyCC) | tcc + musl sysroot | R2 lazy | 450 KB | 28 ms (compile+run) | 1,338 | 42 | 317 |
| Janet | janet 1.37.1 musl | R2 lazy | 789 KB | 31 ms | 313 | 41 | 616 |

## Cross-Language POSIX Pipe Proof

A single Unix pipeline inside one 64 MiB DO chained **7 runtimes** (`micropython → lua → qjs → hello-rs → hello-go → awk → sqlite3`) in **493 ms** (`1,252` syscalls, `11` `execve`s):

- `micropython` emitted `alpha:10`, `beta:25`, `gamma:40`
- `lua` parsed and doubled values (`20`, `50`, `80`)
- `qjs` uppercased keys (`ALPHA`, `BETA`, `GAMMA`)
- `hello-rs` computed 64-bit FNV-1a digests (`7ad83ee09cb067ff`, `ad96781f5b1b4e34`, `39b883cf521b08aa`)
- `hello-go` measured framed payload lengths (`28`, `27`, `28`)
- `awk` + `sqlite3` committed and queried the structured table cleanly (`exitCode: 0`)

## Which Languages Unlock the Strongest Real Agent Use Cases

1. **QuickJS (`qjs`), MicroPython, SQLite3, and `sh` (Tier 1 — everyday agent default):**
   LLMs write valid JavaScript, Python, SQL, and POSIX shell on the first try far more reliably than exotic languages. QuickJS handles JSON, MCP payloads, and AST/text transforms without V8's JIT memory tax; MicroPython covers Pythonic data shaping in 578 KB without CPython's 40 MB stdlib; SQLite3 gives agents verifiable relational queries and diffable state at the end of a pipe.
2. **Lua 5.4, Janet, and TinyCC C (Tier 2 — embedded specialist leverage):**
   - **Lua 5.4 (283 KB)** is the smallest complete scripting VM for safe policy filters, programmable proxies, and user plugins.
   - **Janet (789 KB)** bundles a first-class PEG parser and macros in one static binary — dramatically more reliable than brittle regex chains when agents parse logs, protocols, or config grammars.
   - **TinyCC (`tcc`)** lets an agent compile and run native `aarch64` C on the box in milliseconds for syscall reproducers, memory/binary parsing, and tight compute loops.
3. **Static Rust & Static Go via R2 (Tier 3 — prebuilt agent toolbelt):**
   Do not try to run `rustc` or `go build` inside 64 MiB; compile once to `aarch64-linux-musl` / `CGO_ENABLED=0` and mount lazily via `/opt/spore`. **Rust** wins on footprint (`355 KB`), syscall minimalism (`226` syscalls, `73` faults), and zero GC pauses. **Go** unlocks battle-tested infra CLIs (`nats`, `opa`, custom network/storage probes) as long as `GOMAXPROCS=1` is set so the Go scheduler stays polite inside 64 MiB.
