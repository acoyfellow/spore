import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";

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
  "quick-win": "Quick Win",
  "p0-bug": "P0 Bug",
  active: "Active",
  "stale-dirty": "Stale / Dirty",
  draft: "Draft",
};

function badgeClassForItem(item: BranchItem): string {
  if (item.verdict === "ci-failing" || item.verdict === "merge-conflict" || item.lane === "p0-bug") {
    return "px-2 py-0.5 rounded-full text-[10.5px] font-mono bg-[var(--sp-danger-tint)] text-[var(--sp-danger)] border border-[var(--sp-danger-border)]";
  }
  if (item.verdict === "likely-fixed" || item.lane === "quick-win") {
    return "px-2 py-0.5 rounded-full text-[10.5px] font-mono bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] border border-[var(--sp-accent-border)]";
  }
  if (item.lane === "stale-dirty") {
    return "px-2 py-0.5 rounded-full text-[10.5px] font-mono bg-[var(--sp-warn-tint)] text-[var(--sp-warn)] border border-[var(--sp-hairline)]";
  }
  return "px-2 py-0.5 rounded-full text-[10.5px] font-mono bg-[var(--sp-recessed)] text-[var(--sp-text-subtle)] border border-[var(--sp-hairline)]";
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
        const parentBanner = document.getElementById("branches-parent-link") as HTMLAnchorElement | null;
        const fullBoardLink = document.getElementById("branches-full-board") as HTMLAnchorElement | null;

        let payload: BranchesPayload | null = null;
        let activeFilter = "all";

        const setStatus = (msg: string, isErr = false) => {
          if (!statusEl) {return;}
          statusEl.textContent = msg;
          statusEl.className = isErr
            ? "text-[11px] font-mono text-[var(--sp-danger)]"
            : "text-[11px] font-mono text-[var(--sp-text-muted)]";
        };

        const renderList = () => {
          if (!listEl) {return;}
          listEl.textContent = "";
          if (!payload) {
            const d = document.createElement("div");
            d.className = "py-8 text-center text-xs text-[var(--sp-text-muted)]";
            d.textContent = "Loading branches…";
            listEl.append(d);
            return;
          }
          const q = (searchEl?.value || "").trim().toLowerCase();
          const items = (payload.items || []).filter((it) => {
            if (activeFilter === "pr" && it.kind !== "pr") {return false;}
            if (activeFilter === "issue" && it.kind !== "issue") {return false;}
            if (activeFilter === "quick-win" && it.lane !== "quick-win" && it.verdict !== "likely-fixed") {return false;}
            if (activeFilter === "p0-bug" && it.lane !== "p0-bug") {return false;}
            if (activeFilter === "stale-dirty" && it.lane !== "stale-dirty") {return false;}
            if (q) {
              const hay = `${it.number} ${it.title} ${it.box} ${it.author || ""} ${it.verdict || ""} ${it.lane || ""}`.toLowerCase();
              if (!hay.includes(q)) {return false;}
            }
            return true;
          });

          if (metaEl) {
            const baseShort = payload.baseSha ? payload.baseSha.slice(0, 10) : "";
            const pieces = [
              `${items.length} of ${payload.totalBranches} branches`,
              payload.repoSlug || payload.parentBox,
              baseShort ? `base ${baseShort} (${payload.baseFileCount} files, 0 B dup)` : "copy-on-write",
            ];
            metaEl.textContent = pieces.join(" · ");
          }

          if (items.length === 0) {
            const d = document.createElement("div");
            d.className = "py-8 text-center text-xs text-[var(--sp-text-muted)]";
            d.textContent =
              payload.totalBranches === 0
                ? "No CoW branches yet. Fork one above or sync a GitHub repo."
                : "No branches match the active filter.";
            listEl.append(d);
            return;
          }

          const resolvedHandle = payload.ownerHandle || ownerHandle || "spore";
          for (const it of items) {
            const row = document.createElement("div");
            row.className =
              "px-3 py-2.5 border-b border-[var(--sp-hairline)] last:border-b-0 flex flex-wrap items-center justify-between gap-2 hover:bg-[var(--sp-hover)] transition-colors";

            const left = document.createElement("div");
            left.className = "min-w-0 flex-1 flex flex-col gap-1";

            const top = document.createElement("div");
            top.className = "flex flex-wrap items-center gap-1.5";

            const kindBadge = document.createElement("span");
            kindBadge.className =
              "px-1.5 py-0.5 rounded font-mono text-[10.5px] font-semibold bg-[var(--sp-recessed)] text-[var(--sp-text)] border border-[var(--sp-hairline)]";
            kindBadge.textContent =
              it.kind === "pr" ? `PR #${it.number}` : it.kind === "issue" ? `Issue #${it.number}` : "Branch";
            top.append(kindBadge);

            const laneBadge = document.createElement("span");
            laneBadge.className = badgeClassForItem(it);
            let badgeText = LANE_LABEL[it.lane || ""] || it.verdict || "active";
            if (it.likelyFixedBy && it.likelyFixedBy.length > 0) {
              badgeText = `Fixed by #${it.likelyFixedBy[0].pr}`;
            } else if (it.failingChecks && it.failingChecks.length > 0) {
              badgeText = `CI Fail (${it.failingChecks.length})`;
            } else if (it.hasConflicts) {
              badgeText = typeof it.behindBy === "number" && it.behindBy > 0 ? `Conflict · ${it.behindBy} behind` : "Conflict";
            } else if (typeof it.behindBy === "number" && it.behindBy >= 30) {
              badgeText = `${it.behindBy} behind`;
            } else if (it.isDocsOnly) {
              badgeText = "Docs · Quick Win";
            } else if (it.isTestOnly) {
              badgeText = "Tests · Quick Win";
            }
            laneBadge.textContent = badgeText;
            top.append(laneBadge);

            const title = document.createElement("span");
            title.className = "text-xs font-medium text-[var(--sp-text)] break-words";
            title.textContent = it.title;
            top.append(title);

            const sub = document.createElement("div");
            sub.className = "text-[11px] font-mono text-[var(--sp-text-muted)] flex flex-wrap items-center gap-2";
            const metaBits = [it.box];
            if (it.author) {metaBits.push(`@${it.author}`);}
            if (it.linkedNumbers && it.linkedNumbers.length > 0) {
              metaBits.push(`links ${it.linkedNumbers.map((n) => `#${n}`).join(", ")}`);
            }
            sub.textContent = metaBits.join(" · ");

            left.append(top);
            left.append(sub);

            const actions = document.createElement("div");
            actions.className = "flex items-center gap-1.5 shrink-0";

            const openLink = document.createElement("a");
            openLink.href = `/${encodeURIComponent(resolvedHandle)}/${encodeURIComponent(it.box)}`;
            openLink.className = "sp-btn sp-btn-primary sp-btn-xs no-underline";
            openLink.textContent = it.box === boxName ? "Current" : "Open →";
            actions.append(openLink);

            const appLink = document.createElement("a");
            appLink.href = `/app/${encodeURIComponent(it.box)}/`;
            appLink.target = "_blank";
            appLink.rel = "noopener noreferrer";
            appLink.className = "sp-btn sp-btn-secondary sp-btn-xs no-underline";
            appLink.textContent = "App ↗";
            actions.append(appLink);

            if (it.htmlUrl) {
              const ghLink = document.createElement("a");
              ghLink.href = it.htmlUrl;
              ghLink.target = "_blank";
              ghLink.rel = "noopener noreferrer";
              ghLink.className = "sp-btn sp-btn-ghost sp-btn-xs no-underline";
              ghLink.textContent = "GitHub";
              actions.append(ghLink);
            }

            row.append(left);
            row.append(actions);
            listEl.append(row);
          }
        };

        const loadBranches = async () => {
          try {
            const res = await fetch(`/api/boxes/${encodeURIComponent(boxName)}/branches`, {
              credentials: "same-origin",
              cache: "no-store",
            });
            if (!res.ok) {return;}
            const data = (await res.json()) as BranchesPayload;
            if (!data || !data.ok) {return;}
            payload = data;
            if (countEl) {
              countEl.textContent = data.totalBranches > 0 ? String(data.totalBranches) : "";
              countEl.classList.toggle("hidden", data.totalBranches === 0);
            }
            if (syncRepoInput && data.repoSlug && !syncRepoInput.value) {
              syncRepoInput.value = data.repoSlug;
            }
            if (parentBanner) {
              if (data.isChildBranch && data.parentBox) {
                const targetOwner = data.ownerHandle || ownerHandle || "spore";
                parentBanner.href = `/${encodeURIComponent(targetOwner)}/${encodeURIComponent(data.parentBox)}`;
                parentBanner.textContent = `← Back to ${data.parentBox}`;
                parentBanner.hidden = false;
                parentBanner.classList.add("inline-flex");
              } else {
                parentBanner.hidden = true;
                parentBanner.classList.remove("inline-flex");
                parentBanner.textContent = "";
              }
            }
            if (fullBoardLink) {
              if (data.repoSlug) {
                fullBoardLink.href = `/triage/${data.repoSlug}`;
                fullBoardLink.hidden = false;
              } else {
                fullBoardLink.hidden = true;
              }
            }
            renderList();
          } catch {}
        };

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
            setStatus(`Forking CoW branch ${rawName} from ${sourceBox}…`);
            try {
              const res = await fetch("/api/swarm/fork", {
                method: "POST",
                credentials: "same-origin",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ sourceBox, branchName: rawName }),
              });
              const d = (await res.json()) as ForkApiResult;
              if (!res.ok || !d.ok) {
                setStatus(d.error || "Fork failed", true);
              } else {
                if (forkInput) {forkInput.value = "";}
                setStatus(`Forked ${d.box || rawName} (0 B base copied)`);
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
            setStatus(`Syncing ${repo} PRs & issues as CoW branches…`);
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
