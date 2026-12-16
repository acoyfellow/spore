import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";

export const ArtifactsGitPanelMount = Mount.make(
  "ArtifactsGitPanel",
  { args: { boxName: Schema.String } },
  (host: HTMLElement, args: { readonly boxName: string }) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const boxName = String(args.boxName || host.getAttribute("data-box") || "").trim();
        if (!boxName) {return () => undefined;}
        let disposed = false;

        const state = {
          loading: true,
          backend: "cloudflare-artifacts",
          defaultBranch: "main",
          commits: [] as Array<{ hash: string; message: string; author?: { name?: string } }>,
          mintedToken: "",
          mintedRemote: "",
          mintScope: "write",
          statusMsg: "",
          error: "",
        };

        const render = () => {
          if (disposed) {return;}
          host.textContent = "";
          const wrap = document.createElement("div");
          wrap.className = "flex flex-col gap-2";

          const head = document.createElement("div");
          head.className = "flex items-center justify-between gap-2 flex-wrap";
          const title = document.createElement("div");
          title.className = "flex items-center gap-2 text-xs font-mono font-semibold text-[var(--sp-text)]";
          title.textContent = "Cloudflare Artifacts Git";
          const pill = document.createElement("span");
          pill.className =
            "px-1.5 py-0.5 rounded-md text-[10px] font-mono bg-[var(--sp-accent-tint)] text-[var(--sp-accent)]";
          pill.textContent = state.backend === "cloudflare-artifacts" ? state.defaultBranch || "main" : "snapshot";
          title.append(pill);
          head.append(title);

          const actions = document.createElement("div");
          actions.className = "flex items-center gap-1.5";
          const mkBtn = (label: string, scope: "read" | "write") => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className =
              "min-h-[26px] px-2 rounded-md border border-[var(--sp-hairline)] bg-[var(--sp-recessed)] hover:bg-[var(--sp-hover)] text-[11px] font-mono text-[var(--sp-text)] cursor-pointer";
            btn.textContent = label;
            btn.onclick = () => {
              void mintToken(scope);
            };
            return btn;
          };
          actions.append(mkBtn("Mint read token", "read"), mkBtn("Mint write token", "write"));
          head.append(actions);
          wrap.append(head);

          if (state.statusMsg) {
            const msg = document.createElement("div");
            msg.className = "text-[11px] font-mono text-[var(--sp-accent)]";
            msg.textContent = state.statusMsg;
            wrap.append(msg);
          }
          if (state.error) {
            const err = document.createElement("div");
            err.className = "text-[11px] font-mono text-rose-500";
            err.textContent = state.error;
            wrap.append(err);
          }
          if (state.mintedToken) {
            const tokRow = document.createElement("div");
            tokRow.className =
              "p-2 rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-recessed)] flex items-center justify-between gap-2";
            const code = document.createElement("code");
            code.className = "text-[11px] font-mono text-[var(--sp-text)] truncate";
            const sep = ":" + String.fromCharCode(47, 47);
            const targetRemote = state.mintedRemote || `${window.location.origin}/spore/${encodeURIComponent(boxName)}.git`;
            const fullCmd = `git clone ${targetRemote.replace(sep, `${sep}x-access-token:${state.mintedToken}@`)}`;
            code.textContent = `git clone ${targetRemote.replace(sep, `${sep}x-access-token:••••••@`)} (${state.mintScope})`;
            const copyBtn = document.createElement("button");
            copyBtn.type = "button";
            copyBtn.className =
              "min-h-[24px] px-2 rounded-md bg-[var(--sp-accent)] text-white text-[11px] font-mono cursor-pointer shrink-0";
            copyBtn.textContent = "Copy clone cmd";
            copyBtn.onclick = () => {
              void navigator.clipboard?.writeText(fullCmd);
              copyBtn.textContent = "Copied";
            };
            tokRow.append(code, copyBtn);
            wrap.append(tokRow);
          }

          if (state.loading) {
            const loadEl = document.createElement("div");
            loadEl.className = "text-[11px] font-mono text-[var(--sp-text-muted)]";
            loadEl.textContent = "Loading Artifacts history…";
            wrap.append(loadEl);
          } else if (state.commits.length === 0) {
            const emptyEl = document.createElement("div");
            emptyEl.className = "text-[11px] text-[var(--sp-text-muted)]";
            emptyEl.textContent = "No Git commits pushed yet. Clone or push to create the initial commit in Cloudflare Artifacts.";
            wrap.append(emptyEl);
          } else {
            const list = document.createElement("div");
            list.className = "flex flex-col divide-y divide-[var(--sp-hairline)] rounded-lg border border-[var(--sp-hairline)] overflow-hidden";
            for (const commit of state.commits.slice(0, 6)) {
              const row = document.createElement("div");
              row.className = "px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] bg-[var(--sp-base)]";
              const left = document.createElement("div");
              left.className = "flex items-center gap-2 min-w-0";
              const sha = document.createElement("span");
              sha.className = "font-mono text-[var(--sp-accent)] shrink-0";
              sha.textContent = String(commit.hash || "").slice(0, 7);
              const msg = document.createElement("span");
              msg.className = "text-[var(--sp-text)] truncate";
              msg.textContent = String(commit.message || "").split("\n")[0] || "(no message)";
              left.append(sha, msg);
              const author = document.createElement("span");
              author.className = "font-mono text-[var(--sp-text-muted)] shrink-0";
              author.textContent = String(commit.author?.name || "");
              row.append(left, author);
              list.append(row);
            }
            wrap.append(list);
          }
          host.append(wrap);
        };

        const load = async () => {
          render();
          try {
            const res = await fetch(`/api/boxes/${encodeURIComponent(boxName)}/git?limit=8`, {
              credentials: "same-origin",
            });
            const data = (await res.json().catch(() => ({}))) as {
              ok?: boolean;
              backend?: string;
              defaultBranch?: string;
              commits?: Array<{ hash: string; message: string; author?: { name?: string } }>;
              error?: string;
            };
            state.loading = false;
            state.backend = data.backend || "cloudflare-artifacts";
            state.defaultBranch = data.defaultBranch || "main";
            state.commits = Array.isArray(data.commits) ? data.commits : [];
            if (!res.ok && data.error) {state.error = data.error;}
          } catch (err) {
            state.loading = false;
            state.error = String(err);
          }
          render();
        };

        const mintToken = async (scope: "read" | "write") => {
          state.error = "";
          state.statusMsg = `Minting scoped ${scope} token…`;
          render();
          try {
            const res = await fetch(`/api/boxes/${encodeURIComponent(boxName)}/git/token`, {
              method: "POST",
              credentials: "same-origin",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ scope, ttl: 3600 }),
            });
            const data = (await res.json().catch(() => ({}))) as {
              ok?: boolean;
              token?: string;
              remote?: string;
              scope?: string;
              error?: string;
            };
            if (!res.ok || !data.ok || !data.token) {
              state.statusMsg = "";
              state.error = data.error || "Sign in as box owner to mint a Git token.";
            } else {
              state.mintedToken = data.token;
              state.mintedRemote = data.remote || "";
              state.mintScope = data.scope || scope;
              state.statusMsg = `Minted 1h ${state.mintScope} token in Cloudflare Artifacts.`;
            }
          } catch (err) {
            state.statusMsg = "";
            state.error = String(err);
          }
          render();
        };

        void load();
        return () => {
          disposed = true;
        };
      }),
      (cleanup) => Effect.sync(cleanup)
    ).pipe(Effect.as(Component.noop))
);
