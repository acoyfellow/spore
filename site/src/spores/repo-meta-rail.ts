import { previewFor,repoPath } from "../../../shared/canonical-route.mjs";
import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";
import { fetchJsonDeduped, invalidateDedupedGet } from "../app/fetch-dedupe";
import { buildRepoCosm2Wire, renderCosm2StatusElement } from "./cosm2";
import { verifyReceipt } from "./prove-verify";
import type { ProveReceiptRecord, VerifyReceiptResult } from "./prove-verify";

interface BoxMetaPayload {
  ok?: boolean;
  box?: {
    name?: string;
    description?: string;
    image?: string;
    visibility?: string;
    stars?: number;
    forks?: number;
    starred?: boolean;
    forkedFrom?: string;
    labTags?: ReadonlyArray<string>;
    createdAt?: string;
    updatedAt?: string;
    proveReceipt?: ProveReceiptRecord | null;
  };
}

interface GitStatusPayload {
  ok?: boolean;
  backend?: string;
  defaultBranch?: string;
  remote?: string;
  commits?: ReadonlyArray<{ hash?: string; message?: string; author?: { name?: string; timestamp?: number | string } }>;
}

const STAR_PATH =
  "M8 1.5l1.95 3.95 4.35.63-3.15 3.07.74 4.35L8 11.45 4.11 13.5l.74-4.35L1.7 6.08l4.35-.63L8 1.5z";
const COPY_PATH = "M5.5 2.5h7a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zm-2 3v7a1 1 0 0 0 1 1h7";
const CHECK_PATH = "M3.25 8.5 6.5 11.75 12.75 4.5";
const CLOCK_PATH = "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2Zm0 3v3.25l2.25 1.25";

export function buildAgentInstructionText(opts: {
  origin: string;
  boxName?: string;
  repoSlug?: string;
  readOnly?: boolean;
  canonicalPath?: string;
}): string {
  const origin = (opts.origin || "https:" + String.fromCharCode(47, 47) + "spore.customer0.dev").replace(/\/+$/, "");
  const box = String(opts.boxName || "demo").trim() || "demo";
  const pageUrl = opts.canonicalPath
    ? `${origin}${opts.canonicalPath}`
    : opts.repoSlug
      ? `${origin}/${opts.repoSlug}`
      : `${origin}/spore/${encodeURIComponent(box)}`;
  const mcpUrl = `${origin}/mcp?box=${encodeURIComponent(box)}`;
  if (opts.readOnly) {
    return [
      `This is a read-only Spore preview: ${pageUrl}`,
      `Connect MCP ${mcpUrl} to read files and run commands. Changes won't be saved.`,
    ].join("\n");
  }
  const cloneUrl = `${pageUrl}.git`;
  return [
    `This project is on Spore: ${pageUrl}`,
    `Connect the MCP server ${mcpUrl} (or clone ${cloneUrl}).`,
    "Work on a new branch, keep checks green, and tell me when it's ready for review.",
  ].join("\n");
}

export const CopyAgentInstructionMount = Mount.make(
  "CopyAgentInstructionMount",
  {
    args: {
      boxName: Schema.String,
      repoSlug: Schema.String,
      label: Schema.String,
    },
  },
  (host: HTMLElement, args: { readonly boxName: string; readonly repoSlug: string; readonly label: string }) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const label = args.label || "Copy Agent Instruction";
        const popoverId = `${host.id || "agent-instruction"}-popover`;
        const instructionText = () =>
          buildAgentInstructionText({
            origin: typeof window !== "undefined" ? window.location.origin : "",
            boxName: args.boxName,
            repoSlug: args.repoSlug,
          });

        host.textContent = "";
        host.classList.add("sp-agent-trigger");
        host.setAttribute("aria-label", label);
        host.setAttribute("aria-haspopup", "dialog");
        host.setAttribute("aria-expanded", "false");
        host.setAttribute("aria-controls", popoverId);
        host.append(makeSvgIcon(COPY_PATH, { className: "w-3.5 h-3.5 shrink-0" }));

        const popover = document.createElement("div");
        popover.id = popoverId;
        popover.className = "sp-agent-popover";
        popover.setAttribute("role", "dialog");
        popover.setAttribute("aria-label", label);
        popover.hidden = true;

        const header = document.createElement("div");
        header.className = "sp-agent-popover-head";
        const title = document.createElement("span");
        title.textContent = "Agent instruction";
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "sp-btn sp-btn-primary sp-btn-xs inline-flex items-center gap-1";
        header.append(title, copyBtn);

        const preview = document.createElement("textarea");
        preview.className = "sp-agent-popover-text";
        preview.readOnly = true;
        preview.spellcheck = false;
        preview.rows = 5;
        preview.setAttribute("aria-label", "Agent instruction preview");

        popover.append(header, preview);
        document.body.append(popover);

        let open = false;
        let copied = false;
        let hideTimer: number | null = null;
        let copiedTimer: number | null = null;

        const renderCopyButton = () => {
          copyBtn.textContent = "";
          copyBtn.append(
            makeSvgIcon(copied ? CHECK_PATH : COPY_PATH, { className: "w-3 h-3 shrink-0" }),
            document.createTextNode(copied ? "Copied" : "Copy")
          );
        };

        const place = () => {
          const margin = 8;
          const rect = host.getBoundingClientRect();
          const viewportWidth = document.documentElement.clientWidth;
          const viewportHeight = window.innerHeight;
          const width = Math.min(360, viewportWidth - margin * 2);
          popover.style.width = `${width}px`;
          const left = Math.min(Math.max(margin, rect.right - width), viewportWidth - width - margin);
          const height = popover.offsetHeight;
          const below = rect.bottom + 6;
          const top = below + height > viewportHeight - margin && rect.top - 6 - height >= margin ? rect.top - 6 - height : below;
          popover.style.left = `${left}px`;
          popover.style.top = `${top}px`;
        };

        const cancelHide = () => {
          if (hideTimer !== null) {
            window.clearTimeout(hideTimer);
            hideTimer = null;
          }
        };

        const show = () => {
          cancelHide();
          if (open) {return;}
          open = true;
          preview.value = instructionText();
          popover.hidden = false;
          host.setAttribute("aria-expanded", "true");
          place();
        };

        const hide = () => {
          cancelHide();
          if (!open) {return;}
          open = false;
          popover.hidden = true;
          host.setAttribute("aria-expanded", "false");
        };

        const scheduleHide = () => {
          cancelHide();
          hideTimer = window.setTimeout(hide, 180);
        };

        const copy = () => {
          const text = instructionText();
          preview.value = text;
          if (navigator.clipboard?.writeText) {
            void navigator.clipboard.writeText(text);
          }
          copied = true;
          renderCopyButton();
          if (copiedTimer !== null) {window.clearTimeout(copiedTimer);}
          copiedTimer = window.setTimeout(() => {
            copied = false;
            renderCopyButton();
          }, 2000);
        };

        const onHostClick = () => {
          show();
          copy();
        };
        const onKeydown = (ev: KeyboardEvent) => {
          if (ev.key === "Escape" && open) {
            hide();
            host.focus();
          }
        };
        const onFocusOut = (ev: FocusEvent) => {
          const next = ev.relatedTarget;
          if (next instanceof Node && (host.contains(next) || popover.contains(next))) {return;}
          scheduleHide();
        };
        const onPointerDownOutside = (ev: PointerEvent) => {
          const target = ev.target;
          if (target instanceof Node && (host.contains(target) || popover.contains(target))) {return;}
          hide();
        };
        const onViewportChange = () => {
          if (open) {place();}
        };

        renderCopyButton();
        host.addEventListener("mouseenter", show);
        host.addEventListener("mouseleave", scheduleHide);
        host.addEventListener("focus", show);
        host.addEventListener("focusout", onFocusOut);
        host.addEventListener("click", onHostClick);
        popover.addEventListener("mouseenter", cancelHide);
        popover.addEventListener("mouseleave", scheduleHide);
        popover.addEventListener("focusout", onFocusOut);
        copyBtn.addEventListener("click", copy);
        document.addEventListener("keydown", onKeydown);
        document.addEventListener("pointerdown", onPointerDownOutside);
        window.addEventListener("resize", onViewportChange);
        window.addEventListener("scroll", onViewportChange, true);

        return () => {
          cancelHide();
          if (copiedTimer !== null) {window.clearTimeout(copiedTimer);}
          host.removeEventListener("mouseenter", show);
          host.removeEventListener("mouseleave", scheduleHide);
          host.removeEventListener("focus", show);
          host.removeEventListener("focusout", onFocusOut);
          host.removeEventListener("click", onHostClick);
          document.removeEventListener("keydown", onKeydown);
          document.removeEventListener("pointerdown", onPointerDownOutside);
          window.removeEventListener("resize", onViewportChange);
          window.removeEventListener("scroll", onViewportChange, true);
          popover.remove();
        };
      }),
      (cleanup) => Effect.sync(cleanup)
    ).pipe(Effect.as(Component.noop))
);

function makeSvgIcon(pathD: string, opts: { filled?: boolean; className?: string } = {}): Element {
  const ns = `http:${String.fromCharCode(47, 47)}www.w3.org/2000/svg`;
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", opts.className || "w-3.5 h-3.5 shrink-0");
  svg.setAttribute("fill", opts.filled ? "currentColor" : "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.4");
  svg.setAttribute("stroke-linejoin", "round");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", pathD);
  svg.append(path);
  return svg;
}

export const StarButtonMount = Mount.make(
  "StarButtonMount",
  { args: { boxName: Schema.String, ownerHandle: Schema.String } },
  (host: HTMLElement, args: { readonly boxName: string; readonly ownerHandle: string }) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const boxName = String(args.boxName || "").trim();
        if (!boxName) {return () => undefined;}
        let disposed = false;
        let starred = false;
        let stars = 0;
        let busy = false;

        const render = () => {
          if (disposed) {return;}
          host.textContent = "";
          host.setAttribute("aria-pressed", starred ? "true" : "false");
          host.setAttribute("title", starred ? "Unstar this spore" : "Star this spore");
          host.className = starred
            ? "sp-btn sp-btn-secondary sp-header-action border-[var(--sp-warn)]/40 bg-[var(--sp-warn)]/10 text-[var(--sp-text)]"
            : "sp-btn sp-btn-secondary sp-header-action";
          const icon = makeSvgIcon(STAR_PATH, {
            filled: starred,
            className: starred ? "w-4 h-4 shrink-0 text-amber-500" : "w-4 h-4 shrink-0 text-[var(--sp-text-subtle)]",
          });
          const label = document.createElement("span");
          label.textContent = starred ? "Starred" : "Star";
          const badge = document.createElement("span");
          badge.className =
            "px-1.5 py-0.5 rounded-full bg-[var(--sp-recessed)] text-[11px] font-mono text-[var(--sp-text-muted)] tabular-nums";
          badge.textContent = stars.toLocaleString("en-US");
          host.append(icon, label, badge);
        };

        const syncDetail = (next: { stars?: number; starred?: boolean; forks?: number }) => {
          if (typeof next.stars === "number") {stars = next.stars;}
          if (typeof next.starred === "boolean") {starred = next.starred;}
          render();
        };

        const onSyncEvent = (ev: Event) => {
          const detail = (ev as CustomEvent<{ boxName?: string; ownerHandle?:string; stars?: number; starred?: boolean }>).detail;
          if (detail?.boxName === boxName && detail.ownerHandle===args.ownerHandle) {
            syncDetail(detail);
          }
        };

        const onClick = () => {
          if (busy) {return;}
          busy = true;
          const prevStarred = starred;
          const prevStars = stars;
          starred = !prevStarred;
          stars = Math.max(0, prevStars + (starred ? 1 : -1));
          render();
          invalidateDedupedGet(`/api/boxes/${encodeURIComponent(boxName)}?owner=${encodeURIComponent(args.ownerHandle)}`);
          void fetch(`/api/boxes/${encodeURIComponent(boxName)}/star?owner=${encodeURIComponent(args.ownerHandle)}`, {
            method: "POST",
            credentials: "same-origin",
          })
            .then(async (res) => {
              const data = (await res.json().catch(() => ({}))) as {
                ok?: boolean;
                starred?: boolean;
                starCount?: number;
              };
              if (!res.ok || !data.ok) {
                starred = prevStarred;
                stars = prevStars;
              } else {
                starred = Boolean(data.starred);
                stars = Number(data.starCount ?? stars);
              }
              render();
              window.dispatchEvent(
                new CustomEvent("spore:box-meta-sync", {
                  detail: { boxName,ownerHandle:args.ownerHandle, stars, starred },
                })
              );
            })
            .catch(() => {
              starred = prevStarred;
              stars = prevStars;
              render();
            })
            .finally(() => {
              busy = false;
            });
        };

        host.addEventListener("click", onClick);
        window.addEventListener("spore:box-meta-sync", onSyncEvent);
        render();

        void fetchJsonDeduped<BoxMetaPayload>(`/api/boxes/${encodeURIComponent(boxName)}?owner=${encodeURIComponent(args.ownerHandle)}`, { credentials: "same-origin" })
          .then((res) => (res.ok ? res.data : null))
          .then((data) => {
            if (disposed || !data?.box) {return;}
            stars = Number(data.box.stars ?? 0);
            starred = Boolean(data.box.starred);
            render();
            window.dispatchEvent(
              new CustomEvent("spore:box-meta-sync", {
                detail: {
                  boxName,ownerHandle:args.ownerHandle,
                  stars,
                  starred,
                  forks: Number(data.box.forks ?? 0),
                  forkedFrom: data.box.forkedFrom || "",
                  description: data.box.description || "",
                  image: data.box.image || "",
                  labTags: data.box.labTags || [],
                },
              })
            );
          })
          .catch(() => undefined);

        return () => {
          disposed = true;
          host.removeEventListener("click", onClick);
          window.removeEventListener("spore:box-meta-sync", onSyncEvent);
        };
      }),
      (cleanup) => Effect.sync(cleanup)
    ).pipe(Effect.as(Component.noop))
);

export const LatestCommitBarMount = Mount.make(
  "LatestCommitBarMount",
  {
    args: {
      boxName: Schema.String,
      ownerHandle: Schema.String,
      stepCount: Schema.Number,
      itemCount: Schema.Number,
    },
  },
  (node: HTMLElement, args) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        let disposed = false;

        const fmtRelative = (ts?: number | string) => {
          const ms = typeof ts === "number" ? (ts < 1e12 ? ts * 1000 : ts) : Date.parse(String(ts || ""));
          if (!Number.isFinite(ms) || ms <= 0) {return "";}
          const diffSec = Math.max(0, Math.round((Date.now() - ms) / 1000));
          if (diffSec < 60) {return "just now";}
          if (diffSec < 3600) {return `${Math.floor(diffSec / 60)}m ago`;}
          if (diffSec < 86400) {return `${Math.floor(diffSec / 3600)}h ago`;}
          return `${Math.floor(diffSec / 86400)}d ago`;
        };

        const renderBar = (payload?: {
          author?: string;
          message?: string;
          hash?: string;
          timestamp?: number | string;
          commitCount?: number;
        }) => {
          if (disposed) {return;}
          node.textContent = "";

          const left = document.createElement("div");
          left.className = "flex items-center gap-2 min-w-0";

          const avatar = document.createElement("span");
          avatar.className = "w-5 h-5 rounded-full bg-[var(--sp-accent-tint)] border border-[var(--sp-accent-border)] text-[var(--sp-accent)] text-[10px] font-mono font-semibold inline-flex items-center justify-center shrink-0 uppercase";
          const authorName = payload?.author || args.ownerHandle;
          avatar.textContent = authorName.slice(0, 1);

          const authorEl = document.createElement("span");
          authorEl.className = "font-semibold text-[var(--sp-text)] shrink-0";
          authorEl.textContent = authorName;

          const msgEl = document.createElement("span");
          msgEl.className = "text-[var(--sp-text-subtle)] truncate";
          msgEl.textContent = payload?.message || `Latest workspace snapshot · step #${args.stepCount}`;

          const checkEl = document.createElement("span");
          checkEl.className = "inline-flex items-center text-[var(--sp-accent)] shrink-0";
          checkEl.title = "Verified DO workspace";
          checkEl.append(makeSvgIcon(CHECK_PATH, { className: "w-3.5 h-3.5 shrink-0" }));

          left.append(avatar, authorEl, msgEl, checkEl);

          const right = document.createElement("div");
          right.className = "flex items-center gap-2.5 shrink-0 text-[11px] font-mono text-[var(--sp-text-muted)] tabular-nums";

          if (payload?.hash) {
            const shaEl = document.createElement("span");
            shaEl.className = "text-[var(--sp-text-subtle)]";
            const rel = fmtRelative(payload.timestamp);
            shaEl.textContent = rel ? `${payload.hash.slice(0, 7)} · ${rel}` : payload.hash.slice(0, 7);
            right.append(shaEl);
          }

          const countBtn = document.createElement("button");
          countBtn.type = "button";
          countBtn.className = "inline-flex items-center gap-1 min-h-6 px-1.5 rounded font-medium text-[var(--sp-text)] hover:bg-[var(--sp-hover)] cursor-pointer transition-colors";
          countBtn.append(
            makeSvgIcon(CLOCK_PATH, { className: "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]" }),
            document.createTextNode(
              payload?.commitCount
                ? `${payload.commitCount.toLocaleString("en-US")} ${payload.commitCount === 1 ? "Commit" : "Commits"}`
                : `${args.itemCount.toLocaleString("en-US")} ${args.itemCount === 1 ? "item" : "items"}`
            )
          );
          countBtn.addEventListener("click", () => {
            document.getElementById("btn-shell-settings")?.click();
          });
          right.append(countBtn);

          node.append(left, right);
        };

        renderBar();

        void fetchJsonDeduped<{
          ok?: boolean;
          commits?: ReadonlyArray<{ hash?: string; message?: string; author?: { name?: string; timestamp?: number | string } }>;
        }>(`/api/boxes/${encodeURIComponent(args.boxName)}/git?limit=20&owner=${encodeURIComponent(args.ownerHandle)}`, { credentials: "same-origin" })
          .then((r) => (r.ok ? r.data : null))
          .then((data) => {
            if (disposed || !data?.ok || !Array.isArray(data.commits) || data.commits.length === 0) {return;}
            const head = data.commits[0];
            renderBar({
              author: head.author?.name || args.ownerHandle,
              message: String(head.message || "").split("\n")[0] || "Initial snapshot",
              hash: head.hash || "",
              timestamp: head.author?.timestamp,
              commitCount: data.commits.length,
            });
          })
          .catch(() => undefined);

        return () => {
          disposed = true;
        };
      }),
      (cleanup) => Effect.sync(cleanup)
    ).pipe(Effect.as(Component.noop))
);

export const RepoMetaRailMount = Mount.make(
  "RepoMetaRailMount",
  {
    args: {
      boxName: Schema.String,
      ownerHandle: Schema.String,
      parentRepo: Schema.String,
      displayName: Schema.String,
      description: Schema.String,
      runtime: Schema.String,
      visibility: Schema.String,
      fileCount: Schema.Number,
      readmeName: Schema.String,
      langsJson: Schema.String,
      previewMode: Schema.String,
    },
  },
  (
    host: HTMLElement,
    args: {
      readonly boxName: string;
      readonly ownerHandle: string;
      readonly parentRepo: string;
      readonly displayName: string;
      readonly description: string;
      readonly runtime: string;
      readonly visibility: string;
      readonly fileCount: number;
      readonly readmeName: string;
      readonly langsJson: string;
      readonly previewMode: string;
    }
  ) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const boxName = String(args.boxName || "").trim();
        if (!boxName) {return () => undefined;}
        let disposed = false;

        const state = {
          description: args.description || "",
          runtime: args.runtime || "linux-do",
          visibility: args.visibility || "private",
          stars: 0,
          forks: 0,
          starred: false,
          forkedFrom: "",
          tags: [] as string[],
          gitBackend: "cloudflare-artifacts",
          defaultBranch: "main",
          updatedAt: "",
          latestCommit: null as { hash: string; message: string; author: string; timestamp?: number | string } | null,
          proveReceipt: null as ProveReceiptRecord | null,
          proveResult: null as VerifyReceiptResult | null,
          copiedClone: false,
          copiedAgent: false,
        };

        let langs: Array<{ label: string; pct: number; color: string }> = [];
        try {
          const parsed = JSON.parse(args.langsJson || "[]") as Array<{ label: string; pct: number; color: string }>;
          if (Array.isArray(parsed)) {langs = parsed;}
        } catch {}

        const render = () => {
          if (disposed) {return;}
          host.textContent = "";

          const canonicalEntityId = args.boxName.startsWith("lab-")
            ? `spore:${args.boxName.slice(4)}`
            : `box:${args.boxName}`;
          const aboutSec = document.createElement("section");
          aboutSec.setAttribute("data-scout-canonical-entity", canonicalEntityId);
          aboutSec.className = "flex flex-col gap-3 pb-4 border-b border-[var(--sp-hairline)]";

          const aboutTitle = document.createElement("h2");
          aboutTitle.className = "text-[13px] font-semibold text-[var(--sp-text)]";
          aboutTitle.textContent = "About";
          aboutSec.append(aboutTitle);

          const descEl = document.createElement("p");
          descEl.setAttribute("data-scout-canonical-field", "description");
          descEl.className = "text-[13px] leading-relaxed text-[var(--sp-text-subtle)]";
          descEl.textContent =
            state.description ||
            (args.parentRepo
              ? `Branch of ${args.ownerHandle}/${args.parentRepo}.`
              : `Live Git repository with a workspace and instant preview.`);
          aboutSec.append(descEl);

          if (args.parentRepo || state.forkedFrom) {
            const [originOwner,originSlug] = args.parentRepo ? [args.ownerHandle,args.parentRepo] : state.forkedFrom.split("/");
            const originLink = document.createElement("a");
            originLink.href = repoPath(originOwner,originSlug);
            originLink.className =
              "inline-flex items-center gap-1.5 min-h-6 text-[12px] font-mono text-[var(--sp-accent)] hover:underline";
            originLink.textContent = args.parentRepo
              ? `Branch of ${args.ownerHandle}/${args.parentRepo}`
              : `Forked from ${state.forkedFrom}`;
            aboutSec.append(originLink);
          }

          const pillWrap = document.createElement("div");
          pillWrap.className = "flex flex-wrap gap-1.5";
          const cleanTags = state.tags
            .filter(
              (t) =>
                !t.startsWith("parent:") &&
                !t.startsWith("forked:") &&
                !t.startsWith("repo:") &&
                !t.startsWith("cow:") &&
                !t.startsWith("source:") &&
                !t.startsWith("kind:") &&
                !t.startsWith("lane:") &&
                !t.startsWith("verdict:")
            )
            .map((t) => (t.startsWith("runtime:") ? t.slice("runtime:".length) : t));
          const uniqueTags = Array.from(new Set(cleanTags)).slice(0, 6);
          for (const tag of uniqueTags) {
            const pill = document.createElement("span");
            pill.className =
              "px-2 py-0.5 rounded-full text-[11px] font-mono bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] border border-[var(--sp-accent-border)]";
            pill.textContent = tag;
            pillWrap.append(pill);
          }
          if (uniqueTags.length > 0) {aboutSec.append(pillWrap);}

          const rows = document.createElement("div");
          rows.className = "flex flex-col gap-1.5 pt-1 text-[12.5px] text-[var(--sp-text-subtle)]";

          const addStatRow = (label: string, opts: { onClick?: () => void; accent?: boolean } = {}) => {
            if (opts.onClick) {
              const btn = document.createElement("button");
              btn.type = "button";
              btn.className =
                "w-full min-h-7 px-1 -mx-1 rounded-md flex items-center gap-2 text-left text-[12.5px] text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:bg-[var(--sp-hover)] cursor-pointer transition-colors";
              btn.textContent = label;
              btn.onclick = opts.onClick;
              rows.append(btn);
            } else {
              const div = document.createElement("div");
              div.className = "min-h-7 flex items-center gap-2 text-[12.5px] text-[var(--sp-text-subtle)]";
              div.textContent = label;
              rows.append(div);
            }
          };

          if (args.readmeName) {
            addStatRow(`Readme · ${args.readmeName}`, {
              onClick: () => {
                document.getElementById("shell-readme-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
              },
            });
          }
          addStatRow(`${state.stars.toLocaleString("en-US")} ${state.stars === 1 ? "star" : "stars"}`, {
            onClick: () => {
              document.getElementById("btn-shell-star")?.click();
            },
          });
          addStatRow(`${state.forks.toLocaleString("en-US")} ${state.forks === 1 ? "fork" : "forks"}`, {
            onClick: () => {
              document.getElementById("btn-shell-fork")?.click();
            },
          });
          addStatRow(`${args.fileCount.toLocaleString("en-US")} files · ${state.visibility}`);
          aboutSec.append(rows);
          host.append(aboutSec);

          const liveSec = document.createElement("section");
          liveSec.className = "flex flex-col gap-1.5 py-4 border-b border-[var(--sp-hairline)]";
          const liveHead = document.createElement("div");
          liveHead.className = "flex items-center gap-2 text-[12.5px] font-medium text-[var(--sp-text)]";
          const liveDot = document.createElement("span");
          liveDot.className = "w-2 h-2 rounded-full bg-emerald-500 shrink-0";
          const liveLabel = document.createElement("span");
          liveLabel.textContent = boxName.startsWith("ext--") ? "Preview · read-only" : "Live";
          liveHead.append(liveDot, liveLabel);
          liveSec.append(liveHead);

          const appLink = document.createElement("a");
          const preview = previewFor(args.ownerHandle,args.displayName,args.parentRepo);
          if (preview) {appLink.href = preview;}
          appLink.target = "_blank";
          appLink.rel = "noopener noreferrer";
          appLink.className = "inline-flex items-center min-h-6 text-[12px] font-mono text-[var(--sp-accent)] hover:underline truncate";
          appLink.textContent = `${preview} ↗`;
          if (preview) {liveSec.append(appLink);}

          if (args.previewMode) {
            const modeRow = document.createElement("div");
            modeRow.id = "repo-preview-runtime-mode";
            modeRow.className = "text-[11px] font-mono text-[var(--sp-text-muted)] pt-0.5";
            modeRow.textContent = args.previewMode;
            liveSec.append(modeRow);
          }

          if (state.latestCommit) {
            const commitLine = document.createElement("div");
            commitLine.className = "text-[11.5px] font-mono text-[var(--sp-text-muted)] truncate pt-1";
            commitLine.textContent = `${state.latestCommit.hash.slice(0, 7)} · ${state.latestCommit.message}`;
            liveSec.append(commitLine);
          }
          host.append(liveSec);

          const cosmSec = document.createElement("section");
          cosmSec.className = "flex flex-col gap-2 py-4 border-b border-[var(--sp-hairline)] min-w-0";
          const fmtAge = (ts?: number | string) => {
            const ms = typeof ts === "number" ? (ts < 1e12 ? ts * 1000 : ts) : Date.parse(String(ts || ""));
            if (!Number.isFinite(ms) || ms <= 0) {return "none";}
            const d = Math.max(0, Math.round((Date.now() - ms) / 1000));
            if (d < 60) {return "now";}
            if (d < 3600) {return `${Math.floor(d / 60)}m`;}
            if (d < 86400) {return `${Math.floor(d / 3600)}h`;}
            return `${Math.floor(d / 86400)}d`;
          };
          const verifyStatus = state.proveResult
            ? state.proveResult.ok
              ? "PASS"
              : state.proveResult.code
            : state.proveReceipt
              ? "attached"
              : "none";
          try {
            const wire = buildRepoCosm2Wire({
              visibility: state.visibility,
              branch: state.defaultBranch,
              headSha: state.latestCommit?.hash,
              lastPush: fmtAge(state.latestCommit?.timestamp ?? state.updatedAt),
              verifyStatus,
            });
            cosmSec.append(renderCosm2StatusElement(wire, { hasProveReceipt: Boolean(state.proveReceipt) }));
          } catch {}

          if (state.proveReceipt) {
            const rec = state.proveReceipt;
            const rId = rec.receipt?.id || rec.receiptId || "";
            const rUrl = rec.receiptUrl || (rId ? `https://prove.customer0.dev/r/${encodeURIComponent(rId)}` : "");
            const badge = document.createElement("div");
            badge.className = "rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-surface)] px-2.5 py-2 flex flex-col gap-1 min-w-0";
            badge.setAttribute("data-prove-receipt-badge", "1");

            const topRow = document.createElement("div");
            topRow.className = "flex items-center justify-between gap-2 text-[11px] font-mono min-w-0";
            const statusPill = document.createElement("span");
            if (state.proveResult?.ok) {
              statusPill.className = "font-semibold text-emerald-500 tabular-nums truncate";
              const ctrl = state.proveResult.controls;
              statusPill.textContent = `prove PASS · ${state.proveResult.verifyMs.toFixed(2)} ms${ctrl ? ` · ${ctrl.caught}/${ctrl.planted}` : ""}`;
            } else if (state.proveResult && !state.proveResult.ok) {
              statusPill.className = "font-semibold text-rose-500 truncate";
              statusPill.textContent = `prove ${state.proveResult.code}`;
            } else {
              statusPill.className = "font-medium text-[var(--sp-text-subtle)] truncate";
              statusPill.textContent = "prove.receipt.v1 · unverified";
            }
            topRow.append(statusPill);

            if (rUrl) {
              const link = document.createElement("a");
              link.href = rUrl;
              link.target = "_blank";
              link.rel = "noopener noreferrer";
              link.className = "text-[11px] font-mono text-[var(--sp-accent)] hover:underline truncate";
              link.textContent = rId ? `r/${rId} ↗` : "receipt ↗";
              topRow.append(link);
            }
            badge.append(topRow);
            cosmSec.append(badge);
          }
          host.append(cosmSec);

          if (langs.length > 0) {
            const langSec = document.createElement("section");
            langSec.className = "flex flex-col gap-2.5 pt-4";
            const langTitle = document.createElement("h2");
            langTitle.className = "text-[13px] font-semibold text-[var(--sp-text)]";
            langTitle.textContent = "Languages";
            langSec.append(langTitle);

            const bar = document.createElement("div");
            bar.className = "h-2 w-full rounded-full overflow-hidden flex gap-0.5 bg-[var(--sp-recessed)]";
            for (const l of langs) {
              const seg = document.createElement("div");
              seg.style.width = `${Math.max(2, l.pct)}%`;
              seg.style.background = l.color;
              seg.title = `${l.label} ${l.pct}%`;
              bar.append(seg);
            }
            langSec.append(bar);

            const legend = document.createElement("div");
            legend.className = "flex flex-wrap gap-x-3 gap-y-1.5 text-[11.5px]";
            for (const l of langs) {
              const item = document.createElement("span");
              item.className = "inline-flex items-center gap-1.5 text-[var(--sp-text-subtle)]";
              const dot = document.createElement("span");
              dot.className = "w-2 h-2 rounded-full shrink-0";
              dot.style.background = l.color;
              const name = document.createElement("span");
              name.className = "font-medium text-[var(--sp-text)]";
              name.textContent = l.label;
              const pct = document.createElement("span");
              pct.className = "font-mono text-[11px] text-[var(--sp-text-muted)] tabular-nums";
              pct.textContent = `${l.pct}%`;
              item.append(dot, name, pct);
              legend.append(item);
            }
            langSec.append(legend);
            host.append(langSec);
          }
        };

        const onSync = (ev: Event) => {
          const detail = (
            ev as CustomEvent<{
              boxName?: string;
              ownerHandle?:string;
              stars?: number;
              starred?: boolean;
              forks?: number;
              forkedFrom?: string;
              description?: string;
              image?: string;
              labTags?: ReadonlyArray<string>;
            }>
          ).detail;
          if (detail?.boxName !== boxName || detail.ownerHandle!==args.ownerHandle) {return;}
          if (typeof detail.stars === "number") {state.stars = detail.stars;}
          if (typeof detail.starred === "boolean") {state.starred = detail.starred;}
          if (typeof detail.forks === "number") {state.forks = detail.forks;}
          if (typeof detail.forkedFrom === "string") {state.forkedFrom = detail.forkedFrom;}
          if (typeof detail.description === "string" && detail.description) {state.description = detail.description;}
          if (typeof detail.image === "string" && detail.image) {state.runtime = detail.image;}
          if (Array.isArray(detail.labTags)) {state.tags = [...detail.labTags];}
          render();
        };

        window.addEventListener("spore:box-meta-sync", onSync);
        render();

        void fetchJsonDeduped<BoxMetaPayload>(`/api/boxes/${encodeURIComponent(boxName)}?owner=${encodeURIComponent(args.ownerHandle)}`, { credentials: "same-origin" })
          .then((res) => (res.ok ? res.data : null))
          .then((data) => {
            if (disposed || !data?.box) {return;}
            state.stars = Number(data.box.stars ?? state.stars);
            state.forks = Number(data.box.forks ?? state.forks);
            state.starred = Boolean(data.box.starred);
            state.forkedFrom = data.box.forkedFrom || "";
            if (data.box.description) {state.description = data.box.description;}
            if (data.box.image) {state.runtime = data.box.image;}
            if (data.box.visibility) {state.visibility = data.box.visibility;}
            if (data.box.updatedAt) {state.updatedAt = data.box.updatedAt;}
            if (Array.isArray(data.box.labTags)) {state.tags = [...data.box.labTags];}
            if (data.box.proveReceipt) {
              state.proveReceipt = data.box.proveReceipt;
              if (data.box.proveReceipt.receipt && data.box.proveReceipt.publicKey) {
                void verifyReceipt(data.box.proveReceipt.receipt as unknown as Record<string, unknown>, {
                  publicKey: data.box.proveReceipt.publicKey,
                }).then((vr) => {
                  if (!disposed) {
                    state.proveResult = vr;
                    render();
                  }
                });
              }
            }
            render();
          })
          .catch(() => undefined);

        void fetchJsonDeduped<GitStatusPayload>(`/api/boxes/${encodeURIComponent(boxName)}/git?limit=20&owner=${encodeURIComponent(args.ownerHandle)}`, { credentials: "same-origin" })
          .then((res) => (res.ok ? res.data : null))
          .then((data) => {
            if (disposed || !data?.ok) {return;}
            state.gitBackend = data.backend || state.gitBackend;
            state.defaultBranch = data.defaultBranch || "main";
            const head = Array.isArray(data.commits) ? data.commits[0] : null;
            if (head?.hash) {
              state.latestCommit = {
                hash: String(head.hash),
                message: String(head.message || "").split("\n")[0] || "(commit)",
                author: String(head.author?.name || ""),
                timestamp: head.author?.timestamp,
              };
            }
            render();
          })
          .catch(() => undefined);

        return () => {
          disposed = true;
          window.removeEventListener("spore:box-meta-sync", onSync);
        };
      }),
      (cleanup) => Effect.sync(cleanup)
    ).pipe(Effect.as(Component.noop))
);

export const EjectRepoMount = Mount.make(
  "EjectRepoMount",
  {
    args: {
      buttonLabel: Schema.String,
    },
  },
  (host: HTMLElement, args: { readonly buttonLabel: string }) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        let disposed = false;
        let open = false;
        let busy = false;
        let source = "";
        let boxName = "";
        let statusText = "";
        let errorText = "";
        let resultUrl = "";
        let gitCmd = "";

        const render = () => {
          if (disposed) {return;}
          host.textContent = "";
          const wrap = document.createElement("div");
          wrap.className = "inline-flex flex-col gap-2";

          const toggleBtn = document.createElement("button");
          toggleBtn.type = "button";
          toggleBtn.id = "btn-eject-repo";
          toggleBtn.className = "sp-btn sp-btn-secondary sp-btn-xs font-mono";
          toggleBtn.textContent = open ? "Close Eject" : args.buttonLabel || "Eject from GitHub";
          toggleBtn.onclick = () => {
            open = !open;
            render();
          };
          wrap.append(toggleBtn);

          if (open) {
            const form = document.createElement("form");
            form.id = "form-eject-repo";
            form.className =
              "sp-surface p-3.5 rounded-xl border border-[var(--sp-hairline)] flex flex-col gap-2.5 max-w-md text-xs";

            const title = document.createElement("div");
            title.className = "font-semibold text-[var(--sp-text)]";
            title.textContent = "One-way eject into native Spore Git";

            const srcInput = document.createElement("input");
            srcInput.type = "text";
            srcInput.id = "input-eject-source";
            srcInput.placeholder = "owner/repo or https://github.com/owner/repo";
            srcInput.value = source;
            srcInput.className = "sp-input sp-input-sm font-mono text-xs w-full";
            srcInput.oninput = () => {
              source = srcInput.value;
            };

            const boxInput = document.createElement("input");
            boxInput.type = "text";
            boxInput.id = "input-eject-box";
            boxInput.placeholder = "Optional target spore name";
            boxInput.value = boxName;
            boxInput.className = "sp-input sp-input-sm font-mono text-xs w-full";
            boxInput.oninput = () => {
              boxName = boxInput.value;
            };

            const submit = document.createElement("button");
            submit.type = "submit";
            submit.id = "btn-submit-eject-repo";
            submit.disabled = busy;
            submit.className = "sp-btn sp-btn-primary sp-btn-xs font-mono self-start";
            submit.textContent = busy ? "Ejecting…" : "Eject once into Spore →";

            form.onsubmit = async (ev) => {
              ev.preventDefault();
              if (!source.trim()) {
                errorText = "Enter an owner/repo or repository URL.";
                render();
                return;
              }
              busy = true;
              errorText = "";
              statusText = "";
              resultUrl = "";
              gitCmd = "";
              render();
              try {
                const res = await fetch("/api/eject", {
                  method: "POST",
                  credentials: "same-origin",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({
                    source: source.trim(),
                    ...(boxName.trim() ? { box: boxName.trim() } : {}),
                  }),
                });
                const data = (await res.json()) as {
                  ok?: boolean;
                  error?: string;
                  repoUrl?: string;
                  filesImported?: number;
                  commands?: ReadonlyArray<string>;
                };
                if (!res.ok || !data.ok) {
                  errorText = data.error || "Eject failed (" + res.status + ")";
                } else {
                  statusText = "Ejected " + (data.filesImported || 0) + " files · zero GitHub sync dependency";
                  resultUrl = data.repoUrl || "";
                  gitCmd = Array.isArray(data.commands) ? data.commands[0] || "" : "";
                }
              } catch (err) {
                errorText = String((err as Error)?.message || err);
              } finally {
                if (!disposed) {
                  busy = false;
                  render();
                }
              }
            };

            form.append(title, srcInput, boxInput, submit);
            if (errorText) {
              const errEl = document.createElement("div");
              errEl.className = "text-[var(--sp-danger)] font-mono";
              errEl.textContent = errorText;
              form.append(errEl);
            }
            if (statusText) {
              const okEl = document.createElement("div");
              okEl.className = "text-[#15803d] dark:text-[#4ade80] font-mono";
              okEl.textContent = statusText;
              form.append(okEl);
            }
            if (resultUrl) {
              const link = document.createElement("a");
              link.href = resultUrl;
              link.className = "text-[var(--sp-accent)] font-mono underline";
              link.textContent = "Open ejected repo →";
              form.append(link);
            }
            if (gitCmd) {
              const pre = document.createElement("code");
              pre.className = "block p-2 rounded bg-[var(--sp-canvas)] border border-[var(--sp-hairline)] font-mono text-[11px] overflow-x-auto";
              pre.textContent = gitCmd;
              form.append(pre);
            }
            wrap.append(form);
          }

          host.append(wrap);
        };

        render();
        return () => {
          disposed = true;
        };
      }),
      (cleanup) => Effect.sync(cleanup)
    ).pipe(Effect.as(Component.noop))
);
