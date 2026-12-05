import type { Html } from "effect/ui/html";

export interface PolyglotLangResult {
  readonly id: string;
  readonly name: string;
  readonly runtime: string;
  readonly source: string;
  readonly binPath: string;
  readonly binaryBytes: number | null;
  readonly exitCode: number;
  readonly ok: boolean;
  readonly execMs: number;
  readonly syscallsTotal: number;
  readonly syscallsUnique: number;
  readonly faults: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly agentRole: string;
}

export interface PolyglotPipeResult {
  readonly stages: ReadonlyArray<string>;
  readonly exitCode: number;
  readonly ok: boolean;
  readonly execMs: number;
  readonly syscallsTotal: number;
  readonly execveCount: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface PolyglotFieldNoteItem {
  readonly tier: string;
  readonly langs: string;
  readonly why: string;
}

export interface PolyglotState {
  readonly loading: boolean;
  readonly error: string | null;
  readonly wallMs: number | null;
  readonly results: ReadonlyArray<PolyglotLangResult>;
  readonly pipe: PolyglotPipeResult | null;
  readonly fieldNote: ReadonlyArray<PolyglotFieldNoteItem>;
}

export const INITIAL_POLYGLOT_STATE: PolyglotState = {
  loading: false,
  error: null,
  wallMs: null,
  results: [],
  pipe: null,
  fieldNote: [
    {
      tier: "Tier 1 — Core Agent Workhorses",
      langs: "QuickJS (JS), MicroPython, SQLite3, BusyBox sh",
      why: "Highest LLM first-shot accuracy, lowest syscall tax, zero JIT overhead. QuickJS handles JSON/MCP schemas cleanly; MicroPython covers Pythonic data shaping in 578 KB; SQLite3 gives agents deterministic relational storage and query verification.",
    },
    {
      tier: "Tier 2 — Embedded Specialist Power",
      langs: "Lua 5.4 (283 KB), Janet (789 KB), TinyCC (C)",
      why: "Lua is the smallest full scripting VM for sandboxed hooks and config filters. Janet ships a built-in PEG parser that beats fragile regexes for log/protocol extraction. TinyCC compiles and runs real ARM64 C repros in milliseconds.",
    },
    {
      tier: "Tier 3 — Prebuilt Static Tools",
      langs: "Static Rust (355 KB), Static Go (1.5 MB)",
      why: "Ship static musl/CGO=0 binaries via R2 lazy mounts instead of running heavy compilers in 64 MiB. Rust wins on footprint and zero-GC determinism; Go unlocks existing infra CLIs when pinned to GOMAXPROCS=1.",
    },
  ],
};

function fmtSize(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) {return "-";}
  if (bytes >= 1024 * 1024) {return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;}
  return `${Math.round(bytes / 1024)} KB`;
}

export const renderPolyglotStage = <M>(
  h: Html.H<M>,
  st: PolyglotState,
  onRun: () => M
) =>
  h.section
    .class("p-5 flex flex-col gap-5")
    .children(
      h.div
        .class("flex flex-wrap items-center justify-between gap-3")
        .children(
          h.div
            .class("flex flex-col gap-1")
            .children(
              h.span
                .class("text-[11px] uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e]")
                .children("Polyglot Hello Worlds · Static aarch64-linux-musl (jit: false, <=64 MiB)"),
              h.span
                .class("text-xs text-[#4e6154] dark:text-[#8aa391]")
                .children(
                  "Benchmarks 9 runtimes (sh, Lua 5.4, Rust, MicroPython, QuickJS, Janet, SQLite3, Go, TinyCC C) loaded lazily from R2 /opt/spore and proves a live 7-stage POSIX pipe."
                )
            ),
          h.button
            .attr("type", "button")
            .id("btn-run-polyglot")
            .class(
              "px-3.5 py-1.5 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 cursor-pointer"
            )
            .on("click", onRun())
            .children(st.loading ? "Benchmarking 9 languages + pipe…" : "Run 9-Language Benchmark + Pipe")
        ),
      st.error ? h.div.class("text-xs text-red-600 dark:text-red-400").children(st.error) : h.span.children(""),
      st.results.length > 0
        ? h.div
            .class("flex flex-col gap-3")
            .children(
              h.div
                .class("flex flex-wrap items-center justify-between gap-2 text-xs text-[#4e6154] dark:text-[#8aa391] tabular-nums")
                .children(
                  h.span
                    .class("font-semibold text-[#15803d] dark:text-[#84ff4e]")
                    .children(`${st.results.filter((r) => r.ok).length}/${st.results.length} languages passed inside one 64 MiB DO`),
                  h.span.children(`total wall ${st.wallMs}ms · 0 bytes added to Worker bundle (R2 lazy /opt/spore)`)
                ),
              h.div
                .class("overflow-x-auto border border-[#dce3d8] dark:border-[#1e3024]")
                .children(
                  h.table
                    .class("w-full text-left text-xs border-collapse tabular-nums")
                    .children(
                      h.thead
                        .class("bg-[#f5f7f3] dark:bg-[#070b08] border-b border-[#dce3d8] dark:border-[#1e3024] text-[10px] uppercase tracking-wider text-[#677b6e]")
                        .children(
                          h.tr.children(
                            h.th.class("px-3 py-2").children("Language"),
                            h.th.class("px-3 py-2").children("Source"),
                            h.th.class("px-3 py-2 text-right").children("Binary"),
                            h.th.class("px-3 py-2 text-right").children("execMs"),
                            h.th.class("px-3 py-2 text-right").children("Syscalls"),
                            h.th.class("px-3 py-2 text-right").children("Faults"),
                            h.th.class("px-3 py-2").children("Output")
                          )
                        ),
                      h.tbody
                        .class("divide-y divide-[#dce3d8] dark:divide-[#1e3024]")
                        .children(
                          ...st.results.map((r) =>
                            h.tr
                              .key(r.id)
                              .class(r.ok ? "" : "bg-red-500/10")
                              .children(
                                h.td.class("px-3 py-2 font-semibold whitespace-nowrap").children(r.name),
                                h.td.class("px-3 py-2 text-[#677b6e] whitespace-nowrap").children(r.source),
                                h.td.class("px-3 py-2 text-right whitespace-nowrap").children(fmtSize(r.binaryBytes)),
                                h.td.class("px-3 py-2 text-right whitespace-nowrap").children(`${r.execMs}ms`),
                                h.td.class("px-3 py-2 text-right whitespace-nowrap").children(`${r.syscallsTotal} (${r.syscallsUnique})`),
                                h.td.class("px-3 py-2 text-right whitespace-nowrap").children(String(r.faults)),
                                h.td
                                  .class("px-3 py-2 font-mono text-[11px] max-w-[260px] truncate")
                                  .children(r.ok ? r.stdout : r.stderr || `exit ${r.exitCode}`)
                              )
                          )
                        )
                    )
                )
            )
        : h.div
            .class("text-xs text-[#677b6e] py-1")
            .children("Click “Run 9-Language Benchmark + Pipe” to measure live binary size, execMs, kwtel syscalls, and a 7-stage POSIX pipe."),
      st.pipe
        ? h.div
            .class(
              st.pipe.ok
                ? "p-4 border border-emerald-500/40 bg-emerald-500/5 flex flex-col gap-2"
                : "p-4 border border-red-500/50 bg-red-500/10 flex flex-col gap-2"
            )
            .children(
              h.div
                .class("flex flex-wrap items-center justify-between gap-2 text-xs")
                .children(
                  h.span
                    .class(st.pipe.ok ? "font-semibold text-emerald-700 dark:text-[#84ff4e]" : "font-semibold text-red-700 dark:text-red-400")
                    .children(`Cross-Language POSIX Pipe: ${st.pipe.stages.join(" → ")}`),
                  h.span
                    .class("text-[#677b6e] tabular-nums")
                    .children(`${st.pipe.execMs}ms · ${st.pipe.syscallsTotal} syscalls · ${st.pipe.execveCount} execves`)
                ),
              h.pre
                .class("p-3 text-[11px] font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#dce3d8] dark:border-[#1e3024] overflow-x-auto")
                .children(st.pipe.ok ? st.pipe.stdout : st.pipe.stderr || "(pipe failed)")
            )
        : h.span.children(""),
      h.div
        .class("border-t border-[#dce3d8] dark:border-[#1e3024] pt-4 flex flex-col gap-2.5")
        .children(
          h.span
            .class("text-[11px] uppercase tracking-widest text-[#4e6154] dark:text-[#8aa391]")
            .children("Field Note · Strongest Languages for Real Agents in 64 MiB"),
          h.div
            .class("grid grid-cols-1 md:grid-cols-3 gap-3")
            .children(
              ...st.fieldNote.map((note) =>
                h.div
                  .key(note.tier)
                  .class("p-3.5 border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3]/60 dark:bg-[#070b08] flex flex-col gap-1.5 text-xs")
                  .children(
                    h.span.class("font-semibold text-[#15803d] dark:text-[#84ff4e]").children(note.tier),
                    h.span.class("text-[11px] font-mono").children(note.langs),
                    h.p.class("text-[11px] text-[#4e6154] dark:text-[#8aa391] leading-relaxed").children(note.why)
                  )
              )
            )
        )
    );
