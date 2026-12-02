import type { Html } from "effect/ui/html";
import { sporeFace } from "./spore-face";

export const themeIconButton = <M>(h: Html.H<M>, onToggle: M) =>
  h.button
    .attr("type", "button")
    .attr("aria-label", "Toggle color theme")
    .attr("data-theme-toggle", "1")
    .class(
      "inline-flex items-center justify-center h-7 w-7 text-[#4e6154] dark:text-[#8aa391] hover:text-[#0e1711] dark:hover:text-[#84ff4e] transition-colors cursor-pointer"
    )
    .on("click", onToggle)
    .children(
      h
        .el("svg")
        .attrs({
          viewBox: "0 0 20 20",
          width: "15",
          height: "15",
          fill: "none",
          "aria-hidden": "true",
          class: "block dark:hidden",
        })
        .children(
          h.el("path").attrs({
            d: "M15.6 12.9A6.5 6.5 0 0 1 7.1 4.4a6.5 6.5 0 1 0 8.5 8.5Z",
            stroke: "currentColor",
            "stroke-width": "1.6",
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
          })
        ),
      h
        .el("svg")
        .attrs({
          viewBox: "0 0 20 20",
          width: "15",
          height: "15",
          fill: "none",
          "aria-hidden": "true",
          class: "hidden dark:block",
        })
        .children(
          h.el("circle").attrs({
            cx: "10",
            cy: "10",
            r: "3.3",
            stroke: "currentColor",
            "stroke-width": "1.6",
          }),
          h.el("path").attrs({
            d: "M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4",
            stroke: "currentColor",
            "stroke-width": "1.6",
            "stroke-linecap": "round",
          })
        )
    );

export const siteHeader = <M>(
  h: Html.H<M>,
  opts: {
    readonly active: "home" | "docs";
    readonly onHome: () => M;
    readonly onDocs: () => M;
    readonly onToggleTheme: () => M;
  }
) =>
  h.header
    .class("flex items-center justify-between gap-4 text-xs")
    .children(
      h.a
        .attr("href", "/")
        .class("inline-flex items-center gap-2.5 no-underline group")
        .on(
          "click",
          (ev) => {
            if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) return undefined;
            return opts.onHome();
          },
          { preventDefault: true }
        )
        .children(
          sporeFace(h, { id: "nav", size: 28, reach: 300 }),
          h.span
            .class("font-semibold tracking-tight text-[#0e1711] dark:text-[#ecfdf2]")
            .children("spore")
        ),
      h.nav
        .class("flex items-center gap-4 text-[#4e6154] dark:text-[#8aa391]")
        .children(
          h.a
            .attr("href", "/docs")
            .attr("data-nav-docs", "1")
            .class(
              opts.active === "docs"
                ? "font-semibold text-[#15803d] dark:text-[#84ff4e] underline underline-offset-4 no-underline"
                : "hover:text-[#0e1711] dark:hover:text-[#84ff4e] transition-colors no-underline"
            )
            .on(
              "click",
              (ev) => {
                if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) return undefined;
                return opts.onDocs();
              },
              { preventDefault: true }
            )
            .children("docs"),
          themeIconButton(h, opts.onToggleTheme())
        )
    );
