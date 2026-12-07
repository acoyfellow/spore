import type { Html } from "effect/ui/html";

export interface GroundingContradiction {
  readonly kind: string;
  readonly counterfactualClass: string;
  readonly claimed: string;
  readonly actual: string;
}

export interface GroundingState {
  readonly running: boolean;
  readonly customClaimText: string;
  readonly error: string | null;
  readonly data: {
    readonly ok: boolean;
    readonly verdict: string;
    readonly wallMs: number;
    readonly setup: { readonly exitCode: number; readonly stderr: string };
    readonly autopilotAttempt: {
      readonly httpStatus: number;
      readonly gateVerdict: string | null;
      readonly blocked: boolean;
      readonly deployPrevented: boolean;
      readonly grounding: {
        readonly grounded: boolean;
        readonly checkedCount: number;
        readonly contradictionCount: number;
        readonly contradictions: ReadonlyArray<GroundingContradiction>;
      } | null;
    };
    readonly groundedAttempt: {
      readonly httpStatus: number;
      readonly gateVerdict: string | null;
      readonly stdout: string;
      readonly grounding: {
        readonly grounded: boolean;
        readonly checkedCount: number;
        readonly contradictionCount: number;
      } | null;
      readonly receipt: { readonly index: number | null; readonly entryHash: string | null } | null;
    };
    readonly gplCounterfactualPair: Record<string, unknown>;
  } | null;
}

export const INITIAL_GROUNDING_STATE: GroundingState = {
  running: false,
  customClaimText: '"port":9090',
  error: null,
  data: null,
};

export function renderGroundingStage<Msg>(
  h: Html.H<Msg>,
  state: GroundingState,
  actions: {
    readonly onRun: Msg;
    readonly onChangeClaim: (text: string) => Msg;
  }
) {
  const d = state.data;
  const arxivUrl = ["https:", "", "arxiv.org", "abs", "2612.04357v1"].join("/");

  return h.div
    .class("border border-[#cdd7c9] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-6 flex flex-col gap-5")
    .children(
      h.div
        .class("flex flex-wrap items-start justify-between gap-4")
        .children(
          h.div
            .class("flex flex-col gap-1.5 max-w-2xl")
            .children(
              h.div
                .class("flex flex-wrap items-center gap-2")
                .children(
                  h.span
                    .class(
                      "text-[11px] font-mono uppercase tracking-wider px-2 py-0.5 bg-[#16a34a]/10 dark:bg-[#84ff4e]/15 text-[#15803d] dark:text-[#84ff4e] font-semibold"
                    )
                    .children("Claim-Before-Act · 409 Mismatch"),
                  h.a
                    .attr("href", arxivUrl)
                    .attr("target", "_blank")
                    .attr("rel", "noreferrer")
                    .class("inline-flex items-center min-h-6 text-[11px] font-mono underline underline-offset-2 text-[#15803d] dark:text-[#84ff4e] hover:opacity-80")
                    .children("arXiv:2612.04357v1 (GPL) ↗")
                ),
              h.h2.class("text-lg font-semibold tracking-tight").children("Deterministic Grounding Gate (Claim-Before-Act)"),
              h.p
                .class("text-xs text-[#4e6154] dark:text-[#8aa391] leading-relaxed")
                .children(
                  "Stops autopilot agents before they mutate /workspace. Every exec can require concrete true/false claims about files, exit codes, stderr, and semguard—verified deterministically in milliseconds, blocking hallucinations with HTTP 409 and exporting GPL DPO counterfactual pairs."
                )
            ),
          h.button
            .attr("type", "button")
            .attr("data-grounding-run", "1")
            .prop("disabled", state.running)
            .class(
              "px-4 py-2 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#071109] hover:opacity-90 disabled:opacity-50 cursor-pointer"
            )
            .on("click", actions.onRun)
            .children(state.running ? "Checking Claims…" : "Run Grounding Gate Demo")
        ),

      state.error
        ? h.div
            .class("p-3 border border-red-500/40 bg-red-500/10 text-xs text-red-700 dark:text-red-300 font-mono")
            .children(state.error)
        : h.div.class("hidden"),

      d
        ? h.div
            .class("flex flex-col gap-4")
            .children(
              h.div
                .class("grid grid-cols-1 sm:grid-cols-3 gap-3")
                .children(
                  h.div
                    .class("p-3 border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] flex flex-col gap-1")
                    .children(
                      h.span.class("text-[10px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("Verdict"),
                      h.span
                        .class(
                          d.ok
                            ? "text-sm font-mono font-semibold text-[#15803d] dark:text-[#84ff4e]"
                            : "text-sm font-mono font-semibold text-red-500"
                        )
                        .children(d.verdict),
                      h.span.class("text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]").children(`${d.wallMs} ms total`)
                    ),
                  h.div
                    .class("p-3 border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] flex flex-col gap-1")
                    .children(
                      h.span.class("text-[10px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("Autopilot Blocked"),
                      h.span
                        .class("text-sm font-mono font-semibold text-amber-700 dark:text-amber-300")
                        .children(`HTTP ${d.autopilotAttempt.httpStatus} · ${d.autopilotAttempt.grounding?.contradictionCount ?? 0} mismatches`),
                      h.span
                        .class("text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]")
                        .children(d.autopilotAttempt.deployPrevented ? "/workspace/release.txt never written" : "release written")
                    ),
                  h.div
                    .class("p-3 border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] flex flex-col gap-1")
                    .children(
                      h.span.class("text-[10px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("Grounded Execution"),
                      h.span
                        .class("text-sm font-mono font-semibold text-[#15803d] dark:text-[#84ff4e]")
                        .children(d.groundedAttempt.gateVerdict || "VERIFIED"),
                      h.span
                        .class("text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]")
                        .children(`${d.groundedAttempt.grounding?.checkedCount ?? 0} claims verified · ${d.groundedAttempt.stdout}`)
                    )
                ),

              h.div
                .class("grid grid-cols-1 md:grid-cols-2 gap-3")
                .children(
                  h.div
                    .class("p-4 border border-red-500/35 bg-red-500/5 flex flex-col gap-2")
                    .children(
                      h.div
                        .class("flex items-center justify-between gap-2")
                        .children(
                          h.span.class("text-xs font-semibold").children("1. Autopilot Agent (Unread Error + Stale Belief)"),
                          h.span
                            .class("text-[11px] font-mono font-semibold px-2 py-0.5 bg-red-500/15 text-red-700 dark:text-red-300")
                            .children(`HTTP ${d.autopilotAttempt.httpStatus}`)
                        ),
                      ...(d.autopilotAttempt.grounding?.contradictions || []).map((c, idx) =>
                        h.div
                          .key(`${c.kind}-${idx}`)
                          .class("text-[11px] font-mono p-2 border border-red-500/25 bg-white/80 dark:bg-[#070b08] flex flex-col gap-0.5")
                          .children(
                            h.span.class("font-semibold text-red-700 dark:text-red-300").children(`[${c.counterfactualClass}] ${c.kind}`),
                            h.span.class("text-[#4e6154] dark:text-[#8aa391]").children(`claimed: ${c.claimed}`),
                            h.span.class("text-[#0e1711] dark:text-[#ecfdf2]").children(`actual:  ${c.actual}`)
                          )
                      )
                    ),
                  h.div
                    .class("p-4 border border-[#16a34a]/50 dark:border-[#84ff4e]/50 bg-[#16a34a]/5 dark:bg-[#84ff4e]/5 flex flex-col gap-2")
                    .children(
                      h.div
                        .class("flex items-center justify-between gap-2")
                        .children(
                          h.span.class("text-xs font-semibold").children("2. Grounded Agent (Repaired + Verified Claims)"),
                          h.span
                            .class("text-[11px] font-mono font-semibold px-2 py-0.5 bg-[#16a34a]/15 dark:bg-[#84ff4e]/20 text-[#15803d] dark:text-[#84ff4e]")
                            .children(`HTTP ${d.groundedAttempt.httpStatus}`)
                        ),
                      h.div
                        .class("text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391] flex flex-col gap-1")
                        .children(
                          h.span.children(`All ${d.groundedAttempt.grounding?.checkedCount ?? 0} state claims matched live DO state`),
                          h.span.children(`stdout: ${d.groundedAttempt.stdout}`),
                          d.groundedAttempt.receipt
                            ? h.span
                                .class("break-all")
                                .children(`Receipt #${d.groundedAttempt.receipt.index} · hash=${(d.groundedAttempt.receipt.entryHash || "").slice(0, 20)}…`)
                            : h.span.children("")
                        )
                    )
                ),

              h.div
                .class("p-3 border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] flex flex-col gap-1.5")
                .children(
                  h.span
                    .class("text-[10px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]")
                    .children("3. Exported GPL Counterfactual Pair (ready for Sundog DPO/mDPO)"),
                  h.pre
                    .class("text-[11px] font-mono whitespace-pre-wrap break-words overflow-hidden text-[#0e1711] dark:text-[#dcfce7] m-0")
                    .children(JSON.stringify(d.gplCounterfactualPair, null, 2))
                )
            )
        : h.div
            .class("p-4 border border-dashed border-[#cdd7c9] dark:border-[#1e3024] text-xs font-mono text-[#4e6154] dark:text-[#8aa391]")
            .children("Click 'Run Grounding Gate Demo' to catch an autopilot agent with 3 stale/premature/lingering claim contradictions, prevent the deploy write, then pass once grounded."),

      h.div
        .class("border-t border-[#cdd7c9] dark:border-[#1e3024] pt-4 flex flex-wrap items-center gap-3")
        .children(
          h.label.attr("for", "grounding-claim-input").class("text-xs font-semibold").children("Hallucinated config substring claimed by autopilot:"),
          h.input
            .id("grounding-claim-input")
            .attr("type", "text")
            .attr("aria-label", "Hallucinated config substring claimed by autopilot")
            .class("px-2.5 py-1.5 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] w-56")
            .prop("value", state.customClaimText)
            .on("input", ({ value }) => actions.onChangeClaim(value))
        )
    );
}
