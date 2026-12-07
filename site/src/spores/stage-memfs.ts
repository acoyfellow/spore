import type * as Html from "effect/ui/html/Html";

export interface MemFsMatch {
  readonly slug: string;
  readonly title: string;
  readonly path: string;
  readonly score: number;
  readonly snippet: string;
}

export interface MemFsLabState {
  readonly running: boolean;
  readonly error: string | null;
  readonly engine: string | null;
  readonly docCount: number;
  readonly query: string;
  readonly matches: ReadonlyArray<MemFsMatch>;
  readonly unixPipeOut: string;
  readonly wallMs: number | null;
  readonly docTitle: string;
  readonly docBody: string;
}

export const INITIAL_MEMFS_STATE: MemFsLabState = {
  running: false,
  error: null,
  engine: null,
  docCount: 0,
  query: "how do we stop secret exfiltration in the kernel",
  matches: [],
  unixPipeOut: "",
  wallMs: null,
  docTitle: "",
  docBody: "",
};

function engineBadge(engine: string | null) {
  if (!engine) {return "engine: (idle)";}
  if (engine.indexOf("@cf/") === 0) {return `engine: ${engine}`;}
  return `engine: ${engine} (deterministic fallback)`;
}

export function renderMemFsStage<M>(
  h: Html.H<M>,
  st: MemFsLabState,
  opts: {
    onQueryChange: (value: string) => M;
    onSearch: () => M;
    onDocTitle: (value: string) => M;
    onDocBody: (value: string) => M;
    onUpsert: () => M;
  }
) {
  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-3")
      .children(
        h.div.class("flex flex-col gap-0.5").children(
          h.div.class("text-xs font-semibold").children("Plan 9 /mnt/mem · Semantic Memory over Workers AI Embeddings"),
          h.div.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children(
            "Indexes operational memories into /workspace/mem, embeds them with @cf/baai/bge-small-en-v1.5 when env.AI is bound, and ranks matches by cosine similarity with a deterministic trigram fallback."
          )
        ),
        h.form
          .class("flex flex-wrap items-center gap-2")
          .on("submit", () => opts.onSearch(), { preventDefault: true })
          .children(
            h.input
              .attr("aria-label", "memfs query input")
              .id("memfs-query-input")
              .attr("type", "text")
              .prop("value", st.query)
              .on("input", (ev) => opts.onQueryChange(ev.value))
              .class(
                "flex-1 min-w-[240px] px-3 py-2 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a]"
              ),
            h.button
              .id("btn-memfs-search")
              .attr("type", "submit")
              .attr("disabled", st.running ? "true" : undefined)
              .class("px-4 py-2 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer")
              .on("click", opts.onSearch())
              .children(st.running ? "Embedding…" : "Semantic Search →")
          ),
        h.div.class("flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]").children(
          h.span
            .class(
              st.engine && st.engine.indexOf("@cf/") === 0
                ? "px-2 py-0.5 border border-[#16a34a]/50 text-[#15803d] dark:text-[#84ff4e] bg-[#16a34a]/5"
                : "px-2 py-0.5 border border-[#cdd7c9] dark:border-[#1e3024]"
            )
            .children(engineBadge(st.engine)),
          h.span.children(`docs: ${st.docCount}`),
          h.span.children(`wall: ${st.wallMs ?? 0}ms`)
        ),
        st.error
          ? h.div.class("p-2.5 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300").children(st.error)
          : h.span.class("hidden").children("")
      ),

    st.matches.length
      ? h.div.class("grid grid-cols-1 lg:grid-cols-2 gap-3").children(
          h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-3.5 flex flex-col gap-2").children(
            h.div.class("text-[11px] font-mono font-bold text-[#15803d] dark:text-[#84ff4e]").children(
              `RANKED COSINE MATCHES (${st.matches.length})`
            ),
            ...st.matches.map((match, index) =>
              h.div
                .key(`memfs-match-${match.slug}`)
                .class("border border-[#dce3d8] dark:border-[#1e3024] p-2.5 flex flex-col gap-1")
                .children(
                  h.div.class("flex items-center justify-between gap-2 font-mono text-xs").children(
                    h.span.class("font-semibold truncate").children(`${index + 1}. ${match.title}`),
                    h.span.class("text-[10px] text-[#15803d] dark:text-[#84ff4e]").children(match.score.toFixed(4))
                  ),
                  h.div.class("h-1 w-full bg-[#eef2ea] dark:bg-[#12211a]").children(
                    h.div
                      .class("h-1 bg-[#15803d] dark:bg-[#84ff4e]")
                      .attr("style", `width: ${Math.max(2, Math.round(Math.max(0, Math.min(1, match.score)) * 100))}%`)
                      .children("")
                  ),
                  h.div.class("text-[10px] font-mono text-[#4e6154] dark:text-[#8aa391] truncate").children(match.path),
                  h.p.class("text-[11px] text-[#556158] dark:text-[#8aa391] m-0 leading-relaxed").children(match.snippet)
                )
            )
          ),
          h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-[#070b08] text-[#ecfdf2] p-3.5 flex flex-col gap-2").children(
            h.div.class("flex items-center justify-between text-[11px] font-mono text-[#84ff4e]").children(
              h.span.children("cat /workspace/mem/query_result.json | jq"),
              h.span.class("text-[#8aa391]").children(`${st.wallMs ?? 0}ms`)
            ),
            h.pre.class("text-[11px] text-[#dcfce7] overflow-x-auto m-0 whitespace-pre-wrap break-words").children(
              st.unixPipeOut || "(no pipe output)"
            )
          )
        )
      : h.div
          .class("border border-dashed border-[#cdd7c9] dark:border-[#1e3024] p-6 text-center text-xs font-mono text-[#556158] dark:text-[#8aa391]")
          .children("Run a semantic search to embed the four Spore operational memories and rank them inside /workspace/mem."),

    h.div
      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-2")
      .children(
        h.div.class("text-xs font-semibold").children("Add Memory · upsert /workspace/mem/<slug>.txt"),
        h.input
          .attr("aria-label", "memory title")
          .id("memfs-doc-title-input")
          .attr("type", "text")
          .attr("placeholder", "memory title")
          .prop("value", st.docTitle)
          .on("input", (ev) => opts.onDocTitle(ev.value))
          .class(
            "w-full px-3 py-2 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a]"
          ),
        h.textarea
          .attr("aria-label", "memory body")
          .id("memfs-doc-body-input")
          .attr("rows", "4")
          .attr("placeholder", "memory body")
          .prop("value", st.docBody)
          .on("input", (ev) => opts.onDocBody(ev.value))
          .class(
            "w-full p-3 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a]"
          ),
        h.div.class("flex justify-end").children(
          h.button
            .id("btn-memfs-upsert")
            .attr("type", "button")
            .attr("disabled", st.running ? "true" : undefined)
            .class("px-4 py-2 text-xs font-semibold border border-[#16a34a] dark:border-[#84ff4e] text-[#15803d] dark:text-[#84ff4e] hover:bg-[#16a34a]/10 disabled:opacity-50 cursor-pointer")
            .on("click", opts.onUpsert())
            .children("Index Memory & Re-query →")
        )
      )
  );
}
