import { loginHref } from "./app/login-link";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { sporeFace } from "./spore-face";
import { siteFooter } from "./footer";

export interface AuthUser {
  readonly sub: string;
  readonly email: string;
  readonly name: string;
  readonly handle?: string;
  readonly role: "admin" | "user";
  readonly isAdmin: boolean;
  readonly provider: string;
  readonly scopes?: ReadonlyArray<string>;
}

export interface AuthState {
  readonly loaded: boolean;
  readonly authenticated: boolean;
  readonly user: AuthUser | null;
  readonly loginUrl: string;
  readonly oauthConfigured: boolean;
  readonly localDevAllowed: boolean;
}

export const INITIAL_AUTH_STATE: AuthState = {
  loaded: false,
  authenticated: false,
  user: null,
  loginUrl: "/auth/login",
  oauthConfigured: false,
  localDevAllowed: false,
};

export interface SavedBox {
  readonly ownerHandle?: string | null;
  readonly id?: string;
  readonly name: string;
  readonly doName?: string;
  readonly image: "blank" | "dev" | "data" | "mcp" | "multiplayer";
  readonly visibility?: "private" | "public";
  readonly branchCount?: number;
  readonly isLab?: boolean;
  readonly canManage?: boolean;
  readonly accessRole?: string;
  readonly ownerEmail?: string;
  readonly sharedWith?: ReadonlyArray<string>;
  readonly createdAt: string;
}

export const animatedSporeMark = <M>(h: Html.H<M>, size = 22, id = "nav-mark") =>
  sporeFace(h, { id, size, alwaysAwake: true, reach: 520 });

export const themeIconButton = <M>(h: Html.H<M>, onToggle: M) =>
  h.button
    .attr("type", "button")
    .id("btn-theme")
    .attr("aria-label", "Toggle color theme")
    .attr("title", "Toggle light / dark")
    .class(
      "inline-flex items-center justify-center w-8 h-8 rounded-md text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:bg-[var(--sp-hover)] transition-colors cursor-pointer"
    )
    .on("click", onToggle)
    .children(
      h.svg
        .attrs({
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          "stroke-width": "1.75",
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
          class: "w-4 h-4 hidden dark:block",
          "aria-hidden": "true",
        })
        .children(
          h.circle.attrs({ cx: "12", cy: "12", r: "4" }),
          h.path.attrs({
            d: "M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41",
          })
        ),
      h.svg
        .attrs({
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          "stroke-width": "1.75",
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
          class: "w-4 h-4 block dark:hidden",
          "aria-hidden": "true",
        })
        .children(h.path.attrs({ d: "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" }))
    );

export interface TopBarProps<M> {
  readonly activeBox: string | null;
  readonly statusMeta?: string | null;
  readonly loginReturn?: string;
  readonly auth: AuthState;
  readonly boxes: ReadonlyArray<SavedBox>;
  readonly switcherOpen: boolean;
  readonly switcherQuery: string;
  readonly activeNav: "home" | "box" | "new" | "labs" | "docs" | "explore" | "profile" | "account" | "cell" | "offline" | "demo";
  readonly onHome: () => M;
  readonly onToggleSwitcher: () => M;
  readonly onCloseSwitcher: () => M;
  readonly onSwitcherQuery: (q: string) => M;
  readonly onSelectBox: (name: string, owner?: string | null) => M;
  readonly onNewBox: () => M;
  readonly onLogout: () => M;
  readonly onDocs: () => M;
  readonly onDemo?: () => M;
  readonly onExplore?: () => M;
  readonly onLabs?: () => M;
  readonly onCell?: () => M;
  readonly onProfile?: (handle: string) => M;
  readonly onAccount?: () => M;
  readonly onToggleTheme: () => M;
  readonly fullBleed?: boolean;
}

export const sharedTopBar = <M>(h: Html.H<M>, p: TopBarProps<M>) => {
  const q = p.switcherQuery.trim().toLowerCase();
  const filtered = q ? p.boxes.filter((b) => `${b.name} ${b.image}`.toLowerCase().includes(q)) : p.boxes;

  return h.header
    .class(
      "sticky top-0 z-30 shrink-0 sp-topbar-safe border-b border-[var(--sp-hairline)] bg-[var(--sp-canvas)]/95 backdrop-blur-md"
    )
    .children(
      h.div
        .class(
          p.fullBleed
            ? "w-full h-14 px-4 sm:px-6 flex items-center justify-between gap-3"
            : "sp-shell h-14 flex items-center justify-between gap-3"
        )
        .children(
          h.div
            .class("flex items-center gap-2 sm:gap-3 min-w-0 relative z-40")
        .children(
          p.switcherOpen
            ? h.div
                .class("fixed inset-0 z-30")
                .on("click", p.onCloseSwitcher())
                .children("")
            : h.span.class("hidden").children(""),
          h.a
            .attr("href", "/")
            .class("relative z-40 inline-flex items-center min-h-7 py-1 gap-2 text-[15px] font-semibold tracking-tight no-underline text-[var(--sp-text)] shrink-0")
            .on(
              "click",
              (ev) => {
                if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                return p.onHome();
              },
              { preventDefault: true }
            )
            .children(
              animatedSporeMark(h, 22, "topbar-mark"),
              h.span
                .class(p.auth.authenticated && p.activeBox ? "hidden sm:inline" : "inline")
                .children("Spore")
            ),
          p.auth.authenticated || p.activeBox
            ? h.span.class("text-[var(--sp-control)] shrink-0").children("/")
            : h.span.class("hidden").children(""),
          p.auth.authenticated || p.activeBox
            ? h.button
                .attr("type", "button")
                .id("btn-box-switcher")
                .class(
                  "sp-btn sp-btn-secondary sp-btn-sm max-w-[132px] sm:max-w-[220px] min-w-0 font-mono text-xs"
                )
                .on("click", p.onToggleSwitcher())
                .children(
                  h.span
                    .class("truncate")
                    .children(
                      p.activeBox || `Spores (${p.boxes.length})`
                    ),
                  h.span.class("text-[var(--sp-text-muted)] shrink-0").children("▾")
                )
            : h.span.class("hidden").children(""),
          p.activeBox
            ? h.span
                .class("hidden md:inline-flex items-center gap-2 text-xs text-[var(--sp-text-subtle)] pl-1 shrink-0")
                .children(
                  h.span.class("w-1.5 h-1.5 rounded-full bg-[var(--sp-accent-dot)]").children(""),
                  h.span.children("Running"),
                  p.statusMeta
                    ? h.span.class("text-[var(--sp-control)]").children("·")
                    : h.span.children(""),
                  p.statusMeta ? h.span.class("font-mono text-[11.5px] tabular-nums text-[var(--sp-text-muted)]").children(p.statusMeta) : h.span.children("")
                )
            : h.span.children(""),

          p.switcherOpen
            ? h.div
                .id("box-switcher-menu")
                .class(
                  "fixed sm:absolute left-4 sm:left-16 sp-dropdown-safe z-50 w-[min(20rem,calc(100vw-32px))] rounded-xl border border-[var(--sp-control)] bg-[var(--sp-base)] shadow-xl flex flex-col overflow-hidden"
                )
                .children(
                  ...(p.auth.authenticated
                    ? [
                        h.div
                          .class("p-3 border-b border-[var(--sp-hairline)]")
                          .children(
                            h.input
                              .attrs({ "aria-label": "input box switcher filter", 
                                type: "search",
                                id: "input-box-switcher-filter",
                                placeholder: `Search ${p.boxes.length} box${p.boxes.length === 1 ? "" : "es"}…`,
                                value: p.switcherQuery,
                              })
                              .class("sp-input sp-input-sm w-full")
                              .on("input", (ev) => p.onSwitcherQuery(ev.value))
                          ),
                        h.div
                          .class("max-h-64 overflow-y-auto py-1.5")
                          .children(
                            filtered.length === 0
                              ? h.div
                                  .class("px-4 py-6 text-xs text-[var(--sp-text-muted)] text-center")
                                  .children(p.boxes.length === 0 ? "No boxes yet." : "No matching boxes.")
                              : h.div
                                  .class("flex flex-col")
                                  .children(
                                    ...filtered.map((b) => {
                                      const isCurrent = b.name === p.activeBox;
                                      const vis = b.visibility === "public" ? "public" : "private";
                                      return h.button
                                        .key(b.id || b.name)
                                        .attr("type", "button")
                                        .attr("data-switch-box", b.name)
                                        .class(
                                          isCurrent
                                            ? "w-full text-left px-3.5 py-2.5 text-xs font-medium text-[var(--sp-text)] bg-[var(--sp-subtle)] flex items-center justify-between gap-2 cursor-pointer"
                                            : "w-full text-left px-3.5 py-2.5 text-xs font-medium text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:bg-[var(--sp-hover)] flex items-center justify-between gap-2 cursor-pointer"
                                        )
                                        .on("click", p.onSelectBox(b.name,b.ownerHandle))
                                        .children(
                                          h.div
                                            .class("flex items-center gap-2.5 min-w-0")
                                            .children(
                                              h.span
                                                .class(
                                                  isCurrent
                                                    ? "w-1.5 h-1.5 rounded-full bg-[var(--sp-accent-dot)] shrink-0"
                                                    : "w-1.5 h-1.5 rounded-full bg-[var(--sp-control)] shrink-0"
                                                )
                                                .children(""),
                                              h.span.class("truncate font-mono").children(b.ownerHandle ? `${b.ownerHandle}/${b.name}` : b.name)
                                            ),
                                          h.div.class("flex items-center gap-1.5 shrink-0").children(
                                            Number(b.branchCount || 0) > 0
                                              ? h.span
                                                  .class("sp-badge sp-badge-live text-[10.5px] h-5 px-1.5 font-mono")
                                                  .children(`${b.branchCount} br`)
                                              : h.span.class("hidden").children(""),
                                            h.span
                                              .class(vis === "public" ? "sp-badge sp-badge-live text-[11px] h-5 px-2" : "sp-badge text-[11px] h-5 px-2")
                                              .children(vis)
                                          )
                                        );
                                    })
                                  )
                          ),
                        h.div
                          .class("border-t border-[var(--sp-hairline)] p-2.5 flex items-center justify-between gap-2 bg-[var(--sp-subtle)]")
                          .children(
                            h.button
                              .attr("type", "button")
                              .id("btn-menu-create-box")
                              .class("sp-btn sp-btn-primary sp-btn-xs")
                              .on("click", p.onNewBox())
                              .children("+ New spore"),
                            h.button
                              .attr("type", "button")
                              .id("btn-auth-signout")
                              .class("sp-btn sp-btn-ghost sp-btn-xs hover:text-[var(--sp-danger)]")
                              .on("click", p.onLogout())
                              .children("Sign out")
                          ),
                        h.div
                          .class("px-3.5 py-2 border-t border-[var(--sp-hairline)] text-[11px] text-[var(--sp-text-muted)] flex items-center justify-between gap-2")
                          .children(
                            p.onProfile && p.auth.user?.email
                              ? h.button
                                  .attr("type", "button")
                                  .class("truncate hover:text-[var(--sp-text)] cursor-pointer text-left")
                                  .on(
                                    "click",
                                    p.onProfile(
                                      p.auth.user.handle ||
                                        p.auth.user.email.split("@")[0].toLowerCase().replaceAll(/[^a-z0-9-]+/g, "-")
                                    )
                                  )
                                  .children(p.auth.user.email)
                              : h.span.class("truncate").children(p.auth.user?.email || "Signed in"),
                            p.onAccount
                              ? h.button
                                  .attr("type", "button")
                                  .class("shrink-0 font-mono hover:text-[var(--sp-text)] cursor-pointer")
                                  .on("click", p.onAccount())
                                  .children("Account")
                              : h.span.class("shrink-0 font-mono").children(p.auth.user?.isAdmin ? "admin" : "private")
                          ),
                      ]
                    : [
                        h.div
                          .class("p-5 flex flex-col gap-3")
                          .children(
                            h.div
                              .class("text-sm font-semibold text-[var(--sp-text)]")
                              .children("Sign in with Cloudflare"),
                            h.p
                              .class("text-xs text-[var(--sp-text-subtle)] leading-relaxed m-0")
                              .children("Save private Linux boxes to your account and toggle public sharing whenever you want."),
                            h.a
                              .attr("href", loginHref(p.auth.loginUrl, "", typeof location === "undefined" ? { pathname: p.loginReturn || "/", search: "", hash: "" } : location))
                              .id("btn-dropdown-cf-oauth")
                              .class("sp-btn sp-btn-primary w-full no-underline")
                              .children("Continue with Cloudflare →"),
                            h.div
                              .class("text-[11px] text-[var(--sp-text-muted)] pt-2 border-t border-[var(--sp-hairline)]")
                              .children("Private by default · Public Labs stay open")
                          ),
                      ])
                )
            : h.span.children("")
        ),
      h.div
        .class("flex items-center gap-2 sm:gap-4 shrink-0 z-40")
        .children(
          p.onExplore
            ? h.a
                .attr("href", "/explore")
                .class(
                  p.activeNav === "explore" || p.activeNav === "labs"
                    ? "inline-flex items-center min-h-7 py-1 text-[13.5px] font-medium text-[var(--sp-text)] no-underline"
                    : "inline-flex items-center min-h-7 py-1 text-[13.5px] font-medium text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] no-underline transition-colors"
                )
                .on(
                  "click",
                  (ev) => {
                    if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                    return p.onExplore!();
                  },
                  { preventDefault: true }
                )
                .children("Explore")
            : h.span.class("hidden").children(""),
          !p.auth.authenticated && p.onDemo
            ? h.a
                .attr("href", "/demo")
                .class(
                  p.activeNav === "demo"
                    ? "inline-flex items-center min-h-7 py-1 text-[13.5px] font-medium text-[var(--sp-text)] no-underline"
                    : "inline-flex items-center min-h-7 py-1 text-[13.5px] font-medium text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] no-underline transition-colors"
                )
                .on(
                  "click",
                  (ev) => {
                    if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                    return p.onDemo!();
                  },
                  { preventDefault: true }
                )
                .children("Demo")
            : h.span.class("hidden").children(""),
          h.a
            .attr("href", "/docs")
            .class(
              p.activeNav === "docs"
                ? "inline-flex items-center min-h-7 py-1 text-[13.5px] font-medium text-[var(--sp-text)] no-underline"
                : "inline-flex items-center min-h-7 py-1 text-[13.5px] font-medium text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] no-underline transition-colors"
            )
            .on(
              "click",
              (ev) => {
                if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                return p.onDocs();
              },
              { preventDefault: true }
            )
            .children("Docs"),
          p.auth.authenticated && p.onAccount
            ? h.a
                .attr("href", "/account")
                .class(
                  p.activeNav === "account"
                    ? "hidden md:inline-flex items-center min-h-7 py-1 text-[13.5px] font-medium text-[var(--sp-text)] no-underline"
                    : "hidden md:inline-flex items-center min-h-7 py-1 text-[13.5px] font-medium text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] no-underline transition-colors"
                )
                .on(
                  "click",
                  (ev) => {
                    if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                    return p.onAccount!();
                  },
                  { preventDefault: true }
                )
                .children("Account")
            : h.span.class("hidden").children(""),
          p.auth.authenticated && p.onProfile && p.auth.user?.email
            ? (() => {
                const handle =
                  p.auth.user.handle ||
                  p.auth.user.email.split("@")[0].toLowerCase().replaceAll(/[^a-z0-9-]+/g, "-");
                return h.a
                  .attr("href", `/${encodeURIComponent(handle)}`)
                  .class(
                    p.activeNav === "profile"
                      ? "hidden md:inline-flex items-center text-xs font-mono font-medium text-[var(--sp-text)] no-underline"
                      : "hidden md:inline-flex items-center text-xs font-mono font-medium text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] no-underline transition-colors"
                  )
                  .on(
                    "click",
                    (ev) => {
                      if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                      return p.onProfile!(handle);
                    },
                    { preventDefault: true }
                  )
                  .children(`@${handle}`);
              })()
            : h.span.class("hidden").children(""),
          p.auth.authenticated
            ? h.button
                .attr("type", "button")
                .id("btn-header-new-box")
                .attr("aria-label", "New spore")
                .attr("title", "New spore")
                .class(
                  p.activeNav === "new"
                    ? "inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[var(--sp-ink-bg)] text-[var(--sp-ink-fg)] border border-[var(--sp-ink-bg)] cursor-pointer shrink-0 transition-opacity hover:opacity-90"
                    : "inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[var(--sp-base)] text-[var(--sp-text)] border border-[var(--sp-control)] hover:border-[var(--sp-control-hover)] hover:bg-[var(--sp-hover)] cursor-pointer shrink-0 transition-colors"
                )
                .on("click", p.onNewBox())
                .children(
                  h.svg
                    .attrs({
                      viewBox: "0 0 16 16",
                      fill: "none",
                      stroke: "currentColor",
                      "stroke-width": "1.85",
                      "stroke-linecap": "round",
                      class: "w-4 h-4 shrink-0",
                      "aria-hidden": "true",
                    })
                    .children(h.path.attrs({ d: "M8 3.25v9.5M3.25 8h9.5" }))
                )
            : h.a
                .attr("href", loginHref(p.auth.loginUrl, "", typeof location === "undefined" ? { pathname: p.loginReturn || "/", search: "", hash: "" } : location))
                .id("btn-header-signin")
                .class("sp-btn sp-btn-primary sp-btn-sm no-underline")
                .children("Sign in")
        )
      )
    );
};

export interface AppShellOptions<M> {
  readonly nav: TopBarProps<M>;
  readonly mainClass?: string;
  readonly showFooter?: boolean;
}

export const appShell = <M, const C extends ReadonlyArray<View.Input<M, unknown>>>(
  h: Html.H<M>,
  opts: AppShellOptions<M>,
  ...content: C
) =>
  h.div
    .class("min-h-screen flex flex-col bg-[var(--sp-canvas)] text-[var(--sp-text)]")
    .children(
      sharedTopBar(h, opts.nav),
      h.main
        .class(opts.mainClass ?? "flex-1 sp-shell py-8 sm:py-10 lg:py-12")
        .children(...content),
      opts.showFooter
        ? h.div.class("sp-shell").children(siteFooter(h))
        : h.span.class("hidden").children("")
    );
