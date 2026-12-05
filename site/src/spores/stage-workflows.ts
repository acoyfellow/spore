import type * as Html from "effect/ui/html/Html";

export interface WorkflowStep {
  readonly id: string;
  readonly label: string;
  readonly status: string;
  readonly detail?: string;
  readonly wallMs?: number;
  readonly gate?: string;
}

export interface WorkflowCandidate {
  readonly id: string;
  readonly label: string;
  readonly engine: string;
  readonly box: string;
  readonly ok: boolean;
  readonly correct: boolean;
  readonly answer: string;
  readonly exitCode: number;
  readonly wallMs: number;
  readonly score?: number;
}

export interface WorkflowLabState {
  readonly running: boolean;
  readonly error: string | null;
  readonly runId: string | null;
  readonly status: string | null;
  readonly task: string;
  readonly steps: ReadonlyArray<WorkflowStep>;
  readonly candidates: ReadonlyArray<WorkflowCandidate>;
  readonly winnerId: string | null;
  readonly candidateDiff: string;
  readonly committedPath: string | null;
  readonly wallMs: number | null;
}

export const INITIAL_WORKFLOW_STATE: WorkflowLabState = {
  running: false,
  error: null,
  runId: null,
  status: null,
  task: "",
  steps: [],
  candidates: [],
  winnerId: null,
  candidateDiff: "",
  committedPath: null,
  wallMs: null,
};

const STEP_ACCENTS: Record<string, string> = {
  completed: "border-[#16a34a]/50 text-[#15803d] dark:text-[#84ff4e] bg-[#16a34a]/5",
  waiting: "border-amber-500/50 text-amber-700 dark:text-amber-300 bg-amber-500/5",
  rejected: "border-red-500/50 text-red-600 dark:text-red-300 bg-red-500/5",
  failed: "border-red-500/50 text-red-600 dark:text-red-300 bg-red-500/5",
};

function stepAccent(status: string) {
  return STEP_ACCENTS[status] || "border-[#dce3d8] dark:border-[#1e3024] text-[#4e6154] dark:text-[#8aa391]";
}

function statusBadge(status: string) {
  if (status === "completed") {return "DONE";}
  if (status === "waiting") {return "WAITING_FOR_HUMAN_EVENT";}
  if (status === "rejected") {return "REJECTED";}
  if (status === "failed") {return "FAILED";}
  return status.toUpperCase();
}

export function renderWorkflowsStage<M>(
  h: Html.H<M>,
  st: WorkflowLabState,
  opts: {
    onStart: () => M;
    onApprove: () => M;
    onReject: () => M;
  }
) {
  const paused = st.status === "waiting_for_event";
  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-wrap items-center justify-between gap-3")
      .children(
        h.div.class("flex flex-col gap-0.5").children(
          h.div.class("text-xs font-semibold").children(
            "Durable Multi-Step Workflow · 2 Parallel DO Forks + waitForEvent Human Gate"
          ),
          h.div.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children(
            "Seeds a spec, fans out two sibling Linux 7.3 Durable Objects, grades both artifacts, then pauses at WAITING_FOR_HUMAN_EVENT and never auto-merges."
          )
        ),
        h.button
          .id("btn-workflows-start")
          .attr("type", "button")
          .attr("disabled", st.running ? "true" : undefined)
          .class("px-4 py-2 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer")
          .on("click", opts.onStart())
          .children(st.running ? "Driving Workflow…" : "Start Durable Workflow →")
      ),

    st.error
      ? h.div.class("p-3 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300").children(st.error)
      : h.span.class("hidden").children(""),

    st.steps.length
      ? h.div.class("flex flex-col gap-3").children(
          h.div.class("flex flex-wrap items-center gap-1.5 font-mono text-[11px]").children(
            ...st.steps.map((entry, index) =>
              h.div
                .key(`wf-step-${entry.id}`)
                .class("flex items-center gap-1.5")
                .children(
                  h.div
                    .class(`border px-2.5 py-1.5 flex flex-col gap-0.5 min-w-[150px] ${stepAccent(entry.status)}`)
                    .children(
                      h.span.class("font-bold text-[10px] tracking-wide").children(statusBadge(entry.status)),
                      h.span.class("text-[10px] opacity-80").children(entry.label),
                      entry.wallMs !== undefined
                        ? h.span.class("text-[9px] opacity-60").children(`${entry.wallMs}ms`)
                        : h.span.class("hidden").children("")
                    ),
                  index < st.steps.length - 1
                    ? h.span.class("text-[#677b6e] dark:text-[#8aa391] px-0.5").children("→")
                    : h.span.class("hidden").children("")
                )
            )
          ),
          h.div.class("flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]").children(
            h.span.children(`runId: ${st.runId || "(none)"} · status: ${st.status || "(idle)"} · total ${st.wallMs ?? 0}ms`),
            st.committedPath
              ? h.span.class("text-[#15803d] dark:text-[#84ff4e]").children(`committed: ${st.committedPath}`)
              : h.span.class("hidden").children("")
          ),

          paused
            ? h.div
                .class("border border-amber-500/50 bg-amber-500/5 p-3.5 flex flex-wrap items-center justify-between gap-3")
                .children(
                  h.div.class("flex flex-col gap-0.5 font-mono text-xs").children(
                    h.span.class("font-bold text-amber-700 dark:text-amber-300").children("WAITING_FOR_HUMAN_EVENT"),
                    h.span.class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children(
                      "Step 4 is paused. The engine will not merge anything until a human resolves waitForEvent."
                    )
                  ),
                  h.div.class("flex items-center gap-2").children(
                    h.button
                      .id("btn-workflows-approve")
                      .attr("type", "button")
                      .attr("disabled", st.running ? "true" : undefined)
                      .class("px-3.5 py-2 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer")
                      .on("click", opts.onApprove())
                      .children("Approve & Merge"),
                    h.button
                      .id("btn-workflows-reject")
                      .attr("type", "button")
                      .attr("disabled", st.running ? "true" : undefined)
                      .class("px-3.5 py-2 text-xs font-semibold border border-red-500/60 text-red-600 dark:text-red-300 hover:bg-red-500/10 disabled:opacity-50 cursor-pointer")
                      .on("click", opts.onReject())
                      .children("Reject")
                  )
                )
            : h.span.class("hidden").children(""),

          st.candidates.length
            ? h.div.class("grid grid-cols-1 md:grid-cols-2 gap-3").children(
                ...st.candidates.map((candidate) =>
                  h.div
                    .key(`wf-candidate-${candidate.id}`)
                    .class(
                      `border p-3 flex flex-col gap-1.5 font-mono text-xs ${
                        candidate.id === st.winnerId
                          ? "border-[#16a34a]/60 bg-[#16a34a]/5"
                          : "border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d]"
                      }`
                    )
                    .children(
                      h.div.class("flex items-center justify-between").children(
                        h.span.class("font-semibold truncate").children(candidate.label),
                        h.span.class("text-[10px] px-1.5 py-0.5 bg-[#070b08]/5 dark:bg-white/5").children(
                          candidate.id === st.winnerId ? "WINNER" : `EXIT ${candidate.exitCode}`
                        )
                      ),
                      h.div.class("text-[10px] text-[#4e6154] dark:text-[#8aa391] flex flex-col gap-0.5").children(
                        h.span.children(`engine: ${candidate.engine}`),
                        h.span.children(`answer: ${candidate.answer || "(none)"} · ${candidate.correct ? "verified" : "unverified"}`),
                        h.span.children(`box: ${candidate.box} · ${candidate.wallMs}ms · score ${candidate.score ?? 0}`)
                      )
                    )
                )
              )
            : h.span.class("hidden").children(""),

          st.candidateDiff
            ? h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-[#070b08] text-[#dcfce7] p-3 flex flex-col gap-1.5").children(
                h.div.class("text-[10px] font-mono text-[#84ff4e]").children("CANDIDATE DIFF (awaiting human approval)"),
                h.pre.class("text-[11px] overflow-x-auto m-0 text-[#dcfce7]").children(st.candidateDiff)
              )
            : h.span.class("hidden").children("")
        )
      : h.div
          .class("border border-dashed border-[#cdd7c9] dark:border-[#1e3024] p-6 text-center text-xs font-mono text-[#556158] dark:text-[#8aa391]")
          .children(
            "Click Start Durable Workflow to run Seed → 2 Parallel DO Forks → Grade → waitForEvent, then approve or reject the winning artifact yourself."
          )
  );
}
