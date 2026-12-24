import { Effect } from "effect";
import { Component, Mount } from "effect/ui";
import type { Html } from "effect/ui/html";
import languageLabSpecs from "../../shared/language-lab.json";

export type DocSlug =
  | "install"
  | "concepts"
  | "cell"
  | "mcp"
  | "api"
  | "git"
  | "bindings"
  | "storage"
  | "network"
  | "snapshots"
  | "swarms"
  | "languages"
  | "benchmarks"
  | "limits"
  | "gvx";

export interface DocPageMeta {
  readonly slug: DocSlug;
  readonly path: string;
  readonly label: string;
  readonly title: string;
  readonly summary: string;
}

export const DOC_PAGES: ReadonlyArray<DocPageMeta> = [
  {
    slug: "install",
    path: "/docs",
    label: "Quickstart",
    title: "Quickstart",
    summary: "Start a running Spore in 60 seconds, call it over HTTP, Git, or MCP, or deploy your own Private Cell to Cloudflare.",
  },
  {
    slug: "concepts",
    path: "/docs/concepts",
    label: "Concepts",
    title: "Core concepts",
    summary: "Every Spore term defined once: Spore, how you connect, Private Cell, snapshots, and kernel taint enforcement.",
  },
  {
    slug: "cell",
    path: "/docs/cell",
    label: "Self-host & Cell",
    title: "Self-host & Private Cell",
    summary: "Deploy a standalone Spore Worker in your own Cloudflare account with zero central hub required, plus offline browser mode.",
  },
  {
    slug: "mcp",
    path: "/docs/mcp",
    label: "MCP & Agents",
    title: "MCP & AI agents",
    summary: "Connect Claude Code, Cursor, or any MCP client to 27 sandbox tools, Plan 9 /mnt/mcp, and semguard Datalog gates.",
  },
  {
    slug: "api",
    path: "/docs/api",
    label: "HTTP, CLI & PTY",
    title: "HTTP API, OpenAPI & PTY",
    summary: "Control the same Durable Object over REST, OpenAPI 3.1, WebSocket PTY, or the CLI.",
  },
  {
    slug: "git",
    path: "/docs/git",
    label: "Git & Profiles",
    title: "Git Smart HTTP & public profiles",
    summary: "Clone and push directly to any running Spore over /:owner/:repo.git, browse files in the Workbench, and share at /:username.",
  },
  {
    slug: "bindings",
    path: "/docs/bindings",
    label: "Plan 9 Bindings",
    title: "Cloudflare bindings as Plan 9 files",
    summary: "Workflows, Vectorize, Queues, R2, Email, AI Gateway, KV, Browser Rendering, and Worker Loaders mounted as plain files.",
  },
  {
    slug: "storage",
    path: "/docs/storage",
    label: "Storage & R2",
    title: "SQLite, lazy 9p & writable R2",
    summary: "Durable /workspace in DO SQLite, lazy /opt/spore toolchains, zero-clone /repo mounts, and read/write /mnt/r2.",
  },
  {
    slug: "network",
    path: "/docs/network",
    label: "Networking",
    title: "Safe-by-default outbound networking",
    summary: "Deny-by-default host allowlists, host-side secret injection, automatic taint cutoff, and SQLite replay.",
  },
  {
    slug: "snapshots",
    path: "/docs/snapshots",
    label: "Snapshots & Rewind",
    title: "Snapshots, rewind & RAM deltas",
    summary: "Rewind /workspace to any prior step or checkpoint 4 KiB RAM page deltas with SHA-256 verification.",
  },
  {
    slug: "swarms",
    path: "/docs/swarms",
    label: "Swarms & Forks",
    title: "Parallel Durable Object swarms",
    summary: "Fork 1–8 isolated child Durable Objects in parallel, pinpoint first syscall divergence, and keep the cleanest run.",
  },
  {
    slug: "languages",
    path: "/docs/languages",
    label: "Languages",
    title: "Languages & polyglot runtimes",
    summary: "Every language and binary staged inside Linux 7.3 aarch64 right now, how to invoke it, and honest status for experimental runners.",
  },
  {
    slug: "benchmarks",
    path: "/docs/benchmarks",
    label: "Benchmarks",
    title: "Benchmarks & comparison",
    summary: "Live measured Spore Durable Object latency alongside honest, dated numbers for E2B, Modal, Daytona, Vercel Sandbox, Fly Sprites, Cloudflare Containers, and GitHub Codespaces.",
  },
  {
    slug: "limits",
    path: "/docs/limits",
    label: "Limits & Errors",
    title: "Limits, defaults & error codes",
    summary: "Exact memory ceilings, execution timeouts, bundle budgets, and how to handle every Spore error cleanly.",
  },
  {
    slug: "gvx",
    path: "/docs/gvx",
    label: "Local gvx & Analytics",
    title: "Local gvx bridge (HVF) & Analytics",
    summary: "Run multi-GB Linux workloads locally on Apple Silicon HVF with the same Spore contract and query Analytics Engine.",
  },
];

export const docPathFromSlug = (slug: DocSlug): string =>
  slug === "install" ? "/docs" : `/docs/${slug}`;

export const docSlugFromPath = (pathname: string): DocSlug | null => {
  const clean = pathname.replace(/\/+$/, "");
  if (clean === "/docs") {return "install";}
  if (!clean.startsWith("/docs/")) {return null;}
  const sub = clean.slice("/docs/".length);
  const found = DOC_PAGES.find((p) => p.slug === sub);
  return found ? found.slug : null;
};

const HTTPS_P = "https:" + String.fromCharCode(47, 47);
const HTTP_P = "http:" + String.fromCharCode(47, 47);

export const agentHandoffText = (origin: string) => `# Spore Sandbox — Agent Handoff

You have access to an isolated Linux 7.3 (aarch64 Wasm) Spore running in a Cloudflare Durable Object via MCP.

Docs Index: ${origin}/llms.txt
MCP Endpoint: ${origin}/mcp?box=agent-work
OpenAPI Spec: ${origin}/openapi.json

What you can run inside this Spore:
- Shell & Unix tools: sh, busybox, jq, qjs (QuickJS), sqlite3
- Languages & compilers (/opt/spore): micropython, tcc+musl (tcc -run + static C), esbuild, rg, semguard (Datalog)
- Data, Daemons & Solvers: mlr, valkey-server/cli (Redis), nats-server/nats, typst (PDF), cadical (SAT), opa
- Filesystems:
  - /workspace  -> durable DO SQLite (every write is a rewindable step)
  - /repo       -> lazy 9p mount of any public GitHub repo via mount_repo (0 clone)
  - /mnt/r2     -> optional persistent read/write R2 mount
  - /mnt/mcp    -> Plan 9 mcpfs mount (browse & call MCP servers as plain files, including /mnt/mcp/peer)
  - /mnt/net    -> Plan 9 dual-plane multiplayer transport (read/write UDP datagrams at /mnt/net/dgram & TCP streams at /mnt/net/stream)
  - /opt/spore  -> lazy R2 static binaries (call warm_bins to pre-warm eagerly)

Safety & isolation rules:
- Use ?box=<task-name> to keep each task in its own isolated Durable Object.
- Use exec with shadow=true to dry-run risky commands, or semguardGate=true to enforce .semguard/rules Datalog files and auto-rollback on violations.
- Outbound internet is denied by default. Call net_policy + net_fetch to access allowlisted HTTPS domains (host injects secrets; kw_warden cuts off network automatically on sensitive file taint).
- Use snapshot_save / snapshot_restore to checkpoint VM RAM to DO SQLite.
- Use swarm or race to fan out parallel child Durable Objects and compare results + syscall divergence.
- Use rewind(step) to undo mistakes cleanly.`;

const MCP_GROUPS = [
  {
    title: "Run & Workspace",
    tools: [
      ["exec", "cmd, cwd?, stdin?, shadow?, semguardGate?, timeoutMs?", "Run any shell command inside Linux 7.3; shadow=true dry-runs, semguardGate=true rolls back on Datalog violations"],
      ["eval_js", "code, input?, shadow?", "Execute inline JavaScript in QuickJS-NG"],
      ["read_file", "path", "Read a UTF-8 file from durable /workspace"],
      ["write_file", "path, content", "Write a UTF-8 file into /workspace (recorded in history)"],
      ["list_files", "(none)", "List all persisted files in /workspace"],
      ["history", "limit?", "List recent workspace steps with file diffs"],
      ["rewind", "step", "Roll /workspace back to an earlier step (0 clears)"],
      ["reset", "wipe?", "Reboot the Linux VM (wipe=true clears /workspace)"],
    ],
  },
  {
    title: "Repos, Storage & Toolchains",
    tools: [
      ["mount_repo", "repo, ref?", "Lazy-mount any public GitHub repo at /repo (0 bytes until read)"],
      ["repo_diff", "(none)", "Inspect copy-on-write edits against /repo"],
      ["list_spores", "(none)", "List all starter stacks and commands"],
      ["bins_status", "(none)", "Inspect /opt/spore lazy R2 binaries & fetch stats"],
      ["warm_bins", "bins[]?", "Pre-warm chosen /opt/spore binaries eagerly into cache"],
      ["r2_status", "(none)", "Inspect files & stats on the writable /mnt/r2 mount"],
      ["mcpfs_status", "(none)", "Inspect Plan 9 /mnt/mcp servers (including built-in /mnt/mcp/peer)"],
      ["mcpfs_mount", "name, url, headers?", "Mount any remote HTTPS MCP server at /mnt/mcp/<name> (tokens stay on host)"],
      ["mcpfs_mint_passport", "name, tool, ttlMs?", "Mint a one-shot Ed25519 passport for one fenced /mnt/mcp write"],
    ],
  },
  {
    title: "Safe Networking & Snapshots",
    tools: [
      ["net_policy", "enabled?, allow?, addAllow?, replayOnly?", "Inspect or configure this Spore's outbound domain allowlist"],
      ["net_fetch", "url, method?, body?, useReplay?", "Fetch an allowlisted https:// URL through the DO host proxy"],
      ["snapshot_save", "windowMiB?, full?", "Save compressed 4 KiB page-delta VM RAM checkpoint to DO SQLite"],
      ["snapshot_restore", "generation?", "Verify SHA-256 chunks and restore a saved VM RAM checkpoint"],
    ],
  },
  {
    title: "Swarms, Receipts & Guardrails",
    tools: [
      ["swarm", "workers[{id,cmd,role?}]", "Fan out 1–8 parallel child Durable Objects + first syscall divergence diff"],
      ["fork", "to, cmd?", "Clone this Spore into a new child Durable Object"],
      ["race", "candidates[], expectedStdout?", "Race competing candidates across forked DOs and grade by kernel trace"],
      ["receipts", "verify?", "Read or cryptographically verify Ed25519 hash-chained receipts"],
      ["semguard_check", "root?, timeoutMs?", "Run whole-program semguard Datalog checks inside Linux 7.3"],
      ["scout_check", "subpath?, preferBrowser?", "Run zero-inference deterministic frontend QA (runtime, layout overflow, WCAG 2.2 AA) on this Spore's live preview"],
      ["amber", "action, token?, decision?", "Drive durable Amber dq.wasm approval gates"],
    ],
  },
] as const;

const REST_ROUTES = [
  ["POST", "/api/exec?box=NAME", "Run shell command; returns stdout, stderr, exitCode, kernel trace, Ed25519 receipt"],
  ["POST", "/api/js?box=NAME", "Execute JavaScript in QuickJS-NG"],
  ["GET/PUT", "/api/files?box=NAME", "List, read (/api/files/path), or write durable /workspace files"],
  ["POST", "/api/repo/mount?box=NAME", "Lazy-mount public GitHub repo at /repo"],
  ["GET", "/api/repo/diff?box=NAME", "Copy-on-write diff against /repo"],
  ["GET/POST", "/api/net/policy?box=NAME", "Read or set outbound host allowlist + replay mode"],
  ["POST", "/api/net/fetch?box=NAME", "Fetch allowlisted https:// URL via host capability proxy"],
  ["POST", "/api/bins/warm?box=NAME", "Pre-warm /opt/spore binaries eagerly"],
  ["GET", "/api/r2/status?box=NAME", "List files & stats on writable /mnt/r2"],
  ["GET/POST", "/api/mcpfs/status & /mount", "Mount remote HTTPS MCP servers as Plan 9 files at /mnt/mcp/<name>"],
  ["POST", "/api/snapshot/save?box=NAME", "Save compressed partial page-delta checkpoint to DO SQLite"],
  ["POST", "/api/snapshot/restore?box=NAME", "Verify SHA-256 delta checkpoint integrity (and optionally rewind workspace files)"],
  ["POST", "/api/swarm?box=NAME", "Fan out 1–8 parallel child DOs with divergence diffing"],
  ["POST", "/api/fork?box=NAME&owner=OWNER", "Sign in to copy the workspace to a new private spore"],
  ["GET/POST", "/api/history & /api/rewind", "Inspect or roll back /workspace step snapshots"],
  ["GET", "/api/runtimes", "List all 5 zero-container runtimes (linux-do, darwin-xnu, v8-isolate, mario-vm, circuit-box)"],
  ["GET/POST", "/mnt/oracle/first-divergence", "Pinpoint first circuit or kwtel syscall divergence & verify replay grounding"],
  ["GET", "/ws/pty?box=NAME", "Live interactive PTY WebSocket for the Workbench terminal dock"],
  ["GET", "/ws/events?box=NAME", "Live Durable Object push events (files, history, preview updates)"],
  ["GET", "/ws/mp/:room?box=NAME", "Hibernatable WebSocket TCP stream + WebRTC SDP/ICE signalling for unreliable UDP DataChannels"],
  ["POST", "/api/mp/:room/dgram?box=NAME", "HTTP/3 non-HoL 14-byte binary/JSON datagram burst into DO room & Linux /mnt/net/dgram"],
  ["POST", "/api/mp/ice", "Cloudflare STUN / optional Realtime TURN ICE server configuration for WebRTC UDP"],
  ["POST", "/api/reset?box=NAME&wipe=1", "Reboot VM (and optionally wipe /workspace)"],
  ["POST", "/api/scout?box=NAME", "Run zero-inference deterministic frontend QA (Grade A-F, runtime, overflow, WCAG 2.2 AA) on the live preview"],
  ["GET", "/openapi.json", "Full machine-generated OpenAPI 3.1 schema"],
] as const;

export interface DocsProps<M> {
  readonly slug: DocSlug;
  readonly copiedKey: string | null;
  readonly onNavigateDoc: (slug: DocSlug) => M;
  readonly onCopyText: (key: string, text: string) => M;
  readonly onLaunchSpore: (id: string, cmd?: string) => M;
}

const DocsSearchMount = Mount.make("DocsSearchMount", { args: {} }, (node: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const input = node.querySelector<HTMLInputElement>("#docs-sidebar-search");
      if (!input) {return () => {};}
      const filterLinks = () => {
        const needle = input.value.trim().toLowerCase();
        const groups = node.querySelectorAll<HTMLElement>("[data-doc-group]");
        for (const group of groups) {
          let visibleCount = 0;
          const items = group.querySelectorAll<HTMLElement>("[data-doc-tab]");
          for (const item of items) {
            const haystack = (item.getAttribute("data-doc-search") || item.textContent || "").toLowerCase();
            const show = !needle || haystack.includes(needle);
            item.style.display = show ? "" : "none";
            if (show) {visibleCount += 1;}
          }
          group.style.display = visibleCount > 0 ? "" : "none";
        }
      };
      const onKey = (ev: KeyboardEvent) => {
        if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k") {
          const target = ev.target as HTMLElement | null;
          if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {return;}
          ev.preventDefault();
          input.focus();
          input.select();
        } else if (ev.key === "Escape" && document.activeElement === input) {
          input.value = "";
          filterLinks();
          input.blur();
        }
      };
      input.addEventListener("input", filterLinks);
      window.addEventListener("keydown", onKey);
      return () => {
        input.removeEventListener("input", filterLinks);
        window.removeEventListener("keydown", onKey);
      };
    }),
    (stop) => Effect.sync(stop)
  ).pipe(Effect.as(Component.noop))
);

const codeBlock = <M>(
  h: Html.H<M>,
  p: DocsProps<M>,
  opts: { readonly key: string; readonly label: string; readonly code: string }
) => {
  const isCopied = p.copiedKey === opts.key;
  return h.div
    .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] overflow-hidden")
    .children(
      h.div
        .class("flex items-center justify-between gap-4 px-4 py-2 border-b border-[var(--sp-hairline)] bg-[var(--sp-subtle)]/50 text-xs")
        .children(
          h.span.class("font-medium text-[var(--sp-text)]").children(opts.label),
          h.button
            .attr("type", "button")
            .attr("data-copy-doc", opts.key)
            .class(
              isCopied
                ? "sp-btn sp-btn-ghost sp-btn-xs min-h-6 text-[var(--sp-accent)]"
                : "sp-btn sp-btn-ghost sp-btn-xs min-h-6"
            )
            .on("click", p.onCopyText(opts.key, opts.code))
            .children(isCopied ? "Copied ✓" : "Copy")
        ),
      h.pre
        .class(
          "m-0 px-4 py-3.5 text-xs font-mono leading-relaxed text-[var(--sp-text)] whitespace-pre-wrap break-words overflow-x-auto bg-[var(--sp-surface)]"
        )
        .children(opts.code)
    );
};

const calloutBox = <M>(
  h: Html.H<M>,
  title: string,
  body: string,
  tone: "note" | "warn" = "note"
) =>
  h.div
    .class(
      tone === "warn"
        ? "rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs leading-relaxed flex flex-col gap-1"
        : "rounded-xl border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] px-4 py-3 text-xs leading-relaxed flex flex-col gap-1"
    )
    .children(
      h.span
        .class(
          tone === "warn"
            ? "font-semibold text-amber-800 dark:text-amber-200"
            : "font-semibold text-[var(--sp-accent)]"
        )
        .children(title),
      h.span.class("text-[var(--sp-text-subtle)]").children(body)
    );

const sectionHeading = <M>(h: Html.H<M>, id: string, title: string) =>
  h.h2
    .id(id)
    .class("text-lg font-semibold tracking-tight text-[var(--sp-text)] m-0 pt-2 scroll-mt-24")
    .children(title);

const benchTable = <M>(
  h: Html.H<M>,
  headers: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string>>
) =>
  h.div
    .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] overflow-x-auto")
    .children(
      h.table.class("w-full min-w-[640px] border-collapse text-left text-xs").children(
        h.thead.class("border-b border-[var(--sp-hairline)] bg-[var(--sp-subtle)]/50 text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--sp-text-muted)]").children(
          h.tr.children(
            ...headers.map((col) => h.th.class("px-3.5 py-2.5 whitespace-nowrap").children(col))
          )
        ),
        h.tbody.class("divide-y divide-[var(--sp-hairline)]").children(
          ...rows.map((row) =>
            h.tr
              .key(row[0] || "")
              .class("align-top")
              .children(
                ...row.map((cell, idx) =>
                  h.td
                    .class(
                      idx === 0
                        ? "px-3.5 py-2.5 font-mono font-medium text-[var(--sp-text)] whitespace-nowrap"
                        : "px-3.5 py-2.5 text-[var(--sp-text-subtle)]"
                    )
                    .children(cell)
                )
              )
          )
        )
      )
    );

const kvTable = <M>(
  h: Html.H<M>,
  headers: readonly [string, string],
  rows: ReadonlyArray<readonly [string, string]>
) =>
  h.div
    .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] overflow-hidden")
    .children(
      h.div
        .class("px-4 py-2 border-b border-[var(--sp-hairline)] bg-[var(--sp-subtle)]/50 grid grid-cols-12 gap-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--sp-text-muted)]")
        .children(
          h.span.class("col-span-4").children(headers[0]),
          h.span.class("col-span-8").children(headers[1])
        ),
      h.div.class("divide-y divide-[var(--sp-hairline)]").children(
        ...rows.map(([k, v]) =>
          h.div
            .key(k)
            .class("px-4 py-2.5 grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs")
            .children(
              h.span.class("sm:col-span-4 font-mono font-medium text-[var(--sp-text)]").children(k),
              h.span.class("sm:col-span-8 text-[var(--sp-text-subtle)]").children(v)
            )
        )
      )
    );

const buildDocMarkdown = (meta: DocPageMeta, origin: string): string => {
  const sections = (DOC_ON_THIS_PAGE[meta.slug] || []).map((s) => `- ${s.label}`).join("\n");
  if (meta.slug === "install") {
    return [
      `# ${meta.title}`,
      "",
      meta.summary,
      "",
      `Docs index: ${origin}/llms.txt`,
      `OpenAPI spec: ${origin}/openapi.json`,
      `MCP endpoint: ${origin}/mcp?box=demo`,
      "",
      "## 1. Run your first command",
      "```sh",
      `curl -sS -X POST "${origin}/api/exec?box=quickstart" -H "content-type: application/json" -d '{"cmd":"uname -a && ls /workspace"}'`,
      "```",
      "",
      "## 2. Clone and push over Git Smart HTTP",
      "```sh",
      `git clone ${origin}/spore/quickstart.git`,
      "```",
      "",
      "## 3. Connect an AI agent (MCP)",
      "```sh",
      `claude mcp add --transport http spore "${origin}/mcp?box=quickstart"`,
      "```",
      "",
      "## 4. Self-host on your own Cloudflare account",
      "```sh",
      `git clone ${HTTPS_P}github.com/acoyfellow/spore.git && cd spore`,
      "npm install && npm run site:build",
      "npx wrangler r2 bucket create spore-bins",
      "npx wrangler deploy",
      "```",
    ].join("\n");
  }
  return [
    `# ${meta.title}`,
    "",
    meta.summary,
    "",
    `Canonical URL: ${origin}${meta.path}`,
    `Full docs index: ${origin}/llms.txt`,
    "",
    "## Sections",
    sections,
  ].join("\n");
};

const renderPageBody = <M>(h: Html.H<M>, p: DocsProps<M>, origin: string) => {
  if (p.slug === "install") {
    return h.div
      .class("flex flex-col gap-6 text-sm leading-relaxed")
      .children(
        h.p.class("text-[var(--sp-text-subtle)] m-0").children(
          "A Spore is a repository that is already running inside a Cloudflare Durable Object — zero containers, sub-100ms boot, and five unified doors to the exact same filesystem and kernel."
        ),

        sectionHeading(h, "qs-start", "1. Start a Spore"),
        h.p.class("text-[var(--sp-text-subtle)] m-0").children(
          "Create a Spore from the browser at /new (choose Linux 7.3, Darwin XNU tether, V8 Isolate, Mario VM, or Circuit Box) — or address any box name directly over HTTP, Git, or MCP and its Durable Object provisions automatically on first touch."
        ),
        kvTable(
          h,
          ["Property", "Default"],
          [
            ["Kernel & OS", "Linux 7.3 aarch64 Wasm inside a Cloudflare Durable Object (0 containers)"],
            ["Runtimes", "5 built-in: linux-do, darwin-xnu, v8-isolate, mario-vm, circuit-box"],
            ["Pre-installed", "busybox, jq, qjs, sqlite3 + 23 lazy /opt/spore tools (tcc, micropython, esbuild, rg, semguard, valkey, nats, typst, cadical)"],
            ["Persistence", "/workspace persisted in DO SQLite; every mutation creates a rewindable step"],
            ["Outbound network", "Denied by default (-EPERM); opt-in per-Spore HTTPS allowlist with kw_warden taint cutoff"],
          ]
        ),

        sectionHeading(h, "qs-workflow", "2. GitHub repos, /mnt/r2 & main.sh"),
        h.p.class("text-[var(--sp-text-subtle)] m-0").children(
          "There are two ways to bring an existing GitHub repository into a Spore, and a clear split between files that run manually in the shell vs. files that drive the live Display:"
        ),
        kvTable(
          h,
          ["Workflow", "How it works"],
          [
            [
              "Import GitHub repo (/workspace)",
              "On /new, paste owner/repo or a GitHub URL in the top card and click Import into Private Spore → (or configure visibility & mounts below and click Create Box). Files are imported into /workspace.",
            ],
            [
              "Lazy-mount GitHub repo (/repo)",
              "Open Settings (⌘K) → Mounts, paste any owner/repo or github.com URL, and click Mount (or call POST /api/repo/mount?box=<name> / MCP mount_repo). Fetches 0 blob bytes until read inside /repo; edits stay copy-on-write.",
            ],
            [
              "main.sh (manual script)",
              "Starter spores include /workspace/main.sh as a convenience script. It does not auto-run on save or boot — execute it from the terminal (`sh main.sh`) or POST /api/exec.",
            ],
            [
              "Live Vite HMR & Display",
              "Edit index.html, src/*.ts(x), or worker.js from the browser, git push, terminal, or MCP — Spore transforms ESM/TypeScript on the fly and pushes hot module updates straight to Display (/preview/<name>) over WebSocket, with zero dev-server containers or build queues. worker.js runs in an isolated Worker (env.LOADER).",
            ],
            [
              "/mnt/r2 & /opt/spore",
              "/mnt/r2 is a persistent read/write 9p mount backed by your Spore’s R2 prefix. /opt/spore lazy-loads static binaries (micropython, rg, esbuild, tcc, semguard, valkey, nats, typst, cadical).",
            ],
          ]
        ),

        sectionHeading(h, "qs-use", "3. Connect from anywhere"),
        codeBlock(h, p, {
          key: "qs-doors-sh",
          label: "Shell, Git, and MCP against the exact same Spore",
          code: `# 1. Run a command over HTTP\ncurl -sS -X POST "${origin}/api/exec?box=quickstart" \\\n  -H "content-type: application/json" \\\n  -d '{"cmd":"echo hello-spore > /workspace/hello.txt && uname -srm"}'\n\n# 2. Clone that same Spore as a real Git repository\ngit clone ${origin}/spore/quickstart.git\n\n# 3. Hand the same Spore to Claude Code or Cursor over MCP\nclaude mcp add --transport http spore "${origin}/mcp?box=quickstart"`,
        }),
        calloutBox(
          h,
          "Exec timeout & network defaults",
          "Commands time out after 15 seconds by default (up to 30 seconds via timeoutMs). Raw sockets from inside Linux return -EPERM unless you configure an outbound allowlist with POST /api/net/policy.",
          "note"
        ),

        sectionHeading(h, "qs-code", "4. From code (TypeScript)"),
        codeBlock(h, p, {
          key: "qs-ts",
          label: "Create files and run verified commands with fetch()",
          code: `const BASE = "${origin}";\n\nawait fetch(\`\${BASE}/api/files/app.py?box=quickstart\`, {\n  method: "PUT",\n  body: "print(6 * 7)\\n",\n});\n\nconst res = await fetch(\`\${BASE}/api/exec?box=quickstart\`, {\n  method: "POST",\n  headers: { "content-type": "application/json" },\n  body: JSON.stringify({ cmd: "micropython /workspace/app.py" }),\n});\nconst { stdout, exitCode, receipt } = await res.json();\nconsole.log({ stdout, exitCode, receiptHash: receipt.entryHash });`,
        }),

        sectionHeading(h, "qs-selfhost", "5. Self-host your own Private Cell (zero central hub)"),
        h.p.class("text-[var(--sp-text-subtle)] m-0").children(
          "You never need to depend on spore.customer0.dev. Fork the repo and deploy straight to your own Cloudflare account so every Durable Object, R2 bucket, Git repo, and session lives inside your perimeter."
        ),
        h.div
          .class("flex items-center gap-4 flex-wrap p-4 rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)]")
          .children(
            h.a
              .attr("href", `${HTTPS_P}deploy.workers.cloudflare.com/?url=${HTTPS_P}github.com/acoyfellow/spore`)
              .attr("target", "_blank")
              .attr("rel", "noopener noreferrer")
              .class("inline-flex items-center hover:opacity-90 transition-opacity")
              .children(
                h.img.attrs({
                  src: `${HTTPS_P}deploy.workers.cloudflare.com/button`,
                  alt: "Deploy to Cloudflare",
                  height: "32",
                  class: "h-8 w-auto",
                })
              ),
            h.span
              .class("text-xs text-[var(--sp-text-subtle)]")
              .children("Requires Workers Paid for SQLite Durable Objects. Empty R2 buckets work immediately — /opt/spore falls back to GitHub Releases.")
          ),
        codeBlock(h, p, {
          key: "install-deploy",
          label: "Clone, build, and deploy to Cloudflare",
          code: `git clone ${HTTPS_P}github.com/acoyfellow/spore\ncd spore\nnpm install && npm run site:build\nnpx wrangler r2 bucket create spore-bins\nnpx wrangler deploy`,
        }),
        codeBlock(h, p, {
          key: "install-private-company",
          label: "Lock down for solo or company private use",
          code: `npx wrangler secret put SPORE_SESSION_SECRET\nnpx wrangler secret put SPORE_PRIVATE_MODE       # set to: 1\nnpx wrangler secret put SPORE_ALLOWED_DOMAINS    # e.g. acme.com (or SPORE_ALLOWED_EMAILS)\nnpx wrangler secret put SPORE_AUTH_TOKEN         # optional bearer token for CLI / MCP / Git`,
        })
      );
  }

  if (p.slug === "concepts") {
    return h.div
      .class("flex flex-col gap-6 text-sm leading-relaxed")
      .children(
        h.p.class("text-[var(--sp-text-subtle)] m-0").children(
          "Spore collapses repository hosting, compute sandboxes, and live previews into one primitive. Every word below means exactly one thing across the UI, CLI, MCP, and API."
        ),
        sectionHeading(h, "concepts-vocab", "Vocabulary"),
        kvTable(
          h,
          ["Term", "What it means in Spore"],
          [
            ["Spore", "One unified primitive: a Git repository that is already running inside a Durable Object. Repo = Box = Spore."],
            ["Door", "One of 5 interfaces into the exact same Spore state: Browser PTY, Git Smart HTTP, Streamable HTTP MCP, HTTP REST, and Plan 9 /mnt/*."],
            ["Workbench", "The unified UI at /:username/:repo combining the live Display stage, resizable file explorer, direct syntax-highlighted code editor, live split preview, and multi-tab DO terminal."],
            ["Private Cell", "Your own standalone Spore deployment in your Cloudflare account. Works solo or behind Cloudflare Access with zero central hub."],
            ["Snapshot & Rewind", "Two layers of time travel: automatic per-step /workspace file history (/api/rewind) and SHA-256 verified 4 KiB RAM page deltas (/api/snapshot/*)."],
            ["Taint & kw_warden", "A monotonic information-flow lattice (SECRET_ENV, UNTRUSTED_WEB, UNTRUSTED_MAIL) checked synchronously in the kernel before connect() or fenced /mnt/mcp writes."],
            ["Receipt", "An Ed25519 hash-chained execution record binding command, exit code, workspace tree hash, and kernel trace summary."],
          ]
        ),
        sectionHeading(h, "concepts-runtimes", "Five zero-container runtimes"),
        kvTable(
          h,
          ["Runtime ID", "Best for"],
          [
            ["linux-do", "Full Linux 7.3 aarch64 Wasm inside a Durable Object with /workspace, /opt/spore, and Plan 9 mounts."],
            ["v8-isolate", "Zero-egress Cloudflare Worker Loader isolates (env.LOADER) for instant JS/TS live previews and API endpoints."],
            ["mario-vm", "Deterministic bytecode VM with exact gas metering and freeze/resume across DO eviction."],
            ["circuit-box", "Bit-exact Float32 verification circuits with zero-ULP fork, rewind, and UNSAT policy proofs."],
            ["darwin-xnu", "Browser-tethered Darwin 25.6 / xnu-edge dual-kernel verification paired with a Linux DO."],
          ]
        ),
        sectionHeading(h, "concepts-map", "Mapping familiar tools to Spore"),
        kvTable(
          h,
          ["Traditional stack", "In Spore"],
          [
            ["GitHub repo + Codespace + Preview deploy", "One Spore at /:username/:repo (clone, edit, run, and live-preview the same DO)"],
            ["Docker container sandbox", "A 64 MiB Linux 7.3 Durable Object (~40–100ms cold boot, 0 containers)"],
            ["CI runner + artifact store", "Parallel DO swarm (/api/swarm) + Ed25519 receipt chain + R2"],
            ["Local dotfiles / API secrets in .env", "Host-side net_policy headers that never enter Linux guest memory"],
          ]
        )
      );
  }

  if (p.slug === "benchmarks") {
    return h.div
      .class("flex flex-col gap-6 text-sm leading-relaxed")
      .children(
        h.p.class("text-[var(--sp-text-subtle)] m-0").children(
          "Every Spore number below was measured live against spore.customer0.dev on 2026-12-24T11:42:45Z. Competitor figures are explicitly labeled with dated external benchmark runs or published vendor specs so you can see where Spore wins today and where we still need to optimize."
        ),
        sectionHeading(h, "bench-spore-live", "Spore live measured receipt (2026-12-24)"),
        benchTable(
          h,
          ["Metric", "Measured value", "How measured"],
          [
            ["Linux 7.3 kernel boot inside DO", "138 ms p50 (134 / 138 / 146 ms)", "bootMs returned on 3 fresh boxes (uname -srm -> Linux 7.3.4+ aarch64)"],
            ["Fresh box cold end-to-end RTT", "818 ms p50 (804 / 818 / 868 ms)", "Full HTTPS create + DO cold start + kernel boot + command output"],
            ["Warm command exec inside DO", "0–1 ms server (194 ms p50 RTT)", "5 consecutive /api/exec runs on warm box after 1 warmup"],
            ["Idle cost per dormant repo/box", "$0 / month", "Hibernating Durable Object + SQLite; zero running containers"],
            ["Workspace & RAM rewind", "25 SQLite steps + 4 KiB SHA-256 RAM deltas", "Built into /api/rewind and /api/snapshot/* with Ed25519 receipts"],
          ]
        ),
        sectionHeading(h, "bench-competitors", "Multi-platform sandbox comparison"),
        benchTable(
          h,
          ["Platform (isolation)", "Cold start (source & date)", "Idle billing", "Persistence & rewind", "Compute ceiling"],
          [
            ["Spore (Linux 7.3 Wasm in Cloudflare DO)", "138 ms kernel boot / 818 ms E2E (Measured 2026-12-24)", "$0 idle (hibernating DO)", "Durable SQLite + Git + 4 KiB RAM delta rewind", "64 MiB guest RAM, static aarch64, 0 containers"],
            ["E2B (Firecracker microVM)", "264 ms median create-to-exec (Lizard Oct 2026; ~150 ms vendor)", "Billed while sandbox alive unless paused", "Filesystem snapshot pause/resume", "Multi-GB RAM, full x86_64 Docker images"],
            ["Daytona (Docker / Kata)", "819 ms median create-to-exec (Lizard Oct 2026; <90 ms vendor)", "Billed while running; stopped sandboxes store disk", "Persistent volumes + snapshots", "Multi-GB RAM, full OCI containers"],
            ["Modal (gVisor container)", "929 ms median create-to-exec (Lizard Oct 2026; sub-1s cached)", "$0 idle between invocations", "Modal Volumes + memory snapshots", "Multi-GB RAM, NVIDIA GPUs, Python/OCI"],
            ["Vercel Sandbox (Firecracker microVM)", "~600 ms median TTI (MarkTechPost Aug 2026)", "$0 idle CPU billing", "Ephemeral session FS (snapshot beta)", "Multi-GB RAM, Node/Python focus"],
            ["Fly.io Sprites / Machines (Firecracker)", "100–500 ms warm resume / 1–2 s cold (Published 2026)", "$0 idle CPU (storage billed)", "Persistent NVMe rootfs + checkpoints", "Multi-GB RAM, full OCI / Linux"],
            ["Cloudflare Containers (Container on Workers)", "~1–3 s cold container start (Published 2026)", "$0 idle CPU ($5/mo Workers Paid base)", "Ephemeral container FS + DO/R2 state", "Multi-GB RAM, arbitrary OCI images"],
            ["GitHub Codespaces (Azure VM + Docker)", "10–45 s cold boot (Published)", "Auto-stop after idle; storage billed", "Persistent VM disk + prebuilds", "Up to 64 GB RAM, full devcontainer"],
          ]
        ),
        sectionHeading(h, "bench-differentiate", "Where Spore differentiates vs. where to optimize"),
        kvTable(
          h,
          ["Dimension", "Honest verdict & engineering focus"],
          [
            ["Differentiation: One primitive", "Git host + live Linux DO + Worker preview + MCP + Ed25519 receipts at one URL (/:owner/:repo). No separate CI, sandbox, or preview deploy stack."],
            ["Differentiation: Zero-idle economics", "Dormant repos cost $0 CPU and stay addressable over Git, HTTP, and MCP at any scale without container orchestration."],
            ["Differentiation: Kernel-level agent safety", "kw_warden taint tracking and single-use Ed25519 Tool Passports enforce write fences inside the VFS, not just prompts."],
            ["Optimize #1: Cold E2E gap (818 ms -> <250 ms)", "Kernel boot is already 138 ms, but ~680 ms goes to cold DO instantiation and initrd load. Pre-warmed initrd snapshots and DO placement are the #1 lever to beat E2B (264 ms) end-to-end."],
            ["Optimize #2: Heavy RAM / GPU ceiling", "Spore's 64 MiB Wasm DO is intentionally light; workloads needing multi-GB RAM, JIT, or GPUs should route cleanly to the local gvx bridge (/docs/gvx) or container peers."],
          ]
        ),
        calloutBox(
          h,
          "Methodology",
          "No synthetic or cherry-picked marketing numbers. Spore timings were captured from a live production deploy; competitor rows cite independent 2026 cold-start runs (Lizard Oct 2026, MarkTechPost Aug 2026) and official vendor pricing docs.",
          "note"
        )
      );
  }

  if (p.slug === "limits") {
    return h.div
      .class("flex flex-col gap-6 text-sm leading-relaxed")
      .children(
        h.p.class("text-[var(--sp-text-subtle)] m-0").children(
          "Spore runs strictly without containers on Cloudflare Durable Objects. Knowing these exact bounds up front prevents surprises when building agents or workloads."
        ),
        sectionHeading(h, "limits-table", "Runtime & platform limits"),
        kvTable(
          h,
          ["Limit", "Value & behavior"],
          [
            ["Guest RAM (linux-do)", "64 MiB per Durable Object with jit: false; binaries must be static aarch64-linux-musl."],
            ["DO isolate memory", "128 MiB Cloudflare Durable Object isolate ceiling. Fan out heavy parallel work across separate DOs (<= 2–4 concurrent cold boots per request)."],
            ["Exec timeout", "Default 15,000 ms; configurable via timeoutMs up to 30,000 ms per /api/exec call."],
            ["Workspace history", "Retains the latest 25 rewindable steps per Spore in DO SQLite; older steps are pruned safely without wiping current files."],
            ["Worker bundle cap", "Stays under Cloudflare's 10 MiB gzip limit by lazy-loading /opt/spore binaries from R2 on first exec."],
            ["Outbound networking", "Raw guest sockets are blocked (-EPERM). Allowlisted HTTPS requests go through /api/net/fetch; private IPs, localhost, and metadata hosts are always refused."],
            ["Code editor highlight cap", "Instant O(N) highlighting up to 180,000 characters; larger files fall back cleanly to plain text editing with zero UI lag."],
          ]
        ),
        sectionHeading(h, "limits-errors", "Common errors & fixes"),
        kvTable(
          h,
          ["Error / Status", "Cause & exact fix"],
          [
            ["401 Unauthorized", "The Spore is private or SPORE_PRIVATE_MODE=1 is set. Sign in via /auth/login or pass Authorization: Bearer <SPORE_AUTH_TOKEN>."],
            ["403 TAINT_CUTOFF / -EPERM", "kw_warden observed sensitive file access (e.g. .dev.vars) and automatically fenced outbound network or /mnt/mcp writes. Start a clean Spore or mint a scoped passport."],
            ["404 File not found", "Requested path does not exist in /workspace or points to a directory rather than a file. Call GET /api/files?box=<name> to inspect paths."],
            ["504 / Exec timed out", "Command exceeded timeoutMs (default 15s). Pass a higher timeoutMs (up to 30000) or warm /opt/spore binaries first via POST /api/bins/warm."],
            ["Needs > 64 MiB RAM / JIT", "Run on the local Apple Silicon gvx bridge (see /docs/gvx) which exposes the exact same /api/exec contract with multi-GB RAM."],
          ]
        ),
        calloutBox(
          h,
          "Zero-container invariant",
          "Spore intentionally forbids Cloudflare Containers, Docker, and spawning workerd directly. Every runtime runs natively on Workers, Durable Objects, R2, and env.LOADER.",
          "warn"
        )
      );
  }

  if (p.slug === "mcp") {
    const handoff = agentHandoffText(origin);
    return h.div
      .class("flex flex-col gap-8 text-sm leading-relaxed")
      .children(
        sectionHeading(h, "mcp-handoff", "Agent handoff prompt"),
        codeBlock(h, p, {
          key: "agent-handoff",
          label: "Copy & paste straight into your agent",
          code: handoff,
        }),
        sectionHeading(h, "mcp-clients", "Client setup"),
        h.div
          .class("flex flex-col gap-4")
          .children(
            codeBlock(h, p, {
              key: "mcp-claude",
              label: "Claude Code",
              code: `claude mcp add --transport http spore "${origin}/mcp?box=claude"`,
            }),
            codeBlock(h, p, {
              key: "mcp-json",
              label: "Cursor / Windsurf / standard mcp.json",
              code: `{\n  "mcpServers": {\n    "spore": {\n      "url": "${origin}/mcp?box=agent"\n    }\n  }\n}`,
            }),
            codeBlock(h, p, {
              key: "mcp-mcpfs",
              label: "Plan 9 mcpfs inside Linux (/mnt/mcp)",
              code: `ls /mnt/mcp/peer/tools/\necho '{"cmd":"uname -srm && echo hello-from-sibling-DO"}' > /mnt/mcp/peer/tools/exec/call\ncat /mnt/mcp/peer/tools/exec/last.txt | jq -r '.stdout'\n\n# Mount any remote HTTPS MCP server with host-only headers:\nspore mcpfs mount cfdocs ${HTTPS_P}docs.mcp.cloudflare.com/mcp`,
            })
          ),
        sectionHeading(h, "mcp-semguard", "Whole-program Datalog gates (semguard)"),
        h.div
          .class("flex flex-col gap-3 p-4 rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)]")
          .children(
            h.div
              .class("flex flex-wrap items-center justify-between gap-2")
              .children(
                h.span.class("text-xs font-semibold uppercase tracking-[0.08em] text-[var(--sp-accent)]").children("Architectural invariants on every edit"),
                h.a
                  .attr("href", "/spore/semguard")
                  .class("inline-flex items-center min-h-6 text-xs font-mono underline underline-offset-2 text-[var(--sp-accent)]")
                  .children("Run live →")
              ),
            h.p
              .class("text-xs text-[var(--sp-text-subtle)] m-0")
              .children(
                "Call semguard_check on /workspace or /repo, or pass semguardGate: true to exec so Datalog rules automatically roll back policy violations before they commit."
              )
          ),
        sectionHeading(h, "mcp-tools", "All 28 MCP tools"),
        h.div
          .class("flex flex-col gap-6")
          .children(
            ...MCP_GROUPS.map((group) =>
              h.div
                .key(group.title)
                .class("flex flex-col gap-2")
                .children(
                  h.h3.class("text-sm font-semibold text-[var(--sp-text)] m-0").children(group.title),
                  h.div
                    .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] divide-y divide-[var(--sp-hairline)]")
                    .children(
                      ...group.tools.map(([name, args, desc]) =>
                        h.div
                          .key(name)
                          .class("px-4 py-2.5 grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs")
                          .children(
                            h.code.class("sm:col-span-3 font-mono font-semibold text-[var(--sp-text)]").children(name),
                            h.code.class("sm:col-span-4 font-mono text-[var(--sp-text-muted)] break-words").children(args),
                            h.span.class("sm:col-span-5 text-[var(--sp-text-subtle)]").children(desc)
                          )
                      )
                    )
                )
            )
          )
      );
  }

  if (p.slug === "api") {
    return h.div
      .class("flex flex-col gap-6 text-sm leading-relaxed")
      .children(
        sectionHeading(h, "api-exec", "Execute commands over HTTP"),
        codeBlock(h, p, {
          key: "api-exec",
          label: "POST /api/exec",
          code: `curl -sS -X POST "${origin}/api/exec?box=my-spore" \\\n  -H "content-type: application/json" \\\n  -d '{"cmd":"micropython -c \\"print(6*7)\\""}'`,
        }),
        sectionHeading(h, "api-pty", "WebSocket PTY & CLI"),
        codeBlock(h, p, {
          key: "api-ssh",
          label: "Interactive shell over WebSocket / CLI",
          code: `node bin/spore.mjs ssh my-spore --url ${origin}\n# or raw newline-delimited WebSocket:\n# ${origin.replace(/^http/, "ws")}/ws?box=my-spore&format=raw`,
        }),
        sectionHeading(h, "api-routes", "HTTP & WebSocket routes"),
        h.div
          .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] divide-y divide-[var(--sp-hairline)]")
          .children(
            ...REST_ROUTES.map(([method, path, note]) =>
              h.div
                .key(method + path)
                .class("px-4 py-3 grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs")
                .children(
                  h.div
                    .class("sm:col-span-5 flex items-baseline gap-2.5")
                    .children(
                      h.span.class("text-[10px] font-mono font-semibold text-[var(--sp-accent)] w-12 shrink-0").children(method),
                      h.code.class("font-mono text-[var(--sp-text)] break-all").children(path)
                    ),
                  h.span.class("sm:col-span-7 text-[var(--sp-text-subtle)]").children(note)
                )
            )
          )
      );
  }

  if (p.slug === "storage") {
    return h.div
      .class("flex flex-col gap-6 text-sm leading-relaxed")
      .children(
        h.p.class("text-[var(--sp-text-subtle)] m-0").children(
          "Lazy 9p keeps the Worker bundle under Cloudflare's 10 MiB gzip limit: static toolchains and Git repos stay out of the bundle and fetch 0 bytes until read. You can also pre-warm binaries eagerly or mount writable R2."
        ),
        sectionHeading(h, "storage-mounts", "Filesystem mounts"),
        h.div
          .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] divide-y divide-[var(--sp-hairline)]")
          .children(
            ...[
              ["/workspace", "Durable Object SQLite", "Default working directory. Every command records a rewindable diff."],
              ["/opt/spore", "Lazy R2 (or pre-warmed)", "23 static aarch64 binaries. Fetch on first exec, or call POST /api/bins/warm to pre-load eagerly."],
              ["/repo", "Lazy GitHub 9p", "Mount any public repo with 0 clone; edits stay in a copy-on-write overlay."],
              ["/mnt/r2", "Writable R2 9p", "Direct read/write mount under boxes/<box>/ in your R2 bucket for large files & artifacts."],
              ["/mnt/mcp", "Plan 9 mcpfs 9p", "Mount remote HTTPS MCP servers (plus built-in sibling /mnt/mcp/peer) as plain files; host injects tokens & enforces taint cutoff."],
              ["/mnt/net", "Plan 9 multiplayer 9p", "Read/write unreliable UDP datagrams (/mnt/net/dgram) & reliable WS TCP streams (/mnt/net/stream) directly from Linux 7.3 guests."],
            ].map(([mnt, kind, desc]) =>
              h.div
                .key(mnt)
                .class("px-4 py-3 grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs")
                .children(
                  h.code.class("sm:col-span-3 font-mono font-semibold text-[var(--sp-text)]").children(mnt),
                  h.span.class("sm:col-span-3 text-[var(--sp-accent)] font-medium").children(kind),
                  h.span.class("sm:col-span-6 text-[var(--sp-text-subtle)]").children(desc)
                )
            )
          ),
        sectionHeading(h, "storage-warm", "Pre-warm binaries & write to /mnt/r2"),
        codeBlock(h, p, {
          key: "storage-warm",
          label: "Warm /opt/spore & write straight to /mnt/r2",
          code: `curl -sS -X POST "${origin}/api/bins/warm?box=demo" \\\n  -H "content-type: application/json" \\\n  -d '{"bins":["micropython","rg"]}'\n\ncurl -sS -X POST "${origin}/api/exec?box=demo" \\\n  -H "content-type: application/json" \\\n  -d '{"cmd":"echo hello r2 > /mnt/r2/note.txt && cat /mnt/r2/note.txt"}'`,
        })
      );
  }

  if (p.slug === "network") {
    return h.div
      .class("flex flex-col gap-6 text-sm leading-relaxed")
      .children(
        h.p.class("text-[var(--sp-text-subtle)] m-0").children(
          "Raw outbound sockets from Linux are blocked inside the kernel (-EPERM) so untrusted code cannot silently exfiltrate data. When a Spore needs HTTP access, opt in through the DO host capability proxy."
        ),
        sectionHeading(h, "net-model", "Security model"),
        kvTable(
          h,
          ["Control", "Behavior"],
          [
            ["Deny by default", "Every Spore starts with enabled=false and an empty allowlist. Private IPs, localhost, and cloud metadata IPs are always blocked."],
            ["Host-side secret injection", "API credentials live on the DO host policy and are attached only for matching allowlisted hosts — never placed inside Linux."],
            ["kw_warden taint kill-switch", "If the kernel guard sees sensitive file access (.dev.vars, .env), outbound proxy calls cut off immediately (TAINT_CUTOFF)."],
            ["SQLite record & replay", "GET responses are cached in DO SQLite so tests and agents can replay runs offline with zero live network calls."],
          ]
        ),
        sectionHeading(h, "net-example", "Allowlist a domain"),
        codeBlock(h, p, {
          key: "net-example",
          label: "Configure host allowlist & fetch",
          code: `curl -sS -X POST "${origin}/api/net/policy?box=demo" \\\n  -H "content-type: application/json" \\\n  -d '{"enabled":true,"allow":["api.github.com"]}'\n\ncurl -sS -X POST "${origin}/api/net/fetch?box=demo" \\\n  -H "content-type: application/json" \\\n  -d '{"url":"${HTTPS_P}api.github.com/repos/acoyfellow/spore"}'`,
        })
      );
  }

  if (p.slug === "snapshots") {
    return h.div
      .class("flex flex-col gap-6 text-sm leading-relaxed")
      .children(
        h.p.class("text-[var(--sp-text-subtle)] m-0").children(
          "Spore provides two layers of time travel: automatic per-command /workspace file history (/api/history + /api/rewind), and compressed 4 KiB page-delta VM RAM checkpoints stored in DO SQLite chunks with SHA-256 verification."
        ),
        sectionHeading(h, "snap-ram", "Save & verify a VM RAM checkpoint"),
        codeBlock(h, p, {
          key: "snap-example",
          label: "Checkpoint & restore RAM page deltas",
          code: `curl -sS -X POST "${origin}/api/snapshot/save?box=demo" \\\n  -H "content-type: application/json" \\\n  -d '{"windowMiB":4}'\n\ncurl -sS -X POST "${origin}/api/snapshot/restore?box=demo" \\\n  -H "content-type: application/json" \\\n  -d '{}'`,
        }),
        sectionHeading(h, "snap-rewind", "Rewind /workspace steps"),
        codeBlock(h, p, {
          key: "snap-rewind-code",
          label: "Inspect history & roll back cleanly",
          code: `curl -sS "${origin}/api/history?box=demo"\ncurl -sS -X POST "${origin}/api/rewind?box=demo" \\\n  -H "content-type: application/json" \\\n  -d '{"step":2}'`,
        })
      );
  }

  if (p.slug === "gvx") {
    return h.div
      .class("flex flex-col gap-6 text-sm leading-relaxed")
      .children(
        h.p.class("text-[var(--sp-text-subtle)] m-0").children(
          "Spore edge runs Linux 7.3 inside Durable Objects with 64 MiB guest RAM and ~40ms cold boot. When a workload needs multi-GB RAM locally, the gvx bridge exposes the identical /api/exec, grounding gate, and semguard rollback contract on Apple Silicon HVF."
        ),
        sectionHeading(h, "gvx-bridge", "Start the local Apple Silicon HVF bridge"),
        codeBlock(h, p, {
          key: "gvx-start",
          label: "1. Start & verify gvx bridge (0 Docker)",
          code: `node scripts/gvx-spore-bridge.mjs --port 8945\nnode scripts/verify-gvx-bridge.mjs`,
        }),
        codeBlock(h, p, {
          key: "gvx-exec",
          label: "2. Call the same Spore HTTP contract locally",
          code: `curl -sS ${HTTP_P}127.0.0.1:8945/api\ncurl -sS -X POST ${HTTP_P}127.0.0.1:8945/api/exec \\\n  -H "content-type: application/json" \\\n  -d '{"cmd":"uname -a && nproc"}'`,
        }),
        sectionHeading(h, "gvx-analytics", "Cloudflare Analytics Engine (spore_events)"),
        codeBlock(h, p, {
          key: "analytics-sql",
          label: "Query live telemetry SQL",
          code: `curl -sS ${origin}/api/analytics/summary\n\nSELECT blob1 AS event, blob2 AS target, blob3 AS outcome,\n       COUNT() AS events, ROUND(AVG(double1), 1) AS avg_ms\nFROM spore_events\nWHERE timestamp >= NOW() - INTERVAL '24' HOUR\nGROUP BY event, target, outcome\nORDER BY events DESC`,
        })
      );
  }

  if (p.slug === "git") {
    return h.div
      .class("flex flex-col gap-6 text-sm leading-relaxed")
      .children(
        h.p.class("text-[var(--sp-text-subtle)] m-0").children(
          "Every Spore is a real Git remote. The Worker speaks Git Smart HTTP v1 on /<owner>/<repo>.git and reads and writes blobs, trees, and commits directly against /workspace inside DO SQLite."
        ),
        sectionHeading(h, "git-flow", "Clone & push directly to a Durable Object"),
        codeBlock(h, p, {
          key: "git-clone",
          label: "1. Clone a live Spore",
          code: `git clone ${origin}/spore/demo.git\ncd demo\ngit log --oneline`,
        }),
        codeBlock(h, p, {
          key: "git-push",
          label: "2. Commit and push straight into DO SQLite",
          code: `echo "hello from a Durable Object" > hello.txt\ngit add hello.txt\ngit commit -m "write straight into DO SQLite"\ngit push origin main`,
        }),
        sectionHeading(h, "git-endpoints", "Git Smart HTTP endpoints"),
        kvTable(
          h,
          ["Endpoint", "Behavior"],
          [
            ["GET /<owner>/<repo>.git/info/refs", "Advertises refs/heads/main for git-upload-pack and git-receive-pack."],
            ["POST /<owner>/<repo>.git/git-upload-pack", "Builds blobs, trees, and commits from /workspace and streams a PACK v2 archive."],
            ["POST /<owner>/<repo>.git/git-receive-pack", "Validates incoming packfile, unpacks commits straight into /workspace, and pushes live WS updates."],
          ]
        ),
        sectionHeading(h, "git-routes", "Workbench & public profiles"),
        kvTable(
          h,
          ["Route", "What it shows"],
          [
            ["/:username/:repo", "Unified Spore Workbench: live Display stage, resizable file explorer, direct syntax-highlighted code editor, live split preview, and multi-tab DO terminal."],
            ["/explore", "Unified discovery feed of @spore runtimes and community Spores. Search, sort, star, and fork in one click."],
            ["/:username", "Public profile with avatar, bio modal editor for owners, pinned Spores, stars, and filterable repository list."],
          ]
        )
      );
  }

  if (p.slug === "cell") {
    return h.div
      .class("flex flex-col gap-6 text-sm leading-relaxed")
      .children(
        h.p.class("text-[var(--sp-text-subtle)] m-0").children(
          "A Private Cell is your own standalone Spore deployment inside your Cloudflare account. Your Durable Objects, R2 buckets, Git repositories, and user sessions stay 100% inside your account with zero central hub required."
        ),
        sectionHeading(h, "cell-deploy", "1. Deploy standalone to your Cloudflare account"),
        codeBlock(h, p, {
          key: "cell-deploy-cmd",
          label: "Standalone Private Cell setup",
          code: `git clone ${HTTPS_P}github.com/acoyfellow/spore.git && cd spore\nnpm install && npm run site:build\nnpx wrangler secret put SPORE_SESSION_SECRET\nnpx wrangler secret put SPORE_PRIVATE_MODE        # set to: 1\nnpx wrangler secret put SPORE_ALLOWED_DOMAINS     # e.g. yourcompany.com\nnpx wrangler deploy`,
        }),
        h.div.class("flex items-center gap-3 flex-wrap").children(
          h.a
            .attr("href", "/cell")
            .class("sp-btn sp-btn-primary sp-btn-sm no-underline")
            .children("Open Private Cell configurator →")
        ),
        sectionHeading(h, "cell-bindings", "Optional Cloudflare bindings"),
        kvTable(
          h,
          ["Binding", "Purpose"],
          [
            ["durable_objects", "Core (always on). SQLite-backed Linux 7.3 Durable Objects in your account."],
            ["r2", "Bucket for /opt/spore binaries, snapshots, and /mnt/r2 storage."],
            ["ai", "Workers AI inference and embeddings without third-party API keys."],
            ["worker_loaders", "Zero-egress env.LOADER isolates for live previews and JS/TS offload."],
            ["analytics_engine", "Append-only dataset for execution metrics and receipts."],
          ]
        ),
        sectionHeading(h, "cell-offline", "Offline browser workspace (/offline)"),
        h.p.class("text-xs text-[var(--sp-text-subtle)] m-0").children(
          "/offline boots a local shell right in the browser tab and keeps files in OPFS (with localStorage fallback). Nothing leaves your browser until you sync."
        ),
        codeBlock(h, p, {
          key: "offline-shell",
          label: "Local tab shell (0 network round trips)",
          code: `help\nuname\necho "note from the tab" > note.txt\nls\ncat note.txt\nwc note.txt`,
        })
      );
  }

  if (p.slug === "languages") {
    const readyRows: ReadonlyArray<readonly [string, string]> = [
      ["C99 (tcc)", "/opt/bin/tcc -static main.c -o /tmp/app && /tmp/app · Native aarch64 static ELF (musl, omit -lm)"],
      ["JavaScript", "qjs -e 'console.log(42)' · QuickJS ES2023 inside Linux 7.3"],
      ["Lua", "lua -e 'print(42)' · Static aarch64 Lua 5.4"],
      ["Janet", "janet -e '(print (+ 40 2))' · Static aarch64 Lisp/Janet"],
      ["MicroPython", "micropython -c 'print(42)' · Static aarch64 Python subset"],
      ["Rust / Go", "hello-rs · hello-go · Prebuilt static aarch64 ELF probes"],
      ["AtomVM / Elixir", "atomvm /opt/spore/hello.avm · BEAM bytecode VM on aarch64"],
      ["SQLite / jq", "sqlite3 · jq · Bundled static aarch64 CLI tools"],
    ];
    const labRows: ReadonlyArray<readonly [string, string]> = languageLabSpecs.map((spec) => [
      `${spec.name} (.${spec.extension}) · ${spec.target} [${spec.phase}]`,
      spec.detail,
    ]);
    return h.div
      .class("flex flex-col gap-6 text-sm leading-relaxed")
      .children(
        h.p.class("text-[var(--sp-text-subtle)] m-0").children(
          "Every Spore boots Linux 7.3 aarch64 with static binaries staged lazily from R2 under /opt/bin and /opt/spore. No containers, no cold image pulls."
        ),
        sectionHeading(h, "lang-ready", "Ready today in every Spore"),
        kvTable(h, ["Runtime", "Command & notes"], readyRows),
        sectionHeading(h, "lang-lab", "Language lab & experimental targets"),
        h.p.class("text-xs text-[var(--sp-text-subtle)] m-0").children(
          "Tracked in shared/language-lab.json. Unavailable or verify-only targets fail closed instead of pretending to run."
        ),
        kvTable(h, ["Language · target [status]", "Honest detail"], labRows),
        sectionHeading(h, "lang-mcp", "Run workspace files via MCP"),
        h.p.children("Connect to the box MCP URL. Save hello.ultra with write_file, then invoke language_exec. A bench checks stdout on all five shadow runs. Build checks compilation but discards the guest executable. Use check for .hex: verification is not execution."),
        codeBlock(h, p, {
          key: "lang-ultra-source",label: "hello.ultra",
          code: `extern "libc"
ext puts (s:str) -> i32

io main ()
  _ = puts "hello from ultra on spore"
  0`,
        }),
        codeBlock(h, p, {
          key: "lang-ultra-mcp",label: "tools/call parameters",
          code: JSON.stringify({name:"language_exec",arguments:{path:"hello.ultra",action:"bench",expected:"hello from ultra on spore"}},null,2),
        }),
        sectionHeading(h, "lang-example", "Run a polyglot check from HTTP"),
        codeBlock(h, p, {
          key: "lang-exec-cmd",
          label: "Compile C99 and run Lua in one Spore",
          code: `curl -sS -X POST "${origin}/api/exec?box=demo" \\\n  -H "content-type: application/json" \\\n  -d '{"cmd":"lua -e '\''print(\\\"hi from lua\\\")'\'' && tcc -v"}'`,
        })
      );
  }

  if (p.slug === "bindings") {
    return h.div
      .class("flex flex-col gap-6 text-sm leading-relaxed")
      .children(
        h.p.class("text-[var(--sp-text-subtle)] m-0").children(
          "Spore projects Cloudflare bindings as plain files inside Linux 7.3 so any Unix tool or AI agent can read, pipe, and verify them without SDK glue or containers."
        ),
        sectionHeading(h, "bindings-catalog", "Binding projections"),
        h.div
          .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] divide-y divide-[var(--sp-hairline)]")
          .children(
            ...[
              ["workflows", "Cloudflare Workflows", "Parallel DO fork pipeline with semguard grading and a waitForEvent human merge gate."],
              ["memfs", "Vectorize + Workers AI", "Write, embed, and query across workspaces; results land in /workspace/mem/query_result.json."],
              ["queues", "Queues + DLQ", "Enqueue work that wakes a hibernated Spore; dead-letter entries carry RAM snapshot IDs for replay."],
              ["browserfs", "Browser Rendering", "Headless Chromium snapshot, markdown, and screenshot blitted onto /dev/fb0 with UNTRUSTED_WEB taint."],
              ["iceberg", "Pipelines + R2 Lake", "Export traces into partitioned R2 tables for fleet-wide taint reachability queries."],
              ["mailfs", "Email Routing", "Per-Spore inbox at /workspace/mail/inbox with UNTRUSTED_MAIL taint and kw_warden outbound gate."],
              ["aigw", "AI Gateway + KV", "Gateway-routed model calls plus content-addressed KV caching for compiled static ELFs."],
              ["v8sidecar", "Worker Loader", "Zero-egress V8 isolates through env.LOADER mounted at /mnt/v8."],
            ].map(([lab, binding, note]) =>
              h.div
                .key(lab)
                .class("px-4 py-3 grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs")
                .children(
                  h.a
                    .attr("href", `/spore/${lab}`)
                    .class("sm:col-span-3 font-mono font-semibold text-[var(--sp-text)] hover:text-[var(--sp-accent)] no-underline")
                    .children(lab),
                  h.span.class("sm:col-span-3 text-[var(--sp-accent)] font-medium").children(binding),
                  h.span.class("sm:col-span-6 text-[var(--sp-text-subtle)]").children(note)
                )
            )
          )
      );
  }

  return h.div
    .class("flex flex-col gap-6 text-sm leading-relaxed")
    .children(
      h.p.class("text-[var(--sp-text-subtle)] m-0").children(
        "Every Durable Object is cheap to clone. POST /api/swarm forks your /workspace into 1–8 isolated child Durable Objects in parallel, executes each worker inside its own Linux 7.3 kernel, pinpoints first syscall divergence against the cleanest passing run, and tears down the forks automatically."
      ),
      sectionHeading(h, "swarm-fanout", "Fan out parallel child Durable Objects"),
      codeBlock(h, p, {
        key: "swarm-example",
        label: "POST /api/swarm",
        code: `curl -sS -X POST "${origin}/api/swarm?box=demo" \\\n  -H "content-type: application/json" \\\n  -d '{\n    "workers": [\n      { "id": "fast", "cmd": "qjs -e '\''console.log(42)'\''" },\n      { "id": "jq", "cmd": "echo 42" },\n      { "id": "mutant", "cmd": "cat /workspace/.dev.vars" }\n    ]\n  }'`,
      }),
      sectionHeading(h, "swarm-fork", "Fork one Spore into another"),
      codeBlock(h, p, {
        key: "swarm-fork-code",
        label: "POST /api/fork",
        code: `curl -sS -X POST "${origin}/api/fork?box=demo&owner=OWNER" \\\n  -H "content-type: application/json" \\\n  -d '{"to":"demo-experiment"}'`,
      })
    );
};

const DOC_SIDEBAR_GROUPS: ReadonlyArray<{
  readonly title: string;
  readonly slugs: ReadonlyArray<DocSlug>;
}> = [
  { title: "Get started", slugs: ["install", "concepts", "cell"] },
  { title: "Connect", slugs: ["mcp", "api", "git", "bindings"] },
  { title: "Operations", slugs: ["storage", "network", "snapshots", "swarms"] },
  { title: "Reference", slugs: ["benchmarks", "languages", "limits", "gvx"] },
];

const DOC_ON_THIS_PAGE: Readonly<Record<DocSlug, ReadonlyArray<{ readonly id: string; readonly label: string }>>> = {
  install: [
    { id: "qs-start", label: "1. Start a Spore" },
    { id: "qs-workflow", label: "2. GitHub repos, /mnt/r2 & main.sh" },
    { id: "qs-use", label: "3. Connect from anywhere" },
    { id: "qs-code", label: "4. From code (TypeScript)" },
    { id: "qs-selfhost", label: "5. Self-host Private Cell" },
  ],
  concepts: [
    { id: "concepts-vocab", label: "Vocabulary" },
    { id: "concepts-runtimes", label: "Five runtimes" },
    { id: "concepts-map", label: "Mapping familiar tools" },
  ],
  cell: [
    { id: "cell-deploy", label: "1. Deploy standalone" },
    { id: "cell-bindings", label: "Optional bindings" },
    { id: "cell-offline", label: "Offline workspace" },
  ],
  mcp: [
    { id: "mcp-handoff", label: "Agent handoff prompt" },
    { id: "mcp-clients", label: "Client setup" },
    { id: "mcp-semguard", label: "semguard Datalog gates" },
    { id: "mcp-tools", label: "All 27 MCP tools" },
  ],
  api: [
    { id: "api-exec", label: "Execute over HTTP" },
    { id: "api-pty", label: "WebSocket PTY & CLI" },
    { id: "api-routes", label: "All HTTP routes" },
  ],
  git: [
    { id: "git-flow", label: "Clone & push" },
    { id: "git-endpoints", label: "Smart HTTP endpoints" },
    { id: "git-routes", label: "Workbench & profiles" },
  ],
  bindings: [{ id: "bindings-catalog", label: "Binding projections" }],
  storage: [
    { id: "storage-mounts", label: "Filesystem mounts" },
    { id: "storage-warm", label: "Warm binaries & /mnt/r2" },
  ],
  network: [
    { id: "net-model", label: "Security model" },
    { id: "net-example", label: "Allowlist a domain" },
  ],
  snapshots: [
    { id: "snap-ram", label: "RAM page deltas" },
    { id: "snap-rewind", label: "Workspace rewind" },
  ],
  swarms: [
    { id: "swarm-fanout", label: "Parallel child DOs" },
    { id: "swarm-fork", label: "Fork a Spore" },
  ],
  languages: [
    { id: "lang-ready", label: "Ready today" },
    { id: "lang-lab", label: "Experimental targets" },
    { id: "lang-mcp", label: "Run via MCP" },
    { id: "lang-example", label: "Run via HTTP" },
  ],
  benchmarks: [
    { id: "bench-spore-live", label: "Spore live receipt" },
    { id: "bench-competitors", label: "8-platform comparison" },
    { id: "bench-differentiate", label: "Differentiate & optimize" },
  ],
  limits: [
    { id: "limits-table", label: "Runtime & platform limits" },
    { id: "limits-errors", label: "Common errors & fixes" },
  ],
  gvx: [
    { id: "gvx-bridge", label: "Local HVF bridge" },
    { id: "gvx-analytics", label: "Analytics Engine SQL" },
  ],
};

const DOC_RELATED_LABS: Readonly<Record<DocSlug, ReadonlyArray<{ readonly label: string; readonly href: string }>>> = {
  install: [{ label: "Mario Bytecode VM", href: "/acoyfellow/mariovm" }, { label: "World 3D Rewind", href: "/acoyfellow/world3d" }],
  concepts: [{ label: "Time-Travel Circuit", href: "/acoyfellow/circuit" }, { label: "Kernel 3D", href: "/acoyfellow/kernel3d" }],
  cell: [{ label: "Private Cell Configurator", href: "/cell" }, { label: "Offline OPFS", href: "/offline" }],
  mcp: [{ label: "Agent Firewall", href: "/acoyfellow/policy-circuit" }, { label: "Tool Passports", href: "/acoyfellow/passport" }],
  api: [{ label: "Kernel 3D", href: "/acoyfellow/kernel3d" }, { label: "Bug Finder Oracle", href: "/acoyfellow/divergence" }],
  git: [{ label: "Explore Spores", href: "/explore" }, { label: "AI Gateway Cache", href: "/acoyfellow/lab-aigw" }],
  bindings: [{ label: "Workflows", href: "/acoyfellow/lab-workflows" }, { label: "Vectorize MemFS", href: "/acoyfellow/lab-memfs" }],
  storage: [{ label: "Swarm 3D Map", href: "/acoyfellow/swarm3d" }, { label: "Power-Failure Journal", href: "/acoyfellow/fault" }],
  network: [{ label: "Agent Firewall", href: "/acoyfellow/policy-circuit" }, { label: "Heist-OS CTF", href: "/acoyfellow/lab-heist-os" }],
  snapshots: [{ label: "World 3D Rewind", href: "/acoyfellow/world3d" }, { label: "Universes 3D", href: "/acoyfellow/universes" }],
  swarms: [{ label: "Swarm 3D Map", href: "/acoyfellow/swarm3d" }, { label: "Heisenbug Roulette", href: "/acoyfellow/heisen" }],
  languages: [{ label: "Polyglot 11-Language Lab", href: "/acoyfellow/polyglot" }, { label: "Blood CLI Suite", href: "/acoyfellow/blood" }],
  benchmarks: [{ label: "Polyglot 11-Language Lab", href: "/acoyfellow/polyglot" }, { label: "Kernel 3D", href: "/acoyfellow/kernel3d" }],
  limits: [{ label: "Killjoy Crash Test", href: "/acoyfellow/killjoy" }, { label: "Local gvx Bridge", href: "/docs/gvx" }],
  gvx: [{ label: "Kernel 3D", href: "/acoyfellow/kernel3d" }, { label: "Gaussian Splat 3D", href: "/acoyfellow/splat" }],
};

const DOC_NEXT_CARDS: Readonly<Record<DocSlug, ReadonlyArray<DocSlug>>> = {
  install: ["concepts", "mcp", "git", "cell"],
  concepts: ["mcp", "git", "network", "languages"],
  cell: ["network", "storage", "limits", "api"],
  mcp: ["network", "bindings", "swarms", "limits"],
  api: ["mcp", "git", "snapshots", "limits"],
  git: ["install", "snapshots", "swarms", "cell"],
  bindings: ["storage", "network", "mcp", "languages"],
  storage: ["snapshots", "bindings", "cell", "limits"],
  network: ["mcp", "limits", "concepts", "cell"],
  snapshots: ["swarms", "storage", "limits", "concepts"],
  swarms: ["snapshots", "network", "limits", "api"],
  benchmarks: ["limits", "concepts", "languages", "gvx"],
  languages: ["benchmarks", "limits", "bindings", "api"],
  limits: ["gvx", "languages", "network", "storage"],
  gvx: ["limits", "languages", "api", "swarms"],
};

export const renderDocs = <M>(h: Html.H<M>, p: DocsProps<M>) => {
  const origin = typeof location !== "undefined" ? location.origin : `${HTTPS_P}spore.customer0.dev`;
  const idx = DOC_PAGES.findIndex((d) => d.slug === p.slug);
  const current = DOC_PAGES[idx] || DOC_PAGES[0];
  const prev = idx > 0 ? DOC_PAGES[idx - 1] : null;
  const next = idx < DOC_PAGES.length - 1 ? DOC_PAGES[idx + 1] : null;
  const pageBySlug = new Map(DOC_PAGES.map((d) => [d.slug, d]));
  const currentGroup =
    DOC_SIDEBAR_GROUPS.find((g) => g.slugs.includes(current.slug))?.title || "Documentation";
  const onThisPage = DOC_ON_THIS_PAGE[current.slug] || [];
  const relatedLabs = DOC_RELATED_LABS[current.slug] || [];
  const nextCards = (DOC_NEXT_CARDS[current.slug] || [])
    .map((s) => pageBySlug.get(s))
    .filter((d): d is DocPageMeta => Boolean(d));
  const pageCopyKey = `doc-page-md:${current.slug}`;
  const pageMdCopied = p.copiedKey === pageCopyKey;

  return h.div
    .class("flex flex-col gap-6")
    .onMount(DocsSearchMount({}))
    .children(
      h.div
        .id("docs-agent-index-bar")
        .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs")
        .children(
          h.div.class("flex flex-wrap items-center gap-2 text-[var(--sp-text-subtle)]").children(
            h.span.class("font-semibold text-[var(--sp-text)]").children("Docs for AI agents:"),
            h.span.children("Fetch the complete index at"),
            h.a
              .attr("href", "/llms.txt")
              .attr("target", "_blank")
              .attr("rel", "noreferrer")
              .class("inline-flex items-center min-h-6 px-1 font-mono text-[var(--sp-accent)] hover:underline")
              .children("/llms.txt")
          ),
          h.div.class("flex items-center gap-2 font-mono text-[11px]").children(
            h.a
              .attr("href", "/openapi.json")
              .attr("target", "_blank")
              .attr("rel", "noreferrer")
              .class("inline-flex items-center min-h-6 px-1 text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] no-underline")
              .children("/openapi.json"),
            h.span.class("text-[var(--sp-text-muted)]").children("·"),
            h.a
              .attr("href", "/docs/mcp")
              .class("inline-flex items-center min-h-6 px-1 text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] no-underline")
              .on(
                "click",
                (ev) => {
                  if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                  return p.onNavigateDoc("mcp");
                },
                { preventDefault: true }
              )
              .children("/mcp")
          )
        ),

      h.div.class("lg:hidden").children(
        h.label.attr("for", "docs-mobile-select").class("sr-only").children("Select documentation page"),
        h.select
          .id("docs-mobile-select")
          .class("sp-input w-full font-medium")
          .prop("value", current.slug)
          .on("change", (ev) => {
            const nextSlug = DOC_PAGES.find((d) => d.slug === ev.value)?.slug;
            return nextSlug ? p.onNavigateDoc(nextSlug) : undefined;
          })
          .children(
            ...DOC_SIDEBAR_GROUPS.map((group) =>
              h.optgroup
                .key(group.title)
                .attr("label", group.title)
                .children(
                  ...group.slugs.map((slug) => {
                    const page = pageBySlug.get(slug);
                    if (!page) {return h.option.children("");}
                    return h.option
                      .key(slug)
                      .attr("value", slug)
                      .prop("selected", slug === current.slug)
                      .children(page.label);
                  })
                )
            )
          )
      ),

      h.div.class("flex items-start gap-8 lg:gap-10 min-w-0").children(
        h.aside
          .attr("aria-label", "Documentation sidebar")
          .class("hidden lg:flex flex-col gap-5 w-[232px] shrink-0 sticky top-20 self-start pr-5 border-r border-[var(--sp-hairline)] max-h-[calc(100vh-6rem)] overflow-y-auto")
          .children(
            h.div.class("relative").children(
              h.label.attr("for", "docs-sidebar-search").class("sr-only").children("Search documentation"),
              h.input
                .id("docs-sidebar-search")
                .attr("type", "search")
                .attr("placeholder", "Search docs… (⌘K)")
                .class("sp-input w-full text-xs py-1.5")
            ),
            ...DOC_SIDEBAR_GROUPS.map((group) =>
              h.div
                .key(group.title)
                .attr("data-doc-group", group.title)
                .class("flex flex-col gap-1")
                .children(
                  h.span
                    .class("px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--sp-text-muted)]")
                    .children(group.title),
                  ...group.slugs.map((slug) => {
                    const page = pageBySlug.get(slug);
                    if (!page) {return h.span.class("hidden").children("");}
                    const active = page.slug === current.slug;
                    return h.a
                      .key(page.slug)
                      .attr("href", page.path)
                      .attr("data-doc-tab", page.slug)
                      .attr("data-doc-search", `${page.label} ${page.title} ${page.summary}`)
                      .attr("aria-current", active ? "page" : undefined)
                      .class(
                        active
                          ? "px-3 py-2 min-h-8 inline-flex items-center rounded-lg text-[13.5px] font-medium bg-[var(--sp-ink-bg)] text-[var(--sp-ink-fg)] no-underline transition-colors"
                          : "px-3 py-2 min-h-8 inline-flex items-center rounded-lg text-[13.5px] font-medium text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:bg-[var(--sp-subtle)] no-underline transition-colors"
                      )
                      .on(
                        "click",
                        (ev) => {
                          if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                          return p.onNavigateDoc(page.slug);
                        },
                        { preventDefault: true }
                      )
                      .children(page.label);
                  })
                )
            )
          ),

        h.article.class("flex-1 min-w-0 max-w-[740px] flex flex-col gap-8").children(
          h.section.class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-6 flex flex-col gap-3").children(
            h.div.class("flex flex-wrap items-center justify-between gap-2").children(
              h.div.class("flex items-center gap-2 text-xs text-[var(--sp-text-subtle)]").children(
                h.a
                  .attr("href", "/docs")
                  .class("inline-flex items-center min-h-6 text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] no-underline")
                  .on("click", () => p.onNavigateDoc("install"), { preventDefault: true })
                  .children("Docs"),
                h.span.children("/"),
                h.span.class("text-[var(--sp-accent)] font-medium").children(currentGroup)
              ),
              h.button
                .attr("type", "button")
                .id("btn-doc-copy-page")
                .class(
                  pageMdCopied
                    ? "sp-btn sp-btn-secondary sp-btn-xs text-[var(--sp-accent)] border-[var(--sp-accent-border)]"
                    : "sp-btn sp-btn-secondary sp-btn-xs"
                )
                .on("click", p.onCopyText(pageCopyKey, buildDocMarkdown(current, origin)))
                .children(pageMdCopied ? "Copied Markdown ✓" : "Copy page")
            ),
            h.h1
              .class("text-2xl sm:text-3xl font-semibold tracking-tight leading-tight text-[var(--sp-text)] m-0")
              .children(current.title),
            h.p
              .class("text-sm text-[var(--sp-text-subtle)] leading-relaxed m-0 max-w-2xl")
              .children(current.summary)
          ),

          renderPageBody(h, p, origin),

          nextCards.length > 0
            ? h.section.class("pt-6 border-t border-[var(--sp-hairline)] flex flex-col gap-3").children(
                h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children("Next"),
                h.div.class("grid grid-cols-1 sm:grid-cols-2 gap-3").children(
                  ...nextCards.map((card) =>
                    h.a
                      .key(`next-${card.slug}`)
                      .attr("href", card.path)
                      .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] hover:border-[var(--sp-control-hover)] p-4 flex flex-col gap-1 no-underline transition-colors")
                      .on(
                        "click",
                        (ev) => {
                          if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                          return p.onNavigateDoc(card.slug);
                        },
                        { preventDefault: true }
                      )
                      .children(
                        h.span.class("text-sm font-medium text-[var(--sp-text)]").children(`${card.label} →`),
                        h.span.class("text-xs text-[var(--sp-text-subtle)] leading-relaxed").children(card.summary)
                      )
                  )
                )
              )
            : h.span.class("hidden").children(""),

          h.nav
            .class("pt-4 border-t border-[var(--sp-hairline)] flex items-center justify-between gap-4 text-sm")
            .children(
              prev
                ? h.a
                    .attr("href", prev.path)
                    .class("sp-btn sp-btn-secondary sp-btn-sm no-underline")
                    .on(
                      "click",
                      (ev) => {
                        if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                        return p.onNavigateDoc(prev.slug);
                      },
                      { preventDefault: true }
                    )
                    .children(`← ${prev.label}`)
                : h.span.children(""),
              next
                ? h.a
                    .attr("href", next.path)
                    .class("sp-btn sp-btn-primary sp-btn-sm no-underline")
                    .on(
                      "click",
                      (ev) => {
                        if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                        return p.onNavigateDoc(next.slug);
                      },
                      { preventDefault: true }
                    )
                    .children(`${next.label} →`)
                : h.a
                    .attr("href", "/explore")
                    .class("sp-btn sp-btn-primary sp-btn-sm no-underline")
                    .children("Explore Spores →")
            )
        ),

        h.aside
          .attr("aria-label", "On this page")
          .class("hidden xl:flex flex-col gap-6 w-[196px] shrink-0 sticky top-20 self-start pl-5 border-l border-[var(--sp-hairline)]")
          .children(
            h.div.class("flex flex-col gap-2").children(
              h.span
                .class("text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--sp-text-muted)]")
                .children("On this page"),
              ...onThisPage.map((sec) =>
                h.a
                  .key(sec.id)
                  .attr("href", `#${sec.id}`)
                  .class("inline-flex items-center min-h-6 text-xs text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] leading-snug no-underline")
                  .children(sec.label)
              )
            ),
            relatedLabs.length > 0
              ? h.div.class("flex flex-col gap-1.5 pt-4 border-t border-[var(--sp-hairline)]").children(
                  h.span
                    .class("text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--sp-text-muted)]")
                    .children("Try it live"),
                  ...relatedLabs.map((labLink) =>
                    h.a
                      .key(labLink.href)
                      .attr("href", labLink.href)
                      .class("inline-flex items-center min-h-6 text-xs font-medium text-[var(--sp-accent)] hover:underline no-underline")
                      .children(`${labLink.label} →`)
                  )
                )
              : h.span.class("hidden").children("")
          )
      )
    );
};
