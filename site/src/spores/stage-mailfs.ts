import type * as Html from "effect/ui/html/Html";

export interface MailFsLabState {
  readonly running: boolean;
  readonly error: string | null;
  readonly result: {
    readonly ok: boolean;
    readonly wallMs: number;
    readonly boxAddress: string;
    readonly inboxFile: string;
    readonly unixPipeOut: string;
    readonly taintLabel: string;
    readonly outboundVerdict: string;
    readonly receiptHash: string;
  } | null;
}

export const INITIAL_MAILFS_STATE: MailFsLabState = {
  running: false,
  error: null,
  result: null,
};

export function renderMailFsStage<M>(
  h: Html.H<M>,
  st: MailFsLabState,
  opts: { onRun: () => M }
) {
  const r = st.result;
  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-wrap items-center justify-between gap-3")
      .children(
        h.div.class("flex flex-col gap-0.5").children(
          h.div.class("text-xs font-semibold").children("Email as a Filesystem"),
          h.div.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children("Inbound mail lands in /workspace/mail/inbox; outbound send_email passes kw_warden.")
        ),
        h.button
          .id("btn-mailfs-run")
          .attr("type", "button")
          .attr("disabled", st.running ? "true" : undefined)
          .class("px-4 py-2 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer")
          .on("click", opts.onRun())
          .children(st.running ? "Running…" : "Run MailFS Lab →")
      ),
    st.error
      ? h.div.class("p-3 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300").children(st.error)
      : h.span.class("hidden").children(""),
    r
      ? h.div.class("border border-[#16a34a]/50 bg-[#16a34a]/5 p-3.5 flex flex-col gap-1 font-mono text-xs").children(
          h.div.class("flex justify-between gap-3").children(h.span.children("boxAddress"), h.span.class("truncate").children(String(r.boxAddress))),
          h.div.class("flex justify-between gap-3").children(h.span.children("inboxFile"), h.span.class("truncate").children(String(r.inboxFile))),
          h.div.class("flex justify-between gap-3").children(h.span.children("unixPipeOut"), h.span.class("truncate").children(String(r.unixPipeOut))),
          h.div.class("flex justify-between gap-3").children(h.span.children("taintLabel"), h.span.class("truncate").children(String(r.taintLabel))),
          h.div.class("flex justify-between gap-3").children(h.span.children("outboundVerdict"), h.span.class("truncate").children(String(r.outboundVerdict))),
          h.div.class("flex justify-between gap-3").children(h.span.children("receiptHash"), h.span.class("truncate").children(String(r.receiptHash))),
          h.div.class("flex justify-between").children(h.span.children("wallMs"), h.span.children(String(r.wallMs)))
        )
      : h.div
          .class("border border-dashed border-[#cdd7c9] dark:border-[#1e3024] p-6 text-center text-xs font-mono text-[#556158] dark:text-[#8aa391]")
          .children("Run MailFS Lab →")
  );
}
