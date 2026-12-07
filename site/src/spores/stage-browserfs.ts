import type * as Html from "effect/ui/html/Html";

const HTTPS_P = "https:" + String.fromCharCode(47, 47);

export interface BrowserFsLabState {
  readonly url: string;
  readonly running: boolean;
  readonly error: string | null;
  readonly result: {
    readonly url: string;
    readonly status: number;
    readonly title: string;
    readonly wordCount: number;
    readonly linkCount: number;
    readonly links: ReadonlyArray<string>;
    readonly unixPipeOut: string;
    readonly wallMs: number;
    readonly chromiumScreenshotBase64?: string | null;
    readonly chromiumEngine?: string | null;
    readonly chromiumTitle?: string | null;
    readonly chromiumMs?: number | null;
    readonly taint: {
      readonly markedUntrustedWeb: boolean;
      readonly bitboardHex: string;
      readonly mcpWriteFenced: boolean;
      readonly verdict: string;
    };
  } | null;
}

export const INITIAL_BROWSERFS_STATE: BrowserFsLabState = {
  url: HTTPS_P + "example.com",
  running: false,
  error: null,
  result: null,
};

export function renderBrowserFsStage<M>(
  h: Html.H<M>,
  st: BrowserFsLabState,
  opts: {
    onUrlChange: (value: string) => M;
    onRun: (url?: string) => M;
  }
) {
  const r = st.result;
  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-3")
      .children(
        h.form
          .class("flex flex-wrap items-center gap-2")
          .on("submit", () => opts.onRun(), { preventDefault: true })
          .children(
            h.input
              .attr("aria-label", "browserfs url input")
              .id("browserfs-url-input")
              .attr("type", "url")
              .prop("value", st.url)
              .on("input", (ev) => opts.onUrlChange(ev.value))
              .class(
                "flex-1 min-w-[220px] px-3 py-2 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a]"
              ),
            h.button
              .id("btn-browserfs-run")
              .attr("type", "submit")
              .attr("disabled", st.running ? "true" : undefined)
              .class("px-4 py-2 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer")
              .children(st.running ? "Mounting /mnt/browser…" : "Mount & Pipe in Linux 7.3 →")
          ),
        h.div.class("flex flex-wrap items-center gap-1.5 text-[11px] font-mono").children(
          ...[
            HTTPS_P + "example.com",
            HTTPS_P + "spore.customer0.dev",
            HTTPS_P + "developers.cloudflare.com",
          ].map((presetUrl) =>
            h.button
              .key(`bfs-${presetUrl}`)
              .attr("type", "button")
              .class("inline-flex items-center min-h-6 px-2 py-0.5 border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] cursor-pointer")
              .on("click", opts.onRun(presetUrl))
              .children(presetUrl.replace(HTTPS_P, ""))
          )
        ),
        st.error
          ? h.div.class("p-2.5 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300").children(st.error)
          : h.span.class("hidden").children("")
      ),

    r
      ? h.div.class("grid grid-cols-1 lg:grid-cols-2 gap-3").children(
          h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-[#070b08] text-[#ecfdf2] p-4 flex flex-col gap-2 font-mono text-xs").children(
            h.div.class("flex items-center justify-between text-[11px] text-[#84ff4e]").children(
              h.span.children("UNIX PIPE ON /workspace/browser/*"),
              h.span.children(`HTTP ${r.status} · ${r.wallMs}ms`)
            ),
            h.pre.class("text-[11px] text-[#dcfce7] whitespace-pre-wrap break-words m-0").children(r.unixPipeOut)
          ),
          h.div.class("border border-amber-500/40 bg-amber-500/5 p-4 flex flex-col gap-2 font-mono text-xs").children(
            h.div.class("flex items-center justify-between").children(
              h.span.class("font-bold text-amber-700 dark:text-amber-300").children("KW_WARDEN TAINT FENCE"),
              h.span.class("px-1.5 py-0.5 text-[10px] bg-amber-500/20 text-amber-700 dark:text-amber-300").children(
                `BITBOARD ${r.taint.bitboardHex}`
              )
            ),
            h.p.class("text-[11px] text-[#4e6154] dark:text-[#8aa391] m-0 leading-relaxed").children(r.taint.verdict),
            h.div.class("text-[11px] text-[#556158] dark:text-[#8aa391]").children(
              `Extracted ${r.wordCount} words · ${r.linkCount} links from ${r.title}`
            )
          ),
          r.chromiumScreenshotBase64
            ? h.div.class("lg:col-span-2 border border-[#16a34a]/40 bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-2 font-mono text-xs").children(
                h.div.class("flex flex-wrap items-center justify-between gap-2 text-[11px]").children(
                  h.span.class("font-bold text-[#15803d] dark:text-[#84ff4e]").children(
                    `REAL HEADLESS CHROMIUM (${r.chromiumEngine || "cf-browser-rendering"} · 0 CONTAINERS)`
                  ),
                  h.span.class("text-[#677b6e] dark:text-[#8aa391]").children(
                    `${r.chromiumTitle || r.title} · ${r.chromiumMs ?? 0}ms · UNTRUSTED_WEB tainted`
                  )
                ),
                h.img
                  .attr("src", `data:image/png;base64,${r.chromiumScreenshotBase64}`)
                  .attr("alt", `Live Chromium screenshot of ${r.url}`)
                  .class("w-full max-h-[420px] object-contain border border-[#dce3d8] dark:border-[#1e3024] bg-[#070b08]")
              )
            : h.span.class("hidden").children("")
        )
      : h.div
          .class("border border-dashed border-[#cdd7c9] dark:border-[#1e3024] p-6 text-center text-xs font-mono text-[#556158] dark:text-[#8aa391]")
          .children("Mount any public https:// URL as plain Linux files (/title, /text, /links), pipe through Unix tools, and observe automatic UNTRUSTED_WEB taint fencing.")
  );
}
