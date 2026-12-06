import type * as Html from "effect/ui/html/Html";
import type { ActiveLabId } from "../droplet";
import { LAB_CATEGORIES, LAB_CATALOG, getCategoryLabel } from "../labs-catalog";
import type { LabCategoryId } from "../labs-catalog";
import { sporeFace } from "../spore-face";
import type { FeedBoxItem } from "./stage-community";

export type ProfileTab = "overview" | "repositories";

export interface PublicProfileData {
  readonly handle: string;
  readonly displayName: string;
  readonly bio: string;
  readonly website: string;
  readonly cellUrl: string;
  readonly isOwnProfile: boolean;
  readonly boxes: ReadonlyArray<FeedBoxItem>;
}

export interface ProfilePageState {
  readonly loading: boolean;
  readonly handle: string;
  readonly tab: ProfileTab;
  readonly query: string;
  readonly category: LabCategoryId;
  readonly editing: boolean;
  readonly profile: PublicProfileData | null;
  readonly editBio: string;
  readonly editDisplayName: string;
  readonly editWebsite: string;
  readonly saving: boolean;
  readonly error: string | null;
  readonly savedNotice: string | null;
}

export const INITIAL_PROFILE_STATE: ProfilePageState = {
  loading: false,
  handle: "",
  tab: "overview",
  query: "",
  category: "all",
  editing: false,
  profile: null,
  editBio: "",
  editDisplayName: "",
  editWebsite: "",
  saving: false,
  error: null,
  savedNotice: null,
};

function initialsFor(name: string, handle: string): string {
  const src = (name || handle || "SP").trim();
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  }
  return src.slice(0, 2).toUpperCase();
}

function linkIcon<M>(h: Html.H<M>) {
  return h.svg
    .attrs({
      viewBox: "0 0 16 16",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.5",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      class: "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]",
      "aria-hidden": "true",
    })
    .children(
      h.path.attrs({ d: "M6.5 9.5l3-3" }),
      h.path.attrs({ d: "M8.8 5.2l1.1-1.1a2.2 2.2 0 1 1 3.1 3.1l-1.1 1.1" }),
      h.path.attrs({ d: "M7.2 10.8l-1.1 1.1a2.2 2.2 0 1 1-3.1-3.1l1.1-1.1" })
    );
}

function chipIcon<M>(h: Html.H<M>) {
  return h.svg
    .attrs({
      viewBox: "0 0 16 16",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.5",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      class: "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]",
      "aria-hidden": "true",
    })
    .children(
      h.rect.attrs({ x: "4", y: "4", width: "8", height: "8", rx: "1.5" }),
      h.path.attrs({ d: "M6.5 2v2M9.5 2v2M6.5 12v2M9.5 12v2M2 6.5h2M2 9.5h2M12 6.5h2M12 9.5h2" })
    );
}

function repoIcon<M>(h: Html.H<M>) {
  return h.svg
    .attrs({
      viewBox: "0 0 16 16",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.5",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      class: "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]",
      "aria-hidden": "true",
    })
    .children(
      h.path.attrs({ d: "M3 2.75A1.75 1.75 0 0 1 4.75 1h8.25v12.25H4.75A1.75 1.75 0 0 0 3 15V2.75Z" }),
      h.path.attrs({ d: "M3 12.25h10" })
    );
}

export function renderPublicProfileView<M>(
  h: Html.H<M>,
  st: ProfilePageState,
  opts: {
    onTabChange: (tab: ProfileTab) => M;
    onCategoryChange: (cat: LabCategoryId) => M;
    onQueryChange: (v: string) => M;
    onToggleEdit: (editing: boolean) => M;
    onBioChange: (v: string) => M;
    onDisplayNameChange: (v: string) => M;
    onWebsiteChange: (v: string) => M;
    onSaveProfile: () => M;
    onOpenBox: (boxName: string) => M;
    onOpenRepo: (boxName: string) => M;
    onOpenLab: (id: ActiveLabId) => M;
    onForkBox: (boxName: string) => M;
    onStarBox: (boxName: string) => M;
    onBackToExplore: () => M;
  }
) {
  const profile = st.profile;
  if (profile === null) {
    return h.div.class("flex flex-col gap-5").children(
      h.div.children(
        h.button
          .attr("type", "button")
          .class("sp-btn sp-btn-ghost sp-btn-xs")
          .on("click", opts.onBackToExplore())
          .children("← Explore")
      ),
      st.error
        ? h.div
            .class("p-4 rounded-xl text-sm bg-[var(--sp-danger-tint)] border border-[var(--sp-danger-border)] text-[var(--sp-danger)]")
            .children(st.error)
        : h.span.class("hidden").children(""),
      h.div
        .class("rounded-xl border border-dashed border-[var(--sp-control)] p-10 text-center text-sm text-[var(--sp-text-subtle)]")
        .children(st.loading ? `Loading @${st.handle}…` : `No profile found for @${st.handle}.`)
    );
  }

  const isSporeAccount = profile.handle.toLowerCase() === "spore";
  const totalStars = profile.boxes.reduce((acc, b) => acc + (b.stars || 0), 0);
  const totalForks = profile.boxes.reduce((acc, b) => acc + (b.forks || 0), 0);
  const totalRepos = profile.boxes.length + (isSporeAccount ? LAB_CATALOG.length : 0);

  const needle = st.query.trim().toLowerCase();
  const visibleBoxes = profile.boxes.filter((b) => {
    if (st.category !== "all") {return false;}
    if (!needle) {return true;}
    return `${b.name} ${b.image} ${b.description ?? ""}`.toLowerCase().includes(needle);
  });

  const interactiveRepos = isSporeAccount
    ? LAB_CATALOG.filter((item) => {
        if (st.category !== "all") {
          if (st.category === "latest") {
            if (!item.isLatest) {return false;}
          } else if (item.category !== st.category) {
            return false;
          }
        }
        if (!needle) {return true;}
        return [item.id, item.title, item.shortTitle, item.summary, getCategoryLabel(item.category), ...item.tags]
          .join(" ")
          .toLowerCase()
          .includes(needle);
      })
    : [];

  const pinnedLabs = isSporeAccount
    ? [...LAB_CATALOG].sort((a, b) => a.featuredRank - b.featuredRank).slice(0, 6)
    : [];

  const categoryCounts = isSporeAccount
    ? LAB_CATEGORIES.filter((c) => c.id !== "all" && c.id !== "latest").map((cat) => ({
        ...cat,
        count: LAB_CATALOG.filter((item) => item.category === cat.id).length,
      }))
    : [];

  const avatar = isSporeAccount
    ? h.div
        .class("w-24 h-24 lg:w-52 lg:h-52 rounded-full border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-center shrink-0 overflow-hidden")
        .children(sporeFace(h, { id: "profile-spore-avatar", size: 88, alwaysAwake: true, reach: 640 }))
    : h.div
        .class("w-24 h-24 lg:w-52 lg:h-52 rounded-full border border-[var(--sp-hairline)] bg-[var(--sp-subtle)] flex items-center justify-center shrink-0 text-2xl lg:text-5xl font-semibold tracking-tight text-[var(--sp-text)]")
        .children(initialsFor(profile.displayName, profile.handle));

  const sidebar = h.aside
    .attr("aria-label", "User profile")
    .class("lg:col-span-3 flex flex-col gap-5 lg:sticky lg:top-20 self-start")
    .children(
      h.div.class("flex flex-row lg:flex-col items-center lg:items-start gap-4 lg:gap-4").children(
        avatar,
        h.div.class("flex flex-col gap-0.5 min-w-0").children(
          h.div.class("flex items-center gap-2 flex-wrap").children(
            h.h1.class("text-2xl font-semibold tracking-tight text-[var(--sp-text)] m-0 leading-tight").children(
              profile.displayName || profile.handle
            ),
            isSporeAccount
              ? h.span
                  .class("px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] border border-[var(--sp-accent-border)]")
                  .children("Official")
              : h.span.class("hidden").children("")
          ),
          h.span.class("text-base font-mono text-[var(--sp-text-muted)]").children(`@${profile.handle}`)
        )
      ),

      st.editing
        ? h.section
            .attr("aria-label", "Edit profile form")
            .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-4 flex flex-col gap-3")
            .children(
              h.label.class("flex flex-col gap-1 text-xs text-[var(--sp-text-subtle)]").children(
                h.span.class("font-medium text-[var(--sp-text)]").children("Name"),
                h.input
                  .id("profile-edit-name")
                  .attr("type", "text")
                  .attr("placeholder", "Display name")
                  .prop("value", st.editDisplayName)
                  .class("sp-input w-full")
                  .on("input", (ev) => opts.onDisplayNameChange(ev.value))
              ),
              h.label.class("flex flex-col gap-1 text-xs text-[var(--sp-text-subtle)]").children(
                h.span.class("font-medium text-[var(--sp-text)]").children("Bio"),
                h.textarea
                  .id("profile-edit-bio")
                  .attr("rows", "3")
                  .attr("placeholder", "Tell people what you build on Spore…")
                  .prop("value", st.editBio)
                  .class("sp-input w-full py-2 min-h-[76px]")
                  .on("input", (ev) => opts.onBioChange(ev.value))
              ),
              h.label.class("flex flex-col gap-1 text-xs text-[var(--sp-text-subtle)]").children(
                h.span.class("font-medium text-[var(--sp-text)]").children("Website"),
                h.input
                  .id("profile-edit-website")
                  .attr("type", "url")
                  .attr("placeholder", "https:" + String.fromCharCode(47, 47) + "example.com")
                  .prop("value", st.editWebsite)
                  .class("sp-input w-full font-mono text-xs")
                  .on("input", (ev) => opts.onWebsiteChange(ev.value))
              ),
              st.error
                ? h.p.class("text-xs text-[var(--sp-danger)] m-0").children(st.error)
                : h.span.class("hidden").children(""),
              h.div.class("flex items-center gap-2 pt-1").children(
                h.button
                  .attr("type", "button")
                  .id("btn-profile-save")
                  .attr("disabled", st.saving ? "true" : undefined)
                  .class("sp-btn sp-btn-primary sp-btn-sm flex-1")
                  .on("click", opts.onSaveProfile())
                  .children(st.saving ? "Saving…" : "Save"),
                h.button
                  .attr("type", "button")
                  .id("btn-profile-cancel")
                  .class("sp-btn sp-btn-secondary sp-btn-sm")
                  .on("click", opts.onToggleEdit(false))
                  .children("Cancel")
              )
            )
        : h.div.class("flex flex-col gap-4").children(
            profile.bio
              ? h.p.class("text-sm text-[var(--sp-text)] leading-relaxed m-0").children(profile.bio)
              : h.p.class("text-sm text-[var(--sp-text-muted)] italic m-0").children("No bio yet."),
            profile.isOwnProfile
              ? h.button
                  .attr("type", "button")
                  .id("btn-edit-profile")
                  .class("sp-btn sp-btn-secondary sp-btn-sm w-full")
                  .on("click", opts.onToggleEdit(true))
                  .children("Edit profile")
              : h.span.class("hidden").children(""),
            st.savedNotice
              ? h.span.class("text-xs font-medium text-[var(--sp-accent)]").children(st.savedNotice)
              : h.span.class("hidden").children("")
          ),

      h.div.class("flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--sp-text-subtle)]").children(
        h.span.children(
          h.strong.class("font-semibold text-[var(--sp-text)]").children(String(totalRepos)),
          " repositories"
        ),
        h.span.class("text-[var(--sp-text-muted)]").children("·"),
        h.span.children(
          h.strong.class("font-semibold text-[var(--sp-text)]").children(String(totalStars)),
          " stars"
        ),
        h.span.class("text-[var(--sp-text-muted)]").children("·"),
        h.span.children(
          h.strong.class("font-semibold text-[var(--sp-text)]").children(String(totalForks)),
          " forks"
        )
      ),

      h.div.class("flex flex-col gap-2 pt-3 border-t border-[var(--sp-hairline)] text-xs text-[var(--sp-text-subtle)]").children(
        profile.website
          ? h.div.class("flex items-center gap-2 min-w-0").children(
              linkIcon(h),
              h.a
                .attr("href", profile.website)
                .attr("target", "_blank")
                .attr("rel", "noreferrer")
                .class("truncate text-[var(--sp-text)] hover:text-[var(--sp-accent)] no-underline")
                .children(
                  profile.website
                    .replace("https:" + String.fromCharCode(47, 47), "")
                    .replace("http:" + String.fromCharCode(47, 47), "")
                )
            )
          : h.span.class("hidden").children(""),
        profile.cellUrl
          ? h.div.class("flex items-center gap-2 min-w-0").children(
              chipIcon(h),
              h.a
                .attr("href", profile.cellUrl)
                .attr("target", "_blank")
                .attr("rel", "noreferrer")
                .class("truncate font-mono text-[var(--sp-accent)] hover:underline no-underline")
                .children("spore-cell ↗")
            )
          : h.span.class("hidden").children(""),
        h.div.class("flex items-center gap-2 min-w-0").children(
          repoIcon(h),
          h.span.class("truncate").children("Linux 7.3 aarch64 · Durable Objects")
        )
      )
    );

  const tabBar = h.div
    .attr("role", "tablist")
    .class("flex items-center gap-1 border-b border-[var(--sp-hairline)]")
    .children(
      ...(
        [
          ["overview", "Overview", null],
          ["repositories", "Repositories", totalRepos],
        ] as const
      ).map(([id, label, count]) => {
        const active = st.tab === id;
        return h.button
          .key(id)
          .attr("type", "button")
          .attr("role", "tab")
          .attr("data-profile-tab", id)
          .attr("aria-selected", active ? "true" : "false")
          .class(
            active
              ? "px-3.5 py-2.5 text-sm font-medium text-[var(--sp-text)] border-b-2 border-[var(--sp-ink-bg)] -mb-px cursor-pointer inline-flex items-center gap-2"
              : "px-3.5 py-2.5 text-sm text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] border-b-2 border-transparent -mb-px cursor-pointer inline-flex items-center gap-2"
          )
          .on("click", opts.onTabChange(id))
          .children(
            label,
            count !== null
              ? h.span
                  .class("px-1.5 py-0.5 rounded-full text-[11px] font-mono bg-[var(--sp-subtle)] text-[var(--sp-text-muted)]")
                  .children(String(count))
              : h.span.class("hidden").children("")
          );
      })
    );

  const overviewPanel = h.div.class("flex flex-col gap-8").children(
    h.section.class("flex flex-col gap-3").children(
      h.div.class("flex items-center justify-between gap-3").children(
        h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children(
          isSporeAccount ? "Pinned repositories" : "Popular repositories"
        ),
        h.button
          .attr("type", "button")
          .class("text-xs text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer")
          .on("click", opts.onTabChange("repositories"))
          .children(`View all ${totalRepos} →`)
      ),
      isSporeAccount
        ? h.div.class("grid grid-cols-1 md:grid-cols-2 gap-3.5").children(
            ...pinnedLabs.map((item) =>
              h.article
                .key(item.id)
                .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-4 flex flex-col justify-between gap-3 hover:border-[var(--sp-control-hover)] transition-colors")
                .children(
                  h.div.class("flex flex-col gap-1.5").children(
                    h.div.class("flex items-center justify-between gap-2").children(
                      h.a
                        .attr("href", `/labs/${item.id}`)
                        .class("inline-flex items-center gap-1.5 font-mono text-sm font-semibold text-[var(--sp-text)] hover:text-[var(--sp-accent)] no-underline truncate")
                        .on(
                          "click",
                          (ev) => {
                            if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                            return opts.onOpenLab(item.id);
                          },
                          { preventDefault: true }
                        )
                        .children(repoIcon(h), item.id),
                      h.span
                        .class("px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--sp-hairline)] text-[var(--sp-text-muted)] shrink-0")
                        .children("Interactive")
                    ),
                    h.p.class("text-xs text-[var(--sp-text-subtle)] m-0 leading-relaxed line-clamp-2").children(item.summary)
                  ),
                  h.div.class("flex items-center justify-between gap-2 text-[11px] text-[var(--sp-text-muted)]").children(
                    h.span.class("inline-flex items-center gap-1.5 truncate").children(
                      h.span.class("w-2 h-2 rounded-full bg-[var(--sp-accent-dot)] shrink-0").children(""),
                      h.span.class("truncate").children(getCategoryLabel(item.category))
                    ),
                    h.a
                      .attr("href", `/labs/${item.id}`)
                      .class("font-medium text-[var(--sp-text)] hover:text-[var(--sp-accent)] no-underline shrink-0")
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
                )
            )
          )
        : profile.boxes.length === 0
          ? h.div
              .class("rounded-xl border border-dashed border-[var(--sp-control)] p-8 text-center text-sm text-[var(--sp-text-subtle)]")
              .children("No public repositories yet.")
          : h.div.class("grid grid-cols-1 md:grid-cols-2 gap-3.5").children(
              ...profile.boxes.slice(0, 6).map((b) =>
                h.article
                  .key(b.name)
                  .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-4 flex flex-col justify-between gap-3")
                  .children(
                    h.div.class("flex flex-col gap-1.5").children(
                      h.div.class("flex items-center justify-between gap-2").children(
                        h.button
                          .attr("type", "button")
                          .class("inline-flex items-center gap-1.5 font-mono text-sm font-semibold text-[var(--sp-text)] hover:text-[var(--sp-accent)] cursor-pointer truncate")
                          .on("click", opts.onOpenRepo(b.name))
                          .children(repoIcon(h), b.name),
                        h.span
                          .class("px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--sp-hairline)] text-[var(--sp-text-muted)] shrink-0")
                          .children("Public")
                      ),
                      b.description
                        ? h.p.class("text-xs text-[var(--sp-text-subtle)] m-0 leading-relaxed line-clamp-2").children(b.description)
                        : h.span.class("hidden").children("")
                    ),
                    h.div.class("flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--sp-text-muted)]").children(
                      h.span.children(`${b.image} · ★ ${b.stars} · ${b.forks} forks`),
                      h.button
                        .attr("type", "button")
                        .class("font-sans font-medium text-[var(--sp-text)] hover:text-[var(--sp-accent)] cursor-pointer")
                        .on("click", opts.onOpenBox(b.name))
                        .children("Open →")
                    )
                  )
              )
            )
    ),

    profile.boxes.length > 0 && isSporeAccount
      ? h.section.class("flex flex-col gap-3").children(
          h.div.class("flex items-center justify-between gap-3").children(
            h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children("Public Durable Object boxes"),
            h.span.class("text-xs font-mono text-[var(--sp-text-muted)]").children(`${profile.boxes.length} live`)
          ),
          h.div.class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] divide-y divide-[var(--sp-hairline)]").children(
            ...profile.boxes.map((b) =>
              h.div
                .key(b.name)
                .class("p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3")
                .children(
                  h.div.class("flex flex-col gap-1 min-w-0").children(
                    h.div.class("flex items-center gap-2 flex-wrap").children(
                      h.button
                        .attr("type", "button")
                        .class("font-mono text-sm font-semibold text-[var(--sp-text)] hover:text-[var(--sp-accent)] cursor-pointer")
                        .on("click", opts.onOpenRepo(b.name))
                        .children(b.name),
                      h.span
                        .class("px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--sp-hairline)] text-[var(--sp-text-muted)]")
                        .children("Public"),
                      h.span.class("text-[11px] font-mono text-[var(--sp-text-muted)]").children(b.image)
                    ),
                    b.description
                      ? h.p.class("text-xs text-[var(--sp-text-subtle)] m-0").children(b.description)
                      : h.span.class("hidden").children("")
                  ),
                  h.div.class("flex items-center gap-2 shrink-0").children(
                    h.button
                      .attr("type", "button")
                      .class("sp-btn sp-btn-ghost sp-btn-xs")
                      .on("click", opts.onStarBox(b.name))
                      .children(b.starredByViewer ? `★ ${b.stars}` : `☆ ${b.stars}`),
                    h.button
                      .attr("type", "button")
                      .class("sp-btn sp-btn-secondary sp-btn-xs")
                      .on("click", opts.onOpenRepo(b.name))
                      .children("Repo"),
                    h.button
                      .attr("type", "button")
                      .class("sp-btn sp-btn-primary sp-btn-xs")
                      .on("click", opts.onOpenBox(b.name))
                      .children("Open →")
                  )
                )
            )
          )
        )
      : h.span.class("hidden").children(""),

    categoryCounts.length > 0
      ? h.section.class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-5 flex flex-col gap-3").children(
          h.div.class("flex items-center justify-between gap-3").children(
            h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children("Runtime & kernel coverage"),
            h.span.class("text-xs font-mono text-[var(--sp-text-muted)]").children(`${LAB_CATALOG.length} interactive repos`)
          ),
          h.div.class("grid grid-cols-2 sm:grid-cols-5 gap-2.5").children(
            ...categoryCounts.map((cat) =>
              h.button
                .key(cat.id)
                .attr("type", "button")
                .class("p-3 rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-canvas)] hover:border-[var(--sp-control-hover)] text-left flex flex-col gap-1 cursor-pointer transition-colors")
                .on("click", opts.onCategoryChange(cat.id))
                .children(
                  h.span.class("text-lg font-semibold font-mono text-[var(--sp-text)]").children(String(cat.count)),
                  h.span.class("text-xs text-[var(--sp-text-subtle)] leading-tight").children(cat.label)
                )
            )
          )
        )
      : h.span.class("hidden").children("")
  );

  const repositoriesPanel = h.div.class("flex flex-col gap-4").children(
    h.div.class("flex flex-col sm:flex-row sm:items-center gap-3").children(
      h.input
        .id("profile-repo-search")
        .attr("type", "search")
        .attr("placeholder", `Find a repository in @${profile.handle}…`)
        .prop("value", st.query)
        .class("sp-input flex-1")
        .on("input", (ev) => opts.onQueryChange(ev.value)),
      h.span.class("text-xs font-mono text-[var(--sp-text-muted)] shrink-0").children(
        `${visibleBoxes.length + interactiveRepos.length} of ${totalRepos}`
      )
    ),
    isSporeAccount
      ? h.div.class("flex flex-wrap items-center gap-1.5").children(
          ...LAB_CATEGORIES.filter((c) => c.id !== "latest").map((cat) => {
            const active = st.category === cat.id;
            return h.button
              .key(cat.id)
              .attr("type", "button")
              .class(
                active
                  ? "px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--sp-ink-bg)] text-[var(--sp-ink-fg)] cursor-pointer"
                  : "px-2.5 py-1 rounded-md text-xs text-[var(--sp-text-subtle)] border border-[var(--sp-hairline)] bg-[var(--sp-surface)] hover:text-[var(--sp-text)] cursor-pointer"
              )
              .on("click", opts.onCategoryChange(cat.id))
              .children(cat.label);
          })
        )
      : h.span.class("hidden").children(""),
    visibleBoxes.length === 0 && interactiveRepos.length === 0
      ? h.div
          .class("rounded-xl border border-dashed border-[var(--sp-control)] p-8 text-center text-sm text-[var(--sp-text-subtle)]")
          .children(`No repositories matching "${st.query}".`)
      : h.div
          .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] divide-y divide-[var(--sp-hairline)]")
          .children(
            ...visibleBoxes.map((b) =>
              h.article
                .key(`box-${b.name}`)
                .class("p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3")
                .children(
                  h.div.class("flex flex-col gap-1.5 min-w-0").children(
                    h.div.class("flex items-center gap-2 flex-wrap").children(
                      h.button
                        .attr("type", "button")
                        .class("font-mono text-[15px] font-semibold text-[var(--sp-text)] hover:text-[var(--sp-accent)] cursor-pointer")
                        .on("click", opts.onOpenRepo(b.name))
                        .children(b.name),
                      h.span
                        .class("px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--sp-hairline)] text-[var(--sp-text-muted)]")
                        .children("Public")
                    ),
                    b.description
                      ? h.p.class("text-xs text-[var(--sp-text-subtle)] m-0 leading-relaxed max-w-2xl").children(b.description)
                      : h.span.class("hidden").children(""),
                    h.div.class("flex items-center gap-3 text-[11px] font-mono text-[var(--sp-text-muted)]").children(
                      h.span.children(b.image),
                      h.span.children(`★ ${b.stars}`),
                      h.span.children(`${b.forks} forks`)
                    )
                  ),
                  h.div.class("flex items-center gap-2 shrink-0").children(
                    h.button
                      .attr("type", "button")
                      .class("sp-btn sp-btn-ghost sp-btn-xs")
                      .on("click", opts.onForkBox(b.name))
                      .children("Fork"),
                    h.button
                      .attr("type", "button")
                      .class("sp-btn sp-btn-secondary sp-btn-xs")
                      .on("click", opts.onOpenRepo(b.name))
                      .children("Repo"),
                    h.button
                      .attr("type", "button")
                      .class("sp-btn sp-btn-primary sp-btn-xs")
                      .on("click", opts.onOpenBox(b.name))
                      .children("Open →")
                  )
                )
            ),
            ...interactiveRepos.map((item) =>
              h.article
                .key(`lab-${item.id}`)
                .class("p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3")
                .children(
                  h.div.class("flex flex-col gap-1.5 min-w-0").children(
                    h.div.class("flex items-center gap-2 flex-wrap").children(
                      h.a
                        .attr("href", `/labs/${item.id}`)
                        .class("font-mono text-[15px] font-semibold text-[var(--sp-text)] hover:text-[var(--sp-accent)] no-underline")
                        .on(
                          "click",
                          (ev) => {
                            if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                            return opts.onOpenLab(item.id);
                          },
                          { preventDefault: true }
                        )
                        .children(item.id),
                      h.span
                        .class("px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--sp-hairline)] text-[var(--sp-text-muted)]")
                        .children(getCategoryLabel(item.category))
                    ),
                    h.p.class("text-xs text-[var(--sp-text-subtle)] m-0 leading-relaxed max-w-2xl").children(item.summary),
                    h.div.class("flex flex-wrap items-center gap-1.5").children(
                      ...item.tags.slice(0, 4).map((tag) =>
                        h.span
                          .key(tag)
                          .class("px-2 py-0.5 rounded text-[11px] font-mono bg-[var(--sp-subtle)] text-[var(--sp-text-muted)] border border-[var(--sp-hairline)]")
                          .children(tag)
                      )
                    )
                  ),
                  h.div.class("flex items-center gap-2 shrink-0").children(
                    h.a
                      .attr("href", `/labs/${item.id}`)
                      .class("sp-btn sp-btn-primary sp-btn-xs no-underline")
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
                )
            )
          )
  );

  return h.div.class("grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start").children(
    sidebar,
    h.div.class("lg:col-span-9 min-w-0 flex flex-col gap-6").children(
      tabBar,
      st.tab === "overview" ? overviewPanel : repositoriesPanel
    )
  );
}
