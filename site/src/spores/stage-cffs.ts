import type * as Html from "effect/ui/html/Html";

export interface CfFsMatch {
  readonly command: string;
  readonly summary: string;
  readonly binding: string;
  readonly schema: string;
}

export interface CfFsVerdict {
  readonly blocked: boolean;
  readonly allowed: boolean;
  readonly verdict: string;
  readonly receiptHash?: string;
}

export interface CfFsBinding {
  readonly key: string;
  readonly configSnippet: string;
  readonly kernelRole: string;
}

export interface CfFsLabState {
  readonly query: string;
  readonly running: boolean;
  readonly error: string | null;
  readonly result: {
    readonly ok: boolean;
    readonly wallMs: number;
    readonly searchMatches: ReadonlyArray<CfFsMatch>;
    readonly unixPipeOut: string;
    readonly taintedAttempt: CfFsVerdict;
    readonly cleanAttempt: CfFsVerdict;
    readonly nextGenBindings: ReadonlyArray<CfFsBinding>;
    readonly guestTokensExposed: number;
  } | null;
}

export const INITIAL_CFFS_STATE: CfFsLabState = {
  query: "deploy preview worker",
  running: false,
  error: null,
  result: null,
};

const CARD = "border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-3.5 flex flex-col gap-1 text-xs";

export function renderCfFsStage<M>(
  h: Html.H<M>,
  st: CfFsLabState,
  opts: { onQueryChange: (value: string) => M; onRun: () => M }
) {
  const r = st.result;
  const verdictCard = (title: string, v: CfFsVerdict, extra: string) =>
    h.div
      .class(`${CARD} ${v.allowed ? "border-[#16a34a]/60" : "border-red-500/50"}`)
      .children(
        h.div.class("font-semibold").children(title),
        h.div.class("font-mono").children(v.verdict),
        h.div.class("font-mono truncate").children(extra)
      );
  return h.div.class("flex flex-col gap-4").children(
    h.div.class(`${CARD} gap-2`).children(
      h.div.class("font-semibold").children("cf cli search (anonymous)"),
      h.input
        .attr("aria-label", "input cffs query")
        .id("input-cffs-query")
        .attr("type", "text")
        .attr("value", st.query)
        .class("px-2 py-1.5 font-mono border border-[#cdd7c9] dark:border-[#1e3024] bg-transparent")
        .on("input", (payload) => opts.onQueryChange(payload.value)),
      h.button
        .id("btn-cffs-run")
        .attr("type", "button")
        .attr("disabled", st.running ? "true" : undefined)
        .class("px-4 py-2 font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer")
        .on("click", opts.onRun())
        .children(st.running ? "Running…" : "Run /mnt/cf Lab →")
    ),
    st.error
      ? h.div.class("p-3 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300").children(st.error)
      : h.span.class("hidden").children(""),
    r
      ? h.div.class("flex flex-col gap-4").children(
          h.div.class(CARD).children(
            h.div.class("font-semibold").children("Matched cf commands and schemas"),
            ...r.searchMatches.map((m) =>
              h.div.class("font-mono flex justify-between gap-3").children(
                h.span.children(m.command),
                h.span.class("truncate").children(`${m.binding} · ${m.schema}`)
              )
            ),
            h.div.class("font-mono truncate").children(r.unixPipeOut)
          ),
          h.div.class("grid grid-cols-1 md:grid-cols-2 gap-3").children(
            verdictCard("Tainted", r.taintedAttempt, "SECRET_ENV joined"),
            verdictCard("Clean", r.cleanAttempt, `${r.guestTokensExposed} tokens in guest`)
          ),
          h.div.class("grid grid-cols-1 md:grid-cols-2 gap-3").children(
            ...r.nextGenBindings.map((b) =>
              h.div.class(CARD).children(
                h.div.class("font-semibold").children(`${b.key} · cf/config@0.27.0`),
                h.div.class("font-mono").children(b.configSnippet),
                h.div.children(b.kernelRole)
              )
            )
          )
        )
      : h.div
          .class("border border-dashed border-[#cdd7c9] dark:border-[#1e3024] p-6 text-center text-xs font-mono text-[#556158] dark:text-[#8aa391]")
          .children("Run /mnt/cf Lab →")
  );
}
