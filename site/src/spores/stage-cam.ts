import type * as Html from "effect/ui/html/Html";

export interface CamLabState {
  readonly filter: string;
  readonly frame: number;
  readonly running: boolean;
  readonly error: string | null;
  readonly wallMs: number | null;
  readonly ascii: string;
}

export const INITIAL_CAM_STATE: CamLabState = {
  filter: "sobel",
  frame: 1,
  running: false,
  error: null,
  wallMs: null,
  ascii: "",
};

const FILTERS: ReadonlyArray<{ id: string; label: string }> = [
  { id: "sobel", label: "Sobel Edge Detect" },
  { id: "dither", label: "1-Bit Floyd-Steinberg" },
  { id: "nightvision", label: "Phosphor Night Vision" },
  { id: "ascii", label: "ASCII Matrix Vision" },
];

export function renderCamStage<M>(
  h: Html.H<M>,
  st: CamLabState,
  opts: {
    onRunFilter: (filter: string, frame: number) => M;
  }
) {
  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-wrap items-center justify-between gap-2")
      .children(
        h.div.class("flex flex-wrap items-center gap-1.5").children(
          ...FILTERS.map((f) =>
            h.button
              .key(`cam-${f.id}`)
              .attr("type", "button")
              .attr("disabled", st.running ? "true" : undefined)
              .class(
                st.filter === f.id
                  ? "px-3 py-1.5 text-xs font-mono font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] cursor-pointer"
                  : "px-3 py-1.5 text-xs font-mono border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] cursor-pointer"
              )
              .on("click", opts.onRunFilter(f.id, st.frame))
              .children(f.label)
          )
        ),
        h.button
          .id("btn-cam-next")
          .attr("type", "button")
          .attr("disabled", st.running ? "true" : undefined)
          .class("px-3.5 py-1.5 text-xs font-mono font-semibold border border-[#16a34a] text-[#15803d] dark:text-[#84ff4e] cursor-pointer")
          .on("click", opts.onRunFilter(st.filter, st.frame + 1))
          .children(st.running ? "Shading…" : `Step Frame #${st.frame + 1} →`)
      ),
    st.error
      ? h.div.class("p-3 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300").children(st.error)
      : h.span.class("hidden").children(""),
    st.ascii
      ? h.div.class("border border-[#1e3024] bg-[#050907] p-4 flex flex-col gap-2 font-mono").children(
          h.div.class("flex items-center justify-between text-[11px] text-[#84ff4e]").children(
            h.span.children(`/dev/video0 -> tcc C shader (${st.filter}) · frame #${st.frame}`),
            h.span.children(st.wallMs !== null ? `${st.wallMs}ms · 96×64 RGB · 0 containers` : "")
          ),
          h.pre
            .class("text-[10px] leading-[10px] text-[#84ff4e] overflow-x-auto m-0 select-all")
            .children(st.ascii)
        )
      : h.div
          .class("border border-dashed border-[#cdd7c9] dark:border-[#1e3024] p-6 text-center text-xs font-mono text-[#556158] dark:text-[#8aa391]")
          .children("Select a native C vision shader (Sobel, 1-Bit Dither, Night Vision, ASCII) to compile with tcc and process synthetic /dev/video0 frames inside Linux 7.3.")
  );
}
