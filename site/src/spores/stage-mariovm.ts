import type * as Html from "effect/ui/html/Html";

export interface MarioVmFreezeView {
  readonly ok: boolean;
  readonly frozenSnapshotHex: string;
  readonly frozenSnapshotBytes: number;
  readonly match: boolean;
  readonly frozenAt: { readonly pc: number; readonly gasLeft: number };
  readonly resumed: { readonly status: string; readonly verdict: string } | null;
}

export interface MarioVmGasView {
  readonly ok: boolean;
  readonly status: string | null;
  readonly verdict: string | null;
  readonly gasUsed: number;
  readonly gasLimit: number;
}

export interface MarioVmRunView {
  readonly ok: boolean;
  readonly bcdumpHex: string;
  readonly bcdumpBytes: number;
  readonly tccCompileMs: number;
  readonly guestVmOutput: string;
  readonly freezeResume: MarioVmFreezeView;
  readonly gasExhaustion: MarioVmGasView;
  readonly wallMs: number;
  readonly zeroContainers: boolean;
}

export interface MarioVmLabState {
  readonly dsl: string;
  readonly gasLimit: number;
  readonly running: boolean;
  readonly error: string | null;
  readonly result: MarioVmRunView | null;
}

export const MARIOVM_PRESETS: ReadonlyArray<{ readonly id: string; readonly label: string; readonly dsl: string; readonly gas: number }> = [
  { id: "policy", label: "Policy DSL", dsl: "set budget 10; set cost 3; sub budget cost; yield; if tainted deny; allow;", gas: 64 },
  { id: "freeze", label: "Amber Freeze/Resume", dsl: "set x 10; set y 3; add x y; mul x y; yield; sub x y; if tainted deny; allow;", gas: 64 },
  { id: "loop", label: "Infinite Loop Gas Trap", dsl: "set x 1; loop;", gas: 32 },
];

export const INITIAL_MARIOVM_STATE: MarioVmLabState = {
  dsl: MARIOVM_PRESETS[0].dsl,
  gasLimit: MARIOVM_PRESETS[0].gas,
  running: false,
  error: null,
  result: null,
};

function shortHex(value: string) {
  return value.length > 96 ? `${value.slice(0, 96)}…` : value;
}

function badge<M>(h: Html.H<M>, ok: boolean, yes: string, no: string) {
  return h.span
    .class(
      `text-[10px] px-1.5 py-0.5 ${ok ? "bg-[#16a34a]/15 text-[#15803d] dark:text-[#84ff4e]" : "bg-red-500/15 text-red-600 dark:text-red-300"}`
    )
    .children(ok ? yes : no);
}

function freezePanel<M>(h: Html.H<M>, r: MarioVmFreezeView) {
  return h.div.class("border border-violet-500/40 bg-violet-500/5 p-3.5 flex flex-col gap-2 font-mono text-xs").children(
    h.div.class("flex items-center justify-between gap-2").children(
      h.span.class("font-bold text-violet-700 dark:text-violet-300").children("FREEZE → RESUME CONTINUATION"),
      badge(h, r.ok, "RESUME BYTE-EXACT", "RESUME FAILED")
    ),
    h.span.children(`snapshot ${r.frozenSnapshotBytes} B · yielded at pc ${r.frozenAt?.pc ?? "?"} · gas left ${r.frozenAt?.gasLeft ?? "?"}`),
    h.pre.class("p-2 bg-[#070b08] text-[#ddd6fe] text-[11px] overflow-x-auto m-0 whitespace-pre-wrap break-all").children(
      r.frozenSnapshotHex || "(no snapshot)"
    ),
    h.span.children(`DO B resumed: ${r.resumed?.status ?? "?"} · verdict ${r.resumed?.verdict ?? "?"} · host match ${r.match}`)
  );
}

function gasPanel<M>(h: Html.H<M>, r: MarioVmGasView) {
  return h.div.class("border border-amber-500/40 bg-amber-500/5 p-3.5 flex flex-col gap-2 font-mono text-xs").children(
    h.div.class("flex items-center justify-between gap-2").children(
      h.span.class("font-bold text-amber-700 dark:text-amber-300").children("DETERMINISTIC GAS TRAP"),
      badge(h, r.ok, "OUT_OF_GAS AT EXACT LIMIT", "GAS TRAP MISSED")
    ),
    h.span.children(`${r.status ?? "?"} · ${r.verdict ?? "?"} · used ${r.gasUsed} / ${r.gasLimit}`)
  );
}

function resultPanel<M>(h: Html.H<M>, r: MarioVmRunView) {
  return h.div.class("flex flex-col gap-3").children(
    h.div.class("border border-[#16a34a]/40 bg-[#16a34a]/5 p-3.5 flex flex-col gap-2 font-mono text-xs").children(
      h.div.class("flex items-center justify-between gap-2").children(
        h.span.class("font-bold text-[#15803d] dark:text-[#84ff4e]").children("BCDUMP · NATIVE aarch64 VM"),
        badge(h, r.ok, "ALL PROOFS PASS", "PROOF FAILED")
      ),
      h.div.class("grid grid-cols-2 md:grid-cols-3 gap-2 text-[11px]").children(
        h.span.children(`bcdump: ${r.bcdumpBytes} B`),
        h.span.children(`tcc compile: ${r.tccCompileMs}ms`),
        h.span.children(`wall: ${r.wallMs}ms`)
      ),
      h.pre.class("p-2 bg-[#070b08] text-[#84ff4e] text-[11px] overflow-x-auto m-0 whitespace-pre-wrap break-all").children(
        shortHex(r.bcdumpHex)
      ),
      h.pre.class("p-2 bg-[#070b08] text-[#dcfce7] text-[11px] overflow-x-auto m-0 whitespace-pre-wrap break-all").children(
        r.guestVmOutput || "(no guest output)"
      )
    ),
    freezePanel(h, r.freezeResume),
    gasPanel(h, r.gasExhaustion)
  );
}

export function renderMarioVmStage<M>(
  h: Html.H<M>,
  st: MarioVmLabState,
  opts: {
    readonly onDslChange: (value: string) => M;
    readonly onGasChange: (value: string) => M;
    readonly onRun: () => M;
    readonly onPreset?: (id: string) => M;
  }
) {
  return h.div.class("flex flex-col gap-4").children(
    h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-3").children(
      h.div.class("text-xs font-semibold").children("Mario Bytecode VM · zero-JIT · gas-metered · freezable"),
      h.div.class("text-xs text-[#4e6154] dark:text-[#8aa391] leading-relaxed").children(
        "Compile a tiny policy DSL to MVM1 bcdump, run it in a static C VM built by tcc inside Linux 7.3, freeze it mid-YIELD, resume on a second DO, and watch infinite loops trap at the exact gas limit."
      ),
      opts.onPreset
        ? h.div.class("flex flex-wrap gap-2").children(
            ...MARIOVM_PRESETS.map((preset) =>
              h.button
                .key(`mariovm-preset-${preset.id}`)
                .id(`btn-mariovm-preset-${preset.id}`)
                .attr("type", "button")
                .class("px-3 py-1.5 text-xs border border-[#cdd7c9] dark:border-[#1e3024] cursor-pointer")
                .on("click", opts.onPreset!(preset.id))
                .children(preset.label)
            )
          )
        : h.span.class("hidden").children(""),
      h.textarea
        .id("mariovm-dsl-input")
        .attr("rows", "4")
        .prop("value", st.dsl)
        .on("input", (ev) => opts.onDslChange(ev.value))
        .class(
          "w-full p-3 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a]"
        ),
      h.div.class("flex flex-wrap items-center gap-3").children(
        h.label.attr("for", "mariovm-gas-input").class("text-xs text-[#4e6154] dark:text-[#8aa391]").children("Gas limit"),
        h.input
          .id("mariovm-gas-input")
          .attr("type", "number")
          .attr("min", "1")
          .prop("value", String(st.gasLimit))
          .on("input", (ev) => opts.onGasChange(ev.value))
          .class(
            "w-28 px-2.5 py-1.5 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024]"
          ),
        h.button
          .id("btn-mariovm-run")
          .attr("type", "button")
          .attr("disabled", st.running ? "true" : undefined)
          .class("px-4 py-1.5 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer")
          .on("click", opts.onRun())
          .children(st.running ? "Running bytecode VM…" : "Compile & Run Bytecode VM →")
      )
    ),
    st.error
      ? h.div.class("p-3 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300").children(st.error)
      : h.span.class("hidden").children(""),
    st.result
      ? resultPanel(h, st.result)
      : h.div
          .class("border border-dashed border-[#cdd7c9] dark:border-[#1e3024] p-6 text-center text-xs font-mono text-[#556158] dark:text-[#8aa391]")
          .children("Pick a preset and run. Everything executes in Durable Object Wasm with zero containers.")
  );
}
