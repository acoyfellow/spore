import type * as Html from "effect/ui/html/Html";

export interface OscilloscopeLabState {
  readonly box: string;
  readonly fault: string;
  readonly running: boolean;
  readonly epoch: number;
  readonly error: string | null;
  readonly compileMs: number | null;
  readonly label: string;
}

export const INITIAL_OSCILLOSCOPE_STATE: OscilloscopeLabState = {
  box: "lab-oscilloscope",
  fault: "steady",
  running: false,
  epoch: 0,
  error: null,
  compileMs: null,
  label: "Steady Heartbeat",
};

const FAULTS: ReadonlyArray<{ id: string; label: string; danger?: boolean }> = [
  { id: "steady", label: "Steady Heartbeat" },
  { id: "syscall", label: "Inject Syscall Storm" },
  { id: "taint", label: "Trigger Taint Spike", danger: true },
  { id: "diskcut", label: "FaultDisk Power Cut", danger: true },
];

export function renderOscilloscopeStage<M>(
  h: Html.H<M>,
  st: OscilloscopeLabState,
  opts: {
    canvasMount: Html.Element<M, never, Html.EventsOf<"div">, HTMLDivElement, "div">;
    onSelectFault: (fault: string) => M;
  }
) {
  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-wrap items-center justify-between gap-2")
      .children(
        h.div.class("flex flex-wrap items-center gap-1.5").children(
          ...FAULTS.map((f) =>
            h.button
              .key(`osc-${f.id}`)
              .attr("type", "button")
              .attr("disabled", st.running ? "true" : undefined)
              .class(
                st.fault === f.id
                  ? f.danger
                    ? "px-3 py-1.5 text-xs font-mono font-semibold bg-red-600 text-white cursor-pointer"
                    : "px-3 py-1.5 text-xs font-mono font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] cursor-pointer"
                  : "px-3 py-1.5 text-xs font-mono border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] cursor-pointer"
              )
              .on("click", opts.onSelectFault(f.id))
              .children(f.label)
          )
        ),
        h.span.class("text-[11px] font-mono text-[#677b6e]").children(
          st.running
            ? "Updating /dev/fb0 oscilloscope…"
            : st.compileMs !== null
              ? `Live /dev/fb0 · ${st.label} (${st.compileMs}ms)`
              : "Click any mode to boot live /dev/fb0 oscilloscope"
        )
      ),
    st.error
      ? h.div.class("p-3 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300").children(st.error)
      : h.span.class("hidden").children(""),
    h.div.class("border border-[#1e3024] bg-[#050907] p-4 flex items-center justify-center").children(
      h.div.class("w-full max-w-[680px]").children(opts.canvasMount)
    )
  );
}
