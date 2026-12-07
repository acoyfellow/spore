import type * as Html from "effect/ui/html/Html";

export interface AiGwLabState {
  readonly running: boolean;
  readonly error: string | null;
  readonly result: {
    readonly ok: boolean;
    readonly wallMs: number;
    readonly artifactHash: string;
    readonly coldCompileMs: number;
    readonly cacheHitMs: number;
    readonly speedupX: number;
    readonly binaryBytes: number;
  } | null;
}

export const INITIAL_AIGW_STATE: AiGwLabState = {
  running: false,
  error: null,
  result: null,
};

export function renderAiGwStage<M>(
  h: Html.H<M>,
  st: AiGwLabState,
  opts: { onRun: () => M }
) {
  const r = st.result;
  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-wrap items-center justify-between gap-3")
      .children(
        h.div.class("flex flex-col gap-0.5").children(
          h.div.class("text-xs font-semibold").children("AI Gateway + ELF Artifact Cache"),
          h.div.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children("Cold tcc compile versus content-addressed cache hit.")
        ),
        h.button
          .id("btn-aigw-run")
          .attr("type", "button")
          .attr("disabled", st.running ? "true" : undefined)
          .class("px-4 py-2 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer")
          .on("click", opts.onRun())
          .children(st.running ? "Running…" : "Run AI Gateway Lab →")
      ),
    st.error
      ? h.div.class("p-3 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300").children(st.error)
      : h.span.class("hidden").children(""),
    r
      ? h.div.class("border border-[#16a34a]/50 bg-[#16a34a]/5 p-3.5 flex flex-col gap-1 font-mono text-xs").children(
          h.div.class("flex justify-between gap-3").children(h.span.children("artifactHash"), h.span.class("truncate").children(String(r.artifactHash))),
          h.div.class("flex justify-between gap-3").children(h.span.children("coldCompileMs"), h.span.class("truncate").children(String(r.coldCompileMs))),
          h.div.class("flex justify-between gap-3").children(h.span.children("cacheHitMs"), h.span.class("truncate").children(String(r.cacheHitMs))),
          h.div.class("flex justify-between gap-3").children(h.span.children("speedupX"), h.span.class("truncate").children(String(r.speedupX))),
          h.div.class("flex justify-between gap-3").children(h.span.children("binaryBytes"), h.span.class("truncate").children(String(r.binaryBytes))),
          h.div.class("flex justify-between").children(h.span.children("wallMs"), h.span.children(String(r.wallMs)))
        )
      : h.div
          .class("border border-dashed border-[#cdd7c9] dark:border-[#1e3024] p-6 text-center text-xs font-mono text-[#556158] dark:text-[#8aa391]")
          .children("Run AI Gateway Lab →")
  );
}
