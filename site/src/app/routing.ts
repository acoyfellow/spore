import { startProdHotReloadWatcher, saveReloadState } from '../hot-reload';
import { Effect, Layer, Queue, Schema, Stream } from "effect";
import { Command, Component, Mount, UiSchema } from "effect/ui";
import { BrowserHost, Html } from "effect/ui/html";
import { adjustSporeFontSize, announceSporeNotice, attachSporeTerminal, dispatchSporeCommand, sendSporeKey, syncCloudtermTheme } from '../term';
import type { TermEvent } from '../term';
import { DOC_PAGES, docPathFromSlug, docSlugFromPath, renderDocs } from '../docs';
import type { DocSlug } from '../docs';
import { INITIAL_ADMIN_STATE, renderAdminPage } from '../admin';
import type { AdminOverviewData, AdminState } from '../admin';
import { DEMO_DEFAULT_TASKS, INITIAL_DEMO_STATE, renderDemoPage } from '../demo';
import type { DemoPageState, VerifiedRunResult } from '../demo';
import { renderHomePage } from '../home';
import type { HomeFeedTab } from '../home';
import { INITIAL_AUTH_STATE, appShell, sharedTopBar } from '../chrome';
import type { AuthState, SavedBox } from '../chrome';
import { INITIAL_BOX_STATUS, STARTER_IMAGES, renderBoxView, renderCreateBox, renderLabsView } from '../droplet';
import type { ActiveLabId, BoxStatus, BoxTab, CreateBoxForm, SnapshotItem, SporeRuntimeId, StarterImageId } from '../droplet';
import { INITIAL_CRASH_STATE, INITIAL_REGRET_STATE, INITIAL_TOOLSHED_STATE } from '../stages';
import type { CrashStageState, RegretStageState, ToolShedStageState } from '../stages';
import { INITIAL_DETONATE_STATE, INITIAL_FAULT_STATE, INITIAL_HEISEN_STATE, INITIAL_SPLIT_STATE, INITIAL_VALKEY_STATE } from '../stages-unhinged';
import type { DetonateState, FaultDiskState, HeisenbugState, SplitBrainState, ValkeyStageState } from '../stages-unhinged';
import { INITIAL_CADICAL_STATE, INITIAL_LLMFS_STATE, INITIAL_NATS_STATE, INITIAL_REDTEAMC_STATE, INITIAL_SWARMFS_STATE, INITIAL_TCC_STATE, INITIAL_XRAY_STATE } from '../stages-unhinged2';
import type { CadicalState, LlmFsState, NatsState, RedTeamCState, SwarmFsState, TccRenderState, XrayState } from '../stages-unhinged2';
import { INITIAL_POLYGLOT_STATE } from '../stages-polyglot';
import type { PolyglotState } from '../stages-polyglot';
import { INITIAL_ASSAY_STATE } from '../stages-assay';
import type { AssayState } from '../stages-assay';
import { INITIAL_PASSPORT_STATE } from '../stages-passport';
import type { PassportState } from '../stages-passport';
import { INITIAL_SEMGUARD_STATE } from '../stages-semguard';
import type { SemguardState } from '../stages-semguard';
import { INITIAL_GROUNDING_STATE } from '../stages-grounding';
import type { GroundingState } from '../stages-grounding';
import { INITIAL_THESIS_STATE } from '../stages-thesis';
import type { ThesisState } from '../stages-thesis';
import { INITIAL_GUI_LAB_STATE } from '../stages-gui';
import type { GuiAppId, GuiLabState } from '../stages-gui';
import { INITIAL_SYNTH_STATE } from '../spores/stage-synth';
import type { SynthLabState } from '../spores/stage-synth';
import { INITIAL_KPATCH_STATE } from '../spores/stage-kpatch';
import type { KpatchLabState } from '../spores/stage-kpatch';
import { INITIAL_SAVETREE_STATE } from '../spores/stage-savetree';
import type { SaveTreeLabState } from '../spores/stage-savetree';
import { INITIAL_BROWSERFS_STATE } from '../spores/stage-browserfs';
import type { BrowserFsLabState } from '../spores/stage-browserfs';
import { INITIAL_OSCILLOSCOPE_STATE } from '../spores/stage-oscilloscope';
import type { OscilloscopeLabState } from '../spores/stage-oscilloscope';
import { INITIAL_CAM_STATE } from '../spores/stage-cam';
import type { CamLabState } from '../spores/stage-cam';
import { INITIAL_PROOF_STATE } from '../spores/stage-proof';
import type { ProofBundleView, ProofLabState } from '../spores/stage-proof';
import { INITIAL_TRACES_STATE } from '../spores/stage-traces';
import type { TraceToolsState } from '../spores/stage-traces';
import { INITIAL_V8SIDECAR_STATE } from '../spores/stage-v8sidecar';
import type { V8SidecarState } from '../spores/stage-v8sidecar';
import { INITIAL_WAVE_HUB_STATE, applyWaveActionResult, applyWaveFieldChange, markWaveBusy, renderWaveLabStage, runWaveActionAsync } from '../spores/stage-wave-interactive';
import type { WaveHubState } from '../spores/stage-wave-interactive';
import { renderCommunityFeedView } from "../spores/stage-community";
import { renderPublicProfileView } from "../spores/stage-profile";
import { renderAccountView } from "../spores/stage-account";
import { attachSporeEventsSocket } from "../spores/spore-events";
import type { RepoActions } from "../spores/stage-repo";
import {
  reduceSporeShellState,
  renderSporeShellView,
  resetSporeShellForBox,
} from "../spores/spore-shell";
import type { SporeShellState } from "../spores/spore-shell";
import { INITIAL_SKETCH_STATE, reduceSketchState, renderSketchPage } from "../sketch";
import type { SketchState } from "../sketch";
import { resolveLabBoxName } from "../labs-catalog";
import { installPwaViewportHygiene } from "../pwa-viewport";
import { attachDisplayCanvas } from "../display-embed";
import { INITIAL_ALLOWLIST_FORM } from '../box-drawer';
import type { AllowlistFormState, NetAllowlistRule, NetLogEntry } from '../box-drawer';
import type { BoxConsoleTab } from "../droplet";
import { INITIAL_MULTIPLAYER_STATE, INITIAL_SKIN_STATE, INITIAL_TIMETRAVEL_STATE, INITIAL_TUI_STATE } from '../stages-wave3';
import type { MultiplayerState, SkinState, TimeTravelFrame, TimeTravelState, TuiState } from '../stages-wave3';
import {
  attachEmbeddedPty,
  disconnectEmbeddedPty,
  sendEmbeddedPtyInput,
  serializeEmbeddedPty,
} from "../pty-embed";
import { getLabEntry } from '../labs-catalog';
import type { LabCategoryId, LabSortId } from '../labs-catalog';


import { ActiveLabSchema, DocSlugSchema } from "./state";
import type { PageKind, Theme } from "./state";

export const applyThemeDom = (theme: Theme) => {
  const root = document.documentElement;
  if (theme === "dark") {root.classList.add("dark");}
  else {root.classList.remove("dark");}
  syncCloudtermTheme();
  try {
    localStorage.setItem("spore-theme", theme);
  } catch {}
};

export const parseRoute = (
  pathname: string,
  search: string
): {
  page: PageKind;
  docSlug: DocSlug;
  box: string | null;
  tab: BoxTab;
  lab: ActiveLabId | null;
  owner: string | null;
} => {
  const params = new URLSearchParams(search);
  const clean = pathname.replace(/\/+$/, "");
  const validLabs = new Set<ActiveLabId>([
    "gui",
    "thesis",
    "timetravel",
    "tui",
    "multiplayer",
    "skin",
    "grounding",
    "semguard",
    "passport",
    "assay",
    "polyglot",
    "regret",
    "fault",
    "valkey",
    "heisen",
    "split",
    "detonate",
    "crash",
    "shed",
    "swarmfs",
    "llmfs",
    "tcc",
    "cadical",
    "nats",
    "xray",
    "redteamc",
    "synth",
    "kpatch",
    "savetree",
    "browserfs",
    "oscilloscope",
    "cam",
    "proof",
    "traces",
    "v8sidecar",
    "cell",
    "workflows",
    "memfs",
    "queues",
    "iceberg",
    "mailfs",
    "aigw",
    "grove",
    "ifcverify",
    "offline",
    "cffs",
    "mariovm",
    "xnu-edge",
    "killjoy",
    "heist-os",
    "cast-mario",
    "talkto",
    "train-do",
    "kernel3d",
    "universes",
    "splat",
    "world3d",
    "swarm3d",
    "circuit",
    "policy-circuit",
    "divergence",
  ]);
  if (clean === "/new") {
    return { page: "new", docSlug: "install", box: null, tab: "console", lab: null, owner: null };
  }
  if (clean === "/account") {
    return { page: "account", docSlug: "install", box: null, tab: "console", lab: null, owner: null };
  }
  if (clean === "/explore" || clean === "/feed") {
    return { page: "explore", docSlug: "install", box: null, tab: "console", lab: null, owner: null };
  }
  if (clean === "/cell") {
    return { page: "cell", docSlug: "install", box: null, tab: "console", lab: null, owner: null };
  }
  if (clean === "/offline") {
    return { page: "offline", docSlug: "install", box: null, tab: "console", lab: null, owner: null };
  }
  if (clean === "/admin") {
    return { page: "admin", docSlug: "install", box: null, tab: "console", lab: null, owner: null };
  }
  if (clean === "/demo") {
    return { page: "demo", docSlug: "install", box: null, tab: "console", lab: null, owner: null };
  }
  if (clean === "/sketch") {
    return { page: "sketch", docSlug: "install", box: null, tab: "console", lab: null, owner: null };
  }
  if (clean.startsWith("/u/")) {
    const handle = decodeURIComponent(clean.slice("/u/".length)).replaceAll(/[^a-zA-Z0-9._-]/g, "");
    if (handle) {return { page: "profile", docSlug: "install", box: handle, tab: "console", lab: null, owner: null };}
  }
  if (clean.startsWith("/repo/")) {
    const box = decodeURIComponent(clean.slice("/repo/".length)).replaceAll(/[^a-zA-Z0-9._-]/g, "");
    if (box) {return { page: "repo", docSlug: "install", box, tab: "console", lab: null, owner: "spore" };}
  }
  if (clean === "/labs" || clean.startsWith("/labs/") || (clean === "" && params.get("lab"))) {
    const qLab = clean.startsWith("/labs/") ? decodeURIComponent(clean.slice("/labs/".length)) : params.get("lab");
    const lab = qLab && validLabs.has(qLab as ActiveLabId) ? (qLab as ActiveLabId) : null;
    return { page: "labs", docSlug: "install", box: null, tab: "console", lab, owner: lab ? "spore" : null };
  }
  if (clean.startsWith("/p/")) {
    return { page: "labs", docSlug: "install", box: null, tab: "console", lab: "proof", owner: "spore" };
  }
  const doc = docSlugFromPath(pathname);
  if (doc) {
    return { page: "docs", docSlug: doc, box: null, tab: "console", lab: null, owner: null };
  }
  if (clean.startsWith("/box/")) {
    const name = decodeURIComponent(clean.slice("/box/".length)).replaceAll(/[^a-zA-Z0-9._-]/g, "");
    if (name) {return { page: "repo", docSlug: "install", box: name, tab: "console", lab: null, owner: null };}
  }
  if (clean.startsWith("/spore/") || clean.startsWith("/acoyfellow/")) {
    const isAcoyfellow = clean.startsWith("/acoyfellow/");
    const owner = isAcoyfellow ? "acoyfellow" : "spore";
    const slug = decodeURIComponent(clean.slice(isAcoyfellow ? "/acoyfellow/".length : "/spore/".length));
    if (slug === "regret-button") {
      return { page: "labs", docSlug: "install", box: null, tab: "console", lab: "regret", owner };
    }
    if (slug === "mcp-crash-test") {
      return { page: "labs", docSlug: "install", box: null, tab: "console", lab: "crash", owner };
    }
    if (slug === "tool-shed") {
      return { page: "labs", docSlug: "install", box: null, tab: "console", lab: "shed", owner };
    }
    if (validLabs.has(slug as ActiveLabId)) {
      return { page: "labs", docSlug: "install", box: null, tab: "console", lab: slug as ActiveLabId, owner };
    }
    const cleanBox = (params.get("box") || slug).replaceAll(/[^a-zA-Z0-9._-]/g, "");
    if (cleanBox.startsWith("lab-")) {
      const maybeLab = cleanBox.slice("lab-".length) as ActiveLabId;
      if (validLabs.has(maybeLab)) {
        return { page: "labs", docSlug: "install", box: null, tab: "console", lab: maybeLab, owner };
      }
      return { page: "repo", docSlug: "install", box: cleanBox, tab: "console", lab: null, owner };
    }
    return { page: "repo", docSlug: "install", box: cleanBox || slug, tab: "console", lab: null, owner };
  }
  const ghMatch = /^\/([a-z0-9][a-z0-9_-]{1,31})\/([a-z0-9][a-z0-9._-]{0,63})$/i.exec(clean);
  if (ghMatch) {
    return { page: "repo", docSlug: "install", box: ghMatch[2], tab: "console", lab: null, owner: ghMatch[1] };
  }
  const singleProfileMatch = /^\/([a-z0-9][a-z0-9_-]{1,31})$/i.exec(clean);
  if (singleProfileMatch) {
    const reserved = new Set([
      "api", "auth", "box", "boxes", "brand", "cell", "demo", "docs", "explore", "feed",
      "git", "health", "lab", "labs", "live", "mcp", "new", "offline", "p", "pi",
      "preview", "repo", "sketch", "admin", "u", "ws", "account",
    ]);
    const candidate = singleProfileMatch[1].toLowerCase();
    if (!reserved.has(candidate)) {
      return { page: "profile", docSlug: "install", box: candidate, tab: "console", lab: null, owner: null };
    }
  }
  return { page: "home", docSlug: "install", box: null, tab: "console", lab: null, owner: null };
};

export const syncDocumentTitle = (
  page: PageKind,
  docSlug: DocSlug,
  box: string | null,
  lab: ActiveLabId | null = null
) => {
  if (page === "docs") {
    const meta = DOC_PAGES.find((d) => d.slug === docSlug);
    document.title = meta ? `${meta.label} · docs — spore` : "docs — spore";
    return;
  }
  if (page === "new") {
    document.title = "Create a Box — spore";
    return;
  }
  if (page === "explore") {
    document.title = "Explore · Community Boxes — spore";
    return;
  }
  if (page === "cell") {
    document.title = "spore-cell · User-Owned Cloudflare Account — spore";
    return;
  }
  if (page === "offline") {
    document.title = "Offline Browser Mode — spore";
    return;
  }
  if (page === "admin") {
    document.title = "Admin · Usage & Telemetry — spore";
    return;
  }
  if (page === "demo") {
    document.title = "Verified Run Demo — spore";
    return;
  }
  if (page === "sketch") {
    document.title = "Shell Sketchboard — spore";
    return;
  }
  if (page === "account") {
    document.title = "Account — spore";
    return;
  }
  if (page === "profile" && box) {
    document.title = `@${box} — spore`;
    return;
  }
  if (page === "repo" && box) {
    document.title = `${box} — spore`;
    return;
  }
  if (page === "labs") {
    document.title = lab ? `${getLabEntry(lab).title} · Labs — spore` : "Labs Catalog — spore";
    return;
  }
  if (page === "box" && box) {
    document.title = `${box} — spore`;
    return;
  }
  document.title = "Spore — Edge computers without containers";
};

export const pushRouteUrl = (
  page: PageKind,
  docSlug: DocSlug,
  box: string | null,
  lab: ActiveLabId | null = null,
  owner: string | null = null
) => {
  try {
    let target = "/";
    if (page === "docs") {target = docPathFromSlug(docSlug);}
    else if (page === "new") {target = "/new";}
    else if (page === "account") {target = "/account";}
    else if (page === "explore") {target = "/explore";}
    else if (page === "cell") {target = "/cell";}
    else if (page === "offline") {target = "/offline";}
    else if (page === "admin") {target = "/admin";}
    else if (page === "demo") {target = "/demo";}
    else if (page === "sketch") {target = "/sketch";}
    else if (page === "profile" && box) {target = `/${encodeURIComponent(box)}`;}
    else if (page === "repo" && box) {target = `/${encodeURIComponent(owner || "spore")}/${encodeURIComponent(box)}`;}
    else if (page === "labs") {target = lab ? `/spore/${encodeURIComponent(lab)}` : "/explore";}
    else if (page === "box" && box) {target = `/${encodeURIComponent(owner || "spore")}/${encodeURIComponent(box)}`;}
    if (location.pathname + location.search !== target) {
      history.pushState({ page, docSlug, box, lab, owner }, "", target);
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      }
    }
    syncDocumentTitle(page, docSlug, box, lab);
  } catch {}
};

