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
                  : `/spore/${encodeURIComponent(String(data.box || "default"))}`;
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

interface TrunkMirrorPayload {
  ok?: boolean;
  skipped?: boolean;
  reason?: string;
  error?: string;
  delivery?: { ok?: boolean; httpStatus?: number; detail?: string };
  config?: {
    configured?: boolean;
    enabled?: boolean;
    targetRepo?: string;
    workflow?: string;
    branch?: string;
    hasToken?: boolean;
  };
  deliveries?: Array<{
    ok?: boolean;
    httpStatus?: number;
    trigger?: string;
    commitOid?: string;
    detail?: string;
    createdAt?: string;
  }>;
  workflowYaml?: string;
}

export const TrunkMirrorMount = Mount.make(
  "TrunkMirrorMount",
  { args: { boxName: Schema.String, ownerHandle: Schema.String } },
  (node: HTMLElement, args) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const boxName = String(args.boxName || node.getAttribute("data-box") || "default");
        const statusEl = node.querySelector<HTMLElement>("[data-trunk-mirror-status]");
        const outEl = node.querySelector<HTMLElement>("[data-trunk-mirror-output]");
        const repoInput = node.querySelector<HTMLInputElement>("[data-trunk-mirror-repo]");
        const workflowInput = node.querySelector<HTMLInputElement>("[data-trunk-mirror-workflow]");
        const branchInput = node.querySelector<HTMLInputElement>("[data-trunk-mirror-branch]");
        const tokenInput = node.querySelector<HTMLInputElement>("[data-trunk-mirror-token]");
        const saveBtn = node.querySelector<HTMLButtonElement>("[data-trunk-mirror-save]");
        const triggerBtn = node.querySelector<HTMLButtonElement>("[data-trunk-mirror-trigger]");
        const copyYamlBtn = node.querySelector<HTMLButtonElement>("[data-trunk-mirror-yaml]");
        const removeBtn = node.querySelector<HTMLButtonElement>("[data-trunk-mirror-remove]");
        let alive = true;
        let latestYaml = "";

        const mirror = `/api/boxes/${encodeURIComponent(boxName)}/trunk-sync`;
        const query = `?owner=${encodeURIComponent(args.ownerHandle)}`;
        const apiBase = mirror + query;

        const renderState = (data: TrunkMirrorPayload) => {
          if (typeof data.workflowYaml === "string" && data.workflowYaml) {
            latestYaml = data.workflowYaml;
          }
          const cfg = data.config;
          if (cfg?.targetRepo && repoInput && !repoInput.value) {repoInput.value = cfg.targetRepo;}
          if (cfg?.workflow && workflowInput) {workflowInput.value = cfg.workflow;}
          if (cfg?.branch && branchInput) {branchInput.value = cfg.branch;}
          if (!cfg?.configured || !cfg.enabled) {
            setText(
              statusEl,
              "Not configured. On every push to main, Spore can trigger a GitHub Actions workflow that pulls main directly from Spore."
            );
          } else {
            const last = Array.isArray(data.deliveries) ? data.deliveries[0] : null;
            const lastSummary = last
              ? ` · Last: ${last.ok ? "OK" : "FAIL"} (${String(last.httpStatus || 0)} · ${String(last.trigger || "push")}${last.commitOid ? ` · ${last.commitOid.slice(0, 7)}` : ""})`
              : "";
            setText(
              statusEl,
              `Active · ${String(cfg.targetRepo || "")} (${String(cfg.workflow || "sync-from-spore.yml")}@${String(cfg.branch || "main")})${cfg.hasToken ? " · token saved" : ""}${lastSummary}`
            );
          }
        };

        const refresh = async () => {
          try {
            const res = await fetch(apiBase, { cache: "no-store" });
            if (res.status === 401 || res.status === 403) {
              if (alive) {setText(statusEl, "Sign in as the repo owner to configure automatic GitHub trunk mirroring.");}
              return;
            }
            const data = (await res.json().catch(() => null)) as TrunkMirrorPayload | null;
            if (!alive || !data) {return;}
            renderState(data);
          } catch {
            if (alive) {setText(statusEl, "Could not load trunk mirror settings.");}
          }
        };

        const onSave = () => {
          void (async () => {
            if (saveBtn) {saveBtn.disabled = true;}
            setText(outEl, "Saving trunk mirror settings…");
            try {
              const res = await fetch(apiBase, {
                method: "PUT",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  enabled: true,
                  kind: "github-workflow",
                  targetRepo: repoInput?.value.trim() || "",
                  workflow: workflowInput?.value.trim() || "sync-from-spore.yml",
                  branch: branchInput?.value.trim() || "main",
                  token: tokenInput?.value.trim() || "",
                }),
              });
              const data = (await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }))) as {
                ok?: boolean;
                error?: string;
                config?: {
                  configured?: boolean;
                  enabled?: boolean;
                  targetRepo?: string;
                  workflow?: string;
                  branch?: string;
                  hasToken?: boolean;
                };
                deliveries?: Array<{
                  ok?: boolean;
                  httpStatus?: number;
                  trigger?: string;
                  commitOid?: string;
                  detail?: string;
                  createdAt?: string;
                }>;
                workflowYaml?: string;
              };
              if (!res.ok || !data.ok) {
                setText(outEl, String(data.error || `Save failed (HTTP ${res.status})`));
                return;
              }
              if (tokenInput) {tokenInput.value = "";}
              renderState(data);
              setText(outEl, "Saved. Pushes to main will now dispatch the GitHub pull workflow.");
            } catch (err) {
              setText(outEl, String(err instanceof Error ? err.message : err));
            } finally {
              if (saveBtn) {saveBtn.disabled = false;}
            }
          })();
        };

        const onTrigger = () => {
          void (async () => {
            if (triggerBtn) {triggerBtn.disabled = true;}
            setText(outEl, "Dispatching GitHub pull workflow…");
            try {
              const res = await fetch(`${mirror}/trigger${query}`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({}),
              });
              const data = (await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }))) as {
                ok?: boolean;
                skipped?: boolean;
                reason?: string;
                error?: string;
                delivery?: { ok?: boolean; httpStatus?: number; detail?: string };
                config?: {
                  configured?: boolean;
                  enabled?: boolean;
                  targetRepo?: string;
                  workflow?: string;
                  branch?: string;
                  hasToken?: boolean;
                };
                deliveries?: Array<{
                  ok?: boolean;
                  httpStatus?: number;
                  trigger?: string;
                  commitOid?: string;
                  detail?: string;
                  createdAt?: string;
                }>;
              };
              renderState(data);
              if (data.skipped) {
                setText(outEl, String(data.reason || "Mirror is not enabled yet."));
              } else if (data.ok) {
                setText(outEl, `DISPATCHED · ${String(data.delivery?.detail || "GitHub Actions triggered")}`);
              } else {
                setText(outEl, `FAILED · ${String(data.delivery?.detail || data.error || `HTTP ${res.status}`)}`);
              }
            } catch (err) {
              setText(outEl, String(err instanceof Error ? err.message : err));
            } finally {
              if (triggerBtn) {triggerBtn.disabled = false;}
            }
          })();
        };

        const onCopyYaml = () => {
          void (async () => {
            if (!latestYaml) {
              setText(outEl, "Workflow YAML not loaded yet.");
              return;
            }
            try {
              await navigator.clipboard.writeText(latestYaml);
              setText(outEl, "Copied .github/workflows/sync-from-spore.yml to clipboard.");
            } catch {
              setText(outEl, latestYaml);
            }
          })();
        };

        const onRemove = () => {
          void (async () => {
            if (removeBtn) {removeBtn.disabled = true;}
            try {
              const res = await fetch(apiBase, { method: "DELETE" });
              const data = (await res.json().catch(() => null)) as TrunkMirrorPayload | null;
              if (data) {renderState(data);}
              setText(outEl, "Trunk mirror disabled and token removed.");
            } finally {
              if (removeBtn) {removeBtn.disabled = false;}
            }
          })();
        };

        saveBtn?.addEventListener("click", onSave);
        triggerBtn?.addEventListener("click", onTrigger);
        copyYamlBtn?.addEventListener("click", onCopyYaml);
        removeBtn?.addEventListener("click", onRemove);
        void refresh();

        return () => {
          alive = false;
          saveBtn?.removeEventListener("click", onSave);
          triggerBtn?.removeEventListener("click", onTrigger);
          copyYamlBtn?.removeEventListener("click", onCopyYaml);
          removeBtn?.removeEventListener("click", onRemove);
        };
      }),
      (cleanup) => Effect.sync(() => cleanup())
    ).pipe(Effect.as(Component.noop))
);

export const GITHUB_IMPORT_PLACEHOLDER = `https:${SLASHES}github.com/cloudflare/mcp/tree/main/apps/workers-bindings`;
