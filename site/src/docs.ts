import type { Html } from "effect/ui/html";
import { siteHeader } from "./chrome";
import { siteFooter } from "./footer";

const REST_ROUTES = [
  { method: "POST", path: "/api/exec?box=NAME", note: "Run any shell command; returns stdout, stderr, exit code, timing, and signed receipt." },
  { method: "POST", path: "/api/eval?box=NAME", note: "Run inline JavaScript via QuickJS inside the sandbox." },
  { method: "GET", path: "/api/files?box=NAME", note: "List files in /workspace or read one file with &path=/workspace/foo." },
  { method: "PUT", path: "/api/files?box=NAME&path=...", note: "Write text or base64 content directly into /workspace." },
  { method: "POST", path: "/api/mount?box=NAME", note: "Lazy-mount any public GitHub repo at /repo (0 bytes until read)." },
  { method: "GET", path: "/api/diff?box=NAME", note: "Inspect every edit made against the mounted /repo." },
  { method: "GET", path: "/api/history?box=NAME", note: "List every SQLite workspace snapshot step." },
  { method: "POST", path: "/api/rewind?box=NAME", note: "Rewind /workspace back to any earlier step." },
  { method: "POST", path: "/api/reset?box=NAME", note: "Reboot the VM (add &wipe=1 to clear /workspace too)." },
  { method: "GET", path: "/api/bins/status", note: "Inspect the 14 lazy R2 aarch64 binaries available in /opt/spore." },
  { method: "GET", path: "/api/spores", note: "List all 11 preconfigured spore environments." },
  { method: "GET", path: "/openapi.json", note: "Machine-generated OpenAPI 3.1 spec covering every route." },
] as const;

const MCP_TOOLS = [
  ["exec", "Run a shell command in the Linux 7.3 kernel"],
  ["eval_js", "Evaluate JavaScript inside QuickJS"],
  ["read_file", "Read any file from /workspace or /repo"],
  ["write_file", "Write a file into /workspace"],
  ["list_files", "List workspace files and sizes"],
  ["mount_repo", "Lazy-mount a public GitHub repo at /repo"],
  ["repo_diff", "Diff local changes against the mounted repo"],
  ["list_spores", "List available spore environments"],
  ["bins_status", "Show lazy R2 toolchain manifest"],
  ["history", "List SQLite workspace snapshot steps"],
  ["rewind", "Rewind /workspace to an earlier snapshot"],
  ["fork", "Clone one box into an independent child box"],
  ["race", "Run N competing commands in shadow boxes"],
  ["receipts", "Inspect Ed25519-signed execution receipts"],
  ["amber", "Run a durable Amber workflow inside the DO"],
  ["reset", "Reboot or wipe the box"],
] as const;

export interface DocsProps<M> {
  readonly onHome: () => M;
  readonly onDocs: () => M;
  readonly onToggleTheme: () => M;
  readonly onLaunchShell: () => M;
}

export const renderDocs = <M>(h: Html.H<M>, p: DocsProps<M>) => {
  const origin = typeof location !== "undefined" ? location.origin : "https://spore.customer0.dev";

  return h.div
    .class("min-h-screen flex flex-col justify-between max-w-3xl mx-auto px-6 py-10 sm:py-16")
    .children(
      h.div
        .class("flex flex-col gap-14")
        .children(
          siteHeader(h, {
            active: "docs",
            onHome: p.onHome,
            onDocs: p.onDocs,
            onToggleTheme: p.onToggleTheme,
          }),

          h.section
            .class("flex flex-col gap-4 max-w-xl")
            .children(
              h.p
                .class("text-[11px] uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e]")
                .children("Documentation"),
              h.h1
                .class(
                  "text-3xl sm:text-4xl font-semibold tracking-tight leading-[1.15] text-[#0e1711] dark:text-[#ecfdf2]"
                )
                .children("Run spore on your own Cloudflare account."),
              h.p
                .class("text-sm text-[#4e6154] dark:text-[#8aa391] leading-relaxed")
                .children(
                  "spore is meant to be forked and self-hosted on your own Workers account so you control the Durable Objects, R2 binaries, and auth. This deployment is live dogfood."
                ),
              h.div
                .class("flex items-center gap-5 pt-1 text-xs flex-wrap")
                .children(
                  h.a
                    .attr("href", "https://github.com/acoyfellow/spore")
                    .attr("target", "_blank")
                    .attr("rel", "noopener noreferrer")
                    .class("font-semibold text-[#15803d] dark:text-[#84ff4e] underline underline-offset-4")
                    .children("Fork on GitHub ↗"),
                  h.a
                    .attr("href", "/spore/unix-js")
                    .class("text-[#4e6154] dark:text-[#8aa391] underline underline-offset-4 hover:text-[#0e1711] dark:hover:text-[#ecfdf2]")
                    .on(
                      "click",
                      (ev) => {
                        if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) return undefined;
                        return p.onLaunchShell();
                      },
                      { preventDefault: true }
                    )
                    .children("Try dogfood shell →"),
                  h.a
                    .attr("href", "/openapi.json")
                    .class("text-[#4e6154] dark:text-[#8aa391] underline underline-offset-4 hover:text-[#0e1711] dark:hover:text-[#ecfdf2]")
                    .children("openapi.json"),
                  h.a
                    .attr("href", "/brand/")
                    .class("text-[#4e6154] dark:text-[#8aa391] underline underline-offset-4 hover:text-[#0e1711] dark:hover:text-[#ecfdf2]")
                    .children("brand")
                )
            ),

          h.section
            .class("flex flex-col gap-6 pt-8 border-t border-[#dce3d8] dark:border-[#1e3024]")
            .children(
              h.h2
                .class("text-xs uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e]")
                .children("01 · Install on your own account (2 minutes)"),
              h.div
                .class("flex flex-col gap-5 text-xs")
                .children(
                  h.div
                    .class("flex flex-col gap-2")
                    .children(
                      h.span.class("font-semibold text-[#0e1711] dark:text-[#ecfdf2]").children("1. Clone, install, and deploy the Worker + Durable Object"),
                      h.pre
                        .class("border-l-2 border-[#16a34a] dark:border-[#84ff4e] pl-4 py-1 overflow-x-auto leading-relaxed text-[#0e1711] dark:text-[#dcfce7]")
                        .children(
                          `git clone https://github.com/acoyfellow/spore\ncd spore\nnpm install\nnpx wrangler r2 bucket create spore-bins\nnpm run deploy`
                        )
                    ),
                  h.div
                    .class("flex flex-col gap-2")
                    .children(
                      h.span.class("font-semibold text-[#0e1711] dark:text-[#ecfdf2]").children("2. Optional: seed the 14 lazy /opt/spore binaries into your R2 bucket"),
                      h.pre
                        .class("border-l-2 border-[#16a34a] dark:border-[#84ff4e] pl-4 py-1 overflow-x-auto leading-relaxed text-[#0e1711] dark:text-[#dcfce7]")
                        .children(
                          `node scripts/sync-bins-to-r2.mjs\n# or run locally first:\nnpm run dev`
                        )
                    )
                )
            ),

          h.section
            .class("flex flex-col gap-6 pt-8 border-t border-[#dce3d8] dark:border-[#1e3024]")
            .children(
              h.h2
                .class("text-xs uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e]")
                .children("02 · Call your deployment"),
              h.div
                .class("flex flex-col gap-5 text-xs")
                .children(
                  h.div
                    .class("flex flex-col gap-2")
                    .children(
                      h.span.class("font-semibold text-[#0e1711] dark:text-[#ecfdf2]").children("Run a command over HTTP"),
                      h.pre
                        .class("border-l-2 border-[#16a34a] dark:border-[#84ff4e] pl-4 py-1 overflow-x-auto leading-relaxed text-[#0e1711] dark:text-[#dcfce7]")
                        .children(
                          `curl -sS -X POST "${origin}/api/exec?box=demo" \\\n  -H "content-type: application/json" \\\n  -d '{"cmd":"micropython -c \\"print(6*7)\\""}'`
                        )
                    ),
                  h.div
                    .class("flex flex-col gap-2")
                    .children(
                      h.span.class("font-semibold text-[#0e1711] dark:text-[#ecfdf2]").children("Connect an AI agent over MCP"),
                      h.pre
                        .class("border-l-2 border-[#16a34a] dark:border-[#84ff4e] pl-4 py-1 overflow-x-auto leading-relaxed text-[#0e1711] dark:text-[#dcfce7]")
                        .children(
                          `{\n  "mcpServers": {\n    "spore": { "url": "${origin}/mcp?box=demo" }\n  }\n}`
                        )
                    ),
                  h.div
                    .class("flex flex-col gap-2")
                    .children(
                      h.span.class("font-semibold text-[#0e1711] dark:text-[#ecfdf2]").children("Open an interactive terminal via CLI / WebSocket SSH"),
                      h.pre
                        .class("border-l-2 border-[#16a34a] dark:border-[#84ff4e] pl-4 py-1 overflow-x-auto leading-relaxed text-[#0e1711] dark:text-[#dcfce7]")
                        .children(
                          `node bin/spore.mjs ssh demo --url ${origin}\n# or raw WebSocket stream:\n# wss://${origin.replace(/^https?:\/\//, "")}/ws?box=demo&format=raw`
                        )
                    )
                )
            ),

          h.section
            .class("flex flex-col gap-5 pt-8 border-t border-[#dce3d8] dark:border-[#1e3024]")
            .children(
              h.h2
                .class("text-xs uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e]")
                .children("03 · HTTP API"),
              h.div
                .class("flex flex-col border-t border-[#dce3d8] dark:border-[#1e3024]")
                .children(
                  ...REST_ROUTES.map((r) =>
                    h.div
                      .key(r.method + r.path)
                      .class("py-3 border-b border-[#dce3d8] dark:border-[#1e3024] grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs")
                      .children(
                        h.div
                          .class("sm:col-span-5 flex items-baseline gap-2.5")
                          .children(
                            h.span.class("text-[10px] font-semibold text-[#15803d] dark:text-[#84ff4e] w-9 shrink-0").children(r.method),
                            h.code.class("text-[#0e1711] dark:text-[#ecfdf2] break-all").children(r.path)
                          ),
                        h.p.class("sm:col-span-7 text-[#4e6154] dark:text-[#8aa391] leading-relaxed m-0").children(r.note)
                      )
                  )
                )
            ),

          h.section
            .class("flex flex-col gap-5 pt-8 border-t border-[#dce3d8] dark:border-[#1e3024]")
            .children(
              h.h2
                .class("text-xs uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e]")
                .children("04 · 16 MCP Tools"),
              h.p
                .class("text-xs text-[#4e6154] dark:text-[#8aa391] leading-relaxed max-w-xl m-0")
                .children(
                  "Streamable HTTP MCP lives at /mcp?box=NAME. All 16 tools share the exact same backend schemas and semantics as the HTTP API."
                ),
              h.div
                .class("grid grid-cols-1 sm:grid-cols-2 border-t border-[#dce3d8] dark:border-[#1e3024]")
                .children(
                  ...MCP_TOOLS.map(([name, desc]) =>
                    h.div
                      .key(name)
                      .class("py-2.5 sm:pr-6 border-b border-[#dce3d8] dark:border-[#1e3024] flex items-baseline gap-3 text-xs")
                      .children(
                        h.code.class("font-semibold text-[#15803d] dark:text-[#84ff4e] w-28 shrink-0").children(name),
                        h.span.class("text-[#4e6154] dark:text-[#8aa391]").children(desc)
                      )
                  )
                )
            ),

          h.section
            .class("spore-mycelium mt-4 border-y border-[#dce3d8] dark:border-[#1e3024] py-12 sm:py-16 -mx-6 px-6 grid grid-cols-1 sm:grid-cols-2 gap-10 text-xs leading-relaxed")
            .children(
              h.div
                .class("flex flex-col gap-2")
                .children(
                  h.h3.class("text-xs font-semibold text-[#0e1711] dark:text-[#ecfdf2] m-0").children("Lazy filesystems (/repo & /opt/spore)"),
                  h.p.class("text-[#4e6154] dark:text-[#8aa391] m-0").children(
                    "Static aarch64 binaries (micropython, tcc, valkey, nats, typst, esbuild, rg, mlr, cadical, opa) live in R2 and mount lazily at /opt/spore over 9p. Public GitHub repos mount lazily at /repo with 0 bytes downloaded until read."
                  )
                ),
              h.div
                .class("flex flex-col gap-2")
                .children(
                  h.h3.class("text-xs font-semibold text-[#0e1711] dark:text-[#ecfdf2] m-0").children("Security & honest limits"),
                  h.p.class("text-[#4e6154] dark:text-[#8aa391] m-0").children(
                    "Outbound internet is blocked inside the kernel (-EPERM) before the syscall runs, with Ed25519 receipts on every command. Memory is capped at 64 MB — great for fast scripts, builds, and agent sandboxes; not a replacement for heavy servers."
                  )
                )
            )
        ),
      siteFooter(h)
    );
};
