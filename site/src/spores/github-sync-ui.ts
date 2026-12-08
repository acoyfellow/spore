import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";

const SLASHES = String.fromCharCode(47, 47);

function setText(el: Element | null, value: string): void {
  if (el) {el.textContent = value;}
}

export const GitHubImportMount = Mount.make(
  "GitHubImportMount",
  { args: {} },
  (node: HTMLElement) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const form = node.querySelector<HTMLFormElement>("#gh-import-form");
        const repoInput = node.querySelector<HTMLInputElement>("#gh-import-repo");
        const subdirInput = node.querySelector<HTMLInputElement>("#gh-import-subdir");
        const boxInput = node.querySelector<HTMLInputElement>("#gh-import-box");
        const tokenInput = node.querySelector<HTMLInputElement>("#gh-import-token");
        const submitBtn = node.querySelector<HTMLButtonElement>("#btn-gh-import-submit");
        const statusEl = node.querySelector<HTMLElement>("#gh-import-status");
        if (!form || !repoInput) {
          return () => undefined;
        }

        const handleSubmit = (ev: Event) => {
          ev.preventDefault();
          void (async () => {
            const repo = repoInput.value.trim();
            if (!repo) {
              setText(statusEl, "Enter owner/repo or a github.com URL (branch, /tree/subdir, or /pull/N).");
              return;
            }
            if (submitBtn) {
              submitBtn.disabled = true;
              submitBtn.textContent = "Importing…";
            }
            setText(statusEl, "Importing repository into private Durable Object workspace…");
            try {
              const headers: Record<string, string> = { "content-type": "application/json" };
              const token = tokenInput?.value.trim() || "";
              if (token) {headers["x-github-token"] = token;}
              const res = await fetch("/api/github/import", {
                method: "POST",
                headers,
                body: JSON.stringify({
                  repo,
                  subdir: subdirInput?.value.trim() || "",
                  box: boxInput?.value.trim() || "",
                  visibility: "private",
                }),
              });
              const data = (await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }))) as {
                ok?: boolean;
                error?: string;
                fileCount?: number;
                mode?: string;
                entryPath?: string | null;
                workbenchUrl?: string;
                box?: string;
              };
              if (tokenInput) {tokenInput.value = "";}
              if (!res.ok || !data.ok) {
                setText(statusEl, String(data.error || `Import failed (HTTP ${res.status})`));
                return;
              }
              setText(
                statusEl,
                `Imported ${String(data.fileCount ?? 0)} files (${String(data.mode || "preview")}${data.entryPath ? ` · ${data.entryPath}` : ""}). Opening workbench…`
              );
              const dest: string =
                typeof data.workbenchUrl === "string" && data.workbenchUrl.startsWith("/")
                  ? data.workbenchUrl
                  : `/box/${encodeURIComponent(String(data.box || "default"))}`;
              window.location.assign(dest);
            } catch (error) {
              setText(statusEl, String(error instanceof Error ? error.message : error));
            } finally {
              if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = "Import into Private Spore →";
              }
            }
          })();
        };

        form.addEventListener("submit", handleSubmit);
        return () => {
          form.removeEventListener("submit", handleSubmit);
        };
      }),
      (cleanup) => Effect.sync(() => cleanup())
    ).pipe(Effect.as(Component.noop))
);

export const GitHubSyncMount = Mount.make(
  "GitHubSyncMount",
  { args: { boxName: Schema.String } },
  (node: HTMLElement, args) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const boxName = String(args.boxName || node.getAttribute("data-box") || "default");
        const statusEl = node.querySelector<HTMLElement>("[data-gh-sync-status]");
        const outEl = node.querySelector<HTMLElement>("[data-gh-sync-output]");
        const branchInput = node.querySelector<HTMLInputElement>("[data-gh-sync-branch]");
        const tokenInput = node.querySelector<HTMLInputElement>("[data-gh-sync-token]");
        const dryBtn = node.querySelector<HTMLButtonElement>("[data-gh-sync-dry]");
        const pushBtn = node.querySelector<HTMLButtonElement>("[data-gh-sync-push]");
        const prCheck = node.querySelector<HTMLInputElement>("[data-gh-sync-pr]");
        let alive = true;

        const refreshStatus = async () => {
          try {
            const res = await fetch(`/api/github/status?box=${encodeURIComponent(boxName)}`, { cache: "no-store" });
            const data = (await res.json().catch(() => null)) as {
              connected?: boolean;
              origin?: { slug?: string; branch?: string; subdir?: string };
              diff?: { totalChanges?: number };
            } | null;
            if (!alive || !data) {return;}
            if (!data.connected) {
              setText(statusEl, "Not imported from GitHub yet. Import a repo on /new to enable proof-gated push.");
              return;
            }
            const slug = String(data.origin?.slug || "");
            const branch = String(data.origin?.branch || "main");
            const subdir = data.origin?.subdir ? ` (${data.origin.subdir})` : "";
            const changes = Number(data.diff?.totalChanges || 0);
            setText(statusEl, `Connected to ${slug}@${branch}${subdir} · ${changes} changed file(s)`);
          } catch {
            if (alive) {setText(statusEl, "Could not load GitHub sync status.");}
          }
        };

        const runSync = async (dryRun: boolean) => {
          if (dryBtn) {dryBtn.disabled = true;}
          if (pushBtn) {pushBtn.disabled = true;}
          setText(outEl, dryRun ? "Running proof gate & diff check…" : "Running proof gate & pushing to GitHub…");
          try {
            const headers: Record<string, string> = { "content-type": "application/json" };
            const token = tokenInput?.value.trim() || "";
            if (token) {headers["x-github-token"] = token;}
            const res = await fetch("/api/github/sync", {
              method: "POST",
              headers,
              body: JSON.stringify({
                box: boxName,
                targetBranch: branchInput?.value.trim() || "",
                openPr: Boolean(prCheck?.checked),
                dryRun,
                requireScout: true,
              }),
            });
            const data = (await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }))) as {
              ok?: boolean;
              error?: string;
              repo?: string;
              targetBranch?: string;
              commitSha?: string;
              commitUrl?: string;
              prUrl?: string;
              diff?: { added?: unknown[]; modified?: unknown[]; deleted?: unknown[] };
              proof?: { checks?: Array<{ id: string; passed: boolean; detail: string }> };
            };
            if (!dryRun && tokenInput) {tokenInput.value = "";}
            const lines: string[] = [];
            if (data.ok) {
              lines.push(
                dryRun
                  ? `DRY RUN PASS · ${String(data.repo || "")} → ${String(data.targetBranch || "")}`
                  : `SYNCED · ${String(data.repo || "")}@${String(data.targetBranch || "")} (${String(data.commitSha || "").slice(0, 8)})`
              );
            } else {
              lines.push(`BLOCKED · ${String(data.error || "Sync failed")}`);
            }
            if (data.diff) {
              lines.push(
                `diff: +${data.diff.added?.length || 0} added, ~${data.diff.modified?.length || 0} modified, -${data.diff.deleted?.length || 0} deleted`
              );
            }
            if (Array.isArray(data.proof?.checks)) {
              for (const c of data.proof.checks) {
                lines.push(`${c.passed ? "PASS" : "FAIL"} ${c.id}: ${c.detail}`);
              }
            }
            if (data.prUrl) {lines.push(`PR: ${data.prUrl}`);}
            else if (data.commitUrl) {lines.push(`Commit: ${data.commitUrl}`);}
            setText(outEl, lines.join("\n"));
          } catch (error) {
            setText(outEl, String(error instanceof Error ? error.message : error));
          } finally {
            if (dryBtn) {dryBtn.disabled = false;}
            if (pushBtn) {pushBtn.disabled = false;}
          }
        };

        const onDry = () => {
          void runSync(true);
        };
        const onPush = () => {
          void runSync(false);
        };
        dryBtn?.addEventListener("click", onDry);
        pushBtn?.addEventListener("click", onPush);
        void refreshStatus();

        return () => {
          alive = false;
          dryBtn?.removeEventListener("click", onDry);
          pushBtn?.removeEventListener("click", onPush);
        };
      }),
      (cleanup) => Effect.sync(() => cleanup())
    ).pipe(Effect.as(Component.noop))
);

export const GITHUB_IMPORT_PLACEHOLDER = `https:${SLASHES}github.com/cloudflare/mcp/tree/main/apps/workers-bindings`;
