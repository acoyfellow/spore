import type * as Html from "effect/ui/html/Html";
import type { ActiveLabId } from "../droplet";
import { LAB_CATALOG, OFFICIAL_STARTER_IDS } from "../labs-catalog";
import type { LabCatalogEntry, LabCategoryId } from "../labs-catalog";
import { FleetCanvasToggleMount } from "./fleet-canvas";
import { arrowRightIcon, forkIcon, repoIcon, starIcon } from "./icons";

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

function matchesSporeRepo(item: LabCatalogEntry, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === "") {return true;}
  const hay = [item.id, item.title, item.shortTitle, item.summary, "spore", "@spore", ...item.tags]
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
    onRefresh?: () => M;
    onStar: (boxName: string,owner:string) => M;
    onFork?: (boxName: string) => M;
    onOpenBox?: (boxName: string) => M;
    onOpenRepo: (boxName: string, owner: string) => M;
    onOpenLab: (id: ActiveLabId) => M;
    onOpenProfile: (handle: string) => M;
    onCopyGit?: (boxName: string, cloneUrl: string) => M;
  }
) {
  const visibleCommunity = st.items.filter((item) => matchesBoxQuery(item, st.query));
  const officialSporePool = LAB_CATALOG.filter((item) => OFFICIAL_STARTER_IDS.has(item.id));
  const visibleSpore = officialSporePool.filter((item) => matchesSporeRepo(item, st.query));
  const showCommunity = st.scope === "all" || st.scope === "community";
  const showSpore = st.scope === "all" || st.scope === "spore";
  const featuredSpore = [...visibleSpore].sort((a, b) => a.featuredRank - b.featuredRank);
  const sporeList = featuredSpore;

  const boxCard = (item: FeedBoxItem) =>
    h.article
      .key(`feed-${item.ownerHandle}/${item.name}`)
      .class(
        "group relative sp-surface p-5 hover:border-[var(--sp-control-hover)] hover:bg-[var(--sp-hover)]/40 transition-colors flex flex-col justify-between gap-4 cursor-pointer"
      )
      .children(
        h.div.class("flex flex-col gap-2.5 min-w-0").children(
          h.div.class("flex items-start justify-between gap-3").children(
            h.div.class("flex items-center gap-1.5 text-[15px] tracking-tight min-w-0").children(
              repoIcon(h),
              h.button
                .attr("type", "button")
                .class("relative z-10 inline-flex items-center min-h-6 text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:underline cursor-pointer truncate shrink-0")
                .on("click", opts.onOpenProfile(item.ownerHandle))
                .children(item.ownerHandle),
              h.span.class("text-[var(--sp-control)] shrink-0").children("/"),
              h.a
                .attr("href", `/${encodeURIComponent(item.ownerHandle)}/${encodeURIComponent(item.name)}`)
                .class(
                  "inline-flex items-center min-h-6 font-mono font-semibold text-[14.5px] text-[var(--sp-text)] group-hover:text-[var(--sp-accent)] no-underline truncate after:content-[''] after:absolute after:inset-0"
                )
                .on(
                  "click",
                  (ev) => {
                    if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                    return opts.onOpenRepo(item.name,item.ownerHandle);
                  },
                  { preventDefault: true }
                )
                .children(item.name)
            ),
            h.button
              .attr("type", "button")
              .attr("aria-pressed", item.starredByViewer ? "true" : "false")
              .attr("aria-label", item.starredByViewer ? `Unstar ${item.ownerHandle}/${item.name}` : `Star ${item.ownerHandle}/${item.name}`)
              .class(
                item.starredByViewer
                  ? "relative z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono tabular-nums border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] cursor-pointer shrink-0 transition-colors"
                  : "relative z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono tabular-nums border border-[var(--sp-hairline)] bg-[var(--sp-canvas)] text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:border-[var(--sp-control-hover)] cursor-pointer shrink-0 transition-colors"
              )
              .on("click", opts.onStar(item.name,item.ownerHandle))
              .children(starIcon(h, item.starredByViewer), h.span.children(String(item.stars)))
          ),
          item.description
            ? h.p.class("m-0 text-sm text-[var(--sp-text-subtle)] leading-relaxed line-clamp-2").children(item.description)
            : h.span.class("hidden").children("")
        ),
        h.div.class("flex items-center justify-between gap-3 text-xs text-[var(--sp-text-muted)]").children(
          h.div.class("flex items-center gap-3.5 min-w-0 font-mono").children(
            h.span.class("inline-flex items-center gap-1.5 truncate").children(
              h.span.class("w-2 h-2 rounded-full bg-[var(--sp-accent-dot)] shrink-0").children(""),
              h.span.class("truncate").children(item.image)
            ),
            h.span.class("inline-flex items-center gap-1 tabular-nums shrink-0").children(
              forkIcon(h, "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]"),
              h.span.children(String(item.forks ?? 0))
            )
          ),
          h.span.class("text-[var(--sp-text-muted)] opacity-50 group-hover:opacity-100 group-hover:text-[var(--sp-text)] group-hover:translate-x-0.5 transition-all shrink-0").children(
            arrowRightIcon(h)
          )
        )
      );

  const sporeRepoCard = (item: LabCatalogEntry) =>
    h.article
      .key(`spore-repo-${item.id}`)
      .class(
        "group relative sp-surface p-5 hover:border-[var(--sp-control-hover)] hover:bg-[var(--sp-hover)]/40 transition-colors flex flex-col justify-between gap-4 cursor-pointer"
      )
      .children(
        h.div.class("flex flex-col gap-2.5 min-w-0").children(
          h.div.class("flex items-start justify-between gap-3").children(
            h.div.class("flex items-center gap-1.5 text-[15px] tracking-tight min-w-0").children(
              repoIcon(h),
              h.button
                .attr("type", "button")
                .class("relative z-10 inline-flex items-center min-h-6 text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:underline cursor-pointer shrink-0")
                .on("click", opts.onOpenProfile("spore"))
                .children("spore"),
              h.span.class("text-[var(--sp-control)] shrink-0").children("/"),
              h.a
                .attr("href", `/spore/${encodeURIComponent(item.id)}`)
                .class(
                  "inline-flex items-center min-h-6 font-mono font-semibold text-[14.5px] text-[var(--sp-text)] group-hover:text-[var(--sp-accent)] no-underline truncate after:content-[''] after:absolute after:inset-0"
                )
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
            h.span.class("px-2 py-0.5 rounded-full text-[11px] font-medium border border-[var(--sp-hairline)] text-[var(--sp-text-muted)] shrink-0").children(
              "Live"
            )
          ),
          h.p.class("m-0 text-sm text-[var(--sp-text-subtle)] leading-relaxed line-clamp-2").children(item.summary)
        ),
        h.div.class("flex items-center justify-between gap-3 text-xs text-[var(--sp-text-muted)]").children(
          h.div.class("flex items-center gap-2.5 min-w-0 flex-wrap").children(
            h.span.class("inline-flex items-center gap-1.5 truncate font-mono").children(
              h.span.class("w-2 h-2 rounded-full bg-[var(--sp-accent-dot)] shrink-0").children(""),
              h.span.class("truncate").children("linux-do")
            ),
            ...item.tags.slice(0, 2).map((tag) =>
              h.span
                .key(tag)
                .class("px-1.5 py-0.5 rounded text-[11px] font-mono bg-[var(--sp-subtle)] text-[var(--sp-text-muted)]")
                .children(tag)
            )
          ),
          h.span.class("text-[var(--sp-text-muted)] opacity-50 group-hover:opacity-100 group-hover:text-[var(--sp-text)] group-hover:translate-x-0.5 transition-all shrink-0").children(
            arrowRightIcon(h)
          )
        )
      );

  const scopeTabs: ReadonlyArray<{ readonly id: ExploreScope; readonly label: string; readonly count: number }> = [
    { id: "all", label: "All", count: visibleCommunity.length + visibleSpore.length },
    { id: "spore", label: "@spore", count: visibleSpore.length },
    { id: "community", label: "Community", count: visibleCommunity.length },
  ];

  return h.div.class("flex flex-col gap-6 sm:gap-8").children(
    h.div.class("sp-page-header").children(
      h.div.class("sp-page-header-top").children(
        h.div.class("flex flex-col gap-1.5 min-w-0").children(
          h.h1.class("m-0 text-xl sm:text-2xl font-semibold tracking-tight text-[var(--sp-text)]").children("Explore"),
          h.p.class("m-0 text-sm text-[var(--sp-text-subtle)] max-w-2xl leading-relaxed").children(
            "Every spore is a live repository and Durable Object runtime. Open any spore to inspect files, fork, or attach a terminal."
          )
        ),
        h.div.class("flex items-center gap-2 shrink-0").children(
          h.a
            .attr("href", "/spore")
            .class("sp-btn sp-btn-ghost sp-btn-sm font-mono no-underline")
            .on(
              "click",
              (ev) => {
                if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                return opts.onOpenProfile("spore");
              },
              { preventDefault: true }
            )
            .children("@spore"),
          h.a
            .attr("href", "/acoyfellow")
            .id("btn-explore-acoyfellow-labs")
            .class("sp-btn sp-btn-secondary sp-btn-sm font-mono no-underline")
            .on(
              "click",
              (ev) => {
                if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                return opts.onOpenProfile("acoyfellow");
              },
              { preventDefault: true }
            )
            .children(`@acoyfellow (${LAB_CATALOG.length} labs)`)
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
            .attr("aria-label", "Search repositories")
            .attr("placeholder", "Search repositories…")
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
        h.span.class("text-xs text-[var(--sp-text-muted)] tabular-nums shrink-0 font-mono").children(
          st.scope === "spore"
            ? `${visibleSpore.length} spores`
            : st.scope === "community"
              ? `${visibleCommunity.length} spores`
              : `${visibleCommunity.length + visibleSpore.length} spores`
        )
      )
    ),

    h.div
      .key("explore-fleet-gpucanvas-" + st.scope + "-" + (visibleCommunity.length + visibleSpore.length))
      .onMount(
        FleetCanvasToggleMount({
          itemsJson: JSON.stringify([
            ...visibleCommunity.slice(0, 24).map((b) => ({
              id: b.name,
              name: b.name,
              owner: b.ownerHandle,
              href: "/" + encodeURIComponent(b.ownerHandle) + "/" + encodeURIComponent(b.name),
              runtime: b.image,
              stars: b.stars,
            })),
            ...visibleSpore.slice(0, 24).map((s) => ({
              id: s.id,
              name: s.id,
              owner: "spore",
              href: "/spore/" + encodeURIComponent(s.id),
              runtime: "linux-do",
              stars: 1,
            })),
          ]),
        })
      )
      .children(""),

    st.error
      ? h.div
          .class("p-4 rounded-lg text-sm bg-[var(--sp-danger-tint)] border border-[var(--sp-danger-border)] text-[var(--sp-danger)]")
          .children(st.error)
      : h.span.class("hidden").children(""),

    showSpore
      ? h.section.class("flex flex-col gap-3.5").children(
          h.div.class("flex items-baseline justify-between gap-4").children(
            h.h2.class("m-0 text-sm font-semibold tracking-tight text-[var(--sp-text)]").children(
              "Official @spore starters"
            ),
            h.a
              .attr("href", "/acoyfellow")
              .class("min-h-6 py-0.5 text-xs text-[var(--sp-accent)] hover:underline no-underline font-mono inline-flex items-center gap-1")
              .on(
                "click",
                (ev) => {
                  if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                  return opts.onOpenProfile("acoyfellow");
                },
                { preventDefault: true }
              )
              .children(`@acoyfellow labs (${LAB_CATALOG.length})`, arrowRightIcon(h, "w-3 h-3"))
          ),
          sporeList.length > 0
            ? h.div.class("grid grid-cols-1 md:grid-cols-2 gap-4").children(...sporeList.map(sporeRepoCard))
            : h.div
                .class(
                  "rounded-xl border border-dashed border-[var(--sp-control)] p-10 text-center text-sm text-[var(--sp-text-subtle)]"
                )
                .children("No @spore repositories match that filter.")
        )
      : h.span.class("hidden").children(""),

    showCommunity && visibleCommunity.length > 0
      ? h.section.class("flex flex-col gap-3.5").children(
          st.scope === "all"
            ? h.div.class("flex items-baseline justify-between gap-4").children(
                h.h2.class("m-0 text-sm font-semibold tracking-tight text-[var(--sp-text)]").children("Community repositories"),
                h.span.class("font-mono text-xs text-[var(--sp-text-muted)] tabular-nums").children(`${visibleCommunity.length} public`)
              )
            : h.span.class("hidden").children(""),
          h.div.class("grid grid-cols-1 md:grid-cols-2 gap-4").children(...visibleCommunity.map(boxCard))
        )
      : st.scope === "community"
        ? h.div
            .class(
              "min-h-[65vh] flex items-center justify-center rounded-xl border border-dashed border-[var(--sp-control)] p-10 text-center text-sm text-[var(--sp-text-subtle)]"
            )
            .children(st.loading ? "Loading repositories…" : "No repositories match that filter.")
        : h.span.class("hidden").children("")
  );
}
