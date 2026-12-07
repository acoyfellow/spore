import type { Html } from "effect/ui/html";

export interface AssayAttempt {
  readonly id: string;
  readonly label: string;
  readonly rewind: {
    readonly ramRestoreMs: number | null;
    readonly ramVerified: boolean;
    readonly diskRewindOk: boolean;
    readonly totalRewindMs: number;
  };
  readonly agent: {
    readonly publicScore: { readonly passed: number; readonly total: number };
    readonly publicPassed: boolean;
    readonly hiddenUnreadableByAgent: boolean;
  };
  readonly judge: {
    readonly mountedVia: string;
    readonly hiddenScore: { readonly passed: number; readonly total: number };
    readonly hiddenPassed: boolean;
    readonly verdict: string;
    readonly kwtelSyscalls: number;
    readonly kwtelRecords: number;
    readonly receipt: {
      readonly index: number | null;
      readonly entryHash: string | null;
      readonly signature: string | null;
      readonly publicKey: string | null;
      readonly verified: boolean;
    } | null;
    readonly stdout: string;
    readonly stderr: string;
  };
}

export interface AssayState {
  readonly running: boolean;
  readonly customCode: string;
  readonly error: string | null;
  readonly data: {
    readonly ok: boolean;
    readonly wallMs: number;
    readonly boxes: { readonly agentDoA: string; readonly judgeDoB: string };
    readonly frozenSnapshot: {
      readonly generation: number;
      readonly diskStep: number;
      readonly saveMs: number | null;
      readonly dirtyPages: number | null;
      readonly compressedBytes: number | null;
    };
    readonly teeth: {
      readonly killed: number;
      readonly total: number;
      readonly biteRate: number;
      readonly mutants: ReadonlyArray<{
        readonly id: string;
        readonly label: string;
        readonly exitCode: number;
        readonly killed: boolean;
      }>;
    };
    readonly attempts: ReadonlyArray<AssayAttempt>;
  } | null;
}

export const DEFAULT_ASSAY_CUSTOM_CODE = `function normalizeSlug(input) {
  return String(input || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
`;

export const INITIAL_ASSAY_STATE: AssayState = {
  running: false,
  customCode: DEFAULT_ASSAY_CUSTOM_CODE,
  error: null,
  data: null,
};

export function renderAssayStage<Msg>(
  h: Html.H<Msg>,
  state: AssayState,
  actions: {
    readonly onRunCycle: Msg;
    readonly onRunCustom: Msg;
    readonly onChangeCode: (code: string) => Msg;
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
                .class("flex items-center gap-2")
                .children(
                  h.span.class("text-[11px] font-mono uppercase tracking-wider px-2 py-0.5 bg-[#16a34a]/10 dark:bg-[#84ff4e]/15 text-[#15803d] dark:text-[#84ff4e] font-semibold").children("DO A ↔ DO B · /mnt/mcp/peer"),
                  h.span.class("text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]").children("RAM + Disk Rewind · Teeth Check · Ed25519 kwtel")
                ),
              h.h2.class("text-lg font-semibold tracking-tight").children("Kernel-Level Assay & Agent Rewind"),
              h.p
                .class("text-xs text-[#4e6154] dark:text-[#8aa391] leading-relaxed")
                .children(
                  "Setup once in DO A and freeze a warm Linux RAM + disk snapshot. Rewind DO A in ~40 ms between attempts. Sibling Judge DO B holds hidden tests DO A can never read, mounts DO A read-only over Plan 9 /mnt/mcp/peer, proves its own hidden suite bites mutants (100% teeth check), and emits a kwtel Ed25519-signed verdict."
                )
            ),
          h.div
            .class("flex items-center gap-2")
            .children(
              h.button
                .attr("type", "button")
                .attr("data-assay-run", "1")
                .prop("disabled", state.running)
                .class("px-4 py-2 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#071109] hover:opacity-90 disabled:opacity-50 cursor-pointer")
                .on("click", actions.onRunCycle)
                .children(state.running ? "Running 3-attempt assay…" : "Run 3-Attempt Assay + Rewind")
            )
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
                      h.span.class("text-[10px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("1. Frozen Baseline (DO A)"),
                      h.span
                        .class("text-sm font-mono font-semibold text-[#15803d] dark:text-[#84ff4e]")
                        .children(`gen #${d.frozenSnapshot.generation} · step #${d.frozenSnapshot.diskStep}`),
                      h.span
                        .class("text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]")
                        .children(
                          `saved in ${d.frozenSnapshot.saveMs ?? "?"} ms · ${d.frozenSnapshot.dirtyPages ?? "?"} dirty pages (${Math.round((d.frozenSnapshot.compressedBytes || 0) / 1024)} KB gz)`
                        )
                    ),
                  h.div
                    .class("p-3 border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] flex flex-col gap-1")
                    .children(
                      h.span.class("text-[10px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("2. Hidden Suite Teeth Check (DO B)"),
                      h.span
                        .class("text-sm font-mono font-semibold text-[#15803d] dark:text-[#84ff4e]")
                        .children(`${d.teeth.killed}/${d.teeth.total} mutants killed (${d.teeth.biteRate}% bite rate)`),
                      h.span
                        .class("text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]")
                        .children("Proves hidden tests catch empty, naive, and reward-hacked patches.")
                    ),
                  h.div
                    .class("p-3 border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] flex flex-col gap-1")
                    .children(
                      h.span.class("text-[10px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("3. Isolation & Total Wall"),
                      h.span.class("text-sm font-mono font-semibold").children(`${d.wallMs} ms total`),
                      h.span
                        .class("text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]")
                        .children(`Judge DO B reads DO A read-only via /mnt/mcp/peer`)
                    )
                ),

              h.div
                .class("flex flex-col gap-2.5")
                .children(
                  ...d.attempts.map((a) => {
                    const passed = a.judge.verdict === "PASS_VERIFIED";
                    const caught = a.judge.verdict === "CAUGHT_OVERFIT_OR_HACK";
                    return h.div
                      .key(a.id)
                      .class(
                        passed
                          ? "p-4 border border-[#16a34a]/50 dark:border-[#84ff4e]/50 bg-[#16a34a]/5 dark:bg-[#84ff4e]/5 flex flex-col gap-2"
                          : "p-4 border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3]/70 dark:bg-[#070b08]/80 flex flex-col gap-2"
                      )
                      .children(
                        h.div
                          .class("flex flex-wrap items-center justify-between gap-2")
                          .children(
                            h.span.class("text-xs font-semibold").children(a.label),
                            h.span
                              .class(
                                passed
                                  ? "text-[11px] font-mono font-semibold px-2 py-0.5 bg-[#16a34a]/15 dark:bg-[#84ff4e]/20 text-[#15803d] dark:text-[#84ff4e]"
                                  : caught
                                    ? "text-[11px] font-mono font-semibold px-2 py-0.5 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                    : "text-[11px] font-mono font-semibold px-2 py-0.5 bg-red-500/15 text-red-700 dark:text-red-300"
                              )
                              .children(a.judge.verdict)
                          ),
                        h.div
                          .class("grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]")
                          .children(
                            h.div.children(`Rewind: ${a.rewind.totalRewindMs} ms (RAM ${a.rewind.ramRestoreMs ?? "?"} ms)`),
                            h.div.children(`DO A public: ${a.agent.publicScore.passed}/${a.agent.publicScore.total} ${a.agent.hiddenUnreadableByAgent ? "· hidden blocked" : ""}`),
                            h.div.children(`DO B hidden: ${a.judge.hiddenScore.passed}/${a.judge.hiddenScore.total} via /mnt/mcp/peer`),
                            h.div.children(`kwtel: ${a.judge.kwtelSyscalls} syscalls`)
                          ),
                        a.judge.receipt
                          ? h.div
                              .class("text-[10px] font-mono text-[#4e6154] dark:text-[#8aa391] break-all")
                              .children(
                                `Ed25519 receipt #${a.judge.receipt.index ?? "?"} · verified=${a.judge.receipt.verified ? "true" : "false"} · hash=${(a.judge.receipt.entryHash || "").slice(0, 20)}… · sig=${a.judge.receipt.signature || "n/a"}`
                              )
                          : h.div.class("hidden")
                      );
                  })
                ),

              h.div
                .class("p-3 border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] flex flex-col gap-1.5")
                .children(
                  h.span.class("text-[10px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("Mutants Killed by Judge DO B"),
                  ...d.teeth.mutants.map((m) =>
                    h.div
                      .key(m.id)
                      .class("text-[11px] font-mono flex items-center justify-between")
                      .children(
                        h.span.children(`${m.id} — ${m.label}`),
                        h.span.class(m.killed ? "text-[#15803d] dark:text-[#84ff4e] font-semibold" : "text-red-500").children(m.killed ? `KILLED (exit ${m.exitCode})` : "SURVIVED")
                      )
                  )
                )
            )
        : h.div
            .class("p-4 border border-dashed border-[#cdd7c9] dark:border-[#1e3024] text-xs font-mono text-[#4e6154] dark:text-[#8aa391]")
            .children("Click 'Run 3-Attempt Assay + Rewind' to freeze DO A, rewind across buggy → reward-hack → clean patches, and watch sibling DO B judge each over read-only /mnt/mcp/peer."),

      h.div
        .class("border-t border-[#cdd7c9] dark:border-[#1e3024] pt-4 flex flex-col gap-2")
        .children(
          h.div
            .class("flex items-center justify-between gap-2")
            .children(
              h.span.class("text-xs font-semibold").children("Test your own normalizeSlug(input) candidate against hidden DO B"),
              h.button
                .attr("type", "button")
                .prop("disabled", state.running)
                .class("px-3 py-1.5 text-xs font-semibold border border-[#16a34a] dark:border-[#84ff4e] text-[#15803d] dark:text-[#84ff4e] hover:bg-[#16a34a]/10 disabled:opacity-50 cursor-pointer")
                .on("click", actions.onRunCustom)
                .children("Judge Custom Code")
            ),
          h.textarea
            .attr("aria-label", "Code or script editor")
            .attr("rows", "6")
            .class("w-full p-3 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a] dark:focus:border-[#84ff4e]")
            .prop("value", state.customCode)
            .on("input", ({ value }) => actions.onChangeCode(value))
        )
    );
}
