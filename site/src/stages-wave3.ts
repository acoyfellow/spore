import type { Html } from "effect/ui/html";

export interface TimeTravelFrame {
  readonly step: number;
  readonly label: string;
  readonly timeMs: number;
  readonly cmd: string;
  readonly output: string;
  readonly exitCode: number;
  readonly generation: number;
  readonly dirtyPages: number;
  readonly compressedBytes: number;
  readonly saveMs: number;
}

export interface TimeTravelState {
  readonly box: string;
  readonly loading: boolean;
  readonly takingOver: boolean;
  readonly error: string | null;
  readonly totalMs: number | null;
  readonly frames: ReadonlyArray<TimeTravelFrame>;
  readonly selectedStep: number;
  readonly forkedBox: string | null;
  readonly forkedStep: number | null;
  readonly forkedMs: number | null;
  readonly forkedFiles: number | null;
  readonly ptyEpoch: number;
}

export const INITIAL_TIMETRAVEL_STATE: TimeTravelState = {
  box: "lab-timetravel",
  loading: false,
  takingOver: false,
  error: null,
  totalMs: null,
  frames: [],
  selectedStep: 2,
  forkedBox: null,
  forkedStep: null,
  forkedMs: null,
  forkedFiles: null,
  ptyEpoch: 0,
};

export interface TuiState {
  readonly box: string;
  readonly seeded: boolean;
  readonly loading: boolean;
  readonly hibernated: boolean;
  readonly error: string | null;
  readonly generation: number | null;
  readonly dirtyPages: number | null;
  readonly compressedBytes: number | null;
  readonly saveMs: number | null;
  readonly restoreMs: number | null;
  readonly screenSnapshot: string | null;
  readonly ptyEpoch: number;
  readonly pendingCmd: string | null;
}

export const INITIAL_TUI_STATE: TuiState = {
  box: "lab-tui-live",
  seeded: false,
  loading: false,
  hibernated: false,
  error: null,
  generation: null,
  dirtyPages: null,
  compressedBytes: null,
  saveMs: null,
  restoreMs: null,
  screenSnapshot: null,
  ptyEpoch: 1,
  pendingCmd: null,
};

export interface MultiplayerState {
  readonly roomBox: string;
  readonly peers: number;
  readonly bobForkedBox: string | null;
  readonly forking: boolean;
  readonly forkMs: number | null;
  readonly filesCopied: number | null;
  readonly error: string | null;
  readonly bobEpoch: number;
}

export const INITIAL_MULTIPLAYER_STATE: MultiplayerState = {
  roomBox: "lab-mp-live",
  peers: 2,
  bobForkedBox: null,
  forking: false,
  forkMs: null,
  filesCopied: null,
  error: null,
  bobEpoch: 1,
};

export interface SkinState {
  readonly box: string;
  readonly loading: boolean;
  readonly error: string | null;
  readonly html: string;
  readonly generation: number | null;
  readonly saveMs: number | null;
  readonly execMs: number | null;
  readonly autoRewound: boolean;
  readonly brickError: string | null;
  readonly restoredGeneration: number | null;
  readonly rewindMs: number | null;
}

export const INITIAL_SKIN_STATE: SkinState = {
  box: "lab-skin-live",
  loading: false,
  error: null,
  html: "",
  generation: null,
  saveMs: null,
  execMs: null,
  autoRewound: false,
  brickError: null,
  restoredGeneration: null,
  rewindMs: null,
};

type PtySlot<M> = (h: Html.H<M>) => Html.Element<M, never, Html.EventsOf<"div">, HTMLDivElement, "div">;

const stripAnsiText = (raw: string) => raw.replaceAll(/\u001b\[[0-9;]*[a-zA-Z]/g, "");

export const renderTimeTravelStage = <M>(
  h: Html.H<M>,
  p: {
    readonly state: TimeTravelState;
    readonly onRecord: () => M;
    readonly onSelectStep: (step: number) => M;
    readonly onTakeOver: (step: number) => M;
    readonly renderForkPty: PtySlot<M>;
  }
) => {
  const st = p.state;
  const activeFrame = st.frames.find((f) => f.step === st.selectedStep) || st.frames[0] || null;
  return h.div
    .class("flex flex-col gap-4")
    .children(
      h.div
        .class("p-4 border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] flex flex-col gap-3")
        .children(
          h.div
            .class("flex flex-wrap items-center justify-between gap-2")
            .children(
              h.div
                .class("flex flex-col gap-0.5")
                .children(
                  h.span.class("text-xs font-semibold text-[#0e1711] dark:text-[#ecfdf2]").children("Forkable Asciinema · RAM Snapshots per Step"),
                  h.span
                    .class("text-[11px] text-[#4e6154] dark:text-[#8aa391]")
                    .children("Record a stateful 3-step Linux session, scrub any frame, and fork a live /dev/pts/0 shell at that exact moment.")
                ),
              h.button
                .attr("type", "button")
                .attr("data-wave3", "tt-record")
                .class(
                  "px-3 py-1.5 text-xs font-semibold bg-[#15803d] text-white hover:bg-[#15803d] dark:bg-[#84ff4e] dark:text-[#070b08] cursor-pointer"
                )
                .on("click", p.onRecord())
                .children(st.loading ? "Recording 3 steps..." : st.frames.length ? "Re-record Session" : "Record 3-Step Session")
            ),
          st.error
            ? h.div.class("text-xs text-red-600 dark:text-red-400").children(st.error)
            : h.span.class("hidden").children(""),
          st.frames.length > 0
            ? h.div
                .class("flex flex-col gap-3")
                .children(
                  h.div
                    .class("grid grid-cols-1 sm:grid-cols-3 gap-2")
                    .children(
                      ...st.frames.map((f) => {
                        const selected = activeFrame?.step === f.step;
                        return h.button
                          .key(`tt-f-${f.step}`)
                          .attr("type", "button")
                          .attr("data-tt-step", String(f.step))
                          .class(
                            selected
                              ? "text-left p-2.5 border border-[#16a34a] dark:border-[#84ff4e] ring-1 ring-inset ring-[#16a34a] dark:ring-[#84ff4e] bg-[#eef8ed] dark:bg-[#122017] cursor-pointer flex flex-col gap-1"
                              : "text-left p-2.5 border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#0e1611] hover:border-[#16a34a] cursor-pointer flex flex-col gap-1"
                          )
                          .on("click", p.onSelectStep(f.step))
                          .children(
                            h.div
                              .class("flex items-center justify-between text-[11px] font-semibold")
                              .children(
                                h.span.children(`Step ${f.step} · ${f.label}`),
                                h.span.class("tabular-nums text-[#15803d] dark:text-[#84ff4e]").children(`Gen ${f.generation}`)
                              ),
                            h.div
                              .class("text-[10px] text-[#4e6154] dark:text-[#8aa391] tabular-nums")
                              .children(`t=${f.timeMs}ms · ${f.dirtyPages} pages · ${(f.compressedBytes / 1024).toFixed(1)} KB · save ${f.saveMs}ms`)
                          );
                      })
                    ),
                  activeFrame
                    ? h.div
                        .class("p-3 border border-[#dce3d8] dark:border-[#1e3024] bg-[#070b08] text-[#dcfce7] flex flex-col gap-2")
                        .children(
                          h.div
                            .class("flex flex-wrap items-center justify-between gap-2 text-[11px]")
                            .children(
                              h.span.class("text-[#84ff4e] font-semibold").children(`Replay Frame #${activeFrame.step} (RAM Gen ${activeFrame.generation})`),
                              h.button
                                .attr("type", "button")
                                .attr("data-wave3", "tt-takeover")
                                .class(
                                  "px-2.5 py-1 text-xs font-semibold bg-[#84ff4e] text-[#070b08] hover:opacity-90 cursor-pointer"
                                )
                                .on("click", p.onTakeOver(activeFrame.step))
                                .children(st.takingOver ? "Forking live shell..." : `Take Over Here (Step ${activeFrame.step})`)
                            ),
                          h.pre
                            .class("text-[11px] leading-relaxed whitespace-pre-wrap break-all text-[#9fd4b0] m-0")
                            .children(`$ ${activeFrame.cmd}\n${stripAnsiText(activeFrame.output)}`)
                        )
                    : h.span.class("hidden").children("")
                )
            : h.div
                .class("p-4 border border-dashed border-[#dce3d8] dark:border-[#1e3024] text-xs text-[#4e6154] dark:text-[#8aa391]")
                .children("Click Record 3-Step Session to capture 3 Linux states + compressed RAM page-delta snapshots.")
        ),
      st.forkedBox
        ? h.div
            .class("border border-[#16a34a] dark:border-[#84ff4e] bg-white dark:bg-[#0b120d] flex flex-col")
            .children(
              h.div
                .class("px-3 py-2 border-b border-[#dce3d8] dark:border-[#1e3024] flex flex-wrap items-center justify-between gap-2 text-xs")
                .children(
                  h.span
                    .class("font-semibold text-[#15803d] dark:text-[#84ff4e]")
                    .children(`● Live Forked PTY · ${st.forkedBox} (from Step ${st.forkedStep})`),
                  h.span
                    .class("text-[11px] text-[#4e6154] dark:text-[#8aa391] tabular-nums")
                    .children(`${st.forkedFiles ?? 0} files restored · ${st.forkedMs ?? 0}ms · interactive /dev/pts/0`)
                ),
              h.div.class("h-64 relative bg-[#f5f7f3] dark:bg-[#070b08] p-2").children(p.renderForkPty(h))
            )
        : h.span.class("hidden").children("")
    );
};

export const renderTuiStage = <M>(
  h: Html.H<M>,
  p: {
    readonly state: TuiState;
    readonly onLaunchTui: () => M;
    readonly onLaunchVi: () => M;
    readonly onHibernate: () => M;
    readonly onWake: () => M;
    readonly renderTuiPty: PtySlot<M>;
  }
) => {
  const st = p.state;
  return h.div
    .class("flex flex-col gap-4")
    .children(
      h.div
        .class("p-4 border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] flex flex-col gap-3")
        .children(
          h.div
            .class("flex flex-wrap items-center justify-between gap-2")
            .children(
              h.div
                .class("flex flex-col gap-0.5")
                .children(
                  h.span.class("text-xs font-semibold text-[#0e1711] dark:text-[#ecfdf2]").children("Hibernating BusyBox vi / ANSI TUI"),
                  h.span
                    .class("text-[11px] text-[#4e6154] dark:text-[#8aa391]")
                    .children("Run a live TUI or vi in /dev/pts/0, snapshot VM RAM to DO SQLite, drop the PTY, then wake & resume live.")
                ),
              h.div
                .class("flex flex-wrap items-center gap-1.5")
                .children(
                  h.button
                    .attr("type", "button")
                    .attr("data-wave3", "tui-launch")
                    .class(
                      "px-2.5 py-1 text-xs border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#0e1611] hover:border-[#16a34a] cursor-pointer"
                    )
                    .on("click", p.onLaunchTui())
                    .children("Launch ANSI TUI"),
                  h.button
                    .attr("type", "button")
                    .attr("data-wave3", "tui-vi")
                    .class(
                      "px-2.5 py-1 text-xs border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#0e1611] hover:border-[#16a34a] cursor-pointer"
                    )
                    .on("click", p.onLaunchVi())
                    .children("Launch BusyBox vi"),
                  !st.hibernated
                    ? h.button
                        .attr("type", "button")
                        .attr("data-wave3", "tui-hibernate")
                        .class(
                          "px-3 py-1 text-xs font-semibold bg-[#15803d] text-white dark:bg-[#84ff4e] dark:text-[#070b08] cursor-pointer"
                        )
                        .on("click", p.onHibernate())
                        .children(st.loading ? "Snapshotting RAM..." : "Hibernate RAM")
                    : h.button
                        .attr("type", "button")
                        .attr("data-wave3", "tui-wake")
                        .class(
                          "px-3 py-1 text-xs font-semibold bg-[#15803d] text-white dark:bg-[#84ff4e] dark:text-[#070b08] cursor-pointer"
                        )
                        .on("click", p.onWake())
                        .children(st.loading ? "Restoring RAM..." : "Wake & Resume Live")
                )
            ),
          st.error ? h.div.class("text-xs text-red-600 dark:text-red-400").children(st.error) : h.span.class("hidden").children(""),
          h.div
            .class("flex flex-wrap items-center gap-3 text-[11px] text-[#4e6154] dark:text-[#8aa391] tabular-nums")
            .children(
              h.span
                .class(st.hibernated ? "font-semibold text-amber-600 dark:text-amber-400" : "font-semibold text-[#15803d] dark:text-[#84ff4e]")
                .children(st.hibernated ? "◐ HIBERNATED (PTY closed · RAM in SQLite)" : "● LIVE /dev/pts/0"),
              st.generation !== null
                ? h.span.children(
                    `Gen ${st.generation} · ${st.dirtyPages ?? 0} dirty pages · ${((st.compressedBytes ?? 0) / 1024).toFixed(1)} KB · save ${st.saveMs ?? 0}ms`
                  )
                : h.span.children(""),
              st.restoreMs !== null ? h.span.class("text-[#15803d] dark:text-[#84ff4e]").children(`resumed in ${st.restoreMs}ms`) : h.span.children("")
            )
        ),
      h.div
        .class("border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] h-80 relative p-2")
        .children(p.renderTuiPty(h))
    );
};

export const renderMultiplayerStage = <M>(
  h: Html.H<M>,
  p: {
    readonly state: MultiplayerState;
    readonly onAliceDemo: () => M;
    readonly onBobDemo: () => M;
    readonly onForkUniverse: () => M;
    readonly renderAlicePty: PtySlot<M>;
    readonly renderBobPty: PtySlot<M>;
  }
) => {
  const st = p.state;
  return h.div
    .class("flex flex-col gap-4")
    .children(
      h.div
        .class("p-4 border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] flex flex-wrap items-center justify-between gap-2")
        .children(
          h.div
            .class("flex flex-col gap-0.5")
            .children(
              h.span.class("text-xs font-semibold text-[#0e1711] dark:text-[#ecfdf2]").children("Multiplayer Shared PTY + Fork My Universe"),
              h.span
                .class("text-[11px] text-[#4e6154] dark:text-[#8aa391]")
                .children("Both panes attach to one live DO /dev/pts/0 room. Type in either pane to mirror keystrokes, or fork Bob into a private DO.")
            ),
          h.div
            .class("flex flex-wrap items-center gap-1.5")
            .children(
              h.button
                .attr("type", "button")
                .attr("data-wave3", "mp-alice-tick")
                .class(
                  "px-2.5 py-1 text-xs border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#0e1611] hover:border-[#16a34a] cursor-pointer"
                )
                .on("click", p.onAliceDemo())
                .children("Alice: Live Ticker"),
              h.button
                .attr("type", "button")
                .attr("data-wave3", "mp-bob-ping")
                .class(
                  "px-2.5 py-1 text-xs border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#0e1611] hover:border-[#16a34a] cursor-pointer"
                )
                .on("click", p.onBobDemo())
                .children("Bob: Write File"),
              h.button
                .attr("type", "button")
                .attr("data-wave3", "mp-fork")
                .class(
                  "px-3 py-1 text-xs font-semibold bg-[#15803d] text-white dark:bg-[#84ff4e] dark:text-[#070b08] cursor-pointer"
                )
                .on("click", p.onForkUniverse())
                .children(st.forking ? "Forking DO..." : st.bobForkedBox ? "Re-fork Bob Universe" : "Fork My Universe")
            )
        ),
      st.error ? h.div.class("text-xs text-red-600 dark:text-red-400").children(st.error) : h.span.class("hidden").children(""),
      h.div
        .class("grid grid-cols-1 lg:grid-cols-2 gap-3")
        .children(
          h.div
            .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] flex flex-col")
            .children(
              h.div
                .class("px-3 py-1.5 border-b border-[#dce3d8] dark:border-[#1e3024] flex items-center justify-between text-[11px]")
                .children(
                  h.span.class("font-semibold text-[#15803d] dark:text-[#84ff4e]").children(`● Alice · ${st.roomBox} (shared)`),
                  h.span.class("text-[#4e6154] dark:text-[#8aa391] tabular-nums").children(`${st.peers} peer(s)`)
                ),
              h.div.class("h-72 relative bg-[#f5f7f3] dark:bg-[#070b08] p-2").children(p.renderAlicePty(h))
            ),
          h.div
            .class(
              st.bobForkedBox
                ? "border border-[#16a34a] dark:border-[#84ff4e] ring-1 ring-inset ring-[#16a34a] dark:ring-[#84ff4e] bg-white dark:bg-[#0b120d] flex flex-col"
                : "border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] flex flex-col"
            )
            .children(
              h.div
                .class("px-3 py-1.5 border-b border-[#dce3d8] dark:border-[#1e3024] flex items-center justify-between text-[11px]")
                .children(
                  h.span
                    .class("font-semibold text-[#15803d] dark:text-[#84ff4e]")
                    .children(st.bobForkedBox ? `● Bob · PRIVATE FORK (${st.bobForkedBox})` : `● Bob · ${st.roomBox} (shared)`),
                  h.span
                    .class("text-[#4e6154] dark:text-[#8aa391] tabular-nums")
                    .children(
                      st.bobForkedBox
                        ? `forked ${st.filesCopied ?? 0} files in ${st.forkMs ?? 0}ms`
                        : "same /dev/pts/0"
                    )
                ),
              h.div.class("h-72 relative bg-[#f5f7f3] dark:bg-[#070b08] p-2").children(p.renderBobPty(h))
            )
        )
    );
};

export const renderSkinStage = <M>(
  h: Html.H<M>,
  p: {
    readonly state: SkinState;
    readonly onRender: (action: "render" | "rewrite" | "brick" | "reset") => M;
    readonly renderSkinPty: PtySlot<M>;
  }
) => {
  const st = p.state;
  return h.div
    .class("flex flex-col gap-4")
    .children(
      h.div
        .class("p-4 border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] flex flex-col gap-3")
        .children(
          h.div
            .class("flex flex-col gap-2.5")
            .children(
              h.div
                .class("flex flex-col gap-0.5")
                .children(
                  h.span.class("text-xs font-semibold text-[#0e1711] dark:text-[#ecfdf2]").children("Self-Rewriting Page + Auto-Rewind on Brick"),
                  h.span
                    .class("text-[11px] text-[#4e6154] dark:text-[#8aa391]")
                    .children("Edit /workspace/skin.sh in the live PTY to rewrite the preview served from the DO. Brick it to trigger automatic RAM + workspace rewind.")
                ),
              h.div
                .class("flex flex-wrap items-center gap-1.5")
                .children(
                  h.button
                    .attr("type", "button")
                    .attr("data-wave3", "skin-render")
                    .class(
                      "px-2.5 py-1 text-xs border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#0e1611] hover:border-[#16a34a] cursor-pointer"
                    )
                    .on("click", p.onRender("render"))
                    .children(st.loading ? "Rendering..." : "Render Preview"),
                  h.button
                    .attr("type", "button")
                    .attr("data-wave3", "skin-rewrite")
                    .class(
                      "px-2.5 py-1 text-xs font-semibold bg-[#15803d] text-white dark:bg-[#84ff4e] dark:text-[#070b08] cursor-pointer"
                    )
                    .on("click", p.onRender("rewrite"))
                    .children("Rewrite Theme Live"),
                  h.button
                    .attr("type", "button")
                    .attr("data-wave3", "skin-brick")
                    .class("px-2.5 py-1 text-xs font-semibold border border-red-500/60 text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer")
                    .on("click", p.onRender("brick"))
                    .children("Brick Handler"),
                  h.button
                    .attr("type", "button")
                    .attr("data-wave3", "skin-reset")
                    .class("px-2 py-1 text-xs border border-[#dce3d8] dark:border-[#1e3024] text-[#4e6154] dark:text-[#8aa391] cursor-pointer")
                    .on("click", p.onRender("reset"))
                    .children("Reset v1")
                )
            ),
          h.div
            .class("min-h-6 flex items-center")
            .children(
              st.autoRewound
                ? h.div
                    .class("w-full p-2 border border-amber-500/60 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300")
                    .children(
                      `AUTO-REWOUND in ${st.rewindMs ?? 0}ms → restored clean Gen ${st.restoredGeneration ?? 1} after brick: ${st.brickError || "invalid output"}`
                    )
                : st.generation !== null
                  ? h.div
                      .class("text-[11px] text-[#15803d] dark:text-[#84ff4e] tabular-nums")
                      .children(`● Healthy · saved clean RAM Gen ${st.generation} (${st.saveMs ?? 0}ms) · render ${st.execMs ?? 0}ms`)
                  : h.span
                      .class("text-[11px] text-[var(--sp-text-subtle)]")
                      .children("Ready — click Render Preview or Rewrite Theme Live.")
            ),
          st.error ? h.div.class("text-xs text-red-600 dark:text-red-400").children(st.error) : h.span.class("hidden").children("")
        ),
      h.div
        .class("grid grid-cols-1 lg:grid-cols-2 gap-3")
        .children(
          h.div
            .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] flex flex-col")
            .children(
              h.div
                .class("px-3 py-1.5 border-b border-[#dce3d8] dark:border-[#1e3024] flex items-center justify-between text-[11px]")
                .children(
                  h.span.class("font-semibold").children("Live DO Preview (/workspace/skin.sh)"),
                  h.span.class("text-[#4e6154] dark:text-[#8aa391]").children(st.autoRewound ? "recovered" : "live")
                ),
              st.html
                ? h.iframe
                    .attr("title", "Live DO Skin Preview")
                    .attr("sandbox", "")
                    .attr("srcdoc", st.html)
                    .class("w-full h-72 border-0 bg-[#070b08]")
                    .children()
                : h.div
                    .class("h-72 flex items-center justify-center p-4 text-xs text-[#4e6154] dark:text-[#8aa391]")
                    .children("Click Render Preview or Rewrite Theme Live to execute /workspace/skin.sh inside the DO.")
            ),
          h.div
            .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] flex flex-col")
            .children(
              h.div
                .class("px-3 py-1.5 border-b border-[#dce3d8] dark:border-[#1e3024] flex items-center justify-between text-[11px]")
                .children(
                  h.span.class("font-semibold text-[#15803d] dark:text-[#84ff4e]").children(`● Live PTY Editor · ${st.box}`),
                  h.span.class("text-[#4e6154] dark:text-[#8aa391]").children("cat /workspace/skin.sh")
                ),
              h.div.class("h-72 overflow-hidden relative bg-[#f5f7f3] dark:bg-[#070b08] p-2").children(p.renderSkinPty(h))
            )
        )
    );
};
