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

const SORTS: ReadonlyArray<{ readonly id: CommunitySort; readonly label: string }> = [
  { id: "trending", label: "Trending" },
  { id: "newest", label: "Newest" },
  { id: "forked", label: "Forked" },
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
    h.article
      .key(`feed-${item.ownerHandle}-${item.name}`)
      .class(
        "sp-surface p-5 sm:p-6 hover:border-[var(--sp-control)] transition-colors flex flex-col justify-between gap-5"
      )
      .children(
        h.div.class("flex flex-col gap-3 min-w-0").children(
          h.div.class("flex items-start justify-between gap-3").children(
            h.div.class("flex flex-col gap-1 min-w-0").children(
              h.div.class("flex items-center gap-1.5 text-[15px] tracking-tight min-w-0").children(
                h.button
                  .attr("type", "button")
                  .class("text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer truncate")
                  .on("click", opts.onOpenProfile(item.ownerHandle))
                  .children(`@${item.ownerHandle}`),
                h.span.class("text-[var(--sp-control)]").children("/"),
                h.span.class("font-mono font-medium text-[14.5px] text-[var(--sp-text)] truncate").children(item.name)
              ),
              h.div.class("text-xs text-[var(--sp-text-muted)] flex items-center gap-2").children(
                h.span.children(item.image),
                h.span.children("·"),
                h.span.class("tabular-nums").children(`${item.forks ?? 0} forks`)
              )
            ),
            h.button
              .attr("type", "button")
              .attr("aria-pressed", item.starredByViewer ? "true" : "false")
              .class(
                item.starredByViewer
                  ? "sp-btn sp-btn-xs tabular-nums border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] text-[var(--sp-accent)]"
                  : "sp-btn sp-btn-secondary sp-btn-xs tabular-nums"
              )
              .on("click", opts.onStar(item.name))
              .children(`${item.starredByViewer ? "★" : "☆"} ${item.stars}`)
          ),
          item.description
            ? h.p.class("m-0 text-sm text-[var(--sp-text-subtle)] leading-relaxed line-clamp-2").children(item.description)
            : h.span.class("hidden").children("")
        ),
        h.div.class("pt-4 border-t border-[var(--sp-hairline)] flex flex-wrap items-center justify-between gap-2.5").children(
          h.div.class("flex items-center gap-1.5").children(
            h.button
              .attr("type", "button")
              .class("sp-btn sp-btn-ghost sp-btn-xs font-mono text-xs")
              .on("click", opts.onCopyGit(item.name, item.gitCloneUrl))
              .children(st.copiedBox === item.name ? "Copied ✓" : "Clone"),
            h.a
              .attr("href", `/preview/${encodeURIComponent(item.name)}`)
              .attr("target", "_blank")
              .attr("rel", "noopener")
              .class("sp-btn sp-btn-ghost sp-btn-xs no-underline")
              .children("Preview ↗"),
            h.button
              .attr("type", "button")
              .attr("disabled", st.forkingBox === item.name ? "true" : undefined)
              .class("sp-btn sp-btn-ghost sp-btn-xs")
              .on("click", opts.onFork(item.name))
              .children(st.forkingBox === item.name ? "Forking…" : "Fork")
          ),
          h.div.class("flex items-center gap-2").children(
            h.a
              .attr("href", `/repo/${encodeURIComponent(item.name)}`)
              .class("sp-btn sp-btn-secondary sp-btn-xs no-underline")
              .on(
                "click",
                (ev) => {
                  if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                  return opts.onOpenRepo(item.name);
                },
                { preventDefault: true }
              )
              .children("Repo"),
            h.button
              .attr("type", "button")
              .class("sp-btn sp-btn-primary sp-btn-xs")
              .on("click", opts.onOpenBox(item.name))
              .children("Open →")
          )
        )
      );

  return h.div.class("flex flex-col gap-6 sm:gap-8").children(
    h.div.class("sp-page-header").children(
      h.div.class("sp-page-header-top").children(
        h.div.class("flex flex-col gap-1.5 min-w-0").children(
          h.h1.class("m-0 text-xl sm:text-2xl font-semibold tracking-tight text-[var(--sp-text)]").children("Explore public boxes"),
          h.p.class("m-0 text-sm text-[var(--sp-text-subtle)] max-w-2xl leading-relaxed").children(
            "Persistent Linux 7.3 Durable Object workspaces you can browse, git clone, fork, or run live."
          )
        ),
        h.div.class("flex items-center gap-2 shrink-0").children(
          h.a
            .attr("href", "/labs")
            .class("sp-btn sp-btn-ghost sp-btn-sm no-underline")
            .children("Labs →"),
          h.button
            .attr("type", "button")
            .attr("disabled", st.loading ? "true" : undefined)
            .class("sp-btn sp-btn-secondary sp-btn-sm")
            .on("click", opts.onRefresh())
            .children(st.loading ? "Loading…" : "Refresh")
        )
      )
    ),
    h.div.class("flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4").children(
      h.div.class("flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0").children(
        h.input
          .id("community-search")
          .attr("type", "search")
          .attr("placeholder", "Search boxes, owners, or descriptions…")
          .prop("value", st.query)
          .on("input", (ev) => opts.onQuery(ev.value))
          .class("sp-input sp-input-sm w-full sm:max-w-xs"),
        h.div.class("sp-seg").attr("role", "group").attr("aria-label", "Sort boxes").children(
          ...SORTS.map((s) =>
            h.button
              .key(`sort-${s.id}`)
              .attr("type", "button")
              .attr("aria-pressed", st.sort === s.id ? "true" : "false")
              .on("click", opts.onSort(s.id))
              .children(s.label)
          )
        )
      ),
      h.span.class("text-xs text-[var(--sp-text-muted)] tabular-nums shrink-0").children(
        `${visible.length} public box${visible.length === 1 ? "" : "es"}`
      )
    ),
    st.error
      ? h.div
          .class("p-4 rounded-lg text-sm bg-[var(--sp-danger-tint)] border border-[var(--sp-danger-border)] text-[var(--sp-danger)]")
          .children(st.error)
      : h.span.class("hidden").children(""),
    visible.length > 0
      ? h.div.class("grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6").children(...visible.map(card))
      : h.div
          .class(
            "rounded-xl border border-dashed border-[var(--sp-control)] p-10 text-center text-sm text-[var(--sp-text-subtle)]"
          )
          .children(st.loading ? "Loading community boxes…" : "No public boxes match yet.")
  );
}
