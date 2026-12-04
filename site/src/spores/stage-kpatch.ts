import type * as Html from "effect/ui/html/Html";

export interface KpatchLabState {
  readonly running: boolean;
  readonly error: string | null;
  readonly result: {
    readonly ok: boolean;
    readonly wallMs: number;
    readonly patchMs: number;
    readonly zeroReboots: boolean;
    readonly bootedAtBefore: number | null;
    readonly bootedAtAfter: number | null;
    readonly before: { readonly code: number; readonly stdout: string; readonly leakedSecret: boolean };
    readonly patch: { readonly bitboardBefore: string; readonly bitboardAfter: string };
    readonly after: { readonly code: number; readonly stdout: string; readonly stderr: string; readonly blocked: boolean };
    readonly receiptCount: number;
    readonly latestReceiptHash: string | null;
  } | null;
}

export const INITIAL_KPATCH_STATE: KpatchLabState = {
  running: false,
  error: null,
  result: null,
};

export function renderKpatchStage<M>(
  h: Html.H<M>,
  st: KpatchLabState,
  opts: { onRun: () => M }
) {
  const r = st.result;
  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-wrap items-center justify-between gap-3")
      .children(
        h.div.class("flex flex-col gap-0.5").children(
          h.div.class("text-xs font-semibold").children("Zero-Reboot Live Kernel Policy Swap (kw_warden)"),
          h.div.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children(
            "Runs exploit against /workspace/.dev.vars, patches kw_warden in memory without rebooting Linux 7.3, and proves the same exploit now hits -EPERM."
          )
        ),
        h.button
          .id("btn-kpatch-run")
          .attr("type", "button")
          .attr("disabled", st.running ? "true" : undefined)
          .class("px-4 py-2 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer")
          .on("click", opts.onRun())
          .children(st.running ? "Patching Live Kernel…" : "Run Live Kernel Patch Proof →")
      ),

    st.error
      ? h.div.class("p-3 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300").children(st.error)
      : h.span.class("hidden").children(""),

    r
      ? h.div.class("grid grid-cols-1 md:grid-cols-3 gap-3").children(
          h.div.class("border border-red-500/40 bg-red-500/5 p-3.5 flex flex-col gap-2 font-mono text-xs").children(
            h.div.class("flex items-center justify-between").children(
              h.span.class("font-bold text-red-600 dark:text-red-400").children("1. BEFORE PATCH"),
              h.span.class("text-[10px] px-1.5 py-0.5 bg-red-500/15 text-red-600 dark:text-red-300").children(
                r.before.leakedSecret ? "SECRET LEAKED" : `EXIT ${r.before.code}`
              )
            ),
            h.pre.class("p-2 bg-[#070b08] text-[#fca5a5] text-[11px] overflow-x-auto m-0").children(
              r.before.stdout || "(no stdout)"
            )
          ),
          h.div.class("border border-amber-500/40 bg-amber-500/5 p-3.5 flex flex-col gap-2 font-mono text-xs").children(
            h.div.class("flex items-center justify-between").children(
              h.span.class("font-bold text-amber-700 dark:text-amber-300").children("2. LIVE IN-MEMORY PATCH"),
              h.span.class("text-[10px] px-1.5 py-0.5 bg-amber-500/15 text-amber-700 dark:text-amber-300").children(
                r.zeroReboots ? "0 REBOOTS" : "REBOOTED"
              )
            ),
            h.div.class("text-[11px] flex flex-col gap-1 text-[#4e6154] dark:text-[#8aa391]").children(
              h.span.children(`patchMs: ${r.patchMs} ms`),
              h.span.children(`bootedAt: ${r.bootedAtBefore} === ${r.bootedAtAfter}`),
              h.span.children(`bitboard: ${r.patch.bitboardAfter}`)
            )
          ),
          h.div.class("border border-[#16a34a]/50 bg-[#16a34a]/5 p-3.5 flex flex-col gap-2 font-mono text-xs").children(
            h.div.class("flex items-center justify-between").children(
              h.span.class("font-bold text-[#15803d] dark:text-[#84ff4e]").children("3. AFTER PATCH"),
              h.span.class("text-[10px] px-1.5 py-0.5 bg-[#16a34a]/15 text-[#15803d] dark:text-[#84ff4e]").children(
                r.after.blocked ? "BLOCKED (-EPERM)" : "BYPASSED"
              )
            ),
            h.pre.class("p-2 bg-[#070b08] text-[#84ff4e] text-[11px] overflow-x-auto m-0").children(
              r.after.stderr || r.after.stdout || "EPERM: Operation not permitted"
            ),
            r.latestReceiptHash
              ? h.span.class("text-[10px] text-[#677b6e] truncate").children(`Receipt: ${r.latestReceiptHash.slice(0, 18)}…`)
              : h.span.class("hidden").children("")
          )
        )
      : h.div
          .class("border border-dashed border-[#cdd7c9] dark:border-[#1e3024] p-6 text-center text-xs font-mono text-[#556158] dark:text-[#8aa391]")
          .children("Click Run Live Kernel Patch Proof to watch a running Linux 7.3 kernel harden itself mid-flight with 0ms downtime.")
  );
}
