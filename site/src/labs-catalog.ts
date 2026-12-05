import type { Html } from "effect/ui/html";
import type { ActiveLabId } from "./droplet";

export type LabCategoryId = "all" | "latest" | "pty" | "security" | "timetravel" | "plan9" | "runtimes";
export type LabSortId = "latest" | "featured" | "az" | "fast";

export interface LabCatalogEntry {
  readonly id: ActiveLabId;
  readonly title: string;
  readonly shortTitle: string;
  readonly category: Exclude<LabCategoryId, "all" | "latest">;
  readonly isLatest?: boolean;
  readonly badge: string;
  readonly summary: string;
  readonly tags: ReadonlyArray<string>;
  readonly typicalMs: number;
  readonly featuredRank: number;
  readonly endpoint: string;
}

export const LAB_PRIMITIVE_FILTERS: ReadonlyArray<string> = [
  "/dev/fb0",
  "/ws/pty",
  "kw_warden",
  "/mnt/mcp",
  "9p VFS",
  "RAM snapshot",
  "Ed25519",
  "tcc",
];

export const LAB_CATEGORIES: ReadonlyArray<{ readonly id: LabCategoryId; readonly label: string }> = [
  { id: "all", label: "All Labs" },
  { id: "latest", label: "Latest" },
  { id: "pty", label: "Live PTY" },
  { id: "security", label: "Security & Trust" },
  { id: "timetravel", label: "Time-Travel & Rewind" },
  { id: "plan9", label: "Plan 9 & Filesystems" },
  { id: "runtimes", label: "Compilers & Runtimes" },
];

export const LAB_CATALOG: ReadonlyArray<LabCatalogEntry> = [
  {
    id: "kernel3d",
    title: "Kernel 3D · kwtel Syscall Visualizer & kw_warden Shield",
    shortTitle: "Kernel 3D",
    category: "security",
    isLatest: true,
    badge: "Three.js + kwtel",
    summary: "Real kwtel syscalls stream from a live Linux 7.3 DO over SSE into Three.js while you type in /dev/pts/0; taint exfil snaps a red kw_warden shield shut on the process node.",
    tags: ["three.js", "kwtel", "kw_warden", "pty", "sse"],
    typicalMs: 280,
    featuredRank: 1,
    endpoint: "/api/lab/kernel3d",
  },
  {
    id: "universes",
    title: "Universes · tcc C Physics + Live RAM Snapshot Fork",
    shortTitle: "Universes 3D",
    category: "timetravel",
    isLatest: true,
    badge: "Three.js + RAM Fork",
    summary: "Compile a C 3D physics sim with tcc inside DO A, fork a real RAM snapshot into sibling DO B with altered gravity, and watch both universes diverge side by side.",
    tags: ["three.js", "tcc", "RAM snapshot", "fork"],
    typicalMs: 650,
    featuredRank: 2,
    endpoint: "/api/lab/universes",
  },
  {
    id: "splat",
    title: "Splat · Live C Editor + tcc Gaussian .ply Hot-Reload",
    shortTitle: "Gaussian Splat 3D",
    category: "runtimes",
    isLatest: true,
    badge: "Three.js + tcc PLY",
    summary: "Edit C99 in the browser, compile inside the Linux DO with tcc to write /workspace/scene.ply, and hot-reload the live Gaussian point cloud with exact compile ms & point count.",
    tags: ["three.js", "tcc", "ply", "splat", "hot-reload"],
    typicalMs: 420,
    featuredRank: 3,
    endpoint: "/api/lab/splat",
  },
  {
    id: "world3d",
    title: "World 3D · /mnt/mcp/world Agent With Real RAM Rewind",
    shortTitle: "World 3D Rewind",
    category: "timetravel",
    isLatest: true,
    badge: "Three.js + MCP Rewind",
    summary: "An authoritative 3D DO world at /mnt/mcp/world (look/move/raycast); a zero-LLM scripted agent hits a trap, triggers a real DO RAM rewind, and reroutes live.",
    tags: ["three.js", "mcp", "RAM snapshot", "rewind"],
    typicalMs: 360,
    featuredRank: 4,
    endpoint: "/api/lab/world3d",
  },
  {
    id: "swarm3d",
    title: "Swarm 3D · Walkable Live DO /workspace & Process Map",
    shortTitle: "Swarm 3D Map",
    category: "plan9",
    isLatest: true,
    badge: "Three.js + Live PTY",
    summary: "Walk a live 3D map of real /workspace files, processes, and sibling Durable Objects; click any node to open that exact box's /dev/pts/0 PTY.",
    tags: ["three.js", "swarm", "pty", "9p VFS"],
    typicalMs: 480,
    featuredRank: 5,
    endpoint: "/api/lab/swarm3d",
  },
  {
    id: "xnu-edge",
    title: "Two Real Kernels · Linux 7.3 DO + Darwin 25.6 XNU (xnu.customer0.dev)",
    shortTitle: "Linux + Darwin XNU",
    category: "runtimes",
    isLatest: true,
    badge: "Dual Kernel",
    summary: "Run real Linux 7.3 aarch64 in a Cloudflare Durable Object side-by-side with Apple Darwin 25.6 XNU Wasm + kwemu tethered via LiveViewDO — zero containers.",
    tags: ["unkernel", "xnu", "kwemu", "darwin", "9p VFS"],
    typicalMs: 450,
    featuredRank: 1,
    endpoint: "/api/lab/xnu-edge",
  },
  {
    id: "killjoy",
    title: "Killjoy · DO Crash-Test at Every Save Point",
    shortTitle: "Killjoy Crash-Test",
    category: "timetravel",
    isLatest: true,
    badge: "Crash Recovery",
    summary: "Kill a Durable Object workload + Mario VM continuation mid-flight and compare naive RAM data loss against byte-exact checkpoint recovery.",
    tags: ["RAM snapshot", "killjoy", "mariovm", "determinism"],
    typicalMs: 120,
    featuredRank: 2,
    endpoint: "/api/lab/killjoy",
  },
  {
    id: "heist-os",
    title: "Heist-OS · Prompt-Injection & Kernel Breakout CTF",
    shortTitle: "Heist-OS CTF",
    category: "security",
    isLatest: true,
    badge: "Red-Team CTF",
    summary: "Try to exfiltrate /secret/vault.txt past our <8 KB zero-multiply bitproof guardrail, IfcLattice taint fence, and kw_warden bitboard jail.",
    tags: ["kw_warden", "bitproof", "ifc", "ctf"],
    typicalMs: 30,
    featuredRank: 3,
    endpoint: "/api/lab/heist-os",
  },
  {
    id: "cast-mario",
    title: "Cast → Mario · Compile Rules Once, Run 1,000 $0 Decisions",
    shortTitle: "Cast → Mario",
    category: "runtimes",
    isLatest: true,
    badge: "$0 Compiler",
    summary: "Compile plain-word routing rules once into 56 B MVM1 bytecode and execute 1,000 gas-bounded decisions with 0 LLM calls and 100% oracle parity.",
    tags: ["mariovm", "cast", "zero-llm", "determinism"],
    typicalMs: 40,
    featuredRank: 4,
    endpoint: "/api/lab/cast-mario",
  },
  {
    id: "talkto",
    title: "TalkTo · Plan 9 /mnt/board/#general Multi-DO Swarm Bus",
    shortTitle: "TalkTo Swarm Bus",
    category: "plan9",
    isLatest: true,
    badge: "Swarm Board",
    summary: "Three sibling Linux 7.3 Durable Objects coordinate over plain Plan 9 file appends to /mnt/board/#general with commutative CRDT log merging.",
    tags: ["9p VFS", "swarm", "crdt", "talkto"],
    typicalMs: 35,
    featuredRank: 5,
    endpoint: "/api/lab/talkto",
  },
  {
    id: "train-do",
    title: "Train-DO · Train 8 KB Ternary Model In-DO (0 GPUs) & Hot-Swap",
    shortTitle: "Train-DO Ternary",
    category: "runtimes",
    isLatest: true,
    badge: "0-GPU Train",
    summary: "Train a perceptron inside a Durable Object, quantize weights to strict {-1, 0, +1}, mint a SHA-256 bitproof cert, and hot-swap /mnt/ai live with 0 reboots.",
    tags: ["bitproof", "ternary", "9p VFS", "train"],
    typicalMs: 55,
    featuredRank: 6,
    endpoint: "/api/lab/train-do",
  },
  {
    id: "mariovm",
    title: "Mario Zero-Dep Bytecode VM · Gas-Metered & Freezable DSL",
    shortTitle: "Mario Bytecode VM",
    category: "runtimes",
    isLatest: true,
    badge: "Bytecode VM",
    summary: "Compile a policy/plan mini-DSL into MVM1 bcdump bytecode, execute inside a single-file zero-dep C VM compiled live by tcc in Linux 7.3, freeze mid-YIELD to resume on a sibling DO, and trap infinite loops deterministically at exact gas limits.",
    tags: ["tcc", "Bytecode VM", "Gas Limit", "0 deps"],
    typicalMs: 380,
    featuredRank: 0,
    endpoint: "/api/lab/mariovm",
  },
  {
    id: "cffs",
    title: "Plan 9 /mnt/cf · Zero-Token cf CLI 1.0 + Next-Gen Bindings",
    shortTitle: "/mnt/cf CLI 1.0",
    category: "plan9",
    isLatest: true,
    badge: "cf CLI 1.0",
    summary: "Project cf cli search, cf schema, and host-signed cf previews deploy into /workspace/cf with 0 API tokens in guest, gated by IfcLattice + Tool Passport, plus agentMemory, artifacts, analytics SQL, and dispatchNamespace bindings.",
    tags: ["cf CLI 1.0", "9p VFS", "IfcLattice", "0 tokens"],
    typicalMs: 420,
    featuredRank: 0,
    endpoint: "/api/lab/cffs",
  },
  {
    id: "cell",
    title: "spore-cell · BYO Cloudflare Account",
    shortTitle: "spore-cell",
    category: "runtimes",
    isLatest: true,
    badge: "BYO Account",
    summary: "Boot the same programmable Durable Object cell inside your own Cloudflare account: pick any of 13 non-Container bindings, generate wrangler.jsonc, and connect thin control-plane routing.",
    tags: ["BYO account", "DO cell", "0 containers"],
    typicalMs: 1400,
    featuredRank: 0,
    endpoint: "/api/cell/manifest",
  },
  {
    id: "workflows",
    title: "Durable Workflows + Human Gate",
    shortTitle: "Workflows Human Gate",
    category: "timetravel",
    isLatest: true,
    badge: "Human Gate",
    summary: "Fan out 2 parallel sibling Durable Objects, grade their outputs, pause at a persistent waitForEvent human approval gate, and resume to merge the winner.",
    tags: ["Workflows", "Human Gate", "RAM snapshot"],
    typicalMs: 1600,
    featuredRank: 0,
    endpoint: "/api/lab/workflows",
  },
  {
    id: "memfs",
    title: "Vectorize /mnt/mem Semantic FS",
    shortTitle: "/mnt/mem",
    category: "plan9",
    isLatest: true,
    badge: "Vectorize + AI",
    summary: "Mount a semantic filesystem at /mnt/mem powered by real Workers AI @cf/baai/bge-small-en-v1.5 embeddings: write notes as files and search by meaning from Unix pipes.",
    tags: ["9p VFS", "Vectorize", "Workers AI"],
    typicalMs: 1200,
    featuredRank: 0,
    endpoint: "/api/lab/memfs",
  },
  {
    id: "queues",
    title: "Queues + DLQ Snapshot Replay",
    shortTitle: "Queues DLQ Replay",
    category: "timetravel",
    isLatest: true,
    badge: "DLQ Replay",
    summary: "Run jobs against a hibernated Durable Object, catch a poison crash into the Dead-Letter Queue stamped with the exact RAM snapshot generation, and restore & replay cleanly.",
    tags: ["Queues", "DLQ", "RAM snapshot"],
    typicalMs: 1900,
    featuredRank: 0,
    endpoint: "/api/lab/queues",
  },
  {
    id: "iceberg",
    title: "Pipelines + R2 Iceberg Taint Lake",
    shortTitle: "Iceberg Taint Lake",
    category: "security",
    isLatest: true,
    badge: "Iceberg Lake",
    summary: "Export BoxTracer v2 events into partitioned NDJSON in R2 and run W3C PROV taint reachability queries across boxes.",
    tags: ["R2", "Iceberg", "kw_warden", "taint"],
    typicalMs: 2400,
    featuredRank: 0,
    endpoint: "/api/lab/iceberg",
  },
  {
    id: "mailfs",
    title: "Email Routing /var/mail Projection",
    shortTitle: "/var/mail",
    category: "plan9",
    isLatest: true,
    badge: "Email Routing",
    summary: "Project inbound Email Routing deliveries into /workspace/mail/inbox as plain files, stamp UNTRUSTED_MAIL taint, and gate outbound send_email through kw_warden.",
    tags: ["9p VFS", "Email Routing", "kw_warden"],
    typicalMs: 1100,
    featuredRank: 0,
    endpoint: "/api/lab/mailfs",
  },
  {
    id: "aigw",
    title: "AI Gateway + KV ELF Artifact Cache",
    shortTitle: "AI Gateway Cache",
    category: "runtimes",
    isLatest: true,
    badge: "AI Gateway + KV",
    summary: "Benchmark a cold static aarch64 tcc ELF compile against a 0ms content-addressed KV artifact cache hit with AI Gateway cost-cap routing.",
    tags: ["AI Gateway", "Workers AI", "KV", "tcc"],
    typicalMs: 780,
    featuredRank: 0,
    endpoint: "/api/lab/aigw",
  },
  {
    id: "grove",
    title: "GroveFS + Deterministic Exec + QJS Snapshots",
    shortTitle: "GroveFS + Det + QJS",
    category: "plan9",
    isLatest: true,
    badge: "GroveFS",
    summary: "Zero-copy content-addressed branch fork/graft ledger, seeded deterministic replay across two fresh DOs, and tiny QuickJS continuation snapshots vs 64 MiB RAM.",
    tags: ["GroveFS", "QuickJS", "deterministic", "RAM snapshot"],
    typicalMs: 950,
    featuredRank: 0,
    endpoint: "/api/lab/grove",
  },
  {
    id: "ifcverify",
    title: "ActPlane IFC + Dual SAT/Datalog + APK",
    shortTitle: "IFC + SAT/Datalog + APK",
    category: "security",
    isLatest: true,
    badge: "SAT + Datalog",
    summary: "Multi-label ActPlane IFC lattice verified simultaneously by native aarch64 CaDiCaL SAT + semguard Datalog (zero LLM in trust path), plus SHA-256 verified static APK binaries.",
    tags: ["IFC", "cadical", "Datalog", "APK"],
    typicalMs: 2100,
    featuredRank: 0,
    endpoint: "/api/lab/dualverify",
  },
  {
    id: "offline",
    title: "Offline Browser Mode + OPFS Sync",
    shortTitle: "Offline OPFS",
    category: "runtimes",
    isLatest: true,
    badge: "OPFS Sync",
    summary: "Run a 0ms-latency browser-local POSIX shell persisted in OPFS even in airplane mode, then sync your local files straight into a live Durable Object box.",
    tags: ["OPFS", "offline", "sync"],
    typicalMs: 620,
    featuredRank: 0,
    endpoint: "/api/lab/offline",
  },
  {
    id: "traces",
    title: "Universal Box Traces (v2) & 5 Behavioral Tools",
    shortTitle: "Trace Engine + 5 Tools",
    category: "security",
    isLatest: true,
    badge: "Analytics Engine",
    summary: "Every /exec, file write, net flow, and warden deny emits a 0-PII Schema v2 trace to spore_events — powering Hot-Sequence tcc Compilation, Loop Circuit Breaking, Taint Heatmaps, Fork Flamegraphs, and 3-DO AgentDescent Skill Gradients.",
    tags: ["Analytics Engine", "tcc", "kw_warden", "DO Swarm"],
    typicalMs: 520,
    featuredRank: 0,
    endpoint: "/api/lab/traces",
  },
  {
    id: "v8sidecar",
    title: "Plan 9 /mnt/v8 JIT Sidecar (Dynamic Worker Loader)",
    shortTitle: "/mnt/v8 JIT Sidecar",
    category: "runtimes",
    isLatest: true,
    badge: "Worker Loader",
    summary: "Offload CPU-heavy JS from the 64 MiB jit:false Linux guest into an ephemeral Cloudflare Dynamic Worker Loader isolate (env.LOADER, globalOutbound: null), benchmarked live against guest QuickJS with 0 containers and 0 extra scopes.",
    tags: ["env.LOADER", "V8 JIT", "0 containers", "9p VFS"],
    typicalMs: 260,
    featuredRank: 0,
    endpoint: "/api/lab/v8sidecar",
  },
  {
    id: "synth",
    title: "Live-Coding C Audio Synth (tcc → WAV)",
    shortTitle: "C Audio Synth",
    category: "runtimes",
    isLatest: true,
    badge: "Audio DSP",
    summary: "Edit a single C DSP math equation (bytebeat, FM acid, ambient pad, chiptune), compile to native aarch64 ELF with tcc inside Linux 7.3, render 16-bit PCM WAV + waveform peaks, and listen live in the browser.",
    tags: ["tcc", "Audio DSP", "WAV", "0 containers"],
    typicalMs: 420,
    featuredRank: 1,
    endpoint: "/api/lab/synth",
  },
  {
    id: "kpatch",
    title: "Live Zero-Reboot Kernel Policy Patch",
    shortTitle: "Zero-Reboot kpatch",
    category: "security",
    isLatest: true,
    badge: "Zero-Reboot Patch",
    summary: "Watch an exploit read /workspace/.dev.vars under a permissive baseline, hot-patch kw_warden's in-memory syscall policy without rebooting Linux 7.3 (identical bootedAt), and prove the same exploit now returns -EPERM.",
    tags: ["kw_warden", "kwtel", "0 reboots", "Ed25519"],
    typicalMs: 280,
    featuredRank: 1,
    endpoint: "/api/lab/kpatch",
  },
  {
    id: "savetree",
    title: "Visual Save-State Tree & Parallel DO Fork",
    shortTitle: "Save-State Tree",
    category: "timetravel",
    isLatest: true,
    badge: "Branching Fork",
    summary: "Seed a C cellular automaton inside one root Durable Object, snapshot state, fork 3 real parallel sibling DOs (Pulsar, Chaos, Crystal), and compare all 4 diverged universes side by side.",
    tags: ["RAM Snapshot", "DO Swarm", "tcc", "Fork"],
    typicalMs: 650,
    featuredRank: 1,
    endpoint: "/api/lab/savetree",
  },
  {
    id: "browserfs",
    title: "Plan 9 /mnt/browser + Kernel Taint Fence",
    shortTitle: "/mnt/browser",
    category: "plan9",
    isLatest: true,
    badge: "Plan 9 Web",
    summary: "Mount any public HTTPS web page as plain Linux files (/title, /text, /links), pipe through Unix tools (cat, wc, head), and automatically set kw_warden's UNTRUSTED_WEB taint bit to fence privileged writes.",
    tags: ["9p VFS", "kw_warden", "Taint Fence", "HTTP"],
    typicalMs: 390,
    featuredRank: 1,
    endpoint: "/api/lab/browserfs",
  },
  {
    id: "oscilloscope",
    title: "Live Kernel Oscilloscope (/dev/fb0)",
    shortTitle: "Kernel Oscilloscope",
    category: "security",
    isLatest: true,
    badge: "Kernel Scope",
    summary: "Visualize live Linux /proc/meminfo, SQLite WAL pages, and kw_warden's 8-byte TemporalBitboard directly as pixels on /dev/fb0 while injecting syscall storms, taint spikes, and FaultDisk power cuts.",
    tags: ["/dev/fb0", "kw_warden", "tcc", "FaultDisk"],
    typicalMs: 360,
    featuredRank: 1,
    endpoint: "/api/lab/oscilloscope",
  },
  {
    id: "cam",
    title: "Virtual /dev/video0 C Vision Shader",
    shortTitle: "Vision Shader",
    category: "runtimes",
    isLatest: true,
    badge: "Vision Shader",
    summary: "Compile native aarch64 C computer-vision kernels (Sobel edge detection, 1-bit Floyd-Steinberg dithering, night vision, ASCII matrix) with tcc and step live synthetic camera frames inside a pure DO.",
    tags: ["tcc", "Vision", "Sobel", "0 containers"],
    typicalMs: 340,
    featuredRank: 1,
    endpoint: "/api/lab/cam",
  },
  {
    id: "proof",
    title: "Verifiable Proof-of-Execution Links (/p/<hash>)",
    shortTitle: "Proof Links",
    category: "security",
    isLatest: true,
    badge: "Proof Link",
    summary: "Execute deterministic C, SQLite, or QuickJS jobs in a fresh DO, sign the SHA-256 input+output bundle into R2 under /p/<hash>, and spawn a second fresh DO to verify bit-for-bit reproducibility.",
    tags: ["R2", "Ed25519", "Reproducible", "DO Fork"],
    typicalMs: 410,
    featuredRank: 1,
    endpoint: "/api/lab/proof",
  },
  {
    id: "gui",
    title: "Self-Evolving Linux OS (/dev/fb0 + tcc)",
    shortTitle: "Self-Evolving /dev/fb0 OS",
    category: "runtimes",
    isLatest: true,
    badge: "Self-Evolving OS",
    summary: "Split-screen pure-DO OS inspired by bare-metal TinyCC harnesses: chat on the left to build, retheme, and hot-reload Space Invaders, Calculator, Paint, or custom C apps onto live /dev/fb0 + evdev on the right — with automatic rollback on bad compiles and 0 containers.",
    tags: ["/dev/fb0", "evdev", "tcc", "0 containers"],
    typicalMs: 320,
    featuredRank: 0,
    endpoint: "/api/lab/gui",
  },
  {
    id: "thesis",
    title: "Spore Thesis · 4-in-1 Agent Systems Run",
    shortTitle: "4-in-1 Spore Thesis",
    category: "security",
    isLatest: true,
    badge: "4-in-1 Thesis",
    summary: "Unifies all 4 arXiv pillars in one live Durable Object run: RAM snapshot + N-way fork (DeltaBox/SPROUT), Linux 7.3 kw_warden kernel IFC taint cutoff, Plan 9 /mnt/mcp write-fence + single-use Ed25519 Tool Passport, and sibling-DO hidden-test oracle + Ed25519 kwtel receipt.",
    tags: ["DeltaBox", "kw_warden", "MCP-DPT", "SpecBench", "PAPER.md"],
    typicalMs: 250,
    featuredRank: 0,
    endpoint: "/api/lab/thesis",
  },
  {
    id: "timetravel",
    title: "Forkable Asciinema",
    shortTitle: "Forkable Asciinema",
    category: "pty",
    isLatest: true,
    badge: "PTY Fork",
    summary: "Record a 3-step Linux session with RAM page-delta snapshots per step, scrub the replay, and click Take Over Here to fork a live /dev/pts/0 shell at that exact moment.",
    tags: ["/ws/pty", "RAM snapshot", "Time-Travel"],
    typicalMs: 260,
    featuredRank: 1,
    endpoint: "/api/lab/timetravel/record",
  },
  {
    id: "tui",
    title: "Hibernating BusyBox vi & ANSI TUI",
    shortTitle: "Hibernating TUI",
    category: "pty",
    isLatest: true,
    badge: "Hibernate",
    summary: "Run BusyBox vi or a live ANSI TUI on /dev/pts/0, snapshot VM RAM to DO SQLite and drop the PTY, then Wake & Resume right back into your live terminal.",
    tags: ["/ws/pty", "RAM snapshot", "vi"],
    typicalMs: 90,
    featuredRank: 2,
    endpoint: "/api/snapshot/save",
  },
  {
    id: "multiplayer",
    title: "Multiplayer Shared PTY + Fork My Universe",
    shortTitle: "Multiplayer PTY",
    category: "pty",
    isLatest: true,
    badge: "Shared PTY",
    summary: "Two side-by-side cloudterm terminals attached to the same live DO /dev/pts/0 PTY, plus a Fork My Universe button that clones Bob into his own private sibling DO.",
    tags: ["/ws/pty", "Multiplayer", "DO Fork"],
    typicalMs: 75,
    featuredRank: 3,
    endpoint: "/api/lab/wave3/fork",
  },
  {
    id: "skin",
    title: "Self-Rewriting Page + Auto-Rewind",
    shortTitle: "Self-Rewriting Page",
    category: "pty",
    isLatest: true,
    badge: "Auto-Rewind",
    summary: "Live HTML preview served directly by /workspace/skin.sh inside the DO alongside a PTY editor — rewrite the page live, or brick it to trigger automatic RAM rewind.",
    tags: ["/ws/pty", "RAM snapshot", "Auto-Rewind"],
    typicalMs: 120,
    featuredRank: 4,
    endpoint: "/api/lab/skin/render",
  },
  {
    id: "grounding",
    title: "Claim-Before-Act Grounding Gate",
    shortTitle: "Grounding Gate",
    category: "security",
    badge: "GPL · HTTP 409",
    summary: "Verify concrete agent state claims against live /workspace, exit codes, and stderr before exec—blocking autopilot hallucinations and exporting GPL DPO pairs.",
    tags: ["GPL", "arXiv:2612.04357", "kwtel", "Ed25519"],
    typicalMs: 220,
    featuredRank: 1,
    endpoint: "/api/lab/grounding",
  },
  {
    id: "semguard",
    title: "Datalog Commit Gate (semguard)",
    shortTitle: "semguard Gate",
    category: "security",
    badge: "Datalog · Auto-Rollback",
    summary: "Run whole-program semguard Datalog rules inside Linux 7.3 before committing edits—rolling back violations and disqualifying speculative tournament forks.",
    tags: ["semguard", "Datalog", "kw_warden", "kwtel"],
    typicalMs: 680,
    featuredRank: 2,
    endpoint: "/api/lab/semguard",
  },
  {
    id: "passport",
    title: "Tool Passports & Write Fences",
    shortTitle: "Tool Passports",
    category: "security",
    badge: "Ed25519 · -EACCES",
    summary: "Untrusted /mnt/mcp/github reads taint kw_warden; writes to /mnt/mcp/stripe are blocked by the VFS unless a scoped, signed passport is presented.",
    tags: ["kw_warden", "/mnt/mcp", "Ed25519", "kwtel"],
    typicalMs: 700,
    featuredRank: 2,
    endpoint: "/api/lab/passport",
  },
  {
    id: "assay",
    title: "Kernel-Level Assay & Rewind",
    shortTitle: "Assay & Rewind",
    category: "timetravel",
    badge: "DO A ↔ DO B",
    summary: "Freeze a warm Linux RAM + disk snapshot in DO A, rewind across 3 attempts, and let sibling DO B grade hidden tests + 100% mutant teeth over /mnt/mcp/peer.",
    tags: ["RAM snapshot", "/mnt/mcp", "teeth", "Ed25519"],
    typicalMs: 3500,
    featuredRank: 2,
    endpoint: "/api/lab/assay",
  },
  {
    id: "polyglot",
    title: "Polyglot Hello Worlds (9 Langs)",
    shortTitle: "Polyglot 9",
    category: "runtimes",
    badge: "9 Runtimes + Pipe",
    summary: "Run sh, C (tcc), MicroPython, QuickJS, SQLite, Lua, Janet, Rust, and Go inside one 64 MiB DO plus a live 7-stage cross-language POSIX pipe.",
    tags: ["R2 lazy bins", "tcc", "aarch64", "POSIX pipe"],
    typicalMs: 6500,
    featuredRank: 3,
    endpoint: "/api/lab/polyglot",
  },
  {
    id: "tcc",
    title: "tcc ARM64 3D C Raytracer",
    shortTitle: "tcc Raytracer",
    category: "runtimes",
    badge: "Native C · ~260ms",
    summary: "Edit C shader code in the browser, compile a static aarch64 binary with TinyCC inside the DO, and render a live 3D raytraced SVG.",
    tags: ["tcc", "musl", "aarch64", "SVG"],
    typicalMs: 300,
    featuredRank: 4,
    endpoint: "/api/lab/tcc-render",
  },
  {
    id: "detonate",
    title: "Detonation Chamber → Signed PDF",
    shortTitle: "Detonation PDF",
    category: "security",
    badge: "kw_warden · Typst",
    summary: "Detonate a secret-stealing payload under kw_warden (-EPERM), synthesize a minimal Rego policy, and compile a real Typst PDF receipt inside Linux.",
    tags: ["kw_warden", "Ed25519", "Rego", "typst"],
    typicalMs: 2800,
    featuredRank: 5,
    endpoint: "/api/lab/detonate",
  },
  {
    id: "redteamc",
    title: "Red-Team C Patching Arena",
    shortTitle: "Red-Team C",
    category: "security",
    badge: "4 Parallel Attackers",
    summary: "Compile a vulnerable C request handler with tcc, hammer it from 4 parallel attacker DOs, patch the buffer/auth bug, and flip RED to GREEN.",
    tags: ["tcc", "4 DOs", "C security"],
    typicalMs: 3200,
    featuredRank: 6,
    endpoint: "/api/lab/redteam-c",
  },
  {
    id: "cadical",
    title: "CaDiCaL 3.1 SAT Policy Prover",
    shortTitle: "CaDiCaL SAT",
    category: "security",
    badge: "SAT / UNSAT Proof",
    summary: "Encode firewall/egress rules as CNF and run CaDiCaL inside the DO to either find a concrete exfil counterexample (SAT) or prove safety (UNSAT).",
    tags: ["cadical", "formal proof", "CNF"],
    typicalMs: 900,
    featuredRank: 7,
    endpoint: "/api/lab/cadical",
  },
  {
    id: "fault",
    title: "SQLite Power-Failure Microscope",
    shortTitle: "Power-Failure",
    category: "plan9",
    badge: "/mnt/faultdisk 9p",
    summary: "Cut power mid-write on a custom 9p disk journal to compare SQLite journal_mode=OFF corruption against DELETE and WAL recovery.",
    tags: ["sqlite3", "9p VFS", "torn writes"],
    typicalMs: 2600,
    featuredRank: 8,
    endpoint: "/api/lab/faultdisk",
  },
  {
    id: "valkey",
    title: "Time-Travel Valkey TTL Warp",
    shortTitle: "Valkey Warp",
    category: "timetravel",
    badge: "RAM Snapshot + Clock",
    summary: "Boot real valkey-server, snapshot guest RAM with SHA-256 verification, restore, and warp the clock forward to watch short TTL keys expire.",
    tags: ["valkey", "RAM snapshot", "TTL"],
    typicalMs: 3400,
    featuredRank: 9,
    endpoint: "/api/lab/valkey-timetravel",
  },
  {
    id: "nats",
    title: "NATS v2.15 Hibernate-to-Zero",
    shortTitle: "NATS Hibernate",
    category: "timetravel",
    badge: "Pub/Sub + Snapshot",
    summary: "Publish messages through a real NATS broker inside Linux, hibernate the DO via RAM snapshot, wake cleanly, and replay the durable ledger.",
    tags: ["nats-server", "RAM snapshot", "ledger"],
    typicalMs: 5500,
    featuredRank: 10,
    endpoint: "/api/lab/nats",
  },
  {
    id: "swarmfs",
    title: "Plan 9 /mnt/swarm Cross-DO Diff",
    shortTitle: "/mnt/swarm",
    category: "plan9",
    badge: "Zero Sockets",
    summary: "Mount sibling Durable Objects as local directories under /mnt/swarm and run standard POSIX diff -u across machines with zero network code.",
    tags: ["9p VFS", "multi-DO", "POSIX diff"],
    typicalMs: 1700,
    featuredRank: 11,
    endpoint: "/api/lab/swarmfs",
  },
  {
    id: "llmfs",
    title: "Plan 9 /mnt/llm AI + Taint Cutoff",
    shortTitle: "/mnt/llm",
    category: "plan9",
    badge: "AI Over Unix Files",
    summary: "Prompt an LLM by writing to /mnt/llm/prompt, then read a secret file and watch kw_warden slam /mnt/llm shut with -EACCES automatically.",
    tags: ["9p VFS", "kw_warden", "Workers AI"],
    typicalMs: 1100,
    featuredRank: 12,
    endpoint: "/api/lab/llmfs",
  },
  {
    id: "xray",
    title: "kwtel v2 Syscall X-Ray",
    shortTitle: "Syscall X-Ray",
    category: "runtimes",
    badge: "Kernel Telemetry",
    summary: "Run any Linux command and inspect the exact kwtel v2 binary ring-buffer syscall histogram, exec tree, and file-open waterfall.",
    tags: ["kwtel v2", "syscalls", "trace"],
    typicalMs: 800,
    featuredRank: 13,
    endpoint: "/api/lab/xray",
  },
  {
    id: "heisen",
    title: "Heisenbug Roulette (8 Forks)",
    shortTitle: "Heisenbug",
    category: "timetravel",
    badge: "8 Parallel DOs",
    summary: "Fan a flaky script across 8 parallel DO forks, pinpoint the first syscall divergence, capture the failing seed, and deterministically replay it.",
    tags: ["8 DOs", "divergence", "seed replay"],
    typicalMs: 2400,
    featuredRank: 14,
    endpoint: "/api/lab/heisenbug",
  },
  {
    id: "split",
    title: "Split-Brain 3-Node Theater",
    shortTitle: "Split-Brain",
    category: "timetravel",
    badge: "3-DO Cluster",
    summary: "Initialize a 3-node DO cluster, trigger a network partition to create split-brain writes, resolve quorum, and rewind diverged state.",
    tags: ["3 DOs", "quorum", "rewind"],
    typicalMs: 1900,
    featuredRank: 15,
    endpoint: "/api/lab/split-brain",
  },
  {
    id: "regret",
    title: "Regret Button (Speculative MCP)",
    shortTitle: "Regret Button",
    category: "timetravel",
    badge: "Outbox Settlement",
    summary: "Fork an agent across parallel branches with /mnt/mcp in speculative mode—withholding external side effects until you settle the winning branch.",
    tags: ["/mnt/mcp", "speculative", "parallel"],
    typicalMs: 1700,
    featuredRank: 16,
    endpoint: "/api/lab/regret/fork",
  },
  {
    id: "crash",
    title: "MCP Crash-Test Dummy",
    shortTitle: "MCP Crash-Test",
    category: "security",
    badge: "6 Attack Classes",
    summary: "Fire 6 hostile prompt/argument/traversal fuzz classes at an MCP server inside a throwaway DO and grade secret leaks vs clean errors.",
    tags: ["MCP fuzzing", "security", "grading"],
    typicalMs: 2100,
    featuredRank: 17,
    endpoint: "/api/lab/crash-test",
  },
  {
    id: "shed",
    title: "Tool Shed (Shell → Live MCP)",
    shortTitle: "Tool Shed",
    category: "plan9",
    badge: "Dynamic MCP Tool",
    summary: "Write a shell script in /workspace/tools/, certify it under kernel telemetry, and immediately call it as a live MCP tool over Streamable HTTP.",
    tags: ["/mnt/mcp", "shell", "certification"],
    typicalMs: 1800,
    featuredRank: 18,
    endpoint: "/api/toolshed/publish",
  },
];

export function getLabEntry(id: ActiveLabId): LabCatalogEntry {
  return LAB_CATALOG.find((x) => x.id === id) || LAB_CATALOG[0];
}

export function getCategoryLabel(cat: LabCategoryId): string {
  return LAB_CATEGORIES.find((c) => c.id === cat)?.label || "Labs";
}

export function filterLabsCatalog(
  query: string,
  category: LabCategoryId,
  sort: LabSortId
): ReadonlyArray<LabCatalogEntry> {
  const q = query.trim().toLowerCase();
  const filtered = LAB_CATALOG.filter((item) => {
    if (category === "latest") {
      if (!item.isLatest) {return false;}
    } else if (category !== "all" && item.category !== category) {
      return false;
    }
    if (!q) {return true;}
    const haystack = `${item.title} ${item.summary} ${item.badge} ${item.tags.join(" ")} ${item.id} ${item.category}`.toLowerCase();
    return haystack.includes(q);
  });

  const sorted = [...filtered];
  if (sort === "az") {sorted.sort((a, b) => a.title.localeCompare(b.title));}
  else if (sort === "fast") {sorted.sort((a, b) => a.typicalMs - b.typicalMs);}
  else if (sort === "latest") {return sorted;}
  else {sorted.sort((a, b) => a.featuredRank - b.featuredRank);}
  return sorted;
}

export function renderLabsDirectory<M>(
  h: Html.H<M>,
  p: {
    readonly query: string;
    readonly category: LabCategoryId;
    readonly sort: LabSortId;
    readonly onQuery: (q: string) => M;
    readonly onSelectPrimitive: (prim: string) => M;
    readonly onCategory: (cat: LabCategoryId) => M;
    readonly onSort: (sort: LabSortId) => M;
    readonly onOpenLab: (id: ActiveLabId) => M;
    readonly onClearFilters: () => M;
  }
) {
  const visible = filterLabsCatalog(p.query, p.category, p.sort);
  const categoryCount = (cat: LabCategoryId): number =>
    cat === "all"
      ? LAB_CATALOG.length
      : cat === "latest"
        ? LAB_CATALOG.filter((x) => x.isLatest).length
        : LAB_CATALOG.filter((x) => x.category === cat).length;

  const hasFilters = p.query.trim().length > 0 || p.category !== "all";
  const primitiveCounts = LAB_PRIMITIVE_FILTERS.map((prim) => ({
    prim,
    count: filterLabsCatalog(prim, "all", "latest").length,
  })).filter((x) => x.count > 0);

  const featuredIds: ReadonlyArray<string> = ["kernel3d", "universes", "splat", "world3d", "swarm3d", "xnu-edge", "browserfs", "mariovm"];
  const featured = featuredIds
    .map((id) => LAB_CATALOG.find((x) => x.id === id))
    .filter((x): x is LabCatalogEntry => x !== undefined);
  const showFeatured = p.query.trim().length === 0 && p.category === "all" && featured.length > 0;

  const renderCard = (item: LabCatalogEntry) =>
    h.a
      .key(item.id)
      .attr("href", `/labs?lab=${item.id}`)
      .attr("data-lab-card", item.id)
      .class(
        "group border border-[#cdd7c9] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] hover:border-[#16a34a] dark:hover:border-[#84ff4e] p-4 flex flex-col justify-between gap-3 transition-colors"
      )
      .on(
        "click",
        () => p.onOpenLab(item.id),
        { preventDefault: true }
      )
      .children(
        h.div
          .class("flex flex-col gap-2")
          .children(
            h.div
              .class("flex items-center justify-between gap-2")
              .children(
                h.span
                  .class("text-[10px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]")
                  .children(getCategoryLabel(item.category)),
                h.span
                  .class("text-[10px] font-mono px-1.5 py-0.5 bg-[#16a34a]/10 dark:bg-[#84ff4e]/12 text-[#15803d] dark:text-[#84ff4e]")
                  .children(item.badge)
              ),
            h.h2
              .class("text-sm font-semibold tracking-tight group-hover:text-[#15803d] dark:group-hover:text-[#84ff4e] transition-colors")
              .children(item.title),
            h.p
              .class("text-xs text-[#4e6154] dark:text-[#8aa391] leading-relaxed")
              .children(item.summary)
          ),
        h.div
          .class("flex items-center justify-between gap-2 pt-2 border-t border-[#cdd7c9]/60 dark:border-[#1e3024]/70")
          .children(
            h.div
              .class("flex flex-wrap gap-1")
              .children(
                ...item.tags.slice(0, 3).map((tag) =>
                  h.span
                    .key(tag)
                    .class("text-[10px] font-mono px-1.5 py-0.5 bg-[#f5f7f3] dark:bg-[#070b08] text-[#4e6154] dark:text-[#8aa391]")
                    .children(tag)
                )
              ),
            h.span
              .class("text-[11px] font-mono font-semibold text-[#15803d] dark:text-[#84ff4e] shrink-0")
              .children("Open →")
          )
      )

  return h.div
    .class("flex flex-col gap-6")
    .children(
      h.div
        .class("flex flex-col gap-4 border-b border-[#cdd7c9] dark:border-[#1e3024] pb-5")
        .children(
          h.div
            .class("flex flex-col gap-1")
            .children(
              h.div.class("flex items-center gap-2.5").children(
                h.h1.class("text-xl font-semibold tracking-tight").children("Labs · Interactive DO Experiments"),
                h.span
                  .class(
                    "px-2 py-0.5 text-[11px] font-mono tabular-nums border border-[#cdd7c9] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] text-[#4e6154] dark:text-[#8aa391]"
                  )
                  .children(String(LAB_CATALOG.length))
              ),
              h.p
                .class("text-xs text-[#4e6154] dark:text-[#8aa391]")
                .children(
                  "Single-purpose playgrounds proving real Linux 7.3 Durable Object primitives (0 containers). Looking for user-created persistent boxes? Visit ",
                  h.a.attr("href", "/explore").class("underline text-[#15803d] dark:text-[#84ff4e]").children("/explore →")
                )
            ),
          h.div
            .class("flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5")
            .children(
              h.div
                .class(
                  "relative flex-1 min-w-0 flex items-center h-9 bg-white dark:bg-[#0b120d] border border-[#cdd7c9] dark:border-[#1e3024] focus-within:border-[#16a34a] dark:focus-within:border-[#84ff4e] transition-colors"
                )
                .children(
                  h.svg
                    .attrs({
                      viewBox: "0 0 24 24",
                      fill: "none",
                      stroke: "currentColor",
                      "stroke-width": "1.75",
                      "stroke-linecap": "round",
                      "stroke-linejoin": "round",
                      class: "w-3.5 h-3.5 ml-3 shrink-0 text-[#677b6e] dark:text-[#6f8978]",
                      "aria-hidden": "true",
                    })
                    .children(
                      h.circle.attrs({ cx: "11", cy: "11", r: "7" }),
                      h.path.attrs({ d: "m20 20-3.5-3.5" })
                    ),
                  h.input
                    .attr("type", "search")
                    .attr("data-labs-search", "1")
                    .attr("placeholder", "Search labs by name or primitive...")
                    .class(
                      "w-full h-full px-2.5 text-xs bg-transparent text-[#0e1711] dark:text-[#ecfdf2] placeholder:text-[#7a8f80] dark:placeholder:text-[#5d7766] focus:outline-none"
                    )
                    .prop("value", p.query)
                    .on("input", ({ value }) => p.onQuery(value)),
                  p.query.trim().length > 0
                    ? h.button
                        .attr("type", "button")
                        .attr("aria-label", "Clear search")
                        .class(
                          "px-2.5 h-full text-xs text-[#677b6e] hover:text-[#0e1711] dark:hover:text-[#ecfdf2] cursor-pointer shrink-0"
                        )
                        .on("click", p.onQuery(""))
                        .children("×")
                    : h.span.class("hidden").children("")
                ),
              h.div
                .class(
                  "inline-flex shrink-0 h-9 border border-[#cdd7c9] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] divide-x divide-[#dce3d8] dark:divide-[#1e3024]"
                )
                .children(
                  ...(
                    [
                      { id: "latest", label: "Latest" },
                      { id: "featured", label: "Featured" },
                      { id: "az", label: "A–Z" },
                      { id: "fast", label: "Fastest" },
                    ] as const
                  ).map((s) =>
                    h.button
                      .key(s.id)
                      .attr("type", "button")
                      .attr("data-labs-sort", s.id)
                      .class(
                        p.sort === s.id
                          ? "flex-1 sm:flex-none px-3 h-full text-[11px] font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] cursor-pointer whitespace-nowrap"
                          : "flex-1 sm:flex-none px-3 h-full text-[11px] text-[#4e6154] dark:text-[#8aa391] hover:text-[#0e1711] dark:hover:text-[#ecfdf2] cursor-pointer whitespace-nowrap"
                      )
                      .on("click", p.onSort(s.id))
                      .children(s.label)
                  )
                )
            )
        ),

      h.div
        .class("grid grid-cols-1 lg:grid-cols-[210px_minmax(0,1fr)] gap-6 items-start")
        .children(
          h.aside
            .class("flex flex-row lg:flex-col flex-wrap gap-1 lg:sticky lg:top-6")
            .children(
              h.div
                .class("hidden lg:block text-[10px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391] px-2.5 pb-1")
                .children("Categories"),
              ...LAB_CATEGORIES.map((cat) => {
                const active = p.category === cat.id;
                return h.button
                  .key(cat.id)
                  .attr("type", "button")
                  .attr("data-labs-cat", cat.id)
                  .class(
                    active
                      ? "flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs font-semibold bg-[#16a34a]/12 dark:bg-[#84ff4e]/15 text-[#15803d] dark:text-[#84ff4e] border border-[#16a34a]/40 dark:border-[#84ff4e]/40 cursor-pointer"
                      : "flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs text-[#4e6154] dark:text-[#8aa391] hover:text-[#0e1711] dark:hover:text-[#ecfdf2] border border-transparent hover:border-[#cdd7c9] dark:hover:border-[#1e3024] cursor-pointer"
                  )
                  .on("click", p.onCategory(cat.id))
                  .children(
                    h.span.children(cat.label),
                    h.span.class("text-[10px] font-mono opacity-75").children(String(categoryCount(cat.id)))
                  );
              }),
              h.div
                .class("w-full flex flex-col gap-1.5 pt-3 mt-1 lg:pt-4 lg:mt-2 border-t border-[#cdd7c9] dark:border-[#1e3024]")
                .children(
                  h.div
                    .class("text-[10px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391] px-1 lg:px-2.5")
                    .children("Primitives"),
                  h.div
                    .class("flex flex-wrap gap-1 px-0.5 lg:px-2")
                    .children(
                      ...primitiveCounts.map(({ prim, count }) => {
                        const active = p.query.trim().toLowerCase() === prim.toLowerCase();
                        return h.button
                          .key(prim)
                          .attr("type", "button")
                          .attr("data-labs-prim", prim)
                          .class(
                            active
                              ? "px-2 py-0.5 text-[10px] font-mono font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] cursor-pointer inline-flex items-center gap-1"
                              : "px-2 py-0.5 text-[10px] font-mono border border-[#cdd7c9] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] text-[#4e6154] dark:text-[#8aa391] hover:border-[#16a34a] dark:hover:border-[#84ff4e] cursor-pointer inline-flex items-center gap-1"
                          )
                          .on("click", p.onSelectPrimitive(active ? "" : prim))
                          .children(
                            h.span.children(prim),
                            h.span.class("opacity-65 tabular-nums").children(String(count))
                          );
                      })
                    )
                )
            ),

          h.div
            .class("flex flex-col gap-4")
            .children(
              h.div
                .class("flex items-center justify-between text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]")
                .children(
                  h.span.children(`Showing ${visible.length} of ${LAB_CATALOG.length} labs`),
                  hasFilters
                    ? h.button
                        .attr("type", "button")
                        .class("underline hover:text-[#15803d] dark:hover:text-[#84ff4e] cursor-pointer")
                        .on("click", p.onClearFilters())
                        .children("Clear filters")
                    : h.span.children("")
                ),

              visible.length === 0
                ? h.div
                    .class("p-8 border border-dashed border-[#cdd7c9] dark:border-[#1e3024] text-center flex flex-col items-center gap-2")
                    .children(
                      h.span.class("text-xs font-semibold").children("No labs match that filter."),
                      h.button
                        .attr("type", "button")
                        .class("px-3 py-1.5 text-xs border border-[#16a34a] dark:border-[#84ff4e] text-[#15803d] dark:text-[#84ff4e] cursor-pointer")
                        .on("click", p.onClearFilters())
                        .children("Reset catalog filters")
                    )
                : h.div.class("flex flex-col gap-6").children(
                    showFeatured
                      ? h.section.attr("data-featured-labs", "true").class("flex flex-col gap-3").children(
                          h.h2.class("text-sm font-semibold tracking-tight").children("Featured Live Labs"),
                          h.div.class("grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5").children(...featured.map(renderCard)),
                          h.div.class("flex items-center gap-3 pt-3 text-xs font-mono text-[#4e6154] dark:text-[#8aa391]").children(
                            h.span.children(`All Experiments (${visible.length})`),
                            h.span.class("flex-1 border-t border-[#cdd7c9] dark:border-[#1e3024]").children("")
                          )
                        )
                      : h.span.class("hidden").children(""),
                    h.div.class("grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5").children(...visible.map(renderCard))
                  )
            )
        )
    );
}

export function renderLabDetailChrome<M>(
  h: Html.H<M>,
  p: {
    readonly activeLab: ActiveLabId;
    readonly stageBody:
      | Html.Element<M, never, Html.EventsOf<"div">, HTMLDivElement, "div">
      | Html.Element<M, never, Html.EventsOf<"section">, HTMLElement, "section">;
    readonly onBackToCatalog: () => M;
    readonly onOpenCategory: (cat: LabCategoryId) => M;
    readonly onOpenLab: (id: ActiveLabId) => M;
  }
) {
  const entry = getLabEntry(p.activeLab);
  const idx = LAB_CATALOG.findIndex((x) => x.id === entry.id);
  const prev = LAB_CATALOG[(idx - 1 + LAB_CATALOG.length) % LAB_CATALOG.length];
  const next = LAB_CATALOG[(idx + 1) % LAB_CATALOG.length];
  const related = LAB_CATALOG.filter((x) => x.category === entry.category && x.id !== entry.id).slice(0, 3);

  return h.div
    .class("flex flex-col gap-6")
    .children(
      h.div
        .class("flex flex-wrap items-center justify-between gap-3 border-b border-[#cdd7c9] dark:border-[#1e3024] pb-3.5")
        .children(
          h.nav
            .class("flex flex-wrap items-center gap-1.5 text-xs font-mono")
            .children(
              h.a
                .attr("href", "/labs")
                .attr("data-labs-back", "1")
                .class("text-[#15803d] dark:text-[#84ff4e] hover:underline font-semibold")
                .on("click", () => p.onBackToCatalog(), { preventDefault: true })
                .children("← All Labs"),
              h.span.class("text-[#4e6154] dark:text-[#8aa391]").children("/"),
              h.button
                .attr("type", "button")
                .class("text-[#4e6154] dark:text-[#8aa391] hover:text-[#0e1711] dark:hover:text-[#ecfdf2] cursor-pointer")
                .on("click", p.onOpenCategory(entry.category))
                .children(getCategoryLabel(entry.category)),
              h.span.class("text-[#4e6154] dark:text-[#8aa391]").children("/"),
              h.span.class("font-semibold").children(entry.title)
            ),
          h.div
            .class("flex items-center gap-1.5 text-[11px] font-mono")
            .children(
              h.a
                .attr("href", `/labs?lab=${prev.id}`)
                .class("px-2 py-1 border border-[#cdd7c9] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] hover:border-[#16a34a] dark:hover:border-[#84ff4e]")
                .on("click", () => p.onOpenLab(prev.id), { preventDefault: true })
                .children(`← ${prev.shortTitle}`),
              h.a
                .attr("href", `/labs?lab=${next.id}`)
                .class("px-2 py-1 border border-[#cdd7c9] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] hover:border-[#16a34a] dark:hover:border-[#84ff4e]")
                .on("click", () => p.onOpenLab(next.id), { preventDefault: true })
                .children(`${next.shortTitle} →`)
            )
        ),

      p.stageBody,

      related.length > 0
        ? h.section
            .class("flex flex-col gap-3 pt-4 border-t border-[#cdd7c9] dark:border-[#1e3024]")
            .children(
              h.div
                .class("flex items-center justify-between")
                .children(
                  h.span
                    .class("text-xs font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]")
                    .children(`More in ${getCategoryLabel(entry.category)}`),
                  h.a
                    .attr("href", "/labs")
                    .class("text-xs font-mono text-[#15803d] dark:text-[#84ff4e] hover:underline")
                    .on("click", () => p.onBackToCatalog(), { preventDefault: true })
                    .children(`Browse all ${LAB_CATALOG.length} labs →`)
                ),
              h.div
                .class("grid grid-cols-1 md:grid-cols-3 gap-3")
                .children(
                  ...related.map((item) =>
                    h.a
                      .key(item.id)
                      .attr("href", `/labs?lab=${item.id}`)
                      .class(
                        "border border-[#cdd7c9] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] hover:border-[#16a34a] dark:hover:border-[#84ff4e] p-3.5 flex flex-col gap-1.5 transition-colors"
                      )
                      .on("click", () => p.onOpenLab(item.id), { preventDefault: true })
                      .children(
                        h.div
                          .class("flex items-center justify-between gap-2")
                          .children(
                            h.span.class("text-xs font-semibold").children(item.title),
                            h.span.class("text-[10px] font-mono text-[#15803d] dark:text-[#84ff4e]").children("Open →")
                          ),
                        h.p.class("text-[11px] text-[#4e6154] dark:text-[#8aa391] leading-relaxed").children(item.summary)
                      )
                  )
                )
            )
        : h.div.class("hidden")
    );
}
