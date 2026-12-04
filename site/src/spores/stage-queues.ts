import type * as Html from "effect/ui/html/Html";

export interface QueuesLabState {
  readonly running: boolean;
  readonly error: string | null;
  readonly result: {
    readonly ok: boolean;
    readonly wallMs: number;
    readonly wokenBox: string;
    readonly queue: ReadonlyArray<{ readonly id: string; readonly kind: string; readonly status: string; readonly output?: string }>;
    readonly dlq: ReadonlyArray<{
      readonly id: string;
      readonly snapshotGeneration: number;
      readonly error: string;
      readonly replayed: boolean;
    }>;
    readonly replayOutput: string | null;
  } | null;
}

export const INITIAL_QUEUES_STATE: QueuesLabState = {
  running: false,
  error: null,
  result: null,
};

export function renderQueuesStage<M>(
  h: Html.H<M>,
  st: QueuesLabState,
  opts: { onRunDemo: () => M; onReplayDlq: () => M }
) {
  const r = st.result;
  const dead = r ? r.dlq.find((e) => !e.replayed) : undefined;
  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-wrap items-center justify-between gap-3")
      .children(
        h.div.class("flex flex-col gap-0.5").children(
          h.div.class("text-xs font-semibold").children("Queues + Dead-Letter Queue with RAM Snapshot Replay"),
          h.div.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children(
            "Three jobs hit a hibernated Linux DO. The poison job lands in the DLQ stamped with its RAM snapshot generation."
          )
        ),
        h.button
          .id("btn-queues-run")
          .attr("type", "button")
          .attr("disabled", st.running ? "true" : undefined)
          .class("px-4 py-2 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer")
          .on("click", opts.onRunDemo())
          .children(st.running ? "Running Queue..." : "Run Queue Demo ->")
      ),
    st.error
      ? h.div.class("p-3 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300").children(st.error)
      : h.span.class("hidden").children(""),
    r
      ? h.div.class("grid grid-cols-1 md:grid-cols-2 gap-3").children(
          h.div.class("border border-[#16a34a]/50 bg-[#16a34a]/5 p-3.5 flex flex-col gap-2 font-mono text-xs").children(
            h.span.class("font-bold text-[#15803d] dark:text-[#84ff4e]").children(`QUEUE (${r.wokenBox}, ${r.wallMs} ms)`),
            ...r.queue.map((j) =>
              h.div.class("flex justify-between").children(
                h.span.children(`${j.id} ${j.kind}`),
                h.span.children(j.status)
              )
            )
          ),
          h.div.class("border border-red-500/40 bg-red-500/5 p-3.5 flex flex-col gap-2 font-mono text-xs").children(
            h.span.class("font-bold text-red-600 dark:text-red-400").children("DEAD-LETTER QUEUE"),
            ...r.dlq.map((e) =>
              h.div.class("flex flex-col gap-1").children(
                h.span.children(`${e.id} snapshot gen #${e.snapshotGeneration}${e.replayed ? " (replayed)" : ""}`),
                h.pre.class("p-2 bg-[#070b08] text-[#fca5a5] text-[11px] overflow-x-auto m-0").children(e.error)
              )
            ),
            r.replayOutput
              ? h.pre.class("p-2 bg-[#070b08] text-[#84ff4e] text-[11px] overflow-x-auto m-0").children(r.replayOutput)
              : h.span.class("hidden").children(""),
            dead
              ? h.button
                  .id("btn-queues-replay")
                  .attr("type", "button")
                  .attr("disabled", st.running ? "true" : undefined)
                  .class("px-3 py-2 text-xs font-semibold bg-amber-500 text-black disabled:opacity-50 cursor-pointer")
                  .on("click", opts.onReplayDlq())
                  .children("Restore Snapshot & Replay DLQ ->")
              : h.span.class("hidden").children("")
          )
        )
      : h.div
          .class("border border-dashed border-[#cdd7c9] dark:border-[#1e3024] p-6 text-center text-xs font-mono text-[#556158] dark:text-[#8aa391]")
          .children("Click Run Queue Demo to enqueue three jobs and watch the poison job dead-letter.")
  );
}
