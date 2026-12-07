import type * as Html from "effect/ui/html/Html";
import { StickyScrollMount } from "../chat-scroll";

export interface TraceToolsState {
  readonly running: boolean;
  readonly mode: string;
  readonly error: string | null;
  readonly wallMs: number | null;
  readonly sequenceCompiler: {
    readonly pattern: string;
    readonly shellAvgMs: number;
    readonly compiledMs: number;
    readonly output: string;
    readonly speedupX: number;
  } | null;
  readonly loopBreaker: {
    readonly tripped: boolean;
    readonly repeatCount: number;
    readonly argv0?: string;
    readonly errnoClass?: string;
    readonly reason?: string;
  } | null;
  readonly skillGradients: {
    readonly lossFunction: string;
    readonly winner: { readonly id: string; readonly skill: string; readonly wallMs: number; readonly stdout: string };
    readonly candidates: ReadonlyArray<{
      readonly id: string;
      readonly skill: string;
      readonly box: string;
      readonly ok: boolean;
      readonly wallMs: number;
      readonly loss: number;
    }>;
  } | null;
  readonly report: {
    readonly totalEvents: number;
    readonly hotSequences: ReadonlyArray<{ readonly seq3Hmac: string; readonly label: string; readonly count: number; readonly avgWallMs: number; readonly score: number }>;
    readonly taintHeatmap: {
      readonly rows: ReadonlyArray<{ readonly taint: string; readonly target: string; readonly verdict: string; readonly count: number; readonly nearMiss: boolean }>;
      readonly recommendations: ReadonlyArray<{ readonly target: string; readonly taint: string; readonly suggestedRule: string }>;
    };
    readonly flamegraph: ReadonlyArray<{ readonly boxId: string; readonly events: number; readonly totalWallMs: number; readonly errors: number; readonly widthPct: number }>;
    readonly recent: ReadonlyArray<{ readonly seq_no: number; readonly kind: string; readonly argv0: string; readonly verdict: string; readonly errno_class: string; readonly wall_ms: number; readonly seq3_hmac: string }>;
  } | null;
}

export const INITIAL_TRACES_STATE: TraceToolsState = {
  running: false,
  mode: "all",
  error: null,
  wallMs: null,
  sequenceCompiler: null,
  loopBreaker: null,
  skillGradients: null,
  report: null,
};

export function renderTracesStage<M>(
  h: Html.H<M>,
  st: TraceToolsState,
  opts: { onRun: (mode: string) => M }
) {
  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-wrap items-center justify-between gap-2")
      .children(
        h.div.class("flex flex-wrap items-center gap-1.5").children(
          ...(
            [
              ["all", "Run All 5 Trace Tools →"],
              ["sequence", "1. Hot-Sequence tcc Compiler"],
              ["loop", "2. Loop Circuit Breaker"],
              ["gradients", "5. Skill Gradients (3 DOs)"],
            ] as const
          ).map(([id, label]) =>
            h.button
              .key(`tr-${id}`)
              .attr("type", "button")
              .attr("disabled", st.running ? "true" : undefined)
              .class(
                id === "all"
                  ? "px-3.5 py-1.5 text-xs font-mono font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer"
                  : "px-2.5 py-1.5 text-xs font-mono border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] disabled:opacity-50 cursor-pointer"
              )
              .on("click", opts.onRun(id))
              .children(st.running && st.mode === id ? "Running…" : label)
          )
        ),
        h.span.class("text-[11px] font-mono text-[#677b6e]").children(
          st.wallMs !== null ? `spore_events v2 · ${st.wallMs}ms · 0 PII` : "Analytics Engine Schema v2 (19 blobs · 16 doubles · box_id index)"
        )
      ),

    st.error
      ? h.div.class("p-3 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300").children(st.error)
      : h.span.class("hidden").children(""),

    st.sequenceCompiler || st.loopBreaker || st.skillGradients
      ? h.div.class("grid grid-cols-1 md:grid-cols-3 gap-3 font-mono text-xs").children(
          st.sequenceCompiler
            ? h.div.class("border border-[#16a34a]/40 bg-white dark:bg-[#0b120d] p-3.5 flex flex-col gap-1.5").children(
                h.span.class("text-[10px] font-bold uppercase text-[#15803d] dark:text-[#84ff4e]").children("1. HOT-SEQUENCE TCC COMPILER"),
                h.span.class("text-[11px]").children(st.sequenceCompiler.pattern),
                h.span.class("text-[#4e6154] dark:text-[#8aa391] text-[11px]").children(
                  `Shell avg: ${st.sequenceCompiler.shellAvgMs}ms → Fused ELF: ${st.sequenceCompiler.compiledMs}ms (${st.sequenceCompiler.speedupX}×)`
                ),
                h.span.class("text-[10px] text-[#677b6e]").children(`Verified output: ${st.sequenceCompiler.output}`)
              )
            : h.span.class("hidden").children(""),
          st.loopBreaker
            ? h.div
                .class(
                  st.loopBreaker.tripped
                    ? "border border-amber-500/50 bg-amber-500/5 p-3.5 flex flex-col gap-1.5"
                    : "border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-3.5 flex flex-col gap-1.5"
                )
                .children(
                  h.span.class("text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300").children("2. LOOP CIRCUIT BREAKER"),
                  h.span.class("font-semibold").children(st.loopBreaker.tripped ? "TRIPPED · LOOP_FROZEN" : "HEALTHY"),
                  h.span.class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children(
                    st.loopBreaker.reason || "No thrashing command loops detected."
                  )
                )
            : h.span.class("hidden").children(""),
          st.skillGradients
            ? h.div.class("border border-[#16a34a]/40 bg-white dark:bg-[#0b120d] p-3.5 flex flex-col gap-1.5").children(
                h.span.class("text-[10px] font-bold uppercase text-[#15803d] dark:text-[#84ff4e]").children("5. SKILL GRADIENTS (AGENTDESCENT)"),
                h.span.class("font-semibold").children(`Winner: ${st.skillGradients.winner.id} (${st.skillGradients.winner.wallMs}ms)`),
                ...st.skillGradients.candidates.map((c) =>
                  h.div.key(`gr-${c.id}`).class("flex items-center justify-between text-[10px] text-[#4e6154] dark:text-[#8aa391]").children(
                    h.span.children(c.id),
                    h.span.children(`${c.wallMs}ms · ${c.ok ? "PASS" : "FAIL"}`)
                  )
                )
              )
            : h.span.class("hidden").children("")
        )
      : h.span.class("hidden").children(""),

    st.report
      ? h.div.class("grid grid-cols-1 lg:grid-cols-2 gap-3 font-mono text-xs").children(
          h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-3.5 flex flex-col gap-2").children(
            h.span.class("text-[10px] font-bold uppercase text-[#4e6154] dark:text-[#8aa391]").children(
              `3 & 4. FLAMEGRAPH + TAINT HEATMAP (${st.report.totalEvents} TRACES)`
            ),
            ...st.report.flamegraph.map((f) =>
              h.div.key(`fl-${f.boxId}`).class("flex flex-col gap-0.5").children(
                h.div.class("flex items-center justify-between text-[10px]").children(
                  h.span.children(`${f.boxId} (${f.events} ev)`),
                  h.span.children(`${f.totalWallMs}ms · ${f.errors} err`)
                ),
                h.div.class("h-2 bg-[#e4ece1] dark:bg-[#16241b] w-full").children(
                  h.div.attr("style", `width:${f.widthPct}%`).class("h-full bg-[#15803d] dark:bg-[#84ff4e]")
                )
              )
            ),
            st.report.taintHeatmap.rows.length > 0
              ? h.div.class("pt-2 border-t border-[#dce3d8] dark:border-[#1e3024] flex flex-col gap-1").children(
                  ...st.report.taintHeatmap.rows.slice(0, 5).map((r, i) =>
                    h.div.key(`hm-${i}`).class("flex items-center justify-between text-[10px]").children(
                      h.span.class("truncate").children(`${r.taint} × ${r.target}`),
                      h.span.class(r.nearMiss ? "text-amber-600 dark:text-amber-300 font-bold" : "text-[#677b6e]").children(
                        `${r.verdict} (${r.count})${r.nearMiss ? " NEAR-MISS" : ""}`
                      )
                    )
                  )
                )
              : h.span.class("hidden").children("")
          ),
          h.div
            .class("border border-[#dce3d8] dark:border-[#1e3024] bg-[#070b08] text-[#ecfdf2] p-3.5 flex flex-col gap-1.5 max-h-64 overflow-y-auto")
            .onMount(StickyScrollMount({ id: "traces-stream" }))
            .children(
              h.span.class("text-[10px] font-bold uppercase text-[#84ff4e]").children("LIVE SCHEMA V2 TRACE STREAM"),
              ...st.report.recent.slice(0, 15).map((e) =>
                h.div.key(`te-${e.seq_no}`).class("flex items-center justify-between gap-2 text-[10px] border-b border-[#1e3024]/60 pb-1").children(
                  h.span.class("truncate").children(`#${e.seq_no} ${e.kind} ${e.argv0 || ""} [${e.verdict}/${e.errno_class}]`),
                  h.span.class("text-[#8aa391] shrink-0").children(`${e.wall_ms}ms`)
                )
              )
            )
        )
      : h.div
          .class("border border-dashed border-[#cdd7c9] dark:border-[#1e3024] p-6 text-center text-xs font-mono text-[#556158] dark:text-[#8aa391]")
          .children("Click Run All 5 Trace Tools to exercise live Schema v2 Analytics Engine traces: hot-sequence tcc compilation, loop circuit breaking, taint heatmaps, flamegraphs, and 3-DO agentdescent skill gradients.")
  );
}
