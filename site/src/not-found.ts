import type { Html } from "effect/ui/html";
import type { NotFoundDetails } from "./app/state";

function gitPath(input: string) {
  const clean = input.trim()
    .replace(/^https?:\/{2}/i, "")
    .replace(/^git@([^:]+):/i, "$1/")
    .replace(/\/+$/, "")
    .replace(/\.git$/i, "");
  const [host, ...parts] = clean.split("/");
  if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(host) || parts.length < 2) {return "";}
  if (parts.some((part) => !part || part === "." || part === ".." || /[\\?#\s]/.test(part))) {return "";}
  return `/${host}/${parts.map(encodeURIComponent).join("/")}`;
}

export function renderNotFound<M>(h: Html.H<M>, page: NotFoundDetails | undefined, input: string, change: (value: string) => M) {
  const target = gitPath(input);
  return h.section.class("w-full max-w-xl min-w-0 space-y-5 rounded-2xl border border-[var(--sp-hairline)] bg-[var(--sp-base)] p-6 sm:p-8").children(
    h.p.class("text-xs font-mono text-[var(--sp-text-muted)] break-all").children(`HTTP ${page?.status ?? 404} · ${page?.pathname ?? ""}`),
    h.div.class("space-y-2").children(
      h.h1.class("text-2xl font-semibold tracking-tight break-words").children(page?.title ?? "Page not found"),
      h.p.class("text-sm text-[var(--sp-text-subtle)] break-words").children(page?.subtitle ?? "")
    ),
    ...(page?.suggestions.length ? [h.div.class("space-y-2 text-sm").children(
      h.p.children("Looking for an external Git repository?"),
      ...page.suggestions.map((path) => h.a.attr("href", path).class("block break-all font-mono text-xs underline").children(`${path.slice(1)} →`))
    )] : []),
    h.form.attr("action", target || page?.pathname || "/").class("space-y-2 border-t border-[var(--sp-hairline)] pt-5").children(
      h.label.attr("for", "git-url-input").class("text-sm font-medium").children("Open any public Git repository live"),
      h.div.class("flex flex-wrap gap-2").children(
        h.input.id("git-url-input").attrs({ value: input, placeholder: "github.com/owner/repo", autocomplete: "off", spellcheck: "false" })
          .class("sp-input flex-1 min-w-0 font-mono text-xs").on("input", (event) => change(event.value)),
        h.button.attrs({ type: "submit", ...(target ? {} : { disabled: "" }) }).class("sp-btn sp-btn-primary disabled:opacity-50").children("Boot live →")
      ),
      input && !target ? h.p.class("text-xs text-[var(--sp-text-muted)]").children("Include the Git host, owner and repository name.") : h.span.class("hidden")
    ),
    h.a.attr("href", "/explore").class("inline-flex min-h-6 items-center py-0.5 text-sm underline").children("Explore Spores")
  );
}
