import type * as Html from "effect/ui/html/Html";
import type { ActiveLabId } from "../droplet";
import { LAB_CATALOG, getCategoryLabel } from "../labs-catalog";
import type { FeedBoxItem } from "./stage-community";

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
  readonly query: string;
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
  query: "",
  profile: null,
  editBio: "",
  editDisplayName: "",
  editWebsite: "",
  saving: false,
  error: null,
  savedNotice: null,
};

export function renderPublicProfileView<M>(
  h: Html.H<M>,
  st: ProfilePageState,
  opts: {
    onQueryChange: (v: string) => M;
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
  const empty = (text: string) =>
    h.div
      .class("rounded-xl border border-dashed border-[var(--sp-control)] p-8 text-center text-sm text-[var(--sp-text-subtle)]")
      .children(text);

  const backButton = h.button
    .attr("type", "button")
    .class("sp-btn sp-btn-ghost sp-btn-xs")
    .on("click", opts.onBackToExplore())
    .children("← Explore");

  const profile = st.profile;
  if (profile === null) {
    return h.div.class("flex flex-col gap-5").children(
      h.div.children(backButton),
      st.error
        ? h.div
            .class("p-4 rounded-lg text-sm bg-[var(--sp-danger-tint)] border border-[var(--sp-danger-border)] text-[var(--sp-danger)]")
            .children(st.error)
        : h.span.class("hidden").children(""),
      empty(st.loading ? `Loading @${st.handle}…` : `No profile found for @${st.handle}.`)
    );
  }

  const isSporeAccount = profile.handle.toLowerCase() === "spore";
  const needle = st.query.trim().toLowerCase();
  const visibleBoxes = profile.boxes.filter((b) => {
    if (!needle) {return true;}
    return `${b.name} ${b.image} ${b.description ?? ""}`.toLowerCase().includes(needle);
  });
  const interactiveRepos = isSporeAccount
    ? LAB_CATALOG.filter((item) => {
        if (!needle) {return true;}
        return [item.id, item.title, item.shortTitle, item.summary, getCategoryLabel(item.category), ...item.tags]
          .join(" ")
          .toLowerCase()
          .includes(needle);
      })
    : [];

  const totalRepos = profile.boxes.length + (isSporeAccount ? LAB_CATALOG.length : 0);

  const field = (id: string, label: string, node: ReturnType<typeof h.input.class>) =>
    h.div.class("flex flex-col gap-1.5").children(
      h.label
        .attr("for", id)
        .class("text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--sp-text-muted)]")
        .children(label),
      node
    );

  const textInput = (id: string, value: string, placeholder: string, onInput: (v: string) => M) =>
    h.input
      .id(id)
      .attr("type", "text")
      .attr("placeholder", placeholder)
      .prop("value", value)
      .on("input", (ev) => onInput(ev.value))
      .class("sp-input sp-input-sm w-full");

  const boxCard = (box: FeedBoxItem) =>
    h.article
      .key(`profile-box-${box.name}`)
      .class("sp-surface p-5 hover:border-[var(--sp-control)] transition-colors flex flex-col justify-between gap-4")
      .children(
        h.div.class("flex flex-col gap-2 min-w-0").children(
          h.div.class("flex items-center justify-between gap-2").children(
            h.span.class("font-mono text-sm font-medium text-[var(--sp-text)] truncate").children(box.name),
            h.span.class("font-mono text-xs text-[var(--sp-text-muted)] tabular-nums shrink-0").children(
              `★ ${box.stars} · ${box.forks} forks`
            )
          ),
          h.span.class("text-xs text-[var(--sp-text-subtle)] leading-relaxed line-clamp-2").children(
            box.description || `image: ${box.image} · ${box.visibility}`
          )
        ),
        h.div.class("pt-3 border-t border-[var(--sp-hairline)] flex flex-wrap items-center justify-between gap-2").children(
          h.div.class("flex items-center gap-1.5").children(
            h.button
              .attr("type", "button")
              .class("sp-btn sp-btn-ghost sp-btn-xs")
              .on("click", opts.onStarBox(box.name))
              .children(box.starredByViewer ? "★ Starred" : "☆ Star"),
            h.button
              .attr("type", "button")
              .class("sp-btn sp-btn-ghost sp-btn-xs")
              .on("click", opts.onForkBox(box.name))
              .children("Fork")
          ),
          h.div.class("flex items-center gap-2").children(
            h.a
              .attr("href", `/repo/${encodeURIComponent(box.name)}`)
              .class("sp-btn sp-btn-secondary sp-btn-xs no-underline")
              .on(
                "click",
                (ev) => {
                  if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                  return opts.onOpenRepo(box.name);
                },
                { preventDefault: true }
              )
              .children("Repo"),
            h.button
              .attr("type", "button")
              .class("sp-btn sp-btn-primary sp-btn-xs")
              .on("click", opts.onOpenBox(box.name))
              .children("Open →")
          )
        )
      );

  const editForm = h.section.class("sp-panel p-5 flex flex-col gap-4").children(
    h.div.class("text-sm font-semibold text-[var(--sp-text)]").children("Edit your profile"),
    h.div.class("grid grid-cols-1 md:grid-cols-2 gap-3").children(
      field("profile-display-name", "Display Name", textInput("profile-display-name", st.editDisplayName, "Your name", opts.onDisplayNameChange)),
      field("profile-website", "Website", textInput("profile-website", st.editWebsite, "https://example.com", opts.onWebsiteChange))
    ),
    field("profile-bio", "Bio", textInput("profile-bio", st.editBio, "What are you building on Spore?", opts.onBioChange)),
    h.div.class("flex items-center gap-3").children(
      h.button
        .attr("type", "button")
        .attr("disabled", st.saving ? "true" : undefined)
        .class("sp-btn sp-btn-primary sp-btn-sm")
        .on("click", opts.onSaveProfile())
        .children(st.saving ? "Saving…" : "Save profile"),
      st.savedNotice
        ? h.span.class("text-xs font-mono text-[var(--sp-accent)]").children(st.savedNotice)
        : h.span.class("hidden").children("")
    )
  );

  return h.div.class("flex flex-col gap-6 sm:gap-8").children(
    h.div.class("flex items-center justify-between gap-2").children(backButton),
    h.header.class("sp-panel p-5 sm:p-6 flex flex-col gap-3").children(
      h.div.class("flex flex-wrap items-baseline justify-between gap-3").children(
        h.div.class("flex flex-wrap items-baseline gap-2.5").children(
          h.h1.class("m-0 text-xl sm:text-2xl font-semibold tracking-tight text-[var(--sp-text)]").children(
            profile.displayName || `@${profile.handle}`
          ),
          h.span.class("font-mono text-sm text-[var(--sp-accent)]").children(`@${profile.handle}`)
        ),
        h.span.class("font-mono text-xs text-[var(--sp-text-muted)] tabular-nums").children(
          `${totalRepos} repo${totalRepos === 1 ? "" : "s"}`
        )
      ),
      h.p.class("m-0 text-sm text-[var(--sp-text-subtle)] max-w-2xl leading-relaxed").children(
        profile.bio || (isSporeAccount ? "Official interactive Linux 7.3 Durable Object repos, kernels, compilers, and 3D spores." : "Building live Linux Durable Objects on Spore.")
      ),
      h.div.class("flex flex-wrap items-center gap-4 text-xs font-mono text-[var(--sp-text-muted)]").children(
        profile.website
          ? h.a.attr("href", profile.website).attr("target", "_blank").attr("rel", "noopener").class("underline hover:text-[var(--sp-text)]").children(profile.website)
          : h.span.class("hidden").children(""),
        profile.cellUrl
          ? h.a.attr("href", profile.cellUrl).attr("target", "_blank").attr("rel", "noopener").class("underline text-[var(--sp-accent)]").children("spore-cell ↗")
          : h.span.class("hidden").children("")
      )
    ),
    profile.isOwnProfile ? editForm : h.span.class("hidden").children(""),
    st.error
      ? h.div
          .class("p-4 rounded-lg text-sm bg-[var(--sp-danger-tint)] border border-[var(--sp-danger-border)] text-[var(--sp-danger)]")
          .children(st.error)
      : h.span.class("hidden").children(""),
    h.div.class("flex flex-col sm:flex-row sm:items-center justify-between gap-3").children(
      h.input
        .id("profile-repo-search")
        .attr("type", "search")
        .attr("placeholder", `Filter @${profile.handle}'s repos…`)
        .prop("value", st.query)
        .on("input", (ev) => opts.onQueryChange(ev.value))
        .class("sp-input sp-input-sm w-full sm:max-w-xs"),
      h.span.class("text-xs font-mono text-[var(--sp-text-muted)] tabular-nums").children(
        `Showing ${visibleBoxes.length + interactiveRepos.length} of ${totalRepos}`
      )
    ),
    visibleBoxes.length > 0
      ? h.section.class("flex flex-col gap-3").children(
          h.h2.class("m-0 text-sm font-semibold text-[var(--sp-text)]").children(`Public boxes (${visibleBoxes.length})`),
          h.div.class("grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5").children(...visibleBoxes.map(boxCard))
        )
      : !isSporeAccount
        ? empty(`@${profile.handle} has no matching public repos yet.`)
        : h.span.class("hidden").children(""),
    isSporeAccount
      ? h.section.class("flex flex-col gap-3").children(
          h.h2.class("m-0 text-sm font-semibold text-[var(--sp-text)]").children(
            `Interactive @spore repos (${interactiveRepos.length})`
          ),
          interactiveRepos.length > 0
            ? h.div.class("grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5").children(
                ...interactiveRepos.map((item) =>
                  h.article
                    .key(`profile-lab-${item.id}`)
                    .class("sp-surface p-5 hover:border-[var(--sp-control)] transition-colors flex flex-col justify-between gap-4")
                    .children(
                      h.div.class("flex flex-col gap-2 min-w-0").children(
                        h.div.class("flex items-center justify-between gap-2").children(
                          h.a
                            .attr("href", `/labs/${encodeURIComponent(item.id)}`)
                            .class("font-mono text-sm font-medium text-[var(--sp-text)] hover:text-[var(--sp-accent)] no-underline truncate")
                            .on(
                              "click",
                              (ev) => {
                                if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                                return opts.onOpenLab(item.id);
                              },
                              { preventDefault: true }
                            )
                            .children(`@spore/${item.id}`),
                          h.span.class("text-[11px] font-mono text-[var(--sp-text-muted)] shrink-0").children(
                            getCategoryLabel(item.category)
                          )
                        ),
                        h.p.class("m-0 text-xs text-[var(--sp-text-subtle)] leading-relaxed line-clamp-2").children(item.summary)
                      ),
                      h.div.class("pt-3 border-t border-[var(--sp-hairline)] flex items-center justify-between gap-2").children(
                        h.span.class("text-[11px] font-mono text-[var(--sp-text-muted)] truncate").children(
                          item.tags.slice(0, 3).join(" · ")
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
                    )
                )
              )
            : empty("No @spore interactive repos match that filter.")
        )
      : h.span.class("hidden").children("")
  );
}
