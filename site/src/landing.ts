import type { Html } from "effect/ui/html";
import { siteHeader } from "./chrome";
import { siteFooter } from "./footer";
import { sporeFace } from "./spore-face";

export type WireDoor = "deploy" | "http" | "mcp" | "ssh";

export interface BootProbe {
  readonly status: "booting" | "ready" | "error";
  readonly kernel: string | null;
  readonly ms: number | null;
  readonly coldBoot: boolean;
}

export interface CapabilityLink {
  readonly index: string;
  readonly id: string;
  readonly verb: string;
  readonly tools: string;
  readonly cmd: string;
}

export const CAPABILITIES: readonly CapabilityLink[] = [
  {
    index: "01",
    id: "tiny-c",
    verb: "Compile and run C",
    tools: "tcc · musl",
    cmd: "[ -d /workspace/.tcc ] || (mkdir -p /workspace/.tcc && tar -xzf /opt/spore/tcc-sysroot.tar.gz -C /workspace/.tcc); ln -sfn /workspace/.tcc /opt/tcc && printf '#include <stdio.h>\\nint main(){puts(\"hello from C compiled inside a Durable Object\");return 0;}\\n' > /workspace/hi.c && tcc -static -o /tmp/hi /workspace/hi.c && /tmp/hi",
  },
  {
    index: "02",
    id: "python",
    verb: "Run Python",
    tools: "micropython",
    cmd: "micropython -c 'print(\"sum of squares:\", sum(x*x for x in range(100)))'",
  },
  {
    index: "03",
    id: "redis",
    verb: "Start Redis",
    tools: "valkey · unix socket",
    cmd: "valkey-server --port 0 --unixsocket /tmp/valkey.sock --daemonize yes --save '' --appendonly no --dir /tmp && sleep 0.3 && valkey-cli -s /tmp/valkey.sock SET hello 'from a durable object' && valkey-cli -s /tmp/valkey.sock GET hello && valkey-cli -s /tmp/valkey.sock SHUTDOWN NOSAVE 2>/dev/null || true",
  },
  {
    index: "04",
    id: "docs",
    verb: "Compile a PDF",
    tools: "typst",
    cmd: "printf '= Spore\\nCompiled to PDF inside Linux 7.3 Wasm in a Durable Object.\\n' > /workspace/doc.typ && typst compile /workspace/doc.typ /workspace/doc.pdf && ls -lh /workspace/doc.pdf",
  },
  {
    index: "05",
    id: "git-9p",
    verb: "Mount a GitHub repo without cloning",
    tools: "lazy 9p",
    cmd: "spore mount acoyfellow/spore",
  },
  {
    index: "06",
    id: "warden",
    verb: "Block a network leak inside the kernel",
    tools: "warden · -EPERM",
    cmd: "spore stealth",
  },
  {
    index: "07",
    id: "broker",
    verb: "Run a NATS message broker",
    tools: "nats-server",
    cmd: "nats-server -a 127.0.0.1 -p 4222 -P /tmp/nats.pid >/tmp/nats.log 2>&1 & sleep 0.6 && nats-server --version && kill $(cat /tmp/nats.pid) 2>/dev/null || true",
  },
  {
    index: "08",
    id: "node-lite",
    verb: "Bundle TypeScript and run JS",
    tools: "esbuild · quickjs · rg",
    cmd: "printf 'const greet = (n: string): string => `hi ${n} from esbuild+qjs`; console.log(greet(\"DO\"));\\n' > /workspace/app.ts && esbuild /workspace/app.ts --bundle --outfile=/tmp/app.js && qjs /tmp/app.js",
  },
  {
    index: "09",
    id: "data",
    verb: "Crunch CSV and JSON",
    tools: "miller · jq · sqlite3",
    cmd: "printf 'tool,ms\\nlinux,26\\npython,4\\ntcc,35\\n' | mlr --icsv --opprint sort -n ms",
  },
  {
    index: "10",
    id: "judge",
    verb: "Solve a SAT puzzle or check OPA policy",
    tools: "cadical · opa",
    cmd: "printf 'p cnf 2 2\\n1 2 0\\n-1 2 0\\n' > /tmp/sat.cnf && cadical -q /tmp/sat.cnf; echo rc=$?",
  },
  {
    index: "11",
    id: "unix-js",
    verb: "Open a blank Linux shell",
    tools: "sh · coreutils · sqlite3",
    cmd: "uname -a && ls /opt/spore",
  },
  {
    index: "12",
    id: "net-proxy",
    verb: "Fetch the web safely through a host allowlist",
    tools: "allowlist · taint-cutoff · replay",
    cmd: "spore net demo",
  },
  {
    index: "13",
    id: "r2-mount",
    verb: "Write straight to R2 and pre-warm tools",
    tools: "/mnt/r2 · warm-bins",
    cmd: "printf 'persisted in R2\\n' > /mnt/r2/note.txt && cat /mnt/r2/note.txt && ls -lh /mnt/r2",
  },
  {
    index: "14",
    id: "snapshot",
    verb: "Checkpoint and restore a live VM snapshot",
    tools: "page-delta · sha256 · sqlite",
    cmd: "spore snap demo",
  },
  {
    index: "15",
    id: "swarm",
    verb: "Fan out a parallel swarm of Durable Objects",
    tools: "3 child DOs · divergence",
    cmd: "spore swarm",
  },
  {
    index: "16",
    id: "mcpfs",
    verb: "Call MCP tools like plain files at /mnt/mcp",
    tools: "/mnt/mcp · plan9 · peer-DO",
    cmd: "ls /mnt/mcp/peer/tools && echo '{\"cmd\":\"uname -srm && echo hello-from-sibling-DO\"}' > /mnt/mcp/peer/tools/exec/call && cat /mnt/mcp/peer/tools/exec/last.txt | jq -r '.stdout'",
  },
] as const;

export const wireSnippet = (door: WireDoor): string => {
  const origin = typeof location !== "undefined" ? location.origin : "https://spore.customer0.dev";
  if (door === "deploy") {
    return `git clone https://github.com/acoyfellow/spore\ncd spore && npm install\nnpm run deploy`;
  }
  if (door === "http") {
    return `curl -sS -X POST "${origin}/api/exec?box=my-box" \\\n  -H "content-type: application/json" \\\n  -d '{"cmd":"micropython -c \\"print(6*7)\\""}'`;
  }
  if (door === "mcp") {
    return `{\n  "mcpServers": {\n    "spore": { "url": "${origin}/mcp?box=my-box" }\n  }\n}`;
  }
  return `node bin/spore.mjs ssh my-box --url ${origin}`;
};

const SPECIMEN_SPECS = [
  { key: "KERNEL", value: "Linux 7.3 aarch64 in Wasm" },
  { key: "STORAGE", value: "SQLite · lazy 9p · /mnt/r2" },
  { key: "NETWORK", value: "Deny-by-default host proxy" },
  { key: "SCALE", value: "RAM snapshots & DO swarms" },
] as const;

export interface LandingProps<M> {
  readonly probe: BootProbe;
  readonly cursor: number;
  readonly door: WireDoor;
  readonly copied: boolean;
  readonly onHome: () => M;
  readonly onDocs: () => M;
  readonly onMcpDocs: () => M;
  readonly onToggleTheme: () => M;
  readonly onReprobe: () => M;
  readonly onHoverCap: (idx: number) => M;
  readonly onLaunchCap: (id: string, cmd: string) => M;
  readonly onSelectDoor: (door: WireDoor) => M;
  readonly onCopyWire: () => M;
}

export const renderLanding = <M>(h: Html.H<M>, p: LandingProps<M>) => {
  const liveLine =
    p.probe.status === "booting"
      ? "waking up a live Linux 7.3 specimen…"
      : p.probe.status === "ready"
        ? `${p.probe.kernel ?? "Linux 7.3"} · ${p.probe.coldBoot ? "booted" : "ran"} in ${p.probe.ms ?? 4} ms · 0 containers`
        : "Linux 7.3 aarch64 · 0 containers";

  return h.div
    .class("min-h-screen flex flex-col justify-between max-w-3xl mx-auto px-6 py-10 sm:py-16")
    .children(
      h.div
        .class("flex flex-col gap-14")
        .children(
          siteHeader(h, {
            active: "home",
            onHome: p.onHome,
            onDocs: p.onDocs,
            onToggleTheme: p.onToggleTheme,
          }),

          h.section
            .class("flex flex-col sm:flex-row sm:items-center justify-between gap-6")
            .children(
              h.div
                .class("flex flex-col gap-4 max-w-xl")
                .children(
                  h.h1
                    .class(
                      "text-3xl sm:text-4xl font-semibold tracking-tight leading-[1.15] text-[#0e1711] dark:text-[#ecfdf2]"
                    )
                    .children("A little Linux computer inside a Durable Object."),
                  h.p
                    .class("text-sm text-[#4e6154] dark:text-[#8aa391] leading-relaxed")
                    .children(
                      "Open-source Linux 7.3 sandbox you deploy to your own Cloudflare account. No containers, wakes in milliseconds, persists to SQLite, downloads nothing until you run something."
                    ),
                  h.div
                    .class("flex items-center gap-2.5 flex-wrap pt-1 text-xs")
                    .children(
                      h.span.class(
                        p.probe.status === "booting"
                          ? "inline-block h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse"
                          : "inline-block h-1.5 w-1.5 rounded-full bg-[#16a34a] dark:bg-[#84ff4e] shadow-[0_0_8px_#4ade80]"
                      ),
                      h.span
                        .attr("data-live-boot", p.probe.status)
                        .class("text-[#15803d] dark:text-[#84ff4e]")
                        .children(liveLine),
                      h.button
                        .attr("type", "button")
                        .class(
                          "text-[#4e6154] dark:text-[#6f8978] underline underline-offset-4 hover:text-[#0e1711] dark:hover:text-[#ecfdf2] cursor-pointer"
                        )
                        .on("click", p.onReprobe())
                        .children("again")
                    ),
                  h.div
                    .class("flex items-center gap-5 pt-2 text-xs")
                    .children(
                      h.a
                        .attr("href", "#deploy")
                        .class(
                          "font-semibold text-[#0e1711] dark:text-[#ecfdf2] underline decoration-[#16a34a] dark:decoration-[#84ff4e] decoration-2 underline-offset-4 hover:text-[#15803d] dark:hover:text-[#84ff4e] transition-colors"
                        )
                        .children("Install on your own account ↓"),
                      h.a
                        .attr("href", "https://github.com/acoyfellow/spore")
                        .attr("target", "_blank")
                        .attr("rel", "noopener noreferrer")
                        .class(
                          "text-[#4e6154] dark:text-[#8aa391] underline underline-offset-4 hover:text-[#0e1711] dark:hover:text-[#ecfdf2] transition-colors"
                        )
                        .children("Fork on GitHub ↗")
                    )
                ),
              h.div
                .class("hidden sm:flex items-center justify-center shrink-0")
                .children(sporeFace(h, { id: "hero", size: 120, reach: 520 }))
            ),

          h.section
            .class("flex flex-col")
            .children(
              h.div
                .class(
                  "flex items-center justify-between text-[11px] uppercase tracking-widest text-[#4e6154] dark:text-[#6f8978] pb-3 border-b border-[#dce3d8] dark:border-[#1e3024]"
                )
                .children(
                  h.span.children("Live dogfood — click any line to see what your fork can run"),
                  h.span.class("hidden sm:inline").children("↑↓ + enter")
                ),
              ...CAPABILITIES.map((cap, idx) => {
                const selected = idx === p.cursor;
                return h.a
                  .key(cap.id)
                  .attr("href", `/spore/${encodeURIComponent(cap.id)}`)
                  .attr("data-spore", cap.id)
                  .class(
                    selected
                      ? "group flex items-baseline justify-between gap-6 py-3.5 border-b border-[#dce3d8] dark:border-[#1e3024] no-underline transition-colors"
                      : "group flex items-baseline justify-between gap-6 py-3.5 border-b border-[#dce3d8] dark:border-[#1e3024] no-underline transition-colors"
                  )
                  .on("pointerenter", p.onHoverCap(idx))
                  .on(
                    "click",
                    (ev) => {
                      if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) return undefined;
                      return p.onLaunchCap(cap.id, cap.cmd);
                    },
                    { preventDefault: true }
                  )
                  .children(
                    h.div
                      .class("flex items-baseline gap-5 min-w-0")
                      .children(
                        h.span
                          .class(
                            selected
                              ? "text-xs font-semibold text-[#15803d] dark:text-[#84ff4e] w-5 shrink-0"
                              : "text-xs text-[#7c9082] dark:text-[#4b6353] w-5 shrink-0"
                          )
                          .children(cap.index),
                        h.span
                          .class(
                            selected
                              ? "text-sm sm:text-[15px] font-semibold text-[#15803d] dark:text-[#84ff4e] transition-colors"
                              : "text-sm sm:text-[15px] font-medium text-[#0e1711] dark:text-[#ecfdf2] group-hover:text-[#15803d] dark:group-hover:text-[#84ff4e] transition-colors"
                          )
                          .children(cap.verb)
                      ),
                    h.div
                      .class("flex items-baseline gap-4 shrink-0")
                      .children(
                        h.span
                          .class("hidden sm:inline text-xs text-[#677b6e] dark:text-[#6f8978]")
                          .children(cap.tools),
                        h.span
                          .attr("aria-hidden", "true")
                          .class(
                            selected
                              ? "text-sm text-[#15803d] dark:text-[#84ff4e] translate-x-0.5 transition-all"
                              : "text-sm text-[#b9c6b4] dark:text-[#2a4132] group-hover:text-[#15803d] dark:group-hover:text-[#84ff4e] group-hover:translate-x-0.5 transition-all"
                          )
                          .children("→")
                      )
                  );
              })
            ),

          h.section
            .id("deploy")
            .class(
              "spore-mycelium mt-8 sm:mt-12 border-y border-[#dce3d8] dark:border-[#1e3024] py-12 sm:py-16 -mx-6 px-6 grid grid-cols-1 md:grid-cols-12 gap-10 md:gap-12 items-start"
            )
            .children(
              h.div
                .class("md:col-span-7 flex flex-col gap-5")
                .children(
                  h.div
                    .class("flex items-center justify-between gap-4 flex-wrap")
                    .children(
                      h.div
                        .class("flex items-center gap-4 text-xs")
                        .children(
                          ...(["deploy", "http", "mcp", "ssh"] as const).map((d) =>
                            h.button
                              .key(d)
                              .attr("type", "button")
                              .attr("data-wire-door", d)
                              .class(
                                p.door === d
                                  ? "font-semibold text-[#15803d] dark:text-[#84ff4e] underline underline-offset-4 cursor-pointer uppercase"
                                  : "text-[#4e6154] dark:text-[#8aa391] hover:text-[#0e1711] dark:hover:text-[#ecfdf2] cursor-pointer uppercase"
                              )
                              .on("click", p.onSelectDoor(d))
                              .children(d === "deploy" ? "run your own" : d)
                          )
                        ),
                      h.button
                        .attr("type", "button")
                        .attr("data-copy-wire", "1")
                        .class(
                          p.copied
                            ? "text-[11px] text-[#15803d] dark:text-[#84ff4e] cursor-pointer"
                            : "text-[11px] text-[#4e6154] dark:text-[#8aa391] hover:text-[#0e1711] dark:hover:text-[#ecfdf2] cursor-pointer"
                        )
                        .on("click", p.onCopyWire())
                        .children(p.copied ? "copied ✓" : "copy")
                    ),
                  h.pre
                    .class(
                      "border-l-2 border-[#16a34a] dark:border-[#84ff4e] pl-4 py-2 text-xs leading-relaxed text-[#0e1711] dark:text-[#dcfce7] overflow-x-auto bg-[#f5f7f3]/80 dark:bg-[#070b08]/75"
                    )
                    .children(wireSnippet(p.door)),
                  h.p
                    .class("text-xs text-[#4e6154] dark:text-[#8aa391] leading-relaxed")
                    .children(
                      p.door === "deploy"
                        ? "This site is live dogfood. Fork spore onto your own Cloudflare account so you own the Durable Objects, R2 bucket, and auth."
                        : "Point these at your own Worker URL (or test against this dogfood instance). Any ?box= name wakes up on demand."
                    )
                ),
              h.div
                .class("md:col-span-5 flex flex-col text-xs")
                .children(
                  ...SPECIMEN_SPECS.map((spec) =>
                    h.div
                      .key(spec.key)
                      .class(
                        "flex items-baseline justify-between gap-4 py-3.5 border-b border-[#dce3d8] dark:border-[#1e3024]"
                      )
                      .children(
                        h.span
                          .class("text-[10px] tracking-widest text-[#4e6154] dark:text-[#6f8978] shrink-0")
                          .children(spec.key),
                        h.span
                          .class("text-right text-[#0e1711] dark:text-[#ecfdf2]")
                          .children(spec.value)
                      )
                  ),
                  h.div
                    .class("pt-5 flex flex-col gap-2.5")
                    .children(
                      h.a
                        .attr("href", "/docs/mcp")
                        .class(
                          "inline-flex items-center justify-between text-xs font-semibold text-[#15803d] dark:text-[#84ff4e] hover:underline underline-offset-4 no-underline"
                        )
                        .on(
                          "click",
                          (ev) => {
                            if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) return undefined;
                            return p.onMcpDocs();
                          },
                          { preventDefault: true }
                        )
                        .children(h.span.children("Hand to your agent (25 MCP tools)"), h.span.children("→")),
                      h.a
                        .attr("href", "/docs")
                        .class(
                          "inline-flex items-center justify-between text-xs text-[#4e6154] dark:text-[#8aa391] hover:text-[#0e1711] dark:hover:text-[#ecfdf2] hover:underline underline-offset-4 no-underline"
                        )
                        .on(
                          "click",
                          (ev) => {
                            if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) return undefined;
                            return p.onDocs();
                          },
                          { preventDefault: true }
                        )
                        .children(h.span.children("Self-host & architecture docs"), h.span.children("→")),
                      h.a
                        .attr("href", "https://github.com/acoyfellow/spore")
                        .attr("target", "_blank")
                        .attr("rel", "noopener noreferrer")
                        .class(
                          "inline-flex items-center justify-between text-xs text-[#4e6154] dark:text-[#8aa391] hover:text-[#0e1711] dark:hover:text-[#ecfdf2] hover:underline underline-offset-4 no-underline"
                        )
                        .children(h.span.children("Fork acoyfellow/spore"), h.span.children("↗"))
                    )
                )
            )
        ),
      siteFooter(h)
    );
};
