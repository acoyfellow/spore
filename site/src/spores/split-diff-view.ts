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
  readonly basePreviewUrl: string | null;
  readonly headPreviewUrl: string | null;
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

interface BranchCheckItem {
  readonly id: string;
  readonly label: string;
  readonly ok: boolean;
  readonly detail: string;
}

interface BranchCheckResponse {
  readonly ok: boolean;
  readonly passed: boolean;
  readonly verdict: string;
  readonly lifecycleState?: "building" | "ready for human" | "killed";
  readonly headTreeHash?: string;
  readonly checks?: ReadonlyArray<BranchCheckItem>;
  readonly receipt?: { readonly entryHash?: string; readonly signature?: string };
  readonly error?: string;
}

interface BranchMergeResponse {
  readonly ok: boolean;
  readonly merged?: boolean;
  readonly baseBox?: string;
  readonly branchBox?: string;
  readonly summary?: { readonly changedFiles?: number };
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
        let checking = false;
        let checkResult: BranchCheckResponse | null = null;
        let merging = false;
        let mergeBanner = "";
        let mergeError = "";
        let previewBust = 0;

        const runChecks = async () => {
          checking = true;
          mergeError = "";
          render();
          try {
            const res = await fetch(
              "/api/boxes/" + encodeURIComponent(headBox) + "/check?base=" + encodeURIComponent(baseBox),
              {
                method: "POST",
                credentials: "same-origin",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ base: baseBox }),
              }
            );
            checkResult = (await res.json()) as BranchCheckResponse;
          } catch (err) {
            checkResult = {
              ok: false,
              passed: false,
              verdict: "CHECK_FAIL",
              error: String((err as Error)?.message || err),
            };
          } finally {
            if (!disposed) {
              checking = false;
              render();
            }
          }
        };

        const runMerge = async () => {
          merging = true;
          mergeError = "";
          mergeBanner = "";
          render();
          try {
            const res = await fetch(
              "/api/boxes/" + encodeURIComponent(headBox) + "/merge?base=" + encodeURIComponent(baseBox),
              {
                method: "POST",
                credentials: "same-origin",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ base: baseBox }),
              }
            );
            const data = (await res.json()) as BranchMergeResponse;
            if (!res.ok || !data.ok) {
              mergeError = data.error || "Merge failed (" + res.status + ")";
            } else {
              const count = data.summary?.changedFiles ?? 0;
              mergeBanner = "Merged " + count + " file(s) from " + headBox + " into " + baseBox + " · live reload sent";
              previewBust += 1;
              await load();
            }
          } catch (err) {
            mergeError = String((err as Error)?.message || err);
          } finally {
            if (!disposed) {
              merging = false;
              render();
            }
          }
        };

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
          const checkBtn = document.createElement("button");
          checkBtn.type = "button";
          checkBtn.id = "btn-branch-run-checks";
          checkBtn.disabled = checking;
          checkBtn.className = "sp-btn sp-btn-secondary sp-btn-xs font-mono";
          checkBtn.textContent = checking ? "Checking…" : "Run Checks";
          checkBtn.onclick = () => {
            void runChecks();
          };
          right.append(checkBtn);

          const mergeBtn = document.createElement("button");
          mergeBtn.type = "button";
          mergeBtn.id = "btn-branch-merge-main";
          mergeBtn.disabled = merging || baseBox === headBox;
          mergeBtn.className = "sp-btn sp-btn-primary sp-btn-xs font-mono";
          mergeBtn.textContent = merging ? "Merging…" : "Merge into " + baseBox;
          mergeBtn.onclick = () => {
            void runMerge();
          };
          right.append(mergeBtn);

          bar.append(left, right);
          wrap.append(bar);

          if (checkResult || mergeBanner || mergeError) {
            const strip = document.createElement("div");
            strip.setAttribute("data-branch-check-strip", "1");
            strip.className =
              "shrink-0 px-3 py-2 border-b border-[var(--sp-hairline)] bg-[var(--sp-base)] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono";
            const statusLeft = document.createElement("div");
            statusLeft.className = "flex flex-wrap items-center gap-2";
            if (checkResult) {
              const pill = document.createElement("span");
              pill.className = checkResult.passed
                ? "px-2 py-0.5 rounded-full border border-[#15803d]/40 bg-[#15803d]/10 text-[#15803d] dark:text-[#4ade80]"
                : "px-2 py-0.5 rounded-full border border-[#dc2626]/40 bg-[#dc2626]/10 text-[#dc2626] dark:text-[#f87171]";
              const receiptShort = checkResult.receipt?.entryHash
                ? " · ed25519:" + checkResult.receipt.entryHash.slice(0, 10)
                : "";
              const stateTag = checkResult.lifecycleState || (checkResult.passed ? "ready for human" : "building");
              pill.textContent = "[" + stateTag + "] " + (checkResult.passed ? "Checks PASS" : "Checks FAIL") + receiptShort;
              statusLeft.append(pill);
              for (const item of checkResult.checks || []) {
                const tag = document.createElement("span");
                tag.className = "text-[var(--sp-text-muted)]";
                tag.textContent = (item.ok ? "✓ " : "✗ ") + item.id;
                tag.title = item.detail;
                statusLeft.append(tag);
              }
            }
            if (mergeBanner) {
              const okSpan = document.createElement("span");
              okSpan.className = "text-[#15803d] dark:text-[#4ade80] font-semibold";
              okSpan.textContent = mergeBanner;
              statusLeft.append(okSpan);
            }
            if (mergeError) {
              const errSpan = document.createElement("span");
              errSpan.className = "text-[#dc2626] dark:text-[#f87171] font-semibold";
              errSpan.textContent = mergeError;
              statusLeft.append(errSpan);
            }
            strip.append(statusLeft);
            wrap.append(strip);
          }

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
              frame.sandbox.add("allow-scripts", "allow-forms", "allow-popups", "allow-popups-to-escape-sandbox", "allow-top-navigation-by-user-activation", "allow-downloads", "allow-modals", "allow-pointer-lock");
              frame.className = "w-full h-[320px] border-0 bg-white";
              card.append(head, frame);
              return card;
            };

            const bust = previewBust > 0 ? "?v=" + previewBust : "";
            if (!loading && diff?.basePreviewUrl && diff.headPreviewUrl) {
              liveGrid.append(
                makePane("base", baseBox, diff.basePreviewUrl + bust),
                makePane("head", headBox, diff.headPreviewUrl + bust)
              );
            } else {
              liveGrid.textContent = loading ? "Loading previews…" : errorMsg || "Previews unavailable";
            }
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
