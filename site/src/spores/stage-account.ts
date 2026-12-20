import type * as Html from "effect/ui/html/Html";
import type { AuthState } from "../chrome";
import { AvatarUploadMount } from "./avatar-upload";
import { externalIcon, globeIcon, lockIcon, shieldCheckIcon } from "./icons";
import type { ProfilePageState } from "./stage-profile";

export interface AccountDeleteCounts {
  readonly profiles: number;
  readonly boxes: number;
  readonly branches: number;
  readonly repos: number;
  readonly sharedWithRefs: number;
  readonly starsByUser: number;
  readonly starsOnOwnedBoxes: number;
  readonly forksByActor: number;
  readonly forksOnOwnedBoxes: number;
  readonly cells: number;
  readonly pushSubscriptions: number;
  readonly crewAgents: number;
  readonly crewGrants: number;
  readonly crewVerdicts: number;
  readonly crewAuditEntries: number;
}

export interface AccountDeleteReceipt {
  readonly verifiedClean: boolean;
  readonly verifiedAt: string;
  readonly handle: string;
  readonly deleted: Record<string, number>;
  readonly remaining: Record<string, number>;
}

export interface AccountDeleteState {
  readonly open: boolean;
  readonly loadingPreview: boolean;
  readonly deleting: boolean;
  readonly handle: string;
  readonly email: string;
  readonly requiredPhrase: string;
  readonly challengeToken: string;
  readonly counts: AccountDeleteCounts | null;
  readonly boxNames: ReadonlyArray<string>;
  readonly acknowledged: boolean;
  readonly typedPhrase: string;
  readonly error: string | null;
  readonly receipt: AccountDeleteReceipt | null;
}

export const INITIAL_ACCOUNT_DELETE_STATE: AccountDeleteState = {
  open: false,
  loadingPreview: false,
  deleting: false,
  handle: "",
  email: "",
  requiredPhrase: "",
  challengeToken: "",
  counts: null,
  boxNames: [],
  acknowledged: false,
  typedPhrase: "",
  error: null,
  receipt: null,
};

export function renderAccountView<M>(
  h: Html.H<M>,
  opts: {
    readonly auth: AuthState;
    readonly theme: "light" | "dark";
    readonly profile: ProfilePageState;
    readonly accountDelete: AccountDeleteState;
    readonly onToggleTheme: () => M;
    readonly onFieldChange: (field: string, value: string) => M;
    readonly onSaveProfile: () => M;
    readonly onOpenPublicProfile: (handle: string) => M;
    readonly onOpenDocs: () => M;
    readonly onSignOut: () => M;
    readonly onOpenDeletePreview: () => M;
    readonly onCloseDeleteModal: () => M;
    readonly onToggleDeleteAck: (checked: boolean) => M;
    readonly onDeletePhraseChange: (value: string) => M;
    readonly onConfirmDeleteAll: () => M;
  }
) {
  const { auth, theme, profile, accountDelete } = opts;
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
        .on("click", () => {
          const isDark = typeof document !== "undefined" ? document.documentElement.classList.contains("dark") : theme === "dark";
          return isDark ? opts.onToggleTheme() : undefined;
        })
        .children("Light"),
      h.button
        .attr("type", "button")
        .id("btn-theme-dark")
        .attr("aria-pressed", theme === "dark" ? "true" : "false")
        .on("click", () => {
          const isDark = typeof document !== "undefined" ? document.documentElement.classList.contains("dark") : theme === "dark";
          return isDark ? undefined : opts.onToggleTheme();
        })
        .children("Dark")
    )
  );

  if (!auth.authenticated) {
    if (accountDelete.receipt) {
      const receipt = accountDelete.receipt;
      const remainingEntries = Object.entries(receipt.remaining || {});
      return h.div.class("max-w-xl mx-auto py-12 flex flex-col gap-5").children(
        h.section
          .id("account-delete-receipt")
          .class("sp-surface p-6 flex flex-col gap-4 border border-[var(--sp-accent-border)]")
          .children(
            h.div.class("flex items-center justify-between gap-3 flex-wrap").children(
              h.h1.class("m-0 text-xl font-semibold tracking-tight text-[var(--sp-text)]").children(
                receipt.verifiedClean ? "Account deleted and verified clean" : "Account deletion completed with warnings"
              ),
              h.span
                .class(
                  receipt.verifiedClean
                    ? "px-2 py-0.5 rounded text-xs font-mono border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] text-[var(--sp-accent)]"
                    : "px-2 py-0.5 rounded text-xs font-mono border border-[var(--sp-danger-border)] bg-[var(--sp-danger-tint)] text-[var(--sp-danger)]"
                )
                .children(receipt.verifiedClean ? "VERIFIED CLEAN (0 RESIDUAL)" : "CHECK RESIDUALS")
            ),
            h.p.class("m-0 text-sm text-[var(--sp-text-subtle)] leading-relaxed").children(
              `Every store for /${receipt.handle} was wiped, all sessions and crew passports were revoked, and post-delete read-back checks completed at ${receipt.verifiedAt}.`
            ),
            h.div.class("grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-mono").children(
              ...remainingEntries.map(([key, val]) =>
                h.div.class("px-2.5 py-2 rounded border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-2").children(
                  h.span.class("text-[var(--sp-text-subtle)] truncate").children(key),
                  h.span.class(val === 0 ? "text-[var(--sp-accent)] font-semibold" : "text-[var(--sp-danger)] font-semibold").children(String(val))
                )
              )
            ),
            h.div.class("pt-1").children(
              h.a
                .attr("href", "/")
                .class("sp-btn sp-btn-primary sp-btn-sm no-underline")
                .children("Return to Spore")
            )
          ),
        appearanceSection
      );
    }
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
    ),

    h.section
      .id("account-danger-zone")
      .class("sp-surface p-5 sm:p-6 flex flex-col gap-4 border border-[var(--sp-danger-border)]")
      .children(
        h.div.class("flex items-start justify-between gap-3 flex-wrap").children(
          h.div.class("flex flex-col gap-1").children(
            h.h2.class("m-0 text-sm font-semibold text-[var(--sp-danger)]").children("Danger zone — Delete ALL?"),
            h.p.class("m-0 text-xs text-[var(--sp-text-subtle)] leading-relaxed").children(
              "Permanently delete your profile, all spores and branches, Durable Object storage, Git repositories, R2 artifacts and avatar, crew passports, push subscriptions, cell records, stars, and collaborator invites. Active sessions are revoked immediately and every store is read back to verify zero remaining data."
            )
          ),
          !accountDelete.open
            ? h.button
                .attr("type", "button")
                .id("btn-account-delete-open")
                .attr("disabled", accountDelete.loadingPreview ? "true" : undefined)
                .class("sp-btn sp-btn-sm min-h-[36px] border border-[var(--sp-danger-border)] bg-[var(--sp-danger-tint)] text-[var(--sp-danger)] font-semibold shrink-0")
                .on("click", () => opts.onOpenDeletePreview())
                .children(accountDelete.loadingPreview ? "Scanning data…" : "Delete ALL…")
            : h.button
                .attr("type", "button")
                .id("btn-account-delete-cancel")
                .class("sp-btn sp-btn-secondary sp-btn-sm min-h-[36px] shrink-0")
                .on("click", () => opts.onCloseDeleteModal())
                .children("Cancel")
        ),

        accountDelete.error
          ? h.div.class("px-3 py-2 rounded-lg text-xs border border-[var(--sp-danger-border)] bg-[var(--sp-danger-tint)] text-[var(--sp-danger)]").children(accountDelete.error)
          : h.span.class("hidden").children(""),

        accountDelete.open
          ? (() => {
              const phrase = accountDelete.requiredPhrase || `DELETE ALL ${handle}`;
              const counts = accountDelete.counts;
              const phraseMatches = accountDelete.typedPhrase.trim() === phrase;
              const canSubmit =
                !accountDelete.loadingPreview &&
                !accountDelete.deleting &&
                accountDelete.acknowledged &&
                phraseMatches &&
                Boolean(accountDelete.challengeToken);
              const summaryItems: ReadonlyArray<readonly [string, number]> = counts
                ? [
                    ["Spores / repos", counts.repos],
                    ["Branches", counts.branches],
                    ["Crew passports", counts.crewAgents],
                    ["Push subscriptions", counts.pushSubscriptions],
                    ["Private cells", counts.cells],
                    ["Stars & invites", counts.starsByUser + counts.sharedWithRefs],
                  ]
                : [];
              return h.div
                .id("account-delete-panel")
                .class("flex flex-col gap-4 pt-3 border-t border-[var(--sp-danger-border)]")
                .children(
                  accountDelete.loadingPreview
                    ? h.p.class("m-0 text-xs font-mono text-[var(--sp-text-subtle)]").children("Scanning every store for account data…")
                    : h.div.class("flex flex-col gap-2").children(
                        h.div.class("text-xs font-semibold text-[var(--sp-text)]").children("Data that will be permanently erased:"),
                        h.div.class("grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-mono").children(
                          ...summaryItems.map(([label, val]) =>
                            h.div.class("px-2.5 py-2 rounded border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-2").children(
                              h.span.class("text-[var(--sp-text-subtle)]").children(label),
                              h.span.class("text-[var(--sp-text)] font-semibold").children(String(val))
                            )
                          )
                        ),
                        accountDelete.boxNames.length > 0
                          ? h.div.class("text-[11px] font-mono text-[var(--sp-text-muted)] break-all").children(
                              `Boxes: ${accountDelete.boxNames.slice(0, 12).join(", ")}${accountDelete.boxNames.length > 12 ? ` (+${accountDelete.boxNames.length - 12} more)` : ""}`
                            )
                          : h.span.class("hidden").children("")
                      ),

                  h.label.class("flex items-start gap-2.5 text-xs text-[var(--sp-text)] cursor-pointer select-none min-h-[28px]").children(
                    h.input
                      .attr("type", "checkbox")
                      .id("account-delete-ack")
                      .prop("checked", accountDelete.acknowledged)
                      .on("change", () => opts.onToggleDeleteAck(!accountDelete.acknowledged))
                      .class("mt-0.5 w-4 h-4 shrink-0"),
                    h.span.children(
                      "I understand this permanently wipes ALL data above across Registry, Linux Durable Objects, Git repositories, and R2 storage, and immediately revokes all sessions and crew passports."
                    )
                  ),

                  h.label.class("flex flex-col gap-1.5 text-xs font-medium text-[var(--sp-text-subtle)]").children(
                    h.span.children(
                      "Type ",
                      h.code.class("px-1.5 py-0.5 rounded bg-[var(--sp-subtle)] font-mono text-[var(--sp-danger)]").children(phrase),
                      " to enable permanent deletion:"
                    ),
                    h.input
                      .attr("type", "text")
                      .id("account-delete-phrase")
                      .attr("autocomplete", "off")
                      .attr("spellcheck", "false")
                      .attr("placeholder", phrase)
                      .prop("value", accountDelete.typedPhrase)
                      .on("input", (ev) => opts.onDeletePhraseChange(ev.value))
                      .class("sp-input font-mono text-sm")
                  ),

                  h.div.class("flex items-center justify-end gap-2 pt-1").children(
                    h.button
                      .attr("type", "button")
                      .id("btn-account-delete-confirm")
                      .attr("disabled", canSubmit ? undefined : "true")
                      .class(
                        canSubmit
                          ? "sp-btn sp-btn-sm min-h-[36px] border border-[var(--sp-danger)] bg-[var(--sp-danger)] text-white font-semibold"
                          : "sp-btn sp-btn-sm min-h-[36px] border border-[var(--sp-danger-border)] bg-[var(--sp-danger-tint)] text-[var(--sp-danger)] opacity-50 cursor-not-allowed font-semibold"
                      )
                      .on("click", () => (canSubmit ? opts.onConfirmDeleteAll() : undefined))
                      .children(accountDelete.deleting ? "Deleting & verifying…" : "Delete ALL permanently")
                  )
                );
            })()
          : h.span.class("hidden").children("")
      )
  );
}
