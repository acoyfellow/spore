import {boxMetaUrl} from "./repo-path";
import { Effect, Queue, Schema, Stream } from "effect";
import { Command, Component, Mount } from "effect/ui";
import { fetchJsonDeduped, invalidateDedupedGet } from "./fetch-dedupe";
import {
  adjustSporeFontSize,
  announceSporeNotice,
  attachSporeTerminal,
  dispatchSporeCommand,
  sendSporeKey,
} from '../term';
import type { TermEvent } from '../term';
import { INITIAL_AUTH_STATE } from '../chrome';
import type { SavedBox } from '../chrome';
import type { SnapshotItem } from '../droplet';
import type { WaveHubState } from '../spores/stage-wave-interactive';
import { attachSporeEventsSocket } from "../spores/spore-events";
import { attachDisplayCanvas } from "../display-embed";
import type { NetAllowlistRule, NetLogEntry } from '../box-drawer';
import { attachEmbeddedPty, disconnectEmbeddedPty, sendEmbeddedPtyInput, serializeEmbeddedPty } from "../pty-embed";


import {
  ActiveLabSchema,
  AppMessage,
  DocSlugSchema,
  PageKind,
  StarterImageSchema,
  Theme,
} from "./state";
import { applyThemeDom, parseRoute, pushRouteUrl, syncDocumentTitle } from "./routing";

export const RunDemoVerifiedCmd = Command.make(
  "RunDemoVerifiedCmd",
  { args: { task: Schema.String, runMode: Schema.Literals(["normal", "redteam"]) } },
  ({ task, runMode }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch("/api/verified-run", {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ task, mode: runMode }),
        });
        const payload = await res.json().catch(() => null);
        return AppMessage.DemoRunDone({
          payload,
          error: res.ok ? null : String((payload as { error?: string } | null)?.error || `HTTP ${res.status}`),
        });
      } catch (err) {
        return AppMessage.DemoRunDone({
          payload: null,
          error: String(err instanceof Error ? err.message : err),
        });
      }
    })
);

export const LoadAdminOverviewCmd = Command.make("LoadAdminOverviewCmd", {}, () =>
  Effect.promise(async () => {
    try {
      const res = await fetch("/api/admin/overview", {
        method: "GET",
        credentials: "same-origin",
        headers: { accept: "application/json" },
      });
      const payload = await res.json().catch(() => null);
      return AppMessage.AdminLoaded({
        status: res.status,
        payload,
        error: res.ok ? null : String((payload as { error?: string } | null)?.error || `HTTP ${res.status}`),
      });
    } catch (err) {
      return AppMessage.AdminLoaded({
        status: 0,
        payload: null,
        error: String(err instanceof Error ? err.message : err),
      });
    }
  })
);

export const LoadBoxStatusCmd = Command.make("LoadBoxStatusCmd", { args: { box: Schema.String } }, ({ box }) =>
  Effect.promise(async () => {
    const q = `?box=${encodeURIComponent(box)}`;
    const [filesRes, binsRes, mcpRes, r2Res, netRes, snapRes, mountRes, rulesRes, logRes] = await Promise.all([
      fetch(`/api/files${q}`).then((r) => r.json()).catch(() => ({})),
      fetch(`/api/bins/status${q}`).then((r) => r.json()).catch(() => ({})),
      fetch(`/api/mcpfs/status${q}`).then((r) => r.json()).catch(() => ({})),
      fetch(`/api/r2/status${q}`).then((r) => r.json()).catch(() => ({})),
      fetch(`/api/net/policy${q}`).then((r) => r.json()).catch(() => ({})),
      fetch(`/api/snapshot/list${q}`).then((r) => r.json()).catch(() => ({})),
      fetch(`/api/repo/status${q}`).then((r) => r.json()).catch(() => ({})),
      fetch(`/api/net/rules${q}`).then((r) => r.json()).catch(() => ({})),
      fetch(`/api/net/log${q}`).then((r) => r.json()).catch(() => ({})),
    ]);
    const files = Array.isArray(filesRes?.files) ? (filesRes.files as Array<{ size?: number }>) : [];
    const wsBytes = files.reduce((acc, f) => acc + Number(f?.size || 0), 0);
    const servers = Array.isArray(mcpRes?.servers)
      ? (mcpRes.servers as Array<{ name: string }>).map((s) => s.name)
      : ["peer"];
    const rawSnaps = Array.isArray(snapRes?.generations)
      ? snapRes.generations
      : Array.isArray(snapRes?.snapshots)
        ? snapRes.snapshots
        : [];
    const snaps = rawSnaps as Array<SnapshotItem>;
    const allowed = Array.isArray(netRes?.policy?.allow)
      ? (netRes.policy.allow as Array<string>)
      : Array.isArray(netRes?.allowedHosts)
        ? (netRes.allowedHosts as Array<string>)
        : [];
    const rules = Array.isArray(rulesRes?.rules) ? (rulesRes.rules as Array<NetAllowlistRule>) : [];
    const netLog = Array.isArray(logRes?.entries)
      ? (logRes.entries as Array<NetLogEntry>)
      : Array.isArray(logRes?.log)
        ? (logRes.log as Array<NetLogEntry>)
        : [];
    return AppMessage.BoxStatusLoaded({
      payload: {
        loading: false,
        wsFiles: files.length,
        wsBytes,
        binsFetched: Number(binsRes?.fetched || 0),
        binsTotal: Array.isArray(binsRes?.available) ? binsRes.available.length : 14,
        mcpServers: servers,
        r2Files: Number(r2Res?.fileCount || 0),
        repoMounted: mountRes?.mounted ? String(mountRes.repo || "mounted") : null,
        netAllowed: allowed,
        netRules: rules,
        netLog,
        snapshots: snaps,
      },
    });
  })
);

export const UpdateBoxSharesCmd = Command.make(
  "UpdateBoxSharesCmd",
  { args: { owner: Schema.String, box: Schema.String, sharedWith: Schema.Array(Schema.String) } },
  ({ owner, box, sharedWith }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch(boxMetaUrl(box,owner), {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sharedWith }),
        });
        invalidateDedupedGet(boxMetaUrl(box,owner));
        const data = await res.json().catch(() => ({})) as Record<string,unknown>;
        return AppMessage.BoxSharesUpdated({payload:{...data,ok:res.ok && data.ok===true,owner,target:box}});
      } catch (error) {
        return AppMessage.BoxSharesUpdated({payload:{owner,target:box,ok:false,error:String(error)}});
      }
    })
);

export const LaunchBoxDisplayCmd = Command.make(
  "LaunchBoxDisplayCmd",
  { args: { box: Schema.String, appId: Schema.Literals(["hud", "paint", "invaders", "calc", "custom"]) } },
  ({ box, appId }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch(`/api/lab/gui?box=${encodeURIComponent(box)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "launch", appId }),
        });
        const payload = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
        return AppMessage.BoxDisplayLaunched({ payload });
      } catch (error) {
        return AppMessage.BoxDisplayLaunched({ payload: { ok: false, error: String(error) } });
      }
    })
);

export const RunSynthCmd = Command.make(
  "RunSynthCmd",
  { args: { preset: Schema.String, expr: Schema.String } },
  ({ preset, expr }) =>
    Effect.promise(async () => {
      const payload = await fetchLabJson(
        "/api/lab/synth",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ preset, expr }),
        },
        "C Audio Synth"
      );
      return AppMessage.SynthRunDone({ payload });
    })
);

export const RunKpatchCmd = Command.make("RunKpatchCmd", {}, () =>
  Effect.promise(async () => {
    const payload = await fetchLabJson(
      "/api/lab/kpatch",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      },
      "Zero-Reboot kpatch"
    );
    return AppMessage.KpatchRunDone({ payload });
  })
);

export const RunSaveTreeCmd = Command.make("RunSaveTreeCmd", {}, () =>
  Effect.promise(async () => {
    const payload = await fetchLabJson(
      "/api/lab/savetree",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      },
      "Save-State Tree"
    );
    return AppMessage.SaveTreeRunDone({ payload });
  })
);

export const RunBrowserFsCmd = Command.make(
  "RunBrowserFsCmd",
  { args: { url: Schema.String } },
  ({ url }) =>
    Effect.promise(async () => {
      const payload = await fetchLabJson(
        "/api/lab/browserfs",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ url }),
        },
        "Plan 9 /mnt/browser"
      );
      return AppMessage.BrowserFsRunDone({ payload });
    })
);

export const RunOscilloscopeCmd = Command.make(
  "RunOscilloscopeCmd",
  { args: { fault: Schema.String } },
  ({ fault }) =>
    Effect.promise(async () => {
      const payload = await fetchLabJson(
        "/api/lab/oscilloscope",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ fault }),
        },
        "Kernel Oscilloscope"
      );
      return AppMessage.OscRunDone({ payload });
    })
);

export const RunCamCmd = Command.make(
  "RunCamCmd",
  { args: { filter: Schema.String, frame: Schema.Number } },
  ({ filter, frame }) =>
    Effect.promise(async () => {
      const payload = await fetchLabJson(
        "/api/lab/cam",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ filter, frame }),
        },
        "Vision Shader"
      );
      return AppMessage.CamRunDone({ payload });
    })
);

export const RunProofMintCmd = Command.make(
  "RunProofMintCmd",
  { args: { preset: Schema.String } },
  ({ preset }) =>
    Effect.promise(async () => {
      const payload = await fetchLabJson(
        "/api/lab/proof",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "mint", preset }),
        },
        "Proof of Execution"
      );
      return AppMessage.ProofMintDone({ payload });
    })
);

export const RunProofVerifyCmd = Command.make(
  "RunProofVerifyCmd",
  { args: { hash: Schema.String } },
  ({ hash }) =>
    Effect.promise(async () => {
      const payload = await fetchLabJson(
        "/api/lab/proof",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "verify", hash }),
        },
        "Proof Verify & Diff"
      );
      return AppMessage.ProofVerifyDone({ payload });
    })
);

export const LoadProofHashCmd = Command.make(
  "LoadProofHashCmd",
  { args: { hash: Schema.String } },
  ({ hash }) =>
    Effect.promise(async () => {
      const payload = await fetchLabJson(`/api/proof/${encodeURIComponent(hash)}`, { method: "GET" }, "Load Proof");
      return AppMessage.ProofMintDone({ payload });
    })
);

export const RunTracesShowcaseCmd = Command.make(
  "RunTracesShowcaseCmd",
  { args: { mode: Schema.String } },
  ({ mode }) =>
    Effect.promise(async () => {
      const payload = await fetchLabJson(
        "/api/lab/traces",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ mode }),
        },
        "Universal Box Traces"
      );
      return AppMessage.TracesRunDone({ payload });
    })
);

export const RunV8SidecarCmd = Command.make(
  "RunV8SidecarCmd",
  { args: { preset: Schema.String, code: Schema.String } },
  ({ preset, code }) =>
    Effect.promise(async () => {
      const payload = await fetchLabJson(
        "/api/lab/v8sidecar",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ preset, code }),
        },
        "/mnt/v8 Sidecar"
      );
      return AppMessage.V8RunDone({ payload });
    })
);

export const EnableAddonCmd = Command.make(
  "EnableAddonCmd",
  { args: { box: Schema.String, addon: Schema.Literals(["r2", "cfdocs", "repo", "warm", "net"]) } },
  ({ box, addon }) =>
    Effect.promise(async () => {
      const q = `?box=${encodeURIComponent(box)}`;
      try {
        if (addon === "cfdocs") {
          const res = await fetch(`/api/mcpfs/mount${q}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ name: "cfdocs", url: "https:" + "//docs.mcp.cloudflare.com/mcp" }),
          });
          const data = await res.json();
          return AppMessage.AddonActionDone({
            notice: data?.ok
              ? `Mounted /mnt/mcp/cfdocs (${data.tools?.length || 0} tools).`
              : `Mount failed: ${data?.error || res.status}`,
          });
        }
        if (addon === "repo") {
          const rawInput =
            typeof document !== "undefined"
              ? (document.getElementById("drawer-mount-repo-input") as HTMLInputElement | null)?.value.trim() || ""
              : "";
          const slash = String.fromCharCode(47);
          const stripped = rawInput
            .replace(new RegExp("^https?:" + slash + slash + String.raw`(?:www\.)?github\.com` + slash, "i"), "")
            .replace(new RegExp(String.raw`^(?:www\.)?github\.com` + slash, "i"), "")
            .replace(/\.git$/i, "");
          const normalizedRepo = stripped
            .split(slash)
            .filter(Boolean)
            .slice(0, 2)
            .join(slash);
          const repo = normalizedRepo || "acoyfellow/spore";
          const res = await fetch(`/api/repo/mount${q}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ repo }),
          });
          const data = await res.json();
          return AppMessage.AddonActionDone({
            notice: data?.ok
              ? `Mounted ${repo} at /repo (${data.files || 0} files, 0 bytes cloned).`
              : `Repo mount failed: ${data?.error || res.status}`,
          });
        }
        if (addon === "warm") {
          const res = await fetch(`/api/bins/warm${q}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ names: ["micropython", "rg"] }),
          });
          const data = await res.json();
          return AppMessage.AddonActionDone({
            notice: `Pre-warmed ${data?.warmed?.length || 0} tools into /opt/spore.`,
          });
        }
        if (addon === "r2") {
          const res = await fetch(`/api/exec${q}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ cmd: String.raw`printf 'persisted in /mnt/r2\n' > /mnt/r2/hello.txt && ls /mnt/r2` }),
          });
          const data = await res.json();
          return AppMessage.AddonActionDone({
            notice: data?.ok ? "Verified /mnt/r2 storage (wrote /mnt/r2/hello.txt)." : "R2 write failed.",
          });
        }
        const res = await fetch(`/api/net/policy${q}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ allowHosts: ["api.github.com"] }),
        });
        const data = await res.json();
        return AppMessage.AddonActionDone({
          notice: data?.ok ? "Allowed outbound HTTPS to api.github.com." : "Policy update failed.",
        });
      } catch (error) {
        return AppMessage.AddonActionDone({ notice: String(error) });
      }
    })
);

async function provisionBoxAddons(opts: {
  readonly box: string;
  readonly addonR2: boolean;
  readonly addonCfDocs: boolean;
  readonly addonRepo: boolean;
  readonly addonWarm: boolean;
}): Promise<number> {
  const q = `?box=${encodeURIComponent(opts.box)}`;
  const tasks: Array<Promise<unknown>> = [];
  if (opts.addonCfDocs) {
    tasks.push(
      fetch(`/api/mcpfs/mount${q}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "cfdocs", url: "https:" + "//docs.mcp.cloudflare.com/mcp" }),
      }).catch(() => {})
    );
  }
  if (opts.addonRepo) {
    tasks.push(
      fetch(`/api/repo/mount${q}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ repo: "acoyfellow/spore" }),
      }).catch(() => {})
    );
  }
  if (opts.addonWarm) {
    tasks.push(
      fetch(`/api/bins/warm${q}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ names: ["micropython", "rg"] }),
      }).catch(() => {})
    );
  }
  if (opts.addonR2) {
    tasks.push(
      fetch(`/api/exec${q}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd: String.raw`printf 'ready\n' > /mnt/r2/readme.txt` }),
      }).catch(() => {})
    );
  }
  if (tasks.length) {
    await Promise.all(tasks);
  }
  return tasks.length;
}

export const ProvisionNewBoxAddonsCmd = Command.make(
  "ProvisionNewBoxAddonsCmd",
  {
    args: {
      box: Schema.String,
      addonR2: Schema.Boolean,
      addonCfDocs: Schema.Boolean,
      addonRepo: Schema.Boolean,
      addonWarm: Schema.Boolean,
    },
  },
  (args) =>
    Effect.promise(async () => {
      const count = await provisionBoxAddons(args);
      return AppMessage.AddonActionDone({ notice: count ? "Add-ons provisioned." : "" });
    })
);

export const ImportGitHubBoxCmd = Command.make(
  "ImportGitHubBoxCmd",
  {
    args: {
      repo: Schema.String,
      subdir: Schema.String,
      box: Schema.String,
      visibility: Schema.Literals(["private", "public"]),
      token: Schema.String,
      addonR2: Schema.Boolean,
      addonCfDocs: Schema.Boolean,
      addonRepo: Schema.Boolean,
      addonWarm: Schema.Boolean,
    },
  },
  ({ repo, subdir, box, visibility, token, addonR2, addonCfDocs, addonRepo, addonWarm }) =>
    Effect.promise(async () => {
      const statusEl = typeof document !== "undefined" ? document.getElementById("gh-import-status") : null;
      const createBtn =
        typeof document !== "undefined" ? (document.getElementById("btn-create-box-submit") as HTMLButtonElement | null) : null;
      if (createBtn) {
        createBtn.disabled = true;
        createBtn.textContent = "Importing…";
      }
      if (statusEl) {
        statusEl.textContent = "Importing repository into Durable Object workspace…";
      }
      try {
        const headers: Record<string, string> = { "content-type": "application/json" };
        if (token.trim()) {
          headers["x-github-token"] = token.trim();
        }
        const res = await fetch("/api/github/import", {
          method: "POST",
          headers,
          body: JSON.stringify({ repo, subdir, box, visibility }),
        });
        const data = (await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }))) as {
          ok?: boolean;
          error?: string;
          fileCount?: number;
          mode?: string;
          entryPath?: string | null;
          workbenchUrl?: string;
          box?: string;
          doName?: string;
        };
        if (!res.ok || !data.ok) {
          const msg = String(data.error || `Import failed (HTTP ${res.status})`);
          if (statusEl) {
            statusEl.textContent = msg;
          }
          return AppMessage.AddonActionDone({ notice: msg });
        }
        const importedBox = String(data.box || box || "default");
        await provisionBoxAddons({
          box: importedBox,
          addonR2,
          addonCfDocs,
          addonRepo,
          addonWarm,
        });
        if (statusEl) {
          statusEl.textContent = `Imported ${String(data.fileCount ?? 0)} files (${String(data.mode || "preview")}${data.entryPath ? ` · ${data.entryPath}` : ""}). Opening workbench…`;
        }
        const dest =
          typeof data.workbenchUrl === "string" && data.workbenchUrl.startsWith("/")
            ? data.workbenchUrl
            : `/box/${encodeURIComponent(importedBox)}`;
        if (typeof window !== "undefined") {
          window.location.assign(dest);
        }
        return AppMessage.AddonActionDone({ notice: `Imported ${repo}.` });
      } catch (error) {
        const msg = String(error instanceof Error ? error.message : error);
        if (statusEl) {
          statusEl.textContent = msg;
        }
        return AppMessage.AddonActionDone({ notice: msg });
      } finally {
        if (createBtn) {
          createBtn.disabled = false;
          createBtn.textContent = "Create Box";
        }
      }
    })
);

export const TakeSnapshotCmd = Command.make("TakeSnapshotCmd", { args: { box: Schema.String } }, ({ box }) =>
  Effect.promise(async () => {
    try {
      const res = await fetch(`/api/snapshot/save?box=${encodeURIComponent(box)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ label: `manual-${new Date().toISOString().slice(11, 19)}` }),
      });
      const data = await res.json();
      return AppMessage.AddonActionDone({
        notice: data?.ok
          ? `Saved snapshot gen #${data.generation} (${data.dirtyPages || 0} pages, ${data.durationMs || 0}ms).`
          : `Snapshot failed: ${data?.error || res.status}`,
      });
    } catch (error) {
      return AppMessage.AddonActionDone({ notice: String(error) });
    }
  })
);

export const RestoreSnapshotCmd = Command.make(
  "RestoreSnapshotCmd",
  { args: { box: Schema.String, gen: Schema.Number } },
  ({ box, gen }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch(`/api/snapshot/restore?box=${encodeURIComponent(box)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ generation: gen }),
        });
        const data = await res.json();
        return AppMessage.AddonActionDone({
          notice: data?.ok
            ? `Restored snapshot gen #${gen} (${data.durationMs || 0}ms · SHA-256 verified).`
            : `Restore failed: ${data?.error || res.status}`,
        });
      } catch (error) {
        return AppMessage.AddonActionDone({ notice: String(error) });
      }
    })
);

export const LoadAuthAndBoxesCmd = Command.make("LoadAuthAndBoxesCmd", {}, () =>
  Effect.promise(async () => {
    try {
      const meRes = await fetch("/api/auth/me", { credentials: "same-origin" });
      const me = (await meRes.json().catch(() => ({}))) as Record<string, unknown>;
      const authenticated = Boolean(me.authenticated && me.user);
      let boxes: Array<SavedBox> = [];
      if (authenticated) {
        const bRes = await fetch("/api/boxes", { credentials: "same-origin" });
        if (bRes.ok) {
          const bData = (await bRes.json().catch(() => ({}))) as { boxes?: Array<SavedBox> };
          if (Array.isArray(bData.boxes)) {boxes = bData.boxes;}
        }
      }
      return AppMessage.AuthStateLoaded({
        payload: {
          auth: {
            loaded: true,
            authenticated,
            user: authenticated ? me.user : null,
            loginUrl: typeof me.loginUrl === "string" ? me.loginUrl : "/auth/login",
            oauthConfigured: Boolean(me.oauthConfigured),
            localDevAllowed: Boolean(me.localDevAllowed),
          },
          boxes,
        },
      });
    } catch {
      return AppMessage.AuthStateLoaded({
        payload: { auth: { ...INITIAL_AUTH_STATE, loaded: true }, boxes: [] },
      });
    }
  })
);

export const LoadBoxMetaCmd = Command.make("LoadBoxMetaCmd", { args: { box: Schema.String, owner: Schema.NullOr(Schema.String) } }, ({ box, owner }) =>
  Effect.promise(async () => {
    try {
      const res = await fetchJsonDeduped<Record<string, unknown>>(owner ? boxMetaUrl(box,owner) : `/api/boxes/${encodeURIComponent(box)}`, {
        credentials: "same-origin",
      });
      const data = res.data || {};
      if (res.status === 401 || res.status === 403) {
        return AppMessage.BoxMetaLoaded({
          payload: {
            box, owner,
            denied: {
              status: res.status,
              error: String(data.error || "This box is private. Sign in with Cloudflare to access it."),
            },
          },
        });
      }
      if (res.ok && data.box) {
        return AppMessage.BoxMetaLoaded({ payload: { box, owner, meta: data.box, denied: null } });
      }
      return AppMessage.BoxMetaLoaded({ payload: { box, owner, meta: null, denied: null } });
    } catch {
      return AppMessage.BoxMetaLoaded({ payload: { box, owner, meta: null, denied: null } });
    }
  })
);

export const CreateBoxServerCmd = Command.make(
  "CreateBoxServerCmd",
  {
    args: {
      name: Schema.String,
      image: StarterImageSchema,
      runtime: Schema.Literals(["linux-do", "v8-isolate", "mario-vm", "circuit-box", "darwin-xnu"]),
      visibility: Schema.Literals(["private", "public"]),
    },
  },
  ({ name, image, runtime, visibility }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch("/api/boxes", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name, image, runtime, visibility }),
        });
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        return AppMessage.BoxCreatedServer({ payload: { ok: res.ok, status: res.status, ...data } });
      } catch (error) {
        return AppMessage.BoxCreatedServer({ payload: { ok: false, error: String(error) } });
      }
    })
);

export const UpdateBoxVisibilityCmd = Command.make(
  "UpdateBoxVisibilityCmd",
  { args: { owner: Schema.String, box: Schema.String, visibility: Schema.Literals(["private", "public"]) } },
  ({ owner, box, visibility }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch(boxMetaUrl(box,owner), {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ visibility }),
        });
        invalidateDedupedGet(boxMetaUrl(box,owner));
        const data = await res.json().catch(() => ({})) as Record<string,unknown>;
        return AppMessage.BoxVisibilityUpdated({payload:{...data,ok:res.ok && data.ok===true,owner,target:box}});
      } catch (error) {
        return AppMessage.BoxVisibilityUpdated({payload:{owner,target:box,ok:false,error:String(error)}});
      }
    })
);

export const LogoutCmd = Command.make("LogoutCmd", {}, () =>
  Effect.promise(async () => {
    await fetch("/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => {});
    return AppMessage.LogoutDone();
  })
);

export const DestroyBoxApiCmd = Command.make("DestroyBoxApiCmd", { args: { owner:Schema.String,box: Schema.String } }, ({ owner,box }) =>
  Effect.promise(async () => {
    if (!window.confirm(`Permanently delete ${owner}/${box} and its stored workspace?`)) {return Component.noop;}
    const url=boxMetaUrl(box,owner);
    const res=await fetch(url,{method:"DELETE",credentials:"same-origin"}).catch(()=>null);
    const data=await res?.json().catch(()=>null) as {ok?:boolean;verifiedClean?:boolean;deletedId?:string}|null;
    invalidateDedupedGet(url);
    if (!res?.ok || !data?.ok || !data.deletedId) {
      window.alert(`Could not confirm deletion of ${owner}/${box}. Refresh to check its status.`);
      return Component.noop;
    }
    if (!data.verifiedClean) {window.alert(`Removed ${owner}/${box} from the registry. Storage cleanup is unverified.`);}
    return AppMessage.BoxRemoved({owner,box,id:data.deletedId});
  })
);

export const ForkRegretCmd = Command.make("ForkRegretCmd", { args: { box: Schema.String } }, ({ box }) =>
  Effect.promise(async () => {
    try {
      const res = await fetch(`/api/lab/regret/fork?box=${encodeURIComponent(box)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      return AppMessage.RegretForkDone({ payload: await res.json() });
    } catch (error) {
      return AppMessage.RegretForkDone({ payload: { ok: false, error: String(error) } });
    }
  })
);

export const SettleRegretCmd = Command.make(
  "SettleRegretCmd",
  {
    args: {
      box: Schema.String,
      winnerId: Schema.String,
      entriesJson: Schema.String,
      rejectedJson: Schema.String,
    },
  },
  ({ box, winnerId, entriesJson, rejectedJson }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch(`/api/lab/regret/settle?box=${encodeURIComponent(box)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            winnerId,
            entries: JSON.parse(entriesJson),
            rejectedIds: JSON.parse(rejectedJson),
          }),
        });
        return AppMessage.RegretSettleDone({ payload: await res.json() });
      } catch (error) {
        return AppMessage.RegretSettleDone({ payload: { ok: false, error: String(error) } });
      }
    })
);

export const RunCrashTestCmd = Command.make("RunCrashTestCmd", { args: { url: Schema.String } }, ({ url }) =>
  Effect.promise(async () => {
    try {
      const res = await fetch("/api/lab/crash-test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url, maxTools: 3 }),
      });
      return AppMessage.CrashRunDone({ payload: await res.json() });
    } catch (error) {
      return AppMessage.CrashRunDone({ payload: { ok: false, error: String(error) } });
    }
  })
);

export const PublishToolShedCmd = Command.make(
  "PublishToolShedCmd",
  { args: { box: Schema.String, name: Schema.String, source: Schema.String, sampleInput: Schema.String } },
  ({ box, name, source, sampleInput }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch(`/api/toolshed/publish?box=${encodeURIComponent(box)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name, source, sampleInput }),
        });
        return AppMessage.ToolShedPublishDone({ payload: await res.json() });
      } catch (error) {
        return AppMessage.ToolShedPublishDone({ payload: { ok: false, error: String(error) } });
      }
    })
);

export const CallToolShedMcpCmd = Command.make(
  "CallToolShedMcpCmd",
  { args: { box: Schema.String, mcpName: Schema.String, sampleInput: Schema.String } },
  ({ box, mcpName, sampleInput }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch(`/mcp?box=${encodeURIComponent(box)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name: mcpName, arguments: { input: sampleInput } },
          }),
        });
        const json = await res.json();
        const sc = json?.result?.structuredContent;
        const preview = sc
          ? `MCP tools/call ${mcpName} → exit=${sc.exitCode} · ${sc.execMs}ms · stdout="${String(sc.stdout || "").trim()}"`
          : JSON.stringify(json).slice(0, 260);
        return AppMessage.ToolShedCallDone({ text: preview });
      } catch (error) {
        return AppMessage.ToolShedCallDone({ text: `MCP call error: ${String(error)}` });
      }
    })
);

export const RunFaultDiskCmd = Command.make("RunFaultDiskCmd", { args: { mode: Schema.String } }, ({ mode }) =>
  Effect.promise(async () => {
    try {
      const res = await fetch("/api/lab/faultdisk", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode, cutCount: 8 }),
      });
      return AppMessage.FaultRunDone({ payload: await res.json() });
    } catch (error) {
      return AppMessage.FaultRunDone({ payload: { ok: false, error: String(error) } });
    }
  })
);

export const RunValkeyTimeTravelCmd = Command.make(
  "RunValkeyTimeTravelCmd",
  { args: { jumpSeconds: Schema.Number } },
  ({ jumpSeconds }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch("/api/lab/valkey-timetravel", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jumpSeconds }),
        });
        return AppMessage.ValkeyRunDone({ payload: await res.json() });
      } catch (error) {
        return AppMessage.ValkeyRunDone({ payload: { ok: false, error: String(error) } });
      }
    })
);

export const RunHeisenbugCmd = Command.make(
  "RunHeisenbugCmd",
  { args: { script: Schema.String, replaySeed: Schema.NullOr(Schema.Number) } },
  ({ script, replaySeed }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch("/api/lab/heisenbug", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ script, forks: 8, replaySeed }),
        });
        return AppMessage.HeisenRunDone({ payload: await res.json() });
      } catch (error) {
        return AppMessage.HeisenRunDone({ payload: { ok: false, error: String(error) } });
      }
    })
);

export const RunSplitBrainCmd = Command.make(
  "RunSplitBrainCmd",
  { args: { action: Schema.String } },
  ({ action }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch("/api/lab/split-brain", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ clusterId: "theater", action }),
        });
        return AppMessage.SplitActionDone({ payload: await res.json() });
      } catch (error) {
        return AppMessage.SplitActionDone({ payload: { ok: false, error: String(error) } });
      }
    })
);

export const RunDetonateCmd = Command.make("RunDetonateCmd", { args: { payload: Schema.String } }, ({ payload }) =>
  Effect.promise(async () => {
    try {
      const res = await fetch("/api/lab/detonate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ payload }),
      });
      return AppMessage.DetonateRunDone({ payload: await res.json() });
    } catch (error) {
      return AppMessage.DetonateRunDone({ payload: { ok: false, error: String(error) } });
    }
  })
);

export const RunSwarmFsCmd = Command.make(
  "RunSwarmFsCmd",
  { args: { fileA: Schema.String, fileB: Schema.String } },
  ({ fileA, fileB }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch("/api/lab/swarmfs", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ fileA, fileB }),
        });
        return AppMessage.SwarmRunDone({ payload: await res.json() });
      } catch (error) {
        return AppMessage.SwarmRunDone({ payload: { ok: false, error: String(error) } });
      }
    })
);

export const RunLlmFsCmd = Command.make("RunLlmFsCmd", { args: { prompt: Schema.String } }, ({ prompt }) =>
  Effect.promise(async () => {
    try {
      const res = await fetch("/api/lab/llmfs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt }),
      });
      return AppMessage.LlmRunDone({ payload: await res.json() });
    } catch (error) {
      return AppMessage.LlmRunDone({ payload: { ok: false, error: String(error) } });
    }
  })
);

export const RunTccCmd = Command.make("RunTccCmd", { args: { source: Schema.String } }, ({ source }) =>
  Effect.promise(async () => {
    try {
      const res = await fetch("/api/lab/tcc-render", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source }),
      });
      return AppMessage.TccRunDone({ payload: await res.json() });
    } catch (error) {
      return AppMessage.TccRunDone({ payload: { ok: false, error: String(error) } });
    }
  })
);

export const RunCadicalCmd = Command.make("RunCadicalCmd", { args: { preset: Schema.String } }, ({ preset }) =>
  Effect.promise(async () => {
    try {
      const res = await fetch("/api/lab/cadical", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ preset }),
      });
      return AppMessage.CadicalRunDone({ payload: await res.json() });
    } catch (error) {
      return AppMessage.CadicalRunDone({ payload: { ok: false, error: String(error) } });
    }
  })
);

export const RunNatsCmd = Command.make("RunNatsCmd", { args: { message: Schema.String } }, ({ message }) =>
  Effect.promise(async () => {
    try {
      const res = await fetch("/api/lab/nats", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message }),
      });
      return AppMessage.NatsRunDone({ payload: await res.json() });
    } catch (error) {
      return AppMessage.NatsRunDone({ payload: { ok: false, error: String(error) } });
    }
  })
);

export const RunXrayCmd = Command.make("RunXrayCmd", { args: { cmd: Schema.String } }, ({ cmd }) =>
  Effect.promise(async () => {
    try {
      const res = await fetch("/api/lab/xray", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd }),
      });
      return AppMessage.XrayRunDone({ payload: await res.json() });
    } catch (error) {
      return AppMessage.XrayRunDone({ payload: { ok: false, error: String(error) } });
    }
  })
);

export const RunRedTeamCmd = Command.make("RunRedTeamCmd", { args: { source: Schema.String } }, ({ source }) =>
  Effect.promise(async () => {
    try {
      const res = await fetch("/api/lab/redteam-c", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source }),
      });
      return AppMessage.RedTeamRunDone({ payload: await res.json() });
    } catch (error) {
      return AppMessage.RedTeamRunDone({ payload: { ok: false, error: String(error) } });
    }
  })
);

export async function fetchLabJson(
  url: string,
  init: RequestInit,
  label: string,
  timeoutMs = 45_000
): Promise<Record<string, unknown>> {
  let lastErr = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);
      const raw = await res.text();
      if (!res.ok) {
        try {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          return {
            ...parsed,
            ok: false,
            error: String(parsed.error || `${label} returned HTTP ${res.status}`),
          };
        } catch {
          return {
            ok: false,
            error: `${label} failed with HTTP ${res.status} (${raw.trim().slice(0, 140) || "empty response"}). Try running again.`,
          };
        }
      }
      try {
        return JSON.parse(raw) as Record<string, unknown>;
      } catch {
        return {
          ok: false,
          error: `${label} returned invalid JSON (HTTP ${res.status}). Try running again.`,
        };
      }
    } catch (error) {
      clearTimeout(timer);
      const msg = error instanceof Error ? error.message : String(error);
      const isAbort = error instanceof Error && error.name === "AbortError";
      const isTransient = /load failed|failed to fetch|networkerror|connection/i.test(msg);
      if (isTransient && attempt === 0) {
        await new Promise((r) => { setTimeout(r, 400); });
        continue;
      }
      lastErr = isAbort
        ? `${label} timed out after ${Math.round(timeoutMs / 1000)}s while warming runtimes. Click Run again (the DO is now warm).`
        : isTransient
          ? `Connection interrupted during ${label} (${msg}). The Durable Object may have cold-started—click Run again to retry.`
          : `${label} error: ${msg}`;
      break;
    }
  }
  return { ok: false, error: lastErr || `${label} failed unexpectedly.` };
}

export const RunPolyglotCmd = Command.make("RunPolyglotCmd", {}, () =>
  Effect.promise(async () => {
    const payload = await fetchLabJson(
      "/api/lab/polyglot",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      },
      "Polyglot benchmark",
      45_000
    );
    return AppMessage.PolyglotRunDone({ payload });
  })
);

export const RunAssayCmd = Command.make(
  "RunAssayCmd",
  { args: { customCode: Schema.NullOr(Schema.String) } },
  ({ customCode }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch("/api/lab/assay", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(customCode ? { customCode } : {}),
        });
        return AppMessage.AssayRunDone({ payload: await res.json() });
      } catch (error) {
        return AppMessage.AssayRunDone({ payload: { ok: false, error: String(error) } });
      }
    })
);

export const RunThesisCmd = Command.make(
  "RunThesisCmd",
  { args: { customAmount: Schema.NullOr(Schema.Number) } },
  ({ customAmount }) =>
    Effect.promise(async () => {
      const payload = await fetchLabJson(
        "/api/lab/thesis",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(customAmount ? { customAmount } : {}),
        },
        "4-in-1 Spore Thesis lab",
        45_000
      );
      return AppMessage.ThesisRunDone({ payload });
    })
);

export const RunPassportCmd = Command.make(
  "RunPassportCmd",
  { args: { customAmount: Schema.NullOr(Schema.Number) } },
  ({ customAmount }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch("/api/lab/passport", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(customAmount ? { customAmount } : {}),
        });
        return AppMessage.PassportRunDone({ payload: await res.json() });
      } catch (error) {
        return AppMessage.PassportRunDone({ payload: { ok: false, error: String(error) } });
      }
    })
);

export const RunSemguardCmd = Command.make(
  "RunSemguardCmd",
  { args: { customRule: Schema.NullOr(Schema.String) } },
  ({ customRule }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch("/api/lab/semguard", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(customRule ? { customRule } : {}),
        });
        return AppMessage.SemguardRunDone({ payload: await res.json() });
      } catch (error) {
        return AppMessage.SemguardRunDone({ payload: { ok: false, error: String(error) } });
      }
    })
);

export const RunGroundingCmd = Command.make(
  "RunGroundingCmd",
  { args: { customClaimText: Schema.NullOr(Schema.String) } },
  ({ customClaimText }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch("/api/lab/grounding", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(customClaimText ? { customClaimText } : {}),
        });
        return AppMessage.GroundingRunDone({ payload: await res.json() });
      } catch (error) {
        return AppMessage.GroundingRunDone({ payload: { ok: false, error: String(error) } });
      }
    })
);

export const ApplyTheme = Command.make("ApplyTheme", { args: { theme: Theme } }, ({ theme }) =>
  Effect.sync(() => {
    applyThemeDom(theme);
    return Component.noop;
  })
);

export const PushUrl = Command.make(
  "PushUrl",
  {
    args: {
      page: PageKind,
      docSlug: DocSlugSchema,
      box: Schema.NullOr(Schema.String),
      renamedFrom: Schema.optional(Schema.String),
      lab: Schema.optional(Schema.NullOr(ActiveLabSchema)),
      owner: Schema.optional(Schema.NullOr(Schema.String)),
    },
  },
  ({ page, docSlug, box, lab, owner, renamedFrom }) =>
    Effect.sync(() => {
      pushRouteUrl(page, docSlug, box, lab ?? null, owner ?? null, renamedFrom);
      return Component.noop;
    })
);

export const SyncTitle = Command.make(
  "SyncTitle",
  {
    args: {
      page: PageKind,
      docSlug: DocSlugSchema,
      box: Schema.NullOr(Schema.String),
      lab: Schema.optional(Schema.NullOr(ActiveLabSchema)),
    },
  },
  ({ page, docSlug, box, lab }) =>
    Effect.sync(() => {
      syncDocumentTitle(page, docSlug, box, lab ?? null);
      return Component.noop;
    })
);

export const CopyTextCmd = Command.make("CopyTextCmd", { args: { text: Schema.String } }, ({ text }) =>
  Effect.promise(async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {}
    return Component.noop;
  })
);

export const ClearDocCopyCmd = Command.make("ClearDocCopyCmd", {}, () =>
  Effect.sleep("1600 millis").pipe(Effect.as(AppMessage.DocCopyCleared()))
);

export const RunStarterCmd = Command.make("RunStarterCmd", { args: { key: Schema.String, cmd: Schema.String } }, ({ key, cmd }) =>
  Effect.sync(() => {
    dispatchSporeCommand(key, cmd);
    return Component.noop;
  })
);

export const SendTermKeyCmd = Command.make("SendTermKeyCmd", { args: { key: Schema.String, seq: Schema.String } }, ({ key, seq }) =>
  Effect.sync(() => {
    sendSporeKey(key, seq);
    return Component.noop;
  })
);

export const AdjustTermFontCmd = Command.make(
  "AdjustTermFontCmd",
  { args: { key: Schema.String, delta: Schema.Number } },
  ({ key, delta }) =>
    Effect.sync(() => {
      adjustSporeFontSize(key, delta);
      return Component.noop;
    })
);

export const ResetBoxCmd = Command.make(
  "ResetBoxCmd",
  { args: { box: Schema.String, wipe: Schema.Boolean, termKey: Schema.String } },
  ({ box, wipe, termKey }) =>
    Effect.promise(async () => {
      const t0 = performance.now();
      await fetch(`/api/reset?box=${encodeURIComponent(box)}${wipe ? "&wipe=1" : ""}`, {
        method: "POST",
      }).catch(() => {});
      const ms = Math.max(1, Math.round(performance.now() - t0));
      announceSporeNotice(
        termKey,
        wipe ? `[box wiped & vm rebooted · ${ms}ms]` : `[vm rebooted · ${ms}ms]`
      );
      return AppMessage.ResetCompleted({ wipe });
    })
);

export const ClearResetFeedbackCmd = Command.make("ClearResetFeedbackCmd", {}, () =>
  Effect.sleep("1800 millis").pipe(Effect.as(AppMessage.ResetFeedbackCleared()))
);

export const HistoryListener = Mount.makeStream("HistoryListener", {}, () =>
  Stream.callback<AppMessage>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const onPop = () => {
          const next = parseRoute(location.pathname, location.search);
          Queue.offerUnsafe(queue, AppMessage.HistoryPopped({ ...next, parent: next.parent || "", workspace: next.workspace || "", search: location.search }));
        };
        window.addEventListener("popstate", onPop);
        return () => window.removeEventListener("popstate", onPop);
      }),
      (stop) => Effect.sync(stop)
    ).pipe(Effect.andThen(Effect.never))
  )
);

export const EmbeddedPtyMount = Mount.makeStream(
  "EmbeddedPtyMount",
  {
    args: {
      id: Schema.String,
      box: Schema.String,
      session: Schema.NullOr(Schema.String),
      epoch: Schema.Number,
      initialCmd: Schema.NullOr(Schema.String),
      restoreSnapshot: Schema.NullOr(Schema.String),
    },
  },
  (node: HTMLElement, args) =>
    Stream.callback<AppMessage>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() =>
          attachEmbeddedPty(node, {
            id: args.id,
            box: args.box,
            session: args.session,
            initialCmd: args.initialCmd,
            restoreSnapshot: args.restoreSnapshot,
            onEvent: (ev) => {
              if ((ev.kind === "peers" || ev.kind === "ready") && typeof ev.peers === "number" && args.id === "mp-alice") {
                Queue.offerUnsafe(queue, AppMessage.MpPeersUpdated({ peers: ev.peers }));
              }
            },
          })
        ),
        (stop) => Effect.sync(stop)
      ).pipe(Effect.andThen(Effect.never))
    )
);

export const DisplayCanvasMount = Mount.makeStream(
  "DisplayCanvasMount",
  {
    args: {
      box: Schema.String,
      epoch: Schema.Number,
    },
  },
  (node: HTMLElement, args) =>
    Stream.callback<AppMessage>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() =>
          attachDisplayCanvas(node, {
            box: args.box,
            autolaunch: true,
            onStats: (st) => {
              Queue.offerUnsafe(
                queue,
                AppMessage.GuiStatsUpdated({
                  connected: st.connected,
                  focused: st.focused,
                  width: st.width,
                  height: st.height,
                  frames: st.frames,
                  fps: st.fps,
                  evSent: st.evSent,
                  error: st.error ?? null,
                })
              );
            },
          })
        ),
        (stop) => Effect.sync(stop)
      ).pipe(Effect.andThen(Effect.never))
    )
);

export const RunGuiLabCmd = Command.make(
  "RunGuiLabCmd",
  {
    args: {
      box: Schema.String,
      action: Schema.Literals(["launch", "stop", "evolve"]),
      appId: Schema.NullOr(Schema.String),
      theme: Schema.NullOr(Schema.String),
      prompt: Schema.NullOr(Schema.String),
    },
  },
  ({ box, action, appId, theme, prompt }) =>
    Effect.promise(async () => {
      const res = await fetch("/api/lab/gui?box=" + encodeURIComponent(box), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action,
          appId: appId || undefined,
          theme: theme || undefined,
          prompt: prompt || undefined,
        }),
      });
      const payload = await res.json().catch(() => ({ ok: false, error: "Invalid JSON" }));
      return AppMessage.GuiActionDone({ payload: { ...payload, action } });
    })
);

export const CreateNetRuleCmd = Command.make(
  "CreateNetRuleCmd",
  {
    args: {
      box: Schema.String,
      url: Schema.String,
      methods: Schema.Array(Schema.String),
      headerName: Schema.String,
      headerValue: Schema.String,
      note: Schema.String,
    },
  },
  ({ box, url, methods, headerName, headerValue, note }) =>
    Effect.promise(async () => {
      const res = await fetch("/api/net/rules?box=" + encodeURIComponent(box), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url, methods, headerName, headerValue, note }),
      });
      const payload = await res.json().catch(() => ({ ok: false, error: "Invalid JSON" }));
      return AppMessage.NetRulesUpdated({ payload: { ...payload, op: "create" } });
    })
);

export const ToggleNetRuleCmd = Command.make(
  "ToggleNetRuleCmd",
  { args: { box: Schema.String, id: Schema.String, enabled: Schema.Boolean } },
  ({ box, id, enabled }) =>
    Effect.promise(async () => {
      const res = await fetch(`/api/net/rules/${encodeURIComponent(id)}?box=${encodeURIComponent(box)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      const payload = await res.json().catch(() => ({ ok: false, error: "Invalid JSON" }));
      return AppMessage.NetRulesUpdated({ payload: { ...payload, op: "toggle" } });
    })
);

export const DeleteNetRuleCmd = Command.make(
  "DeleteNetRuleCmd",
  { args: { box: Schema.String, id: Schema.String } },
  ({ box, id }) =>
    Effect.promise(async () => {
      const res = await fetch(`/api/net/rules/${encodeURIComponent(id)}?box=${encodeURIComponent(box)}`, {
        method: "DELETE",
      });
      const payload = await res.json().catch(() => ({ ok: false, error: "Invalid JSON" }));
      return AppMessage.NetRulesUpdated({ payload: { ...payload, op: "delete" } });
    })
);

export const RunTtRecordCmd = Command.make("RunTtRecordCmd", { args: { box: Schema.String } }, ({ box }) =>
  Effect.promise(async () => {
    const res = await fetch("/api/lab/timetravel/record?box=" + encodeURIComponent(box), { method: "POST" });
    const payload = await res.json().catch(() => ({ ok: false, error: "Invalid JSON" }));
    return AppMessage.TtRecordDone({ payload });
  })
);

export const RunTtTakeOverCmd = Command.make(
  "RunTtTakeOverCmd",
  { args: { fromBox: Schema.String, step: Schema.Number } },
  ({ fromBox, step }) =>
    Effect.promise(async () => {
      const res = await fetch("/api/lab/timetravel/takeover", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fromBox, step }),
      });
      const payload = await res.json().catch(() => ({ ok: false, error: "Invalid JSON" }));
      return AppMessage.TtTakeOverDone({ payload });
    })
);

export const RunTuiSeedCmd = Command.make(
  "RunTuiSeedCmd",
  { args: { box: Schema.String, mode: Schema.Literals(["tui", "vi"]) } },
  ({ box, mode }) =>
    Effect.promise(async () => {
      const res = await fetch("/api/lab/tui/seed?box=" + encodeURIComponent(box), { method: "POST" });
      if (res.ok) {
        const cmd = mode === "vi" ? "vi /workspace/notes.txt\r" : "sh /workspace/tui.sh\r";
        sendEmbeddedPtyInput("tui-live", cmd);
      }
      return AppMessage.TuiSeedDone({ mode, ok: res.ok });
    })
);

export const RunTuiHibernateCmd = Command.make("RunTuiHibernateCmd", { args: { box: Schema.String } }, ({ box }) =>
  Effect.promise(async () => {
    const screenSnapshot = serializeEmbeddedPty("tui-live");
    const res = await fetch("/api/snapshot/save?box=" + encodeURIComponent(box), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ windowMiB: 2 }),
    });
    const payload = await res.json().catch(() => ({ ok: false, error: "Snapshot failed" }));
    if ((payload as Record<string, unknown>)?.ok) {
      disconnectEmbeddedPty("tui-live", "[hibernated: VM RAM page-delta saved to DO SQLite · PTY closed]");
    }
    return AppMessage.TuiHibernateDone({ payload, screenSnapshot });
  })
);

export const RunTuiWakeCmd = Command.make(
  "RunTuiWakeCmd",
  { args: { box: Schema.String, generation: Schema.NullOr(Schema.Number) } },
  ({ box, generation }) =>
    Effect.promise(async () => {
      const res = await fetch("/api/snapshot/restore?box=" + encodeURIComponent(box), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(generation !== null ? { generation } : {}),
      });
      const payload = await res.json().catch(() => ({ ok: false, error: "Restore failed" }));
      return AppMessage.TuiWakeDone({ payload });
    })
);

export const SendMpDemoCmd = Command.make(
  "SendMpDemoCmd",
  { args: { target: Schema.Literals(["alice", "bob"]) } },
  ({ target }) =>
    Effect.sync(() => {
      if (target === "alice") {
        sendEmbeddedPtyInput(
          "mp-alice",
          'for i in 1 2 3; do printf "\\033[32m● shared tick %d from Alice\\033[0m\\n" "$i"; sleep 0.25; done\r'
        );
      } else {
        sendEmbeddedPtyInput(
          "mp-bob",
          'echo "hello from Bob $(date +%H:%M:%S)" >> /workspace/shared.log && tail -n 3 /workspace/shared.log\r'
        );
      }
      return Component.noop;
    })
);

export const RunMpForkCmd = Command.make("RunMpForkCmd", { args: { fromBox: Schema.String } }, ({ fromBox }) =>
  Effect.promise(async () => {
    const res = await fetch("/api/lab/wave3/fork", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fromBox }),
    });
    const payload = await res.json().catch(() => ({ ok: false, error: "Fork failed" }));
    return AppMessage.MpForkUniverseDone({ payload });
  })
);

export const RunSkinActionCmd = Command.make(
  "RunSkinActionCmd",
  { args: { box: Schema.String, action: Schema.Literals(["render", "rewrite", "brick", "reset"]) } },
  ({ box, action }) =>
    Effect.promise(async () => {
      const res = await fetch("/api/lab/skin/render?box=" + encodeURIComponent(box), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const payload = await res.json().catch(() => ({ ok: false, error: "Skin render failed" }));
      return AppMessage.SkinActionDone({ payload });
    })
);

export const RunWaveActionCmd = Command.make(
  "RunWaveActionCmd",
  {
    args: {
      action: Schema.String,
      arg: Schema.String,
      waveHub: Schema.Unknown,
      owner: Schema.optional(Schema.NullOr(Schema.String)),
      activeBox: Schema.NullOr(Schema.String),
    },
  },
  ({ action, arg, waveHub, activeBox, owner }) =>
    Effect.promise(async () => {
      const { runWaveActionAsync } = await import('../spores/stage-wave-runner');
      const payload = await runWaveActionAsync(action, arg, waveHub as WaveHubState, activeBox, owner);
      return AppMessage.WaveActionDone({ action, arg, payload, owner, activeBox });
    })
);

export const SporeTerminal = Mount.makeStream(
  "SporeTerminal",
  {
    args: {
      box: Schema.String,
      epoch: Schema.Number,
      initialCmd: Schema.NullOr(Schema.String),
    },
  },
  (node: HTMLElement, args) =>
    Stream.callback<AppMessage>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const key = `box:${args.box}:${args.epoch}`;
          return attachSporeTerminal(node, {
            key,
            sporeId: "unix-js",
            box: args.box,
            initialCmd: args.initialCmd,
            onEvent: (event: TermEvent) => {
              if (event.kind === "stats") {
                Queue.offerUnsafe(
                  queue,
                  AppMessage.UpdatedStats({ commands: event.commands, bootMs: event.bootMs })
                );
              }
            },
          });
        }),
        (detach) => Effect.sync(detach)
      ).pipe(Effect.andThen(Effect.never))
    )
);

export const SporeEventsMount = Mount.makeStream(
  "SporeEventsMount",
  { args: { box: Schema.String, owner: Schema.String } },
  (_node: HTMLElement, args) =>
    Stream.callback<AppMessage>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const scope = args.box === "__global__" ? "global" : args.box === "__owner__" ? "owner" : "repo";
          const onPtyUi = (ev: Event) => {
            const detail = (ev as CustomEvent<{ action?: string; path?: string }>).detail;
            if (!detail || typeof detail.action !== "string") {return;}
            if (detail.action === "edit" && detail.path) {
              Queue.offerUnsafe(queue, AppMessage.ShellActionTriggered({ action: "select-file", arg: detail.path }));
            } else if (detail.action === "preview") {
              Queue.offerUnsafe(queue, AppMessage.ShellActionTriggered({ action: "stage-display", arg: "" }));
            }
          };
          if (typeof window !== "undefined") {
            window.addEventListener("spore:pty-ui", onPtyUi);
          }
          const detachEvents = attachSporeEventsSocket(args.box, args.owner, (ev) => {
            Queue.offerUnsafe(
              queue,
              AppMessage.SporeLiveEventReceived({
                owner: args.owner,
                box: args.box,
                eventType: ev.type,
                path: ev.path ?? "",
                step: typeof ev.step === "number" ? ev.step : -1,
              })
            );
          }, scope);
          return () => {
            if (typeof window !== "undefined") {
              window.removeEventListener("spore:pty-ui", onPtyUi);
            }
            detachEvents();
          };
        }),
        (detach) => Effect.sync(detach)
      ).pipe(Effect.andThen(Effect.never))
    )
);

