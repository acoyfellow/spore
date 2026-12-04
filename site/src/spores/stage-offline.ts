import type * as Html from "effect/ui/html/Html";
import type { BrowserOfflineCaps } from "../offline-opfs";

export interface OfflineLabState {
  readonly caps: BrowserOfflineCaps;
  readonly cmd: string;
  readonly transcript: ReadonlyArray<string>;
  readonly files: ReadonlyArray<string>;
  readonly syncing: boolean;
  readonly syncMessage: string | null;
}

export const INITIAL_OFFLINE_STATE: OfflineLabState = {
  caps: { wasm: false, sharedArrayBuffer: false, opfs: false, online: true },
  cmd: "",
  transcript: ["Spore-Offline shell. 0ms network latency. Type help."],
  files: [],
  syncing: false,
  syncMessage: null,
};

function badge<M>(h: Html.H<M>, label: string, ok: boolean) {
  return h.span
    .key(`off-cap-${label}`)
    .class(
      ok
        ? "px-2 py-0.5 text-[11px] font-mono font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08]"
        : "px-2 py-0.5 text-[11px] font-mono border border-[#cdd7c9] dark:border-[#1e3024] opacity-60"
    )
    .children(`${ok ? "✓" : "✗"} ${label}`);
}

export function renderOfflineStage<M>(
  h: Html.H<M>,
  st: OfflineLabState,
  opts: {
    onCmdChange: (value: string) => M;
    onRunLocal: () => M;
    onSyncToCell: () => M;
  }
) {
  return h.div.class("flex flex-col gap-4").children(
    h.div.class("flex flex-wrap items-center gap-1.5").children(
      badge(h, "Wasm", st.caps.wasm),
      badge(h, "SharedArrayBuffer", st.caps.sharedArrayBuffer),
      badge(h, "OPFS", st.caps.opfs),
      badge(h, st.caps.online ? "online" : "airplane mode", st.caps.online)
    ),
    h.div
      .class("border border-[#16a34a]/50 bg-[#070b08] text-[#ecfdf2] p-4 flex flex-col gap-2 font-mono text-xs")
      .children(
        h.pre.id("offline-transcript").class("m-0 whitespace-pre-wrap text-[#dcfce7]").children(st.transcript.join("\n")),
        h.div.class("flex gap-2").children(
          h.input
            .id("offline-cmd-input")
            .attr("type", "text")
            .attr("placeholder", "echo hello > a.txt")
            .prop("value", st.cmd)
            .on("input", (ev) => opts.onCmdChange(ev.value))
            .class("flex-1 p-2 bg-[#0b120d] border border-[#1e3024] focus:outline-none focus:border-[#84ff4e]"),
          h.button
            .id("btn-offline-run")
            .attr("type", "button")
            .on("click", opts.onRunLocal())
            .class("px-3 py-1.5 font-semibold bg-[#84ff4e] text-[#070b08] cursor-pointer")
            .children("Run locally →")
        )
      ),
    h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-2").children(
      h.div.class("text-[11px] font-mono font-bold").children(`OPFS FILES (${st.files.length})`),
      h.pre
        .class("m-0 text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]")
        .children(st.files.length ? st.files.join("\n") : "(empty)"),
      h.button
        .id("btn-offline-sync")
        .attr("type", "button")
        .attr("disabled", st.syncing || !st.caps.online ? "true" : undefined)
        .on("click", opts.onSyncToCell())
        .class("self-start px-4 py-1.5 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer")
        .children(st.syncing ? "Syncing…" : "Sync Local OPFS -> Cloud Box / spore-cell ->"),
      st.syncMessage
        ? h.div.class("text-xs font-mono").children(st.syncMessage)
        : h.span.class("hidden").children("")
    )
  );
}
