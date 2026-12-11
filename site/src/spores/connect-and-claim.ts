import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";
import { buildAgentInstructionText } from "./repo-meta-rail";

type AgentClientId = "claude" | "cursor" | "codex" | "pi" | "other";

function buildAgentSnippet(client: AgentClientId, mcpUrl: string, displayName: string): string {
  const safeName = (displayName || "spore").replaceAll(/[^a-z0-9_-]/gi, "-").toLowerCase() || "spore";
  if (client === "claude") {
    return `claude mcp add --transport http ${safeName} ${mcpUrl}`;
  }
  if (client === "cursor") {
    return JSON.stringify({ mcpServers: { [safeName]: { url: mcpUrl } } }, null, 2);
  }
  if (client === "codex") {
    return `[mcp_servers.${safeName}]\nurl = "${mcpUrl}"`;
  }
  if (client === "pi") {
    return `pi --mcp-url "${mcpUrl}"`;
  }
  return mcpUrl;
}

function formatExpiryHours(expiresAt: string): string {
  const ms = Date.parse(expiresAt || "");
  if (!Number.isFinite(ms)) {
    return "24h";
  }
  const diff = Math.max(0, ms - Date.now());
  const hours = Math.max(1, Math.round(diff / 3_600_000));
  return `${hours}h`;
}

export const ConnectPopoverMount = Mount.make(
  "ConnectPopoverMount",
  {
    args: {
      boxName: Schema.String,
      ownerHandle: Schema.String,
      displayName: Schema.String,
      readOnly: Schema.Boolean,
      sourceCloneUrl: Schema.String,
      canonicalPath: Schema.String,
    },
  },
  (
    host: HTMLElement,
    args: {
      readonly boxName: string;
      readonly ownerHandle: string;
      readonly displayName: string;
      readonly readOnly: boolean;
      readonly sourceCloneUrl: string;
      readonly canonicalPath: string;
    }
  ) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        let disposed = false;
        let open = false;
        let tab: "agent" | "git" = "agent";
        let client: AgentClientId = "claude";
        let showReadOnlyAgent = !args.readOnly;
        let copiedKey = "";
        let copyTimer: number | null = null;

        try {
          const savedTab = localStorage.getItem("spore-connect-tab");
          if (savedTab === "agent" || savedTab === "git") {
            tab = savedTab;
          }
          const savedClient = localStorage.getItem("spore-connect-client") as AgentClientId | null;
          if (savedClient && ["claude", "cursor", "codex", "pi", "other"].includes(savedClient)) {
            client = savedClient;
          }
        } catch {}

        const setCopied = (key: string, text: string) => {
          void navigator.clipboard?.writeText(text);
          copiedKey = key;
          render();
          if (copyTimer !== null) {
            window.clearTimeout(copyTimer);
          }
          copyTimer = window.setTimeout(() => {
            copiedKey = "";
            render();
          }, 1500);
        };

        const onOutsideClick = (ev: MouseEvent) => {
          if (!open) {return;}
          if (!host.contains(ev.target as Node)) {
            open = false;
            render();
          }
        };

        const onKeyDown = (ev: KeyboardEvent) => {
          if (open && ev.key === "Escape") {
            open = false;
            render();
          }
        };

        const render = () => {
          if (disposed) {return;}
          host.textContent = "";
          host.className = "relative inline-flex items-center gap-1.5";

          const origin = typeof window !== "undefined" ? window.location.origin : "";
          const shareUrl = `${origin}${args.canonicalPath || `/${encodeURIComponent(args.ownerHandle)}/${encodeURIComponent(args.displayName)}`}`;
          const mcpUrl = `${origin}/mcp?box=${encodeURIComponent(args.boxName)}`;
          const gitCloneUrl = args.readOnly && args.sourceCloneUrl
            ? args.sourceCloneUrl
            : `${origin}/${encodeURIComponent(args.ownerHandle || "spore")}/${encodeURIComponent(args.displayName || args.boxName)}.git`;

          const shareBtn = document.createElement("button");
          shareBtn.type = "button";
          shareBtn.id = "btn-shell-share-x";
          shareBtn.className = "sp-btn sp-btn-ghost sp-btn-xs hidden md:inline-flex items-center gap-1";
          shareBtn.title = "Share live interactive card on X";
          shareBtn.textContent = "Share on X";
          shareBtn.onclick = () => {
            void fetch(`/og/spore/${encodeURIComponent(args.boxName)}.png`).catch(() => undefined);
            const tweetText = `${args.ownerHandle}/${args.displayName} — running live on Spore (press play in the timeline):`;
            const intentUrl = `https:${String.fromCharCode(47, 47)}x.com/intent/tweet?text=${encodeURIComponent(tweetText)}&url=${encodeURIComponent(shareUrl)}`;
            window.open(intentUrl, "_blank", "noopener,noreferrer");
          };

          const trigger = document.createElement("button");
          trigger.type = "button";
          trigger.id = "btn-shell-connect";
          trigger.setAttribute("aria-expanded", open ? "true" : "false");
          trigger.className = open
            ? "sp-btn sp-btn-primary sp-btn-xs inline-flex items-center gap-1"
            : "sp-btn sp-btn-secondary sp-btn-xs inline-flex items-center gap-1";
          trigger.textContent = "Connect ▾";
          trigger.onclick = (ev) => {
            ev.stopPropagation();
            open = !open;
            render();
          };

          host.append(shareBtn, trigger);

          if (!open) {return;}

          const pop = document.createElement("div");
          pop.id = "connect-popover";
          pop.className =
            "absolute right-0 top-full mt-1.5 z-50 w-[360px] max-w-[92vw] rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] shadow-xl p-3.5 flex flex-col gap-3 text-left";
          pop.onclick = (ev) => ev.stopPropagation();

          const tabs = document.createElement("div");
          tabs.className = "flex items-center gap-1 border-b border-[var(--sp-hairline)] pb-2";
          const mkTab = (id: "agent" | "git", label: string) => {
            const b = document.createElement("button");
            b.type = "button";
            b.className =
              tab === id
                ? "px-2.5 py-1 rounded-md text-xs font-semibold bg-[var(--sp-recessed)] text-[var(--sp-text)] cursor-pointer"
                : "px-2.5 py-1 rounded-md text-xs font-medium text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] cursor-pointer";
            b.textContent = label;
            b.onclick = () => {
              tab = id;
              try {
                localStorage.setItem("spore-connect-tab", id);
              } catch {}
              render();
            };
            return b;
          };
          tabs.append(mkTab("agent", "Agent"), mkTab("git", "Git"));
          pop.append(tabs);

          if (tab === "agent") {
            const intro = document.createElement("p");
            intro.className = "text-xs leading-relaxed text-[var(--sp-text-subtle)] m-0";
            intro.textContent = args.readOnly
              ? "Your agent can read files and run this preview, but changes won't be saved. Fork first to let it edit."
              : "Give your agent this repo's files, a shell, and the live preview.";
            pop.append(intro);

            if (args.readOnly && !showReadOnlyAgent) {
              const row = document.createElement("div");
              row.className = "flex items-center gap-2";
              const forkBtn = document.createElement("button");
              forkBtn.type = "button";
              forkBtn.className = "sp-btn sp-btn-primary sp-btn-xs";
              forkBtn.textContent = "Fork to edit";
              forkBtn.onclick = () => {
                open = false;
                render();
                document.getElementById("btn-shell-fork")?.click();
              };
              const roBtn = document.createElement("button");
              roBtn.type = "button";
              roBtn.className = "sp-btn sp-btn-ghost sp-btn-xs";
              roBtn.textContent = "Connect read-only ▸";
              roBtn.onclick = () => {
                showReadOnlyAgent = true;
                render();
              };
              row.append(forkBtn, roBtn);
              pop.append(row);
            } else {
              const clientRow = document.createElement("div");
              clientRow.className = "flex items-center gap-1 flex-wrap";
              const clients: Array<[AgentClientId, string]> = [
                ["claude", "Claude Code"],
                ["cursor", "Cursor"],
                ["codex", "Codex"],
                ["pi", "Pi"],
                ["other", "Other"],
              ];
              for (const [cid, label] of clients) {
                const cb = document.createElement("button");
                cb.type = "button";
                cb.className =
                  client === cid
                    ? "px-2 py-0.5 rounded-md text-[11px] font-medium bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] border border-[var(--sp-accent-border)] cursor-pointer"
                    : "px-2 py-0.5 rounded-md text-[11px] text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] border border-transparent cursor-pointer";
                cb.textContent = label;
                cb.onclick = () => {
                  client = cid;
                  try {
                    localStorage.setItem("spore-connect-client", cid);
                  } catch {}
                  render();
                };
                clientRow.append(cb);
              }
              pop.append(clientRow);

              const snippet = buildAgentSnippet(client, mcpUrl, args.displayName);
              const box = document.createElement("div");
              box.className =
                "rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-recessed)] p-2.5 flex flex-col gap-2";
              const pre = document.createElement("pre");
              pre.className = "m-0 text-[11px] font-mono text-[var(--sp-text)] whitespace-pre-wrap break-all select-all";
              pre.textContent = snippet;
              const copyRow = document.createElement("div");
              copyRow.className = "flex items-center justify-between gap-2";
              const copyBtn = document.createElement("button");
              copyBtn.type = "button";
              copyBtn.className = "sp-btn sp-btn-primary sp-btn-xs min-w-[68px] justify-center";
              copyBtn.textContent = copiedKey === "snippet" ? "Copied" : "Copy";
              copyBtn.onclick = () => setCopied("snippet", snippet);
              const extra = document.createElement("div");
              extra.className = "flex items-center gap-2 text-[11px]";
              const copyUrlBtn = document.createElement("button");
              copyUrlBtn.type = "button";
              copyUrlBtn.className = "text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] cursor-pointer";
              copyUrlBtn.textContent = copiedKey === "url" ? "Copied URL" : "Copy URL";
              copyUrlBtn.onclick = () => setCopied("url", mcpUrl);
              const copyPromptBtn = document.createElement("button");
              copyPromptBtn.type = "button";
              copyPromptBtn.id = "btn-copy-agent-instruction-repo";
              copyPromptBtn.className = "text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] cursor-pointer";
              copyPromptBtn.textContent = copiedKey === "prompt" ? "Copied prompt" : "Setup prompt";
              copyPromptBtn.onclick = () =>
                setCopied(
                  "prompt",
                  buildAgentInstructionText({
                    origin,
                    boxName: args.boxName,
                    repoSlug: `${args.ownerHandle}/${args.displayName}`,
                    readOnly: args.readOnly,
                    canonicalPath: args.canonicalPath,
                  })
                );
              extra.append(copyUrlBtn, copyPromptBtn);
              copyRow.append(extra, copyBtn);
              box.append(pre, copyRow);
              pop.append(box);
            }
          } else {
            const label = document.createElement("div");
            label.className = "text-xs font-medium text-[var(--sp-text)]";
            label.textContent = args.readOnly ? "Clone from source" : "Clone with Git";
            pop.append(label);

            const urlRow = document.createElement("div");
            urlRow.className =
              "rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-recessed)] p-2 flex items-center justify-between gap-2";
            const code = document.createElement("code");
            code.className = "text-[11px] font-mono text-[var(--sp-text)] truncate select-all";
            code.textContent = gitCloneUrl;
            const copyClone = document.createElement("button");
            copyClone.type = "button";
            copyClone.className = "sp-btn sp-btn-primary sp-btn-xs min-w-[64px] justify-center shrink-0";
            copyClone.textContent = copiedKey === "clone" ? "Copied" : "Copy";
            copyClone.onclick = () => setCopied("clone", `git clone ${gitCloneUrl}`);
            urlRow.append(code, copyClone);
            pop.append(urlRow);

            const copiesHint = document.createElement("div");
            copiesHint.className = "text-[11px] font-mono text-[var(--sp-text-muted)] truncate";
            copiesHint.textContent = `Copies: git clone ${gitCloneUrl}`;
            pop.append(copiesHint);

            if (args.readOnly) {
              const note = document.createElement("div");
              note.className = "text-xs text-[var(--sp-text-subtle)]";
              note.textContent = "This preview is read-only. Fork or Claim to get a Spore you can push to.";
              pop.append(note);
            } else {
              const authBox = document.createElement("div");
              authBox.className = "pt-2 border-t border-[var(--sp-hairline)] flex flex-col gap-1.5 text-xs text-[var(--sp-text-subtle)]";
              const authTitle = document.createElement("div");
              authTitle.textContent = "To push, sign in once:";
              const cliRow = document.createElement("div");
              cliRow.className = "flex items-center justify-between gap-2 rounded-md border border-[var(--sp-hairline)] bg-[var(--sp-recessed)] px-2 py-1";
              const cliCode = document.createElement("code");
              cliCode.className = "text-[11px] font-mono text-[var(--sp-text)]";
              cliCode.textContent = "spore login";
              const cliCopy = document.createElement("button");
              cliCopy.type = "button";
              cliCopy.className = "text-[11px] text-[var(--sp-accent)] font-medium cursor-pointer";
              cliCopy.textContent = copiedKey === "login" ? "Copied" : "Copy";
              cliCopy.onclick = () => setCopied("login", "spore login");
              cliRow.append(cliCode, cliCopy);
              const tokLink = document.createElement("a");
              tokLink.href = "/account";
              tokLink.className = "text-[11.5px] text-[var(--sp-accent)] hover:underline";
              tokLink.textContent = "No CLI? Create an access token →";
              authBox.append(authTitle, cliRow, tokLink);
              pop.append(authBox);
            }
          }

          host.append(pop);
        };

        document.addEventListener("click", onOutsideClick);
        window.addEventListener("keydown", onKeyDown);
        render();

        return () => {
          disposed = true;
          if (copyTimer !== null) {
            window.clearTimeout(copyTimer);
          }
          document.removeEventListener("click", onOutsideClick);
          window.removeEventListener("keydown", onKeyDown);
        };
      }),
      (cleanup) => Effect.sync(cleanup)
    ).pipe(Effect.as(Component.noop))
);

export const UnclaimedBannerMount = Mount.make(
  "UnclaimedBannerMount",
  {
    args: {
      boxName: Schema.String,
      host: Schema.String,
      repoPath: Schema.String,
      canonicalUrl: Schema.String,
      headOid: Schema.String,
      expiresAt: Schema.String,
      status: Schema.String,
      ref: Schema.String,
    },
  },
  (
    hostEl: HTMLElement,
    args: {
      readonly boxName: string;
      readonly host: string;
      readonly repoPath: string;
      readonly canonicalUrl: string;
      readonly headOid: string;
      readonly expiresAt: string;
      readonly status: string;
      readonly ref: string;
    }
  ) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        let disposed = false;
        let importStatus: "probed" | "importing" | "ready" | "error" =
          args.status === "probed" ? "importing" : "ready";
        let importError = "";
        let headOid = args.headOid || "";
        let expiresAt = args.expiresAt || "";
        let claimOpen = false;
        let claimBusy = false;
        let claimError = "";
        let claimChallenge: {
          nonce: string;
          tagRef: string;
          pushCommand: string;
          cleanupCommand: string;
          targetName: string;
        } | null = null;
        let claimedRepoUrl = "";
        let copiedPush = false;

        const render = () => {
          if (disposed) {return;}
          hostEl.textContent = "";

          const bar = document.createElement("div");
          bar.id = "unclaimed-preview-banner";
          bar.className =
            "px-3 sm:px-4 py-2 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex flex-wrap items-center justify-between gap-2 text-xs";

          const left = document.createElement("div");
          left.className = "flex items-center gap-2 min-w-0 flex-wrap";

          const pill = document.createElement("span");
          pill.className =
            "px-1.5 py-0.5 rounded-md text-[10px] font-mono font-semibold tracking-wide bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30";
          pill.textContent = "UNCLAIMED";

          const text = document.createElement("span");
          text.className = "text-[var(--sp-text-subtle)] truncate";
          if (importStatus === "importing") {
            text.textContent = `Cloning ${args.host}/${args.repoPath} over Git Smart HTTP…`;
          } else if (importStatus === "error") {
            text.className = "text-rose-500";
            text.textContent = `Import failed: ${importError}`;
          } else {
            const shaPart = headOid ? ` @ ${headOid.slice(0, 7)}` : "";
            const expPart = expiresAt ? ` · expires in ${formatExpiryHours(expiresAt)}` : " · expires in 24h";
            text.textContent = `Read-only preview of ${args.host}/${args.repoPath}${shaPart}${expPart}`;
          }

          const srcLink = document.createElement("a");
          srcLink.href = args.canonicalUrl;
          srcLink.target = "_blank";
          srcLink.rel = "noopener noreferrer";
          srcLink.className = "font-mono text-[11px] text-[var(--sp-accent)] hover:underline";
          srcLink.textContent = "Source ↗";

          left.append(pill, text, srcLink);

          const right = document.createElement("div");
          right.className = "flex items-center gap-1.5 shrink-0";

          const forkBtn = document.createElement("button");
          forkBtn.type = "button";
          forkBtn.className = "sp-btn sp-btn-secondary sp-btn-xs";
          forkBtn.textContent = "Fork to Spore";
          forkBtn.onclick = () => {
            document.getElementById("btn-shell-fork")?.click();
          };

          const claimBtn = document.createElement("button");
          claimBtn.type = "button";
          claimBtn.id = "btn-claim-with-git";
          claimBtn.className = "sp-btn sp-btn-primary sp-btn-xs";
          claimBtn.textContent = claimOpen ? "Close Claim" : "Claim with Git";
          claimBtn.onclick = () => {
            claimOpen = !claimOpen;
            claimError = "";
            render();
            if (claimOpen && !claimChallenge && !claimBusy) {
              void startClaim();
            }
          };

          right.append(forkBtn, claimBtn);
          bar.append(left, right);
          hostEl.append(bar);

          if (claimOpen) {
            const panel = document.createElement("div");
            panel.id = "claim-with-git-panel";
            panel.className =
              "px-4 py-3 border-b border-[var(--sp-hairline)] bg-[var(--sp-recessed)] flex flex-col gap-2.5 text-xs";

            const heading = document.createElement("div");
            heading.className = "font-semibold text-[var(--sp-text)]";
            heading.textContent = "Claim this repository with Git";

            const explain = document.createElement("div");
            explain.className = "text-[var(--sp-text-subtle)] leading-relaxed max-w-2xl";
            explain.textContent =
              "Prove write access on any Git host (GitHub, GitLab, Codeberg, or self-hosted) by pushing a one-time tag. Claiming creates an independent Spore in your account with no upstream sync.";

            panel.append(heading, explain);

            if (claimError) {
              const err = document.createElement("div");
              err.className = "text-rose-500 font-mono";
              err.textContent = claimError;
              panel.append(err);
            }

            if (claimedRepoUrl) {
              const ok = document.createElement("div");
              ok.className = "flex items-center gap-3 text-emerald-600 dark:text-emerald-400 font-medium";
              ok.textContent = "Verified and claimed! Opening your new Spore…";
              const link = document.createElement("a");
              link.href = claimedRepoUrl;
              link.className = "underline font-mono";
              link.textContent = claimedRepoUrl;
              ok.append(link);
              panel.append(ok);
            } else if (claimChallenge) {
              const cmdWrap = document.createElement("div");
              cmdWrap.className =
                "flex items-center justify-between gap-2 rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-surface)] px-3 py-2 max-w-2xl";
              const code = document.createElement("code");
              code.className = "font-mono text-[11.5px] text-[var(--sp-text)] select-all truncate";
              code.textContent = claimChallenge.pushCommand;
              const copyBtn = document.createElement("button");
              copyBtn.type = "button";
              copyBtn.className = "sp-btn sp-btn-secondary sp-btn-xs shrink-0";
              copyBtn.textContent = copiedPush ? "Copied" : "Copy";
              copyBtn.onclick = () => {
                if (!claimChallenge) {return;}
                void navigator.clipboard?.writeText(claimChallenge.pushCommand);
                copiedPush = true;
                render();
                window.setTimeout(() => {
                  copiedPush = false;
                  render();
                }, 1500);
              };
              cmdWrap.append(code, copyBtn);

              const verifyRow = document.createElement("div");
              verifyRow.className = "flex items-center gap-2";
              const verifyBtn = document.createElement("button");
              verifyBtn.type = "button";
              verifyBtn.id = "btn-verify-claim-tag";
              verifyBtn.disabled = claimBusy;
              verifyBtn.className = "sp-btn sp-btn-primary sp-btn-xs";
              verifyBtn.textContent = claimBusy ? "Verifying…" : "Verify tag & create Spore";
              verifyBtn.onclick = () => void verifyClaim();
              const cleanupHint = document.createElement("span");
              cleanupHint.className = "text-[11px] font-mono text-[var(--sp-text-muted)]";
              cleanupHint.textContent = `After verifying, clean up with: ${claimChallenge.cleanupCommand}`;
              verifyRow.append(verifyBtn, cleanupHint);
              panel.append(cmdWrap, verifyRow);
            } else if (claimBusy) {
              const loading = document.createElement("div");
              loading.className = "font-mono text-[var(--sp-text-muted)]";
              loading.textContent = "Creating one-time Git challenge…";
              panel.append(loading);
            }

            hostEl.append(panel);
          }
        };

        const startClaim = async () => {
          claimBusy = true;
          claimError = "";
          render();
          try {
            const res = await fetch("/api/import/claim/start", {
              method: "POST",
              credentials: "same-origin",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ source: args.canonicalUrl }),
            });
            const data = (await res.json().catch(() => ({}))) as {
              ok?: boolean;
              nonce?: string;
              tagRef?: string;
              pushCommand?: string;
              cleanupCommand?: string;
              targetName?: string;
              error?: string;
            };
            claimBusy = false;
            if (!res.ok || !data.ok || !data.nonce) {
              claimError = data.error || "Sign in to Spore to claim this repository.";
            } else {
              claimChallenge = {
                nonce: data.nonce,
                tagRef: data.tagRef || "",
                pushCommand: data.pushCommand || "",
                cleanupCommand: data.cleanupCommand || "",
                targetName: data.targetName || "",
              };
            }
          } catch (err) {
            claimBusy = false;
            claimError = String(err instanceof Error ? err.message : err);
          }
          render();
        };

        const verifyClaim = async () => {
          if (!claimChallenge) {return;}
          claimBusy = true;
          claimError = "";
          render();
          try {
            const res = await fetch("/api/import/claim/verify", {
              method: "POST",
              credentials: "same-origin",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                source: args.canonicalUrl,
                nonce: claimChallenge.nonce,
              }),
            });
            const data = (await res.json().catch(() => ({}))) as {
              ok?: boolean;
              repoUrl?: string;
              error?: string;
            };
            claimBusy = false;
            if (!res.ok || !data.ok || !data.repoUrl) {
              claimError = data.error || "Tag not found on upstream repository yet.";
            } else {
              claimedRepoUrl = data.repoUrl;
              render();
              window.setTimeout(() => {
                window.location.href = data.repoUrl || "/";
              }, 700);
              return;
            }
          } catch (err) {
            claimBusy = false;
            claimError = String(err instanceof Error ? err.message : err);
          }
          render();
        };

        const runAutoImport = async () => {
          try {
            const res = await fetch("/api/import", {
              method: "POST",
              credentials: "same-origin",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ source: args.canonicalUrl, ref: args.ref || "" }),
            });
            const data = (await res.json().catch(() => ({}))) as {
              ok?: boolean;
              headOid?: string;
              expiresAt?: string;
              error?: string;
            };
            if (disposed) {return;}
            if (!res.ok || !data.ok) {
              importStatus = "error";
              importError = data.error || `HTTP ${res.status}`;
              render();
              return;
            }
            importStatus = "ready";
            if (data.headOid) {headOid = data.headOid;}
            if (data.expiresAt) {expiresAt = data.expiresAt;}
            render();
            window.location.reload();
          } catch (err) {
            if (disposed) {return;}
            importStatus = "error";
            importError = String(err instanceof Error ? err.message : err);
            render();
          }
        };

        render();
        if (args.status === "probed") {
          void runAutoImport();
        }

        return () => {
          disposed = true;
        };
      }),
      (cleanup) => Effect.sync(cleanup)
    ).pipe(Effect.as(Component.noop))
);
