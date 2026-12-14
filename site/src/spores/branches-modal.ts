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

export const BranchesModalMount = Mount.make(
  "BranchesModalMount",
  {
    args: {
      boxName: Schema.String,
      ownerHandle: Schema.String,
    },
  },
  (el: HTMLElement, rawArgs) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const boxName = String(rawArgs.boxName || "");
        const ownerHandle = String(rawArgs.ownerHandle || "spore");
        const cleanups: Array<() => void> = [];
        const modal = document.getElementById("shell-branches-modal");
        const countEl = document.getElementById("branches-pill-count");
        const listEl = document.getElementById("branches-modal-list");
        const metaEl = document.getElementById("branches-modal-meta");
        const searchEl = document.getElementById("branches-modal-search") as HTMLInputElement | null;
        const forkInput = document.getElementById("branches-fork-name") as HTMLInputElement | null;
        const forkBtn = document.getElementById("btn-branches-fork") as HTMLButtonElement | null;
        const syncRepoInput = document.getElementById("branches-sync-repo") as HTMLInputElement | null;
        const syncTokenInput = document.getElementById("branches-sync-token") as HTMLInputElement | null;
        const syncBtn = document.getElementById("btn-branches-sync") as HTMLButtonElement | null;
        const statusEl = document.getElementById("branches-modal-status");
        const closeBtn = document.getElementById("btn-branches-close");
        const backdrop = document.getElementById("shell-branches-backdrop");
        const parentTrail = document.getElementById("branches-parent-trail");
        const parentBanner = document.getElementById("branches-parent-link") as HTMLAnchorElement | null;
        const leafLabel = document.getElementById("shell-breadcrumb-leaf");
        const toggleActionsBtn = document.getElementById("btn-branches-toggle-actions");
        const actionsDrawer = document.getElementById("branches-actions-drawer");

        let payload: BranchesPayload | null = null;
        let activeFilter = "all";

        const setStatus = (msg: string, isErr = false) => {
          if (!statusEl) {return;}
          statusEl.textContent = msg;
          statusEl.className = isErr
            ? "px-4 py-1.5 text-[11px] font-mono text-[var(--sp-danger)] border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] empty:hidden shrink-0"
            : "px-4 py-1.5 text-[11px] font-mono text-[var(--sp-text-muted)] border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] empty:hidden shrink-0";
        };

        const renderList = () => {
          if (!listEl) {return;}
          listEl.textContent = "";
          if (!payload) {
            const d = document.createElement("div");
            d.className = "py-10 text-center text-xs text-[var(--sp-text-muted)]";
            d.textContent = "Loading branches…";
            listEl.append(d);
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
            metaEl.textContent =
              items.length === payload.totalBranches
                ? String(payload.totalBranches)
                : `${items.length} / ${payload.totalBranches}`;
          }

          if (items.length === 0) {
            const d = document.createElement("div");
            d.className = "py-10 text-center text-xs text-[var(--sp-text-muted)]";
            d.textContent =
              payload.totalBranches === 0
                ? "No branches yet. Click + New to create or sync."
                : "No branches match this filter.";
            listEl.append(d);
            return;
          }

          const routeOwner = ownerHandle && ownerHandle !== "spore" ? ownerHandle : "";
          const resolvedHandle = routeOwner || payload.ownerHandle || "spore";
          for (const it of items) {
            const statusText = statusTextForItem(it);
            const isCurrent = it.box === boxName;
            const row = document.createElement("a");
            row.href = `/${encodeURIComponent(resolvedHandle)}/${encodeURIComponent(it.box)}`;
            row.className = isCurrent
              ? "grid grid-cols-[36px_minmax(0,1fr)] items-center border-b border-[var(--sp-hairline)] last:border-b-0 bg-[var(--sp-surface)] hover:bg-[var(--sp-hover)] transition-colors no-underline text-inherit"
              : "grid grid-cols-[36px_minmax(0,1fr)] items-center border-b border-[var(--sp-hairline)] last:border-b-0 hover:bg-[var(--sp-hover)] transition-colors no-underline text-inherit";

            const dotCell = document.createElement("div");
            dotCell.className = "flex items-center justify-center self-stretch border-r border-[var(--sp-hairline)]/70";
            const dot = document.createElement("span");
            dot.className = `w-2 h-2 rounded-full ${dotColorClassForItem(it)}`;
            dot.title = statusText;
            dot.setAttribute("aria-label", statusText);
            dotCell.append(dot);

            const branchCell = document.createElement("div");
            branchCell.className = "min-w-0 px-3.5 py-2.5 flex flex-col gap-0.5";

            const title = document.createElement("span");
            title.className = "text-[13px] font-medium text-[var(--sp-text)] truncate";
            title.textContent = it.title;

            const subParts = [statusText];
            if (it.author) {subParts.push(`@${it.author}`);}
            subParts.push(it.box);
            if (isCurrent) {subParts.push("current");}

            const sub = document.createElement("span");
            sub.className = "text-[11px] font-mono text-[var(--sp-text-muted)] truncate";
            sub.textContent = subParts.join(" · ");

            branchCell.append(title);
            branchCell.append(sub);

            row.append(dotCell);
            row.append(branchCell);
            listEl.append(row);
          }
        };

        const loadBranches = async (force = false) => {
          try {
            const branchUrl = `/api/boxes/${encodeURIComponent(boxName)}/branches`;
            if (force) {invalidateDedupedGet(branchUrl);}
            const res = await fetchJsonDeduped<BranchesPayload>(branchUrl, {
              credentials: "same-origin",
              cache: "no-store",
            });
            if (!res.ok) {return;}
            const data = res.data;
            if (!data || !data.ok) {return;}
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
                const routeOwner = ownerHandle && ownerHandle !== "spore" ? ownerHandle : "";
                const targetOwner = routeOwner || data.ownerHandle || "spore";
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
          } catch {}
        };

        if (toggleActionsBtn && actionsDrawer) {
          const onToggleActions = () => {
            const nextOpen = actionsDrawer.hidden;
            actionsDrawer.hidden = !nextOpen;
            toggleActionsBtn.setAttribute("aria-expanded", nextOpen ? "true" : "false");
          };
          toggleActionsBtn.addEventListener("click", onToggleActions);
          cleanups.push(() => toggleActionsBtn.removeEventListener("click", onToggleActions));
        }

        const openModal = () => {
          if (!modal) {return;}
          modal.classList.remove("hidden");
          void loadBranches();
        };

        const closeModal = () => {
          if (!modal) {return;}
          modal.classList.add("hidden");
        };

        const onTrigger = () => {
          openModal();
        };
        el.addEventListener("click", onTrigger);
        cleanups.push(() => {
          el.removeEventListener("click", onTrigger);
        });

        if (closeBtn) {
          closeBtn.addEventListener("click", closeModal);
          cleanups.push(() => closeBtn.removeEventListener("click", closeModal));
        }
        if (backdrop) {
          backdrop.addEventListener("click", closeModal);
          cleanups.push(() => backdrop.removeEventListener("click", closeModal));
        }
        const onKey = (ev: KeyboardEvent) => {
          if (ev.key === "Escape" && modal && !modal.classList.contains("hidden")) {
            closeModal();
          }
        };
        document.addEventListener("keydown", onKey);
        cleanups.push(() => document.removeEventListener("keydown", onKey));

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
            activeFilter = btn.getAttribute("data-branch-filter") || "all";
            for (const b of filterButtons) {
              b.setAttribute("aria-pressed", b === btn ? "true" : "false");
            }
            renderList();
          };
          btn.addEventListener("click", onFilter);
          cleanups.push(() => btn.removeEventListener("click", onFilter));
        }

        if (forkBtn) {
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
                setStatus(`Created ${d.box || rawName}`);
                await loadBranches();
              }
            } catch (err) {
              setStatus(String(err), true);
            } finally {
              forkBtn.disabled = false;
            }
          };
          const onForkClick = () => {
            void doFork();
          };
          forkBtn.addEventListener("click", onForkClick);
          cleanups.push(() => forkBtn.removeEventListener("click", onForkClick));
        }

        if (syncBtn) {
          const doSync = async () => {
            const repo = (syncRepoInput?.value || payload?.repoSlug || "").trim();
            if (!repo) {
              setStatus("Enter owner/repo (e.g. cloudflare/mcp)", true);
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
                setStatus(`Synced ${d.summary?.totalBranches ?? 0} branches in ${d.durationMs ?? 0}ms`);
                await loadBranches();
              }
            } catch (err) {
              setStatus(String(err), true);
            } finally {
              syncBtn.disabled = false;
            }
          };
          const onSyncClick = () => {
            void doSync();
          };
          syncBtn.addEventListener("click", onSyncClick);
          cleanups.push(() => syncBtn.removeEventListener("click", onSyncClick));
        }

        void loadBranches();
        return () => {
          for (const fn of cleanups) {fn();}
        };
      }),
      (cleanup) => Effect.sync(() => cleanup())
    ).pipe(Effect.as(Component.noop))
);
