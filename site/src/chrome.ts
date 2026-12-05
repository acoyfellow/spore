import type { Html } from "effect/ui/html";
import { sporeFace } from "./spore-face";

export interface AuthUser {
  readonly sub: string;
  readonly email: string;
  readonly name: string;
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
  readonly id?: string;
  readonly name: string;
  readonly doName?: string;
  readonly image: "blank" | "dev" | "data" | "mcp";
  readonly visibility?: "private" | "public";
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
      "inline-flex items-center justify-center w-7 h-7 text-[#4e6154] dark:text-[#8aa391] hover:text-[#0e1711] dark:hover:text-[#ecfdf2] transition-colors cursor-pointer"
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
  readonly auth: AuthState;
  readonly boxes: ReadonlyArray<SavedBox>;
  readonly switcherOpen: boolean;
  readonly switcherQuery: string;
  readonly activeNav: "home" | "box" | "new" | "labs" | "docs" | "explore" | "profile" | "cell" | "offline";
  readonly onHome: () => M;
  readonly onToggleSwitcher: () => M;
  readonly onCloseSwitcher: () => M;
  readonly onSwitcherQuery: (q: string) => M;
  readonly onSelectBox: (name: string) => M;
  readonly onNewBox: () => M;
  readonly onLogout: () => M;
  readonly onDocs: () => M;
  readonly onExplore?: () => M;
  readonly onLabs?: () => M;
  readonly onCell?: () => M;
  readonly onProfile?: (handle: string) => M;
  readonly onToggleTheme: () => M;
}

export const sharedTopBar = <M>(h: Html.H<M>, p: TopBarProps<M>) => {
  const q = p.switcherQuery.trim().toLowerCase();
  const filtered = q ? p.boxes.filter((b) => `${b.name} ${b.image}`.toLowerCase().includes(q)) : p.boxes;

  return h.header
    .class(
      "sticky top-0 z-30 shrink-0 h-12 px-2.5 sm:px-4 border-b border-[#dce3d8] dark:border-[#1e3024] bg-white/95 dark:bg-[#0b120d]/95 backdrop-blur-sm flex items-center justify-between gap-2"
    )
    .children(
      h.div
        .class("flex items-center gap-1.5 sm:gap-2.5 min-w-0 relative z-40")
        .children(
          p.switcherOpen
            ? h.div
                .class("fixed inset-0 z-30")
                .on("click", p.onCloseSwitcher())
                .children("")
            : h.span.class("hidden").children(""),
          h.a
            .attr("href", "/")
            .class("relative z-40 flex items-center gap-1.5 sm:gap-2 text-sm font-semibold no-underline text-[#0e1711] dark:text-[#ecfdf2] shrink-0")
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
                .children("spore")
            ),
          p.auth.authenticated || p.activeBox
            ? h.span.class("text-[#cdd7c9] dark:text-[#1e3024] shrink-0").children("/")
            : h.span.class("hidden").children(""),
          p.auth.authenticated || p.activeBox
            ? h.button
                .attr("type", "button")
                .id("btn-box-switcher")
                .class(
                  "inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 text-xs font-medium border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] dark:hover:border-[#84ff4e] text-[#0e1711] dark:text-[#ecfdf2] cursor-pointer max-w-[120px] sm:max-w-[200px] min-w-0"
                )
                .on("click", p.onToggleSwitcher())
                .children(
                  h.span
                    .class("truncate")
                    .children(
                      p.activeBox || `Boxes (${p.boxes.length})`
                    ),
                  h.span.class("text-[#677b6e] shrink-0").children("▾")
                )
            : h.span.class("hidden").children(""),
          p.activeBox
            ? h.span
                .class("hidden md:inline-flex items-center gap-1.5 text-[11px] text-[#4e6154] dark:text-[#8aa391] pl-1 shrink-0")
                .children(
                  h.span.class("w-2 h-2 rounded-full bg-[#16a34a] dark:bg-[#84ff4e]").children(""),
                  h.span.children("Running"),
                  p.statusMeta
                    ? h.span.class("text-[#cdd7c9] dark:text-[#1e3024]").children("·")
                    : h.span.children(""),
                  p.statusMeta ? h.span.class("tabular-nums").children(p.statusMeta) : h.span.children("")
                )
            : h.span.children(""),

          p.switcherOpen
            ? h.div
                .id("box-switcher-menu")
                .class(
                  "fixed sm:absolute left-3 sm:left-16 top-12 sm:top-9 z-50 w-[min(18rem,calc(100vw-24px))] border border-[#cdd7c9] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] shadow-xl flex flex-col overflow-hidden"
                )
                .children(
                  ...(p.auth.authenticated
                    ? [
                        h.div
                          .class("p-2 border-b border-[#dce3d8] dark:border-[#1e3024]")
                          .children(
                            h.input
                              .attrs({
                                type: "search",
                                id: "input-box-switcher-filter",
                                placeholder: `Search ${p.boxes.length} box${p.boxes.length === 1 ? "" : "es"}…`,
                                value: p.switcherQuery,
                              })
                              .class(
                                "w-full px-2.5 py-1.5 text-xs bg-[#f5f7f3] dark:bg-[#070b08] border border-[#dce3d8] dark:border-[#1e3024] outline-none focus:border-[#16a34a] dark:focus:border-[#84ff4e]"
                              )
                              .on("input", (ev) => p.onSwitcherQuery(ev.value))
                          ),
                        h.div
                          .class("max-h-64 overflow-y-auto py-1")
                          .children(
                            filtered.length === 0
                              ? h.div
                                  .class("px-3 py-4 text-xs text-[#677b6e] dark:text-[#6f8978] text-center")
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
                                            ? "w-full text-left px-3 py-2 text-xs font-semibold text-[#15803d] dark:text-[#84ff4e] bg-[#16a34a]/10 dark:bg-[#84ff4e]/10 flex items-center justify-between gap-2 cursor-pointer"
                                            : "w-full text-left px-3 py-2 text-xs hover:bg-[#f5f7f3] dark:hover:bg-[#132018] flex items-center justify-between gap-2 cursor-pointer"
                                        )
                                        .on("click", p.onSelectBox(b.name))
                                        .children(
                                          h.div
                                            .class("flex items-center gap-2 min-w-0")
                                            .children(
                                              h.span
                                                .class(
                                                  isCurrent
                                                    ? "w-1.5 h-1.5 rounded-full bg-[#16a34a] dark:bg-[#84ff4e] shrink-0"
                                                    : "w-1.5 h-1.5 rounded-full bg-[#9cb0a3] dark:bg-[#34503e] shrink-0"
                                                )
                                                .children(""),
                                              h.span.class("truncate").children(b.name)
                                            ),
                                          h.span
                                            .class(
                                              vis === "public"
                                                ? "text-[10px] px-1.5 py-0.5 border border-[#16a34a]/40 dark:border-[#84ff4e]/40 text-[#15803d] dark:text-[#84ff4e] shrink-0"
                                                : "text-[10px] px-1.5 py-0.5 border border-[#dce3d8] dark:border-[#1e3024] text-[#677b6e] shrink-0"
                                            )
                                            .children(vis)
                                        );
                                    })
                                  )
                          ),
                        h.div
                          .class("border-t border-[#dce3d8] dark:border-[#1e3024] p-1.5 flex items-center justify-between gap-2 bg-[#f5f7f3]/70 dark:bg-[#070b08]/70")
                          .children(
                            h.button
                              .attr("type", "button")
                              .id("btn-menu-create-box")
                              .class(
                                "px-2.5 py-1.5 text-xs font-semibold text-[#15803d] dark:text-[#84ff4e] hover:bg-[#16a34a]/10 cursor-pointer"
                              )
                              .on("click", p.onNewBox())
                              .children("+ Create Box"),
                            h.button
                              .attr("type", "button")
                              .id("btn-auth-signout")
                              .class("px-2 py-1.5 text-[11px] text-[#4e6154] dark:text-[#8aa391] hover:text-red-600 dark:hover:text-red-400 cursor-pointer")
                              .on("click", p.onLogout())
                              .children("Sign out")
                          ),
                        h.div
                          .class("px-3 py-1.5 border-t border-[#dce3d8] dark:border-[#1e3024] text-[10px] text-[#677b6e] dark:text-[#5c7865] flex items-center justify-between gap-2")
                          .children(
                            p.onProfile && p.auth.user?.email
                              ? h.button
                                  .attr("type", "button")
                                  .class("truncate hover:text-[#15803d] dark:hover:text-[#84ff4e] cursor-pointer text-left")
                                  .on("click", p.onProfile(p.auth.user.email.split("@")[0].toLowerCase().replaceAll(/[^a-z0-9-]+/g, "-")))
                                  .children(p.auth.user.email)
                              : h.span.class("truncate").children(p.auth.user?.email || "Signed in"),
                            h.span.class("shrink-0 uppercase").children(p.auth.user?.isAdmin ? "admin" : "private")
                          ),
                      ]
                    : [
                        h.div
                          .class("p-4 flex flex-col gap-2.5")
                          .children(
                            h.div
                              .class("text-xs font-semibold text-[#0e1711] dark:text-[#ecfdf2]")
                              .children("Sign up / Sign in with Cloudflare"),
                            h.p
                              .class("text-[11px] text-[#4e6154] dark:text-[#8aa391] leading-relaxed")
                              .children("Open to anyone. Save private Linux boxes to your account and toggle public sharing whenever you want."),
                            h.a
                              .attr("href", `${p.auth.loginUrl}?next=${encodeURIComponent(location.pathname + location.search)}`)
                              .id("btn-dropdown-cf-oauth")
                              .class(
                                "w-full text-center px-3 py-2 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 no-underline block"
                              )
                              .children("Continue with Cloudflare →"),
                            h.div
                              .class("text-[10px] text-[#677b6e] dark:text-[#5c7865] pt-1 border-t border-[#dce3d8] dark:border-[#1e3024]")
                              .children("Private by default · Public Labs stay open to everyone")
                          ),
                      ])
                )
            : h.span.children("")
        ),
      h.div
        .class("flex items-center gap-2 sm:gap-3 shrink-0 z-40")
        .children(
          p.auth.authenticated
            ? p.activeNav !== "new"
              ? h.button
                  .attr("type", "button")
                  .id("btn-header-new-box")
                  .class(
                    "px-2 sm:px-2.5 py-1 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 cursor-pointer whitespace-nowrap"
                  )
                  .on("click", p.onNewBox())
                  .children(
                    h.span.class("sm:hidden").children("+ Box"),
                    h.span.class("hidden sm:inline").children("+ Create Box")
                  )
              : h.span.children("")
            : h.a
                .attr("href", `${p.auth.loginUrl}?next=${encodeURIComponent(location.pathname + location.search)}`)
                .id("btn-header-signin")
                .class(
                  "px-2.5 py-1 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 no-underline whitespace-nowrap"
                )
                .children(
                  h.span.class("sm:hidden").children("Sign in"),
                  h.span.class("hidden sm:inline").children("Sign in with Cloudflare")
                ),
          p.onExplore
            ? h.a
                .attr("href", "/explore")
                .class(
                  p.activeNav === "explore"
                    ? "hidden sm:inline text-xs font-semibold text-[#15803d] dark:text-[#84ff4e] no-underline"
                    : "hidden sm:inline text-xs text-[#4e6154] dark:text-[#8aa391] hover:text-[#0e1711] dark:hover:text-[#ecfdf2] no-underline"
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
          p.onLabs
            ? h.a
                .attr("href", "/labs")
                .class(
                  p.activeNav === "labs"
                    ? "hidden sm:inline text-xs font-semibold text-[#15803d] dark:text-[#84ff4e] no-underline"
                    : "hidden sm:inline text-xs text-[#4e6154] dark:text-[#8aa391] hover:text-[#0e1711] dark:hover:text-[#ecfdf2] no-underline"
                )
                .on(
                  "click",
                  (ev) => {
                    if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                    return p.onLabs!();
                  },
                  { preventDefault: true }
                )
                .children("Labs")
            : h.span.class("hidden").children(""),
          h.a
            .attr("href", "/docs")
            .class(
              p.activeNav === "docs"
                ? "text-xs font-semibold text-[#15803d] dark:text-[#84ff4e] no-underline"
                : "text-xs text-[#4e6154] dark:text-[#8aa391] hover:text-[#0e1711] dark:hover:text-[#ecfdf2] no-underline"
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
          themeIconButton(h, p.onToggleTheme())
        )
    );
};

export interface HeaderProps<M> {
  readonly active: "home" | "docs";
  readonly onHome: () => M;
  readonly onNewBox: () => M;
  readonly onDocs: () => M;
  readonly onToggleTheme: () => M;
}

export const siteHeader = <M>(h: Html.H<M>, p: HeaderProps<M>) =>
  h.header
    .class("flex items-center justify-between py-5 border-b border-[#dce3d8] dark:border-[#1e3024]")
    .children(
      h.a
        .attr("href", "/")
        .class("flex items-center gap-2.5 text-sm font-semibold tracking-tight text-[#0e1711] dark:text-[#ecfdf2] no-underline")
        .on(
          "click",
          (ev) => {
            if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
            return p.onHome();
          },
          { preventDefault: true }
        )
        .children(animatedSporeMark(h, 24, "docs-mark"), h.span.children("spore")),
      h.nav
        .class("flex items-center gap-5 text-xs text-[#4e6154] dark:text-[#8aa391]")
        .children(
          h.a
            .attr("href", "/")
            .class("hover:text-[#0e1711] dark:hover:text-[#ecfdf2] no-underline transition-colors")
            .on(
              "click",
              (ev) => {
                if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                return p.onHome();
              },
              { preventDefault: true }
            )
            .children("Boxes"),
          h.a
            .attr("href", "/new")
            .class("hover:text-[#0e1711] dark:hover:text-[#ecfdf2] no-underline transition-colors")
            .on(
              "click",
              (ev) => {
                if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                return p.onNewBox();
              },
              { preventDefault: true }
            )
            .children("+ Create Box"),
          h.a
            .attr("href", "/docs")
            .class(
              p.active === "docs"
                ? "text-[#15803d] dark:text-[#84ff4e] font-semibold no-underline"
                : "hover:text-[#0e1711] dark:hover:text-[#ecfdf2] no-underline transition-colors"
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
          themeIconButton(h, p.onToggleTheme())
        )
    );
