import { branchPath } from "../../../shared/canonical-route.mjs";
import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";
import { fetchJsonDeduped, invalidateDedupedGet } from "../app/fetch-dedupe";

interface BranchItem {
  readonly kind: string;
  readonly number: number;
  readonly box: string;
  readonly title: string;
  readonly author?: string;
  readonly lane?: string;
  readonly verdict?: string;
  readonly score?: number;
  readonly risk?: string;
  readonly hasConflicts?: boolean;
  readonly behindBy?: number | null;
  readonly failingChecks?: ReadonlyArray<string>;
  readonly isDocsOnly?: boolean;
  readonly isTestOnly?: boolean;
  readonly linkedNumbers?: ReadonlyArray<number>;
  readonly likelyFixedBy?: ReadonlyArray<{ readonly pr: number; readonly title: string }>;
  readonly htmlUrl?: string;
  readonly workbenchUrl?: string;
  readonly appUrl?: string;
  readonly ownerHandle?: string;
}

interface BranchesPayload {
  readonly ok: boolean;
  readonly box: string;
  readonly parentBox: string;
  readonly isChildBranch: boolean;
  readonly ownerHandle: string;
  readonly repoSlug: string;
  readonly totalBranches: number;
  readonly baseSha: string;
  readonly baseFileCount: number;
  readonly syncedAt: string;
  readonly items: ReadonlyArray<BranchItem>;
}

interface ForkApiResult {
  readonly ok?: boolean;
  readonly box?: string;
  readonly error?: string;
}

interface SyncApiResult {
  readonly ok?: boolean;
  readonly error?: string;
  readonly durationMs?: number;
  readonly parentBox?: string;
  readonly parentWorkbenchUrl?: string;
  readonly summary?: { readonly totalBranches?: number };
}

const LANE_LABEL: Record<string, string> = {
  "quick-win": "Quick win",
  "p0-bug": "P0 bug",
  active: "Active",
  "stale-dirty": "Stale",
  draft: "Draft",
};

function dotColorClassForItem(item: BranchItem): string {
  if (item.verdict === "ci-failing" || item.verdict === "merge-conflict" || item.lane === "p0-bug") {
    return "bg-[var(--sp-danger)]";
  }
  if (item.verdict === "likely-fixed" || item.lane === "quick-win") {
    return "bg-[var(--sp-accent)]";
  }
  if (item.lane === "stale-dirty") {
    return "bg-[var(--sp-warn)]";
  }
  return "bg-[var(--sp-text-muted)]/60";
}

function statusTextForItem(item: BranchItem): string {
  if (item.likelyFixedBy && item.likelyFixedBy.length > 0) {
    return `Fixed by #${item.likelyFixedBy[0].pr}`;
  }
  if (item.failingChecks && item.failingChecks.length > 0) {
    return `CI fail (${item.failingChecks.length})`;
  }
  if (item.hasConflicts) {
    return typeof item.behindBy === "number" && item.behindBy > 0 ? `Conflict · ${item.behindBy} behind` : "Conflict";
  }
  if (typeof item.behindBy === "number" && item.behindBy >= 30) {
    return `${item.behindBy} behind`;
  }
  if (item.isDocsOnly) {return "Docs · quick win";}
  if (item.isTestOnly) {return "Tests · quick win";}
  return LANE_LABEL[item.lane || ""] || item.verdict || "Active";
}

export const BranchesPageMount = Mount.make(
  "BranchesPageMount",
  {
    args: {
      boxName: Schema.String,
      ownerHandle: Schema.String,
    },
  },
  (_el: HTMLElement, rawArgs) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const boxName = String(rawArgs.boxName || "");
        const ownerHandle = String(rawArgs.ownerHandle);
        const cleanups: Array<() => void> = [];
        const countEl = document.getElementById("branches-pill-count");
        const listEl = document.getElementById("branches-page-list");
        const metaEl = document.getElementById("branches-page-meta");
        const searchEl = document.getElementById("branches-page-search") as HTMLInputElement | null;
        const forkInput = document.getElementById("branches-fork-name") as HTMLInputElement | null;
        const forkForm = document.getElementById("branches-fork-form") as HTMLFormElement | null;
        const forkBtn = document.getElementById("btn-branches-fork") as HTMLButtonElement | null;
        const syncRepoInput = document.getElementById("branches-sync-repo") as HTMLInputElement | null;
        const syncTokenInput = document.getElementById("branches-sync-token") as HTMLInputElement | null;
        const syncForm = document.getElementById("branches-sync-form") as HTMLFormElement | null;
        const syncBtn = document.getElementById("btn-branches-sync") as HTMLButtonElement | null;
        const statusEl = document.getElementById("branches-page-status");
        const parentTrail = document.getElementById("branches-parent-trail");
        const parentBanner = document.getElementById("branches-parent-link") as HTMLAnchorElement | null;
        const leafLabel = document.getElementById("shell-breadcrumb-leaf");
        const toggleActionsBtn = document.getElementById("btn-branches-toggle-actions");
        const actionsDrawer = document.getElementById("branches-actions-drawer");
        const introEl = document.getElementById("branches-page-intro");
        const toolbarEl = document.getElementById("branches-page-toolbar");

        let payload: BranchesPayload | null = null;
        let activeFilter = "all";
        let loadFailed = false;
        let actionsOpen = false;

        const setStatus = (msg: string, isErr = false) => {
          if (!statusEl) {return;}
          statusEl.textContent = msg;
          statusEl.className = isErr
            ? "text-[13px] leading-5 text-[var(--sp-danger)] empty:hidden"
            : "text-[13px] leading-5 text-[var(--sp-text-subtle)] empty:hidden";
        };

        const renderLayout = () => {
          const isEmpty = payload?.totalBranches === 0;
          const hasBranches = Boolean(payload) && !isEmpty;
          if (introEl) {introEl.hidden = !isEmpty;}
          if (toolbarEl) {toolbarEl.hidden = !hasBranches;}
          if (listEl) {listEl.hidden = isEmpty;}
          if (actionsDrawer) {actionsDrawer.hidden = !isEmpty && !(hasBranches && actionsOpen);}
          if (toggleActionsBtn) {
            toggleActionsBtn.hidden = !hasBranches;
            toggleActionsBtn.setAttribute("aria-expanded", actionsOpen ? "true" : "false");
          }
        };

        const setActiveFilter = (key: string) => {
          activeFilter = key;
          for (const btn of document.querySelectorAll("[data-branch-filter]")) {
            btn.setAttribute("aria-pressed", btn.getAttribute("data-branch-filter") === key ? "true" : "false");
          }
        };

        const renderMessage = (text: string, action?: { readonly label: string; readonly run: () => void }) => {
          const box = document.createElement("div");
          box.className = "px-4 py-10 flex flex-col items-center gap-3 text-center text-[13px] text-[var(--sp-text-muted)]";
          const line = document.createElement("span");
          line.textContent = text;
          box.append(line);
          if (action) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "sp-btn sp-btn-secondary sp-btn-xs max-sm:h-11";
            btn.textContent = action.label;
            btn.addEventListener("click", action.run);
            box.append(btn);
          }
          listEl?.append(box);
        };

        const renderList = () => {
          renderLayout();
          if (!listEl) {return;}
          listEl.textContent = "";
          if (!payload) {
            if (loadFailed) {
              renderMessage("Could not load branches.", {
                label: "Try again",
                run: () => {
                  loadFailed = false;
                  renderList();
                  void loadBranches(true);
                },
              });
            } else {
              renderMessage("Loading branches…");
            }
            return;
          }
          const q = (searchEl?.value || "").trim().toLowerCase();
          const items = (payload.items || []).filter((it) => {
            if (activeFilter === "quick-win" && it.lane !== "quick-win" && it.verdict !== "likely-fixed") {return false;}
            if (activeFilter === "p0-bug" && it.lane !== "p0-bug") {return false;}
            if (activeFilter === "stale-dirty" && it.lane !== "stale-dirty") {return false;}
            if (activeFilter === "active" && it.lane !== "active") {return false;}
            if (q) {
              const hay = `${it.number} ${it.title} ${it.box} ${it.author || ""} ${statusTextForItem(it)}`.toLowerCase();
              if (!hay.includes(q)) {return false;}
            }
            return true;
          });

          if (metaEl) {
            const total = payload.totalBranches;
            const matchText = items.length === total ? String(total) : `${items.length} of ${total}`;
            metaEl.textContent = total === 0 ? "" : matchText;
          }
          if (payload.totalBranches === 0) {return;}

          if (items.length === 0) {
            renderMessage("No branches match this filter.", {
              label: "Clear filter",
              run: () => {
                if (searchEl) {searchEl.value = "";}
                setActiveFilter("all");
                renderList();
                searchEl?.focus();
              },
            });
            return;
          }

          const resolvedHandle = ownerHandle;
          for (const it of items) {
            const statusText = statusTextForItem(it);
            const isCurrent = it.box === boxName;
            const row = document.createElement("a");
            row.href = it.kind === "branch"
              ? branchPath(resolvedHandle, payload.parentBox || boxName, it.box)
              : `/${encodeURIComponent(resolvedHandle)}/${encodeURIComponent(it.box)}`;
            row.className = "flex items-start sm:items-center gap-3 px-4 py-3 border-b border-[var(--sp-hairline)] last:border-b-0 hover:bg-[var(--sp-hover)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--sp-accent-dot)] transition-colors no-underline text-inherit";
            if (isCurrent) {row.setAttribute("aria-current", "true");}

            const dot = document.createElement("span");
            dot.className = `w-2 h-2 rounded-full shrink-0 max-sm:mt-1.5 ${dotColorClassForItem(it)}`;
            dot.setAttribute("aria-hidden", "true");

            const main = document.createElement("span");
            main.className = "min-w-0 flex-1 flex flex-col gap-0.5";

            const title = document.createElement("span");
            title.className = "text-sm font-medium leading-5 text-[var(--sp-text)] line-clamp-2 sm:line-clamp-1 break-words";
            title.textContent = it.title;

            const sub = document.createElement("span");
            sub.className = "text-xs leading-5 text-[var(--sp-text-muted)] truncate";
            const mobileStatus = document.createElement("span");
            mobileStatus.className = "sm:hidden";
            mobileStatus.textContent = `${statusText} · `;
            sub.append(mobileStatus, it.author ? `@${it.author} · ${it.box}` : it.box);

            main.append(title, sub);
            row.append(dot, main);

            if (isCurrent) {
              const current = document.createElement("span");
              current.className = "shrink-0 px-2 py-0.5 rounded-full text-[11px] font-medium border border-[var(--sp-hairline)] text-[var(--sp-text-subtle)]";
              current.textContent = "Current";
              row.append(current);
            }

            const status = document.createElement("span");
            status.className = "hidden sm:inline shrink-0 text-xs text-[var(--sp-text-subtle)] tabular-nums";
            status.textContent = statusText;
            row.append(status);
            listEl.append(row);
          }
        };

        const loadBranches = async (force = false) => {
          try {
            const branchUrl = `/api/boxes/${encodeURIComponent(boxName)}/branches?owner=${encodeURIComponent(ownerHandle)}`;
            if (force) {invalidateDedupedGet(branchUrl);}
            const res = await fetchJsonDeduped<BranchesPayload>(branchUrl, {
              credentials: "same-origin",
              cache: "no-store",
            });
            const data = res.data;
            if (!res.ok || !data || !data.ok) {
              loadFailed = true;
              renderList();
              return;
            }
            loadFailed = false;
            payload = data;
            if (countEl) {
              countEl.textContent = data.totalBranches > 0 ? String(data.totalBranches) : "";
              countEl.classList.toggle("hidden", data.totalBranches === 0);
            }
            if (syncRepoInput && data.repoSlug && !syncRepoInput.value) {
              syncRepoInput.value = data.repoSlug;
            }
            if (parentTrail && parentBanner) {
              if (data.isChildBranch && data.parentBox) {
                const targetOwner = ownerHandle;
                parentBanner.href = `/${encodeURIComponent(targetOwner)}/${encodeURIComponent(data.parentBox)}`;
                parentBanner.textContent = data.parentBox;
                parentTrail.hidden = false;
                if (leafLabel && boxName.startsWith(`${data.parentBox}--`)) {
                  const suffix = boxName.slice(data.parentBox.length + 2);
                  leafLabel.textContent = suffix.startsWith("branch-") ? suffix.slice("branch-".length) : suffix;
                }
              } else {
                parentTrail.hidden = true;
                parentBanner.textContent = "";
              }
            }
            renderList();
          } catch {
            loadFailed = true;
            renderList();
          }
        };

        if (toggleActionsBtn && actionsDrawer) {
          const setActionsOpen = (open: boolean) => {
            actionsOpen = open;
            renderLayout();
          };
          const onToggleActions = () => {
            setActionsOpen(!actionsOpen);
            if (actionsOpen) {forkInput?.focus();}
          };
          const onDrawerKey = (ev: KeyboardEvent) => {
            if (ev.key !== "Escape" || !actionsOpen) {return;}
            ev.stopPropagation();
            setActionsOpen(false);
            toggleActionsBtn.focus();
          };
          toggleActionsBtn.addEventListener("click", onToggleActions);
          actionsDrawer.addEventListener("keydown", onDrawerKey);
          cleanups.push(() => toggleActionsBtn.removeEventListener("click", onToggleActions));
          cleanups.push(() => actionsDrawer.removeEventListener("keydown", onDrawerKey));
        }

        if (searchEl) {
          const onInput = () => {
            renderList();
          };
          searchEl.addEventListener("input", onInput);
          cleanups.push(() => searchEl.removeEventListener("input", onInput));
        }

        const filterButtons = Array.from(document.querySelectorAll("[data-branch-filter]"));
        for (const btn of filterButtons) {
          const onFilter = () => {
            setActiveFilter(btn.getAttribute("data-branch-filter") || "all");
            renderList();
          };
          btn.addEventListener("click", onFilter);
          cleanups.push(() => btn.removeEventListener("click", onFilter));
        }

        if (forkForm && forkBtn) {
          const doFork = async () => {
            const rawName = (forkInput?.value || "").trim() || `exp-${Date.now().toString(36).slice(-4)}`;
            const sourceBox = payload?.parentBox || boxName;
            forkBtn.disabled = true;
            setStatus(`Creating branch ${rawName}…`);
            try {
              const res = await fetch("/api/swarm/fork", {
                method: "POST",
                credentials: "same-origin",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ sourceBox, branchName: rawName }),
              });
              const d = (await res.json()) as ForkApiResult;
              if (!res.ok || !d.ok) {
                setStatus(d.error || "Create failed", true);
              } else {
                if (forkInput) {forkInput.value = "";}
                actionsOpen = false;
                setStatus(`Created ${rawName}`);
                await loadBranches(true);
              }
            } catch (err) {
              setStatus(String(err), true);
            } finally {
              forkBtn.disabled = false;
            }
          };
          const onForkSubmit = (ev: Event) => {
            ev.preventDefault();
            if (!forkBtn.disabled) {void doFork();}
          };
          forkForm.addEventListener("submit", onForkSubmit);
          cleanups.push(() => forkForm.removeEventListener("submit", onForkSubmit));
        }

        if (syncForm && syncBtn) {
          const doSync = async () => {
            const repo = (syncRepoInput?.value || payload?.repoSlug || "").trim();
            if (!repo) {
              setStatus("Enter a GitHub repository as owner/repo, for example cloudflare/mcp.", true);
              syncRepoInput?.focus();
              return;
            }
            const token = (syncTokenInput?.value || "").trim();
            syncBtn.disabled = true;
            setStatus(`Syncing ${repo}…`);
            try {
              const headers: Record<string, string> = { "content-type": "application/json" };
              if (token) {headers["x-github-token"] = token;}
              const res = await fetch("/api/github/triage/sync", {
                method: "POST",
                credentials: "same-origin",
                headers,
                body: JSON.stringify({ repo, mode: "all", limit: 100, visibility: "private", materializeBranches: true }),
              });
              const d = (await res.json()) as SyncApiResult;
              if (!res.ok || !d.ok) {
                setStatus(d.error || `Sync failed (${res.status})`, true);
              } else {
                const synced = d.summary?.totalBranches ?? 0;
                const syncedText = `Synced ${synced} ${synced === 1 ? "branch" : "branches"} from ${repo}`;
                const landedElsewhere = d.parentBox && d.parentBox !== (payload?.parentBox || boxName);
                actionsOpen = false;
                setStatus(landedElsewhere ? `${syncedText} into ` : `${syncedText}.`);
                if (landedElsewhere && d.parentWorkbenchUrl) {
                  const link = document.createElement("a");
                  link.href = `${new URL(d.parentWorkbenchUrl, window.location.origin).pathname}/branches`;
                  link.className = "font-medium text-[var(--sp-text)] underline underline-offset-2";
                  link.textContent = d.parentBox || "";
                  statusEl?.append(link);
                }
                await loadBranches(true);
              }
            } catch (err) {
              setStatus(String(err), true);
            } finally {
              syncBtn.disabled = false;
            }
          };
          const onSyncSubmit = (ev: Event) => {
            ev.preventDefault();
            if (!syncBtn.disabled) {void doSync();}
          };
          syncForm.addEventListener("submit", onSyncSubmit);
          cleanups.push(() => syncForm.removeEventListener("submit", onSyncSubmit));
        }

        void loadBranches();
        return () => {
          for (const fn of cleanups) {fn();}
        };
      }),
      (cleanup) => Effect.sync(() => cleanup())
    ).pipe(Effect.as(Component.noop))
);
