import type * as Html from "effect/ui/html/Html";
import { getPiController } from "../pi-embed";
import type { PiFontId, PiSkinId, PiTurnCheckpoint, PiUiSnapshot } from "../pi-embed";
import { copyIcon, forkIcon, terminalIcon } from "./icons";

export interface PiStageState {
  readonly box: string;
  readonly room: string;
  readonly skin: PiSkinId;
  readonly font: PiFontId;
  readonly fontSize: number;
  readonly promptDraft: string;
  readonly forkingTurn: number | null;
  readonly lastForkedUrl: string | null;
  readonly lastForkedBox: string | null;
  readonly forkError: string | null;
  readonly snapshot: PiUiSnapshot;
}

export const PI_MODEL_OPTIONS: ReadonlyArray<{ readonly id: string; readonly label: string }> = [
  { id: "@cf/ibm-granite/granite-4.0-h-micro", label: "Granite 4.0 H Micro ($0.017/1M)" },
  { id: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", label: "Llama 3.3 70B FP8" },
  { id: "@cf/qwen/qwen2.5-coder-32b-instruct", label: "Qwen 2.5 Coder 32B" },
  { id: "@cf/deepseek-ai/deepseek-r1-distill-qwen-32b", label: "DeepSeek R1 32B" },
];

export const INITIAL_PI_STAGE_STATE: PiStageState = {
  box: "pi-home",
  room: "lobby",
  skin: "spore",
  font: "mono",
  fontSize: 13.5,
  promptDraft: "",
  forkingTurn: null,
  lastForkedUrl: null,
  lastForkedBox: null,
  forkError: null,
  snapshot: {
    connected: false,
    busy: false,
    model: "@cf/ibm-granite/granite-4.0-h-micro",
    peerId: "",
    peerLabel: "you",
    peerColor: "#34d399",
    peerCount: 1,
    peers: [],
    peerTags: [],
    turns: [],
    selection: { open: false, text: "", blockId: null, left: 0, top: 0 },
    statusNote: "",
    restoredFromHash: false,
  },
};

export interface PiStageActions<M> {
  readonly onSnapshot: (snap: PiUiSnapshot) => M;
  readonly onPromptInput: (value: string) => M;
  readonly onSendPrompt: (text: string) => M;
  readonly onAbort: () => M;
  readonly onModelChange: (model: string) => M;
  readonly onSkinChange: (skin: PiSkinId) => M;
  readonly onFontChange: (font: PiFontId) => M;
  readonly onFontSizeChange: (size: number) => M;
  readonly onShareUrl: () => M;
  readonly onCopyDeepLink: (kind: "text" | "block") => M;
  readonly onAskSelection: (text: string) => M;
  readonly onForkTurn: (turnIndex: number) => M;
  readonly onOpenBox: (box: string) => M;
}

export function syncPiControllerAppearance(id: string, skin: PiSkinId, font: PiFontId, fontSize: number): void {
  const ctrl = getPiController(id);
  if (!ctrl) {return;}
  ctrl.setSkin(skin);
  ctrl.setFont(font);
  ctrl.setFontSize(fontSize);
}

export function renderPiStageView<M>(
  h: Html.H<M>,
  state: PiStageState,
  opts: {
    readonly box: string;
    readonly terminalNode: Html.Element<M, never, Html.EventsOf<"div">, HTMLDivElement, "div">;
    readonly actions: PiStageActions<M>;
    readonly standalone?: boolean;
  }
) {
  const snap = state.snapshot;
  const turns: ReadonlyArray<PiTurnCheckpoint> = snap.turns || [];
  const latestTurn = turns.at(-1)?.turnIndex ?? 0;

  return h.div
    .class(
      opts.standalone
        ? "flex-1 min-h-0 flex flex-col bg-[var(--sp-canvas)] text-[var(--sp-text)] overflow-hidden"
        : "flex-1 min-h-0 flex flex-col bg-[var(--sp-canvas)] text-[var(--sp-text)] overflow-hidden"
    )
    .children(
      h.div.class("shrink-0 px-3 sm:px-4 py-2 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex flex-wrap items-center justify-between gap-2 text-xs").children(
        h.div.class("flex flex-wrap items-center gap-2 min-w-0").children(
          h.span.class("inline-flex items-center gap-1.5 font-mono font-semibold text-[var(--sp-text)]").children(
            h.span
              .class(snap.connected ? "w-2 h-2 rounded-full bg-[var(--sp-accent-dot)]" : "w-2 h-2 rounded-full bg-[var(--sp-control)]")
              .children(""),
            terminalIcon(h, "w-3.5 h-3.5"),
            h.span.children(`pi · ${opts.box}`)
          ),
          h.select
            .id("pi-model-select")
            .attr("aria-label", "Workers AI model")
            .class("sp-select sp-select-sm font-mono text-[11px] max-w-[215px] cursor-pointer")
            .on("change", (ev) => opts.actions.onModelChange(ev.value))
            .children(
              ...PI_MODEL_OPTIONS.map((m) =>
                h.option
                  .key(`pi-m-${m.id}`)
                  .attr("value", m.id)
                  .attr("selected", snap.model === m.id ? "selected" : undefined)
                  .children(m.label)
              )
            ),
          h.span
            .id("pi-peers-badge")
            .class("inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border border-[var(--sp-hairline)] bg-[var(--sp-base)] font-mono text-[11px] text-[var(--sp-text-subtle)]")
            .children(
              h.span
                .attr("style", `background: ${snap.peerColor}`)
                .class("w-2 h-2 rounded-full shrink-0")
                .children(""),
              h.span.children(snap.peerCount === 1 ? "1 viewer" : `${snap.peerCount} viewers live`)
            )
        ),

        h.div.class("flex flex-wrap items-center gap-1.5 shrink-0").children(
          h.div.class("inline-flex items-center rounded-md border border-[var(--sp-hairline)] bg-[var(--sp-subtle)] p-0.5").children(
            ...(
              [
                { id: "mono", label: "Mono" },
                { id: "sans", label: "Sans" },
                { id: "serif", label: "Serif" },
              ] as const
            ).map((f) =>
              h.button
                .key(`pi-font-${f.id}`)
                .attr("type", "button")
                .class(
                  state.font === f.id
                    ? "px-2 py-0.5 rounded text-[11px] font-medium bg-[var(--sp-base)] text-[var(--sp-text)] cursor-pointer"
                    : "px-2 py-0.5 rounded text-[11px] text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer"
                )
                .on("click", opts.actions.onFontChange(f.id))
                .children(f.label)
            )
          ),
          h.select
            .attr("aria-label", "Terminal skin")
            .class("sp-select sp-select-sm text-[11px] font-mono cursor-pointer")
            .on("change", (ev) => opts.actions.onSkinChange(ev.value as PiSkinId))
            .children(
              ...(
                [
                  { id: "spore", label: "Spore" },
                  { id: "paper", label: "Paper" },
                  { id: "dusk", label: "Dusk" },
                  { id: "phosphor", label: "Phosphor" },
                ] as const
              ).map((s) =>
                h.option
                  .key(`pi-skin-${s.id}`)
                  .attr("value", s.id)
                  .attr("selected", state.skin === s.id ? "selected" : undefined)
                  .children(s.label)
              )
            ),
          h.button
            .attr("type", "button")
            .attr("title", "Smaller text")
            .class("sp-btn sp-btn-ghost sp-btn-xs font-mono")
            .on("click", opts.actions.onFontSizeChange(state.fontSize - 1))
            .children("A-"),
          h.button
            .attr("type", "button")
            .attr("title", "Larger text")
            .class("sp-btn sp-btn-ghost sp-btn-xs font-mono")
            .on("click", opts.actions.onFontSizeChange(state.fontSize + 1))
            .children("A+"),
          h.button
            .id("btn-pi-share-url")
            .attr("type", "button")
            .attr("title", "C23: compress full terminal into shareable #s= URL")
            .class("sp-btn sp-btn-secondary sp-btn-xs inline-flex items-center gap-1")
            .on("click", opts.actions.onShareUrl())
            .children(copyIcon(h, "w-3 h-3"), h.span.children("Share #s=")),
          h.button
            .id("btn-pi-fork-universe")
            .attr("type", "button")
            .attr("disabled", state.forkingTurn !== null ? "true" : undefined)
            .attr("title", "Forkable pi Universe: branch workspace + history into a sibling Durable Object")
            .class("sp-btn sp-btn-primary sp-btn-xs inline-flex items-center gap-1")
            .on("click", opts.actions.onForkTurn(latestTurn))
            .children(forkIcon(h, "w-3 h-3"), h.span.children(state.forkingTurn !== null ? "Forking…" : "Fork Universe"))
        )
      ),

      snap.statusNote || state.lastForkedBox || state.forkError
        ? h.div.class("shrink-0 px-4 py-1.5 border-b border-[var(--sp-hairline)] bg-[var(--sp-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs font-mono").children(
            h.span
              .class(state.forkError ? "text-[var(--sp-danger)]" : "text-[var(--sp-accent)]")
              .children(
                state.forkError
                  ? state.forkError
                  : snap.statusNote || `Forked universe ready: ${state.lastForkedBox}`
              ),
            state.lastForkedBox && state.lastForkedUrl
              ? h.a
                  .id("pi-forked-link")
                  .attr("href", state.lastForkedUrl)
                  .class("text-[var(--sp-accent)] hover:underline no-underline font-semibold")
                  .children(`Open ${state.lastForkedBox} →`)
              : h.span.class("hidden").children("")
          )
        : h.span.class("hidden").children(""),

      h.div.class("flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden relative").children(
        h.div.class("flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden relative").children(
          opts.terminalNode
        ),

        h.aside
          .attr("aria-label", "Forkable pi universes")
          .class("w-full lg:w-[270px] shrink-0 border-t lg:border-t-0 lg:border-l border-[var(--sp-hairline)] bg-[var(--sp-canvas)] flex flex-col max-h-[220px] lg:max-h-none overflow-hidden")
          .children(
            h.div.class("px-3 py-2 border-b border-[var(--sp-hairline)] flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-[var(--sp-text-muted)] shrink-0").children(
              h.span.children("Universes & Turns"),
              h.span.class("tabular-nums").children(String(turns.length))
            ),
            h.div.class("flex-1 overflow-y-auto p-2.5 flex flex-col gap-2").children(
              turns.length === 0
                ? h.div.class("p-3 rounded-lg border border-dashed border-[var(--sp-control)] text-xs text-[var(--sp-text-muted)] leading-relaxed").children(
                    "Every pi turn snapshots /workspace in DO SQLite. Run a prompt, then click Fork on any turn to branch into a sibling Durable Object."
                  )
                : h.div.class("flex flex-col gap-2").children(
                    ...[...turns].reverse().map((turn) =>
                      h.div
                        .key(`pi-turn-${turn.turnIndex}`)
                        .class("sp-surface p-2.5 flex flex-col gap-1.5 text-xs")
                        .children(
                          h.div.class("flex items-center justify-between gap-2").children(
                            h.span.class("font-mono font-semibold text-[var(--sp-text)]").children(`Turn #${turn.turnIndex}`),
                            h.span.class("font-mono text-[10.5px] text-[var(--sp-text-muted)] tabular-nums").children(`step #${turn.workspaceStep}`)
                          ),
                          h.p.class("m-0 text-[11.5px] text-[var(--sp-text-subtle)] line-clamp-2").children(turn.prompt),
                          turn.parentBox
                            ? h.span.class("font-mono text-[10px] text-[var(--sp-accent)]").children(
                                `branched from ${turn.parentBox}#${turn.parentTurn ?? 0}`
                              )
                            : h.span.class("hidden").children(""),
                          h.div.class("flex items-center justify-end gap-1.5 pt-1").children(
                            h.button
                              .attr("type", "button")
                              .attr("data-fork-turn", String(turn.turnIndex))
                              .attr("disabled", state.forkingTurn !== null ? "true" : undefined)
                              .class("sp-btn sp-btn-secondary sp-btn-xs inline-flex items-center gap-1")
                              .on("click", opts.actions.onForkTurn(turn.turnIndex))
                              .children(forkIcon(h, "w-3 h-3"), h.span.children("Fork ↗"))
                          )
                        )
                    )
                  )
            )
          ),

        snap.selection.open
          ? h.div
              .id("pi-sel-bar")
              .attr("style", `left: ${snap.selection.left}px; top: ${snap.selection.top}px;`)
              .class("fixed z-50 flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--sp-control)] bg-[var(--sp-base)] shadow-lg text-[11px] font-mono")
              .children(
                h.button
                  .attr("type", "button")
                  .class("px-2 py-0.5 rounded hover:bg-[var(--sp-hover)] text-[var(--sp-text)] cursor-pointer")
                  .on("click", opts.actions.onCopyDeepLink("text"))
                  .children("Copy #:~:text="),
                snap.selection.blockId
                  ? h.button
                      .attr("type", "button")
                      .class("px-2 py-0.5 rounded hover:bg-[var(--sp-hover)] text-[var(--sp-accent)] cursor-pointer")
                      .on("click", opts.actions.onCopyDeepLink("block"))
                      .children(`#block-${snap.selection.blockId}`)
                  : h.span.class("hidden").children(""),
                h.button
                  .attr("type", "button")
                  .class("px-2 py-0.5 rounded bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] cursor-pointer")
                  .on("click", opts.actions.onAskSelection(snap.selection.text))
                  .children("Ask pi")
              )
          : h.span.class("hidden").children(""),

        ...snap.peerTags.map((tag) =>
          h.div
            .key(`pi-ptag-${tag.peerId}`)
            .attr("style", `left: ${tag.left}px; top: ${tag.top}px; background: ${tag.color};`)
            .class("fixed z-40 pointer-events-none px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold text-[#070b08] shadow-sm")
            .children(tag.label)
        )
      )
    );
}
