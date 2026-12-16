# Changelog

All notable changes to **spore** (`acoyfellow/spore`), grouped by date.

## 2026-12-15

[Demo guide and measured results](docs/DEMO-2026-12-15.md) · Eastern time

- `09c41ac` Triad: three Durable Objects verify a live C99 repair before switching banks. Crucible: nine experiments across Waves 1–3, Axis X receipts, and a narrow-screen Spin Blueprint fix. Seven cleared their gates; two did not.
- `01e3f3b`, `60ffefc`, `36a4898` Separate anonymous and public execution memory, isolate browser contexts, bind boot snapshots to the kernel, strengthen startup checks, and extend workerd coverage.
- `72dd0dc` Add the Veklet compiler and four-way comparison, sparse boot snapshots, binary caching, faster copies and batched guest execution.
- `0cee6d6` Serve Effect UI HTML before client hydration.
- `f670df5`, `36a4898` Add optional main-branch mirroring via GitHub workflow dispatch or signed webhook and update the sync workflow.

## 2026-12-10
- `0231763` fix(eject): prioritize GIT_ENGINE full-history clone before REST file import
- `887472c` feat(git-engine): wire optional persistent GIT_ENGINE service binding and Alchemy Domain Z3 model
- `2b22c7f` feat: GitHub ejection, live Vite HMR, @acoyfellow split, and 3-state branch merge
- `a454259` security: close kw_warden symlink/hardlink bypass, box-cap bypass, llmfs rate limits, honest boot/snapshot metrics, and workerd CI E2E

## 2026-12-09
- `f118c05` feat(p2): add split main-vs-fork diff, /mnt/chat UNTRUSTED_CHAT channel, and gpucanvas fleet view
- `da6868d` feat(p1): R2-streamed Engram bounded LRU in /mnt/ai + /spore/engram tcc client + fused security hot-path golden path
- `a9f8f15` fix(p0): honor box query parameter on POST /api/browser Plan 9 snapshot projection
- `a49a512` fix(p0): use QuickJS-ng qjs:std module specifier in generated mcpfs index.mjs
- `a152acb` feat(p0): browserfs v2 @eN refs + fidelity, codemode-over-mcpfs + compact MCP, distribution pack
- `55277dc` fix(libcf): chunk memfs batched SIMD128 search into <=16-query RPC calls matching spore-libcf /search limit
- `f212020` perf(libcf): single-buffer encodeInto tree-hash packing and 5-sample median edge benchmark
- `fdb89de` perf(libcf): benchmark imprint /tree-hash at 8000 files so real C++23 batch speedup rises above WAN RTT jitter
- `1c6bfdc` fix(libcf): separate Plan 9 /mnt/libcf write and read commands in gains probe for deterministic FUSE flush
- `9e41672` fix(libcf,polyglot): cache-immune /mnt/libcf/<op>.<seq>.json reads and automatic lab-polyglot real-file backfill
- `e2c52ff` feat(parity,polyglot,libcf): single canonical spore descriptions, Scout ENTITY_COPY_DRIFT rule, real lab-polyglot backend files, and race-free /mnt/libcf
- `2aac832` perf(libcf): batch single-RPC SIMD128 search, tree-hash, and page-delta workloads for proven edge speedups
- `b6c4a2a` fix(libcf): add FUSE flush + cache version on /mnt/libcf and external-clock head-to-head bench route
- `8ae2fa4` feat(libcf,federation,security): Plan 9 /mnt/libcf SIMD coprocessor, memfs/imprint/hibernate libcf kernels, anonymous box lockdown, and cross-cell branch-PR v1
- `5b7ae43` feat(polyglot): bind leostera/libcf C++23 Wasm SIMD128 Worker (env.LIBCF) for live head-to-head benchmark
- `05b401f` feat(ui): move Files|Preview to main nav, add repo H1, latest commit bar, and green New file CTA
- `ad07b4f` feat(ui,polyglot): file-first workbench, star & metadata rail, terminal resize, featured 6, and live DO polyglot graph
- `5dac91a` feat(git,ui): dogfood Cloudflare Artifacts for native Git history/branches + Workbench UX & avatar upload
- `78d8c72` fix(security): enforce RBAC on Git Smart HTTP routes and harden parseCookies against Cookie Chaos

## 2026-12-08
- `1791dc5` fix: remove empty parent-link bubble next to Private, fix private-box Scout 401s, enforce >=24px touch targets, and align /app/mcp UI with Spore design system
- `1dde59c` fix: break out of same-origin preview iframes and add target=_top on branch preview links to prevent nested 2x nav/footer
- `c0d81fa` fix: require explicit merged PR issue reference for likely-fixed triage verdict (zero false positives)
- `6f1c753` fix: eliminate triage false positives and surface real PR merge conflicts, behind-by counts, and failing CI checks
- `63dec6b` feat: nest CoW branches under parent repo Spore with Workbench Branches modal, 5-lane triage, and mobile PWA safe-area padding
- `053fccf` fix: hydrate saved profile handle in SSR boot payload and alias email-derived handle to owned profile
- `8daf735` feat: register CoW triage and forked branches into signed-in @handle account in BoxRegistryStore
- `81c6f8c` fix: pass file paths array to scanWorkspaceForSecrets in branch-swarm PR triage
- `cbb158c` feat: add 10K-scale copy-on-write branch swarm, GitHub PR/issue triage fan-out, and /triage control plane
- `e055635` feat: upgrade file/folder explorer UX with open/closed folder icons, indent guides, and canonical /app/ & /_/ app URLs
- `79d9fdc` feat: auto-inject /_scout/sensor.js on /app/:box/ HTML, add /api/scout-scan & /api/boxes/:box/scout with live reportUrl
- `0a34a6d` fix: avoid nested template quote escapes in kitchen-sink page.mjs and syntax-check inline script
- `ddfa6a6` fix: emit typed { js } and { json } module descriptors for .mjs and .json files in env.LOADER
- `32e0650` feat: add canonical /app/:box/ route and full-stack nested kitchen-sink spore (16 files across 7 folders)
- `0cc8712` fix: send { cmd } payload from live lab preview runner to POST /api/exec
- `33e07a8` fix: include .spore/github-origin.json when reading workspace for GitHub status and proof-gated sync
- `faf0c8b` fix: accept plain-object fileMaps in GitHub sync and backfill preview files for pre-seeded labs like lab-mailfs
- `6cd96a1` feat: add interactive live index.html previews for all example spores and private GitHub import/proof-gated sync
- `52de9b2` fix: support HEAD requests on /_scout/sensor.js service-binding proxy
- `4cc349c` feat: bind env.SCOUT Worker Service Binding and /_scout/sensor.js proxy for zero-redeploy Scout upgrades

## 2026-12-07
- `6f9fddb` fix: render /admin auth prompt on first paint when signed out off localhost to avoid 401 fetch and CLS
- `08e88cf` fix: eliminate 42px mobile overflow in box directory preview caught by Spore Scout browser-rendering
- `97bcd4a` fix: scope SporeScoutMount selectors to shell root and use /v1/devtools/browser CDP endpoint
- `19d3782` fix: attach SporeScoutMount to #shell-scout-modal element and update verify-doors count to 28
- `7fa177f` feat: upgrade /docs quickstart, fix all 83-route Scout bugs, and embed zero-inference Scout QA
- `e09fb28` Write heisenbug seed inside guest shell to avoid 9p page-cache staleness across worker reuse
- `977b059` Bound heisenbug roulette DO fan-out to 2 reusable workers to prevent Worker 1101
- `a8c7250` Fix broken spores (tcc sysroot, dir 404s, faultdisk 1101), move profile bio editor to modal, and redesign /cell
- `fa6f93a` Add zero-dep multi-language syntax highlighting, unified direct code editor, and Scout a11y/idle fixes
- `c06ba64` Fix Fork modal & DO scoping, file CRUD, resizable frames, UI tokens, and README
- `c8e247b` ui(polish): eliminate font-weight layout shift across all nav/tabs and remove imprint tab from settings modal
- `09c4fb1` ui(nav): unify top nav across home and subpages with [+] button and move theme toggle to /account
- `b657605` feat(ia): unify 7-page Spore architecture, live DO WebSocket events, center settings modal, account & private cells
- `43e8a57` chore: remove accidental /pi routes & deps, simplify footer

## 2026-12-06
- `7a54e00` feat: promote resizable Spore shell, canonical /:owner/:name routes, logged-out/in home, auto-seeded lab files, and native pi-tui
- `ed8aad7` fix(ui): key profile loading vs loaded grid to eliminate remaining horizontal CLS on /u/:handle
- `a002e3f` fix(ui): eliminate initial-load CLS on /explore, /u/:handle and /demo caught by scout
- `8aaa08f` feat: lock golden user paths with specs, drift lock, ADRs, guards & GitHub-style explore/profile/repo UX
- `ae155eb` fix(demo): run hidden oracle without breaking nested parens in candidate JS
- `d60ed0d` feat(demo): add POST /api/verified-run and executive GET /demo front door
- `ed500f6` refactor(ui): DRY appShell across docs/app and GitHub-style /u/:handle profile
- `9bd4180` feat(ui): unite Explore and Labs under one feed and @spore profile
- `77fd7e1` feat(admin): add read-only /admin usage and telemetry panel
- `ea6df14` fix(splat): render live tcc-compiled PLY positions and colors instead of fallback torus
- `a6cc6a4` docs: add 3-column sidebar layout and polish 3D lab interactions
- `9795b6d` fix: remount Three.js scenes & PTYs on live updates and animate world3d + swarm3d
- `ec90704` feat: fix scroll-to-top on route change and redesign Marionette labs as visual builder stories
- `547d44a` fix: unify lab URLs onto /labs/:id and 301 redirect legacy /labs?lab=:id

## 2026-12-05
- `0e632ae` feat: add Circuit Box 5th runtime, SAT policy circuit + sitesOf mutant court, and first-divergence oracle
- `38d3bff` Update Spore home hero copy and metadata to reflect full zero-container edge computer platform
- `14d90cc` Unified Spore design system with Google Sans Flex + Code across /brand, /explore, /labs, /repo, /box, and /docs
- `544e6ed` feat: web git repo browser (/repo/:box), DO-persisted train-do hot-swap, Preview button centering & Tier 9 test hardening
- `df14533` feat(tier12): real Rail WS push, imprint DO seal, train-do hot-swap wiring, legible 3D labs & clean nav (Q57-Q64)
- `0c5dbc0` fix(test): use literal includes check for comment-free C in splat.test.mjs
- `bb182ad` feat(spore): Tier 11 — 5 Three.js 3D labs driven by real DO data (CDN three.js, <10MB gzip)
- `f844cdd` chore(lint): use String.raw in xnu-lab Darwin regex
- `e69f819` feat(spore): Tier 9-10 — prod hot-reload (CF_VERSION_METADATA + SSE), multi-runtime xnu-edge bridge, bitproof, triad Rail, imprint, capa & 6 live labs
- `f5c0297` fix(rail): persist full release rows including fileMap & liveId in box DO
- `c3d181e` fix(rail,doos): persist Rail releases per-request in DO excluding .spore metadata; show guardrail label in DO OS drawer
- `f9d4f07` fix(spore): resolve /explore & /u/:handle crashes, add Rail & DO OS drawer tabs, live env.BROWSER screenshot in browserfs lab, subnav polish & /labs/:id routing
- `b7bd581` docs(queue): mark Tier 7-8 (Q29-Q44) shipped and verified live
- `e9f34b9` feat(spore): env.BROWSER Chromium CDP, Rail release gate, /box subnav redesign, DO OS primitives, Mario VM, oxlint & mutant gates
- `096a846` test(preview): assert real cf/config worker entrypoint schema in buildPreviewCfConfig
- `67e5c87` feat(cf-cli): typed cf/config cloudflare.config.ts, Plan 9 /mnt/cf lab, and live env.LOADER box previews

## 2026-12-04
- `b9eca13` fix(labs): surface all 10 new DO binding and runtime labs at top of /labs catalog
- `509062f` feat: real git push packfile unpack into DO workspace + live @spore Explore showcase
- `8ab04d5` feat: ship Q01-Q23 spore-cell, non-container CF bindings, Fable steals, iOS PWA hygiene, Git Smart HTTP, profiles & explore feed
- `4e458e8` feat: universal BoxTracer v2 (Analytics Engine + 5 trace tools) and Plan 9 /mnt/v8 JIT sidecar via Dynamic Worker Loader (env.LOADER)
- `a8a2995` fix: drop redundant -lm under musl libc, read exitCode, and fan out parallel DO state in savetree
- `8d2eb3f` fix: use /opt/bin/tcc wrapper, PUT /files/<path>, and spore_fb.h sfb_* API across all 7 research spores
- `28f9279` feat: add 7 separated research spores (synth, kpatch, savetree, browserfs, oscilloscope, cam, proof /p/<hash>) and /docs/gvx route
- `5a23603` feat: bind Workers AI, inline /dev/fb0 Display tab in /box, collaborator sharing, progressive OAuth scopes, outbound net log, analytics summary, and gvx docs
- `11eb567` feat: SSR auth hydration, self-evolving /dev/fb0 OS lab, multi-console box drawer + URL allowlist CRUD, responsive nav, Analytics Engine, and brand OG/video
- `d0bd91f` feat(auth): consume shared customer0.dev OAuth broker and .customer0.dev SSO session
- `dda2ead` feat(auth): Cloudflare OAuth 2.0 + PKCE and server-side box RBAC
- `631dd9a` feat: add unified 4-in-1 Spore Thesis lab (?lab=thesis, POST /api/lab/thesis) and PAPER.md
- `f4baa07` perf: fan out polyglot benchmark across 11 parallel DOs to eliminate 10s+ stalls and 64MiB crowding
- `8945cca` fix: warm reusable DO + parallel R2 bin pre-warm for /api/lab/polyglot and auto-retry with clear errors on Load failed
- `cd3f133` docs: update README.md to reflect live /ws/pty, 24 labs, 27 tools, bitboard gate, spored, auth, and current limits
- `ee002a8` fix: eliminate border layout shift on /new and Wave 3 cards using inset ring
- `bd9b0ed` feat: add Browse Labs CTA to home empty state and Latest filter/sort on /labs

## 2026-12-03
- `390c1bc` fix: reset snapshotStore cleanly before recording a fresh timetravel session
- `fa80412` fix: use WorkspaceStore exportBundle/importBundle/putFile and flushGuestFsCache in Wave 3 labs
- `eca5589` feat: Wave 3 Live PTY Labs (timetravel asciinema, hibernating TUI/vi, multiplayer shared PTY + fork, self-rewriting skin + auto-rewind)
- `712597e` fix: send structured input frames over /ws/pty and clone workerd binary ArrayBuffers safely
- `d6ee164` fix: answer CSI 6n DSR cursor queries in cloudterm for interactive busybox ash PTY
- `3e9e40a` feat: live streaming Linux 7.3 PTY over WebSocket (/ws/pty) inside pure Durable Objects via kwtty
- `3a19d05` feat: adopt bitproof 8-byte temporal bitboard, DPLL UNSAT policy gate, and workerd-safe Uint8Array weight swaps
- `917a020` feat: responsive mobile terminal (adaptive 11px font + A-/A+ zoom, compact prompt, onResize COLUMNS, visualViewport dvh, touch keybar)
- `7ad72ee` fix: route root PWA icons and favicon.ico through env.ASSETS
- `4b860f8` feat: ship complete PWA base assets, multi-size favicon.ico, apple-touch-icon, maskable icons, updated OG card, and service worker
- `4d7379f` chore: ignore crates target directories
- `7f861c7` feat: add spored (1.0 MB Rust + rquickjs Workers & DurableObject micro-runtime inside Spore DO)
- `c680680` fix: wire mintPassport/verifyPassport, stabilize taint-pipe lab, and sync cloudterm dark mode via MutationObserver
- `66368f8` feat: complete Spore spikes 1-7 (AtomVM BEAM, /repo semguard, unified receipts, core passports, taint pipes, speculative branching, gvx bridge) + dark mode terminal colors
- `8a78012` fix: use release.txt instead of .flag in grounding lab check
- `1296ac6` feat: add Claim-Before-Act deterministic grounding gate (arXiv:2612.04357v1) across exec doors and /labs?lab=grounding
