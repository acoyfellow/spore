import type * as Html from "effect/ui/html/Html";
import { StickyScrollMount } from "./chat-scroll";

export type GuiAppId = "hud" | "paint" | "invaders" | "calc" | "custom";

export interface GuiChatMessage {
  readonly id: string;
  readonly role: "user" | "agent" | "tool" | "rollback";
  readonly text: string;
}

export interface GuiLabState {
  readonly box: string;
  readonly busy: boolean;
  readonly running: boolean;
  readonly appId: GuiAppId;
  readonly theme: string;
  readonly epoch: number;
  readonly bootMs: number | null;
  readonly compileMs: number | null;
  readonly binaryBytes: number | null;
  readonly reloads: number;
  readonly rollbacks: number;
  readonly connected: boolean;
  readonly focused: boolean;
  readonly width: number;
  readonly height: number;
  readonly frames: number;
  readonly fps: number;
  readonly evSent: number;
  readonly prompt: string;
  readonly showSource: boolean;
  readonly source: string;
  readonly messages: ReadonlyArray<GuiChatMessage>;
  readonly error: string | null;
}

export const INITIAL_GUI_LAB_STATE: GuiLabState = {
  box: "lab-gui",
  busy: false,
  running: false,
  appId: "hud",
  theme: "spore",
  epoch: 0,
  bootMs: null,
  compileMs: null,
  binaryBytes: null,
  reloads: 0,
  rollbacks: 0,
  connected: false,
  focused: false,
  width: 480,
  height: 320,
  frames: 0,
  fps: 0,
  evSent: 0,
  prompt: "",
  showSource: false,
  source: "",
  messages: [
    {
      id: "m0",
      role: "agent",
      text: "Ready. Boot the pure-DO /dev/fb0 OS or pick a prompt to compile and hot-reload native aarch64 C apps with tcc while keeping the right framebuffer live.",
    },
  ],
  error: null,
};

const QUICK_PROMPTS = [
  "Switch OS to cyberpunk neon theme",
  "Build Space Invaders in C",
  "Build a Calculator in C",
  "Recolor aliens gold + turbo speed",
  "Test broken C syntax (verify auto-rollback)",
] as const;

const APPS: ReadonlyArray<{ id: GuiAppId; keyLabel: string; label: string }> = [
  { id: "hud", keyLabel: "F1", label: "HUD" },
  { id: "paint", keyLabel: "F2", label: "Paint" },
  { id: "invaders", keyLabel: "F3", label: "Invaders" },
  { id: "calc", keyLabel: "F4", label: "Calc" },
];

function badge(h: Html.H<any>, label: string, tone: "ok" | "warn" | "neutral" = "neutral") {
  const cls =
    tone === "ok"
      ? "border-[#16a34a]/40 dark:border-[#84ff4e]/40 text-[#15803d] dark:text-[#84ff4e] bg-[#eef8ed] dark:bg-[#112016]"
      : tone === "warn"
        ? "border-amber-500/40 text-amber-700 dark:text-amber-300 bg-amber-500/10"
        : "border-[#dce3d8] dark:border-[#1e3024] text-[#556158] dark:text-[#93ab97] bg-[#f5f7f3] dark:bg-[#0e1611]";
  return h.span.class(`px-2 py-0.5 text-[10px] border rounded-sm font-mono whitespace-nowrap ${cls}`).children(label);
}

export function renderGuiLabStage<M>(
  h: Html.H<M>,
  state: GuiLabState,
  opts: {
    canvasMount: Html.Element<M, never, Html.EventsOf<"div">, HTMLDivElement, "div">;
    onLaunch: (appId?: GuiAppId) => M;
    onStop: () => M;
    onPromptChange: (value: string) => M;
    onEvolve: (prompt?: string) => M;
    onToggleSource: () => M;
  }
) {
  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class(
        "border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] flex flex-col overflow-hidden"
      )
      .children(
        h.div
          .class(
            "px-3.5 py-2.5 border-b border-[#dce3d8] dark:border-[#1e3024] bg-[#f8faf7] dark:bg-[#070b08] flex flex-wrap items-center justify-between gap-2"
          )
          .children(
            h.div.class("flex flex-wrap items-center gap-2").children(
              h.span.class("text-xs font-mono font-semibold text-[#15803d] dark:text-[#84ff4e]").children(
                "spore.os"
              ),
              badge(h, "0 CONTAINERS", "ok"),
              badge(h, "tcc + /dev/fb0", "neutral"),
              state.connected ? badge(h, `LIVE · ${state.fps} FPS`, "ok") : badge(h, "IDLE", "neutral"),
              badge(h, state.focused ? "FOCUS: APP" : "FOCUS: CHAT", state.focused ? "ok" : "neutral")
            ),

            h.div.class("flex flex-wrap items-center gap-1.5").children(
              ...APPS.map((a) => {
                const active = state.running && state.appId === a.id;
                return h.button
                  .key(`app-btn-${a.id}`)
                  .attr("type", "button")
                  .attr("data-gui-app", a.id)
                  .attr("disabled", state.busy ? "true" : undefined)
                  .on("click", opts.onLaunch(a.id))
                  .class(
                    active
                      ? "px-2 py-1 text-[11px] font-mono font-semibold border border-[#16a34a] dark:border-[#84ff4e] bg-[#16a34a]/15 dark:bg-[#84ff4e]/15 text-[#15803d] dark:text-[#84ff4e] cursor-pointer"
                      : "px-2 py-1 text-[11px] font-mono border border-[#dce3d8] dark:border-[#1e3024] text-[#435248] dark:text-[#9cb4a1] hover:border-[#16a34a] cursor-pointer"
                  )
                  .children(`${a.keyLabel}:${a.label}`);
              }),
              h.button
                .attr("type", "button")
                .attr("id", "btn-gui-launch")
                .attr("disabled", state.busy ? "true" : undefined)
                .on("click", opts.onLaunch(state.appId))
                .class(
                  "px-2.5 py-1 text-[11px] font-mono font-semibold bg-[#15803d] hover:bg-[#166534] dark:bg-[#22c55e] dark:hover:bg-[#15803d] text-white dark:text-[#041108] disabled:opacity-50 cursor-pointer"
                )
                .children(state.busy ? "Compiling…" : state.running ? "Recompile" : "Boot OS"),
              state.running
                ? h.button
                    .attr("type", "button")
                    .attr("id", "btn-gui-stop")
                    .attr("disabled", state.busy ? "true" : undefined)
                    .on("click", opts.onStop())
                    .class(
                      "px-2 py-1 text-[11px] font-mono border border-[#dce3d8] dark:border-[#1e3024] text-[#556158] dark:text-[#93ab97] hover:border-red-500/50 hover:text-red-500 cursor-pointer"
                    )
                    .children("Stop")
                : h.span.class("hidden").children("")
            )
          ),

        h.div.class("grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#dce3d8] dark:divide-[#1e3024]").children(
          h.div.class("lg:col-span-5 flex flex-col bg-[#fafcf9] dark:bg-[#080d0a] min-h-[380px] max-h-[560px]").children(
            h.div.class("px-3.5 py-2 border-b border-[#dce3d8] dark:border-[#1e3024] flex items-center justify-between gap-2 text-[11px] font-mono").children(
              h.span.class("text-[#556158] dark:text-[#8aa38f]").children("SELF-EVOLVING C HARNESS"),
              h.button
                .attr("type", "button")
                .id("btn-gui-toggle-src")
                .on("click", opts.onToggleSource())
                .class("inline-flex items-center min-h-6 text-[10px] underline text-[#15803d] dark:text-[#84ff4e] cursor-pointer")
                .children(state.showSource ? "Show Chat" : "Inspect C Source")
            ),

            state.showSource
              ? h.pre
                  .class("flex-1 overflow-auto p-3 text-[10px] leading-relaxed font-mono bg-[#070b08] text-[#b9f6ca]")
                  .children(state.source || "Boot the OS to inspect /workspace/gui-*.c")
              : h.div
                  .id("gui-chat-scroll")
                  .class("flex-1 overflow-y-auto p-3.5 flex flex-col gap-2.5 font-mono text-xs")
                  .onMount(StickyScrollMount({ id: "gui-chat" }))
                  .children(
                  ...state.messages.map((m) =>
                    h.div
                      .key(m.id)
                      .class(
                        m.role === "user"
                          ? "text-[#0e1711] dark:text-[#ecfbf0]"
                          : m.role === "tool"
                            ? "px-2.5 py-1.5 text-[11px] border border-[#16a34a]/35 bg-[#16a34a]/10 text-[#15803d] dark:text-[#84ff4e]"
                            : m.role === "rollback"
                              ? "px-2.5 py-1.5 text-[11px] border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                              : "text-[#435248] dark:text-[#9cb4a1]"
                      )
                      .children(
                        m.role === "user"
                          ? `You> ${m.text}`
                          : m.role === "agent"
                            ? `Spore> ${m.text}`
                            : m.text
                      )
                  ),
                  state.busy
                    ? h.div.class("text-[11px] text-[#15803d] dark:text-[#84ff4e] animate-pulse").children(
                        "[tcc] compiling new aarch64 binary in background (framebuffer stays live)..."
                      )
                    : h.span.class("hidden").children("")
                ),

            h.div.class("p-3 border-t border-[#dce3d8] dark:border-[#1e3024] flex flex-col gap-2 bg-white dark:bg-[#0b120d]").children(
              h.div.class("flex flex-wrap gap-1.5").children(
                ...QUICK_PROMPTS.map((qp) =>
                  h.button
                    .key(qp)
                    .attr("type", "button")
                    .attr("disabled", state.busy ? "true" : undefined)
                    .on("click", opts.onEvolve(qp))
                    .class(
                      "px-2 py-1 text-[10px] font-mono border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#0e1611] text-[#35463b] dark:text-[#a6bca9] hover:border-[#16a34a] dark:hover:border-[#84ff4e] disabled:opacity-50 cursor-pointer"
                    )
                    .children(qp)
                )
              ),
              h.form
                .class("flex items-center gap-1.5")
                .on("submit", () => opts.onEvolve(), { preventDefault: true })
                .children(
                  h.input
                    .attr("aria-label", "Ask Spore to build, retheme, or modify the live C app")
                    .id("gui-prompt-input")
                    .attr("type", "text")
                    .attr("placeholder", "Ask Spore to build, retheme, or modify the live C app...")
                    .prop("value", state.prompt)
                    .on("input", (ev) => opts.onPromptChange(ev.value))
                    .class(
                      "flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] text-[#0e1711] dark:text-[#ecfdf2] focus:outline-none focus:border-[#16a34a] dark:focus:border-[#84ff4e]"
                    ),
                  h.button
                    .id("btn-gui-evolve")
                    .attr("type", "submit")
                    .attr("disabled", state.busy ? "true" : undefined)
                    .class(
                      "shrink-0 px-3 py-1.5 text-xs font-mono font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    )
                    .children("Evolve")
                )
            )
          ),

          h.div.class("lg:col-span-7 p-3.5 sm:p-4 flex flex-col gap-3 bg-[#f5f7f3] dark:bg-[#070b08]").children(
            h.div.class("flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#556158] dark:text-[#8aa38f]").children(
              h.span.children(`APP :: ${state.appId}.c (LIVE) · ${state.width}×${state.height} XR24`),
              h.span.children("Click canvas for keyboard (Arrows / A-D / Space) + mouse")
            ),

            state.running
              ? opts.canvasMount
              : h.div
                  .class(
                    "aspect-[3/2] w-full rounded-lg border border-dashed border-[#c7d4c2] dark:border-[#233829] bg-white dark:bg-[#0b120d] flex flex-col items-center justify-center gap-3 p-6 text-center"
                  )
                  .children(
                    h.div.class("text-xs font-mono uppercase tracking-wider text-[#15803d] dark:text-[#84ff4e]").children(
                      "Self-Evolving Pure-DO /dev/fb0 OS"
                    ),
                    h.p.class("text-xs text-[#556158] dark:text-[#93ab97] max-w-md leading-relaxed").children(
                      "Click Boot OS or any prompt on the left. Spore compiles native aarch64 C apps with tcc inside Linux 7.3, hot-reloads /dev/fb0 without freezing, and rolls back automatically if a compile fails."
                    ),
                    h.div.class("flex flex-wrap justify-center gap-2 pt-1").children(
                      h.button
                        .attr("type", "button")
                        .on("click", opts.onLaunch("invaders"))
                        .class(
                          "px-3.5 py-2 text-xs font-mono font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] cursor-pointer"
                        )
                        .children("Launch Space Invaders in C"),
                      h.button
                        .attr("type", "button")
                        .on("click", opts.onLaunch("hud"))
                        .class(
                          "px-3.5 py-2 text-xs font-mono border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] cursor-pointer"
                        )
                        .children("Launch Spore HUD")
                    )
                  ),

            h.div.class("grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono").children(
              h.div.class("p-2 border border-[#dce3d8] dark:border-[#1a291f] bg-white dark:bg-[#0d1510]").children(
                h.div.class("text-[10px] text-[#66746a] dark:text-[#7e9884]").children("Boot"),
                h.div.class("text-xs font-semibold text-[#111914] dark:text-[#ecfbf0]").children(
                  state.bootMs !== null ? `${state.bootMs} ms` : "—"
                )
              ),
              h.div.class("p-2 border border-[#dce3d8] dark:border-[#1a291f] bg-white dark:bg-[#0d1510]").children(
                h.div.class("text-[10px] text-[#66746a] dark:text-[#7e9884]").children("tcc Compile"),
                h.div.class("text-xs font-semibold text-[#111914] dark:text-[#ecfbf0]").children(
                  state.compileMs !== null ? `${state.compileMs} ms` : "—"
                )
              ),
              h.div.class("p-2 border border-[#dce3d8] dark:border-[#1a291f] bg-white dark:bg-[#0d1510]").children(
                h.div.class("text-[10px] text-[#66746a] dark:text-[#7e9884]").children("ELF Binary"),
                h.div.class("text-xs font-semibold text-[#111914] dark:text-[#ecfbf0]").children(
                  state.binaryBytes ? `${Math.round(state.binaryBytes / 1024)} KB` : "—"
                )
              ),
              h.div.class("p-2 border border-[#dce3d8] dark:border-[#1a291f] bg-white dark:bg-[#0d1510]").children(
                h.div.class("text-[10px] text-[#66746a] dark:text-[#7e9884]").children("Hot-Reloads"),
                h.div.class("text-xs font-semibold text-[#15803d] dark:text-[#84ff4e]").children(
                  `${state.reloads} (${state.rollbacks} rb)`
                )
              ),
              h.div.class("p-2 border border-[#dce3d8] dark:border-[#1a291f] bg-white dark:bg-[#0d1510]").children(
                h.div.class("text-[10px] text-[#66746a] dark:text-[#7e9884]").children("evdev"),
                h.div.class("text-xs font-semibold text-[#111914] dark:text-[#ecfbf0]").children(
                  `${state.evSent} ev · ${state.frames} f`
                )
              )
            )
          )
        )
      )
  );
}
