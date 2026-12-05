import type * as Html from "effect/ui/html/Html";

export interface SaveTreeNode {
  readonly id?: string;
  readonly box: string;
  readonly label: string;
  readonly rule: string;
  readonly alive: number;
  readonly forkWallMs?: number;
  readonly generation?: number;
  readonly grid: ReadonlyArray<string>;
}

export interface SaveTreeLabState {
  readonly running: boolean;
  readonly error: string | null;
  readonly wallMs: number | null;
  readonly root: SaveTreeNode | null;
  readonly branches: ReadonlyArray<SaveTreeNode>;
}

export const INITIAL_SAVETREE_STATE: SaveTreeLabState = {
  running: false,
  error: null,
  wallMs: null,
  root: null,
  branches: [],
};

function renderAsciiThumb<M>(h: Html.H<M>, grid: ReadonlyArray<string>, accentClass: string) {
  return h.pre
    .class(`p-2 bg-[#070b08] border border-[#1e3024] text-[7px] leading-[7px] tracking-[1px] font-mono overflow-hidden select-none m-0 ${accentClass}`)
    .children(grid.length ? grid.join("\n") : "(empty)");
}

export function renderSaveTreeStage<M>(
  h: Html.H<M>,
  st: SaveTreeLabState,
  opts: { onRun: () => M }
) {
  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-wrap items-center justify-between gap-3")
      .children(
        h.div.class("flex flex-col gap-0.5").children(
          h.div.class("text-xs font-semibold").children("Branching Save-State Tree · 1 Root DO → 3 Parallel Forked Universes"),
          h.div.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children(
            "Compiles a C cellular universe with tcc, snapshots the root DO, forks 3 real sibling Durable Objects, and mutates each timeline simultaneously."
          )
        ),
        h.button
          .id("btn-savetree-run")
          .attr("type", "button")
          .attr("disabled", st.running ? "true" : undefined)
          .class("px-4 py-2 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer")
          .on("click", opts.onRun())
          .children(st.running ? "Forking 3 Universes…" : "Seed & Fork 3 Parallel DOs →")
      ),

    st.error
      ? h.div.class("p-3 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300").children(st.error)
      : h.span.class("hidden").children(""),

    st.root
      ? h.div.class("flex flex-col gap-3").children(
          h.div.class("border border-[#16a34a]/50 bg-white dark:bg-[#0b120d] p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3").children(
            h.div.class("flex flex-col gap-1 font-mono text-xs").children(
              h.span.class("font-bold text-[#15803d] dark:text-[#84ff4e]").children(`ROOT · ${st.root.label}`),
              h.span.class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children(
                `DO: ${st.root.box} · gen #${st.root.generation || 1} · rule ${st.root.rule} · ${st.root.alive} live cells · total ${st.wallMs}ms`
              )
            ),
            renderAsciiThumb(h, st.root.grid, "text-[#84ff4e]")
          ),
          h.div.class("grid grid-cols-1 md:grid-cols-3 gap-3").children(
            ...st.branches.map((br, idx) =>
              h.div
                .key(`branch-${br.box}`)
                .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-3 flex flex-col gap-2")
                .children(
                  h.div.class("flex items-center justify-between text-xs font-mono").children(
                    h.span.class("font-semibold truncate").children(br.label),
                    h.span.class("text-[10px] text-[#15803d] dark:text-[#84ff4e]").children(`${br.forkWallMs || 0}ms`)
                  ),
                  renderAsciiThumb(
                    h,
                    br.grid,
                    idx === 0 ? "text-emerald-400" : idx === 1 ? "text-amber-300" : "text-cyan-300"
                  ),
                  h.div.class("flex items-center justify-between text-[10px] font-mono text-[#677b6e]").children(
                    h.span.children(`rule ${br.rule}`),
                    h.span.children(`${br.alive} cells · DO forked`)
                  )
                )
            )
          )
        )
      : h.div
          .class("border border-dashed border-[#cdd7c9] dark:border-[#1e3024] p-6 text-center text-xs font-mono text-[#556158] dark:text-[#8aa391]")
          .children("Click Seed & Fork 3 Parallel DOs to snapshot one Linux 7.3 universe and diverge it into 3 simultaneous Cloudflare Durable Objects.")
  );
}
