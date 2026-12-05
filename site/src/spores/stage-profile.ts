import type * as Html from "effect/ui/html/Html";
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
  profile: null,
  editBio: "",
  editDisplayName: "",
  editWebsite: "",
  saving: false,
  error: null,
  savedNotice: null,
};

const INPUT_CLASS =
  "w-full px-3 py-2 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a]";

const PANEL_CLASS =
  "border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-3";

const BTN_PRIMARY =
  "px-4 py-2 text-xs font-semibold border border-[#16a34a] dark:border-[#84ff4e] bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer";

const BTN_SECONDARY =
  "px-3 py-2 text-xs font-mono border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] disabled:opacity-50 cursor-pointer";

export function renderPublicProfileView<M>(
  h: Html.H<M>,
  st: ProfilePageState,
  opts: {
    onBioChange: (v: string) => M;
    onDisplayNameChange: (v: string) => M;
    onWebsiteChange: (v: string) => M;
    onSaveProfile: () => M;
    onOpenBox: (boxName: string) => M;
    onForkBox: (boxName: string) => M;
    onStarBox: (boxName: string) => M;
    onBackToExplore: () => M;
  }
) {
  const empty = (text: string) =>
    h.div
      .class(
        "border border-dashed border-[#cdd7c9] dark:border-[#1e3024] p-6 text-center text-xs font-mono text-[#556158] dark:text-[#8aa391]"
      )
      .children(text);

  const backButton = h.button
    .attr("type", "button")
    .class(BTN_SECONDARY)
    .on("click", opts.onBackToExplore())
    .children("<- Back to Explore");

  const profile = st.profile;
  if (profile === null) {
    return h.div.class("flex flex-col gap-4").children(
      h.div.children(backButton),
      st.error
        ? h.div
            .class("p-2.5 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300")
            .children(st.error)
        : h.span.class("hidden").children(""),
      empty(st.loading ? `Loading @${st.handle}…` : `No profile found for @${st.handle}.`)
    );
  }

  const field = (id: string, label: string, node: ReturnType<typeof h.input.class>) =>
    h.div.class("flex flex-col gap-1").children(
      h.label
        .attr("for", id)
        .class("text-[10px] font-mono uppercase tracking-wide text-[#677b6e] dark:text-[#8aa391]")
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
      .class(INPUT_CLASS);

  const boxCard = (box: FeedBoxItem) =>
    h.div
      .key(`profile-box-${box.name}`)
      .class(
        "border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] hover:border-[#16a34a] p-4 flex flex-col gap-2"
      )
      .children(
        h.div.class("flex items-center justify-between gap-2").children(
          h.span.class("font-mono text-xs font-semibold truncate").children(box.name),
          h.span.class("font-mono text-[10px] text-[#677b6e] dark:text-[#8aa391]").children(
            `★ ${box.stars} · ${box.forks} forks`
          )
        ),
        box.description
          ? h.div.class("text-[11px] text-[#4e6154] dark:text-[#8aa391] leading-snug").children(box.description)
          : h.span.class("hidden").children(""),
        h.div
          .class(
            "px-2 py-1.5 text-[10px] font-mono truncate border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08]"
          )
          .children(`git clone ${box.gitCloneUrl}`),
        h.div.class("flex flex-wrap items-center gap-1.5").children(
          h.button
            .attr("type", "button")
            .class(BTN_SECONDARY)
            .on("click", opts.onStarBox(box.name))
            .children(box.starredByViewer ? "★ Starred" : "☆ Star"),
          h.button
            .attr("type", "button")
            .class(BTN_SECONDARY)
            .on("click", opts.onForkBox(box.name))
            .children("Fork DO ->"),
          h.button
            .attr("type", "button")
            .class(BTN_PRIMARY)
            .on("click", opts.onOpenBox(box.name))
            .children("Open Box ->")
        )
      );

  const name = profile.displayName || profile.handle;

  return h.div.class("flex flex-col gap-4").children(
    h.div.children(backButton),
    h.div.class(PANEL_CLASS).children(
      h.div.class("flex flex-wrap items-start gap-4").children(
        h.div
          .class(
            "w-14 h-14 shrink-0 flex items-center justify-center font-mono text-xl font-bold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08]"
          )
          .children(name.slice(0, 1).toUpperCase()),
        h.div.class("flex flex-col gap-1 min-w-0 flex-1").children(
          h.div.class("flex flex-wrap items-center gap-2").children(
            h.span.class("text-sm font-semibold").children(name),
            h.span.class("font-mono text-xs text-[#677b6e] dark:text-[#8aa391]").children(`@${profile.handle}`),
            profile.cellUrl
              ? h.span
                  .class(
                    "px-1.5 py-0.5 font-mono text-[10px] border border-[#16a34a]/40 bg-[#16a34a]/15 text-[#15803d] dark:text-[#84ff4e]"
                  )
                  .children("spore-cell connected")
              : h.span.class("hidden").children("")
          ),
          profile.bio
            ? h.div.class("text-xs text-[#4e6154] dark:text-[#8aa391] leading-relaxed").children(profile.bio)
            : h.span.class("hidden").children(""),
          profile.website
            ? h.a
                .attr("href", profile.website)
                .attr("target", "_blank")
                .attr("rel", "noreferrer")
                .class("text-[11px] font-mono text-[#15803d] dark:text-[#84ff4e] underline underline-offset-2 truncate")
                .children(profile.website)
            : h.span.class("hidden").children("")
        )
      )
    ),
    profile.isOwnProfile
      ? h.div.class(PANEL_CLASS).children(
          h.div.class("text-xs font-semibold").children("Edit Profile"),
          h.div.class("grid grid-cols-1 md:grid-cols-2 gap-2").children(
            field(
              "profile-display-name",
              "Display Name",
              textInput("profile-display-name", st.editDisplayName, "Your name", opts.onDisplayNameChange)
            ),
            field(
              "profile-website",
              "Website",
              textInput("profile-website", st.editWebsite, "https:" + String.fromCharCode(47, 47) + "example.dev", opts.onWebsiteChange)
            )
          ),
          field("profile-bio", "Bio", textInput("profile-bio", st.editBio, "What do you build?", opts.onBioChange)),
          h.div.class("flex flex-wrap items-center gap-2").children(
            h.button
              .attr("type", "button")
              .attr("disabled", st.saving ? "true" : undefined)
              .class(BTN_PRIMARY)
              .on("click", opts.onSaveProfile())
              .children(st.saving ? "Saving…" : "Save Profile")
          ),
          st.error
            ? h.div
                .class("p-2.5 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300")
                .children(st.error)
            : h.span.class("hidden").children(""),
          st.savedNotice
            ? h.div
                .class("p-2.5 text-xs font-mono bg-[#16a34a]/10 border border-[#16a34a]/30 text-[#15803d] dark:text-[#84ff4e]")
                .children(st.savedNotice)
            : h.span.class("hidden").children("")
        )
      : h.span.class("hidden").children(""),
    h.div.class("text-xs font-semibold").children(`Public Boxes · ${profile.boxes.length}`),
    profile.boxes.length > 0
      ? h.div.class("grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3").children(...profile.boxes.map(boxCard))
      : empty("No public boxes yet.")
  );
}
