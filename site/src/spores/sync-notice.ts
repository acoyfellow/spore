import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";

interface SyncProblem {
  readonly title: string;
  readonly path: string;
  readonly reason: string;
  readonly advice: string;
}

async function requestProblem(url: string, method: "GET" | "POST"): Promise<SyncProblem | null> {
  const res = await fetch(url, { method, credentials: "same-origin" });
  if (!res.ok) {throw new Error(`Workspace status ${res.status}`);}
  const data = (await res.json()) as { problem?: SyncProblem | null };
  return data.problem ?? null;
}

function createElement<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ""): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

export const SyncNoticeMount = Mount.make(
  "SyncNoticeMount",
  { args: { boxName: Schema.String, ownerHandle: Schema.String } },
  (node: HTMLElement, args) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const url = `/api/boxes/${encodeURIComponent(args.boxName)}/git/workspace?owner=${encodeURIComponent(args.ownerHandle)}`;
        let disposed = false;
        let busy = false;

        const render = (problem: SyncProblem | null, status = "") => {
          if (disposed) {return;}
          if (!problem) {
            node.replaceChildren();
            return;
          }
          const box = createElement("div", "rounded-xl border border-[var(--sp-warn)]/40 bg-[var(--sp-warn)]/10 px-3.5 py-3 flex flex-col items-start gap-1.5 text-xs leading-5 text-[var(--sp-text)] break-words [overflow-wrap:anywhere]");
          box.id = "workspace-sync-notice";
          const title = createElement("p", "m-0 font-semibold", problem.title);
          const reason = createElement("p", "m-0", problem.reason);
          const advice = createElement("p", "m-0", `${problem.advice} Your pushed code is safe in Git.`);
          const button = createElement("button", "sp-btn sp-btn-secondary sp-btn-xs mt-1 max-sm:min-h-11!", busy ? "Trying…" : "Try again");
          button.type = "button";
          button.disabled = busy;
          button.addEventListener("click", () => {
            busy = true;
            render(problem);
            requestProblem(url, "POST").then((next) => {
              busy = false;
              render(next, "Still not updated.");
            }, () => {
              busy = false;
              render(problem, "Couldn’t reach Spore. Try again in a moment.");
            });
          });
          box.append(title, reason, advice, button);
          if (status) {box.append(createElement("p", "m-0 text-[var(--sp-text-muted)]", status));}
          node.replaceChildren(box);
        };

        const refresh = () => {
          if (busy || document.visibilityState === "hidden") {return;}
          requestProblem(url, "GET").then((problem) => {if (!busy) {render(problem);}}, () => undefined);
        };
        document.addEventListener("visibilitychange", refresh);
        window.addEventListener("focus", refresh);
        refresh();
        return () => {
          disposed = true;
          document.removeEventListener("visibilitychange", refresh);
          window.removeEventListener("focus", refresh);
        };
      }),
      (cleanup) => Effect.sync(cleanup)
    ).pipe(Effect.as(Component.noop))
);
