import type * as Html from "effect/ui/html/Html";

export interface SynthLabState {
  readonly preset: string;
  readonly expr: string;
  readonly running: boolean;
  readonly error: string | null;
  readonly wallMs: number | null;
  readonly binaryBytes: number;
  readonly wavBytes: number;
  readonly sampleRate: number;
  readonly durationSec: number;
  readonly peaks: ReadonlyArray<number>;
  readonly wavBase64: string;
  readonly source: string;
}

export const INITIAL_SYNTH_STATE: SynthLabState = {
  preset: "bytebeat",
  expr: "((t * ((t >> 12 | t >> 8) & 63 & t >> 4)) & 255) - 128",
  running: false,
  error: null,
  wallMs: null,
  binaryBytes: 0,
  wavBytes: 0,
  sampleRate: 22_050,
  durationSec: 3,
  peaks: [],
  wavBase64: "",
  source: "",
};

const PRESETS: ReadonlyArray<{ id: string; label: string; expr: string }> = [
  {
    id: "bytebeat",
    label: "Bytebeat Classic",
    expr: "((t * ((t >> 12 | t >> 8) & 63 & t >> 4)) & 255) - 128",
  },
  {
    id: "acid",
    label: "FM Acid Bass",
    expr: "(int)(92.0 * sin(6.28318 * (55.0 + 27.5 * ((t / 5512) % 4)) * sec + 2.4 * sin(6.28318 * 110.0 * sec)) * (1.0 - fmod(sec * 4.0, 1.0) * 0.7))",
  },
  {
    id: "ambient",
    label: "Spore Ambient Pad",
    expr: "(int)(42.0 * (sin(6.28318 * 220.0 * sec) + sin(6.28318 * 277.18 * sec) + sin(6.28318 * 329.63 * sec)) * (0.55 + 0.45 * sin(6.28318 * 0.65 * sec)))",
  },
  {
    id: "arp",
    label: "Chiptune Arpeggio",
    expr: "(((int)(sec * (261.63 * (1.0 + 0.25 * ((t / 2756) % 4))) * 2.0) & 1) ? 72 : -72) * (10 - ((t / 275) % 10)) / 10",
  },
];

export function renderSynthStage<M>(
  h: Html.H<M>,
  st: SynthLabState,
  opts: {
    onSelectPreset: (preset: string, expr: string) => M;
    onExprChange: (value: string) => M;
    onRun: () => M;
  }
) {
  const audioSrc = st.wavBase64 ? `data:audio/wav;base64,${st.wavBase64}` : "";

  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-3")
      .children(
        h.div.class("flex flex-wrap items-center justify-between gap-2").children(
          h.div.class("flex flex-wrap items-center gap-1.5").children(
            ...PRESETS.map((pr) =>
              h.button
                .key(`sp-${pr.id}`)
                .attr("type", "button")
                .class(
                  st.preset === pr.id
                    ? "px-2.5 py-1 text-xs font-mono font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] cursor-pointer"
                    : "px-2.5 py-1 text-xs font-mono border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] cursor-pointer"
                )
                .on("click", opts.onSelectPreset(pr.id, pr.expr))
                .children(pr.label)
            )
          ),
          h.button
            .id("btn-synth-run")
            .attr("type", "button")
            .attr("disabled", st.running ? "true" : undefined)
            .class(
              "px-4 py-1.5 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer"
            )
            .on("click", opts.onRun())
            .children(st.running ? "Compiling C DSP…" : "Compile & Synthesize WAV →")
        ),
        h.div.class("flex flex-col gap-1").children(
          h.label
            .attr("for", "synth-expr-input")
            .class("text-[11px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]")
            .children("C Sample Expression (vars: t @ 8kHz, sec in seconds, sin/cos/fmod)"),
          h.input
            .attr("aria-label", "synth expr input")
            .id("synth-expr-input")
            .attr("type", "text")
            .prop("value", st.expr)
            .on("input", (ev) => opts.onExprChange(ev.value))
            .class(
              "w-full px-3 py-2 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a]"
            )
        ),
        st.error
          ? h.div.class("p-2.5 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300").children(st.error)
          : h.span.class("hidden").children("")
      ),

    audioSrc
      ? h.div
          .class("border border-[#dce3d8] dark:border-[#1e3024] bg-[#070b08] text-[#ecfdf2] p-4 flex flex-col gap-3")
          .children(
            h.div.class("flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#8aa391]").children(
              h.span.children(`NATIVE AARCH64 ELF: ${Math.round(st.binaryBytes / 1024)} KB · WAV: ${Math.round(st.wavBytes / 1024)} KB (${st.sampleRate} Hz)`),
              h.span.class("text-[#84ff4e]").children(st.wallMs !== null ? `${st.wallMs} ms · 0 containers` : "")
            ),
            h.div.class("h-24 flex items-end gap-[2px] px-2 py-2 bg-[#0b120d] border border-[#1e3024]").children(
              ...(st.peaks.length ? st.peaks : [10, 40, 80]).map((pk, idx) =>
                h.div
                  .key(`pk-${idx}`)
                  .attr("style", `height:${Math.max(8, Math.min(100, Math.round((pk / 128) * 100)))}%`)
                  .class("flex-1 bg-[#15803d] dark:bg-[#84ff4e]")
              )
            ),
            h.audio
              .attr("controls", "true")
              .attr("autoplay", "true")
              .attr("src", audioSrc)
              .class("w-full")
          )
      : h.div
          .class("border border-dashed border-[#cdd7c9] dark:border-[#1e3024] p-6 text-center text-xs font-mono text-[#556158] dark:text-[#8aa391]")
          .children("Pick a DSP preset or edit the C expression above, then click Compile & Synthesize WAV to build a native aarch64 audio generator inside Linux 7.3.")
  );
}
