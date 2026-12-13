import { Effect } from "effect";
import { Component, Mount } from "effect/ui";
import type * as Html from "effect/ui/html/Html";
import type { ActiveLabId } from "../droplet";
import { LAB_CATALOG, OFFICIAL_STARTER_IDS } from "../labs-catalog";
import { sporeFace } from "../spore-face";
import {
  arrowRightIcon,
  atSignIcon,
  buildingIcon,
  calendarIcon,
  checkIcon,
  chipIcon,
  closeIcon,
  copyIcon,
  eyeIcon,
  forkIcon,
  globeIcon,
  linkIcon,
  lockIcon,
  mapPinIcon,
  pinIcon,
  plusIcon,
  repoIcon,
  starIcon,
} from "./icons";
import { AvatarUploadMount } from "./avatar-upload";
import type { FeedBoxItem } from "./stage-community";

export type ProfileTab = "overview" | "repositories" | "starred";
export type ProfileRepoVisibilityFilter = "all" | "public" | "private";
export type ProfileRepoSort = "updated" | "name" | "stars";

export interface ProfileBoxItem extends FeedBoxItem {
  readonly tags?: ReadonlyArray<string>;
  readonly labTags?: ReadonlyArray<string>;
  readonly branchCount?: number;
  readonly updatedAt?: string;
}

export interface PublicProfileData {
  readonly handle: string;
  readonly displayName: string;
  readonly bio: string;
  readonly avatarUrl?: string;
  readonly location: string;
  readonly company: string;
  readonly website: string;
  readonly github: string;
  readonly xHandle: string;
  readonly cellUrl: string;
  readonly pinned: ReadonlyArray<string>;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly isOwnProfile: boolean;
  readonly boxes: ReadonlyArray<ProfileBoxItem>;
  readonly starredBoxes: ReadonlyArray<ProfileBoxItem>;
}

export interface ProfilePageState {
  readonly loading: boolean;
  readonly handle: string;
  readonly tab: ProfileTab;
  readonly query: string;
  readonly visibilityFilter: ProfileRepoVisibilityFilter;
  readonly sort: ProfileRepoSort;
  readonly previewPublic: boolean;
  readonly editing: boolean;
  readonly profile: PublicProfileData | null;
  readonly editHandle: string;
  readonly editDisplayName: string;
  readonly editBio: string;
  readonly editCompany: string;
  readonly editLocation: string;
  readonly editWebsite: string;
  readonly editGithub: string;
  readonly editXHandle: string;
  readonly editCellUrl: string;
  readonly saving: boolean;
  readonly busyBox: string | null;
  readonly copiedLink: boolean;
  readonly error: string | null;
  readonly savedNotice: string | null;
}

export const INITIAL_PROFILE_STATE: ProfilePageState = {
  loading: false,
  handle: "",
  tab: "overview",
  query: "",
  visibilityFilter: "all",
  sort: "updated",
  previewPublic: false,
  editing: false,
  profile: null,
  editHandle: "",
  editDisplayName: "",
  editBio: "",
  editCompany: "",
  editLocation: "",
  editWebsite: "",
  editGithub: "",
  editXHandle: "",
  editCellUrl: "",
  saving: false,
  busyBox: null,
  copiedLink: false,
  error: null,
  savedNotice: null,
};

const HTTPS_PREFIX = "https:" + String.fromCharCode(47, 47);
const HTTP_PREFIX = "http:" + String.fromCharCode(47, 47);

const ProfileModalEscMount = Mount.make("ProfileModalEscMount", { args: {} }, (node: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const onKey = (ev: KeyboardEvent) => {
        if (ev.key === "Escape") {
          node.querySelector<HTMLButtonElement>("#btn-profile-modal-close")?.click();
        }
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }),
    (stop) => Effect.sync(stop)
  ).pipe(Effect.as(Component.noop))
);

function initialsFor(name: string, handle: string): string {
  const src = (name || handle || "SP").trim();
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  }
  return src.slice(0, 2).toUpperCase();
}

function formatJoined(iso: string): string {
  if (!iso) {return "";}
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {return "";}
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

function displayHost(url: string): string {
  return url.replace(HTTPS_PREFIX, "").replace(HTTP_PREFIX, "").replace(/\/+$/, "");
}

function runtimeFromBox(b: ProfileBoxItem): string {
  const tags = Array.isArray(b.tags) ? b.tags : Array.isArray(b.labTags) ? b.labTags : [];
  const found = tags.find((t: string) => String(t).startsWith("runtime:"));
  if (found) {return String(found).slice("runtime:".length);}
  return b.image || "linux-do";
}

export function renderPublicProfileView<M>(
  h: Html.H<M>,
  st: ProfilePageState,
  opts: {
    onTabChange: (tab: ProfileTab) => M;
    onQueryChange: (v: string) => M;
    onVisibilityFilterChange: (v: ProfileRepoVisibilityFilter) => M;
    onSortChange: (v: ProfileRepoSort) => M;
    onTogglePreviewPublic: (preview: boolean) => M;
    onToggleEdit: (editing: boolean) => M;
    onHandleChange: (v: string) => M;
    onDisplayNameChange: (v: string) => M;
    onBioChange: (v: string) => M;
    onCompanyChange: (v: string) => M;
    onLocationChange: (v: string) => M;
    onWebsiteChange: (v: string) => M;
    onGithubChange: (v: string) => M;
    onXHandleChange: (v: string) => M;
    onCellUrlChange: (v: string) => M;
    onSaveProfile: () => M;
    onCopyProfileLink: (handle: string) => M;
    onTogglePin: (boxName: string) => M;
    onToggleBoxVisibility: (boxName: string, nextVis: "public" | "private") => M;
    onNewBox: () => M;
    onOpenRepo: (boxName: string) => M;
    onOpenLab: (id: ActiveLabId) => M;
    onStarBox: (boxName: string) => M;
    onBackToExplore: () => M;
  }
) {
  const profile = st.profile;
  if (profile === null) {
    const shownHandle = st.handle || "user";
    return h.div.key("profile-loading").class("min-h-[72vh] flex flex-col gap-5").children(
      st.error
        ? h.div
            .class("p-4 rounded-xl text-sm bg-[var(--sp-danger-tint)] border border-[var(--sp-danger-border)] text-[var(--sp-danger)]")
            .children(st.error)
        : h.span.class("hidden").children(""),
      h.div
        .class("min-h-[54vh] flex flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-[var(--sp-control)] p-10 text-center text-sm text-[var(--sp-text-subtle)]")
        .children(
          h.span.children(st.loading ? `Loading @${shownHandle}…` : `No profile found for @${shownHandle}.`),
          st.loading
            ? h.span.class("hidden").children("")
            : h.button
                .attr("type", "button")
                .class("sp-btn sp-btn-secondary sp-btn-xs")
                .on("click", opts.onBackToExplore())
                .children("← Back to Explore")
        )
    );
  }

  const handleLower = profile.handle.toLowerCase();
  const isSporeAccount = handleLower === "spore";
  const isAcoyfellowAccount = handleLower === "acoyfellow";
  const profileLabsPool = isSporeAccount
    ? LAB_CATALOG.filter((item) => OFFICIAL_STARTER_IDS.has(item.id))
    : isAcoyfellowAccount
      ? LAB_CATALOG
      : [];
  const ownerMode = profile.isOwnProfile && !st.previewPublic;
  const allVisibleBoxes = ownerMode
    ? profile.boxes
    : profile.boxes.filter((b) => (b.visibility || "public") === "public");
  const totalStars = allVisibleBoxes.reduce((acc, b) => acc + (b.stars || 0), 0);
  const totalForks = allVisibleBoxes.reduce((acc, b) => acc + (b.forks || 0), 0);
  const totalRepos = allVisibleBoxes.length + profileLabsPool.length;
  const totalStarred = profile.starredBoxes.length;
  const pinnedSet = new Set(profile.pinned || []);

  const needle = st.query.trim().toLowerCase();
  const filteredBoxes = allVisibleBoxes
    .filter((b) => {
      const vis = b.visibility || "public";
      if (ownerMode && st.visibilityFilter !== "all" && vis !== st.visibilityFilter) {return false;}
      if (!needle) {return true;}
      const tagList = Array.isArray(b.tags) ? b.tags : Array.isArray(b.labTags) ? b.labTags : [];
      return `${b.name} ${b.image} ${b.description ?? ""} ${tagList.join(" ")}`.toLowerCase().includes(needle);
    })
    .slice()
    .sort((a, b) => {
      if (st.sort === "name") {return a.name.localeCompare(b.name);}
      if (st.sort === "stars") {return (b.stars || 0) - (a.stars || 0) || a.name.localeCompare(b.name);}
      const ta = Date.parse(a.updatedAt || a.createdAt || "") || 0;
      const tb = Date.parse(b.updatedAt || b.createdAt || "") || 0;
      return tb - ta || a.name.localeCompare(b.name);
    });

  const filteredLabs = profileLabsPool.length > 0
    ? profileLabsPool.filter((item) => {
        if (!needle) {return true;}
        return [item.id, item.title, item.shortTitle, item.summary, ...item.tags]
          .join(" ")
          .toLowerCase()
          .includes(needle);
      })
        .slice()
        .sort((a, b) => {
          if (st.sort === "name") {return a.id.localeCompare(b.id);}
          return a.featuredRank - b.featuredRank;
        })
    : [];

  const pinnedLabs = profileLabsPool.length > 0
    ? [...profileLabsPool].sort((a, b) => a.featuredRank - b.featuredRank).slice(0, 6)
    : [];

  const overviewBoxes = (() => {
    const pinnedFirst = allVisibleBoxes.filter((b) => pinnedSet.has(b.name));
    if (pinnedFirst.length > 0) {return pinnedFirst.slice(0, 6);}
    return allVisibleBoxes
      .slice()
      .sort((a, b) => {
        if (ownerMode) {
          const aPriv = (a.visibility || "public") === "private" ? 1 : 0;
          const bPriv = (b.visibility || "public") === "private" ? 1 : 0;
          if (bPriv !== aPriv) {return bPriv - aPriv;}
          const ta = Date.parse(a.updatedAt || a.createdAt || "") || 0;
          const tb = Date.parse(b.updatedAt || b.createdAt || "") || 0;
          if (tb !== ta) {return tb - ta;}
        }
        return (b.stars || 0) - (a.stars || 0) || a.name.localeCompare(b.name);
      })
      .slice(0, 6);
  })();

  const starButton = (b: ProfileBoxItem) =>
    h.button
      .attr("type", "button")
      .attr("aria-pressed", b.starredByViewer ? "true" : "false")
      .attr("aria-label", b.starredByViewer ? `Unstar ${b.name}` : `Star ${b.name}`)
      .class(
        b.starredByViewer
          ? "relative z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono tabular-nums border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] cursor-pointer shrink-0 transition-colors"
          : "relative z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono tabular-nums border border-[var(--sp-hairline)] bg-[var(--sp-canvas)] text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:border-[var(--sp-control-hover)] cursor-pointer shrink-0 transition-colors"
      )
      .on("click", opts.onStarBox(b.name))
      .children(starIcon(h, b.starredByViewer), h.span.children(String(b.stars || 0)));

  const avatarUrl = profile.avatarUrl || "";
  const initials = initialsFor(profile.displayName, profile.handle);

  const avatar = isSporeAccount
    ? h.div
        .class("w-20 h-20 lg:w-52 lg:h-52 rounded-full border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-center shrink-0 overflow-hidden")
        .children(sporeFace(h, { id: "profile-spore-avatar", size: 88, alwaysAwake: true, reach: 640 }))
    : h.div
        .class("w-20 h-20 lg:w-52 lg:h-52 rounded-full border border-[var(--sp-hairline)] bg-[var(--sp-subtle)] flex items-center justify-center shrink-0 overflow-hidden relative")
        .children(
          h.img
            .attr("data-profile-avatar-img", "true")
            .attr("src", avatarUrl || undefined)
            .attr("alt", `${profile.displayName || profile.handle} profile photo`)
            .attr("hidden", avatarUrl ? undefined : "true")
            .class("w-full h-full object-cover"),
          h.span
            .attr("data-profile-avatar-initials", "true")
            .attr("hidden", avatarUrl ? "true" : undefined)
            .class("text-2xl lg:text-5xl font-semibold tracking-tight text-[var(--sp-text)]")
            .children(initials)
        );

  const joinedLabel = formatJoined(profile.createdAt);

  const editProfileModal =
    ownerMode && st.editing
      ? h.div
          .id("profile-edit-modal")
          .attr("role", "dialog")
          .attr("aria-modal", "true")
          .attr("aria-label", "Edit profile")
          .class("fixed inset-0 z-50 flex items-center justify-center p-4")
          .onMount(ProfileModalEscMount({}))
          .children(
            h.div
              .class("fixed inset-0 bg-black/50 backdrop-blur-[2px]")
              .on("click", opts.onToggleEdit(false))
              .children(""),
            h.div
              .class("relative z-10 w-full max-w-lg rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-base)] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]")
              .children(
                h.div.class("px-4 py-3 border-b border-[var(--sp-hairline)] flex items-center justify-between gap-2 shrink-0").children(
                  h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children("Edit profile"),
                  h.button
                    .attr("type", "button")
                    .id("btn-profile-modal-close")
                    .attr("aria-label", "Close edit profile modal")
                    .class("inline-flex items-center justify-center min-w-7 min-h-7 p-1 rounded hover:bg-[var(--sp-hover)] text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] cursor-pointer")
                    .on("click", opts.onToggleEdit(false))
                    .children(closeIcon(h, "w-4 h-4"))
                ),
                h.div.class("p-4 flex flex-col gap-3.5 overflow-y-auto").children(
                  !isSporeAccount
                    ? h.div
                        .id("profile-avatar-uploader")
                        .onMount(AvatarUploadMount({ initialUrl: avatarUrl }))
                        .attr("data-avatar-drop", "true")
                        .class("flex items-center gap-3.5 p-3 rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-surface)]")
                        .children(
                          h.div
                            .class("w-14 h-14 rounded-full border border-[var(--sp-hairline)] bg-[var(--sp-subtle)] flex items-center justify-center shrink-0 overflow-hidden")
                            .children(
                              h.img
                                .attr("data-profile-avatar-img", "true")
                                .attr("src", avatarUrl || undefined)
                                .attr("alt", "Profile photo preview")
                                .attr("hidden", avatarUrl ? undefined : "true")
                                .class("w-full h-full object-cover"),
                              h.span
                                .attr("data-profile-avatar-initials", "true")
                                .attr("hidden", avatarUrl ? "true" : undefined)
                                .class("text-base font-semibold text-[var(--sp-text)]")
                                .children(initials)
                            ),
                          h.div.class("flex-1 min-w-0 flex flex-col gap-1.5").children(
                            h.div.class("flex flex-wrap items-center gap-2").children(
                              h.input
                                .id("profile-avatar-file")
                                .attr("data-avatar-file", "true")
                                .attr("type", "file")
                                .attr("accept", "image/png,image/jpeg,image/webp,image/gif")
                                .attr("aria-label", "Choose profile photo")
                                .class("hidden"),
                              h.button
                                .id("btn-profile-avatar-upload")
                                .attr("type", "button")
                                .attr("data-avatar-trigger", "true")
                                .class("sp-btn sp-btn-secondary sp-btn-xs")
                                .children("Upload photo"),
                              h.button
                                .id("btn-profile-avatar-remove")
                                .attr("type", "button")
                                .attr("data-avatar-remove", "true")
                                .attr("hidden", avatarUrl ? undefined : "true")
                                .class("sp-btn sp-btn-ghost sp-btn-xs text-[var(--sp-text-muted)]")
                                .children("Remove")
                            ),
                            h.span
                              .attr("data-avatar-status", "true")
                              .class("text-[11px] font-mono text-[var(--sp-text-muted)]")
                              .children("PNG, JPG, WebP, or GIF · drag & drop or click")
                          )
                        )
                    : h.span.class("hidden").children(""),
                  h.div.class("grid grid-cols-1 sm:grid-cols-2 gap-3").children(
                    h.label.class("flex flex-col gap-1 text-xs text-[var(--sp-text-subtle)]").children(
                      h.span.class("font-medium text-[var(--sp-text)]").children("Name"),
                      h.input
                        .id("profile-edit-name")
                        .attr("type", "text")
                        .attr("placeholder", "Your display name")
                        .prop("value", st.editDisplayName)
                        .class("sp-input w-full")
                        .on("input", (ev) => opts.onDisplayNameChange(ev.value))
                    ),
                    h.label.class("flex flex-col gap-1 text-xs text-[var(--sp-text-subtle)]").children(
                      h.div.class("flex items-center justify-between").children(
                        h.span.class("font-medium text-[var(--sp-text)]").children("Handle"),
                        h.span.class("font-mono text-[10px] text-[var(--sp-text-muted)]").children(`/${st.editHandle || profile.handle}`)
                      ),
                      h.input
                        .id("profile-edit-handle")
                        .attr("type", "text")
                        .attr("placeholder", "your-handle")
                        .prop("value", st.editHandle)
                        .class("sp-input w-full font-mono text-xs")
                        .on("input", (ev) => opts.onHandleChange(ev.value))
                    )
                  ),
                  h.label.class("flex flex-col gap-1 text-xs text-[var(--sp-text-subtle)]").children(
                    h.div.class("flex items-center justify-between").children(
                      h.span.class("font-medium text-[var(--sp-text)]").children("Bio"),
                      h.span.class("font-mono text-[10px] text-[var(--sp-text-muted)]").children(`${st.editBio.length}/280`)
                    ),
                    h.textarea
                      .id("profile-edit-bio")
                      .attr("rows", "3")
                      .attr("maxlength", "280")
                      .attr("placeholder", "Tell people what you build on Spore…")
                      .prop("value", st.editBio)
                      .class("sp-input w-full py-2 min-h-[84px]")
                      .on("input", (ev) => opts.onBioChange(ev.value))
                  ),
                  h.div.class("grid grid-cols-1 sm:grid-cols-2 gap-3").children(
                    h.label.class("flex flex-col gap-1 text-xs text-[var(--sp-text-subtle)]").children(
                      h.span.class("font-medium text-[var(--sp-text)]").children("Company"),
                      h.input
                        .id("profile-edit-company")
                        .attr("type", "text")
                        .attr("placeholder", "Acme Corp")
                        .prop("value", st.editCompany)
                        .class("sp-input w-full")
                        .on("input", (ev) => opts.onCompanyChange(ev.value))
                    ),
                    h.label.class("flex flex-col gap-1 text-xs text-[var(--sp-text-subtle)]").children(
                      h.span.class("font-medium text-[var(--sp-text)]").children("Location"),
                      h.input
                        .id("profile-edit-location")
                        .attr("type", "text")
                        .attr("placeholder", "San Francisco, CA")
                        .prop("value", st.editLocation)
                        .class("sp-input w-full")
                        .on("input", (ev) => opts.onLocationChange(ev.value))
                    )
                  ),
                  h.label.class("flex flex-col gap-1 text-xs text-[var(--sp-text-subtle)]").children(
                    h.span.class("font-medium text-[var(--sp-text)]").children("Website"),
                    h.input
                      .id("profile-edit-website")
                      .attr("type", "url")
                      .attr("placeholder", `${HTTPS_PREFIX}example.com`)
                      .prop("value", st.editWebsite)
                      .class("sp-input w-full font-mono text-xs")
                      .on("input", (ev) => opts.onWebsiteChange(ev.value))
                  ),
                  h.div.class("grid grid-cols-1 sm:grid-cols-2 gap-3").children(
                    h.label.class("flex flex-col gap-1 text-xs text-[var(--sp-text-subtle)]").children(
                      h.span.class("font-medium text-[var(--sp-text)]").children("GitHub"),
                      h.input
                        .id("profile-edit-github")
                        .attr("type", "text")
                        .attr("placeholder", "username")
                        .prop("value", st.editGithub)
                        .class("sp-input w-full font-mono text-xs")
                        .on("input", (ev) => opts.onGithubChange(ev.value))
                    ),
                    h.label.class("flex flex-col gap-1 text-xs text-[var(--sp-text-subtle)]").children(
                      h.span.class("font-medium text-[var(--sp-text)]").children("X"),
                      h.input
                        .id("profile-edit-x")
                        .attr("type", "text")
                        .attr("placeholder", "handle")
                        .prop("value", st.editXHandle)
                        .class("sp-input w-full font-mono text-xs")
                        .on("input", (ev) => opts.onXHandleChange(ev.value))
                    )
                  ),
                  h.label.class("flex flex-col gap-1 text-xs text-[var(--sp-text-subtle)]").children(
                    h.span.class("font-medium text-[var(--sp-text)]").children("Private Cell URL"),
                    h.input
                      .id("profile-edit-cell")
                      .attr("type", "url")
                      .attr("placeholder", `${HTTPS_PREFIX}spore.your-domain.com`)
                      .prop("value", st.editCellUrl)
                      .class("sp-input w-full font-mono text-xs")
                      .on("input", (ev) => opts.onCellUrlChange(ev.value))
                  ),
                  st.error
                    ? h.p.class("text-xs text-[var(--sp-danger)] m-0").children(st.error)
                    : h.span.class("hidden").children("")
                ),
                h.div.class("px-4 py-3 border-t border-[var(--sp-hairline)] flex items-center justify-end gap-2 shrink-0 bg-[var(--sp-base)]").children(
                  h.button
                    .attr("type", "button")
                    .id("btn-profile-cancel")
                    .class("sp-btn sp-btn-secondary sp-btn-sm")
                    .on("click", opts.onToggleEdit(false))
                    .children("Cancel"),
                  h.button
                    .attr("type", "button")
                    .id("btn-profile-save")
                    .attr("disabled", st.saving ? "true" : undefined)
                    .class("sp-btn sp-btn-primary sp-btn-sm")
                    .on("click", opts.onSaveProfile())
                    .children(st.saving ? "Saving…" : "Save changes")
                )
              )
          )
      : h.span.class("hidden").children("");

  const sidebar = h.aside
    .attr("aria-label", "User profile")
    .class("lg:col-span-3 flex flex-col gap-5 lg:sticky lg:top-20 self-start")
    .children(
      h.div.class("flex flex-row lg:flex-col items-center lg:items-start gap-4").children(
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

      h.div.class("flex flex-col gap-3.5").children(
            profile.bio
              ? h.p.class("text-sm text-[var(--sp-text)] leading-relaxed m-0").children(profile.bio)
              : ownerMode
                ? h.p.class("text-sm text-[var(--sp-text-muted)] italic m-0").children("Add a bio so people know what you build.")
                : h.span.class("hidden").children(""),
            ownerMode
              ? h.div.class("flex flex-col gap-2").children(
                  h.button
                    .attr("type", "button")
                    .id("btn-edit-profile")
                    .class("sp-btn sp-btn-secondary sp-btn-sm w-full")
                    .on("click", opts.onToggleEdit(true))
                    .children("Edit profile"),
                  h.div.class("grid grid-cols-2 gap-2").children(
                    h.button
                      .attr("type", "button")
                      .id("btn-preview-public")
                      .class("sp-btn sp-btn-ghost sp-btn-xs border border-[var(--sp-hairline)] justify-center")
                      .on("click", opts.onTogglePreviewPublic(true))
                      .children(eyeIcon(h), "Public view"),
                    h.button
                      .attr("type", "button")
                      .id("btn-copy-profile-link")
                      .class("sp-btn sp-btn-ghost sp-btn-xs border border-[var(--sp-hairline)] justify-center")
                      .on("click", opts.onCopyProfileLink(profile.handle))
                      .children(st.copiedLink ? checkIcon(h) : copyIcon(h), st.copiedLink ? "Copied" : "Share")
                  )
                )
              : h.button
                  .attr("type", "button")
                  .id("btn-copy-profile-link")
                  .class("sp-btn sp-btn-secondary sp-btn-sm w-full justify-center")
                  .on("click", opts.onCopyProfileLink(profile.handle))
                  .children(st.copiedLink ? checkIcon(h) : copyIcon(h), st.copiedLink ? "Link copied" : "Copy profile link"),
            st.savedNotice
              ? h.span.class("text-xs font-medium text-[var(--sp-accent)]").children(st.savedNotice)
              : h.span.class("hidden").children(""),
            st.error && !st.editing
              ? h.span.class("text-xs text-[var(--sp-danger)]").children(st.error)
              : h.span.class("hidden").children("")
          ),

      h.div.class("flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-[var(--sp-text-subtle)]").children(
        h.span.class("inline-flex items-center gap-1").children(
          repoIcon(h),
          h.strong.class("font-semibold text-[var(--sp-text)]").children(String(totalRepos)),
          "repos"
        ),
        h.span.class("inline-flex items-center gap-1").children(
          starIcon(h, false, "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]"),
          h.strong.class("font-semibold text-[var(--sp-text)]").children(String(totalStars))
        ),
        h.span.class("inline-flex items-center gap-1").children(
          forkIcon(h, "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]"),
          h.strong.class("font-semibold text-[var(--sp-text)]").children(String(totalForks))
        )
      ),

      h.div.class("flex flex-col gap-2 pt-3 border-t border-[var(--sp-hairline)] text-xs text-[var(--sp-text-subtle)]").children(
        profile.company
          ? h.div.class("flex items-center gap-2 min-w-0").children(
              buildingIcon(h),
              h.span.class("truncate text-[var(--sp-text)]").children(profile.company)
            )
          : h.span.class("hidden").children(""),
        profile.location
          ? h.div.class("flex items-center gap-2 min-w-0").children(
              mapPinIcon(h),
              h.span.class("truncate").children(profile.location)
            )
          : h.span.class("hidden").children(""),
        profile.website
          ? h.div.class("flex items-center gap-2 min-w-0").children(
              linkIcon(h),
              h.a
                .attr("href", profile.website)
                .attr("target", "_blank")
                .attr("rel", "noreferrer")
                .class("inline-flex items-center min-h-6 truncate text-[var(--sp-text)] hover:text-[var(--sp-accent)] no-underline")
                .children(displayHost(profile.website))
            )
          : h.span.class("hidden").children(""),
        profile.github
          ? h.div.class("flex items-center gap-2 min-w-0").children(
              globeIcon(h),
              h.a
                .attr("href", `${HTTPS_PREFIX}github.com/${profile.github}`)
                .attr("target", "_blank")
                .attr("rel", "noreferrer")
                .class("inline-flex items-center min-h-6 truncate font-mono text-[var(--sp-text)] hover:text-[var(--sp-accent)] no-underline")
                .children(`github.com/${profile.github}`)
            )
          : h.span.class("hidden").children(""),
        profile.xHandle
          ? h.div.class("flex items-center gap-2 min-w-0").children(
              atSignIcon(h),
              h.a
                .attr("href", `${HTTPS_PREFIX}x.com/${profile.xHandle}`)
                .attr("target", "_blank")
                .attr("rel", "noreferrer")
                .class("inline-flex items-center min-h-6 truncate font-mono text-[var(--sp-text)] hover:text-[var(--sp-accent)] no-underline")
                .children(`@${profile.xHandle}`)
            )
          : h.span.class("hidden").children(""),
        profile.cellUrl
          ? h.div.class("flex items-center gap-2 min-w-0").children(
              chipIcon(h),
              h.a
                .attr("href", profile.cellUrl)
                .attr("target", "_blank")
                .attr("rel", "noreferrer")
                .class("inline-flex items-center min-h-6 truncate font-mono text-[var(--sp-accent)] hover:underline no-underline")
                .children(`${displayHost(profile.cellUrl)} ↗`)
            )
          : h.span.class("hidden").children(""),
        joinedLabel
          ? h.div.class("flex items-center gap-2 min-w-0").children(
              calendarIcon(h),
              h.span.class("truncate").children(`Joined ${joinedLabel}`)
            )
          : h.span.class("hidden").children("")
      )
    );

  const tabBar = h.div
    .class("flex items-center justify-between gap-2 border-b border-[var(--sp-hairline)]")
    .children(
      h.div.class("sp-utabs border-b-0").attr("role", "tablist").attr("aria-label", "Profile sections").children(
        ...(
          [
            ["overview", "Overview", null],
            ["repositories", "Repositories", totalRepos],
            ["starred", "Starred", totalStarred],
          ] as const
        ).map(([id, label, count]) => {
          const active = st.tab === id;
          return h.button
            .key(id)
            .attr("type", "button")
            .attr("role", "tab")
            .attr("data-profile-tab", id)
            .attr("aria-selected", active ? "true" : "false")
            .class("sp-utab")
            .on("click", opts.onTabChange(id))
            .children(
              h.span.children(label),
              count !== null
                ? h.span
                    .class("font-mono text-xs text-[var(--sp-text-muted)] tabular-nums")
                    .children(String(count))
                : h.span.class("hidden").children("")
            );
        })
      ),
      ownerMode
        ? h.button
            .attr("type", "button")
            .id("btn-profile-new-repo")
            .class("sp-btn sp-btn-primary sp-btn-xs mb-1.5 shrink-0")
            .on("click", opts.onNewBox())
            .children(plusIcon(h, "w-3 h-3"), "New")
        : h.span.class("hidden").children("")
    );

  const renderBoxCard = (b: ProfileBoxItem) => {
    const isPrivate = (b.visibility || "public") === "private";
    const rt = runtimeFromBox(b);
    return h.article
      .key(b.name)
      .class("group relative rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-4 flex flex-col justify-between gap-3 hover:border-[var(--sp-control-hover)] hover:bg-[var(--sp-hover)]/40 transition-colors cursor-pointer")
      .children(
        h.div.class("flex flex-col gap-1.5").children(
          h.div.class("flex items-center justify-between gap-2").children(
            h.a
              .attr("href", `/${encodeURIComponent(b.ownerHandle || profile.handle)}/${encodeURIComponent(b.name)}`)
              .class("inline-flex items-center gap-1.5 inline-flex items-center min-h-6 font-mono text-sm font-semibold text-[var(--sp-text)] group-hover:text-[var(--sp-accent)] no-underline truncate after:content-[''] after:absolute after:inset-0")
              .on(
                "click",
                (ev) => {
                  if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                  return opts.onOpenRepo(b.name);
                },
                { preventDefault: true }
              )
              .children(isPrivate ? lockIcon(h) : repoIcon(h), b.name),
            h.span
              .class("px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--sp-hairline)] text-[var(--sp-text-muted)] shrink-0")
              .children(isPrivate ? "Private" : "Public")
          ),
          b.description
            ? h.p.class("text-xs text-[var(--sp-text-subtle)] m-0 leading-relaxed line-clamp-2").children(b.description)
            : h.span.class("hidden").children("")
        ),
        h.div.class("flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--sp-text-muted)]").children(
          h.div.class("flex items-center gap-3").children(
            h.span.class("inline-flex items-center gap-1.5").children(
              h.span.class("w-2 h-2 rounded-full bg-[var(--sp-accent-dot)]").children(""),
              rt
            ),
            h.span.class("inline-flex items-center gap-1 tabular-nums").children(
              starIcon(h, false, "w-3 h-3"),
              String(b.stars || 0)
            ),
            h.span.class("inline-flex items-center gap-1 tabular-nums").children(
              forkIcon(h, "w-3 h-3"),
              String(b.forks || 0)
            )
          ),
          h.span.class("opacity-40 group-hover:opacity-100 group-hover:text-[var(--sp-text)] transition-opacity").children(
            arrowRightIcon(h, "w-3 h-3")
          )
        )
      );
  };

  const overviewPanel = h.div.class("flex flex-col gap-8").children(
    h.section.class("flex flex-col gap-3").children(
      h.div.class("flex items-center justify-between gap-3").children(
        h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children(
          isSporeAccount ? "Official starters" : isAcoyfellowAccount ? "Pinned experiments" : pinnedSet.size > 0 ? "Pinned" : "Popular repositories"
        ),
        totalRepos > 0
          ? h.button
              .attr("type", "button")
              .class("min-h-6 py-0.5 text-xs text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer inline-flex items-center gap-1")
              .on("click", opts.onTabChange("repositories"))
              .children(`All ${totalRepos}`, arrowRightIcon(h, "w-3 h-3"))
          : h.span.class("hidden").children("")
      ),
      pinnedLabs.length > 0
        ? h.div.class("grid grid-cols-1 md:grid-cols-2 gap-3.5").children(
            ...pinnedLabs.map((item) =>
              h.article
                .key(item.id)
                .class("group relative rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-4 flex flex-col justify-between gap-3 hover:border-[var(--sp-control-hover)] hover:bg-[var(--sp-hover)]/40 transition-colors cursor-pointer")
                .children(
                  h.div.class("flex flex-col gap-1.5").children(
                    h.div.class("flex items-center justify-between gap-2").children(
                      h.a
                        .attr("href", `/${encodeURIComponent(profile.handle)}/${item.id}`)
                        .class("inline-flex items-center gap-1.5 inline-flex items-center min-h-6 font-mono text-sm font-semibold text-[var(--sp-text)] group-hover:text-[var(--sp-accent)] no-underline truncate after:content-[''] after:absolute after:inset-0")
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
                        .children("Public")
                    ),
                    h.p.class("text-xs text-[var(--sp-text-subtle)] m-0 leading-relaxed line-clamp-2").children(item.summary)
                  ),
                  h.div.class("flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--sp-text-muted)]").children(
                    h.span.class("inline-flex items-center gap-1.5 truncate").children(
                      h.span.class("w-2 h-2 rounded-full bg-[var(--sp-accent-dot)] shrink-0").children(""),
                      h.span.class("truncate").children(item.tags[0] || "linux-do")
                    ),
                    h.span.class("opacity-40 group-hover:opacity-100 group-hover:text-[var(--sp-text)] transition-opacity").children(
                      arrowRightIcon(h, "w-3 h-3")
                    )
                  )
                )
            )
          )
        : overviewBoxes.length === 0
          ? h.div
              .class("rounded-xl border border-dashed border-[var(--sp-control)] p-8 flex flex-col items-center justify-center gap-3 text-center")
              .children(
                h.p.class("text-sm text-[var(--sp-text-subtle)] m-0").children(
                  ownerMode
                    ? "You don't have any repositories yet. Create a spore to get a live Linux/V8 workspace and Git repo."
                    : `@${profile.handle} doesn't have any public repositories yet.`
                ),
                ownerMode
                  ? h.div.class("flex items-center gap-2").children(
                      h.button
                        .attr("type", "button")
                        .class("sp-btn sp-btn-primary sp-btn-xs")
                        .on("click", opts.onNewBox())
                        .children(plusIcon(h, "w-3 h-3"), "New spore"),
                      h.button
                        .attr("type", "button")
                        .class("sp-btn sp-btn-secondary sp-btn-xs")
                        .on("click", opts.onBackToExplore())
                        .children("Explore")
                    )
                  : h.span.class("hidden").children("")
              )
          : h.div.class("grid grid-cols-1 md:grid-cols-2 gap-3.5").children(...overviewBoxes.map(renderBoxCard))
    ),

    allVisibleBoxes.length > 0 && (isSporeAccount || isAcoyfellowAccount)
      ? h.section.class("flex flex-col gap-3").children(
          h.div.class("flex items-center justify-between gap-3").children(
            h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children("Public Durable Object repositories"),
            h.span.class("text-xs font-mono text-[var(--sp-text-muted)]").children(`${allVisibleBoxes.length} live`)
          ),
          h.div.class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] divide-y divide-[var(--sp-hairline)]").children(
            ...allVisibleBoxes.map((b) =>
              h.div
                .key(b.name)
                .class("group relative p-4 flex items-center justify-between gap-3 hover:bg-[var(--sp-hover)]/40 transition-colors cursor-pointer")
                .children(
                  h.div.class("flex flex-col gap-1 min-w-0").children(
                    h.div.class("flex items-center gap-2 flex-wrap").children(
                      repoIcon(h),
                      h.a
                        .attr("href", `/spore/${encodeURIComponent(b.name)}`)
                        .class("inline-flex items-center min-h-6 font-mono text-sm font-semibold text-[var(--sp-text)] group-hover:text-[var(--sp-accent)] no-underline after:content-[''] after:absolute after:inset-0")
                        .on(
                          "click",
                          (ev) => {
                            if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                            return opts.onOpenRepo(b.name);
                          },
                          { preventDefault: true }
                        )
                        .children(b.name),
                      h.span
                        .class("px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--sp-hairline)] text-[var(--sp-text-muted)]")
                        .children("Public"),
                      h.span.class("text-[11px] font-mono text-[var(--sp-text-muted)]").children(runtimeFromBox(b))
                    ),
                    b.description
                      ? h.p.class("text-xs text-[var(--sp-text-subtle)] m-0").children(b.description)
                      : h.span.class("hidden").children("")
                  ),
                  starButton(b)
                )
            )
          )
        )
      : h.span.class("hidden").children("")
  );

  const repositoriesPanel = h.div.class("flex flex-col gap-4").children(
    h.div.class("flex flex-col sm:flex-row sm:items-center gap-2.5").children(
      h.input
        .id("profile-repo-search")
        .attr("type", "search")
        .attr("placeholder", "Find a repository…")
        .prop("value", st.query)
        .class("sp-input flex-1")
        .on("input", (ev) => opts.onQueryChange(ev.value)),
      h.div.class("flex items-center gap-2 shrink-0").children(
        ownerMode
          ? h.select
              .id("profile-repo-type")
              .attr("aria-label", "Filter by visibility")
              .class("sp-input text-xs py-1.5")
              .prop("value", st.visibilityFilter)
              .on("change", (ev) => {
                const v = ev.value === "public" || ev.value === "private" ? ev.value : "all";
                return opts.onVisibilityFilterChange(v);
              })
              .children(
                h.option.attr("value", "all").prop("selected", st.visibilityFilter === "all").children("Type: All"),
                h.option.attr("value", "public").prop("selected", st.visibilityFilter === "public").children("Public"),
                h.option.attr("value", "private").prop("selected", st.visibilityFilter === "private").children("Private")
              )
          : h.span.class("hidden").children(""),
        h.select
          .id("profile-repo-sort")
          .attr("aria-label", "Sort repositories")
          .class("sp-input text-xs py-1.5")
          .prop("value", st.sort)
          .on("change", (ev) => {
            const v = ev.value === "name" || ev.value === "stars" ? ev.value : "updated";
            return opts.onSortChange(v);
          })
          .children(
            h.option.attr("value", "updated").prop("selected", st.sort === "updated").children("Sort: Last updated"),
            h.option.attr("value", "name").prop("selected", st.sort === "name").children("Sort: Name"),
            h.option.attr("value", "stars").prop("selected", st.sort === "stars").children("Sort: Stars")
          )
      )
    ),
    filteredBoxes.length === 0 && filteredLabs.length === 0
      ? h.div
          .class("rounded-xl border border-dashed border-[var(--sp-control)] p-8 text-center text-sm text-[var(--sp-text-subtle)]")
          .children(
            st.query.trim()
              ? `No repositories matching "${st.query}".`
              : ownerMode
                ? "No repositories in this view yet."
                : "No public repositories yet."
          )
      : h.div
          .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] divide-y divide-[var(--sp-hairline)]")
          .children(
            ...filteredBoxes.map((b) => {
              const isPrivate = (b.visibility || "public") === "private";
              const isPinned = pinnedSet.has(b.name);
              const isBusy = st.busyBox === b.name;
              const rt = runtimeFromBox(b);
              return h.article
                .key(`box-${b.name}`)
                .class("group relative p-4 sm:p-5 flex items-center justify-between gap-4 hover:bg-[var(--sp-hover)]/40 transition-colors cursor-pointer")
                .children(
                  h.div.class("flex flex-col gap-1.5 min-w-0").children(
                    h.div.class("flex items-center gap-2 flex-wrap").children(
                      isPrivate ? lockIcon(h) : repoIcon(h),
                      h.a
                        .attr("href", `/${encodeURIComponent(profile.handle)}/${encodeURIComponent(b.name)}`)
                        .class("inline-flex items-center min-h-6 font-mono text-[15px] font-semibold text-[var(--sp-text)] group-hover:text-[var(--sp-accent)] no-underline after:content-[''] after:absolute after:inset-0")
                        .on(
                          "click",
                          (ev) => {
                            if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                            return opts.onOpenRepo(b.name);
                          },
                          { preventDefault: true }
                        )
                        .children(b.name),
                      h.span
                        .class("px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--sp-hairline)] text-[var(--sp-text-muted)]")
                        .children(isPrivate ? "Private" : "Public"),
                      Number(b.branchCount || 0) > 0
                        ? h.span
                            .class("px-2 py-0.5 rounded-full text-[10px] font-mono font-medium border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] text-[var(--sp-accent)]")
                            .children(`${b.branchCount} branches`)
                        : h.span.class("hidden").children("")
                    ),
                    b.description
                      ? h.p.class("text-xs text-[var(--sp-text-subtle)] m-0 leading-relaxed max-w-2xl").children(b.description)
                      : h.span.class("hidden").children(""),
                    h.div.class("flex items-center gap-3.5 text-[11px] font-mono text-[var(--sp-text-muted)]").children(
                      h.span.class("inline-flex items-center gap-1.5").children(
                        h.span.class("w-2 h-2 rounded-full bg-[var(--sp-accent-dot)]").children(""),
                        rt
                      ),
                      h.span.class("inline-flex items-center gap-1 tabular-nums").children(
                        forkIcon(h, "w-3 h-3"),
                        String(b.forks || 0)
                      )
                    )
                  ),
                  h.div.class("relative z-10 flex items-center gap-1.5 shrink-0").children(
                    ownerMode && !isSporeAccount
                      ? h.button
                          .attr("type", "button")
                          .attr("title", isPrivate ? "Make public on your profile" : "Make private")
                          .attr("disabled", isBusy ? "true" : undefined)
                          .class("px-2 py-1 rounded-md text-[11px] border border-[var(--sp-hairline)] bg-[var(--sp-canvas)] text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:border-[var(--sp-control-hover)] cursor-pointer transition-colors")
                          .on("click", opts.onToggleBoxVisibility(b.name, isPrivate ? "public" : "private"))
                          .children(isBusy ? "…" : isPrivate ? "Make public" : "Make private")
                      : h.span.class("hidden").children(""),
                    ownerMode && !isSporeAccount
                      ? h.button
                          .attr("type", "button")
                          .attr("title", isPinned ? "Unpin from Overview" : "Pin to Overview")
                          .class(
                            isPinned
                              ? "inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] cursor-pointer transition-colors"
                              : "inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border border-[var(--sp-hairline)] bg-[var(--sp-canvas)] text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer transition-colors"
                          )
                          .on("click", opts.onTogglePin(b.name))
                          .children(pinIcon(h, isPinned, "w-3 h-3"))
                      : h.span.class("hidden").children(""),
                    starButton(b)
                  )
                );
            }),
            ...filteredLabs.map((item) =>
              h.article
                .key(`lab-${item.id}`)
                .class("group relative p-4 sm:p-5 flex items-center justify-between gap-4 hover:bg-[var(--sp-hover)]/40 transition-colors cursor-pointer")
                .children(
                  h.div.class("flex flex-col gap-1.5 min-w-0").children(
                    h.div.class("flex items-center gap-2 flex-wrap").children(
                      repoIcon(h),
                      h.a
                        .attr("href", `/${encodeURIComponent(profile.handle)}/${item.id}`)
                        .class("inline-flex items-center min-h-6 font-mono text-[15px] font-semibold text-[var(--sp-text)] group-hover:text-[var(--sp-accent)] no-underline after:content-[''] after:absolute after:inset-0")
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
                        .children("Public")
                    ),
                    h.p.class("text-xs text-[var(--sp-text-subtle)] m-0 leading-relaxed max-w-2xl").children(item.summary),
                    h.div.class("flex flex-wrap items-center gap-1.5").children(
                      ...item.tags.slice(0, 3).map((tag) =>
                        h.span
                          .key(tag)
                          .class("px-1.5 py-0.5 rounded text-[11px] font-mono bg-[var(--sp-subtle)] text-[var(--sp-text-muted)]")
                          .children(tag)
                      )
                    )
                  ),
                  h.span.class("text-[var(--sp-text-muted)] opacity-50 group-hover:opacity-100 group-hover:text-[var(--sp-text)] group-hover:translate-x-0.5 transition-all shrink-0").children(
                    arrowRightIcon(h)
                  )
                )
            )
          )
  );

  const starredPanel = h.div.class("flex flex-col gap-4").children(
    profile.starredBoxes.length === 0
      ? h.div
          .class("rounded-xl border border-dashed border-[var(--sp-control)] p-8 text-center text-sm text-[var(--sp-text-subtle)]")
          .children(`@${profile.handle} hasn't starred any repositories yet.`)
      : h.div
          .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] divide-y divide-[var(--sp-hairline)]")
          .children(
            ...profile.starredBoxes.map((b) =>
              h.article
                .key(`starred-${b.name}`)
                .class("group relative p-4 sm:p-5 flex items-center justify-between gap-4 hover:bg-[var(--sp-hover)]/40 transition-colors cursor-pointer")
                .children(
                  h.div.class("flex flex-col gap-1.5 min-w-0").children(
                    h.div.class("flex items-center gap-2 flex-wrap").children(
                      repoIcon(h),
                      h.a
                        .attr("href", `/${encodeURIComponent(b.ownerHandle || "spore")}/${encodeURIComponent(b.name)}`)
                        .class("inline-flex items-center min-h-6 font-mono text-[15px] font-semibold text-[var(--sp-text)] group-hover:text-[var(--sp-accent)] no-underline after:content-[''] after:absolute after:inset-0")
                        .on(
                          "click",
                          (ev) => {
                            if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                            return opts.onOpenRepo(b.name);
                          },
                          { preventDefault: true }
                        )
                        .children(b.ownerHandle ? `${b.ownerHandle} / ${b.name}` : b.name)
                    ),
                    b.description
                      ? h.p.class("text-xs text-[var(--sp-text-subtle)] m-0 leading-relaxed max-w-2xl").children(b.description)
                      : h.span.class("hidden").children(""),
                    h.div.class("flex items-center gap-3.5 text-[11px] font-mono text-[var(--sp-text-muted)]").children(
                      h.span.class("inline-flex items-center gap-1.5").children(
                        h.span.class("w-2 h-2 rounded-full bg-[var(--sp-accent-dot)]").children(""),
                        runtimeFromBox(b)
                      ),
                      h.span.class("inline-flex items-center gap-1 tabular-nums").children(
                        forkIcon(h, "w-3 h-3"),
                        String(b.forks || 0)
                      )
                    )
                  ),
                  starButton(b)
                )
            )
          )
  );

  const publicPreviewBanner =
    profile.isOwnProfile && st.previewPublic
      ? h.div
          .id("profile-public-preview-banner")
          .class("rounded-xl border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs")
          .children(
            h.div.class("flex items-center gap-2 text-[var(--sp-text)]").children(
              eyeIcon(h, "w-4 h-4 text-[var(--sp-accent)] shrink-0"),
              h.span.children(`Public view preview for /${profile.handle} — private spores and edit controls are hidden.`)
            ),
            h.div.class("flex items-center gap-2").children(
              h.button
                .attr("type", "button")
                .class("sp-btn sp-btn-secondary sp-btn-xs")
                .on("click", opts.onCopyProfileLink(profile.handle))
                .children(st.copiedLink ? "Copied ✓" : "Copy URL"),
              h.button
                .attr("type", "button")
                .id("btn-exit-public-preview")
                .class("sp-btn sp-btn-primary sp-btn-xs")
                .on("click", opts.onTogglePreviewPublic(false))
                .children("Back to owner view")
            )
          )
      : h.span.class("hidden").children("");

  return h.div.key("profile-loaded").class("flex flex-col gap-6").children(
    publicPreviewBanner,
    editProfileModal,
    h.div.class("grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start").children(
      sidebar,
      h.div.class("lg:col-span-9 min-w-0 flex flex-col gap-6").children(
        tabBar,
        st.tab === "overview" ? overviewPanel : st.tab === "starred" ? starredPanel : repositoriesPanel
      )
    )
  );
}
