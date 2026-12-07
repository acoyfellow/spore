import type { Html } from "effect/ui/html";

export interface SemguardViolation {
  readonly rule: string;
  readonly severity: string;
  readonly summary: string;
  readonly file: string;
  readonly line: number;
  readonly bindings: Record<string, unknown>;
}

export interface SemguardCheckResult {
  readonly ok: boolean;
  readonly passed: boolean;
  readonly violations: ReadonlyArray<SemguardViolation>;
  readonly counts: { readonly errors: number; readonly warnings: number; readonly baselined: number };
  readonly symbols: number;
  readonly facts: number;
  readonly timingsMs: { readonly total?: number; readonly extract?: number; readonly evaluate?: number } | null;
}

export interface SemguardState {
  readonly running: boolean;
  readonly customRule: string;
  readonly error: string | null;
  readonly data: {
    readonly ok: boolean;
    readonly verdict: string;
    readonly wallMs: number;
    readonly baseline: SemguardCheckResult;
    readonly shadowGate: {
      readonly violatingEdit: {
        readonly gateVerdict: string | null;
        readonly rolledBack: boolean;
        readonly workspaceRestored: boolean;
        readonly semguard: SemguardCheckResult | null;
        readonly kwtelSyscalls: number;
      };
      readonly cleanEdit: {
        readonly gateVerdict: string | null;
        readonly rolledBack: boolean;
        readonly workspaceCommitted: boolean;
        readonly semguard: SemguardCheckResult | null;
        readonly kwtelSyscalls: number;
        readonly receipt: {
          readonly index: number | null;
          readonly entryHash: string | null;
          readonly signature: string | null;
        } | null;
      };
    };
    readonly tournament: {
      readonly winner: string | null;
      readonly candidates: ReadonlyArray<{
        readonly id: string;
        readonly disqualified: boolean;
        readonly reasons: readonly string[];
        readonly semguardViolations: number;
        readonly syscalls: number;
        readonly datalogMs: number;
      }>;
    };
  } | null;
}

export const DEFAULT_SEMGUARD_RULE_UI = `% Only app::config may read environment variables.
ref(From, To, _, File, Line), startsWith(To, "std::env::var"), !within(From, "app::config")
`;

export const INITIAL_SEMGUARD_STATE: SemguardState = {
  running: false,
  customRule: DEFAULT_SEMGUARD_RULE_UI,
  error: null,
  data: null,
};

export function renderSemguardStage<Msg>(
  h: Html.H<Msg>,
  state: SemguardState,
  actions: {
    readonly onRun: Msg;
    readonly onChangeRule: (rule: string) => Msg;
  }
) {
  const d = state.data;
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
                  h.span.class("text-[11px] font-mono uppercase tracking-wider px-2 py-0.5 bg-[#16a34a]/10 dark:bg-[#84ff4e]/15 text-[#15803d] dark:text-[#84ff4e] font-semibold").children("semguard 0.1.0 · Datalog"),
                  h.a
                    .attr("href", ["https:", "", "semguard.leostera.dev", ""].join("/"))
                    .attr("target", "_blank")
                    .attr("rel", "noreferrer")
                    .class("inline-flex items-center min-h-6 text-[11px] font-mono underline underline-offset-2 text-[#15803d] dark:text-[#84ff4e] hover:opacity-80")
                    .children("semguard.leostera.dev ↗"),
                  h.a
                    .attr("href", ["https:", "", "github.com", "leostera", "semguard"].join("/"))
                    .attr("target", "_blank")
                    .attr("rel", "noreferrer")
                    .class("inline-flex items-center min-h-6 text-[11px] font-mono underline underline-offset-2 text-[#4e6154] dark:text-[#8aa391] hover:opacity-80")
                    .children("leostera/semguard ↗")
                ),
              h.h2.class("text-lg font-semibold tracking-tight").children("Whole-Program Datalog Commit Gate (semguard)"),
              h.p
                .class("text-xs text-[#4e6154] dark:text-[#8aa391] leading-relaxed")
                .children(
                  "Runs semguard inside Linux 7.3 before committing workspace edits. Violating custom Datalog invariants (env-chokepoint + architectural layers) automatically rolls back /workspace and disqualifies speculative tournament forks."
                )
            ),
          h.button
            .attr("type", "button")
            .attr("data-semguard-run", "1")
            .prop("disabled", state.running)
            .class("px-4 py-2 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#071109] hover:opacity-90 disabled:opacity-50 cursor-pointer")
            .on("click", actions.onRun)
            .children(state.running ? "Running Datalog Gate…" : "Run Datalog Gate + Tournament")
        ),

      state.error
        ? h.div.class("p-3 border border-red-500/40 bg-red-500/10 text-xs text-red-700 dark:text-red-300 font-mono").children(state.error)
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
                      h.span.class("text-[10px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("Gate Verdict"),
                      h.span
                        .class(d.ok ? "text-sm font-mono font-semibold text-[#15803d] dark:text-[#84ff4e]" : "text-sm font-mono font-semibold text-red-500")
                        .children(d.verdict),
                      h.span
                        .class("text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]")
                        .children(`${d.wallMs} ms total · ${d.baseline.symbols} symbols · ${d.baseline.facts} Datalog facts`)
                    ),
                  h.div
                    .class("p-3 border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] flex flex-col gap-1")
                    .children(
                      h.span.class("text-[10px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("Transactional Rollback"),
                      h.span.class("text-sm font-mono font-semibold text-amber-700 dark:text-amber-300").children(
                        d.shadowGate.violatingEdit.rolledBack ? "AUTO-ROLLED BACK" : "NOT ROLLED BACK"
                      ),
                      h.span
                        .class("text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]")
                        .children(
                          `${d.shadowGate.violatingEdit.semguard?.violations.length || 0} violations caught · clean edit committed`
                        )
                    ),
                  h.div
                    .class("p-3 border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] flex flex-col gap-1")
                    .children(
                      h.span.class("text-[10px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("Fork Tournament Winner"),
                      h.span.class("text-sm font-mono font-semibold text-[#15803d] dark:text-[#84ff4e]").children(d.tournament.winner || "none"),
                      h.span
                        .class("text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]")
                        .children("fork-violator disqualified by semguard_violation")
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
                          h.span.class("text-xs font-semibold").children("1. Violating Edit (env + layer breach)"),
                          h.span.class("text-[11px] font-mono font-semibold px-2 py-0.5 bg-red-500/15 text-red-700 dark:text-red-300").children(d.shadowGate.violatingEdit.gateVerdict || "BLOCKED")
                        ),
                      ...(d.shadowGate.violatingEdit.semguard?.violations || []).map((v, i) =>
                        h.div
                          .key(`${v.rule}-${i}`)
                          .class("text-[11px] font-mono p-2 border border-red-500/25 bg-white/80 dark:bg-[#070b08] flex flex-col gap-0.5")
                          .children(
                            h.span.class("font-semibold text-red-700 dark:text-red-300").children(`error[${v.rule}] · ${v.file}:${v.line}`),
                            h.span.class("text-[#4e6154] dark:text-[#8aa391]").children(v.summary)
                          )
                      ),
                      h.div
                        .class("text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]")
                        .children(
                          `Workspace restored=${d.shadowGate.violatingEdit.workspaceRestored ? "true" : "false"} · kwtel=${d.shadowGate.violatingEdit.kwtelSyscalls} syscalls`
                        )
                    ),
                  h.div
                    .class("p-4 border border-[#16a34a]/50 dark:border-[#84ff4e]/50 bg-[#16a34a]/5 dark:bg-[#84ff4e]/5 flex flex-col gap-2")
                    .children(
                      h.div
                        .class("flex items-center justify-between gap-2")
                        .children(
                          h.span.class("text-xs font-semibold").children("2. Clean Edit (config chokepoint)"),
                          h.span.class("text-[11px] font-mono font-semibold px-2 py-0.5 bg-[#16a34a]/15 dark:bg-[#84ff4e]/20 text-[#15803d] dark:text-[#84ff4e]").children(d.shadowGate.cleanEdit.gateVerdict || "PASSED")
                        ),
                      h.div
                        .class("text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391] flex flex-col gap-1")
                        .children(
                          h.span.children(`0 Datalog violations · committed=${d.shadowGate.cleanEdit.workspaceCommitted ? "true" : "false"}`),
                          h.span.children(`Datalog check time: ${d.shadowGate.cleanEdit.semguard?.timingsMs?.total ?? "?"} ms`),
                          h.span.children(`kwtel: ${d.shadowGate.cleanEdit.kwtelSyscalls} syscalls`),
                          d.shadowGate.cleanEdit.receipt
                            ? h.span.class("break-all").children(`Receipt #${d.shadowGate.cleanEdit.receipt.index} · hash=${(d.shadowGate.cleanEdit.receipt.entryHash || "").slice(0, 20)}…`)
                            : h.span.children("")
                        )
                    )
                ),

              h.div
                .class("p-3 border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] flex flex-col gap-1.5")
                .children(
                  h.span.class("text-[10px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("3. Parallel Speculative Fork Tournament (rankCandidates)"),
                  ...d.tournament.candidates.map((c) =>
                    h.div
                      .key(c.id)
                      .class("text-[11px] font-mono flex flex-wrap items-center justify-between gap-2 border-t border-[#cdd7c9]/50 dark:border-[#1e3024]/60 pt-1")
                      .children(
                        h.span.children(`${c.id} · ${c.semguardViolations} violations · ${c.datalogMs} ms · ${c.syscalls} syscalls`),
                        h.span
                          .class(c.disqualified ? "text-red-600 dark:text-red-400 font-semibold" : "text-[#15803d] dark:text-[#84ff4e] font-semibold")
                          .children(c.disqualified ? `DISQUALIFIED (${c.reasons.join(", ")})` : "WINNER")
                      )
                  )
                )
            )
        : h.div
            .class("p-4 border border-dashed border-[#cdd7c9] dark:border-[#1e3024] text-xs font-mono text-[#4e6154] dark:text-[#8aa391]")
            .children("Click 'Run Datalog Gate + Tournament' to run semguard 0.1.0 inside Linux 7.3, block & roll back a violating edit, commit a clean edit, and rank two parallel tournament forks."),

      h.div
        .class("border-t border-[#cdd7c9] dark:border-[#1e3024] pt-4 flex flex-col gap-2")
        .children(
          h.span.class("text-xs font-semibold").children("Custom Datalog Rule (.semguard/rules/env-chokepoint.dl)"),
          h.textarea
            .attr("aria-label", "Code or script editor")
            .attr("rows", "3")
            .class("w-full p-3 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a] dark:focus:border-[#84ff4e]")
            .prop("value", state.customRule)
            .on("input", ({ value }) => actions.onChangeRule(value))
        )
    );
}
