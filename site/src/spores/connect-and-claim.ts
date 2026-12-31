import {gitClonePath} from "../../../shared/canonical-route.mjs";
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

function positionFixedPopover(anchor: HTMLElement | null, pop: HTMLElement, maxWidth: number): void {
  if (typeof window === "undefined") {return;}
  const inset = 12;
  const vw = window.visualViewport?.width ?? window.innerWidth;
  const vh = window.visualViewport?.height ?? window.innerHeight;
  const panelW = Math.min(maxWidth, Math.max(200, vw - inset * 2));
  pop.style.width = `${Math.round(panelW)}px`;
  const anchorRect = anchor?.getBoundingClientRect();
  const useMobileRight = vw < 640 || !anchorRect || (anchorRect.width === 0 && anchorRect.height === 0);
  const rawLeft = useMobileRight ? vw - inset - panelW : anchorRect.right - panelW;
  const clampedLeft = Math.max(inset, Math.min(rawLeft, vw - inset - panelW));
  pop.style.left = `${Math.round(clampedLeft)}px`;
  pop.style.right = "auto";
  const topAnchor = anchorRect && anchorRect.height > 0 ? anchorRect.bottom + 8 : 56;
  const spaceBelow = vh - topAnchor - inset;
  const spaceAbove = (anchorRect && anchorRect.height > 0 ? anchorRect.top : 56) - inset - 8;
  const popHeight = pop.offsetHeight || 280;
  if (spaceBelow < Math.min(popHeight, 220) && spaceAbove > spaceBelow) {
    const topPos = Math.max(inset, (anchorRect?.top ?? 56) - 8 - Math.min(popHeight, spaceAbove));
    pop.style.top = `${Math.round(topPos)}px`;
    pop.style.maxHeight = `${Math.max(160, Math.round(spaceAbove))}px`;
  } else {
    pop.style.top = `${Math.round(Math.max(inset, topAnchor))}px`;
    pop.style.maxHeight = `${Math.max(160, Math.round(Math.max(spaceBelow, vh - topAnchor - inset)))}px`;
  }
}

function visibleAnchor(trigger: HTMLElement | null): HTMLElement | null {
  return trigger && trigger.offsetWidth > 0 ? trigger : document.getElementById("btn-repo-more") || trigger;
}

function broadcastCloseOtherPopovers(source: string): void {
  if (typeof window === "undefined") {return;}
  window.dispatchEvent(new CustomEvent("spore:close-popovers", { detail: { source } }));
}

export const WatchPopoverMount = Mount.make(
  "WatchPopoverMount",
  {
    args: {
      ownerHandle: Schema.String,
      boxName: Schema.String,
      displayName: Schema.String,
    },
  },
  (
    host: HTMLElement,
    args: {
      readonly ownerHandle: string;
      readonly boxName: string;
      readonly displayName: string;
    }
  ) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        let disposed = false;
        const subscriptionUrl=`/api/boxes/${encodeURIComponent(args.boxName)}/subscribe?owner=${encodeURIComponent(args.ownerHandle)}`;
        let subOpen = false;
        let subscribed = false;
        let subBusy = false;
        let statusLoaded = false;
        let subMessage = "";
        let subEndpoint = "";
        let subEvents: Record<string, boolean> = {
          verdict: true,
          merge_ready: true,
          push: true,
          deploy: true,
          revoked: true,
        };
        let activeAnchor: HTMLElement | null = null;
        let activePop: HTMLElement | null = null;

        const base64UrlToUint8Array = (b64: string): Uint8Array => {
          const pad = "=".repeat((4 - (b64.length % 4)) % 4);
          const clean = (b64 + pad).split("-").join("+").split("_").join(String.fromCharCode(47));
          const raw = atob(clean);
          const out = new Uint8Array(raw.length);
          for (let i = 0; i < raw.length; i += 1) {
            out[i] = raw.charCodeAt(i);
          }
          return out;
        };

        const loadSubscriptionStatus = () => {
          if (subBusy || statusLoaded) {return;}
          subBusy = true;
          void fetch(subscriptionUrl, { credentials: "same-origin" })
            .then((r) => (r.ok ? r.json() : null))
            .then((data: { subscribed?: boolean; subscriptions?: Array<{ endpoint?: string; events?: string[] }> } | null) => {
              if (disposed || !data) {return;}
              statusLoaded = true;
              subscribed = Boolean(data.subscribed);
              const first = Array.isArray(data.subscriptions) ? data.subscriptions[0] : null;
              if (first?.endpoint) {subEndpoint = first.endpoint;}
              if (first && Array.isArray(first.events)) {
                subEvents = {
                  verdict: first.events.includes("verdict"),
                  merge_ready: first.events.includes("merge_ready"),
                  push: first.events.includes("push"),
                  deploy: first.events.includes("deploy"),
                  revoked: first.events.includes("revoked"),
                };
              }
            })
            .catch(() => undefined)
            .finally(()=>{
              subBusy = false;
              if (!statusLoaded) {subMessage = "Subscription status unavailable. Reopen to retry.";}
              if (!disposed) {render();}
            });
        };

        const toggleSubscription = async () => {
          if (subBusy) {return;}
          subBusy = true;
          subMessage = "";
          render();
          try {
            if (subscribed) {
              const delRes = await fetch(subscriptionUrl, {
                method: "DELETE",
                credentials: "same-origin",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ endpoint: subEndpoint }),
              });
              if (!delRes.ok) {
                const err = (await delRes.json().catch(() => ({}))) as { error?: string };
                subMessage = err.error || "Sign in to manage notifications.";
              } else {
                subscribed = false;
                subMessage = "Unsubscribed from repo alerts.";
              }
            } else {
              const selectedEvents = Object.entries(subEvents)
                .filter(([, v]) => v)
                .map(([k]) => k);
              const keyRes = await fetch("/api/push/vapid-key", { credentials: "same-origin" });
              const keyJson = (await keyRes.json().catch(() => ({}))) as { ok?: boolean; publicKey?: string };
              let endpoint = "";
              let keys: { p256dh?: string; auth?: string } = {};
              let hasServiceWorker = false;
              try {
                hasServiceWorker = typeof navigator !== "undefined" && "serviceWorker" in navigator;
              } catch {
                hasServiceWorker = false;
              }
              if (
                typeof window !== "undefined" &&
                "Notification" in window &&
                hasServiceWorker &&
                "PushManager" in window &&
                keyJson.publicKey
              ) {
                const perm = await Notification.requestPermission();
                if (perm !== "granted") {
                  subMessage = "Browser notification permission was denied.";
                  subBusy = false;
                  render();
                  return;
                }
                const reg = await navigator.serviceWorker.ready;
                const existing = await reg.pushManager.getSubscription();
                const pushSub =
                  existing ||
                  (await reg.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: base64UrlToUint8Array(keyJson.publicKey) as unknown as BufferSource,
                  }));
                const jsonSub = pushSub.toJSON();
                endpoint = String(jsonSub.endpoint || "");
                keys = {
                  p256dh: String(jsonSub.keys?.p256dh || ""),
                  auth: String(jsonSub.keys?.auth || ""),
                };
              }
              if (!endpoint) {
                subMessage = "Web Push requires a browser with Service Worker Push support.";
                subBusy = false;
                render();
                return;
              }
              const postRes = await fetch(subscriptionUrl, {
                method: "POST",
                credentials: "same-origin",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ endpoint, keys, events: selectedEvents }),
              });
              const postJson = (await postRes.json().catch(() => ({}))) as { ok?: boolean; error?: string };
              if (!postRes.ok || !postJson.ok) {
                subMessage = postJson.error || "Sign in to subscribe to push notifications.";
              } else {
                subscribed = true;
                subEndpoint = endpoint;
                subMessage = "Subscribed to push notifications.";
              }
            }
          } catch {
            subMessage = "Could not update push subscription.";
          } finally {
            subBusy = false;
            render();
          }
        };

        const reposition = () => {
          if (subOpen && activePop) {
            positionFixedPopover(visibleAnchor(activeAnchor), activePop, 320);
          }
        };

        const onOutsideClick = (ev: MouseEvent) => {
          if (!subOpen) {return;}
          if (!host.contains(ev.target as Node) && !(activePop && activePop.contains(ev.target as Node))) {
            subOpen = false;
            render();
          }
        };

        const onKeyDown = (ev: KeyboardEvent) => {
          if (subOpen && ev.key === "Escape") {
            subOpen = false;
            render();
            visibleAnchor(activeAnchor)?.focus();
          }
        };

        const onCloseOthers = (ev: Event) => {
          const detail = (ev as CustomEvent<{ source?: string }>).detail;
          if (detail?.source !== "watch" && subOpen) {
            subOpen = false;
            render();
          }
        };


        const render = () => {
          if (disposed) {return;}
          if (activePop && activePop.parentNode) {
            activePop.parentNode.removeChild(activePop);
            activePop = null;
          }
          host.textContent = "";
          host.className = "inline-flex items-center";

          const subBtn = document.createElement("button");
          subBtn.type = "button";
          subBtn.id = "btn-repo-subscribe";
          subBtn.setAttribute("aria-expanded", subOpen ? "true" : "false");
          subBtn.className = subscribed
            ? "sp-btn sp-btn-secondary sp-header-action border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
            : "sp-btn sp-btn-secondary sp-header-action";
          subBtn.title = subscribed ? "Subscribed to push notifications" : "Subscribe to repo push notifications";
          const bellSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
          bellSvg.setAttribute("viewBox", "0 0 16 16");
          bellSvg.setAttribute("fill", "none");
          bellSvg.setAttribute("stroke", "currentColor");
          bellSvg.setAttribute("stroke-width", "1.5");
          bellSvg.setAttribute("aria-hidden", "true");
          bellSvg.setAttribute("class", "w-4 h-4 shrink-0 text-[var(--sp-text-subtle)]");
          const bellPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
          bellPath.setAttribute("stroke-linecap", "round");
          bellPath.setAttribute("stroke-linejoin", "round");
          bellPath.setAttribute("d", "M8 2a4 4 0 0 0-4 4v2.6L2.8 11a.5.5 0 0 0 .44.75h9.52a.5.5 0 0 0 .44-.75L12 8.6V6a4 4 0 0 0-4-4Zm-1.5 11a1.5 1.5 0 0 0 3 0");
          bellSvg.append(bellPath);
          const subLabel = document.createElement("span");
          subLabel.textContent = subscribed ? "Subscribed" : "Watch";
          subBtn.append(bellSvg, subLabel);
          subBtn.onclick = (ev) => {
            ev.stopPropagation();
            const next = !subOpen;
            if (next) {
              broadcastCloseOtherPopovers("watch");
              loadSubscriptionStatus();
            }
            subOpen = next;
            render();
          };
          activeAnchor = subBtn;
          host.append(subBtn);

          if (!subOpen) {return;}

          const subPop = document.createElement("div");
          subPop.id = "repo-subscribe-popover";
          subPop.className = "sp-repo-popover flex flex-col gap-2.5 text-left";
          subPop.onclick = (ev) => ev.stopPropagation();

          const subHeader = document.createElement("div");
          subHeader.className = "flex items-center justify-between gap-2";
          const subTitle = document.createElement("div");
          subTitle.className = "text-xs font-semibold text-[var(--sp-text)] truncate";
          subTitle.textContent = `Push notifications · ${args.displayName || args.boxName}`;
          const closeBtn = document.createElement("button");
          closeBtn.type = "button";
          closeBtn.setAttribute("aria-label", "Close notifications");
          closeBtn.className = "w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--sp-text-muted)] hover:bg-[var(--sp-hover)] hover:text-[var(--sp-text)] cursor-pointer shrink-0";
          closeBtn.textContent = "×";
          closeBtn.onclick = () => {
            subOpen = false;
            render();
          };
          subHeader.append(subTitle, closeBtn);

          const subDesc = document.createElement("p");
          subDesc.className = "text-[11px] leading-relaxed text-[var(--sp-text-muted)] m-0";
          subDesc.textContent = "Get browser push alerts when agents record verdicts, double-agreement hits merge-ready, or code deploys.";

          const eventList = document.createElement("div");
          eventList.className = "flex flex-col gap-2 py-1";
          const eventOptions: ReadonlyArray<[string, string]> = [
            ["verdict", "Signed agent verdicts"],
            ["merge_ready", "Merge ready (2 agents agreed)"],
            ["push", "Branch & Git pushes"],
            ["deploy", "Live deployments"],
            ["revoked", "Passport revocations"],
          ];
          for (const [key, label] of eventOptions) {
            const row = document.createElement("label");
            row.className = "flex items-center gap-2.5 text-xs text-[var(--sp-text-subtle)] cursor-pointer select-none min-h-[28px]";
            const cb = document.createElement("input");
            cb.type = "checkbox";
            cb.checked = Boolean(subEvents[key]);
            cb.onchange = () => {
              subEvents = { ...subEvents, [key]: cb.checked };
            };
            const span = document.createElement("span");
            span.textContent = label;
            row.append(cb, span);
            eventList.append(row);
          }

          const actionBtn = document.createElement("button");
          actionBtn.type = "button";
          actionBtn.id = "btn-repo-subscribe-submit";
          actionBtn.disabled = subBusy || !statusLoaded;
          actionBtn.className = subscribed ? "sp-btn sp-btn-secondary sp-header-action w-full justify-center" : "sp-btn sp-btn-primary sp-header-action w-full justify-center";
          actionBtn.textContent = subBusy
            ? "Updating…"
            : subscribed
              ? "Unsubscribe"
              : "Enable push notifications";
          actionBtn.onclick = () => {
            void toggleSubscription();
          };

          subPop.append(subHeader, subDesc, eventList, actionBtn);
          if (subMessage) {
            const msgEl = document.createElement("p");
            msgEl.className = "text-[11px] text-[var(--sp-text-muted)] m-0";
            msgEl.textContent = subMessage;
            subPop.append(msgEl);
          }
          document.body.append(subPop);
          activePop = subPop;
          reposition();
        };

        document.addEventListener("click", onOutsideClick);
        window.addEventListener("keydown", onKeyDown);
        window.addEventListener("resize", reposition);
        window.addEventListener("scroll", reposition, true);
        window.addEventListener("spore:close-popovers", onCloseOthers);
        render();

        return () => {
          disposed = true;
          if (activePop && activePop.parentNode) {
            activePop.parentNode.removeChild(activePop);
            activePop = null;
          }
          document.removeEventListener("click", onOutsideClick);
          window.removeEventListener("keydown", onKeyDown);
          window.removeEventListener("resize", reposition);
          window.removeEventListener("scroll", reposition, true);
          window.removeEventListener("spore:close-popovers", onCloseOthers);
        };
      }),
      (cleanup) => Effect.sync(cleanup)
    ).pipe(Effect.as(Component.noop))
);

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
        let activeTrigger: HTMLElement | null = null;
        let activePop: HTMLElement | null = null;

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

        const reposition = () => {
          if (open && activePop) {
            positionFixedPopover(visibleAnchor(activeTrigger), activePop, 400);
          }
        };

        const onOutsideClick = (ev: MouseEvent) => {
          if (!open) {return;}
          if (!host.contains(ev.target as Node) && !(activePop && activePop.contains(ev.target as Node))) {
            open = false;
            render();
          }
        };

        const onKeyDown = (ev: KeyboardEvent) => {
          if (open && ev.key === "Escape") {
            open = false;
            render();
            visibleAnchor(activeTrigger)?.focus();
          }
        };

        const onCloseOthers = (ev: Event) => {
          const detail = (ev as CustomEvent<{ source?: string }>).detail;
          if (detail?.source !== "connect" && open) {
            open = false;
            render();
          }
        };

        const render = () => {
          if (disposed) {return;}
          if (activePop && activePop.parentNode) {
            activePop.parentNode.removeChild(activePop);
            activePop = null;
          }
          host.textContent = "";
          host.className = "inline-flex items-center shrink-0";

          const origin = typeof window !== "undefined" ? window.location.origin : "";
          const mcpUrl = `${origin}/mcp?box=${encodeURIComponent(args.boxName)}`;
          const gitCloneUrl = args.readOnly && args.sourceCloneUrl
            ? args.sourceCloneUrl
            : origin + gitClonePath(args.ownerHandle,args.displayName || args.boxName);

          const trigger = document.createElement("button");
          trigger.type = "button";
          trigger.id = "btn-shell-connect";
          trigger.setAttribute("aria-expanded", open ? "true" : "false");
          trigger.className = "sp-btn sp-btn-primary sp-header-action shrink-0";
          const plugSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
          plugSvg.setAttribute("viewBox", "0 0 24 24");
          plugSvg.setAttribute("fill", "none");
          plugSvg.setAttribute("stroke", "currentColor");
          plugSvg.setAttribute("stroke-width", "2");
          plugSvg.setAttribute("stroke-linecap", "round");
          plugSvg.setAttribute("stroke-linejoin", "round");
          plugSvg.setAttribute("aria-hidden", "true");
          plugSvg.setAttribute("class", "sp-repo-menu-icon w-4 h-4 shrink-0");
          const plugPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
          plugPath.setAttribute("d", "M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z");
          plugSvg.append(plugPath);
          const triggerLabel = document.createElement("span");
          triggerLabel.textContent = "Connect";
          const triggerCaret = document.createElement("span");
          triggerCaret.className = "sp-repo-menu-caret";
          triggerCaret.setAttribute("aria-hidden", "true");
          triggerCaret.textContent = "▾";
          trigger.append(plugSvg, triggerLabel, triggerCaret);
          trigger.onclick = (ev) => {
            ev.stopPropagation();
            const next = !open;
            if (next) {
              broadcastCloseOtherPopovers("connect");
            }
            open = next;
            render();
          };
          activeTrigger = trigger;
          host.append(trigger);

          if (!open) {return;}

          const pop = document.createElement("div");
          pop.id = "connect-popover";
          pop.className = "sp-repo-popover flex flex-col gap-3 text-left";
          pop.onclick = (ev) => ev.stopPropagation();

          const popHeader = document.createElement("div");
          popHeader.className = "flex items-center justify-between gap-2";
          const popTitle = document.createElement("span");
          popTitle.className = "text-xs font-semibold text-[var(--sp-text)]";
          popTitle.textContent = "Connect";
          const popClose = document.createElement("button");
          popClose.type = "button";
          popClose.setAttribute("aria-label", "Close connect panel");
          popClose.className = "w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--sp-text-muted)] hover:bg-[var(--sp-hover)] hover:text-[var(--sp-text)] cursor-pointer shrink-0";
          popClose.textContent = "×";
          popClose.onclick = () => {
            open = false;
            render();
            visibleAnchor(activeTrigger)?.focus();
          };
          popHeader.append(popTitle, popClose);
          pop.append(popHeader);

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

          document.body.append(pop);
          activePop = pop;
          reposition();
        };

        document.addEventListener("click", onOutsideClick);
        window.addEventListener("keydown", onKeyDown);
        window.addEventListener("resize", reposition);
        window.addEventListener("scroll", reposition, true);
        window.addEventListener("spore:close-popovers", onCloseOthers);
        render();

        return () => {
          disposed = true;
          if (copyTimer !== null) {
            window.clearTimeout(copyTimer);
          }
          if (activePop && activePop.parentNode) {
            activePop.parentNode.removeChild(activePop);
            activePop = null;
          }
          document.removeEventListener("click", onOutsideClick);
          window.removeEventListener("keydown", onKeyDown);
          window.removeEventListener("resize", reposition);
          window.removeEventListener("scroll", reposition, true);
          window.removeEventListener("spore:close-popovers", onCloseOthers);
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
