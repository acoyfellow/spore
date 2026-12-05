import type * as Html from "effect/ui/html/Html";

export interface FeedBoxItem {
  readonly name: string;
  readonly image: string;
  readonly visibility: string;
  readonly ownerHandle: string;
  readonly stars: number;
  readonly forks: number;
  readonly starredByViewer: boolean;
  readonly gitCloneUrl: string;
  readonly createdAt: string;
  readonly description?: string;
}

export type CommunitySort = "trending" | "newest" | "forked";

export interface CommunityFeedState {
  readonly loading: boolean;
  readonly query: string;
  readonly sort: CommunitySort;
  readonly items: ReadonlyArray<FeedBoxItem>;
  readonly copiedBox: string | null;
  readonly forkingBox: string | null;
  readonly error: string | null;
}

export const INITIAL_COMMUNITY_STATE: CommunityFeedState = {
  loading: false,
  query: "",
  sort: "trending",
  items: [],
  copiedBox: null,
  forkingBox: null,
  error: null,
};

const BTN_BASE =
  "inline-flex items-center justify-center whitespace-nowrap h-9 px-3 text-xs font-mono border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] disabled:opacity-50 cursor-pointer";

const BTN_PRIMARY =
  "inline-flex items-center justify-center whitespace-nowrap h-9 px-3 text-xs font-semibold border border-[#16a34a] dark:border-[#84ff4e] bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer";

const SORTS: ReadonlyArray<{ readonly id: CommunitySort; readonly label: string }> = [
  { id: "trending", label: "Trending" },
  { id: "newest", label: "Newest" },
  { id: "forked", label: "Most Forked" },
];

function matchesQuery(item: FeedBoxItem, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === "") {return true;}
  return [item.name, item.ownerHandle, item.image, item.description ?? ""].some((field) =>
    field.toLowerCase().includes(needle)
  );
}

export function renderCommunityFeedView<M>(
  h: Html.H<M>,
  st: CommunityFeedState,
  opts: {
    onQuery: (v: string) => M;
    onSort: (s: "trending" | "newest" | "forked") => M;
    onRefresh: () => M;
    onStar: (boxName: string) => M;
    onFork: (boxName: string) => M;
    onOpenBox: (boxName: string) => M;
    onOpenRepo: (boxName: string) => M;
    onOpenProfile: (handle: string) => M;
    onCopyGit: (boxName: string, cloneUrl: string) => M;
  }
) {
  const visible = st.items.filter((item) => matchesQuery(item, st.query));

  const card = (item: FeedBoxItem) =>
    h.div
      .key(`feed-${item.ownerHandle}-${item.name}`)
      .class(
        "border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] hover:border-[#16a34a] p-4 flex flex-col gap-3"
      )
      .children(
        h.div.class("flex items-start justify-between gap-2").children(
          h.div.class("flex flex-col gap-0.5 min-w-0").children(
            h.div.class("flex items-center gap-1 font-mono text-xs min-w-0").children(
              h.button
                .attr("type", "button")
                .class("text-[#15803d] dark:text-[#84ff4e] hover:underline cursor-pointer truncate")
                .on("click", opts.onOpenProfile(item.ownerHandle))
                .children(`@${item.ownerHandle}`),
              h.span.class("text-[#677b6e] dark:text-[#8aa391]").children("/"),
              h.span.class("font-semibold truncate").children(item.name)
            ),
            h.div.class("text-[10px] font-mono text-[#677b6e] dark:text-[#8aa391] truncate").children(
              `${item.image} · ${item.visibility}`
            )
          ),
          h.button
            .attr("type", "button")
            .attr("aria-pressed", item.starredByViewer ? "true" : "false")
            .class(
              item.starredByViewer
                ? "px-2 py-1 text-[11px] font-mono border border-[#16a34a] bg-[#16a34a]/15 text-[#15803d] dark:text-[#84ff4e] cursor-pointer"
                : "px-2 py-1 text-[11px] font-mono border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] cursor-pointer"
            )
            .on("click", opts.onStar(item.name))
            .children(`${item.starredByViewer ? "★" : "☆"} ${item.stars}`)
        ),
        item.description
          ? h.div.class("text-[11px] text-[#4e6154] dark:text-[#8aa391] leading-snug").children(item.description)
          : h.span.class("hidden").children(""),
        h.button
          .attr("type", "button")
          .class(
            "w-full text-left px-2 py-1.5 text-[10px] font-mono truncate border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] hover:border-[#16a34a] cursor-pointer"
          )
          .on("click", opts.onCopyGit(item.name, item.gitCloneUrl))
          .children(st.copiedBox === item.name ? "Copied ✓" : `git clone ${item.gitCloneUrl}`),
        h.div.class("flex flex-wrap items-center justify-between gap-2").children(
          h.span.class("text-[10px] font-mono text-[#677b6e] dark:text-[#8aa391]").children(
            `${item.forks ?? 0} forks${item.createdAt ? ` · ${String(item.createdAt).slice(0, 10)}` : ""}`
          ),
          h.div.class("flex flex-wrap items-center gap-1.5").children(
            h.a
              .attr("href", `/repo/${encodeURIComponent(item.name)}`)
              .class(BTN_BASE)
              .on(
                "click",
                (ev) => {
                  if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                  return opts.onOpenRepo(item.name);
                },
                { preventDefault: true }
              )
              .children("Repo"),
            h.a
              .attr("href", `/preview/${encodeURIComponent(item.name)}`)
              .attr("target", "_blank")
              .attr("rel", "noopener")
              .class(BTN_BASE)
              .children("Preview ↗"),
            h.button
              .attr("type", "button")
              .attr("disabled", st.forkingBox === item.name ? "true" : undefined)
              .class(BTN_BASE)
              .on("click", opts.onFork(item.name))
              .children(st.forkingBox === item.name ? "Forking…" : "Fork DO ->"),
            h.button
              .attr("type", "button")
              .class(BTN_PRIMARY)
              .on("click", opts.onOpenBox(item.name))
              .children("Open Box ->")
          )
        )
      );

  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class(
        "border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-3"
      )
      .children(
        h.div.class("flex flex-col gap-1").children(
          h.div.class("text-sm font-semibold").children("Explore · Public Linux Boxes"),
          h.div.class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children(
            "Persistent Linux 7.3 Durable Object workspaces you can open, git clone, fork, and deploy live. Looking for interactive kernel & 3D experiments? Visit ",
            h.a.attr("href", "/labs").class("underline text-[#15803d] dark:text-[#84ff4e]").children("/labs →")
          )
        ),
        h.div.class("flex flex-wrap items-center gap-2").children(
          h.input
            .id("community-search")
            .attr("type", "text")
            .attr("placeholder", "Search boxes, owners, images")
            .prop("value", st.query)
            .on("input", (ev) => opts.onQuery(ev.value))
            .class(
              "h-9 flex-1 min-w-[12rem] px-3 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a]"
            ),
          h.div.class("flex items-center").children(
            ...SORTS.map((s) =>
              h.button
                .key(`sort-${s.id}`)
                .attr("type", "button")
                .attr("aria-pressed", st.sort === s.id ? "true" : "false")
                .class(
                  st.sort === s.id
                    ? "h-9 px-3 text-xs font-mono border border-[#16a34a] bg-[#16a34a]/15 text-[#15803d] dark:text-[#84ff4e] cursor-pointer"
                    : "h-9 px-3 text-xs font-mono border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] cursor-pointer"
                )
                .on("click", opts.onSort(s.id))
                .children(s.label)
            )
          ),
          h.button
            .attr("type", "button")
            .attr("disabled", st.loading ? "true" : undefined)
            .class(BTN_BASE)
            .on("click", opts.onRefresh())
            .children(st.loading ? "Loading…" : "Refresh")
        )
      ),
    st.error
      ? h.div
          .class("p-2.5 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300")
          .children(st.error)
      : h.span.class("hidden").children(""),
    visible.length > 0
      ? h.div.class("grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3").children(...visible.map(card))
      : h.div
          .class(
            "border border-dashed border-[#cdd7c9] dark:border-[#1e3024] p-6 text-center text-xs font-mono text-[#556158] dark:text-[#8aa391]"
          )
          .children(st.loading ? "Loading community boxes…" : "No public boxes match yet.")
  );
}
