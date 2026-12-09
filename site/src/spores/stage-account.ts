import type * as Html from "effect/ui/html/Html";
import type { AuthState } from "../chrome";
import { AvatarUploadMount } from "./avatar-upload";
import { externalIcon, globeIcon, lockIcon, shieldCheckIcon } from "./icons";
import type { ProfilePageState } from "./stage-profile";

export function renderAccountView<M>(
  h: Html.H<M>,
  opts: {
    readonly auth: AuthState;
    readonly theme: "light" | "dark";
    readonly profile: ProfilePageState;
    readonly onToggleTheme: () => M;
    readonly onFieldChange: (field: string, value: string) => M;
    readonly onSaveProfile: () => M;
    readonly onOpenPublicProfile: (handle: string) => M;
    readonly onOpenDocs: () => M;
    readonly onSignOut: () => M;
  }
) {
  const { auth, theme, profile } = opts;
  const handle = profile.profile?.handle || auth.user?.handle || auth.user?.email?.split("@")[0] || "dev";
  const avatarUrl = profile.profile?.avatarUrl || "";
  const accountInitials = (profile.editDisplayName || handle).trim().slice(0, 2).toUpperCase();

  const appearanceSection = h.section.class("sp-surface p-5 sm:p-6 flex items-center justify-between gap-4").children(
    h.div.class("flex flex-col gap-0.5").children(
      h.h2.class("m-0 text-sm font-semibold text-[var(--sp-text)]").children("Appearance"),
      h.p.class("m-0 text-xs text-[var(--sp-text-subtle)]").children("Choose light or dark mode for Spore.")
    ),
    h.div.class("sp-seg").attr("role", "group").attr("aria-label", "Color theme").children(
      h.button
        .attr("type", "button")
        .id("btn-theme-light")
        .attr("aria-pressed", theme === "light" ? "true" : "false")
        .on("click", () => (theme === "dark" ? opts.onToggleTheme() : undefined))
        .children("Light"),
      h.button
        .attr("type", "button")
        .id("btn-theme-dark")
        .attr("aria-pressed", theme === "dark" ? "true" : "false")
        .on("click", () => (theme === "light" ? opts.onToggleTheme() : undefined))
        .children("Dark")
    )
  );

  if (!auth.authenticated) {
    return h.div.class("max-w-xl mx-auto py-12 flex flex-col gap-5").children(
      h.div.class("sp-surface p-6 flex flex-col gap-3").children(
        h.h1.class("m-0 text-xl font-semibold tracking-tight text-[var(--sp-text)]").children("Account"),
        h.p.class("m-0 text-sm text-[var(--sp-text-subtle)] leading-relaxed").children(
          "Sign in to manage your public profile, personal spores, and self-hosted private Cloudflare Cell."
        ),
        h.div.class("pt-1").children(
          h.a
            .attr("href", "/auth/login?next=/account")
            .class("sp-btn sp-btn-primary sp-btn-sm no-underline")
            .children("Sign in")
        )
      ),
      appearanceSection
    );
  }

  return h.div.class("flex flex-col gap-6 sm:gap-8 max-w-3xl").children(
    h.div.class("sp-page-header").children(
      h.div.class("sp-page-header-top").children(
        h.div.class("flex flex-col gap-1.5 min-w-0").children(
          h.h1.class("m-0 text-xl sm:text-2xl font-semibold tracking-tight text-[var(--sp-text)]").children("Account"),
          h.p.class("m-0 text-sm text-[var(--sp-text-subtle)]").children(
            "Manage your profile identity, access controls, and self-hosted private cell."
          )
        ),
        h.a
          .attr("href", `/${encodeURIComponent(handle)}`)
          .class("sp-btn sp-btn-secondary sp-btn-sm font-mono no-underline shrink-0")
          .on(
            "click",
            (ev) => {
              if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
              return opts.onOpenPublicProfile(handle);
            },
            { preventDefault: true }
          )
          .children(`/${handle}`, externalIcon(h, "w-3 h-3"))
      )
    ),

    h.section.class("sp-surface p-5 sm:p-6 flex flex-col gap-4").children(
      h.div.class("flex items-center justify-between gap-3").children(
        h.div.class("flex flex-col gap-0.5").children(
          h.h2.class("m-0 text-sm font-semibold text-[var(--sp-text)]").children("Public profile"),
          h.p.class("m-0 text-xs text-[var(--sp-text-subtle)]").children(
            `Shown at /${handle}. Your email address is never exposed publicly.`
          )
        )
      ),

      profile.savedNotice
        ? h.div.class("px-3 py-2 rounded-lg text-xs border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] text-[var(--sp-accent)]").children(profile.savedNotice)
        : h.span.class("hidden").children(""),
      profile.error
        ? h.div.class("px-3 py-2 rounded-lg text-xs border border-[var(--sp-danger-border)] bg-[var(--sp-danger-tint)] text-[var(--sp-danger)]").children(profile.error)
        : h.span.class("hidden").children(""),

      h.div
        .id("account-avatar-uploader")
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
                .children(accountInitials)
            ),
          h.div.class("flex-1 min-w-0 flex flex-col gap-1.5").children(
            h.div.class("flex flex-wrap items-center gap-2").children(
              h.input
                .attr("data-avatar-file", "true")
                .attr("type", "file")
                .attr("accept", "image/png,image/jpeg,image/webp,image/gif")
                .attr("aria-label", "Choose profile photo")
                .class("hidden"),
              h.button
                .attr("type", "button")
                .attr("data-avatar-trigger", "true")
                .class("sp-btn sp-btn-secondary sp-btn-xs")
                .children("Upload photo"),
              h.button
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
        ),

      h.form
        .id("account-profile-form")
        .class("grid grid-cols-1 sm:grid-cols-2 gap-3.5")
        .on("submit", () => opts.onSaveProfile(), { preventDefault: true })
        .children(
          h.label.class("flex flex-col gap-1 text-xs font-medium text-[var(--sp-text-subtle)]").children(
            "Display name",
            h.input
              .attr("type", "text")
              .prop("value", profile.editDisplayName)
              .on("input", (ev) => opts.onFieldChange("displayName", ev.value))
              .class("sp-input text-sm")
          ),
          h.label.class("flex flex-col gap-1 text-xs font-medium text-[var(--sp-text-subtle)]").children(
            "Public handle",
            h.input
              .attr("type", "text")
              .prop("value", profile.editHandle)
              .on("input", (ev) => opts.onFieldChange("handle", ev.value))
              .class("sp-input font-mono text-sm")
          ),
          h.label.class("sm:col-span-2 flex flex-col gap-1 text-xs font-medium text-[var(--sp-text-subtle)]").children(
            "Bio",
            h.textarea
              .attr("rows", "2")
              .prop("value", profile.editBio)
              .on("input", (ev) => opts.onFieldChange("bio", ev.value))
              .class("sp-input text-sm resize-y")
          ),
          h.label.class("flex flex-col gap-1 text-xs font-medium text-[var(--sp-text-subtle)]").children(
            "Company",
            h.input
              .attr("type", "text")
              .prop("value", profile.editCompany)
              .on("input", (ev) => opts.onFieldChange("company", ev.value))
              .class("sp-input text-sm")
          ),
          h.label.class("flex flex-col gap-1 text-xs font-medium text-[var(--sp-text-subtle)]").children(
            "Location",
            h.input
              .attr("type", "text")
              .prop("value", profile.editLocation)
              .on("input", (ev) => opts.onFieldChange("location", ev.value))
              .class("sp-input text-sm")
          ),
          h.label.class("flex flex-col gap-1 text-xs font-medium text-[var(--sp-text-subtle)]").children(
            "Website",
            h.input
              .attr("type", "url")
              .prop("value", profile.editWebsite)
              .on("input", (ev) => opts.onFieldChange("website", ev.value))
              .class("sp-input text-sm")
          ),
          h.label.class("flex flex-col gap-1 text-xs font-medium text-[var(--sp-text-subtle)]").children(
            "GitHub username",
            h.input
              .attr("type", "text")
              .prop("value", profile.editGithub)
              .on("input", (ev) => opts.onFieldChange("github", ev.value))
              .class("sp-input font-mono text-sm")
          ),
          h.label.class("flex flex-col gap-1 text-xs font-medium text-[var(--sp-text-subtle)]").children(
            "X / Twitter handle",
            h.input
              .attr("type", "text")
              .prop("value", profile.editXHandle)
              .on("input", (ev) => opts.onFieldChange("xHandle", ev.value))
              .class("sp-input font-mono text-sm")
          ),
          h.div.class("sm:col-span-2 flex items-center justify-end gap-2 pt-1").children(
            h.button
              .attr("type", "submit")
              .id("btn-account-save-profile")
              .attr("disabled", profile.saving ? "true" : undefined)
              .class("sp-btn sp-btn-primary sp-btn-sm")
              .children(profile.saving ? "Saving…" : "Save profile")
          )
        )
    ),

    appearanceSection,

    h.section.class("sp-surface p-5 sm:p-6 flex flex-col gap-3").children(
      h.div.class("flex items-center justify-between gap-3 flex-wrap").children(
        h.div.class("flex items-center gap-2").children(
          shieldCheckIcon(h, "w-4 h-4 text-[var(--sp-accent)]"),
          h.h2.class("m-0 text-sm font-semibold text-[var(--sp-text)]").children("Session & access")
        ),
        h.button
          .attr("type", "button")
          .class("sp-btn sp-btn-secondary sp-btn-xs")
          .on("click", opts.onSignOut())
          .children("Sign out")
      ),
      h.div.class("text-xs font-mono text-[var(--sp-text-subtle)] flex flex-wrap gap-4").children(
        h.span.children(`Email: ${auth.user?.email || "—"}`),
        h.span.children(`Role: ${auth.user?.role || "member"}`),
        h.span.children(`Private spores: private by default unless made public`)
      )
    ),

    h.section.class("sp-surface p-5 sm:p-6 flex flex-col gap-3").children(
      h.div.class("flex items-center justify-between gap-3 flex-wrap").children(
        h.div.class("flex items-center gap-2").children(
          lockIcon(h, "w-4 h-4 text-[var(--sp-accent)]"),
          h.h2.class("m-0 text-sm font-semibold text-[var(--sp-text)]").children("Own your own private GitHub (Cloudflare Cell)")
        ),
        h.button
          .attr("type", "button")
          .class("sp-btn sp-btn-secondary sp-btn-xs")
          .on("click", opts.onOpenDocs())
          .children(globeIcon(h, "w-3 h-3"), "Setup guide")
      ),
      h.p.class("m-0 text-xs text-[var(--sp-text-subtle)] leading-relaxed").children(
        "Deploy your own standalone Spore fork on your Cloudflare account with zero central hub dependency. Set SPORE_PRIVATE_MODE=1 with SPORE_ALLOWED_EMAILS or SPORE_ALLOWED_DOMAINS (or Cloudflare Access) for solo or company-wide private Git + Durable Objects."
      ),
      profile.profile?.cellUrl
        ? h.div.class("px-3 py-2 rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-surface)] text-xs font-mono text-[var(--sp-text)]").children(
            `Connected cell: ${profile.profile.cellUrl}`
          )
        : h.span.class("hidden").children("")
    )
  );
}
