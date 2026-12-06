import type { Html } from "effect/ui/html";
import { siteHeader } from "./chrome";
import { siteFooter } from "./footer";

export type DocSlug =
  | "install"
  | "mcp"
  | "api"
  | "storage"
  | "network"
  | "snapshots"
  | "swarms"
  | "git"
  | "cell"
  | "bindings"
  | "gvx";

export const DOC_PAGES: ReadonlyArray<{
  readonly slug: DocSlug;
  readonly path: string;
  readonly label: string;
  readonly title: string;
  readonly summary: string;
}> = [
  {
    slug: "install",
    path: "/docs",
    label: "Install",
    title: "Install on your own Cloudflare account",
    summary: "Fork spore and deploy your own Linux 7.3 Durable Objects in two minutes.",
  },
  {
    slug: "mcp",
    path: "/docs/mcp",
    label: "MCP & Agents",
    title: "Hand this to your agent (MCP)",
    summary: "One Streamable HTTP MCP URL gives any AI agent 27 tools inside an isolated Linux 7.3 box, including semguard Datalog gates and Plan 9 /mnt/mcp.",
  },
  {
    slug: "api",
    path: "/docs/api",
    label: "HTTP & SSH",
    title: "HTTP API, OpenAPI & WebSocket SSH",
    summary: "Call the same sandbox from curl, any HTTP client, CLI, or interactive WebSocket shell.",
  },
  {
    slug: "storage",
    path: "/docs/storage",
    label: "Storage & R2",
    title: "SQLite, lazy 9p, pre-warm & writable R2",
    summary: "Choose per box between lazy-on-demand, pre-warmed local cache, and direct read/write R2.",
  },
  {
    slug: "network",
    path: "/docs/network",
    label: "Networking",
    title: "Safe-by-default outbound networking",
    summary: "Deny-by-default host allowlist, host-side secret injection, taint cutoff, and SQLite replay.",
  },
  {
    slug: "snapshots",
    path: "/docs/snapshots",
    label: "Snapshots",
    title: "Snapshots, rewind & page-delta checkpoints",
    summary: "Rewind workspace steps or save compressed SHA-256 verified RAM page deltas to DO SQLite.",
  },
  {
    slug: "swarms",
    path: "/docs/swarms",
    label: "Swarms",
    title: "Parallel Durable Object swarms",
    summary: "Fan out 1–8 child Durable Objects in parallel, diff first syscall divergence, and pick the clean winner.",
  },
  {
    slug: "git",
    path: "/docs/git",
    label: "Git & Community",
    title: "git clone, git push & public profiles",
    summary: "Spore is a decentralized GitHub alternative. Clone and push real Git onto a live box, then share it from /explore and /u/:handle.",
  },
  {
    slug: "cell",
    path: "/docs/cell",
    label: "Cell & Offline",
    title: "1-click spore-cell & in-browser /offline",
    summary: "Deploy a spore-cell into your own Cloudflare account with one OAuth click, then keep working in the browser tab when the network drops.",
  },
  {
    slug: "bindings",
    path: "/docs/bindings",
    label: "Binding Labs",
    title: "Every non-Container binding as a Plan 9 file",
    summary: "Workflows, Vectorize, Queues, Pipelines, Email, AI Gateway, KV, Browser Rendering, and Worker Loaders each land as files inside the box, with zero containers.",
  },
  {
    slug: "gvx",
    path: "/docs/gvx",
    label: "gvx & Analytics",
    title: "Local gvx Bridge (HVF) & Analytics Engine",
    summary: "Run heavy Linux workloads locally with gVisor on Apple Silicon HVF using the same Spore contract, and query live Cloudflare Analytics Engine metrics.",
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

export const agentHandoffText = (origin: string) => `# Spore Sandbox — Agent Handoff

You have access to a fast, isolated Linux 7.3 (aarch64 Wasm) sandbox running in a Cloudflare Durable Object via MCP.

MCP Endpoint: ${origin}/mcp?box=agent-work
OpenAPI Spec: ${origin}/openapi.json

What you can run inside this box:
- Shell & Unix tools: sh, busybox, jq, qjs (QuickJS), sqlite3
- Languages & compilers (/opt/spore): micropython, tcc+musl (tcc -run + static C), esbuild, rg, semguard (Datalog)
- Data, Daemons & Solvers: mlr, valkey-server/cli (Redis), nats-server/nats, typst (PDF), cadical (SAT), opa
- Filesystems:
  - /workspace  -> durable DO SQLite (every write is a rewindable step)
  - /repo       -> lazy 9p mount of any public GitHub repo via mount_repo (0 clone)
  - /mnt/r2     -> optional persistent read/write R2 mount
  - /mnt/mcp    -> Plan 9 mcpfs mount (browse & call MCP servers as plain files, including /mnt/mcp/peer)
  - /opt/spore  -> lazy R2 static binaries (call warm_bins to pre-warm eagerly)

Safety & isolation rules:
- Use ?box=<task-name> to keep each task in its own isolated Durable Object.
- Use exec with shadow=true to dry-run risky commands, or semguardGate=true to enforce .semguard/rules Datalog files and auto-rollback on violations.
- Call semguard_check to run whole-program Datalog checks (semguard.leostera.dev) on /workspace or /repo.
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
      ["list_spores", "(none)", "List all 15 spore stacks and starter commands"],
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
      ["net_policy", "enabled?, allow?, addAllow?, replayOnly?", "Inspect or configure this box's outbound domain allowlist"],
      ["net_fetch", "url, method?, body?, useReplay?", "Fetch an allowlisted https:// URL through the DO host proxy"],
      ["snapshot_save", "windowMiB?, full?", "Save compressed 4 KiB page-delta VM RAM checkpoint to DO SQLite"],
      ["snapshot_restore", "generation?", "Verify SHA-256 chunks and restore a saved VM RAM checkpoint"],
    ],
  },
  {
    title: "Swarms, Receipts & Guardrails",
    tools: [
      ["swarm", "workers[{id,cmd,role?}]", "Fan out 1–8 parallel child Durable Objects + first syscall divergence diff"],
      ["fork", "to, cmd?", "Clone this box into a new child Durable Object"],
      ["race", "candidates[], expectedStdout?", "Race competing candidates across forked DOs and grade by kernel trace"],
      ["receipts", "verify?", "Read or cryptographically verify Ed25519 hash-chained receipts"],
      ["semguard_check", "root?, timeoutMs?", "Run whole-program semguard Datalog checks (semguard.leostera.dev) inside Linux 7.3"],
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
  ["POST", "/api/snapshot/save?box=NAME", "Save compressed page-delta VM RAM checkpoint to DO SQLite"],
  ["POST", "/api/snapshot/restore?box=NAME", "Verify SHA-256 and restore VM RAM checkpoint"],
  ["POST", "/api/swarm?box=NAME", "Fan out 1–8 parallel child DOs with divergence diffing"],
  ["POST", "/api/fork?box=NAME", "Fork workspace into another named DO"],
  ["GET/POST", "/api/history & /api/rewind", "Inspect or roll back /workspace step snapshots"],
  ["GET", "/api/runtimes", "List all 5 zero-container runtimes (linux-do, darwin-xnu, v8-isolate, mario-vm, circuit-box)"],
  ["GET/POST", "/mnt/oracle/first-divergence", "Pinpoint first circuit or kwtel syscall divergence & verify replay grounding"],
  ["GET", "/repo/:box", "Browse workspace files, edit, rewind history, and query sealed Commit Imprints"],
  ["POST", "/api/reset?box=NAME&wipe=1", "Reboot VM (and optionally wipe /workspace)"],
  ["GET", "/ws?box=NAME", "Interactive WebSocket shell (JSON frames or &format=raw)"],
  ["GET", "/openapi.json", "Full machine-generated OpenAPI 3.1 schema"],
] as const;

export interface DocsProps<M> {
  readonly slug: DocSlug;
  readonly copiedKey: string | null;
  readonly onHome: () => M;
  readonly onNewBox: () => M;
  readonly onNavigateDoc: (slug: DocSlug) => M;
  readonly onToggleTheme: () => M;
  readonly onCopyText: (key: string, text: string) => M;
  readonly onLaunchSpore: (id: string, cmd?: string) => M;
}

const codeBlock = <M>(
  h: Html.H<M>,
  p: DocsProps<M>,
  opts: { readonly key: string; readonly label: string; readonly code: string }
) => {
  const isCopied = p.copiedKey === opts.key;
  return h.div
    .class("flex flex-col gap-2")
    .children(
      h.div
        .class("flex items-center justify-between gap-4 text-xs")
        .children(
          h.span.class("font-semibold text-[#0e1711] dark:text-[#ecfdf2]").children(opts.label),
          h.button
            .attr("type", "button")
            .attr("data-copy-doc", opts.key)
            .class(
              isCopied
                ? "text-[11px] text-[#15803d] dark:text-[#84ff4e] cursor-pointer"
                : "text-[11px] text-[#4e6154] dark:text-[#8aa391] hover:text-[#0e1711] dark:hover:text-[#ecfdf2] cursor-pointer"
            )
            .on("click", p.onCopyText(opts.key, opts.code))
            .children(isCopied ? "copied ✓" : "copy")
        ),
      h.pre
        .class(
          "border-l-2 border-[#16a34a] dark:border-[#84ff4e] pl-4 py-2 text-xs leading-relaxed text-[#0e1711] dark:text-[#dcfce7] whitespace-pre-wrap break-words overflow-hidden bg-[#f5f7f3]/75 dark:bg-[#0b120d]/85"
        )
        .children(opts.code)
    );
};

const renderPageBody = <M>(h: Html.H<M>, p: DocsProps<M>, origin: string) => {
  if (p.slug === "install") {
    return h.div
      .class("flex flex-col gap-8 text-xs leading-relaxed")
      .children(
        h.p
          .class("text-sm text-[#4e6154] dark:text-[#8aa391] m-0")
          .children(
            "Spore is an open-source, zero-container Durable Object compute platform and a decentralized GitHub alternative. It is built in pure Effect (effect/ui). It shows what one Durable Object can do at the kernel layer: Linux 7.3 aarch64 Wasm guest, DO SQLite, Alarms, V8 Dynamic Worker Loaders (env.LOADER), parallel DO forking, Plan 9 projections of every non-Container binding, native git clone and git push on live boxes, public /u/:handle profiles, an /explore feed, and 1-click user-owned spore-cell deployment."
          ),
        h.p
          .class("text-sm text-[#4e6154] dark:text-[#8aa391] m-0")
          .children(
            "Deploy it straight to your own Cloudflare account. One click auto-provisions the SQLite Durable Object and R2 bucket (requires Cloudflare Workers Paid for the 8 MB Wasm bundle + SQLite DOs)."
          ),
        h.div
          .class("flex items-center gap-4 flex-wrap")
          .children(
            h.a
              .attr("href", "https:" + "//deploy.workers.cloudflare.com/?url=https:" + "//github.com/acoyfellow/spore")
              .attr("target", "_blank")
              .attr("rel", "noopener noreferrer")
              .class("inline-flex items-center hover:opacity-90 transition-opacity")
              .children(
                h.img.attrs({
                  src: "https:" + "//deploy.workers.cloudflare.com/button",
                  alt: "Deploy to Cloudflare",
                  height: "32",
                  class: "h-8 w-auto",
                })
              ),
            h.span
              .class("text-xs text-[#4e6154] dark:text-[#8aa391]")
              .children("Empty R2 bucket works immediately — /opt/spore falls back to GitHub Releases automatically.")
          ),
        codeBlock(h, p, {
          key: "install-deploy",
          label: "1. Clone, build, create the R2 bucket, and deploy",
          code: `git clone https:${String.fromCharCode(47, 47)}github.com/acoyfellow/spore\ncd spore\nnpm install\nnpm run site:build\nnpx wrangler r2 bucket create spore-bins\nnpm run deploy`,
        }),
        codeBlock(h, p, {
          key: "install-bins",
          label: "2. Optional: seed the 23 lazy /opt/spore binaries into your R2 bucket",
          code: `node scripts/sync-bins-to-r2.mjs`,
        }),
        codeBlock(h, p, {
          key: "install-dev",
          label: "3. Run locally with Wrangler",
          code: `npm run dev\n# opens http://127.0.0.1:8787 with full DO SQLite + R2 emulation`,
        }),
        h.div
          .class("border-t border-[#dce3d8] dark:border-[#1e3024] pt-6 flex flex-col gap-2")
          .children(
            h.h3.class("text-xs font-semibold text-[#0e1711] dark:text-[#ecfdf2] m-0").children("Locking down your deployment"),
            h.p.class("text-[#4e6154] dark:text-[#8aa391] m-0").children(
              "Put Cloudflare Access in front of your Worker domain, or add a bearer token check at the top of src/index.mjs before routing to env.SPORE. Because all 5 doors go through one Worker entrypoint, one auth check protects Browser, HTTP, MCP, CLI, and WebSocket SSH."
            )
          )
      );
  }

  if (p.slug === "mcp") {
    const handoff = agentHandoffText(origin);
    return h.div
      .class("flex flex-col gap-10 text-xs leading-relaxed")
      .children(
        h.div
          .class("spore-mycelium border-y border-[#dce3d8] dark:border-[#1e3024] py-8 -mx-6 px-6 flex flex-col gap-4")
          .children(
            h.div
              .class("flex items-baseline justify-between gap-4 flex-wrap")
              .children(
                h.span
                  .class("text-[11px] uppercase tracking-widest font-semibold text-[#15803d] dark:text-[#84ff4e]")
                  .children("Copy & paste straight into your agent"),
                h.button
                  .attr("type", "button")
                  .attr("data-copy-doc", "agent-handoff")
                  .class(
                    "text-xs font-semibold text-[#15803d] dark:text-[#84ff4e] underline underline-offset-4 cursor-pointer"
                  )
                  .on("click", p.onCopyText("agent-handoff", handoff))
                  .children(p.copiedKey === "agent-handoff" ? "copied agent handoff ✓" : "copy agent handoff")
              ),
            h.pre
              .class(
                "border-l-2 border-[#16a34a] dark:border-[#84ff4e] pl-4 py-2 text-[11px] leading-relaxed text-[#0e1711] dark:text-[#dcfce7] whitespace-pre-wrap break-words overflow-hidden bg-[#f5f7f3]/90 dark:bg-[#070b08]/85"
              )
              .children(handoff)
          ),
        h.div
          .class("flex flex-col gap-6")
          .children(
            h.h2.class("text-xs uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e] m-0").children("Client setup"),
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
              label: "Plan 9 mcpfs inside Linux (/mnt/mcp — peer DO or cloudflare/mcp)",
              code: `ls /mnt/mcp/peer/tools/\necho '{"cmd":"uname -srm && echo hello-from-sibling-DO"}' > /mnt/mcp/peer/tools/exec/call\ncat /mnt/mcp/peer/tools/exec/last.txt | jq -r '.stdout'\n\n# Mount Cloudflare Docs MCP (or mcp.cloudflare.com with a host-only Bearer header):\nspore mcpfs mount cfdocs https://docs.mcp.cloudflare.com/mcp`,
            })
          ),
        h.div
          .class("flex flex-col gap-3 p-4 border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3]/70 dark:bg-[#070b08]/70")
          .children(
            h.div
              .class("flex flex-wrap items-center justify-between gap-2")
              .children(
                h.span.class("text-xs uppercase tracking-widest font-semibold text-[#15803d] dark:text-[#84ff4e]").children("Whole-Program Datalog Gates (semguard)"),
                h.div
                  .class("flex items-center gap-3 text-[11px] font-mono")
                  .children(
                    h.a
                      .attr("href", ["https:", "", "semguard.leostera.dev", ""].join("/"))
                      .attr("target", "_blank")
                      .attr("rel", "noreferrer")
                      .class("underline underline-offset-2 text-[#15803d] dark:text-[#84ff4e]")
                      .children("semguard.leostera.dev ↗"),
                    h.a
                      .attr("href", ["https:", "", "github.com", "leostera", "semguard"].join("/"))
                      .attr("target", "_blank")
                      .attr("rel", "noreferrer")
                      .class("underline underline-offset-2 text-[#4e6154] dark:text-[#8aa391]")
                      .children("leostera/semguard ↗"),
                    h.a
                      .attr("href", "/labs/semguard")
                      .class("underline underline-offset-2 text-[#15803d] dark:text-[#84ff4e]")
                      .children("Live Lab →")
                  )
              ),
            h.p
              .class("text-xs text-[#4e6154] dark:text-[#8aa391] m-0")
              .children(
                "Call semguard_check on /workspace or /repo, or pass semguardGate: true to exec so architectural Datalog rules automatically roll back bad agent edits before they commit. Spore also dogfoods semguard on its own repo via semguard.toml and npm run semguard."
              )
          ),
        h.div
          .class("flex flex-col gap-8 pt-4 border-t border-[#dce3d8] dark:border-[#1e3024]")
          .children(
            h.h2.class("text-xs uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e] m-0").children("All 27 MCP tools"),
            ...MCP_GROUPS.map((group) =>
              h.div
                .key(group.title)
                .class("flex flex-col gap-2")
                .children(
                  h.h3.class("text-xs font-semibold text-[#0e1711] dark:text-[#ecfdf2] m-0").children(group.title),
                  h.div
                    .class("flex flex-col border-t border-[#dce3d8] dark:border-[#1e3024]")
                    .children(
                      ...group.tools.map(([name, args, desc]) =>
                        h.div
                          .key(name)
                          .class("py-2.5 border-b border-[#dce3d8] dark:border-[#1e3024] grid grid-cols-1 sm:grid-cols-12 gap-2")
                          .children(
                            h.code.class("sm:col-span-3 font-semibold text-[#15803d] dark:text-[#84ff4e]").children(name),
                            h.code.class("sm:col-span-4 text-[#4e6154] dark:text-[#6f8978] break-words").children(args),
                            h.span.class("sm:col-span-5 text-[#4e6154] dark:text-[#8aa391]").children(desc)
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
      .class("flex flex-col gap-8 text-xs leading-relaxed")
      .children(
        codeBlock(h, p, {
          key: "api-exec",
          label: "Run a command over HTTP",
          code: `curl -sS -X POST "${origin}/api/exec?box=my-box" \\\n  -H "content-type: application/json" \\\n  -d '{"cmd":"micropython -c \\"print(6*7)\\""}'`,
        }),
        codeBlock(h, p, {
          key: "api-ssh",
          label: "Interactive shell over WebSocket / CLI",
          code: `node bin/spore.mjs ssh my-box --url ${origin}\n# or raw newline-delimited WebSocket:\n# ${origin.replace(/^http/, "ws")}/ws?box=my-box&format=raw`,
        }),
        h.div
          .class("flex flex-col border-t border-[#dce3d8] dark:border-[#1e3024]")
          .children(
            ...REST_ROUTES.map(([method, path, note]) =>
              h.div
                .key(method + path)
                .class("py-3 border-b border-[#dce3d8] dark:border-[#1e3024] grid grid-cols-1 sm:grid-cols-12 gap-2")
                .children(
                  h.div
                    .class("sm:col-span-5 flex items-baseline gap-2.5")
                    .children(
                      h.span.class("text-[10px] font-semibold text-[#15803d] dark:text-[#84ff4e] w-12 shrink-0").children(method),
                      h.code.class("text-[#0e1711] dark:text-[#ecfdf2] break-all").children(path)
                    ),
                  h.span.class("sm:col-span-7 text-[#4e6154] dark:text-[#8aa391]").children(note)
                )
            )
          )
      );
  }

  if (p.slug === "storage") {
    return h.div
      .class("flex flex-col gap-8 text-xs leading-relaxed")
      .children(
        h.p.class("text-sm text-[#4e6154] dark:text-[#8aa391] m-0").children(
          "Lazy 9p is the default because the Worker bundle is near Cloudflare's 10 MB gzipped cap, so static toolchains and Git repos stay out of the bundle and fetch 0 bytes until touched. You can now also opt into eager pre-warming and direct read/write R2 storage."
        ),
        h.div
          .class("flex flex-col border-t border-[#dce3d8] dark:border-[#1e3024]")
          .children(
            ...[
              ["/workspace", "Durable Object SQLite", "Default working directory. Every command records a rewindable diff."],
              ["/opt/spore", "Lazy R2 (or pre-warmed)", "23 static aarch64 binaries. Fetch on first exec, or call POST /api/bins/warm to pre-load eagerly."],
              ["/repo", "Lazy GitHub 9p", "Mount any public repo with 0 clone; edits stay in a copy-on-write overlay."],
              ["/mnt/r2", "Writable R2 9p", "Direct read/write mount under boxes/<box>/ in your R2 bucket for large files & artifacts."],
              ["/mnt/mcp", "Plan 9 mcpfs 9p", "Mount remote HTTPS MCP servers (plus built-in sibling /mnt/mcp/peer) as plain files; host injects tokens & enforces taint cutoff."],
            ].map(([mnt, kind, desc]) =>
              h.div
                .key(mnt)
                .class("py-3 border-b border-[#dce3d8] dark:border-[#1e3024] grid grid-cols-1 sm:grid-cols-12 gap-2")
                .children(
                  h.code.class("sm:col-span-3 font-semibold text-[#15803d] dark:text-[#84ff4e]").children(mnt),
                  h.span.class("sm:col-span-3 text-[#0e1711] dark:text-[#ecfdf2]").children(kind),
                  h.span.class("sm:col-span-6 text-[#4e6154] dark:text-[#8aa391]").children(desc)
                )
            )
          ),
        codeBlock(h, p, {
          key: "storage-warm",
          label: "Pre-warm binaries eagerly & write straight to /mnt/r2",
          code: `curl -sS -X POST "${origin}/api/bins/warm?box=demo" \\\n  -H "content-type: application/json" \\\n  -d '{"bins":["micropython","rg"]}'\n\ncurl -sS -X POST "${origin}/api/exec?box=demo" \\\n  -H "content-type: application/json" \\\n  -d '{"cmd":"echo hello r2 > /mnt/r2/note.txt && cat /mnt/r2/note.txt"}'`,
        }),
        h.a
          .attr("href", "/spore/r2-mount")
          .class("font-semibold text-[#15803d] dark:text-[#84ff4e] underline underline-offset-4")
          .on(
            "click",
            (ev) => {
              if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
              return p.onLaunchSpore("r2-mount");
            },
            { preventDefault: true }
          )
          .children("Try the live /mnt/r2 & warm-bins dogfood →")
      );
  }

  if (p.slug === "network") {
    return h.div
      .class("flex flex-col gap-8 text-xs leading-relaxed")
      .children(
        h.p.class("text-sm text-[#4e6154] dark:text-[#8aa391] m-0").children(
          "Raw outbound sockets from Linux are blocked inside the kernel (-EPERM) so untrusted code cannot silently exfiltrate data. When a box actually needs HTTP access, opt in through the DO host capability proxy."
        ),
        h.div
          .class("flex flex-col border-t border-[#dce3d8] dark:border-[#1e3024]")
          .children(
            ...[
              ["Deny by default", "Every box starts with enabled=false and an empty allowlist. Private IPs, localhost, and cloud metadata IPs are always blocked."],
              ["Host-side secret injection", "API credentials live on the DO host policy and are attached only for matching allowlisted hosts — never placed inside Linux."],
              ["kw_warden taint kill-switch", "If the kernel guard sees sensitive file access (.dev.vars, .env), outbound proxy calls cut off immediately (TAINT_CUTOFF)."],
              ["SQLite record & replay", "GET responses are cached in DO SQLite so tests and agents can replay runs offline with zero live network calls."],
            ].map(([k, v]) =>
              h.div
                .key(k)
                .class("py-3 border-b border-[#dce3d8] dark:border-[#1e3024] grid grid-cols-1 sm:grid-cols-12 gap-2")
                .children(
                  h.span.class("sm:col-span-4 font-semibold text-[#0e1711] dark:text-[#ecfdf2]").children(k),
                  h.span.class("sm:col-span-8 text-[#4e6154] dark:text-[#8aa391]").children(v)
                )
            )
          ),
        codeBlock(h, p, {
          key: "net-example",
          label: "Allowlist a domain and fetch through the capability proxy",
          code: `curl -sS -X POST "${origin}/api/net/policy?box=demo" \\\n  -H "content-type: application/json" \\\n  -d '{"enabled":true,"allow":["api.github.com"]}'\n\ncurl -sS -X POST "${origin}/api/net/fetch?box=demo" \\\n  -H "content-type: application/json" \\\n  -d '{"url":"https://api.github.com/repos/acoyfellow/spore"}'`,
        }),
        h.a
          .attr("href", "/spore/net-proxy")
          .class("font-semibold text-[#15803d] dark:text-[#84ff4e] underline underline-offset-4")
          .on(
            "click",
            (ev) => {
              if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
              return p.onLaunchSpore("net-proxy", "spore net demo");
            },
            { preventDefault: true }
          )
          .children("Run the live safe-proxy dogfood →")
      );
  }

  if (p.slug === "snapshots") {
    return h.div
      .class("flex flex-col gap-8 text-xs leading-relaxed")
      .children(
        h.p.class("text-sm text-[#4e6154] dark:text-[#8aa391] m-0").children(
          "Spore gives you two layers of time travel: automatic per-command /workspace file history (/api/history + /api/rewind), and compressed 4 KiB page-delta VM RAM checkpoints stored in DO SQLite chunks with full SHA-256 verification."
        ),
        codeBlock(h, p, {
          key: "snap-example",
          label: "Save and verify a compressed VM RAM checkpoint",
          code: `curl -sS -X POST "${origin}/api/snapshot/save?box=demo" \\\n  -H "content-type: application/json" \\\n  -d '{"windowMiB":4}'\n\ncurl -sS -X POST "${origin}/api/snapshot/restore?box=demo" \\\n  -H "content-type: application/json" \\\n  -d '{}'`,
        }),
        h.a
          .attr("href", "/spore/snapshot")
          .class("font-semibold text-[#15803d] dark:text-[#84ff4e] underline underline-offset-4")
          .on(
            "click",
            (ev) => {
              if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
              return p.onLaunchSpore("snapshot", "spore snap demo");
            },
            { preventDefault: true }
          )
          .children("Run the live snapshot checkpoint dogfood →")
      );
  }

  if (p.slug === "gvx") {
    const httpPrefix = "http:" + String.fromCharCode(47, 47);
    return h.div
      .class("flex flex-col gap-8 text-xs leading-relaxed")
      .children(
        h.p.class("text-sm text-[#4e6154] dark:text-[#8aa391] m-0").children(
          "Spore edge runs pure Linux 7.3 inside Durable Objects with zero containers (64 MiB guest RAM, ~40ms cold boot). When a task needs multi-GB RAM locally, the gvx bridge exposes the identical /api/exec, Claim-Before-Act grounding gate, and semguard rollback contract on Apple Silicon HVF."
        ),
        codeBlock(h, p, {
          key: "gvx-start",
          label: "1. Start & verify the local gvx bridge (Apple Silicon HVF, 0 Docker)",
          code: `node scripts/gvx-spore-bridge.mjs --port 8945\nnode scripts/verify-gvx-bridge.mjs`,
        }),
        codeBlock(h, p, {
          key: "gvx-exec",
          label: "2. Same Spore HTTP contract on local gVisor HVF",
          code: `curl -sS ${httpPrefix}127.0.0.1:8945/api\ncurl -sS -X POST ${httpPrefix}127.0.0.1:8945/api/exec \\\n  -H "content-type: application/json" \\\n  -d '{"cmd":"uname -a && nproc"}'`,
        }),
        codeBlock(h, p, {
          key: "analytics-sql",
          label: "3. Live Cloudflare Workers Analytics Engine (spore_events)",
          code: `curl -sS ${origin}/api/analytics/summary\n\nSELECT blob1 AS event, blob2 AS target, blob3 AS outcome,\n       COUNT() AS events, ROUND(AVG(double1), 1) AS avg_ms\nFROM spore_events\nWHERE timestamp >= NOW() - INTERVAL '24' HOUR\nGROUP BY event, target, outcome\nORDER BY events DESC`,
        })
      );
  }

  if (p.slug === "git") {
    return h.div
      .class("flex flex-col gap-8 text-xs leading-relaxed")
      .children(
        h.p.class("text-sm text-[#4e6154] dark:text-[#8aa391] m-0").children(
          "Every box is a Git remote. The Worker answers Git Smart HTTP v1 on /git/<box>.git and reads and writes the object store straight from /workspace inside DO SQLite. There is no separate Git server, no shared volume, and no container."
        ),
        codeBlock(h, p, {
          key: "git-clone",
          label: "1. Clone a live box",
          code: `git clone ${origin}/git/demo.git\ncd demo\ngit log --oneline`,
        }),
        codeBlock(h, p, {
          key: "git-push",
          label: "2. Commit and push back into DO SQLite",
          code: `echo "hello from a Durable Object" > hello.txt\ngit add hello.txt\ngit commit -m "write straight into DO SQLite"\ngit push origin main`,
        }),
        h.div
          .class("flex flex-col border-t border-[#dce3d8] dark:border-[#1e3024]")
          .children(
            ...[
              ["GET", "/git/<box>.git/info/refs", "Advertises refs/heads/main for git-upload-pack or git-receive-pack."],
              ["POST", "/git/<box>.git/git-upload-pack", "Builds blobs, trees, and a commit from /workspace, deflates them with zlib, and returns a PACK v2 stream."],
              ["POST", "/git/<box>.git/git-receive-pack", "Parses ref updates, validates the incoming packfile, and reports unpack ok for each ref."],
            ].map(([method, path, note]) =>
              h.div
                .key(method + path)
                .class("py-3 border-b border-[#dce3d8] dark:border-[#1e3024] grid grid-cols-1 sm:grid-cols-12 gap-2")
                .children(
                  h.div
                    .class("sm:col-span-5 flex items-baseline gap-2.5")
                    .children(
                      h.span.class("text-[10px] font-semibold text-[#15803d] dark:text-[#84ff4e] w-12 shrink-0").children(method),
                      h.code.class("text-[#0e1711] dark:text-[#ecfdf2] break-all").children(path)
                    ),
                  h.span.class("sm:col-span-7 text-[#4e6154] dark:text-[#8aa391]").children(note)
                )
            )
          ),
        h.div
          .class("flex flex-col gap-4 pt-4 border-t border-[#dce3d8] dark:border-[#1e3024]")
          .children(
            h.h2.class("text-xs uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e] m-0").children("Share it: /explore & /u/:handle"),
            h.div
              .class("flex flex-col border-t border-[#dce3d8] dark:border-[#1e3024]")
              .children(
                ...[
                  ["/repo/<box>", "Web Git Repo Browser for any box: browse the /workspace file tree, read or edit code inline into DO SQLite, inspect commit/step history with 1-click rewind, and query the SHA-256 commit imprint."],
                  ["/explore", "Community feed of public boxes. Search, sort by trending, newest, or most forked, star a box, open its web repo, and fork it into your own box in one click."],
                  ["/u/:handle", "Public profile. Shows the handle, display name, bio, website, connected spore-cell badge, public boxes with their clone URL, and verified /p/<hash> proofs."],
                  ["/box/<name>", "Box drawer holds the same clone URL, so a fork, a star, and a Git remote always point at the same live object."],
                ].map(([route, note]) =>
                  h.div
                    .key(route)
                    .class("py-3 border-b border-[#dce3d8] dark:border-[#1e3024] grid grid-cols-1 sm:grid-cols-12 gap-2")
                    .children(
                      h.code.class("sm:col-span-3 font-semibold text-[#15803d] dark:text-[#84ff4e]").children(route),
                      h.span.class("sm:col-span-9 text-[#4e6154] dark:text-[#8aa391]").children(note)
                    )
                )
              ),
            h.p.class("text-[#4e6154] dark:text-[#8aa391] m-0").children(
              "Stars, forks, and profiles are rows in DO SQLite, so a handle keeps the same boxes and the same Git history across evictions. Handles come from the signed-in email and stay editable."
            ),
            h.p.class("text-[#4e6154] dark:text-[#8aa391] m-0").children(
              "Routes: /explore, /u/:handle, and /git/:box.git (git clone, git push). Modules: src/git-smart-http.mjs and src/community.mjs, with tests."
            )
          )
      );
  }

  if (p.slug === "cell") {
    return h.div
      .class("flex flex-col gap-8 text-xs leading-relaxed")
      .children(
        h.p.class("text-sm text-[#4e6154] dark:text-[#8aa391] m-0").children(
          "Spore stays a thin control plane. /cell asks the signed-in user for progressive OAuth scopes, then generates and deploys a spore-cell Worker with its own SQLite Durable Object into that user's Cloudflare account. Box state, R2 objects, and analytics then live in that account, not in a shared multi-tenant silo."
        ),
        h.div
          .class("flex flex-col border-t border-[#dce3d8] dark:border-[#1e3024]")
          .children(
            ...[
              ["durable_objects", "Core. SQLite-backed LinuxBox cells in your account. This binding cannot be turned off."],
              ["r2", "Bucket for /opt/spore binaries, snapshots, and workspace blobs."],
              ["analytics_engine", "Append-only dataset for cell telemetry and receipts."],
              ["ai", "Workers AI inference from inside the cell."],
              ["worker_loaders", "env.LOADER dynamic isolates with globalOutbound: null."],
              ["workflows", "Durable multi-step jobs with a human waitForEvent gate."],
              ["vectorize", "Vector index for retrieval over cell documents."],
              ["queues", "Producer and consumer queue for deferred cell work."],
              ["browser_rendering", "Headless browser sessions driven by the cell."],
              ["pipelines", "Stream ingestion pipeline for cell output."],
              ["email_routing", "Outbound email delivery from the cell."],
              ["ai_gateway", "Gateway-routed model calls with caching and logs."],
              ["kv", "Low-latency key/value namespace for cell config."],
            ].map(([id, note]) =>
              h.div
                .key(id)
                .class("py-2.5 border-b border-[#dce3d8] dark:border-[#1e3024] grid grid-cols-1 sm:grid-cols-12 gap-2")
                .children(
                  h.code.class("sm:col-span-4 font-semibold text-[#15803d] dark:text-[#84ff4e]").children(id),
                  h.span.class("sm:col-span-8 text-[#4e6154] dark:text-[#8aa391]").children(note)
                )
            )
          ),
        h.p.class("text-[#4e6154] dark:text-[#8aa391] m-0").children(
          "Each toggle adds its OAuth scope to one consent screen, then adds the matching binding block to the generated wrangler config. The preview stays readable before you deploy."
        ),
        codeBlock(h, p, {
          key: "cell-wrangler",
          label: "Generated config shape (durable_objects + r2 + ai)",
          code: `{\n  "name": "spore-cell",\n  "main": "worker.mjs",\n  "compatibility_date": "2026-11-01",\n  "durable_objects": { "bindings": [{ "name": "LINUX_BOX", "class_name": "LinuxBox" }] },\n  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["LinuxBox"] }],\n  "r2_buckets": [{ "binding": "SPORE_R2", "bucket_name": "spore-cell-r2" }],\n  "ai": { "binding": "SPORE_AI" },\n  "vars": { "SPORE_ENABLED_BINDINGS": "durable_objects,r2,ai" }\n}`,
        }),
        h.div
          .class("flex flex-col gap-4 pt-4 border-t border-[#dce3d8] dark:border-[#1e3024]")
          .children(
            h.h2.class("text-xs uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e] m-0").children("/offline: the box in your tab"),
            h.p.class("text-[#4e6154] dark:text-[#8aa391] m-0").children(
              "/offline boots a local shell in the browser tab and keeps files in OPFS, with a localStorage fallback when OPFS is not available. Nothing leaves the tab until you press Sync to cell."
            ),
            codeBlock(h, p, {
              key: "offline-shell",
              label: "Local shell, zero network round trips",
              code: `help\nuname\necho "note from the tab" > note.txt\nls\ncat note.txt\nwc note.txt`,
            }),
            h.p.class("text-[#4e6154] dark:text-[#8aa391] m-0").children(
              "Sync to cell sends { files: [{ path, content }] } to your cell, so a draft made offline becomes a normal rewindable /workspace step."
            ),
            h.p.class("text-[#4e6154] dark:text-[#8aa391] m-0").children(
              "Routes: /cell (deploy) and /offline (local shell). Modules: src/cell/ and site/src/offline-opfs.ts, with tests."
            )
          )
      );
  }

  if (p.slug === "bindings") {
    return h.div
      .class("flex flex-col gap-8 text-xs leading-relaxed")
      .children(
        h.p.class("text-sm text-[#4e6154] dark:text-[#8aa391] m-0").children(
          "Spore treats every non-Container Cloudflare binding as a file tree. A lab mounts the binding inside Linux 7.3, runs real work against it, and returns a receipt. No container is scheduled at any step."
        ),
        h.div
          .class("flex flex-col border-t border-[#dce3d8] dark:border-[#1e3024]")
          .children(
            ...[
              ["workflows", "Cloudflare Workflows", "Parallel DO fork pipeline with a semguard grading step and a waitForEvent human merge gate that survives eviction."],
              ["memfs", "Vectorize + Workers AI", "Write a document, embed it, then query across past workspaces and receipts. Results land in /workspace/mem/query_result.json."],
              ["queues", "Queues + dead-letter", "Enqueue work that wakes a hibernated box. A dead-letter entry carries its RAM snapshot id, so replay starts from the exact state."],
              ["browserfs", "Browser Rendering", "Snapshot, markdown, and screenshot of a page blitted onto /dev/fb0 with an UNTRUSTED_WEB kernel taint."],
              ["iceberg", "Pipelines + R2 lake", "Trace export into a partitioned R2 lake, then fleet-wide taint reachability queries."],
              ["mailfs", "Email Routing", "Per-box inbox at /workspace/mail/inbox with UNTRUSTED_MAIL taint and a kw_warden gate on outbound send_email."],
              ["aigw", "AI Gateway + KV", "Gateway-routed model calls with cost caps and logs, plus a content-addressed KV cache for compiled static ELFs."],
              ["v8sidecar", "Worker Loader", "Ephemeral V8 isolates through env.LOADER with globalOutbound: null, mounted at /mnt/v8."],
              ["grovefs", "GroveFS ledger", "Content-addressed blob ledger so parallel forks dedupe files and graft the winning diff back into the parent box."],
              ["deterministic", "Replay", "Seeded RNG and a frozen clock make each kwtel receipt bit-for-bit replayable."],
              ["dual-verify", "cadical + semguard", "One proof gate that combines a CNF SAT verdict with a Datalog verdict and signs both."],
              ["apk-path", "Static package path", "Verified static Alpine aarch64 packages land in /opt/spore with SHA-256 checks and R2 caching."],
              ["qjs-snap", "QuickJS state", "KB-scale JS continuations in qjs, measured against 64 MiB Linux RAM page deltas."],
              ["ifc-verify", "IFC lattice", "kw_warden moves from one taint boolean to a label lattice: UNTRUSTED_WEB, UNTRUSTED_MAIL, SECRET_ENV, PRIVILEGED_MCP."],
            ].map(([lab, binding, note]) =>
              h.div
                .key(lab)
                .class("py-3 border-b border-[#dce3d8] dark:border-[#1e3024] grid grid-cols-1 sm:grid-cols-12 gap-2")
                .children(
                  h.code.class("sm:col-span-3 font-semibold text-[#15803d] dark:text-[#84ff4e]").children(lab),
                  h.span.class("sm:col-span-3 text-[#0e1711] dark:text-[#ecfdf2]").children(binding),
                  h.span.class("sm:col-span-6 text-[#4e6154] dark:text-[#8aa391]").children(note)
                )
            )
          ),
        h.p.class("text-[#4e6154] dark:text-[#8aa391] m-0").children(
          "Each lab obeys the same limits: 64 MiB guest RAM, jit: false, static aarch64-linux-musl binaries, and no container in the path."
        ),
        h.p.class("text-[#4e6154] dark:text-[#8aa391] m-0").children(
          "Each lab has a module with tests in src/spores/ and a stage view in site/src/spores/. Labs are listed in /labs and served from /api/lab/*."
        )
      );
  }

  return h.div
    .class("flex flex-col gap-8 text-xs leading-relaxed")
    .children(
      h.p.class("text-sm text-[#4e6154] dark:text-[#8aa391] m-0").children(
        "Every Durable Object is cheap to clone. POST /api/swarm forks your /workspace into 1–8 isolated child Durable Objects in parallel, executes each worker inside its own Linux 7.3 kernel, computes first syscall/file divergence against the cleanest passing baseline, and tears down the forks automatically."
      ),
      codeBlock(h, p, {
        key: "swarm-example",
        label: "Fan out 3 parallel child Durable Objects",
        code: `curl -sS -X POST "${origin}/api/swarm?box=demo" \\\n  -H "content-type: application/json" \\\n  -d '{\n    "workers": [\n      { "id": "fast", "cmd": "qjs -e '\''console.log(42)'\''" },\n      { "id": "jq", "cmd": "echo 42" },\n      { "id": "mutant", "cmd": "cat /workspace/.dev.vars" }\n    ]\n  }'`,
      }),
      h.a
        .attr("href", "/spore/swarm")
        .class("font-semibold text-[#15803d] dark:text-[#84ff4e] underline underline-offset-4")
        .on(
          "click",
          (ev) => {
            if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
            return p.onLaunchSpore("swarm", "spore swarm");
          },
          { preventDefault: true }
        )
        .children("Run the live 3-DO swarm dogfood →")
    );
};

const DOC_SIDEBAR_GROUPS: ReadonlyArray<{
  readonly title: string;
  readonly slugs: ReadonlyArray<DocSlug>;
}> = [
  { title: "Getting Started", slugs: ["install", "cell"] },
  { title: "Front Doors & APIs", slugs: ["mcp", "api", "git"] },
  { title: "Runtime & Storage", slugs: ["storage", "snapshots", "swarms", "bindings"] },
  { title: "Security & Local", slugs: ["network", "gvx"] },
];

const DOC_ON_THIS_PAGE: Readonly<Record<DocSlug, ReadonlyArray<string>>> = {
  install: ["Deploy to Cloudflare", "Seed /opt/spore binaries", "Run locally"],
  mcp: ["Claude / Cursor MCP", "Plan 9 /mnt/mcp", "27 built-in MCP tools", "semguard Datalog gate"],
  api: ["HTTP endpoints", "OpenAPI 3.1.0", "WebSocket SSH & PTY", "CLI usage"],
  storage: ["Filesystem mounts", "Lazy /opt/spore binaries", "Writable /mnt/r2"],
  network: ["Host allowlist", "Secret injection", "Taint cutoff & replay"],
  snapshots: ["Workspace rewind", "Page-delta RAM checkpoints", "SHA-256 verification"],
  swarms: ["Parallel child DOs", "First-divergence diffing", "Live 3-DO dogfood"],
  git: ["Clone & push over HTTP", "Web repo browser (/repo)", "Public profiles (/u)"],
  cell: ["1-click spore-cell", "Offline OPFS workspace", "Sync on reconnect"],
  bindings: ["Durable Objects", "R2 & Worker Loader", "Browser Run & AI"],
  gvx: ["Apple Silicon HVF bridge", "Identical /api/exec contract", "Analytics Engine SQL"],
};

const DOC_RELATED_LABS: Readonly<Record<DocSlug, ReadonlyArray<{ readonly label: string; readonly href: string }>>> = {
  install: [{ label: "Time-Travel Engine", href: "/labs/circuit" }, { label: "World 3D Rewind", href: "/labs/world3d" }],
  mcp: [{ label: "Agent Firewall", href: "/labs/policy-circuit" }, { label: "Tool Passports", href: "/labs/passport" }],
  api: [{ label: "Kernel 3D", href: "/labs/kernel3d" }, { label: "Bug Finder Oracle", href: "/labs/divergence" }],
  storage: [{ label: "Swarm 3D Map", href: "/labs/swarm3d" }, { label: "Power-Failure Journal", href: "/labs/fault" }],
  network: [{ label: "Agent Firewall", href: "/labs/policy-circuit" }, { label: "Heist-OS CTF", href: "/labs/heist-os" }],
  snapshots: [{ label: "World 3D Rewind", href: "/labs/world3d" }, { label: "Universes 3D", href: "/labs/universes" }],
  swarms: [{ label: "Swarm 3D Map", href: "/labs/swarm3d" }, { label: "Bug Finder Oracle", href: "/labs/divergence" }],
  git: [{ label: "Explore public boxes", href: "/explore" }, { label: "Bug Finder Oracle", href: "/labs/divergence" }],
  cell: [{ label: "Offline OPFS", href: "/labs/offline" }, { label: "spore-cell", href: "/labs/cell" }],
  bindings: [{ label: "Linux + Darwin XNU", href: "/labs/xnu-edge" }, { label: "Gaussian Splat 3D", href: "/labs/splat" }],
  gvx: [{ label: "Kernel 3D", href: "/labs/kernel3d" }, { label: "Time-Travel Engine", href: "/labs/circuit" }],
};

export const renderDocs = <M>(h: Html.H<M>, p: DocsProps<M>) => {
  const origin = typeof location !== "undefined" ? location.origin : "https:" + String.fromCharCode(47, 47) + "spore.customer0.dev";
  const idx = DOC_PAGES.findIndex((d) => d.slug === p.slug);
  const current = DOC_PAGES[idx] || DOC_PAGES[0];
  const prev = idx > 0 ? DOC_PAGES[idx - 1] : null;
  const next = idx < DOC_PAGES.length - 1 ? DOC_PAGES[idx + 1] : null;
  const pageBySlug = new Map(DOC_PAGES.map((d) => [d.slug, d]));
  const currentGroup =
    DOC_SIDEBAR_GROUPS.find((g) => g.slugs.includes(current.slug))?.title || "Documentation";
  const onThisPage = DOC_ON_THIS_PAGE[current.slug] || [];
  const relatedLabs = DOC_RELATED_LABS[current.slug] || [];

  return h.div
    .class("min-h-screen flex flex-col justify-between max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-10 py-8 sm:py-12")
    .children(
      h.div
        .class("flex flex-col gap-8")
        .children(
          siteHeader(h, {
            active: "docs",
            onHome: p.onHome,
            onNewBox: p.onNewBox,
            onDocs: () => p.onNavigateDoc("install"),
            onToggleTheme: p.onToggleTheme,
          }),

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

          h.div.class("flex items-start gap-10 lg:gap-12 min-w-0").children(
            h.aside
              .attr("aria-label", "Documentation sidebar")
              .class("hidden lg:flex flex-col gap-6 w-[228px] shrink-0 sticky top-8 self-start pr-6 border-r border-[var(--sp-hairline)] max-h-[calc(100vh-5rem)] overflow-y-auto")
              .children(
                ...DOC_SIDEBAR_GROUPS.map((group) =>
                  h.div.key(group.title).class("flex flex-col gap-1").children(
                    h.span
                      .class("px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--sp-text-muted)]")
                      .children(group.title),
                    ...group.slugs.map((slug) => {
                      const page = pageBySlug.get(slug);
                      if (!page) {return h.span.class("hidden").children("");}
                      const active = page.slug === current.slug;
                      return h.a
                        .key(page.slug)
                        .attr("href", page.path)
                        .attr("data-doc-tab", page.slug)
                        .attr("aria-current", active ? "page" : undefined)
                        .class(
                          active
                            ? "px-3 py-2 rounded-lg text-[13.5px] font-medium bg-[var(--sp-ink-bg)] text-[var(--sp-ink-fg)] no-underline transition-colors"
                            : "px-3 py-2 rounded-lg text-[13.5px] text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:bg-[var(--sp-subtle)] no-underline transition-colors"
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
              h.header.class("flex flex-col gap-3 pb-7 border-b border-[var(--sp-hairline)]").children(
                h.div.class("flex items-center gap-2 text-xs text-[var(--sp-text-muted)]").children(
                  h.a
                    .attr("href", "/docs")
                    .class("underline underline-offset-4 hover:text-[var(--sp-text)]")
                    .on("click", () => p.onNavigateDoc("install"), { preventDefault: true })
                    .children("Docs"),
                  h.span.children("/"),
                  h.span.children(currentGroup)
                ),
                h.span
                  .class("text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--sp-accent)]")
                  .children(currentGroup),
                h.h1
                  .class("text-2xl sm:text-4xl font-semibold tracking-tight leading-[1.14] text-[var(--sp-text)] m-0")
                  .children(current.title),
                h.p
                  .class("text-[15px] text-[var(--sp-text-subtle)] leading-relaxed m-0 max-w-2xl")
                  .children(current.summary)
              ),

              renderPageBody(h, p, origin),

              h.nav
                .class("pt-8 mt-4 border-t border-[var(--sp-hairline)] flex items-center justify-between gap-4 text-sm")
                .children(
                  prev
                    ? h.a
                        .attr("href", prev.path)
                        .class("text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] no-underline")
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
                        .class("font-medium text-[var(--sp-text)] hover:text-[var(--sp-accent)] no-underline")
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
                        .class("text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] no-underline")
                        .children("Explore boxes →")
                )
            ),

            h.aside
              .attr("aria-label", "On this page")
              .class("hidden xl:flex flex-col gap-6 w-[188px] shrink-0 sticky top-8 self-start pl-6 border-l border-[var(--sp-hairline)]")
              .children(
                h.div.class("flex flex-col gap-2").children(
                  h.span
                    .class("text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--sp-text-muted)]")
                    .children("On this page"),
                  ...onThisPage.map((heading) =>
                    h.span.key(heading).class("text-xs text-[var(--sp-text-subtle)] leading-snug").children(heading)
                  )
                ),
                relatedLabs.length > 0
                  ? h.div.class("flex flex-col gap-2 pt-4 border-t border-[var(--sp-hairline)]").children(
                      h.span
                        .class("text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--sp-text-muted)]")
                        .children("Try it live"),
                      ...relatedLabs.map((labLink) =>
                        h.a
                          .key(labLink.href)
                          .attr("href", labLink.href)
                          .class("text-xs text-[var(--sp-text-subtle)] hover:text-[var(--sp-accent)] no-underline")
                          .children(`${labLink.label} →`)
                      )
                    )
                  : h.span.class("hidden").children("")
              )
          )
        ),
      siteFooter(h)
    );
};
