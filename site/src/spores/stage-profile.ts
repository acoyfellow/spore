import { profilePath } from "../../../shared/canonical-route.mjs";
import { profileDescription } from "./acoyfellow-descriptions";
import { Effect } from "effect";
import { Component, Mount } from "effect/ui";
import type * as Html from "effect/ui/html/Html";
import type { ActiveLabId } from "../droplet";
import { sporeFace } from "../spore-face";
import { repoPath } from "../app/repo-path";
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
import { ContribCosmicMount, buildContribCosmWire } from "./contrib-cosmic";
import type { ContribCell, ContribGraphPayload } from "./contrib-cosmic";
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

import { INITIAL_PROFILE_STATE } from "./stage-wave-initial";
export { INITIAL_PROFILE_STATE };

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


function formatUpdatedLabel(iso?: string): string {
  const raw = String(iso || "").trim();
  if (!raw) {return "";}
  const ts = Date.parse(raw);
  if (!Number.isFinite(ts) || ts <= 0) {return "";}
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) {return "Updated just now";}
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {return `Updated ${diffMin}m ago`;}
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {return `Updated ${diffHr}h ago`;}
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) {return `Updated ${diffDay}d ago`;}
  const d = new Date(ts);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const sameYear = d.getUTCFullYear() === new Date().getUTCFullYear();
  return sameYear
    ? `Updated ${months[d.getUTCMonth()]} ${d.getUTCDate()}`
    : `Updated ${months[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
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
    onOpenRepo: (boxName: string, owner: string) => M;
    onOpenLab: (id: ActiveLabId) => M;
    onStarBox: (boxName: string,owner:string) => M;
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
        .class("min-h-[82vh] flex flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-[var(--sp-control)] p-10 text-center text-sm text-[var(--sp-text-subtle)]")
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
  const ownerMode = profile.isOwnProfile && !st.previewPublic;
  const visibleBoxes = ownerMode
    ? profile.boxes
    : profile.boxes.filter((b) => (b.visibility || "public") === "public");
  const originalDescriptions = new Map(visibleBoxes.map((box) => [box.name, box.description]));
  const allVisibleBoxes = isAcoyfellowAccount
    ? visibleBoxes.map((b) => (b.visibility || "public") === "public"
      ? { ...b, description: b.description || profileDescription(b.name, b.description) }
      : b)
    : visibleBoxes;
  const totalStars = allVisibleBoxes.reduce((acc, b) => acc + (b.stars || 0), 0);
  const totalForks = allVisibleBoxes.reduce((acc, b) => acc + (b.forks || 0), 0);
  const totalRepos = allVisibleBoxes.length;
  const favorites=ownerMode ? profile.starredBoxes : profile.starredBoxes.filter(b=>b.visibility==="public");
  const totalStarred = favorites.length;
  const pinnedSet = new Set(profile.pinned || []);

  const needle = st.query.trim().toLowerCase();
  const filteredBoxes = allVisibleBoxes
    .filter((b) => {
      const vis = b.visibility || "public";
      if (st.visibilityFilter !== "all" && vis !== st.visibilityFilter) {return false;}
      if (!needle) {return true;}
      const tagList = Array.isArray(b.tags) ? b.tags : Array.isArray(b.labTags) ? b.labTags : [];
      return `${b.name} ${b.image} ${b.description ?? ""} ${originalDescriptions.get(b.name) ?? ""} ${tagList.join(" ")}`.toLowerCase().includes(needle);
    })
    .slice()
    .sort((a, b) => {
      if (st.sort === "name") {return a.name.localeCompare(b.name);}
      if (st.sort === "stars") {return (b.stars || 0) - (a.stars || 0) || a.name.localeCompare(b.name);}
      const ta = Date.parse(a.updatedAt || a.createdAt || "") || 0;
      const tb = Date.parse(b.updatedAt || b.createdAt || "") || 0;
      return tb - ta || a.name.localeCompare(b.name);
    });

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
      .attr("aria-label", b.starredByViewer ? `Unstar ${b.ownerHandle}/${b.name}` : `Star ${b.ownerHandle}/${b.name}`)
      .class(
        b.starredByViewer
          ? "relative z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono tabular-nums border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] cursor-pointer shrink-0 transition-colors"
          : "relative z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono tabular-nums border border-[var(--sp-hairline)] bg-[var(--sp-canvas)] text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:border-[var(--sp-control-hover)] cursor-pointer shrink-0 transition-colors"
      )
      .on("click", opts.onStarBox(b.name,b.ownerHandle))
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
            .attr("width", "208")
            .attr("height", "208")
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
          ? h.div.class("flex items-center gap-2 min-w-0 min-h-6").children(
              buildingIcon(h),
              h.span.class("truncate text-[var(--sp-text)]").children(profile.company)
            )
          : h.span.class("hidden").children(""),
        profile.location
          ? h.div.class("flex items-center gap-2 min-w-0 min-h-6").children(
              mapPinIcon(h),
              h.span.class("truncate").children(profile.location)
            )
          : h.span.class("hidden").children(""),
        profile.website
          ? h.div.class("flex items-center gap-2 min-w-0 min-h-6").children(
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
          ? h.div.class("flex items-center gap-2 min-w-0 min-h-6").children(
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
          ? h.div.class("flex items-center gap-2 min-w-0 min-h-6").children(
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
          ? h.div.class("flex items-center gap-2 min-w-0 min-h-6").children(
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
          ? h.div.class("flex items-center gap-2 min-w-0 min-h-6").children(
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
          return h.a
            .key(id)
            .attr("href", profilePath(profile.handle, { ...st, tab: id }))
            .attr("role", "tab")
            .attr("data-profile-tab", id)
            .attr("aria-selected", active ? "true" : "false")
            .class("sp-utab")
            .on("click", (ev) => ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0 ? undefined : opts.onTabChange(id), { preventDefault: true })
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

  const repoLink = (box: ProfileBoxItem, fallbackOwner = profile.handle) => {
    const owner = box.ownerHandle || fallbackOwner;
    return h.a
      .attr("href", repoPath(owner, box.name))
      .on(
        "click",
        (ev) => {
          if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
          return opts.onOpenRepo(box.name, owner);
        },
        { preventDefault: true }
      );
  };

  const renderBoxCard = (b: ProfileBoxItem) => {
    const isPrivate = (b.visibility || "public") === "private";
    const rt = runtimeFromBox(b);
    return h.article
      .key(b.name)
      .class("group relative rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-4 flex flex-col justify-between gap-3 hover:border-[var(--sp-control-hover)] hover:bg-[var(--sp-hover)]/40 transition-colors cursor-pointer")
      .children(
        h.div.class("flex flex-col gap-1.5").children(
          h.div.class("flex items-center justify-between gap-2").children(
            repoLink(b)
              .class("inline-flex items-center gap-1.5 min-h-6 font-mono text-sm font-semibold text-[var(--sp-text)] group-hover:text-[var(--sp-accent)] no-underline truncate after:content-[''] after:absolute after:inset-0")
              .children(isPrivate ? lockIcon(h) : repoIcon(h), b.name),
            isPrivate
              ? h.span
                  .class("px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--sp-hairline)] text-[var(--sp-text-muted)] shrink-0")
                  .children("Private")
              : h.span.class("hidden").children("")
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


const CONTRIB_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CONTRIB_LEVELS = [
  "bg-[var(--sp-recessed)] border border-[var(--sp-hairline)]/60",
  "bg-[#bbf7d0] dark:bg-[#14532d] border border-[#86efac]/50 dark:border-[#166534]",
  "bg-[#4ade80] dark:bg-[#166534] border border-[#22c55e]/50 dark:border-[#15803d]",
  "bg-[#22c55e] dark:bg-[#15803d] border border-[#16a34a]/50 dark:border-[#22c55e]/60",
  "bg-[#15803d] dark:bg-[#4ade80] border border-[#166534] dark:border-[#86efac]/70",
];

const buildContributionGraph = (
  boxes: ReadonlyArray<ProfileBoxItem>,
  joinedAt?: string
) => {
  const dayMs = 86_400_000;
  const counts = new Map<string, number>();
  const bump = (iso: string | undefined, weight = 1) => {
    if (!iso) {return;}
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) {return;}
    const key = new Date(t).toISOString().slice(0, 10);
    counts.set(key, (counts.get(key) || 0) + weight);
  };
  for (const b of boxes) {
    bump(b.createdAt, 1);
    if (b.updatedAt && b.updatedAt.slice(0, 10) !== (b.createdAt || "").slice(0, 10)) {
      bump(b.updatedAt, Math.max(1, Math.min(3, b.branchCount || 1)));
    }
  }
  bump(joinedAt, 1);

  const now = new Date();
  const endUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const endDow = new Date(endUtc).getUTCDay();
  const totalWeeks = 53;
  const startUtc = endUtc - ((totalWeeks - 1) * 7 + endDow) * dayMs;

  let totalContributions = 0;
  let activeDays = 0;
  let maxCount = 0;
  const rawWeeks: Array<Array<{ key: string; count: number; future: boolean; label: string }>> = [];
  const monthMarkers: Array<{ weekIndex: number; label: string }> = [];
  let lastMonth = -1;

  for (let w = 0; w < totalWeeks; w++) {
    const col: Array<{ key: string; count: number; future: boolean; label: string }> = [];
    for (let d = 0; d < 7; d++) {
      const ts = startUtc + (w * 7 + d) * dayMs;
      const dt = new Date(ts);
      const future = ts > endUtc;
      const key = dt.toISOString().slice(0, 10);
      const count = future ? 0 : counts.get(key) || 0;
      if (!future && count > 0) {
        totalContributions += count;
        activeDays += 1;
        if (count > maxCount) {maxCount = count;}
      }
      if (d === 0 && !future) {
        const m = dt.getUTCMonth();
        if (m !== lastMonth) {
          monthMarkers.push({ weekIndex: w, label: CONTRIB_MONTHS[m] });
          lastMonth = m;
        }
      }
      const label = `${CONTRIB_MONTHS[dt.getUTCMonth()]} ${dt.getUTCDate()}, ${dt.getUTCFullYear()}`;
      col.push({ key, count, future, label });
    }
    rawWeeks.push(col);
  }

  const levelFor = (c: number) => {
    if (c <= 0) {return 0;}
    if (maxCount <= 1) {return 2;}
    const ratio = c / maxCount;
    if (ratio <= 0.25) {return 1;}
    if (ratio <= 0.5) {return 2;}
    if (ratio <= 0.75) {return 3;}
    return 4;
  };

  const weeks: Array<Array<ContribCell>> = rawWeeks.map((col) =>
    col.map((cell) => ({
      ...cell,
      level: cell.future ? 0 : levelFor(cell.count),
    }))
  );

  const payload: ContribGraphPayload = {
    totalContributions,
    activeDays,
    totalWeeks,
    weeks,
    monthMarkers,
  };

  const cosmWire = buildContribCosmWire(payload);
  const railDays = ["", "Mon", "", "Wed", "", "Fri", ""];

  return h.section
    .class("flex flex-col gap-2.5 w-full")
    .attr("data-cosm", cosmWire)
    .children(
      h.div.class("flex items-baseline justify-between gap-2 flex-wrap").children(
        h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children(
          `${totalContributions.toLocaleString()} ${totalContributions === 1 ? "contribution" : "contributions"} in the last year`
        ),
        h.span.class("text-xs text-[var(--sp-text-muted)] font-mono").children(
          `${activeDays.toLocaleString()} active ${activeDays === 1 ? "day" : "days"}`
        )
      ),
      h.div
        .class("relative rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-base)] p-3.5 sm:p-4 flex flex-col gap-3 w-full")
        .onMount(ContribCosmicMount({ payloadJson: JSON.stringify(payload) }))
        .children(
          h.div
            .attr("data-contrib-tooltip", "")
            .attr("role", "tooltip")
            .attr("hidden", "")
            .class(
              "pointer-events-none absolute z-30 rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-text)] text-[var(--sp-base)] px-2.5 py-1 text-[11px] font-mono font-medium shadow-md whitespace-nowrap"
            )
            .children(""),
          h.div.class("flex items-start gap-2 w-full min-w-0").children(
            h.div
              .attr("data-contrib-rail", "")
              .class("w-7 shrink-0 flex flex-col text-[10px] font-mono text-[var(--sp-text-muted)] select-none")
              .children(
                ...railDays.map((label) =>
                  h.span.attr("data-rail-day", "").class("block h-[14px] leading-[14px]").children(label)
                )
              ),
            h.div
              .attr("data-contrib-scroll", "")
              .class("flex-1 min-w-0 overflow-x-auto overscroll-x-contain pb-1.5")
              .children(
                h.canvas
                  .attr("data-contrib-canvas", "")
                  .attr("tabindex", "0")
                  .attr("role", "img")
                  .attr(
                    "aria-label",
                    `${totalContributions.toLocaleString()} contributions across ${activeDays.toLocaleString()} active days in the last year. Use arrow keys or tap any day for details.`
                  )
                  .class("block cursor-pointer touch-pan-x focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sp-accent)] rounded")
                  .children("")
              )
          ),
          h.div.class("flex items-center justify-between gap-2 flex-wrap text-[11px] text-[var(--sp-text-muted)]").children(
            h.span
              .attr("data-contrib-status", "")
              .attr("aria-live", "polite")
              .class("font-mono text-[11px]")
              .children("Tap or hover any day for details"),
            h.div.class("flex items-center gap-1.5 shrink-0").children(
              h.span.children("Less"),
              ...CONTRIB_LEVELS.map((cls) => h.span.class(`w-3 h-3 rounded-[2px] ${cls}`).children("")),
              h.span.children("More")
            )
          )
        )
    );
};

  const overviewPanel = h.div.class("flex flex-col gap-8").children(
    h.section.class("flex flex-col gap-3").children(
      h.div.class("flex items-center justify-between gap-3").children(
        h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children(
          pinnedSet.size > 0 ? "Pinned" : "Popular repositories"
        ),
        totalRepos > 0
          ? h.button
              .attr("type", "button")
              .class("min-h-6 py-0.5 text-xs text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer inline-flex items-center gap-1")
              .on("click", opts.onTabChange("repositories"))
              .children(`All ${totalRepos}`, arrowRightIcon(h, "w-3 h-3"))
          : h.span.class("hidden").children("")
      ),
      overviewBoxes.length === 0
        ? h.div
            .class("rounded-xl border border-dashed border-[var(--sp-control)] p-8 flex flex-col items-center justify-center gap-3 text-center")
            .children(
              h.p.class("text-sm text-[var(--sp-text-subtle)] m-0").children(
                ownerMode
                  ? "You don't have any repositories yet. Create a spore to get a live Linux workspace and Git repo."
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
    buildContributionGraph(visibleBoxes, profile.createdAt)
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
    filteredBoxes.length === 0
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
                      repoLink(b)
                        .class("inline-flex items-center min-h-6 font-mono text-[15px] font-semibold text-[var(--sp-text)] group-hover:text-[var(--sp-accent)] no-underline after:content-[''] after:absolute after:inset-0")
                        .children(b.name),
                      isPrivate
                        ? h.span
                            .class("px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--sp-hairline)] text-[var(--sp-text-muted)]")
                            .children("Private")
                        : h.span.class("hidden").children(""),
                      Number(b.branchCount || 0) > 0
                        ? h.span
                            .class("px-2 py-0.5 rounded-full text-[10px] font-mono font-medium border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] text-[var(--sp-accent)]")
                            .children(`${b.branchCount} branches`)
                        : h.span.class("hidden").children("")
                    ),
                    b.description
                      ? h.p.class("text-xs text-[var(--sp-text-subtle)] m-0 leading-relaxed max-w-2xl").children(b.description)
                      : h.span.class("hidden").children(""),
                    h.div.class("flex items-center gap-3.5 flex-wrap text-[11px] font-mono text-[var(--sp-text-muted)]").children(
                      h.span.class("inline-flex items-center gap-1.5").children(
                        h.span.class("w-2 h-2 rounded-full bg-[var(--sp-accent-dot)]").children(""),
                        rt
                      ),
                      h.span.class("inline-flex items-center gap-1 tabular-nums").children(
                        forkIcon(h, "w-3 h-3"),
                        String(b.forks || 0)
                      ),
                      (() => {
                        const iso = b.updatedAt || b.createdAt || "";
                        const label = formatUpdatedLabel(iso);
                        return label
                          ? h.time.attr("datetime", iso).attr("title", iso).class("tabular-nums").children(label)
                          : h.span.class("hidden").children("");
                      })()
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
            })
          )
  );

  const starredPanel = h.div.class("flex flex-col gap-4").children(
    favorites.length === 0
      ? h.div
          .class("rounded-xl border border-dashed border-[var(--sp-control)] p-8 text-center text-sm text-[var(--sp-text-subtle)]")
          .children(`@${profile.handle} hasn't starred any repositories yet.`)
      : h.div
          .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] divide-y divide-[var(--sp-hairline)]")
          .children(
            ...favorites.map((b) =>
              h.article
                .key(`starred-${b.ownerHandle}/${b.name}`)
                .class("group relative p-4 sm:p-5 flex items-center justify-between gap-4 hover:bg-[var(--sp-hover)]/40 transition-colors cursor-pointer")
                .children(
                  h.div.class("flex flex-col gap-1.5 min-w-0").children(
                    h.div.class("flex items-center gap-2 flex-wrap").children(
                      repoIcon(h),
                      (b.ownerHandle ? repoLink(b, b.ownerHandle) : h.span)
                        .class("inline-flex items-center min-h-6 font-mono text-[15px] font-semibold text-[var(--sp-text)] group-hover:text-[var(--sp-accent)] no-underline after:content-[''] after:absolute after:inset-0")
                        .children(b.ownerHandle ? `${b.ownerHandle} / ${b.name}` : b.name)
                    ),
                    b.description
                      ? h.p.class("text-xs text-[var(--sp-text-subtle)] m-0 leading-relaxed max-w-2xl").children(b.description)
                      : h.span.class("hidden").children(""),
                    h.div.class("flex items-center gap-3.5 flex-wrap text-[11px] font-mono text-[var(--sp-text-muted)]").children(
                      h.span.class("inline-flex items-center gap-1.5").children(
                        h.span.class("w-2 h-2 rounded-full bg-[var(--sp-accent-dot)]").children(""),
                        runtimeFromBox(b)
                      ),
                      h.span.class("inline-flex items-center gap-1 tabular-nums").children(
                        forkIcon(h, "w-3 h-3"),
                        String(b.forks || 0)
                      ),
                      (() => {
                        const iso = b.updatedAt || b.createdAt || "";
                        const label = formatUpdatedLabel(iso);
                        return label
                          ? h.time.attr("datetime", iso).attr("title", iso).class("tabular-nums").children(label)
                          : h.span.class("hidden").children("");
                      })()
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
