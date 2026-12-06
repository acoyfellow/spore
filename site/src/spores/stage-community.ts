import type * as Html from "effect/ui/html/Html";
import type { ActiveLabId } from "../droplet";
import { LAB_CATALOG, LAB_CATEGORIES, getCategoryLabel } from "../labs-catalog";
import type { LabCatalogEntry, LabCategoryId } from "../labs-catalog";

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
export type ExploreScope = "all" | "spore" | "community";

export interface CommunityFeedState {
  readonly loading: boolean;
  readonly query: string;
  readonly sort: CommunitySort;
  readonly scope: ExploreScope;
  readonly category: LabCategoryId;
  readonly items: ReadonlyArray<FeedBoxItem>;
  readonly copiedBox: string | null;
  readonly forkingBox: string | null;
  readonly error: string | null;
}

export const INITIAL_COMMUNITY_STATE: CommunityFeedState = {
  loading: false,
  query: "",
  sort: "trending",
  scope: "all",
  category: "all",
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

function matchesBoxQuery(item: FeedBoxItem, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === "") {return true;}
  return [item.name, item.ownerHandle, item.image, item.description ?? ""].some((field) =>
    field.toLowerCase().includes(needle)
  );
}

function matchesSporeRepo(item: LabCatalogEntry, query: string, category: LabCategoryId): boolean {
  if (category !== "all" && category !== "latest" && item.category !== category) {return false;}
  const needle = query.trim().toLowerCase();
  if (needle === "") {return true;}
  const hay = [
    item.id,
    item.title,
    item.shortTitle,
    item.summary,
    "spore",
    "@spore",
    getCategoryLabel(item.category),
    ...item.tags,
  ]
    .join(" ")
    .toLowerCase();
  return hay.includes(needle);
}

export function renderCommunityFeedView<M>(
  h: Html.H<M>,
  st: CommunityFeedState,
  opts: {
    onQuery: (v: string) => M;
    onSort: (s: "trending" | "newest" | "forked") => M;
    onScope: (scope: ExploreScope) => M;
    onCategory: (cat: LabCategoryId) => M;
    onRefresh: () => M;
    onStar: (boxName: string) => M;
    onFork: (boxName: string) => M;
    onOpenBox: (boxName: string) => M;
    onOpenRepo: (boxName: string) => M;
    onOpenLab: (id: ActiveLabId) => M;
    onOpenProfile: (handle: string) => M;
    onCopyGit: (boxName: string, cloneUrl: string) => M;
  }
) {
  const visibleCommunity = st.items.filter((item) => matchesBoxQuery(item, st.query));
  const visibleSpore = LAB_CATALOG.filter((item) => matchesSporeRepo(item, st.query, st.category));
  const showCommunity = st.scope === "all" || st.scope === "community";
  const showSpore = st.scope === "all" || st.scope === "spore";
  const featuredSpore = [...visibleSpore].sort((a, b) => a.featuredRank - b.featuredRank);
  const sporeList = st.scope === "all" && !st.query.trim() && st.category === "all"
    ? featuredSpore.slice(0, 8)
    : visibleSpore;

  const boxCard = (item: FeedBoxItem) =>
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

  const sporeRepoCard = (item: LabCatalogEntry) =>
    h.article
      .key(`spore-repo-${item.id}`)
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
                  .class("text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer shrink-0")
                  .on("click", opts.onOpenProfile("spore"))
                  .children("@spore"),
                h.span.class("text-[var(--sp-control)]").children("/"),
                h.a
                  .attr("href", `/labs/${encodeURIComponent(item.id)}`)
                  .class("font-mono font-medium text-[14.5px] text-[var(--sp-text)] hover:text-[var(--sp-accent)] no-underline truncate")
                  .on(
                    "click",
                    (ev) => {
                      if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                      return opts.onOpenLab(item.id);
                    },
                    { preventDefault: true }
                  )
                  .children(item.id)
              ),
              h.div.class("text-xs text-[var(--sp-text-muted)] flex items-center gap-2").children(
                h.span.children(item.shortTitle),
                h.span.children("·"),
                h.span.children(getCategoryLabel(item.category))
              )
            ),
            h.span.class("px-2 py-0.5 rounded-full text-[11px] font-mono bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] shrink-0").children(
              "interactive"
            )
          ),
          h.p.class("m-0 text-sm text-[var(--sp-text-subtle)] leading-relaxed line-clamp-2").children(item.summary)
        ),
        h.div.class("pt-4 border-t border-[var(--sp-hairline)] flex flex-wrap items-center justify-between gap-2.5").children(
          h.div.class("flex flex-wrap items-center gap-1.5 min-w-0").children(
            ...item.tags.slice(0, 3).map((tag) =>
              h.span
                .key(tag)
                .class("px-2 py-0.5 rounded text-[11px] font-mono bg-[var(--sp-subtle)] text-[var(--sp-text-muted)] border border-[var(--sp-hairline)]")
                .children(tag)
            )
          ),
          h.a
            .attr("href", `/labs/${encodeURIComponent(item.id)}`)
            .class("sp-btn sp-btn-primary sp-btn-xs no-underline shrink-0")
            .on(
              "click",
              (ev) => {
                if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                return opts.onOpenLab(item.id);
              },
              { preventDefault: true }
            )
            .children("Run →")
        )
      );

  const scopeTabs: ReadonlyArray<{ readonly id: ExploreScope; readonly label: string; readonly count: number }> = [
    { id: "all", label: "All", count: visibleCommunity.length + visibleSpore.length },
    { id: "spore", label: "@spore", count: visibleSpore.length },
    { id: "community", label: "Community", count: visibleCommunity.length },
  ];

  const categoryPills = LAB_CATEGORIES.filter((c) => c.id !== "latest");

  return h.div.class("flex flex-col gap-6 sm:gap-8").children(
    h.div.class("sp-page-header").children(
      h.div.class("sp-page-header-top").children(
        h.div.class("flex flex-col gap-1.5 min-w-0").children(
          h.h1.class("m-0 text-xl sm:text-2xl font-semibold tracking-tight text-[var(--sp-text)]").children("Explore"),
          h.p.class("m-0 text-sm text-[var(--sp-text-subtle)] max-w-2xl leading-relaxed").children(
            "Every repo on Spore is a live Linux 7.3 Durable Object. Run @spore's interactive builds or fork any community box."
          )
        ),
        h.div.class("flex items-center gap-2 shrink-0").children(
          h.a
            .attr("href", "/u/spore")
            .class("sp-btn sp-btn-ghost sp-btn-sm font-mono no-underline")
            .on(
              "click",
              (ev) => {
                if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                return opts.onOpenProfile("spore");
              },
              { preventDefault: true }
            )
            .children("@spore →"),
          h.button
            .attr("type", "button")
            .attr("disabled", st.loading ? "true" : undefined)
            .class("sp-btn sp-btn-secondary sp-btn-sm")
            .on("click", opts.onRefresh())
            .children(st.loading ? "Loading…" : "Refresh")
        )
      ),
      h.div.class("sp-page-header-tabs").children(
        h.div.class("sp-utabs border-b-0").attr("role", "tablist").attr("aria-label", "Explore scope").children(
          ...scopeTabs.map((t) =>
            h.button
              .key(`scope-${t.id}`)
              .attr("type", "button")
              .attr("role", "tab")
              .attr("data-explore-scope", t.id)
              .attr("aria-selected", st.scope === t.id ? "true" : "false")
              .class("sp-utab")
              .on("click", opts.onScope(t.id))
              .children(
                h.span.children(t.label),
                h.span.class("font-mono text-xs text-[var(--sp-text-muted)] tabular-nums").children(String(t.count))
              )
          )
        )
      )
    ),

    h.div.class("flex flex-col gap-3").children(
      h.div.class("flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4").children(
        h.div.class("flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0").children(
          h.input
            .id("community-search")
            .attr("type", "search")
            .attr("placeholder", "Search repos, @owners, or primitives…")
            .prop("value", st.query)
            .on("input", (ev) => opts.onQuery(ev.value))
            .class("sp-input sp-input-sm w-full sm:max-w-sm"),
          showCommunity
            ? h.div.class("sp-seg").attr("role", "group").attr("aria-label", "Sort community boxes").children(
                ...SORTS.map((s) =>
                  h.button
                    .key(`sort-${s.id}`)
                    .attr("type", "button")
                    .attr("aria-pressed", st.sort === s.id ? "true" : "false")
                    .on("click", opts.onSort(s.id))
                    .children(s.label)
                )
              )
            : h.span.class("hidden").children("")
        ),
        h.span.class("text-xs text-[var(--sp-text-muted)] tabular-nums shrink-0").children(
          st.scope === "spore"
            ? `${visibleSpore.length} @spore repos`
            : st.scope === "community"
              ? `${visibleCommunity.length} community repos`
              : `${visibleCommunity.length + visibleSpore.length} total repos`
        )
      ),
      showSpore
        ? h.div.class("flex flex-wrap items-center gap-1.5").children(
            ...categoryPills.map((cat) =>
              h.button
                .key(`cat-${cat.id}`)
                .attr("type", "button")
                .attr("data-explore-cat", cat.id)
                .on("click", opts.onCategory(cat.id))
                .class(
                  st.category === cat.id
                    ? "px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--sp-ink-bg)] text-[var(--sp-ink-fg)] cursor-pointer"
                    : "px-2.5 py-1 rounded-md text-xs bg-[var(--sp-subtle)] text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] border border-[var(--sp-hairline)] cursor-pointer"
                )
                .children(cat.label)
            )
          )
        : h.span.class("hidden").children("")
    ),

    st.error
      ? h.div
          .class("p-4 rounded-lg text-sm bg-[var(--sp-danger-tint)] border border-[var(--sp-danger-border)] text-[var(--sp-danger)]")
          .children(st.error)
      : h.span.class("hidden").children(""),

    showCommunity && visibleCommunity.length > 0
      ? h.section.class("flex flex-col gap-4").children(
          st.scope === "all"
            ? h.div.class("flex items-baseline justify-between gap-4").children(
                h.h2.class("m-0 text-base font-semibold tracking-tight text-[var(--sp-text)]").children("Community repos"),
                h.span.class("font-mono text-xs text-[var(--sp-text-muted)] tabular-nums").children(`${visibleCommunity.length} public`)
              )
            : h.span.class("hidden").children(""),
          h.div.class("grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6").children(...visibleCommunity.map(boxCard))
        )
      : st.scope === "community"
        ? h.div
            .class(
              "rounded-xl border border-dashed border-[var(--sp-control)] p-10 text-center text-sm text-[var(--sp-text-subtle)]"
            )
            .children(st.loading ? "Loading community repos…" : "No community repos match that filter.")
        : h.span.class("hidden").children(""),

    showSpore
      ? h.section.class("flex flex-col gap-4").children(
          h.div.class("flex items-baseline justify-between gap-4").children(
            h.h2.class("m-0 text-base font-semibold tracking-tight text-[var(--sp-text)]").children(
              st.scope === "all" && !st.query.trim() && st.category === "all"
                ? "Featured from @spore"
                : "@spore interactive repos"
            ),
            st.scope === "all" && !st.query.trim() && st.category === "all"
              ? h.button
                  .attr("type", "button")
                  .class("text-xs text-[var(--sp-accent)] hover:underline cursor-pointer font-mono")
                  .on("click", opts.onScope("spore"))
                  .children(`View all ${LAB_CATALOG.length} @spore repos →`)
              : h.span.class("font-mono text-xs text-[var(--sp-text-muted)] tabular-nums").children(`${visibleSpore.length} repos`)
          ),
          sporeList.length > 0
            ? h.div.class("grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6").children(...sporeList.map(sporeRepoCard))
            : h.div
                .class(
                  "rounded-xl border border-dashed border-[var(--sp-control)] p-10 text-center text-sm text-[var(--sp-text-subtle)]"
                )
                .children("No @spore repos match that filter.")
        )
      : h.span.class("hidden").children("")
  );
}
