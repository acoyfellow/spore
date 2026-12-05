# Spore Feature Queue (Single Source of Truth)

**Core USP:** Exploring the absolute limits of a single **Cloudflare Durable Object** as a programmable operating-system & kernel-layer primitive — not pigeonholed to Linux (`unkernel` Linux 7.3 is one guest personality alongside DO SQLite, Alarms, V8 Dynamic Worker Loaders, parallel DO swarms, WebSockets, and Plan 9 projections of every non-Container Cloudflare binding) — evolving into an open-source, decentralized GitHub competitor built in **pure Effect (`effect/ui`)**.

All items strictly obey:
- **Zero Containers:** Pure Cloudflare Durable Objects (`unkernel` Linux 7.3 `aarch64`, 64 MiB RAM, `jit: false`, static `aarch64-linux-musl`, plus `env.LOADER` V8 isolates & non-Container CF bindings).
- **Thin Control Plane + User-Account Ownership:** `spore.customer0.dev` is a thin web UI / router using the single shared `customer0.dev` OAuth client; user data and Cloudflare bindings belong in the OAuth user's own Cloudflare account via `spore-cell`.
- **No Source Comments:** Enforced by the global pre-commit hook.

## Tier 1 — BYO-Cloudflare User-Account `spore-cell`

- [x] **Q01 · `customer0.dev` OAuth Progressive Token Vault** — `CELL_BINDING_CATALOG`, `buildProgressiveScopeString`, and `CellRegistryStore` DO SQLite persistence in `src/cell/deployer.mjs` + `src/box-registry.mjs`, verified by `test/cell-deployer.test.mjs` and live `GET /api/cell/manifest` + `POST /api/cell/plan`.
- [x] **Q02 · `spore-cell` 1-Click OAuth Account Deployer (`/cell` + `/api/cell/*`)** — `src/cell/deployer.mjs`, `site/src/spores/stage-cell.ts`, `/cell` & `?lab=cell` UI with 13 zero-container binding toggles, live `wrangler.jsonc` preview, progressive OAuth scope link, and `POST /api/cell/deploy`, verified live at `https://spore.customer0.dev/cell`.
- [x] **Q03 · Thin Control-Plane Cell Routing** — `isValidCellUrl` + `proxyRequestToUserCell` in `src/cell/proxy.mjs` wired into `src/index.mjs` (`?cell=1` / `X-Spore-Use-Cell: 1`) forwarding `/api/files`, `/api/traces`, `/mcp` to the user's connected `spore-cell` Worker.

## Tier 2 — Remaining 7 Non-Container Cloudflare Bindings

- [x] **Q04 · Workflows (`?lab=workflows` + `POST /api/lab/workflows`)** — `src/spores/workflows.mjs` + `site/src/spores/stage-workflows.ts`: seed → 2 parallel DO forks → grade → persistent `WAITING_FOR_HUMAN_EVENT` approval gate, verified live on edge (`200 ok=true`).
- [x] **Q05 · Vectorize + Workers AI (`/mnt/mem` Semantic Memory FS, `?lab=memfs`)** — `src/spores/memfs.mjs` + `site/src/spores/stage-memfs.ts`: real Workers AI `@cf/baai/bge-small-en-v1.5` embeddings on edge + deterministic local fallback + `/workspace/mem/` Unix pipe search, verified live (`200 ok=true`).
- [x] **Q06 · Queues + DLQ Snapshot Replay (`?lab=queues`)** — `src/spores/queues.mjs` + `site/src/spores/stage-queues.ts`: routes poison job to DLQ stamped with RAM snapshot generation + 1-click snapshot restore & replay, verified live (`200 ok=true`).
- [x] **Q07 · Browser Rendering CDP + `/dev/fb0` Blit (`?lab=browserfs` v2)** — `src/spores/browser-fb.mjs` + `src/spores/browserfs.mjs`: optional `renderFb0` compiles & renders a wireframe browser window + `UNTRUSTED_WEB` taint banner onto `/dev/fb0`, verified by `test/queues-browser2.test.mjs`.
- [x] **Q08 · Pipelines + R2 Data Catalog Iceberg Taint Lake (`?lab=iceberg`)** — `src/spores/iceberg.mjs` + `site/src/spores/stage-iceberg.ts`: exports `BoxTracer` v2 traces to partitioned NDJSON in R2 (`lake/iceberg/dt=...`) + W3C PROV taint reachability query, verified live (`200 ok=true`).
- [x] **Q09 · Email Routing (`/var/mail` Mailbox Projection, `?lab=mailfs`)** — `src/spores/mailfs.mjs` + `site/src/spores/stage-mailfs.ts`: `/workspace/mail/inbox/msg-001.eml` Unix pipes + `UNTRUSTED_MAIL` taint + `kw_warden` outbound gate, verified live (`200 ok=true`).
- [x] **Q10 · AI Gateway + KV Artifact Cache (`?lab=aigw`)** — `src/spores/aigw.mjs` + `site/src/spores/stage-aigw.ts`: cold `tcc -static` ELF compile (`37,497 B`) vs content-addressed KV cache hit (`0 ms`, `12,900×`), verified live (`200 ok=true`).

## Tier 3 — 7 Bleeding-Edge GitHub Steals (Fable 5.2 Synthesis)

- [x] **Q11 · Deterministic Replay Exec (`wasmshim` steal)** — `src/spores/deterministic.mjs`: `TZ=UTC`, `LC_ALL=C`, `SOURCE_DATE_EPOCH`, `SPORE_DET_SEED` across two fresh DOs proving `replayMatch: true` (`digestA === digestB`), verified live (`200 ok=true`).
- [x] **Q12 · GroveFS Fork & Graft Content Ledger (`GroveFS` + `agentfs` steal)** — `src/spores/grovefs.mjs` + `site/src/spores/stage-grove.ts`: content-addressed blob dedupe, zero-copy branch fork, diff, and graft back to `main`, verified live (`200 ok=true`).
- [x] **Q13 · QuickJS-NG Language-Level State Snapshots (`quickjs-wasi` + `mcp-js` steal)** — `src/spores/qjs-snap.mjs`: serializes stateful QuickJS reducer continuation & resumes bit-identically in a fresh DO comparing bytes vs 64 MiB Linux RAM, verified live (`200 ok=true`).
- [x] **Q14 · ActPlane Multi-Label Kernel IFC Lattice (`ActPlane` steal)** — `src/ifc-lattice.mjs`: monotonic `CLEAN | UNTRUSTED_WEB | UNTRUSTED_MAIL | SECRET_ENV | PRIVILEGED_MCP` label lattice blocking `SECRET_ENV -> net_egress/email_out` and `UNTRUSTED_* -> mcp_write`, verified by `test/ifc-dual-apk.test.mjs`.
- [x] **Q15 · SMT/SAT + Datalog Dual Verification Gate (`aegis-proof` steal)** — `src/spores/dual-verify.mjs` + `site/src/spores/stage-ifc-verify.ts`: live `cadical-static-aarch64` (`UNSAT_PROVEN_SAFE` + leaky counterexample) + live `semguard` Datalog (`DATALOG_PROVEN_CLEAN`) with `llmInTrustPath: false`, verified live (`200 ok=true`).
- [x] **Q16 · In-Browser Offline Spore Mode (`/offline` + `?lab=offline`)** — `site/src/offline-opfs.ts` + `site/src/spores/stage-offline.ts`: browser Wasm/OPFS capability check, zero-latency offline shell (`ls`, `cat`, `echo`, `pwd`, `uname`, `wc`, `rm`, `help`), and 1-click Sync to cloud box, verified live at `https://spore.customer0.dev/offline`.
- [x] **Q17 · APK / On-Demand Static Package Path (`InkShell` steal)** — `src/spores/apk-path.mjs`: curated static `aarch64` R2/9P registry with live `sha256sum` & `--version` verification inside Linux 7.3 (`rg` verified live `200 ok=true`).

## Tier 4 — Polish & Completeness

- [x] **Q18 · Live `Traces` Tab Inside `/box/<name>` Drawer** — `site/src/box-drawer.ts`, `site/src/droplet.ts`, `site/src/main.ts`: live `BoxTracer` v2 stream, Loop Breaker Unfreeze button, and `git clone` URL pill inside the Workspace Drawer.
- [x] **Q19 · 100% `trace()` v2 Coverage (`/mcp`, `/snapshot`, `/fork`, `/semguard`) + Docs/README Sync** — `this.tracer.record(...)` wired across `/mcp`, `/snapshot/take`, `/snapshot/restore`, `/fork`, `/semguard` in `src/index.mjs`; `README.md` & `site/src/docs.ts` synced.
- [x] **Q20 · iOS PWA Height Hygiene & `@basic` Chat Scroll Contract** — `site/index.html` (`viewport-fit=cover, interactive-widget=resizes-content`), `site/src/pwa-viewport.ts` (`--spore-vvh` `visualViewport` sync), `site/src/app.css` (`.spore-console-shell`, safe-area insets, `overscroll-behavior: none`, `16px` mobile inputs), and upgraded `site/src/chat-scroll.ts` (`80px` pin threshold, instant wheel-up/touch release, `role="log" aria-live="polite"`).

## Tier 5 — Open-Source GitHub Competitor on Pure DOs & Pure Effect (`effect/ui`)

- [x] **Q21 · Native Git Smart HTTP Protocol (`git clone` / `git push` directly on Boxes)** — Pure-`workerd` Git Smart HTTP v1 (`src/git-smart-http.mjs`, `GET /git/:box.git/info/refs`, `POST /git/:box.git/git-upload-pack` with `side-band-64k`, `POST /git/:box.git/git-receive-pack`), verified with real `git clone https://spore.customer0.dev/git/lab-memfs.git`!
- [x] **Q22 · Public User Profiles (`/u/:handle` + `/api/profiles/:handle` + `PUT /api/profile`)** — `src/community.mjs` + `site/src/spores/stage-profile.ts`: DO SQLite profiles, handle collision protection, bio/website editor, public boxes with `git clone` & Star/Fork buttons, verified live at `https://spore.customer0.dev/u/jordan`.
- [x] **Q23 · Community Feed (`/explore` + `/api/feed` + `POST /api/boxes/:name/star`)** — `src/community.mjs` + `site/src/spores/stage-community.ts`: pure-Effect discovery stream with search, sort (`Trending`, `Newest`, `Most Forked`), star toggle, `git clone` copy chip, and 1-click **Fork into My Box**, verified live at `https://spore.customer0.dev/explore`.

## Tier 6 — `cf` CLI 1.0 (`cloudflare.config.ts`) & Box-to-Cloud Previews (0 Dupes, 0 Containers)

- [x] **Q24 · Upgrade `spore-cell` (`/cell`) to Typed `cf/config` (`cloudflare.config.ts`) + Next-Gen Bindings** — Emit real `import { bindings, defineConfig, exports } from "cf/config"` including `agentMemory`, `artifacts`, `analytics` SQL, `aiSearch`, `secretsStoreSecret`, and `dispatchNamespace`, with `npx cf deploy` flow.
- [x] **Q25 · Dogfood `cloudflare.config.ts` on `acoyfellow/spore`** — Add typed `cloudflare.config.ts` matching `cf@1.0.0-beta.20` (`exports.durableObject({ storage: "sqlite" })`, `bindings.r2`, `bindings.analyticsEngineDataset`, `bindings.ai`, `bindings.workerLoader`, `bindings.assets()`).
- [x] **Q26 · Plan 9 `/mnt/cf` Zero-Token Agent Control Plane (`?lab=cffs`)** — Project `cf cli search`, `cf schema`, and host-signed `cf deploy` / `cf previews deploy` into `/workspace/cf/*`, gated by `IfcLattice` + single-use Ed25519 Tool Passport with zero API tokens in guest.
- [x] **Q27 · Next-Gen `cf/config` Bindings & Direct Analytics SQL Hook** — Support `env.ANALYTICS_SQL` (`bindings.analytics()`) in `src/analytics.mjs` and showcase `agentMemory`, `artifacts`, `analytics`, and `dispatchNamespace` inside `?lab=cffs`.
- [x] **Q28 · Box-to-Cloud Live Preview (`GET /preview/:box` via `env.LOADER` + `cf previews deploy`)** — Run any box's `/workspace/worker.js` or `/workspace/index.html` live at `/preview/:box` inside a zero-egress Dynamic Worker Loader isolate AND export its `cloudflare.config.ts` + `npx cf previews deploy` button in `/box/<name>` Drawer & `/explore`.

## Tier 7 — Permanent Engineering Rigor (`@cloudflare/oxlint-config` + `mutant` + Mechanical Test Gates)

- [x] **Q29 · Install `@cloudflare/oxlint-config` (`oxlint` + `tsrs`) & Add `oxlint.config.ts` (`npm run lint`)** — Wired Cloudflare's shared Oxlint preset across `src/`, `site/src/`, and `test/`; `npm run lint` exits 0 with 0 errors and runs in `.github/workflows/ci.yml`.
- [x] **Q30 · Permanent Behavioral Test Contract (`AGENTS.md` + `.cache/subagent-runner.mjs`)** — Encoded the 3-part behavioral test contract (parse/execute generated outputs, adversarial fail-closed tests, algebraic/round-trip invariants) into `AGENTS.md` and wired automatic `AGENTS.md` injection + `inspectTestFileHygiene` rejection into `.cache/subagent-runner.mjs`.
- [x] **Q31 · Mechanical Test-Hygiene Gate (`scripts/check-test-hygiene.mjs` in `npm run semguard`)** — Cleaned all 58 test files (`Test hygiene clean`) and permanently wired `runTestHygieneAudit()` into `scripts/run-semguard.mjs`.
- [x] **Q32 · Baseline `mutant` Audit Across Wave 1–7 Decision Modules** — Ran `/Users/jcoeyman/.local/bin/mutant` across all 12 Wave 1–7 decision modules and recorded exact baseline survivors in `.cache/mutant/*.json`.
- [x] **Q33 · Structural `@cloudflare/config` Validator Replacing Brittle `.includes()` Tests** — Added `test/helpers/validate-cf-config.mjs` (real `@cloudflare/config@0.32.1` `InputConfigSchema.parse()`), fixed 7 real schema bugs in `cloudflare.config.ts` & `src/cell/deployer.mjs`, and rewrote `test/cell-deployer.test.mjs` & `test/box-preview.test.mjs`.
- [x] **Q34 · Kill `mutant` Survivors & Add Adversarial Boundary Tests** — Hardened tests and re-ran `mutant`: `aigw` 0% → 100%, `iceberg` 21.7% → 100%, `cffs` 37.5% → 100%, `queues` 77.8% → 100%, `ifc-lattice` 29.4% → 88.2%.
- [x] **Q35 · Wire `npm run lint` + `npm run semguard` into CI, Full Gate Pass & Live Deploy** — `npm run lint && npm run semguard && npm test (413/413) && npm run site:typecheck && npm run site:build && guardrail publish --exit-code && verify-doors.mjs` all exit 0; live on `https://spore.customer0.dev` (Version `402560cb-a9bd-4046-aa64-1feb34a71815`).
- [x] **Q36 · Absorb Rail Atomic Release Gate (`src/rail-gate.mjs` + `/live/:box` + `/api/boxes/:name/{releases,release,rollback}`)** — Core engine + SQLite/memory `RailReleaseStore` + 24/24 tests wired live; verified `POST /api/boxes/preview-live/release` → `GET /live/preview-live` via zero-egress `env.LOADER` (`x-spore-rail-release: 1`, `receiptHash`).

## Tier 8 — Real Browser (`env.BROWSER`), `/box/*` Subnav Redesign & Deep DO OS Primitives (0 Containers)

- [x] **Q37 · Thoughtful `/box/*` Subnav Redesign (N+ Tabs & 360px–1920px Screens)** — Scrollable tab rail with pinned `+` button outside scroll container, compact `<640px` mobile console picker, collapsed right chrome (`PRIVATE · Display · Preview ↗ · Controls`), and fixed `.spore-hscroll` vertical clipping.
- [x] **Q38 · Real Headless Chromium via Cloudflare Browser Rendering (`env.BROWSER`, 0 Containers)** — Bound `env.BROWSER` (`Browser Run`) in `wrangler.jsonc` & `cloudflare.config.ts`, built zero-dep CDP WebSocket engine (`src/browser-engine.mjs`, `POST /api/browser` & `/api/boxes/:name/browser`) with `IfcLattice` `UNTRUSTED_WEB` taint + `/workspace/browser/*` projection; verified live PNG screenshot of `https://example.com` (`Example Domain`, `920ms`, `zeroContainers: true`).
- [x] **Q40 · Hot-Swappable Plan 9 VFS Service Registry (`src/vfs-registry.mjs`)** — Live `mount`/`swap`/`rollback`/`unmount` for `memfs`, `mailfs`, `queues`, `browserfs`, `iceberg`, `ai` on a running DO (`GET/POST /api/vfs`, verified live `version: 2`, `rebooted: false`).
- [x] **Q41 · Unified `/mnt/ai` Hybrid Tiered Inference VFS (`src/ai-vfs.mjs`)** — Single Plan 9 interface routing sub-ms guardrails to in-DO CPU INT8/ternary scorer (`0ms`) and transparently offloading heavy prompts to `env.AI` while blocking external egress under `SECRET_ENV` taint (`POST /api/ai/vfs`).
- [x] **Q42 · Zero-Static-Buffer On-Demand Memory Arena & Idle Reclaimer (`src/mem-reclaimer.mjs`)** — Lazy allocation & idle reclamation for `/dev/fb0`, binary caches, and snapshot buffers inside the 64 MiB DO cap (`GET/POST /api/mem/reclaim`).
- [x] **Q43 · Razor-Thin 21ms Base Boot + On-Demand R2 Task Overlays (`src/r2-overlays.mjs`)** — Lazy on-demand R2 task overlays (`c-dev`, `polyglot`, `security`, `git`) via `GET/POST /api/overlays` (verified live `c-dev` fetching `460,655 B` from `env.SPORE_BINS` R2).
- [x] **Q44 · `mario`-Inspired Single-File Zero-Dep Serializable Bytecode VM + Gas-Metered Agent DSL (`src/spores/mario-vm.mjs` + `?lab=mariovm`)** — Single-file zero-dep C bytecode VM compiled live with `tcc -static` inside Linux 7.3 with deterministic gas limits (`OUT_OF_GAS`) and serializable `bcdump` freeze/resume continuations across DOs (verified live `freezeOk: true`, `gasTrapOk: true`).

## Tier 9 — Platform Upgrades (Prod Hot-Reload, Multi-Runtime + `xnu-edge` Bridge, `bitproof`, `triad` Rail, `imprint`, `capa`)

- [x] **Q45 · Prod Hot-Reload on Deploy (`CF_VERSION_METADATA` + `x-spore-version` + `/live/:box/__rail_events` live push + `site/src/hot-reload.ts`)** — Zero-polling version detection across `spore.customer0.dev` (in-place CSS swap + state-preserving reload that reattaches live DO PTY) and instant live reload on `/live/:box/*` Rail promotes/rollbacks.
- [x] **Q46 · Multi-Runtime Platform (`src/runtimes.mjs` + `/new` Runtime Picker + `xnu-edge` Darwin DO-Tethered Bridge)** — Support `linux-do`, `darwin-xnu` (browser Web Worker tethered via DO Hibernatable WS to `xnu.customer0.dev`), `v8-isolate`, and `mario-vm` across `/new`, `/api/runtimes`, and `/ws/tether/:box`.
- [x] **Q47 · `bitproof` Zero-Multiply Proof-Carrying Guardrail (`src/bitproof-model.mjs` wired into `src/ai-vfs.mjs`)** — `<8 KB` ternary `{-1,0,+1}` zero-multiply model with SHA-256 proof certificate, fail-closed tamper rejection, and sub-ms hot-swap on `/mnt/ai`.
- [x] **Q48 · `triad` + `lockfile-gate` + `teeth` Inside Rail Atomic Release Gate (`src/rail-triad.mjs` wired into `src/rail-gate.mjs`)** — Pre-promote Rail checks for bitproof/INT8 secret scan, lockfile registry allowlist, static syntax/teeth check, and candidate state-graph probe before flipping `/live/:box`.
- [x] **Q49 · `imprint` Commit Sealing on `/git/:box.git` (`src/imprint.mjs` + `/api/boxes/:name/imprint`)** — Seal workspace commits into deterministic content-addressed manifests and answer grounded queries citing only sealed `path:line` spans.
- [x] **Q50 · `capa` Proof-Carrying Zero-Key Plan 9 Mounts (`src/capa-fs.mjs` + `/api/capa`)** — Project Stripe/GitLab/Jira/GitHub capabilities at `/mnt/capa/*` with 0 guest keys, `IfcLattice` gating, and signed `{ result, evidence }` envelopes.

## Tier 10 — Wild Spikes & Labs (`/labs/<id>`, 0 Containers)

- [x] **Q51 · `/labs/xnu-edge` (`src/spores/xnu-lab.mjs` + `site/src/spores/stage-xnu.ts`)** — Two real kernels (Linux 7.3 DO + Darwin 25.6 XNU via `xnu.customer0.dev` DO tether) side-by-side with 0 containers.
- [x] **Q52 · `/labs/killjoy` (`src/spores/killjoy.mjs` + `site/src/spores/stage-killjoy.ts`)** — Crash-test DO workloads at every save point and prove byte-exact recovery via `hibernate-snapshot` + `mario` `bcdump`.
- [x] **Q53 · `/labs/heist-os` (`src/spores/heist-os.mjs` + `site/src/spores/stage-heist.ts`)** — Live prompt-injection & breakout CTF against `bitproof` + `IfcLattice` + `kw_warden` bitboards protecting `/secret/vault.txt`.
- [x] **Q54 · `/labs/cast-mario` (`src/spores/cast-mario.mjs` + `site/src/spores/stage-cast-mario.ts`)** — Compile plain-word decision rules once to `MVM1` Mario bytecode and execute 1,000 zero-LLM decisions at $0 cost.
- [x] **Q55 · `/labs/talkto` (`src/spores/talkto.mjs` + `site/src/spores/stage-talkto.ts`)** — Plan 9 `/mnt/board/#general` message board uniting parallel sibling Linux 7.3 DOs via file appends.
- [x] **Q56 · `/labs/train-do` (`src/spores/train-do.mjs` + `site/src/spores/stage-train-do.ts`)** — Train an 8 KB ternary micro-classifier inside a DO (0 GPUs), mint its `bitproof` certificate, and hot-swap live into `/mnt/ai`.

## Tier 11 & 12 — Three.js 3D DO Labs, Real End-to-End Wiring, Mutant Hardening & IA Polish

- [x] **Q57 · Real DO WebSocket Live Reload Push (`/live/:box/__rail_ws` + `POST /rail/broadcast`)** — Box DO `RailWsHub` actively broadcasts `{ type: "rail", releaseId }` to every open WebSocket tab upon `POST /api/boxes/:name/release` and `/rollback` with SSE fallback.
- [x] **Q58 · Auto-Seal `imprint` on `git push` (`git-receive-pack` → `.spore/imprint.json`)** — Persists deterministic commit seals inside box DO on `git push` and answers `/api/boxes/:name/imprint/ask` from the persisted seal.
- [x] **Q59 · Real `train-do` → `/api/ai/vfs` Hot-Swap & `/mnt/capa` VFS Mount** — `/api/ai/vfs` invokes the hot-swapped ternary handler from `WORKER_VFS_REGISTRY` (`activeModelSource: "train-do-hotswap"`) and mounts `/mnt/capa` in the VFS registry.
- [x] **Q60 · Cold-DO `/api/exec` 500 Fix, Clean `.gitignore`, and `mutant` Hardening (`>=85%`)** — Single transient VM-reset retry in `POST /exec`, `.guardrail/` ignored, and `>=85%` mutation kill rates verified on Tier 9 security modules.
- [x] **Q61 · Legible Tier 11 3D Labs (Floating Labels, HUD Callouts & Visible File Towers)** — Floating 3D sprite labels + top HUD overlays across `kernel3d`, `universes`, `splat`, `world3d`, and `swarm3d`.
- [x] **Q62 · Auto-Run 3D Labs, Prefilled Splat C Editor & Plain-English World 3D Timeline** — All 5 3D labs auto-run on open; `splat` starts with real C99 source; `world3d` shows a clear `TRAP -> RAM REWIND -> GOAL` play-by-play.
- [x] **Q63 · Clean Top Nav (`Explore · Labs · Docs`) & Honest `/cell` Beta Banner** — Removed unfinished `Cell` from primary top header and labeled `/cell` honestly as `Beta · Config Generator & Cell Registry`.
- [x] **Q64 · Clear `/explore` vs `/labs` Split & Featured Live Labs Strip** — Clarified `/explore` (Public Linux Boxes) vs `/labs` (Interactive DO Experiments) with an 8-card Featured Live Labs showcase up top.
