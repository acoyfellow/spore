import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";

interface DiffLine {
  readonly kind: "add" | "del";
  readonly line: number;
  readonly text: string;
}

interface DiffFile {
  readonly path: string;
  readonly status: "added" | "modified" | "deleted";
  readonly added: number;
  readonly removed: number;
  readonly lines: ReadonlyArray<DiffLine>;
}

interface DiffResponse {
  readonly ok: boolean;
  readonly base: string;
  readonly head: string;
  readonly basePreviewUrl: string;
  readonly headPreviewUrl: string;
  readonly summary: {
    readonly added: number;
    readonly modified: number;
    readonly deleted: number;
    readonly unchanged: number;
    readonly changedFiles: number;
    readonly linesAdded: number;
    readonly linesRemoved: number;
  };
  readonly files: ReadonlyArray<DiffFile>;
  readonly error?: string;
}

export const SplitDiffMount = Mount.make(
  "SplitDiffMount",
  {
    args: {
      baseBox: Schema.String,
      headBox: Schema.String,
    },
  },
  (host: HTMLElement, args: { readonly baseBox: string; readonly headBox: string }) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        let disposed = false;
        let baseBox = (args.baseBox || "lab-kitchen-sink").trim();
        const headBox = (args.headBox || "demo").trim();
        let mode: "both" | "live" | "files" = "both";
        let loading = true;
        let diff: DiffResponse | null = null;
        let errorMsg = "";

        const load = async () => {
          loading = true;
          errorMsg = "";
          render();
          try {
            const url =
              "/api/diff?base=" + encodeURIComponent(baseBox) + "&head=" + encodeURIComponent(headBox);
            const res = await fetch(url);
            const data = (await res.json()) as DiffResponse;
            if (!disposed) {
              if (!res.ok || !data.ok) {
                errorMsg = data.error || "Failed to load diff";
                diff = null;
              } else {
                diff = data;
              }
            }
          } catch (err) {
            if (!disposed) {
              errorMsg = String((err as Error)?.message || err);
              diff = null;
            }
          } finally {
            if (!disposed) {
              loading = false;
              render();
            }
          }
        };

        const render = () => {
          if (disposed) {return;}
          host.textContent = "";
          const wrap = document.createElement("div");
          wrap.id = "spore-split-diff-view";
          wrap.className = "h-full w-full flex flex-col bg-[var(--sp-canvas)] overflow-hidden";

          const bar = document.createElement("div");
          bar.className =
            "shrink-0 px-3 py-2 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex flex-wrap items-center justify-between gap-2 text-xs";

          const left = document.createElement("form");
          left.className = "flex items-center gap-2 flex-wrap";
          const baseLabel = document.createElement("span");
          baseLabel.className = "font-mono text-[11px] text-[var(--sp-text-muted)]";
          baseLabel.textContent = "main:";
          const baseInput = document.createElement("input");
          baseInput.type = "text";
          baseInput.id = "input-split-diff-base";
          baseInput.value = baseBox;
          baseInput.className = "sp-input sp-input-sm font-mono text-xs w-40";
          const vsSpan = document.createElement("span");
          vsSpan.className = "font-mono text-[11px] text-[var(--sp-text-muted)]";
          vsSpan.textContent = "vs fork: " + headBox;
          const compareBtn = document.createElement("button");
          compareBtn.type = "submit";
          compareBtn.className = "sp-btn sp-btn-secondary sp-btn-xs font-mono";
          compareBtn.textContent = "Compare";
          left.onsubmit = (ev) => {
            ev.preventDefault();
            const next = baseInput.value.trim();
            if (next) {
              baseBox = next;
              void load();
            }
          };
          left.append(baseLabel, baseInput, vsSpan, compareBtn);

          const right = document.createElement("div");
          right.className = "flex items-center gap-1.5";
          const modes: ReadonlyArray<readonly ["both" | "live" | "files", string]> = [
            ["both", "Split + Diff"],
            ["live", "Live Preview"],
            ["files", "Files Only"],
          ];
          for (const [m, label] of modes) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className =
              mode === m ? "sp-btn sp-btn-primary sp-btn-xs font-mono" : "sp-btn sp-btn-ghost sp-btn-xs font-mono";
            btn.textContent = label;
            btn.onclick = () => {
              mode = m;
              render();
            };
            right.append(btn);
          }
          bar.append(left, right);
          wrap.append(bar);

          const body = document.createElement("div");
          body.className = "flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-3";

          if (mode === "both" || mode === "live") {
            const liveGrid = document.createElement("div");
            liveGrid.setAttribute("data-split-live-grid", "1");
            liveGrid.className = "grid grid-cols-1 lg:grid-cols-2 gap-3";

            const makePane = (title: string, box: string, previewUrl: string) => {
              const card = document.createElement("section");
              card.className =
                "rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-base)] overflow-hidden flex flex-col";
              const head = document.createElement("div");
              head.className =
                "px-3 py-1.5 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between text-[11px] font-mono";
              const lbl = document.createElement("span");
              lbl.className = "font-semibold text-[var(--sp-text)]";
              lbl.textContent = title + " · " + box;
              const openLink = document.createElement("a");
              openLink.href = previewUrl;
              openLink.target = "_blank";
              openLink.rel = "noopener noreferrer";
              openLink.className = "text-[var(--sp-accent)] no-underline hover:underline";
              openLink.textContent = "Open ↗";
              head.append(lbl, openLink);

              const frame = document.createElement("iframe");
              frame.src = previewUrl;
              frame.title = title + " preview (" + box + ")";
              frame.sandbox.add("allow-scripts", "allow-forms", "allow-same-origin");
              frame.className = "w-full h-[320px] border-0 bg-white";
              card.append(head, frame);
              return card;
            };

            const baseUrl = diff?.basePreviewUrl || "/app/" + encodeURIComponent(baseBox) + "/";
            const headUrl = diff?.headPreviewUrl || "/app/" + encodeURIComponent(headBox) + "/";
            liveGrid.append(
              makePane("main", baseBox, baseUrl),
              makePane("fork", headBox, headUrl)
            );
            body.append(liveGrid);
          }

          if (mode === "both" || mode === "files") {
            const diffSec = document.createElement("section");
            diffSec.setAttribute("data-split-file-diff", "1");
            diffSec.className =
              "rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-base)] overflow-hidden flex flex-col";
            const dHead = document.createElement("div");
            dHead.className =
              "px-3 py-2 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between text-xs font-mono";
            const dTitle = document.createElement("span");
            dTitle.className = "font-semibold text-[var(--sp-text)]";
            dTitle.textContent = loading
              ? "Computing workspace diff…"
              : errorMsg
                ? "Diff error: " + errorMsg
                : diff
                  ? diff.summary.changedFiles +
                    " changed files (+" +
                    diff.summary.linesAdded +
                    " / -" +
                    diff.summary.linesRemoved +
                    " lines)"
                  : "No diff loaded";
            dHead.append(dTitle);
            diffSec.append(dHead);

            if (!loading && diff) {
              if (diff.files.length === 0) {
                const same = document.createElement("div");
                same.className = "p-4 text-xs font-mono text-[var(--sp-text-muted)]";
                same.textContent = "Workspaces are identical (" + diff.summary.unchanged + " files unchanged).";
                diffSec.append(same);
              } else {
                for (const file of diff.files) {
                  const fCard = document.createElement("div");
                  fCard.className = "border-t border-[var(--sp-hairline)]";
                  const fBar = document.createElement("div");
                  fBar.className =
                    "px-3 py-1.5 bg-[var(--sp-surface)] flex items-center justify-between text-[11px] font-mono";
                  const pSpan = document.createElement("span");
                  pSpan.className = "text-[var(--sp-text)] font-medium";
                  pSpan.textContent = file.path;
                  const sSpan = document.createElement("span");
                  sSpan.className = "text-[var(--sp-text-muted)]";
                  sSpan.textContent = file.status + " (+" + file.added + " -" + file.removed + ")";
                  fBar.append(pSpan, sSpan);
                  fCard.append(fBar);

                  const pre = document.createElement("pre");
                  pre.className = "m-0 p-2.5 text-[11px] font-mono overflow-x-auto leading-relaxed";
                  for (const line of file.lines) {
                    const row = document.createElement("div");
                    row.className =
                      line.kind === "add"
                        ? "bg-[#15803d]/15 text-[#15803d] dark:text-[#4ade80] px-1.5"
                        : "bg-[#dc2626]/15 text-[#dc2626] dark:text-[#f87171] px-1.5";
                    row.textContent = (line.kind === "add" ? "+ " : "- ") + line.line + ": " + line.text;
                    pre.append(row);
                  }
                  fCard.append(pre);
                  diffSec.append(fCard);
                }
              }
            }
            body.append(diffSec);
          }

          wrap.append(body);
          host.append(wrap);
        };

        void load();
        return () => {
          disposed = true;
        };
      }),
      (cleanup) => Effect.sync(cleanup)
    ).pipe(Effect.as(Component.noop))
);
