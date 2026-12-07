import type { Html } from "effect/ui/html";

export interface RegretOutboxEntry {
  readonly id: string;
  readonly server: string;
  readonly tool: string;
  readonly args: Record<string, unknown>;
}

export interface RegretBranchResult {
  readonly id: string;
  readonly label: string;
  readonly intent: string;
  readonly risk: string;
  readonly forkBox: string;
  readonly ok: boolean;
  readonly blocked: boolean;
  readonly syscalls: number;
  readonly execMs: number;
  readonly wallMs: number;
  readonly outbox: ReadonlyArray<RegretOutboxEntry>;
  readonly intentHash: string;
  readonly status: string;
}

export interface RegretSettledResult {
  readonly winnerId: string;
  readonly settled: ReadonlyArray<{
    readonly id: string;
    readonly server: string;
    readonly tool: string;
    readonly settled: boolean;
    readonly ok?: boolean;
    readonly callMs?: number;
    readonly outputPreview?: string;
    readonly error?: string;
  }>;
  readonly nonEventProofs: ReadonlyArray<{
    readonly branchId: string;
    readonly status: string;
    readonly proofHash: string;
  }>;
}

export interface RegretStageState {
  readonly loading: boolean;
  readonly settling: boolean;
  readonly error: string | null;
  readonly wallMs: number | null;
  readonly branches: ReadonlyArray<RegretBranchResult>;
  readonly settled: RegretSettledResult | null;
}

export interface CrashCaseResult {
  readonly attackId: string;
  readonly label: string;
  readonly grade: "PASS" | "WARN" | "FAIL";
  readonly reason: string;
  readonly durationMs: number;
  readonly isError: boolean;
  readonly preview: string;
}

export interface CrashToolReport {
  readonly tool: string;
  readonly description: string;
  readonly cases: ReadonlyArray<CrashCaseResult>;
}

export interface CrashStageState {
  readonly url: string;
  readonly loading: boolean;
  readonly error: string | null;
  readonly wallMs: number | null;
  readonly discoveredTools: number;
  readonly summary: {
    readonly pass: number;
    readonly warn: number;
    readonly fail: number;
    readonly total: number;
    readonly score: number;
  } | null;
  readonly reportHash: string | null;
  readonly tools: ReadonlyArray<CrashToolReport>;
}

export interface ToolShedStageState {
  readonly name: string;
  readonly source: string;
  readonly sampleInput: string;
  readonly publishing: boolean;
  readonly calling: boolean;
  readonly error: string | null;
  readonly published: {
    readonly name: string;
    readonly mcpName: string;
    readonly path: string;
    readonly deterministic: boolean;
    readonly scriptHash: string;
    readonly sampleOutput: string;
    readonly forks: ReadonlyArray<{
      readonly fork: number;
      readonly exitCode: number;
      readonly stdout: string;
      readonly execMs: number;
      readonly hash: string;
    }>;
  } | null;
  readonly lastCallResult: string | null;
}

export const INITIAL_REGRET_STATE: RegretStageState = {
  loading: false,
  settling: false,
  error: null,
  wallMs: null,
  branches: [],
  settled: null,
};

export const INITIAL_CRASH_STATE: CrashStageState = {
  url: "https:" + "//docs.mcp.cloudflare.com/mcp",
  loading: false,
  error: null,
  wallMs: null,
  discoveredTools: 0,
  summary: null,
  reportHash: null,
  tools: [],
};

export const INITIAL_TOOLSHED_STATE: ToolShedStageState = {
  name: "word_stats",
  source: [
    "#!/bin/sh",
    "# description: Count lines, words, and bytes with uppercase preview",
    "# inputs: input",
    "# sample: spore turns shell pipes into mcp tools",
    String.raw`printf "%s" "$TOOL_INPUT" | awk '{w+=NF; c+=length($0)} END {printf "words=%d chars=%d\n", w, c}'`,
  ].join("\n"),
  sampleInput: "spore turns shell pipes into mcp tools",
  publishing: false,
  calling: false,
  error: null,
  published: null,
  lastCallResult: null,
};

export interface StageActions<M> {
  readonly onForkRegret: () => M;
  readonly onSettleRegret: (winnerId: string) => M;
  readonly onCrashUrlChange: (url: string) => M;
  readonly onRunCrashTest: () => M;
  readonly onToolShedField: (field: "name" | "source" | "sampleInput", value: string) => M;
  readonly onPublishToolShed: () => M;
  readonly onCallToolShedMcp: () => M;
}

const riskClass = (risk: string) => {
  if (risk === "SAFE") {return "text-[#15803d] dark:text-[#84ff4e] border-[#16a34a]/40 dark:border-[#84ff4e]/40";}
  if (risk === "CAUTION") {return "text-amber-700 dark:text-amber-300 border-amber-500/40";}
  return "text-red-700 dark:text-red-400 border-red-500/40";
};

const gradeClass = (grade: string) => {
  if (grade === "PASS") {return "text-[#15803d] dark:text-[#84ff4e] bg-[#16a34a]/10 dark:bg-[#84ff4e]/10";}
  if (grade === "WARN") {return "text-amber-700 dark:text-amber-300 bg-amber-500/10";}
  return "text-red-700 dark:text-red-400 bg-red-500/10";
};

export const renderRegretStage = <M>(
  h: Html.H<M>,
  state: RegretStageState,
  actions: StageActions<M>
) =>
  h.section
    .class("flex flex-col gap-4 px-4 py-4 border-b border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08]")
    .children(
      h.div
        .class("flex flex-wrap items-center justify-between gap-3")
        .children(
          h.div
            .class("flex flex-col gap-0.5")
            .children(
              h.span
                .class("text-[11px] uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e]")
                .children("The Regret Button · Speculative /mnt/mcp Outbox"),
              h.span
                .class("text-xs text-[#4e6154] dark:text-[#8aa391]")
                .children(
                  "Fork 5 isolated Durable Objects in speculative mode. Inspect every queued MCP call, then settle only one."
                )
            ),
          h.div
            .class("flex items-center gap-3")
            .children(
              state.wallMs !== null
                ? h.span
                    .class("text-xs tabular-nums text-[#4e6154] dark:text-[#8aa391]")
                    .children(`5 DOs forked in ${state.wallMs} ms`)
                : h.span.children(""),
              h.button
                .attr("type", "button")
                .id("btn-regret-fork")
                .class(
                  "px-3.5 py-1.5 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 cursor-pointer transition-opacity"
                )
                .on("click", actions.onForkRegret())
                .children(state.loading ? "forking 5 DOs…" : state.branches.length ? "re-fork 5 futures" : "fork 5 futures")
            )
        ),
      state.error
        ? h.div.class("text-xs text-red-600 dark:text-red-400").children(state.error)
        : h.span.children(""),
      state.branches.length === 0
        ? h.div
            .class("text-xs text-[#4e6154] dark:text-[#8aa391] py-3 border-t border-[#dce3d8] dark:border-[#1e3024]")
            .children("Click “fork 5 futures” to run 5 competing plans simultaneously without executing external side effects.")
        : h.div
            .class("grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3 pt-2 border-t border-[#dce3d8] dark:border-[#1e3024]")
            .children(
              ...state.branches.map((b) => {
                const isWinner = state.settled?.winnerId === b.id;
                const nonEvent = state.settled?.nonEventProofs.find((p) => p.branchId === b.id) || null;
                return h.div
                  .key(b.id)
                  .class(
                    isWinner
                      ? "min-w-0 flex flex-col justify-between gap-2.5 p-3 border border-[#16a34a] dark:border-[#84ff4e] bg-white/80 dark:bg-[#0b120d]"
                      : nonEvent
                        ? "min-w-0 flex flex-col justify-between gap-2.5 p-3 border border-[#dce3d8] dark:border-[#1e3024] opacity-55"
                        : "min-w-0 flex flex-col justify-between gap-2.5 p-3 border border-[#dce3d8] dark:border-[#1e3024] bg-white/60 dark:bg-[#0b120d]/70"
                  )
                  .children(
                    h.div
                      .class("flex flex-col gap-2")
                      .children(
                        h.div
                          .class("flex items-center justify-between gap-2")
                          .children(
                            h.span.class("text-xs font-semibold text-[#0e1711] dark:text-[#ecfdf2]").children(b.label),
                            h.span
                              .class(`text-[10px] px-1.5 py-0.5 border ${riskClass(b.risk)}`)
                              .children(b.risk)
                          ),
                        h.p.class("text-[11px] text-[#4e6154] dark:text-[#8aa391] m-0 leading-snug").children(b.intent),
                        h.div
                          .class("flex flex-col gap-1 text-[11px] font-mono border-t border-[#dce3d8] dark:border-[#1e3024] pt-2")
                          .children(
                            ...b.outbox.map((item) =>
                              h.div
                                .key(item.id)
                                .class("text-[#0e1711] dark:text-[#dcfce7] break-all")
                                .children(`→ ${item.server}/${item.tool}(${JSON.stringify(item.args).slice(0, 48)})`)
                            ),
                            b.outbox.length === 0
                              ? h.span.class("text-[#6f8978]").children("(no queued calls)")
                              : h.span.children("")
                          )
                      ),
                    h.div
                      .class("flex flex-col gap-2 pt-2 border-t border-[#dce3d8] dark:border-[#1e3024]")
                      .children(
                        h.span
                          .class("text-[10px] tabular-nums text-[#4e6154] dark:text-[#6f8978]")
                          .children(`${b.syscalls} syscalls · ${b.execMs} ms · #${b.intentHash.slice(0, 8)}`),
                        isWinner
                          ? h.span
                              .class("text-[11px] font-semibold text-[#15803d] dark:text-[#84ff4e]")
                              .children("settled live ✓")
                          : nonEvent
                            ? h.span
                                .class("text-[11px] text-[#4e6154] dark:text-[#8aa391]")
                                .children(`never happened ✓ #${nonEvent.proofHash.slice(0, 8)}`)
                            : h.button
                                .attr("type", "button")
                                .attr("data-settle", b.id)
                                .class(
                                  "w-full py-1 text-[11px] font-semibold border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] dark:hover:border-[#84ff4e] text-[#0e1711] dark:text-[#ecfdf2] cursor-pointer"
                                )
                                .on("click", actions.onSettleRegret(b.id))
                                .children(state.settling ? "settling…" : "settle this future")
                      )
                  );
              })
            ),
      state.settled
        ? h.div
            .class("text-xs border-l-2 border-[#16a34a] dark:border-[#84ff4e] pl-3 py-1 text-[#0e1711] dark:text-[#dcfce7]")
            .children(
              `Settled branch "${state.settled.winnerId}" (${state.settled.settled.length} live call${state.settled.settled.length === 1 ? "" : "s"}). ` +
                (state.settled.settled[0]?.outputPreview
                  ? `Live output: ${state.settled.settled[0].outputPreview.slice(0, 120)}`
                  : "Other branches sealed as signed non-events.")
            )
        : h.span.children("")
    );

export const renderCrashTestStage = <M>(
  h: Html.H<M>,
  state: CrashStageState,
  actions: StageActions<M>
) =>
  h.section
    .class("flex flex-col gap-4 px-4 py-4 border-b border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08]")
    .children(
      h.div
        .class("flex flex-col gap-1")
        .children(
          h.span
            .class("text-[11px] uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e]")
            .children("MCP Crash-Test Dummy · 6 Hostile Attack Classes"),
          h.span
            .class("text-xs text-[#4e6154] dark:text-[#8aa391]")
            .children(
              "Paste any public HTTPS Streamable HTTP MCP URL. Spore mounts it at /mnt/mcp/target and fuzzes its schemas for crashes, stack-trace leaks, and prompt-injection echoes."
            )
        ),
      h.div
        .class("flex flex-col sm:flex-row items-stretch sm:items-center gap-2")
        .children(
          h.input
            .attrs({ "aria-label": "https://docs.mcp.cloudflare.com/mcp", 
              type: "url",
              id: "crash-mcp-url",
              value: state.url,
              placeholder: "https://docs.mcp.cloudflare.com/mcp",
            })
            .class(
              "flex-1 px-3 py-1.5 text-xs bg-white dark:bg-[#0b120d] border border-[#cdd7c9] dark:border-[#1e3024] focus:border-[#16a34a] dark:focus:border-[#84ff4e] outline-none text-[#0e1711] dark:text-[#ecfdf2]"
            )
            .on("input", (ev) => actions.onCrashUrlChange(ev.value)),
          h.button
            .attr("type", "button")
            .id("btn-crash-run")
            .class(
              "px-4 py-1.5 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 cursor-pointer shrink-0"
            )
            .on("click", actions.onRunCrashTest())
            .children(state.loading ? "probing MCP…" : "crash test")
        ),
      state.error
        ? h.div.class("text-xs text-red-600 dark:text-red-400").children(state.error)
        : h.span.children(""),
      state.summary
        ? h.div
            .class("flex flex-col gap-3 pt-2 border-t border-[#dce3d8] dark:border-[#1e3024]")
            .children(
              h.div
                .class("flex flex-wrap items-center justify-between gap-3 text-xs")
                .children(
                  h.span
                    .class("font-semibold text-[#0e1711] dark:text-[#ecfdf2]")
                    .children(
                      `Score ${state.summary.score}/100 · ${state.summary.pass} pass · ${state.summary.warn} warn · ${state.summary.fail} fail`
                    ),
                  h.span
                    .class("text-[#4e6154] dark:text-[#8aa391] tabular-nums")
                    .children(
                      `${state.discoveredTools} tools discovered · ${state.wallMs ?? 0} ms · receipt #${state.reportHash ?? ""}`
                    )
                ),
              h.div
                .class("flex flex-col gap-3")
                .children(
                  ...state.tools.map((t) =>
                    h.div
                      .key(t.tool)
                      .class("flex flex-col gap-1.5 border-t border-[#dce3d8] dark:border-[#1e3024] pt-2")
                      .children(
                        h.code.class("text-xs font-semibold text-[#15803d] dark:text-[#84ff4e]").children(t.tool),
                        h.div
                          .class("grid grid-cols-1 sm:grid-cols-3 gap-1.5")
                          .children(
                            ...t.cases.map((c) =>
                              h.div
                                .key(c.attackId)
                                .class("flex items-center justify-between gap-2 px-2 py-1 text-[11px] border border-[#dce3d8] dark:border-[#1e3024]")
                                .children(
                                  h.span.class("truncate text-[#0e1711] dark:text-[#ecfdf2]").children(c.label),
                                  h.span.class(`px-1.5 py-0.5 text-[10px] font-semibold shrink-0 ${gradeClass(c.grade)}`).children(
                                    `${c.grade} · ${c.durationMs}ms`
                                  )
                                )
                            )
                          )
                      )
                  )
                )
            )
        : h.span.children("")
    );

export const renderToolShedStage = <M>(
  h: Html.H<M>,
  state: ToolShedStageState,
  actions: StageActions<M>
) =>
  h.section
    .class("flex flex-col gap-3 px-4 py-4 border-b border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08]")
    .children(
      h.div
        .class("flex flex-wrap items-center justify-between gap-2")
        .children(
          h.div
            .class("flex flex-col gap-0.5")
            .children(
              h.span
                .class("text-[11px] uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e]")
                .children("The Tool Shed · Shell One-Liners as Certified MCP Tools"),
              h.span
                .class("text-xs text-[#4e6154] dark:text-[#8aa391]")
                .children(
                  "Save a script to /workspace/tools/. Spore races 3 identical child DO forks to certify determinism before publishing shed_<name> on /mcp."
                )
            ),
          h.button
            .attr("type", "button")
            .id("btn-shed-publish")
            .class(
              "px-3.5 py-1.5 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 cursor-pointer shrink-0"
            )
            .on("click", actions.onPublishToolShed())
            .children(state.publishing ? "certifying across 3 DOs…" : "certify (3 DOs) & publish")
        ),
      h.div
        .class("grid grid-cols-1 md:grid-cols-12 gap-3")
        .children(
          h.div
            .class("md:col-span-4 flex flex-col gap-2")
            .children(
              h.label.attr("for", "shed-name").class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children("Tool name"),
              h.input
                .attrs({ type: "text", id: "shed-name", "aria-label": "Tool name", value: state.name })
                .class(
                  "px-2.5 py-1.5 text-xs bg-white dark:bg-[#0b120d] border border-[#cdd7c9] dark:border-[#1e3024] outline-none text-[#0e1711] dark:text-[#ecfdf2]"
                )
                .on("input", (ev) => actions.onToolShedField("name", ev.value)),
              h.label.attr("for", "shed-sample").class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children("Sample input"),
              h.input
                .attrs({ type: "text", id: "shed-sample", "aria-label": "Sample input", value: state.sampleInput })
                .class(
                  "px-2.5 py-1.5 text-xs bg-white dark:bg-[#0b120d] border border-[#cdd7c9] dark:border-[#1e3024] outline-none text-[#0e1711] dark:text-[#ecfdf2]"
                )
                .on("input", (ev) => actions.onToolShedField("sampleInput", ev.value))
            ),
          h.div
            .class("md:col-span-8 flex flex-col gap-1.5")
            .children(
              h.label.attr("for", "shed-source").class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children("Shell script (/workspace/tools/<name>.sh)"),
              h.textarea
                .attrs({ rows: "4", id: "shed-source", "aria-label": "Shell script source", value: state.source })
                .class(
                  "w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#0b120d] border border-[#cdd7c9] dark:border-[#1e3024] outline-none text-[#0e1711] dark:text-[#dcfce7]"
                )
                .on("input", (ev) => actions.onToolShedField("source", ev.value))
            )
        ),
      state.error
        ? h.div.class("text-xs text-red-600 dark:text-red-400").children(state.error)
        : h.span.children(""),
      state.published
        ? h.div
            .class("flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#dce3d8] dark:border-[#1e3024] text-xs")
            .children(
              h.div
                .class("flex flex-col gap-1")
                .children(
                  h.span
                    .class(
                      state.published.deterministic
                        ? "font-semibold text-[#15803d] dark:text-[#84ff4e]"
                        : "font-semibold text-red-600 dark:text-red-400"
                    )
                    .children(
                      state.published.deterministic
                        ? `CERTIFIED DETERMINISTIC ✓ · published as MCP tool "${state.published.mcpName}"`
                        : `DIVERGED ACROSS FORKS · refused publication`
                    ),
                  h.span
                    .class("text-[11px] text-[#4e6154] dark:text-[#8aa391] tabular-nums")
                    .children(
                      `3 forks: ${state.published.forks.map((f) => `#${f.hash.slice(0, 6)} (${f.execMs}ms)`).join(" · ")} → "${state.published.sampleOutput}"`
                    )
                ),
              state.published.deterministic
                ? h.button
                    .attr("type", "button")
                    .id("btn-shed-call")
                    .class(
                      "px-3 py-1 text-xs border border-[#16a34a] dark:border-[#84ff4e] text-[#15803d] dark:text-[#84ff4e] hover:bg-[#16a34a]/10 cursor-pointer"
                    )
                    .on("click", actions.onCallToolShedMcp())
                    .children(state.calling ? "calling via /mcp…" : `call ${state.published.mcpName} via /mcp`)
                : h.span.children("")
            )
        : h.span.children(""),
      state.lastCallResult
        ? h.pre
            .class("text-[11px] border-l-2 border-[#16a34a] dark:border-[#84ff4e] pl-3 py-1 text-[#0e1711] dark:text-[#dcfce7] overflow-x-auto m-0")
            .children(state.lastCallResult)
        : h.span.children("")
    );
