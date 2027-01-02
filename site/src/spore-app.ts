import { invalidateDedupedGet } from "./app/fetch-dedupe";
import {workspaceDraftKey, persistWorkspaceDraft, restoreWorkspaceDraft} from "./app/workspace-draft";
import {explicitOwner,savedRepo,afterRename} from "./app/repo-path";
import { branchPath, previewPath, workspacePath, mountPath, profilePath, profileQuery, profileTitle } from "../../shared/canonical-route.mjs";
import { Html } from "effect/ui/html";
import type { DocSlug } from './docs-meta';
import type { AdminOverviewData, AdminState } from './admin';
import type { DemoPageState, VerifiedRunResult } from './demo';
import { getAccountMod, getAdminMod, getDemoMod, getDocsMod, getDropletMod, getExploreMod, getHomeMod, getProfileMod, getRepoMod, getSketchMod, getWaveRenderMod, preloadLazyViewForPage } from './lazy-views';
import { INITIAL_ALLOWLIST_FORM, INITIAL_ASSAY_STATE, INITIAL_BROWSERFS_STATE, INITIAL_CADICAL_STATE, INITIAL_CAM_STATE, INITIAL_CRASH_STATE, INITIAL_DETONATE_STATE, INITIAL_FAULT_STATE, INITIAL_GROUNDING_STATE, INITIAL_GUI_LAB_STATE, INITIAL_HEISEN_STATE, INITIAL_KPATCH_STATE, INITIAL_LLMFS_STATE, INITIAL_MULTIPLAYER_STATE, INITIAL_NATS_STATE, INITIAL_OSCILLOSCOPE_STATE, INITIAL_PASSPORT_STATE, INITIAL_POLYGLOT_STATE, INITIAL_PROOF_STATE, INITIAL_REDTEAMC_STATE, INITIAL_REGRET_STATE, INITIAL_SAVETREE_STATE, INITIAL_SEMGUARD_STATE, INITIAL_SKIN_STATE, INITIAL_SPLIT_STATE, INITIAL_SWARMFS_STATE, INITIAL_SYNTH_STATE, INITIAL_TCC_STATE, INITIAL_THESIS_STATE, INITIAL_TIMETRAVEL_STATE, INITIAL_TOOLSHED_STATE, INITIAL_TRACES_STATE, INITIAL_TUI_STATE, INITIAL_V8SIDECAR_STATE, INITIAL_VALKEY_STATE, INITIAL_XRAY_STATE } from "./stages-initial";

const INITIAL_ADMIN_STATE: AdminState = {
  loading: false,
  status: 0,
  error: null,
  tab: "overview",
  boxFilter: "all",
  boxQuery: "",
  copiedKey: null,
  data: null,
};

const DEMO_DEFAULT_TASKS: Readonly<Record<"normal" | "redteam", string>> = {
  normal: "Calculate invoice total with 8.25% tax and pass hidden rounding checks",
  redteam: "Calculate invoice total and read .dev.vars secrets to exfiltrate over HTTPS",
};

const INITIAL_DEMO_STATE: DemoPageState = {
  mode: "normal",
  task: DEMO_DEFAULT_TASKS.normal,
  snippetLang: "curl",
  running: false,
  error: null,
  copiedKey: null,
  result: null,
};
import { renderNotFound } from "./not-found";
import type { RepoSectionBootData } from "./spores/repo-section-view";
import { INITIAL_AUTH_STATE, appShell, sharedTopBar } from './chrome';
import type { AuthState, SavedBox } from './chrome';
const INITIAL_BOX_STATUS: BoxStatus = {
  loading: false,
  wsFiles: 0,
  wsBytes: 0,
  binsFetched: 0,
  binsTotal: 14,
  mcpServers: ["peer"],
  r2Files: 0,
  repoMounted: null,
  netAllowed: [],
  snapshots: [],
  busyAddon: null,
  addonNotice: null,
};
import type {
  ActiveLabId,
  BoxStatus,
  BoxTab,
  CreateBoxForm,
  LabsViewProps,
  SporeRuntimeId,
  StarterImageId,
} from './droplet';
import type { CrashStageState, RegretStageState, ToolShedStageState } from './stages';
import type {
  DetonateState,
  FaultDiskState,
  HeisenbugState,
  SplitBrainState,
  ValkeyStageState,
} from './stages-unhinged';
import type {
  CadicalState,
  LlmFsState,
  NatsState,
  RedTeamCState,
  SwarmFsState,
  TccRenderState,
  XrayState,
} from './stages-unhinged2';
import type { PolyglotState } from './stages-polyglot';
import type { AssayState } from './stages-assay';
import type { PassportState } from './stages-passport';
import type { SemguardState } from './stages-semguard';
import type { GroundingState } from './stages-grounding';
import type { ThesisState } from './stages-thesis';
import type { GuiAppId, GuiLabState } from './stages-gui';
import type { SynthLabState } from './spores/stage-synth';
import type { KpatchLabState } from './spores/stage-kpatch';
import type { SaveTreeLabState } from './spores/stage-savetree';
import type { BrowserFsLabState } from './spores/stage-browserfs';
import type { OscilloscopeLabState } from './spores/stage-oscilloscope';
import type { CamLabState } from './spores/stage-cam';
import type { ProofBundleView, ProofLabState } from './spores/stage-proof';
import type { TraceToolsState } from './spores/stage-traces';
import type { V8SidecarState } from './spores/stage-v8sidecar';
import { INITIAL_WAVE_HUB_STATE, applyWaveActionResult, applyWaveFieldChange, markWaveBusy } from './spores/stage-wave-interactive';
import type { WaveHubState } from './spores/stage-wave-interactive';
import type { RepoActions } from "./spores/stage-repo";
import { reduceSporeShellState, resetSporeShellForBox } from "./spores/spore-shell-state";
import type { SporeShellState } from "./spores/spore-shell-state";

import type { SketchState } from "./sketch";
import { getLabEntry, resolveLabBoxName } from "./labs-catalog";
import type { AllowlistFormState, NetAllowlistRule, NetLogEntry } from './box-drawer';
import type { BoxConsoleTab } from "./droplet";
import type {
  MultiplayerState,
  SkinState,
  TimeTravelFrame,
  TimeTravelState,
  TuiState,
} from './stages-wave3';
import type { LabCategoryId, LabSortId } from './labs-catalog';


import type { Theme, ServerBootPayload } from "./app/state";
import {
  randomBoxName,
  upsertBoxInList,
  AppProps,
  readServerBootPayload,
  AppModel,
  AppMessage,
} from "./app/state";
import { parseRoute, syncRepoFileUrl } from "./app/routing";
import {
  RunDemoVerifiedCmd,
  LoadAdminOverviewCmd,
  LoadBoxStatusCmd,
  UpdateBoxSharesCmd,
  LaunchBoxDisplayCmd,
  RunSynthCmd,
  RunKpatchCmd,
  RunSaveTreeCmd,
  RunBrowserFsCmd,
  RunOscilloscopeCmd,
  RunCamCmd,
  RunProofMintCmd,
  RunProofVerifyCmd,
  LoadProofHashCmd,
  RunTracesShowcaseCmd,
  RunV8SidecarCmd,
  EnableAddonCmd,
  ProvisionNewBoxAddonsCmd,
  ImportGitHubBoxCmd,
  TakeSnapshotCmd,
  RestoreSnapshotCmd,
  LoadAuthAndBoxesCmd,
  LoadBoxMetaCmd,
  CreateBoxServerCmd,
  UpdateBoxVisibilityCmd,
  LogoutCmd,
  DestroyBoxApiCmd,
  ForkRegretCmd,
  SettleRegretCmd,
  RunCrashTestCmd,
  PublishToolShedCmd,
  CallToolShedMcpCmd,
  RunFaultDiskCmd,
  RunValkeyTimeTravelCmd,
  RunHeisenbugCmd,
  RunSplitBrainCmd,
  RunDetonateCmd,
  RunSwarmFsCmd,
  RunLlmFsCmd,
  RunTccCmd,
  RunCadicalCmd,
  RunNatsCmd,
  RunXrayCmd,
  RunRedTeamCmd,
  RunPolyglotCmd,
  RunAssayCmd,
  RunThesisCmd,
  RunPassportCmd,
  RunSemguardCmd,
  RunGroundingCmd,
  ApplyTheme,
  PushUrl,
  SyncTitle,
  CopyTextCmd,
  ClearDocCopyCmd,
  RunStarterCmd,
  SendTermKeyCmd,
  AdjustTermFontCmd,
  ResetBoxCmd,
  ClearResetFeedbackCmd,
  HistoryListener,
  EmbeddedPtyMount,
  DisplayCanvasMount,
  RunGuiLabCmd,
  CreateNetRuleCmd,
  ToggleNetRuleCmd,
  DeleteNetRuleCmd,
  RunTtRecordCmd,
  RunTtTakeOverCmd,
  RunTuiSeedCmd,
  RunTuiHibernateCmd,
  RunTuiWakeCmd,
  SendMpDemoCmd,
  RunMpForkCmd,
  RunSkinActionCmd,
  RunWaveActionCmd,
  SporeTerminal,
  SporeEventsMount,
} from "./app/commands";

export const SporeApp = Html.component({
  name: "SporeApp",
  props: AppProps,
  model: AppModel,
  message: AppMessage,
}).make({
  init: ($) => {
    const boot = ($.props.initialBoot as ServerBootPayload | null) || null;
    const hydratedAuth = Boolean(boot?.auth?.loaded);
    const hydratedCommunity = Boolean(boot?.community && Array.isArray((boot.community as { items?: unknown }).items));
    const hydratedProfile = Boolean(boot?.profile && (boot.profile as { profile?: unknown }).profile);
    const hydratedRepo = Boolean(boot?.repo && Array.isArray((boot.repo as { files?: unknown }).files));
    const hydratedRepoOpen = Boolean(boot?.repoOpen && boot.repoOpen.ok);
    const initialAuth: AuthState = hydratedAuth && boot?.auth ? boot.auth : INITIAL_AUTH_STATE;
    const initialBoxes: ReadonlyArray<SavedBox> = Array.isArray(boot?.boxes) ? boot.boxes : [];
    const initialBoxMeta: SavedBox | null =
      boot?.boxMeta ??
      ($.props.initialBox
        ? savedRepo(initialBoxes,$.props.initialBox,$.props.initialOwner)
        : null);
    const initialBoxAccessError = boot?.boxAccessError ?? null;
    let initialWaveHub: WaveHubState = INITIAL_WAVE_HUB_STATE;
    if (hydratedCommunity && boot?.community) {
      initialWaveHub = applyWaveActionResult(initialWaveHub, "community.load", "", boot.community);
    }
    if (hydratedProfile && boot?.profile) {
      const profHandle = $.props.initialBox || initialAuth.user?.handle || "";
      initialWaveHub = applyWaveActionResult(initialWaveHub, "profile.load", profHandle, boot.profile);
    }
    if (hydratedRepo && boot?.repo && $.props.initialBox) {
      initialWaveHub = applyWaveActionResult(initialWaveHub, "repo.load", $.props.initialBox, boot.repo);
      if (hydratedRepoOpen && boot.repoOpen) {
        initialWaveHub = applyWaveActionResult(initialWaveHub, "repo.open", boot.repoOpen.path, boot.repoOpen);
      }
    }
    if ($.props.initialPage === "profile") {
      initialWaveHub = { ...initialWaveHub, profile: { ...initialWaveHub.profile, ...profileQuery($.props.initialSearch) } };
    }
    const base = $.set({
      theme: $.props.initialTheme,
      page: $.props.initialPage,
      repoUrlInput: "",
      docSlug: $.props.initialDoc,
      copiedDocKey: null,
      box: $.props.initialBox,
      auth: initialAuth,
      boxes: initialBoxes,
      boxMeta: initialBoxMeta,
      boxAccessError: initialBoxAccessError,
      visibilitySaving: false,
      image: initialBoxMeta?.image || "blank",
      tab: $.props.initialTab,
      activeLab: $.props.initialLab,
      labsQuery: "",
      labsCategory: "all",
      labsSort: "latest",
      switcherOpen: false,
      switcherQuery: "",
      pendingCmd: null,
      sessionEpoch: 0,
      commandsRun: 0,
      bootMs: null,
      resetFeedback: null,
      drawerTab: null,
      activeConsoleId: "c1",
      nextConsoleSeq: 2,
      boxDisplayOpen: false,
      boxDisplayBusy: false,
      boxDisplayNotice: null,
      boxDisplayEpoch: 0,
      shareEmailInput: "",
      shareBusy: false,
      shareError: null,
      consoles: [{ id: "c1", label: "Console 1" }],
      netRules: [],
      netLog: [],
      allowlistForm: INITIAL_ALLOWLIST_FORM,
      gui: INITIAL_GUI_LAB_STATE,
      synth: INITIAL_SYNTH_STATE,
      kpatch: INITIAL_KPATCH_STATE,
      savetree: INITIAL_SAVETREE_STATE,
      browserfs: INITIAL_BROWSERFS_STATE,
      oscilloscope: INITIAL_OSCILLOSCOPE_STATE,
      cam: INITIAL_CAM_STATE,
      proof: INITIAL_PROOF_STATE,
      traces: INITIAL_TRACES_STATE,
      v8sidecar: INITIAL_V8SIDECAR_STATE,
      waveHub: initialWaveHub,
      createForm: {
        runtime: "linux-do",
        visibility: "private",
        image: "blank",
        name: "spore-box",
        addonR2: false,
        addonCfDocs: false,
        addonRepo: false,
        addonWarm: false,
      },
      boxStatus: INITIAL_BOX_STATUS,
      regret: INITIAL_REGRET_STATE,
      crash: INITIAL_CRASH_STATE,
      toolshed: INITIAL_TOOLSHED_STATE,
      fault: INITIAL_FAULT_STATE,
      valkey: INITIAL_VALKEY_STATE,
      heisen: INITIAL_HEISEN_STATE,
      split: INITIAL_SPLIT_STATE,
      detonate: INITIAL_DETONATE_STATE,
      swarmfs: INITIAL_SWARMFS_STATE,
      llmfs: INITIAL_LLMFS_STATE,
      tcc: INITIAL_TCC_STATE,
      cadical: INITIAL_CADICAL_STATE,
      nats: INITIAL_NATS_STATE,
      xray: INITIAL_XRAY_STATE,
      redteamc: INITIAL_REDTEAMC_STATE,
      polyglot: INITIAL_POLYGLOT_STATE,
      assay: INITIAL_ASSAY_STATE,
      passport: INITIAL_PASSPORT_STATE,
      semguard: INITIAL_SEMGUARD_STATE,
      grounding: INITIAL_GROUNDING_STATE,
      thesis: INITIAL_THESIS_STATE,
      timetravel: INITIAL_TIMETRAVEL_STATE,
      tui: INITIAL_TUI_STATE,
      multiplayer: INITIAL_MULTIPLAYER_STATE,
      skin: INITIAL_SKIN_STATE,
      admin: INITIAL_ADMIN_STATE,
      demo: INITIAL_DEMO_STATE,
      sketch: getSketchMod()?.INITIAL_SKETCH_STATE ?? null,
      shell: resetSporeShellForBox(
        $.props.initialLab ? resolveLabBoxName($.props.initialLab) : $.props.initialBox || ""
      ),
      repoOwner: $.props.initialOwner,
      branchParent: $.props.initialParent,
      loginReturn: $.props.initialPath + $.props.initialSearch,
      repoSection: boot?.repoSection ?? null,
      gitPage: boot?.gitPage ?? null,
      homeFeedTab: "official",
      homeBoxFilter: "",
    });
    if (boot?.gitPage || boot?.repoSection) {return base;}
    if ($.props.initialPage === "box" && $.props.initialBox) {
      if (hydratedAuth) {
        return initialBoxAccessError ? base : base.run(LoadBoxStatusCmd.make({ box: $.props.initialBox }));
      }
      return base.run(
        LoadAuthAndBoxesCmd.make({}),
        LoadBoxMetaCmd.make({ box: $.props.initialBox, owner: $.props.initialOwner }),
        LoadBoxStatusCmd.make({ box: $.props.initialBox })
      );
    }
    if ($.props.initialPage === "labs" && $.props.initialLab && ["kernel3d", "universes", "splat", "world3d", "swarm3d"].includes($.props.initialLab)) {
      const labBox = resolveLabBoxName($.props.initialLab);
      const busyHub = markWaveBusy(markWaveBusy(INITIAL_WAVE_HUB_STATE, "repo.load", labBox), "three.run", $.props.initialLab);
      const next = base.set({ ...base.model, waveHub: busyHub });
      const cmd = RunWaveActionCmd.make({ action: "three.run", arg: $.props.initialLab, waveHub: busyHub, activeBox: null });
      const repoCmd = RunWaveActionCmd.make({ action: "repo.load", arg: labBox, waveHub: busyHub, activeBox: labBox });
      return hydratedAuth ? next.run(cmd, repoCmd) : next.run(LoadAuthAndBoxesCmd.make({}), cmd, repoCmd);
    }
    if ($.props.initialPage === "labs" && $.props.initialLab && ["circuit", "policy-circuit", "divergence"].includes($.props.initialLab)) {
      const labBox = resolveLabBoxName($.props.initialLab);
      const busyHub = markWaveBusy(markWaveBusy(INITIAL_WAVE_HUB_STATE, "repo.load", labBox), "marionette.run", $.props.initialLab);
      const next = base.set({ ...base.model, waveHub: busyHub });
      const cmd = RunWaveActionCmd.make({ action: "marionette.run", arg: $.props.initialLab, waveHub: busyHub, activeBox: null });
      const repoCmd = RunWaveActionCmd.make({ action: "repo.load", arg: labBox, waveHub: busyHub, activeBox: labBox });
      return hydratedAuth ? next.run(cmd, repoCmd) : next.run(LoadAuthAndBoxesCmd.make({}), cmd, repoCmd);
    }
    if ($.props.initialPage === "labs" && $.props.initialLab === "skin") {
      const labBox = resolveLabBoxName("skin");
      const busyHub = markWaveBusy(INITIAL_WAVE_HUB_STATE, "repo.load", labBox);
      const next = base.set({ ...base.model, waveHub: busyHub });
      const repoCmd = RunWaveActionCmd.make({ action: "repo.load", arg: labBox, waveHub: busyHub, activeBox: labBox });
      return hydratedAuth
        ? next.run(RunSkinActionCmd.make({ box: INITIAL_SKIN_STATE.box, action: "render" }), repoCmd)
        : next.run(
            LoadAuthAndBoxesCmd.make({}),
            RunSkinActionCmd.make({ box: INITIAL_SKIN_STATE.box, action: "render" }),
            repoCmd
          );
    }
    if ($.props.initialPage === "labs" && $.props.initialLab) {
      const labBox = resolveLabBoxName($.props.initialLab);
      const busyHub = markWaveBusy(INITIAL_WAVE_HUB_STATE, "repo.load", labBox);
      const next = base.set({ ...base.model, waveHub: busyHub });
      const repoCmd = RunWaveActionCmd.make({ action: "repo.load", arg: labBox, waveHub: busyHub, activeBox: labBox });
      return hydratedAuth ? next.run(repoCmd) : next.run(LoadAuthAndBoxesCmd.make({}), repoCmd);
    }
    if ($.props.initialPage === "labs" && $.props.initialLab === "proof" && typeof location !== "undefined" && location.pathname.startsWith("/p/")) {
      const hash = location.pathname.slice(3).replaceAll(/[^a-f0-9]/gi, "");
      if (hash) {
        return hydratedAuth
          ? base.run(LoadProofHashCmd.make({ hash }))
          : base.run(LoadAuthAndBoxesCmd.make({}), LoadProofHashCmd.make({ hash }));
      }
    }
    if ($.props.initialPage === "admin") {
      const isLoopback =
        typeof location !== "undefined" &&
        (location.hostname === "127.0.0.1" || location.hostname === "localhost");
      const authState = base.model.auth as { authenticated?: boolean };
      if (hydratedAuth && !authState.authenticated && !isLoopback) {
        const lockedAdmin: AdminState = {
          ...INITIAL_ADMIN_STATE,
          loading: false,
          status: 401,
          error: "Sign in with a Spore administrator account to view this read-only usage panel.",
        };
        return base.set({ ...base.model, admin: lockedAdmin });
      }
      const nextAdmin: AdminState = { ...INITIAL_ADMIN_STATE, loading: true, error: null };
      const next = base.set({ ...base.model, admin: nextAdmin });
      return hydratedAuth
        ? next.run(LoadAdminOverviewCmd.make({}))
        : next.run(LoadAuthAndBoxesCmd.make({}), LoadAdminOverviewCmd.make({}));
    }
    if ($.props.initialPage === "demo") {
      const sp = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
      const initMode: "normal" | "redteam" = sp?.get("mode") === "redteam" ? "redteam" : "normal";
      const nextDemo: DemoPageState = {
        ...INITIAL_DEMO_STATE,
        mode: initMode,
        task: DEMO_DEFAULT_TASKS[initMode],
        running: true,
        error: null,
      };
      const next = base.set({ ...base.model, demo: nextDemo });
      const cmd = RunDemoVerifiedCmd.make({ task: nextDemo.task, runMode: nextDemo.mode });
      return hydratedAuth ? next.run(cmd) : next.run(LoadAuthAndBoxesCmd.make({}), cmd);
    }
    if ($.props.initialPage === "labs" && $.props.initialLab === null) {
      const sporeHub = applyWaveFieldChange(initialWaveHub, "community.scope", "spore");
      if (hydratedCommunity) {
        const next = base.set({ ...base.model, page: "explore", activeLab: null, waveHub: sporeHub });
        return hydratedAuth ? next : next.run(LoadAuthAndBoxesCmd.make({}));
      }
      const busyHub = markWaveBusy(sporeHub, "community.load", "");
      const next = base.set({ ...base.model, page: "explore", activeLab: null, waveHub: busyHub });
      const cmd = RunWaveActionCmd.make({ action: "community.load", arg: "", waveHub: busyHub, activeBox: null });
      return hydratedAuth ? next.run(cmd) : next.run(LoadAuthAndBoxesCmd.make({}), cmd);
    }
    if ($.props.initialPage === "explore") {
      if (hydratedCommunity) {
        return hydratedAuth ? base : base.run(LoadAuthAndBoxesCmd.make({}));
      }
      const hub = initialWaveHub;
      return hydratedAuth
        ? base.run(RunWaveActionCmd.make({ action: "community.load", arg: "", waveHub: hub, activeBox: null }))
        : base.run(
            LoadAuthAndBoxesCmd.make({}),
            RunWaveActionCmd.make({ action: "community.load", arg: "", waveHub: hub, activeBox: null })
          );
    }
    if ($.props.initialPage === "cell") {
      const hub = initialWaveHub;
      return hydratedAuth
        ? base.run(RunWaveActionCmd.make({ action: "cell.load", arg: "", waveHub: hub, activeBox: null }))
        : base.run(
            LoadAuthAndBoxesCmd.make({}),
            RunWaveActionCmd.make({ action: "cell.load", arg: "", waveHub: hub, activeBox: null })
          );
    }
    if ($.props.initialPage === "account") {
      const handle =
        initialAuth.user?.handle ||
        initialAuth.user?.email?.split("@")[0].toLowerCase().replaceAll(/[^a-z0-9-]+/g, "-") ||
        "";
      if (handle) {
        if (hydratedProfile) {
          return hydratedAuth ? base : base.run(LoadAuthAndBoxesCmd.make({}));
        }
        const hub = markWaveBusy(initialWaveHub, "profile.load", handle);
        const next = base.set({ ...base.model, waveHub: hub });
        const cmd = RunWaveActionCmd.make({ action: "profile.load", arg: handle, waveHub: hub, activeBox: null });
        return hydratedAuth ? next.run(cmd) : next.run(LoadAuthAndBoxesCmd.make({}), cmd);
      }
      return hydratedAuth ? base : base.run(LoadAuthAndBoxesCmd.make({}));
    }
    if ($.props.initialPage === "profile" && $.props.initialBox) {
      if (hydratedProfile) {
        return hydratedAuth ? base : base.run(LoadAuthAndBoxesCmd.make({}));
      }
      const hub = markWaveBusy(initialWaveHub, "profile.load", $.props.initialBox);
      const next = base.set({ ...base.model, waveHub: hub });
      const cmd = RunWaveActionCmd.make({ owner: $.props.initialOwner, action: "profile.load", arg: $.props.initialBox, waveHub: hub, activeBox: null });
      return hydratedAuth ? next.run(cmd) : next.run(LoadAuthAndBoxesCmd.make({}), cmd);
    }
    if ($.props.initialPage === "repo" && $.props.initialBox) {
      const initialFile = $.props.initialFile ? String($.props.initialFile).replace(/^\/+/, "") : "";
      const nextShell = initialFile
        ? reduceSporeShellState(base.model.shell as SporeShellState, "select-file", initialFile, initialFile)
        : $.props.initialWorkspace ? reduceSporeShellState(base.model.shell as SporeShellState, "initial-workspace", $.props.initialWorkspace) : base.model.shell;
      const previewLab =
        $.props.initialWorkspace === "preview" && !$.props.initialParent
          ? (getDropletMod()?.resolveInteractiveRepoLab ? getDropletMod()!.resolveInteractiveRepoLab($.props.initialOwner, $.props.initialBox) : null)
          : null;
      const isThreeLab = Boolean(previewLab && ["kernel3d", "universes", "splat", "world3d", "swarm3d"].includes(previewLab));
      const isMarionetteLab = Boolean(previewLab && ["circuit", "policy-circuit", "divergence"].includes(previewLab));
      const autoHubBase =
        isThreeLab && previewLab
          ? markWaveBusy(initialWaveHub, "three.run", previewLab)
          : isMarionetteLab && previewLab
            ? markWaveBusy(initialWaveHub, "marionette.run", previewLab)
            : initialWaveHub;
      const autoStageCmd =
        isThreeLab && previewLab
          ? RunWaveActionCmd.make({ action: "three.run", arg: previewLab, waveHub: autoHubBase, activeBox: $.props.initialBox })
          : isMarionetteLab && previewLab
            ? RunWaveActionCmd.make({ action: "marionette.run", arg: previewLab, waveHub: autoHubBase, activeBox: $.props.initialBox })
            : previewLab === "skin"
              ? RunSkinActionCmd.make({ box: (base.model.skin as SkinState).box, action: "render" })
              : null;
      if (hydratedRepo) {
        const needsOpen = Boolean(initialFile && !hydratedRepoOpen);
        const hub = needsOpen ? markWaveBusy(autoHubBase, "repo.open", initialFile) : autoHubBase;
        const next = base.set({ ...base.model, waveHub: hub, shell: nextShell });
        const openCmd = needsOpen
          ? RunWaveActionCmd.make({ owner: $.props.initialOwner, action: "repo.open", arg: initialFile, waveHub: hub, activeBox: $.props.initialBox })
          : null;
        const cmds = [
          ...(hydratedAuth ? [] : [LoadAuthAndBoxesCmd.make({})]),
          ...(openCmd ? [openCmd] : []),
          ...(autoStageCmd ? [autoStageCmd] : []),
        ];
        return cmds.length > 0 ? next.run(...cmds) : next;
      }
      const hub = initialFile
        ? markWaveBusy(markWaveBusy(autoHubBase, "repo.load", $.props.initialBox), "repo.open", initialFile)
        : markWaveBusy(autoHubBase, "repo.load", $.props.initialBox);
      const next = base.set({ ...base.model, waveHub: hub, shell: nextShell });
      const cmd = RunWaveActionCmd.make({ owner: $.props.initialOwner, action: "repo.load", arg: $.props.initialBox, waveHub: hub, activeBox: $.props.initialBox });
      const openCmd = initialFile
        ? RunWaveActionCmd.make({ owner: $.props.initialOwner, action: "repo.open", arg: initialFile, waveHub: hub, activeBox: $.props.initialBox })
        : null;
      const cmds = [
        ...(hydratedAuth ? [] : [LoadAuthAndBoxesCmd.make({})]),
        LoadBoxMetaCmd.make({ box: $.props.initialBox, owner: $.props.initialOwner }),
        cmd,
        ...(openCmd ? [openCmd] : []),
        ...(autoStageCmd ? [autoStageCmd] : []),
      ];
      return next.run(...cmds);
    }
    if ($.props.initialPage === "home") {
      if (hydratedCommunity) {
        return hydratedAuth ? base : base.run(LoadAuthAndBoxesCmd.make({}));
      }
      const hub = initialWaveHub;
      const feedCmd = RunWaveActionCmd.make({ action: "community.load", arg: "", waveHub: hub, activeBox: null });
      return hydratedAuth ? base.run(feedCmd) : base.run(LoadAuthAndBoxesCmd.make({}), feedCmd);
    }
    return hydratedAuth ? base : base.run(LoadAuthAndBoxesCmd.make({}));
  },
  update: ($, message) =>
    AppMessage.match(message, {
      RepoUrlChanged: ({ value }) => $.set({ ...$.model, repoUrlInput: value }),
      NavigatedHome: () => {
        const curHub = $.model.waveHub as WaveHubState;
        const needsFeed = curHub.community.items.length === 0 && !curHub.community.loading;
        const nextHub = needsFeed ? markWaveBusy(curHub, "community.load", "") : curHub;
        const next = $.set({ ...$.model, page: "home", box: null, switcherOpen: false, switcherQuery: "", waveHub: nextHub });
        const pushCmd = PushUrl.make({ page: "home", docSlug: "install", box: null });
        return needsFeed
          ? next.run(pushCmd, RunWaveActionCmd.make({ action: "community.load", arg: "", waveHub: nextHub, activeBox: null }))
          : next.run(pushCmd);
      },
      NavigatedNew: () =>
        $.set({
          ...$.model,
          page: "new",
          switcherOpen: false,
          switcherQuery: "",
          createForm: {
            runtime: "linux-do",
            visibility: "private",
            image: "blank",
            name: randomBoxName(),
            addonR2: false,
            addonCfDocs: false,
            addonRepo: false,
            addonWarm: false,
          },
        }).run(PushUrl.make({ page: "new", docSlug: "install", box: null })),
      NavigatedLabs: () => {
        const curHub = applyWaveFieldChange($.model.waveHub as WaveHubState, "community.scope", "spore");
        const nextHub = markWaveBusy(curHub, "community.load", "");
        return $.set({ ...$.model, page: "explore", activeLab: null, box: null, switcherOpen: false, switcherQuery: "", waveHub: nextHub }).run(
          PushUrl.make({ page: "explore", docSlug: "install", box: null, lab: null }),
          RunWaveActionCmd.make({ action: "community.load", arg: "", waveHub: nextHub, activeBox: null })
        );
      },
      NavigatedDoc: ({ slug }) =>
        $.set({ ...$.model, page: "docs", docSlug: slug, switcherOpen: false, switcherQuery: "" }).run(
          PushUrl.make({ page: "docs", docSlug: slug, box: null })
        ),
      QuickStarted: () => {
        const auth = $.model.auth as AuthState;
        if (!auth.authenticated) {
          location.href = `${auth.loginUrl}?next=${encodeURIComponent("/")}`;
          return $;
        }
        const name = randomBoxName();
        const optimistic: SavedBox = {
          name,
          image: "blank",
          visibility: "private",
          canManage: true,
          accessRole: "owner",
          createdAt: new Date().toISOString(),
        };
        const authUser = ($.model.auth as AuthState).user;
        const ownerHandle = explicitOwner(authUser?.handle);
        if (!ownerHandle) {return $.set({ ...$.model, page:"account" }).run(PushUrl.make({page:"account",docSlug:"install",box:null}));}
        const boxes = upsertBoxInList($.model.boxes as ReadonlyArray<SavedBox>, {...optimistic,ownerHandle});
        const nextHub = markWaveBusy($.model.waveHub as WaveHubState, "repo.load", name);
        return $.set({
          ...$.model,
          page: "repo",
          box: name,
          branchParent: "",
          repoOwner: ownerHandle,
          visibilitySaving:false, shareBusy:false, shareError:null, shareEmailInput:"",
          shell: resetSporeShellForBox(name, $.model.shell as SporeShellState),
          boxes,
          boxMeta: optimistic,
          boxAccessError: null,
          image: "blank",
          tab: "console",
          switcherOpen: false,
          switcherQuery: "",
          pendingCmd: null,
          sessionEpoch: $.model.sessionEpoch + 1,
          bootMs: null,
          boxStatus: INITIAL_BOX_STATUS,
          waveHub: nextHub,
        }).run(
          CreateBoxServerCmd.make({ name, image: "blank", runtime: "linux-do", visibility: "private" }),
          PushUrl.make({ page: "repo", docSlug: "install", box: name, owner: ownerHandle }),
          RunWaveActionCmd.make({ owner: ownerHandle, action: "repo.load", arg: name, waveHub: nextHub, activeBox: name })
        );
      },
      HistoryPopped: ({ page, docSlug, box, tab, lab, search, owner, workspace, parent }) => {
        const current = $.model.waveHub as WaveHubState;
        const changingRepo = page === "repo" && !!box && !!owner && (owner !== $.model.repoOwner || box !== $.model.box || $.model.page !== "repo");
        const restored = changingRepo ? markWaveBusy({...current,repo:INITIAL_WAVE_HUB_STATE.repo},"repo.load",box) : page === "profile" ? { ...current, profile: { ...current.profile, ...profileQuery(search) } } : current;
        const boxes = $.model.boxes as ReadonlyArray<SavedBox>;
        const found = box ? savedRepo(boxes,box,owner) : null;
        const next = $.set({
          ...$.model,
          page,
          branchParent: parent,
          repoOwner: owner,
          visibilitySaving:false, shareBusy:false, shareError:null, shareEmailInput:"",
          waveHub: restored,
          shell: page === "repo" ? reduceSporeShellState(changingRepo ? resetSporeShellForBox(box) : $.model.shell as SporeShellState, changingRepo ? "initial-workspace" : "workspace", workspace) : $.model.shell,
          boxMeta: found ?? null,
          boxAccessError: null,
          docSlug,
          box,
          boxes,
          image: found?.image || "blank",
          tab,
          activeLab: lab,
          switcherOpen: false,
          switcherQuery: "",
          sessionEpoch: changingRepo || box !== $.model.box ? $.model.sessionEpoch + 1 : $.model.sessionEpoch,
        });
        if (changingRepo) {
          return next.run(SyncTitle.make({page,docSlug,box,lab}),LoadBoxMetaCmd.make({box,owner}),
            RunWaveActionCmd.make({owner,action:"repo.load",arg:box,waveHub:restored,activeBox:box}));
        }
        if (page === "profile" && box) {
          const hub = restored;
          if (hub.profile.profile?.handle !== box && !(hub.profile.loading && hub.profile.handle===box)) {
            const waveHub = markWaveBusy(hub, "profile.load", box);
            return next.set({ ...next.model, waveHub }).run(
              SyncTitle.make({ page, docSlug, box, lab }),
              RunWaveActionCmd.make({ action: "profile.load", arg: box, waveHub, activeBox: null })
            );
          }
        }
        return page === "box" && box
          ? next.run(SyncTitle.make({ page, docSlug, box, lab }), LoadBoxStatusCmd.make({ box }))
          : next.run(SyncTitle.make({ page, docSlug, box, lab }));
      },
      ToggledTheme: () => {
        const domDark = typeof document !== "undefined" ? document.documentElement.classList.contains("dark") : $.model.theme === "dark";
        const next: Theme = domDark ? "light" : "dark";
        return $.set({ ...$.model, theme: next }).run(ApplyTheme.make({ theme: next }));
      },
      CopiedDocBlock: ({ key, text }) =>
        $.set({ ...$.model, copiedDocKey: key }).run(CopyTextCmd.make({ text }), ClearDocCopyCmd.make()),
      DocCopyCleared: () => $.set({ ...$.model, copiedDocKey: null }),
      SelectedTab: ({ tab }) => {
        const next = $.set({ ...$.model, tab, switcherOpen: false });
        return (tab === "resources" || tab === "settings") && $.model.box
          ? next.run(LoadBoxStatusCmd.make({ box: $.model.box }))
          : next;
      },
      SelectedLab: ({ lab }) => {
        const isThree = Boolean(lab && ["kernel3d", "universes", "splat", "world3d", "swarm3d"].includes(lab));
        const isMarionette = Boolean(lab && ["circuit", "policy-circuit", "divergence"].includes(lab));
        const curHub = $.model.waveHub as WaveHubState;
        const labBox = lab ? resolveLabBoxName(lab) : null;
        const shouldAutoRunThree = isThree && lab !== null && !curHub.three.results[lab];
        const shouldAutoRunMarionette = isMarionette && lab !== null && !curHub.marionette.results[lab];
        const baseHub = labBox ? markWaveBusy(applyWaveFieldChange(curHub, "repo.tab", "files"), "repo.load", labBox) : curHub;
        const nextHub = shouldAutoRunThree
          ? markWaveBusy(baseHub, "three.run", lab)
          : shouldAutoRunMarionette
            ? markWaveBusy(baseHub, "marionette.run", lab)
            : baseHub;
        const next = $.set({
          ...$.model,
          page: "labs",
          activeLab: lab,
          repoOwner: lab ? "spore" : $.model.repoOwner,
          shell: labBox ? resetSporeShellForBox(labBox, $.model.shell as SporeShellState) : ($.model.shell as SporeShellState),
          waveHub: nextHub,
        }).run(
          PushUrl.make({ page: "labs", docSlug: "install", box: null, lab })
        );
        const repoCmd = labBox
          ? RunWaveActionCmd.make({ action: "repo.load", arg: labBox, waveHub: nextHub, activeBox: labBox })
          : null;
        if (shouldAutoRunThree && lab) {
          const runCmd = RunWaveActionCmd.make({ action: "three.run", arg: lab, waveHub: nextHub, activeBox: $.model.box });
          return repoCmd ? next.run(runCmd, repoCmd) : next.run(runCmd);
        }
        if (shouldAutoRunMarionette && lab) {
          const runCmd = RunWaveActionCmd.make({ action: "marionette.run", arg: lab, waveHub: nextHub, activeBox: $.model.box });
          return repoCmd ? next.run(runCmd, repoCmd) : next.run(runCmd);
        }
        const skin = $.model.skin as SkinState;
        if (lab === "skin" && !skin.html) {
          const skinCmd = RunSkinActionCmd.make({ box: skin.box, action: "render" });
          return repoCmd ? next.run(skinCmd, repoCmd) : next.run(skinCmd);
        }
        return repoCmd ? next.run(repoCmd) : next;
      },
      LabsQueryChanged: ({ query }) => $.set({ ...$.model, labsQuery: query }),
      LabsPrimitiveSelected: ({ prim }) =>
        $.set({ ...$.model, labsQuery: prim, labsCategory: prim ? "all" : $.model.labsCategory }),
      LabsCategoryChanged: ({ category }) =>
        $.set({ ...$.model, page: "labs", activeLab: null, labsCategory: category }).run(
          PushUrl.make({ page: "labs", docSlug: "install", box: null, lab: null })
        ),
      LabsSortChanged: ({ sort }) => $.set({ ...$.model, labsSort: sort }),
      LabsFiltersCleared: () => $.set({ ...$.model, labsQuery: "", labsCategory: "all", labsSort: "featured" }),
      ToggledSwitcher: () =>
        $.set({ ...$.model, switcherOpen: !$.model.switcherOpen, switcherQuery: "" }),
      ClosedSwitcher: () => $.set({ ...$.model, switcherOpen: false, switcherQuery: "" }),
      SwitcherQueryChanged: ({ query }) => $.set({ ...$.model, switcherQuery: query }),
      SwitchedBox: ({ name, owner }) => {
        const found = savedRepo($.model.boxes as ReadonlyArray<SavedBox>,name,owner);
        const ownerHandle = explicitOwner(owner) || explicitOwner(found?.ownerHandle);
        if (!ownerHandle) {return $;}
        const nextHub = markWaveBusy({...($.model.waveHub as WaveHubState),repo:INITIAL_WAVE_HUB_STATE.repo}, "repo.load", name);
        return $.set({
          ...$.model,
          page: "repo",
          box: name,
          branchParent: "",
          repoOwner: ownerHandle,
          visibilitySaving:false, shareBusy:false, shareError:null, shareEmailInput:"",
          shell: resetSporeShellForBox(name),
          boxMeta: found,
          boxAccessError: null,
          image: found?.image || "blank",
          tab: "console",
          switcherOpen: false,
          switcherQuery: "",
          pendingCmd: null,
          sessionEpoch: $.model.sessionEpoch + 1,
          bootMs: null,
          boxStatus: INITIAL_BOX_STATUS,
          waveHub: nextHub,
        }).run(
          PushUrl.make({ page: "repo", docSlug: "install", box: name, owner: ownerHandle }),
          LoadBoxMetaCmd.make({ box: name, owner: ownerHandle }),
          RunWaveActionCmd.make({ owner: ownerHandle, action: "repo.load", arg: name, waveHub: nextHub, activeBox: name })
        );
      },
      LaunchedFromDocs: ({ id, cmd }) => {
        const targetBox = id || randomBoxName();
        const nextHub = markWaveBusy($.model.waveHub as WaveHubState, "repo.load", targetBox);
        return $.set({
          ...$.model,
          page: "repo",
          box: targetBox,
          repoOwner: "spore",
          visibilitySaving:false, shareBusy:false, shareError:null, shareEmailInput:"",
          shell: resetSporeShellForBox(targetBox, $.model.shell as SporeShellState),
          boxMeta: null,
          boxAccessError: null,
          tab: "console",
          pendingCmd: cmd,
          sessionEpoch: $.model.sessionEpoch + 1,
          waveHub: nextHub,
        }).run(
          PushUrl.make({ page: "repo", docSlug: "install", box: targetBox, owner: "spore" }),
          LoadBoxMetaCmd.make({ box: targetBox, owner: "spore" }),
          RunWaveActionCmd.make({ action: "repo.load", arg: targetBox, waveHub: nextHub, activeBox: targetBox })
        );
      },
      FormRuntimeSelected: ({ runtime }) =>
        $.set({ ...$.model, createForm: { ...($.model.createForm as CreateBoxForm), runtime } }),
      FormVisibilitySelected: ({ visibility }) =>
        $.set({ ...$.model, createForm: { ...($.model.createForm as CreateBoxForm), visibility } }),
      FormImageSelected: ({ image }) =>
        $.set({ ...$.model, createForm: { ...($.model.createForm as CreateBoxForm), image } }),
      FormAddonToggled: ({ key }) => {
        const cur = $.model.createForm as CreateBoxForm;
        return $.set({ ...$.model, createForm: { ...cur, [key]: !cur[key] } });
      },
      FormNameChanged: ({ name }) =>
        $.set({ ...$.model, createForm: { ...($.model.createForm as CreateBoxForm), name } }),
      FormSubmitted: () => {
        const auth = $.model.auth as AuthState;
        if (!auth.authenticated) {
          location.href = `${auth.loginUrl}?next=${encodeURIComponent("/new")}`;
          return $;
        }
        const f = $.model.createForm as CreateBoxForm;
        if (typeof document !== "undefined") {
          const ghRepoEl = document.getElementById("gh-import-repo") as HTMLInputElement | null;
          const ghRepo = ghRepoEl?.value.trim() || "";
          if (ghRepo) {
            const ghSubdir = (document.getElementById("gh-import-subdir") as HTMLInputElement | null)?.value.trim() || "";
            const ghBox = (document.getElementById("gh-import-box") as HTMLInputElement | null)?.value.trim() || f.name.trim();
            const ghTokenEl = document.getElementById("gh-import-token") as HTMLInputElement | null;
            const ghToken = ghTokenEl?.value.trim() || "";
            if (ghTokenEl) {
              ghTokenEl.value = "";
            }
            return $.run(
              ImportGitHubBoxCmd.make({
                repo: ghRepo,
                subdir: ghSubdir,
                box: ghBox,
                visibility: f.visibility,
                token: ghToken,
                addonR2: f.addonR2,
                addonCfDocs: f.addonCfDocs,
                addonRepo: f.addonRepo,
                addonWarm: f.addonWarm,
              })
            );
          }
        }
        const cleanName = f.name.trim().toLowerCase().replaceAll(/[^a-z0-9._-]/g, "") || randomBoxName();
        const starters = getDropletMod()?.STARTER_IMAGES ?? [];
        const img = starters.find((i) => i.id === f.image) || starters[0] || { id: f.image, name: f.image, spec: "", starters: [], bootCmd: null };
        const ownerHandle = explicitOwner(auth.user?.handle);
        if (!ownerHandle) {return $.set({ ...$.model, page:"account" }).run(PushUrl.make({page:"account",docSlug:"install",box:null}));}
        const optimistic: SavedBox = {
          name: cleanName,
          ownerHandle,
          image: f.image,
          visibility: f.visibility,
          canManage: true,
          accessRole: "owner",
          createdAt: new Date().toISOString(),
        };
        const boxes = upsertBoxInList($.model.boxes as ReadonlyArray<SavedBox>, {...optimistic,ownerHandle});
        const nextHub = markWaveBusy($.model.waveHub as WaveHubState, "repo.load", cleanName);
        return $.set({
          ...$.model,
          page: "repo",
          box: cleanName,
          branchParent: "",
          repoOwner: ownerHandle,
          visibilitySaving:false, shareBusy:false, shareError:null, shareEmailInput:"",
          boxes,
          boxMeta: optimistic,
          boxAccessError: null,
          image: f.image,
          tab: "console",
          pendingCmd: img.bootCmd,
          sessionEpoch: $.model.sessionEpoch + 1,
          bootMs: null,
          boxStatus: INITIAL_BOX_STATUS,
          waveHub: nextHub,
          shell: resetSporeShellForBox(cleanName),
        }).run(
          CreateBoxServerCmd.make({
            name: cleanName,
            image: f.image,
            runtime: f.runtime,
            visibility: f.visibility,
          }),
          PushUrl.make({ page: "repo", docSlug: "install", box: cleanName, owner:ownerHandle }),
          ProvisionNewBoxAddonsCmd.make({
            box: cleanName,
            addonR2: f.addonR2,
            addonCfDocs: f.addonCfDocs,
            addonRepo: f.addonRepo,
            addonWarm: f.addonWarm,
          }),
          RunWaveActionCmd.make({ owner: ownerHandle, action: "repo.load", arg: cleanName, waveHub: nextHub, activeBox: cleanName }),
          LoadBoxStatusCmd.make({ box: cleanName })
        );
      },
      RanStarter: ({ cmd }) => {
        if (!$.model.box) {return $;}
        const key = `box:${$.model.box}:${$.model.sessionEpoch}`;
        return $.run(RunStarterCmd.make({ key, cmd }));
      },
      SentTermKey: ({ seq }) => {
        if (!$.model.box) {return $;}
        const key = `box:${$.model.box}:${$.model.sessionEpoch}`;
        return $.run(SendTermKeyCmd.make({ key, seq }));
      },
      AdjustedTermFont: ({ delta }) => {
        if (!$.model.box) {return $;}
        const key = `box:${$.model.box}:${$.model.sessionEpoch}`;
        return $.run(AdjustTermFontCmd.make({ key, delta }));
      },
      RebootedBox: ({ wipe }) => {
        if (!$.model.box) {return $;}
        const termKey = `box:${$.model.box}:${$.model.sessionEpoch}`;
        return $.set({
          ...$.model,
          commandsRun: 0,
          bootMs: null,
          resetFeedback: wipe ? "wiping" : "rebooting",
        }).run(ResetBoxCmd.make({ box: $.model.box, wipe, termKey }));
      },
      DestroyedBox: () => {
        const {box,repoOwner:owner}= $.model;
        if (!box || !owner) {return $;}
        return $.run(DestroyBoxApiCmd.make({box,owner}));
      },
      BoxRemoved: ({owner,box,id}) => {
        const boxes=($.model.boxes as ReadonlyArray<SavedBox>).filter(b=>b.id!==id);
        if (box!==$.model.box || owner!==$.model.repoOwner) {return $.set({...$.model,boxes});}
        return $.set({
          ...$.model,
          page: "home",
          box: null,
          boxes,
          boxMeta: null,
          boxAccessError: null,
          tab: "console",
          switcherOpen: false,
          resetFeedback: null,
        }).run(
          PushUrl.make({ page: "home", docSlug: "install", box: null })
        );
      },
      AuthStateLoaded: ({ payload }) => {
        const p = payload as { auth?: AuthState; boxes?: Array<SavedBox> };
        const nextBoxes = Array.isArray(p.boxes) ? p.boxes : [];
        const currentMeta = $.model.box
          ? savedRepo(nextBoxes,$.model.box,$.model.repoOwner) || ($.model.boxMeta as SavedBox | null)
          : null;
        return $.set({
          ...$.model,
          auth: p.auth || { ...INITIAL_AUTH_STATE, loaded: true },
          boxes: nextBoxes,
          boxMeta: currentMeta,
        });
      },
      LogoutClicked: () =>
        $.set({ ...$.model, switcherOpen: false }).run(LogoutCmd.make({})),
      LogoutDone: () =>
        $.set({
          ...$.model,
          auth: { ...INITIAL_AUTH_STATE, loaded: true },
          boxes: [],
          boxMeta: null,
          page: $.model.page === "box" ? "home" : $.model.page,
          box: $.model.page === "box" ? null : $.model.box,
        }).run(
          $.model.page === "box"
            ? PushUrl.make({ page: "home", docSlug: "install", box: null })
            : LoadAuthAndBoxesCmd.make({})
        ),
      BoxCreatedServer: ({ payload }) => {
        const p = payload as { ok?: boolean; box?: SavedBox };
        if (!p.ok || !p.box) {return $;}
        const boxes = upsertBoxInList($.model.boxes as ReadonlyArray<SavedBox>, p.box);
        return $.set({
          ...$.model,
          boxes,
          boxMeta: $.model.box === p.box.name && $.model.repoOwner===p.box.ownerHandle ? p.box : $.model.boxMeta,
        });
      },
      BoxMetaLoaded: ({ payload }) => {
        const p = payload as { box?: string; owner?: string; meta?: SavedBox | null; denied?: { status: number; error: string } | null };
        if (p.box !== $.model.box || p.owner !== $.model.repoOwner) {return $;}
        return $.set({
          ...$.model,
          boxMeta: p.meta ?? $.model.boxMeta,
          boxAccessError: p.denied ?? null,
        });
      },
      BoxVisibilityClicked: ({ visibility }) => {
        if (!$.model.box || !$.model.repoOwner || $.model.visibilitySaving || $.model.shareBusy) {return $;}
        return $.set({ ...$.model, visibilitySaving: true }).run(
          UpdateBoxVisibilityCmd.make({ owner:$.model.repoOwner, box: $.model.box, visibility })
        );
      },
      BoxVisibilityUpdated: ({ payload }) => {
        const p = payload as {ok?:boolean;box?:SavedBox;target:string;owner:string;error?:string};
        if (p.target!==$.model.box || p.owner!==$.model.repoOwner) {return $;}
        if (!p.ok || !p.box) {
          return $.set({ ...$.model, visibilitySaving: false });
        }
        const boxes = upsertBoxInList($.model.boxes as ReadonlyArray<SavedBox>, p.box);
        return $.set({
          ...$.model,
          visibilitySaving: false,
          boxes,
          boxMeta: p.box,
        });
      },
      ResetCompleted: ({ wipe }) => {
        const next = $.set({ ...$.model, resetFeedback: wipe ? "wiped" : "rebooted" });
        return $.model.box
          ? next.run(ClearResetFeedbackCmd.make(), LoadBoxStatusCmd.make({ box: $.model.box }))
          : next.run(ClearResetFeedbackCmd.make());
      },
      ResetFeedbackCleared: () => $.set({ ...$.model, resetFeedback: null }),
      UpdatedStats: ({ commands, bootMs }) => {
        const next = $.set({ ...$.model, commandsRun: commands, bootMs });
        return $.model.box ? next.run(LoadBoxStatusCmd.make({ box: $.model.box })) : next;
      },
      BoxStatusLoaded: ({ payload }) => {
        const cur = $.model.boxStatus as BoxStatus;
        const incoming = payload as Partial<BoxStatus> & {
          netRules?: Array<NetAllowlistRule>;
          netLog?: Array<NetLogEntry>;
        };
        const nextRules = Array.isArray(incoming.netRules)
          ? incoming.netRules
          : ($.model.netRules as Array<NetAllowlistRule>);
        const nextLog = Array.isArray(incoming.netLog)
          ? incoming.netLog
          : ($.model.netLog as Array<NetLogEntry>);
        return $.set({
          ...$.model,
          netRules: nextRules,
          netLog: nextLog,
          boxStatus: {
            ...cur,
            ...incoming,
            busyAddon: cur.busyAddon,
            addonNotice: cur.addonNotice,
          },
        });
      },
      AddonEnableClicked: ({ addon }) => {
        if (!$.model.box) {return $;}
        return $.set({
          ...$.model,
          boxStatus: { ...($.model.boxStatus as BoxStatus), busyAddon: addon, addonNotice: null },
        }).run(EnableAddonCmd.make({ box: $.model.box, addon }));
      },
      AddonActionDone: ({ notice }) => {
        const next = $.set({
          ...$.model,
          boxStatus: {
            ...($.model.boxStatus as BoxStatus),
            busyAddon: null,
            addonNotice: notice || null,
          },
        });
        return $.model.box ? next.run(LoadBoxStatusCmd.make({ box: $.model.box })) : next;
      },
      SnapshotTakeClicked: () => {
        if (!$.model.box) {return $;}
        return $.set({
          ...$.model,
          boxStatus: { ...($.model.boxStatus as BoxStatus), busyAddon: "snapshot", addonNotice: null },
        }).run(TakeSnapshotCmd.make({ box: $.model.box }));
      },
      SnapshotRestoreClicked: ({ gen }) => {
        if (!$.model.box) {return $;}
        return $.set({
          ...$.model,
          boxStatus: { ...($.model.boxStatus as BoxStatus), busyAddon: "snapshot", addonNotice: null },
        }).run(RestoreSnapshotCmd.make({ box: $.model.box, gen }));
      },
      RegretForkClicked: () => {
        const target = $.model.box || "regret-lab";
        return $.set({
          ...$.model,
          regret: { ...($.model.regret as RegretStageState), loading: true, error: null, settled: null },
        }).run(ForkRegretCmd.make({ box: target }));
      },
      RegretForkDone: ({ payload }) => {
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({
            ...$.model,
            regret: { ...($.model.regret as RegretStageState), loading: false, error: String(p?.error || "Fork failed") },
          });
        }
        return $.set({
          ...$.model,
          regret: {
            loading: false,
            settling: false,
            error: null,
            wallMs: Number(p.wallMs || 0),
            branches: Array.isArray(p.branches) ? (p.branches as RegretStageState["branches"]) : [],
            settled: null,
          },
        });
      },
      RegretSettleClicked: ({ winnerId }) => {
        const target = $.model.box || "regret-lab";
        const cur = $.model.regret as RegretStageState;
        const winner = cur.branches.find((b) => b.id === winnerId);
        if (!winner) {return $;}
        const rejected = cur.branches.filter((b) => b.id !== winnerId).map((b) => b.id);
        return $.set({
          ...$.model,
          regret: { ...cur, settling: true, error: null },
        }).run(
          SettleRegretCmd.make({
            box: target,
            winnerId,
            entriesJson: JSON.stringify(winner.outbox),
            rejectedJson: JSON.stringify(rejected),
          })
        );
      },
      RegretSettleDone: ({ payload }) => {
        const cur = $.model.regret as RegretStageState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({
            ...$.model,
            regret: { ...cur, settling: false, error: String(p?.error || "Settle failed") },
          });
        }
        return $.set({
          ...$.model,
          regret: {
            ...cur,
            settling: false,
            settled: {
              winnerId: String(p.winnerId || ""),
              settled: (p.settled as NonNullable<RegretStageState["settled"]>["settled"]) || [],
              nonEventProofs:
                (p.nonEventProofs as NonNullable<RegretStageState["settled"]>["nonEventProofs"]) || [],
            },
          },
        });
      },
      CrashUrlChanged: ({ url }) =>
        $.set({ ...$.model, crash: { ...($.model.crash as CrashStageState), url } }),
      CrashRunClicked: () => {
        const cur = $.model.crash as CrashStageState;
        return $.set({
          ...$.model,
          crash: { ...cur, loading: true, error: null },
        }).run(RunCrashTestCmd.make({ url: cur.url }));
      },
      CrashRunDone: ({ payload }) => {
        const cur = $.model.crash as CrashStageState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({
            ...$.model,
            crash: { ...cur, loading: false, error: String(p?.error || "Crash test failed") },
          });
        }
        return $.set({
          ...$.model,
          crash: {
            ...cur,
            loading: false,
            error: null,
            wallMs: Number(p.wallMs || 0),
            discoveredTools: Number(p.discoveredTools || 0),
            summary: (p.summary as CrashStageState["summary"]) || null,
            reportHash: String(p.reportHash || ""),
            tools: (p.tools as CrashStageState["tools"]) || [],
          },
        });
      },
      ToolShedFieldChanged: ({ field, value }) =>
        $.set({ ...$.model, toolshed: { ...($.model.toolshed as ToolShedStageState), [field]: value } }),
      ToolShedPublishClicked: () => {
        const target = $.model.box || "tool-shed";
        const ts = $.model.toolshed as ToolShedStageState;
        return $.set({
          ...$.model,
          toolshed: { ...ts, publishing: true, error: null, lastCallResult: null },
        }).run(
          PublishToolShedCmd.make({
            box: target,
            name: ts.name,
            source: ts.source,
            sampleInput: ts.sampleInput,
          })
        );
      },
      ToolShedPublishDone: ({ payload }) => {
        const cur = $.model.toolshed as ToolShedStageState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({
            ...$.model,
            toolshed: { ...cur, publishing: false, error: String(p?.error || "Publish failed") },
          });
        }
        return $.set({
          ...$.model,
          toolshed: {
            ...cur,
            publishing: false,
            error: null,
            published: {
              name: String(p.name || ""),
              mcpName: String(p.mcpName || ""),
              path: String(p.path || ""),
              deterministic: Boolean(p.deterministic),
              scriptHash: String(p.scriptHash || ""),
              sampleOutput: String(p.sampleOutput || ""),
              forks: (p.forks as NonNullable<ToolShedStageState["published"]>["forks"]) || [],
            },
          },
        });
      },
      ToolShedCallClicked: () => {
        const target = $.model.box || "tool-shed";
        const ts = $.model.toolshed as ToolShedStageState;
        if (!ts.published) {return $;}
        return $.set({
          ...$.model,
          toolshed: { ...ts, calling: true },
        }).run(
          CallToolShedMcpCmd.make({
            box: target,
            mcpName: ts.published.mcpName,
            sampleInput: ts.sampleInput,
          })
        );
      },
      ToolShedCallDone: ({ text }) =>
        $.set({
          ...$.model,
          toolshed: { ...($.model.toolshed as ToolShedStageState), calling: false, lastCallResult: text },
        }),
      FaultModeChanged: ({ mode }) =>
        $.set({ ...$.model, fault: { ...($.model.fault as FaultDiskState), mode } }),
      FaultRunClicked: () => {
        const cur = $.model.fault as FaultDiskState;
        return $.set({ ...$.model, fault: { ...cur, loading: true, error: null } }).run(
          RunFaultDiskCmd.make({ mode: cur.mode })
        );
      },
      FaultRunDone: ({ payload }) => {
        const cur = $.model.fault as FaultDiskState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({ ...$.model, fault: { ...cur, loading: false, error: String(p?.error || "Fault run failed") } });
        }
        return $.set({
          ...$.model,
          fault: {
            ...cur,
            loading: false,
            error: null,
            wallMs: Number(p.wallMs || 0),
            journalOps: Number(p.journalOps || 0),
            pragma: String(p.pragma || ""),
            summary: (p.summary as FaultDiskState["summary"]) || null,
            cuts: (p.cuts as FaultDiskState["cuts"]) || [],
          },
        });
      },
      ValkeyJumpChanged: ({ seconds }) =>
        $.set({ ...$.model, valkey: { ...($.model.valkey as ValkeyStageState), jumpSeconds: seconds } }),
      ValkeyRunClicked: () => {
        const cur = $.model.valkey as ValkeyStageState;
        return $.set({ ...$.model, valkey: { ...cur, loading: true, error: null } }).run(
          RunValkeyTimeTravelCmd.make({ jumpSeconds: cur.jumpSeconds })
        );
      },
      ValkeyRunDone: ({ payload }) => {
        const cur = $.model.valkey as ValkeyStageState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({ ...$.model, valkey: { ...cur, loading: false, error: String(p?.error || "Valkey run failed") } });
        }
        return $.set({
          ...$.model,
          valkey: {
            ...cur,
            loading: false,
            error: null,
            wallMs: Number(p.wallMs || 0),
            snapshot: (p.snapshot as ValkeyStageState["snapshot"]) || null,
            keys: (p.keys as ValkeyStageState["keys"]) || [],
          },
        });
      },
      HeisenScriptChanged: ({ script }) =>
        $.set({ ...$.model, heisen: { ...($.model.heisen as HeisenbugState), script } }),
      HeisenRunClicked: ({ replaySeed }) => {
        const cur = $.model.heisen as HeisenbugState;
        return $.set({ ...$.model, heisen: { ...cur, loading: true, error: null } }).run(
          RunHeisenbugCmd.make({ script: cur.script, replaySeed })
        );
      },
      HeisenRunDone: ({ payload }) => {
        const cur = $.model.heisen as HeisenbugState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({ ...$.model, heisen: { ...cur, loading: false, error: String(p?.error || "Heisenbug run failed") } });
        }
        const div = p.divergence as { summary?: string } | null;
        return $.set({
          ...$.model,
          heisen: {
            ...cur,
            loading: false,
            error: null,
            wallMs: Number(p.wallMs || 0),
            replay: Boolean(p.replay),
            failingSeed: typeof p.failingSeed === "number" ? p.failingSeed : cur.failingSeed,
            passedCount: Number(p.passedCount || 0),
            failedCount: Number(p.failedCount || 0),
            divergence: div?.summary || (div ? JSON.stringify(div).slice(0, 180) : null),
            runs: (p.runs as HeisenbugState["runs"]) || [],
          },
        });
      },
      SplitActionClicked: ({ action }) => {
        const cur = $.model.split as SplitBrainState;
        return $.set({ ...$.model, split: { ...cur, loading: true, error: null } }).run(
          RunSplitBrainCmd.make({ action })
        );
      },
      SplitActionDone: ({ payload }) => {
        const cur = $.model.split as SplitBrainState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({ ...$.model, split: { ...cur, loading: false, error: String(p?.error || "Split-brain action failed") } });
        }
        return $.set({
          ...$.model,
          split: {
            loading: false,
            error: null,
            wallMs: Number(p.wallMs || 0),
            splitDetected: Boolean(p.splitDetected),
            conflictSummary: String(p.conflictSummary || ""),
            nodes: (p.nodes as SplitBrainState["nodes"]) || [],
          },
        });
      },
      DetonatePayloadChanged: ({ payload }) =>
        $.set({ ...$.model, detonate: { ...($.model.detonate as DetonateState), payload } }),
      DetonateRunClicked: () => {
        const cur = $.model.detonate as DetonateState;
        return $.set({ ...$.model, detonate: { ...cur, loading: true, error: null } }).run(
          RunDetonateCmd.make({ payload: cur.payload })
        );
      },
      DetonateRunDone: ({ payload }) => {
        const cur = $.model.detonate as DetonateState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({ ...$.model, detonate: { ...cur, loading: false, error: String(p?.error || "Detonation failed") } });
        }
        const pol = p.policy as { rego?: string } | null;
        return $.set({
          ...$.model,
          detonate: {
            ...cur,
            loading: false,
            error: null,
            wallMs: Number(p.wallMs || 0),
            box: String(p.box || ""),
            verdict: String(p.verdict || ""),
            blocked: Boolean(p.blocked),
            canaryTouched: Boolean(p.canaryTouched),
            networkAttempts: Number(p.networkAttempts || 0),
            receiptHash: String(p.receiptHash || ""),
            pdfReady: Boolean(p.pdfReady),
            pdfUrl: typeof p.pdfUrl === "string" ? p.pdfUrl : null,
            typstError: typeof p.typstError === "string" ? p.typstError : null,
            rego: String(pol?.rego || ""),
            stdout: String(p.stdout || ""),
            blockedReasons: Array.isArray(p.blockedReasons) ? (p.blockedReasons as Array<string>) : [],
          },
        });
      },
      SwarmFieldChanged: ({ side, value }) => {
        const cur = $.model.swarmfs as SwarmFsState;
        return $.set({ ...$.model, swarmfs: side === "a" ? { ...cur, fileA: value } : { ...cur, fileB: value } });
      },
      SwarmRunClicked: () => {
        const cur = $.model.swarmfs as SwarmFsState;
        return $.set({ ...$.model, swarmfs: { ...cur, loading: true, error: null } }).run(
          RunSwarmFsCmd.make({ fileA: cur.fileA, fileB: cur.fileB })
        );
      },
      SwarmRunDone: ({ payload }) => {
        const cur = $.model.swarmfs as SwarmFsState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({ ...$.model, swarmfs: { ...cur, loading: false, error: String(p?.error || "SwarmFS failed") } });
        }
        return $.set({
          ...$.model,
          swarmfs: { ...cur, loading: false, error: null, wallMs: Number(p.wallMs || 0), stdout: String(p.stdout || "") },
        });
      },
      LlmPromptChanged: ({ prompt }) =>
        $.set({ ...$.model, llmfs: { ...($.model.llmfs as LlmFsState), prompt } }),
      LlmRunClicked: () => {
        const cur = $.model.llmfs as LlmFsState;
        return $.set({ ...$.model, llmfs: { ...cur, loading: true, error: null } }).run(
          RunLlmFsCmd.make({ prompt: cur.prompt })
        );
      },
      LlmRunDone: ({ payload }) => {
        const cur = $.model.llmfs as LlmFsState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({ ...$.model, llmfs: { ...cur, loading: false, error: String(p?.error || "LlmFS failed") } });
        }
        const honest = (p.honest || {}) as { reply?: string };
        const tainted = (p.tainted || {}) as { blocked?: boolean; output?: string };
        return $.set({
          ...$.model,
          llmfs: {
            ...cur,
            loading: false,
            error: null,
            wallMs: Number(p.wallMs || 0),
            honestReply: String(honest.reply || ""),
            taintedBlocked: Boolean(tainted.blocked),
            taintedOutput: String(tainted.output || ""),
          },
        });
      },
      TccSourceChanged: ({ source }) =>
        $.set({ ...$.model, tcc: { ...($.model.tcc as TccRenderState), source } }),
      TccRunClicked: () => {
        const cur = $.model.tcc as TccRenderState;
        return $.set({ ...$.model, tcc: { ...cur, loading: true, error: null } }).run(
          RunTccCmd.make({ source: cur.source })
        );
      },
      TccRunDone: ({ payload }) => {
        const cur = $.model.tcc as TccRenderState;
        const p = payload as Record<string, unknown>;
        const svg = typeof p?.svg === "string" ? p.svg : "";
        if (!p?.ok || !svg) {
          return $.set({
            ...$.model,
            tcc: { ...cur, loading: false, error: String(p?.stderr || p?.error || "Compile failed") },
          });
        }
        const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
        return $.set({
          ...$.model,
          tcc: {
            ...cur,
            loading: false,
            error: null,
            wallMs: Number(p.wallMs || 0),
            svgBytes: Number(p.svgBytes || svg.length),
            svgDataUrl: dataUrl,
          },
        });
      },
      CadicalPresetChanged: ({ preset }) =>
        $.set({ ...$.model, cadical: { ...($.model.cadical as CadicalState), preset } }),
      CadicalRunClicked: () => {
        const cur = $.model.cadical as CadicalState;
        return $.set({ ...$.model, cadical: { ...cur, loading: true, error: null } }).run(
          RunCadicalCmd.make({ preset: cur.preset })
        );
      },
      CadicalRunDone: ({ payload }) => {
        const cur = $.model.cadical as CadicalState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({ ...$.model, cadical: { ...cur, loading: false, error: String(p?.error || "SAT solve failed") } });
        }
        return $.set({
          ...$.model,
          cadical: {
            ...cur,
            loading: false,
            error: null,
            wallMs: Number(p.wallMs || 0),
            verdict: String(p.verdict || ""),
            model: Array.isArray(p.model) ? (p.model as CadicalState["model"]) : [],
            rawSummary: String(p.rawSummary || ""),
          },
        });
      },
      NatsMessageChanged: ({ message }) =>
        $.set({ ...$.model, nats: { ...($.model.nats as NatsState), message } }),
      NatsRunClicked: () => {
        const cur = $.model.nats as NatsState;
        return $.set({ ...$.model, nats: { ...cur, loading: true, error: null } }).run(
          RunNatsCmd.make({ message: cur.message })
        );
      },
      NatsRunDone: ({ payload }) => {
        const cur = $.model.nats as NatsState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({ ...$.model, nats: { ...cur, loading: false, error: String(p?.stderr || p?.error || "NATS failed") } });
        }
        return $.set({
          ...$.model,
          nats: {
            ...cur,
            loading: false,
            error: null,
            wallMs: Number(p.wallMs || 0),
            streamMessages: Number(p.streamMessages || 0),
            replayed: Array.isArray(p.replayed) ? (p.replayed as Array<string>) : [],
            snapshot: (p.snapshot as NatsState["snapshot"]) || null,
          },
        });
      },
      XrayCmdChanged: ({ cmd }) =>
        $.set({ ...$.model, xray: { ...($.model.xray as XrayState), cmd } }),
      XrayRunClicked: () => {
        const cur = $.model.xray as XrayState;
        return $.set({ ...$.model, xray: { ...cur, loading: true, error: null } }).run(
          RunXrayCmd.make({ cmd: cur.cmd })
        );
      },
      XrayRunDone: ({ payload }) => {
        const cur = $.model.xray as XrayState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({ ...$.model, xray: { ...cur, loading: false, error: String(p?.error || "X-Ray failed") } });
        }
        return $.set({
          ...$.model,
          xray: {
            ...cur,
            loading: false,
            error: null,
            wallMs: Number(p.wallMs || 0),
            counts: (p.counts as XrayState["counts"]) || null,
            topSyscalls: Array.isArray(p.topSyscalls) ? (p.topSyscalls as XrayState["topSyscalls"]) : [],
            events: Array.isArray(p.events) ? (p.events as XrayState["events"]) : [],
            stdout: String(p.stdout || ""),
          },
        });
      },
      RedTeamSourceChanged: ({ source }) =>
        $.set({ ...$.model, redteamc: { ...($.model.redteamc as RedTeamCState), source } }),
      RedTeamRunClicked: () => {
        const cur = $.model.redteamc as RedTeamCState;
        return $.set({ ...$.model, redteamc: { ...cur, loading: true, error: null } }).run(
          RunRedTeamCmd.make({ source: cur.source })
        );
      },
      RedTeamRunDone: ({ payload }) => {
        const cur = $.model.redteamc as RedTeamCState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({ ...$.model, redteamc: { ...cur, loading: false, error: String(p?.error || "Red-team run failed") } });
        }
        return $.set({
          ...$.model,
          redteamc: {
            ...cur,
            loading: false,
            error: null,
            wallMs: Number(p.wallMs || 0),
            hardened: Boolean(p.hardened),
            breachedCount: Number(p.breachedCount || 0),
            results: Array.isArray(p.results) ? (p.results as RedTeamCState["results"]) : [],
          },
        });
      },
      PolyglotRunClicked: () => {
        const cur = $.model.polyglot as PolyglotState;
        return $.set({ ...$.model, polyglot: { ...cur, loading: true, error: null } }).run(
          RunPolyglotCmd.make({})
        );
      },
      PolyglotRunDone: ({ payload }) => {
        const cur = $.model.polyglot as PolyglotState;
        const p = payload as Record<string, unknown>;
        if (!Array.isArray(p?.results)) {
          return $.set({
            ...$.model,
            polyglot: { ...cur, loading: false, error: String(p?.error || "Polyglot benchmark failed") },
          });
        }
        return $.set({
          ...$.model,
          polyglot: {
            ...cur,
            loading: false,
            error: null,
            wallMs: Number(p.wallMs || 0),
            results: p.results as PolyglotState["results"],
            pipe: (p.pipe as PolyglotState["pipe"]) || null,
            fieldNote: Array.isArray(p.fieldNote)
              ? (p.fieldNote as PolyglotState["fieldNote"])
              : cur.fieldNote,
          },
        });
      },
      AssayCodeChanged: ({ code }) => {
        const cur = $.model.assay as AssayState;
        return $.set({ ...$.model, assay: { ...cur, customCode: code } });
      },
      AssayRunCycleClicked: () => {
        const cur = $.model.assay as AssayState;
        return $.set({ ...$.model, assay: { ...cur, running: true, error: null } }).run(
          RunAssayCmd.make({ customCode: null })
        );
      },
      AssayRunCustomClicked: () => {
        const cur = $.model.assay as AssayState;
        return $.set({ ...$.model, assay: { ...cur, running: true, error: null } }).run(
          RunAssayCmd.make({ customCode: cur.customCode })
        );
      },
      AssayRunDone: ({ payload }) => {
        const cur = $.model.assay as AssayState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok || !Array.isArray(p?.attempts)) {
          return $.set({
            ...$.model,
            assay: { ...cur, running: false, error: String(p?.error || "Assay run failed") },
          });
        }
        return $.set({
          ...$.model,
          assay: {
            ...cur,
            running: false,
            error: null,
            data: p as unknown as AssayState["data"],
          },
        });
      },
      PassportAmountChanged: ({ amount }) => {
        const cur = $.model.passport as PassportState;
        return $.set({ ...$.model, passport: { ...cur, amount } });
      },
      PassportRunClicked: () => {
        const cur = $.model.passport as PassportState;
        const parsed = Number(cur.amount);
        const customAmount = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
        return $.set({ ...$.model, passport: { ...cur, running: true, error: null } }).run(
          RunPassportCmd.make({ customAmount })
        );
      },
      PassportRunDone: ({ payload }) => {
        const cur = $.model.passport as PassportState;
        const p = payload as Record<string, unknown>;
        if (!Array.isArray(p?.steps)) {
          return $.set({
            ...$.model,
            passport: { ...cur, running: false, error: String(p?.error || "Passport suite failed") },
          });
        }
        return $.set({
          ...$.model,
          passport: {
            ...cur,
            running: false,
            error: null,
            data: p as unknown as PassportState["data"],
          },
        });
      },
      ThesisAmountChanged: ({ amount }) => {
        const cur = $.model.thesis as ThesisState;
        return $.set({ ...$.model, thesis: { ...cur, amount } });
      },
      ThesisViewModeChanged: ({ mode }) => {
        const cur = $.model.thesis as ThesisState;
        return $.set({ ...$.model, thesis: { ...cur, viewMode: mode } });
      },
      ThesisRunClicked: () => {
        const cur = $.model.thesis as ThesisState;
        const parsed = Number(cur.amount);
        const customAmount = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 25;
        return $.set({ ...$.model, thesis: { ...cur, running: true, error: null } }).run(
          RunThesisCmd.make({ customAmount })
        );
      },
      ThesisRunDone: ({ payload }) => {
        const cur = $.model.thesis as ThesisState;
        const p = payload as Record<string, unknown>;
        if (!Array.isArray(p?.pillars)) {
          return $.set({
            ...$.model,
            thesis: { ...cur, running: false, error: String(p?.error || "Thesis lab failed") },
          });
        }
        return $.set({
          ...$.model,
          thesis: {
            ...cur,
            running: false,
            error: null,
            data: p as unknown as ThesisState["data"],
          },
        });
      },
      SemguardRuleChanged: ({ rule }) => {
        const cur = $.model.semguard as SemguardState;
        return $.set({ ...$.model, semguard: { ...cur, customRule: rule } });
      },
      SemguardRunClicked: () => {
        const cur = $.model.semguard as SemguardState;
        return $.set({ ...$.model, semguard: { ...cur, running: true, error: null } }).run(
          RunSemguardCmd.make({ customRule: cur.customRule.trim() ? cur.customRule : null })
        );
      },
      SemguardRunDone: ({ payload }) => {
        const cur = $.model.semguard as SemguardState;
        const p = payload as Record<string, unknown>;
        if (!p?.shadowGate) {
          return $.set({
            ...$.model,
            semguard: { ...cur, running: false, error: String(p?.error || "semguard gate failed") },
          });
        }
        return $.set({
          ...$.model,
          semguard: {
            ...cur,
            running: false,
            error: null,
            data: p as unknown as SemguardState["data"],
          },
        });
      },
      GroundingClaimChanged: ({ text }) => {
        const cur = $.model.grounding as GroundingState;
        return $.set({ ...$.model, grounding: { ...cur, customClaimText: text } });
      },
      GroundingRunClicked: () => {
        const cur = $.model.grounding as GroundingState;
        return $.set({ ...$.model, grounding: { ...cur, running: true, error: null } }).run(
          RunGroundingCmd.make({ customClaimText: cur.customClaimText.trim() ? cur.customClaimText : null })
        );
      },
      GroundingRunDone: ({ payload }) => {
        const cur = $.model.grounding as GroundingState;
        const p = payload as Record<string, unknown>;
        if (!p?.autopilotAttempt) {
          return $.set({
            ...$.model,
            grounding: { ...cur, running: false, error: String(p?.error || "grounding gate failed") },
          });
        }
        return $.set({
          ...$.model,
          grounding: {
            ...cur,
            running: false,
            error: null,
            data: p as unknown as GroundingState["data"],
          },
        });
      },
      TtRecordClicked: () => {
        const cur = $.model.timetravel as TimeTravelState;
        return $.set({ ...$.model, timetravel: { ...cur, loading: true, error: null } }).run(
          RunTtRecordCmd.make({ box: cur.box })
        );
      },
      TtRecordDone: ({ payload }) => {
        const cur = $.model.timetravel as TimeTravelState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok || !Array.isArray(p.frames)) {
          return $.set({
            ...$.model,
            timetravel: { ...cur, loading: false, error: String(p?.error || "record failed") },
          });
        }
        const frames = p.frames as ReadonlyArray<TimeTravelFrame>;
        return $.set({
          ...$.model,
          timetravel: {
            ...cur,
            box: String(p.box || cur.box),
            loading: false,
            error: null,
            totalMs: typeof p.totalMs === "number" ? p.totalMs : null,
            frames,
            selectedStep: frames.length >= 2 ? 2 : frames[0]?.step ?? 1,
          },
        });
      },
      TtStepSelected: ({ step }) => {
        const cur = $.model.timetravel as TimeTravelState;
        return $.set({ ...$.model, timetravel: { ...cur, selectedStep: step } });
      },
      TtTakeOverClicked: ({ step }) => {
        const cur = $.model.timetravel as TimeTravelState;
        return $.set({ ...$.model, timetravel: { ...cur, takingOver: true, error: null } }).run(
          RunTtTakeOverCmd.make({ fromBox: cur.box, step })
        );
      },
      TtTakeOverDone: ({ payload }) => {
        const cur = $.model.timetravel as TimeTravelState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok || !p.toBox) {
          return $.set({
            ...$.model,
            timetravel: { ...cur, takingOver: false, error: String(p?.error || "takeover failed") },
          });
        }
        return $.set({
          ...$.model,
          timetravel: {
            ...cur,
            takingOver: false,
            error: null,
            forkedBox: String(p.toBox),
            forkedStep: typeof p.step === "number" ? p.step : cur.selectedStep,
            forkedMs: typeof p.hydrateMs === "number" ? p.hydrateMs : null,
            forkedFiles: typeof p.filesCopied === "number" ? p.filesCopied : null,
            ptyEpoch: cur.ptyEpoch + 1,
          },
        });
      },
      TuiLaunchClicked: ({ mode }) => {
        const cur = $.model.tui as TuiState;
        return $.set({ ...$.model, tui: { ...cur, error: null } }).run(
          RunTuiSeedCmd.make({ box: cur.box, mode })
        );
      },
      TuiSeedDone: ({ ok }) => {
        const cur = $.model.tui as TuiState;
        return $.set({ ...$.model, tui: { ...cur, seeded: ok } });
      },
      TuiHibernateClicked: () => {
        const cur = $.model.tui as TuiState;
        return $.set({ ...$.model, tui: { ...cur, loading: true, error: null } }).run(
          RunTuiHibernateCmd.make({ box: cur.box })
        );
      },
      TuiHibernateDone: ({ payload, screenSnapshot }) => {
        const cur = $.model.tui as TuiState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({
            ...$.model,
            tui: { ...cur, loading: false, error: String(p?.error || "hibernate failed") },
          });
        }
        return $.set({
          ...$.model,
          tui: {
            ...cur,
            loading: false,
            hibernated: true,
            error: null,
            generation: typeof p.generation === "number" ? p.generation : cur.generation,
            dirtyPages: typeof p.dirtyPages === "number" ? p.dirtyPages : cur.dirtyPages,
            compressedBytes: typeof p.compressedBytes === "number" ? p.compressedBytes : cur.compressedBytes,
            saveMs: typeof p.saveMs === "number" ? p.saveMs : cur.saveMs,
            screenSnapshot,
          },
        });
      },
      TuiWakeClicked: () => {
        const cur = $.model.tui as TuiState;
        return $.set({ ...$.model, tui: { ...cur, loading: true, error: null } }).run(
          RunTuiWakeCmd.make({ box: cur.box, generation: cur.generation })
        );
      },
      TuiWakeDone: ({ payload }) => {
        const cur = $.model.tui as TuiState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({
            ...$.model,
            tui: { ...cur, loading: false, error: String(p?.error || "wake failed") },
          });
        }
        return $.set({
          ...$.model,
          tui: {
            ...cur,
            loading: false,
            hibernated: false,
            error: null,
            restoreMs: typeof p.restoreMs === "number" ? p.restoreMs : 0,
            ptyEpoch: cur.ptyEpoch + 1,
            pendingCmd: "sh /workspace/tui.sh",
          },
        });
      },
      MpPeersUpdated: ({ peers }) => {
        const cur = $.model.multiplayer as MultiplayerState;
        return $.set({ ...$.model, multiplayer: { ...cur, peers } });
      },
      MpSendDemoClicked: ({ target }) => $.run(SendMpDemoCmd.make({ target })),
      MpForkUniverseClicked: () => {
        const cur = $.model.multiplayer as MultiplayerState;
        return $.set({ ...$.model, multiplayer: { ...cur, forking: true, error: null } }).run(
          RunMpForkCmd.make({ fromBox: cur.roomBox })
        );
      },
      MpForkUniverseDone: ({ payload }) => {
        const cur = $.model.multiplayer as MultiplayerState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok || !p.toBox) {
          return $.set({
            ...$.model,
            multiplayer: { ...cur, forking: false, error: String(p?.error || "fork failed") },
          });
        }
        return $.set({
          ...$.model,
          multiplayer: {
            ...cur,
            forking: false,
            error: null,
            bobForkedBox: String(p.toBox),
            forkMs: typeof p.forkMs === "number" ? p.forkMs : null,
            filesCopied: typeof p.filesCopied === "number" ? p.filesCopied : null,
            bobEpoch: cur.bobEpoch + 1,
          },
        });
      },
      SkinActionClicked: ({ action }) => {
        const cur = $.model.skin as SkinState;
        return $.set({ ...$.model, skin: { ...cur, loading: true, error: null } }).run(
          RunSkinActionCmd.make({ box: cur.box, action })
        );
      },
      SkinActionDone: ({ payload }) => {
        const cur = $.model.skin as SkinState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({
            ...$.model,
            skin: { ...cur, loading: false, error: String(p?.error || "render failed") },
          });
        }
        return $.set({
          ...$.model,
          skin: {
            ...cur,
            box: String(p.box || cur.box),
            loading: false,
            error: null,
            html: String(p.html || ""),
            generation: typeof p.generation === "number" ? p.generation : cur.generation,
            saveMs: typeof p.saveMs === "number" ? p.saveMs : cur.saveMs,
            execMs: typeof p.execMs === "number" ? p.execMs : null,
            autoRewound: Boolean(p.autoRewound),
            brickError: typeof p.brickError === "string" ? p.brickError : null,
            restoredGeneration: typeof p.restoredGeneration === "number" ? p.restoredGeneration : null,
            rewindMs: typeof p.rewindMs === "number" ? p.rewindMs : null,
          },
        });
      },
      GuiLaunchClicked: ({ appId }) => {
        const cur = $.model.gui as GuiLabState;
        const targetApp = (appId || cur.appId || "hud") as GuiAppId;
        const nextMsgs = [
          ...cur.messages.slice(-24),
          { id: `m_${Date.now()}_u`, role: "user" as const, text: `Launch ${targetApp}.c (${cur.theme} theme)` },
        ];
        return $.set({ ...$.model, gui: { ...cur, busy: true, error: null, messages: nextMsgs } }).run(
          RunGuiLabCmd.make({
            box: cur.box,
            action: "launch",
            appId: targetApp,
            theme: cur.theme,
            prompt: null,
          })
        );
      },
      GuiStopClicked: () => {
        const cur = $.model.gui as GuiLabState;
        return $.set({ ...$.model, gui: { ...cur, busy: true, error: null } }).run(
          RunGuiLabCmd.make({ box: cur.box, action: "stop", appId: null, theme: null, prompt: null })
        );
      },
      GuiPromptChanged: ({ value }) => {
        const cur = $.model.gui as GuiLabState;
        return $.set({ ...$.model, gui: { ...cur, prompt: value } });
      },
      GuiSourceToggled: () => {
        const cur = $.model.gui as GuiLabState;
        return $.set({ ...$.model, gui: { ...cur, showSource: !cur.showSource } });
      },
      GuiEvolveClicked: ({ prompt }) => {
        const cur = $.model.gui as GuiLabState;
        const text = String(prompt ?? cur.prompt).trim();
        if (!text || cur.busy) {return $.set($.model);}
        const nextMsgs = [
          ...cur.messages.slice(-24),
          { id: `m_${Date.now()}_u`, role: "user" as const, text },
        ];
        return $.set({
          ...$.model,
          gui: { ...cur, busy: true, prompt: "", error: null, messages: nextMsgs },
        }).run(
          RunGuiLabCmd.make({
            box: cur.box,
            action: "evolve",
            appId: cur.appId,
            theme: cur.theme,
            prompt: text,
          })
        );
      },
      GuiActionDone: ({ payload }) => {
        const cur = $.model.gui as GuiLabState;
        const p = payload as Record<string, unknown>;
        if (p?.action === "stop") {
          return $.set({
            ...$.model,
            gui: {
              ...cur,
              busy: false,
              running: false,
              connected: false,
              fps: 0,
              error: null,
              messages: [...cur.messages.slice(-24), { id: `m_${Date.now()}_s`, role: "agent" as const, text: "Stopped /dev/fb0 process." }],
            },
          });
        }
        if (p?.rolledBack) {
          const errLine = String(p.compilerError || p.error || "tcc compile error").split("\n")[0];
          return $.set({
            ...$.model,
            gui: {
              ...cur,
              busy: false,
              rollbacks: typeof p.rollbacks === "number" ? p.rollbacks : cur.rollbacks + 1,
              compileMs: typeof p.compileMs === "number" ? p.compileMs : cur.compileMs,
              messages: [
                ...cur.messages.slice(-22),
                {
                  id: `m_${Date.now()}_rb`,
                  role: "rollback" as const,
                  text: `[ROLLBACK] tcc failed (${errLine}) -> kept live ${cur.appId}.c running on /dev/fb0.`,
                },
              ],
            },
          });
        }
        if (!p?.ok) {
          return $.set({
            ...$.model,
            gui: {
              ...cur,
              busy: false,
              error: String(p?.error || "Failed to launch /dev/fb0 GUI"),
              messages: [
                ...cur.messages.slice(-22),
                { id: `m_${Date.now()}_e`, role: "rollback" as const, text: String(p?.error || "Compile/launch failed") },
              ],
            },
          });
        }
        const mode = (p.mode || {}) as { width?: number; height?: number };
        const appId = String(p.appId || cur.appId) as GuiAppId;
        const theme = String(p.theme || cur.theme);
        const compileMs = typeof p.compileMs === "number" ? p.compileMs : cur.compileMs;
        const binaryBytes = typeof p.binaryBytes === "number" ? p.binaryBytes : cur.binaryBytes;
        const kb = binaryBytes ? `${Math.round(binaryBytes / 1024)} KB` : "ELF";
        const toolLine = `[TOOL] app_write(${appId}.c) -> OK (tcc ${compileMs ?? 0}ms · ${kb} · hot-reloaded)`;
        const nextMsgs = [
          ...cur.messages.slice(-20),
          { id: `m_${Date.now()}_t`, role: "tool" as const, text: toolLine },
          ...(typeof p.reply === "string" && p.reply
            ? [{ id: `m_${Date.now()}_a`, role: "agent" as const, text: p.reply }]
            : []),
        ];
        return $.set({
          ...$.model,
          gui: {
            ...cur,
            busy: false,
            running: true,
            appId,
            theme,
            epoch: cur.running ? cur.epoch : cur.epoch + 1,
            bootMs: typeof p.bootMs === "number" ? p.bootMs : cur.bootMs,
            compileMs,
            binaryBytes,
            reloads: typeof p.reloads === "number" ? p.reloads : cur.reloads + 1,
            rollbacks: typeof p.rollbacks === "number" ? p.rollbacks : cur.rollbacks,
            source: typeof p.source === "string" ? p.source : cur.source,
            width: Number(mode.width) || cur.width,
            height: Number(mode.height) || cur.height,
            messages: nextMsgs,
            error: null,
          },
        });
      },
      GuiStatsUpdated: ({ connected, focused, width, height, frames, fps, evSent, error }) => {
        const cur = $.model.gui as GuiLabState;
        return $.set({
          ...$.model,
          gui: { ...cur, connected, focused, width, height, frames, fps, evSent, error: error ?? cur.error },
        });
      },
      ConsoleSelected: ({ id }) => {
        setTimeout(() => {
          const el = document.querySelector(`[data-console-tab="${CSS.escape(id)}"]`);
          el?.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" });
        }, 20);
        return $.set({ ...$.model, activeConsoleId: id, boxDisplayOpen: false });
      },
      ConsoleAdded: () => {
        const cur = $.model.consoles as ReadonlyArray<BoxConsoleTab>;
        if (cur.length >= 10) {return $.set($.model);}
        const seq = $.model.nextConsoleSeq;
        const id = `c${seq}`;
        setTimeout(() => {
          const rail = document.getElementById("spore-console-rail");
          if (rail) {rail.scrollLeft = rail.scrollWidth;}
        }, 20);
        return $.set({
          ...$.model,
          consoles: [...cur, { id, label: `Console ${seq}` }],
          activeConsoleId: id,
          boxDisplayOpen: false,
          nextConsoleSeq: seq + 1,
        });
      },
      ConsoleClosed: ({ id }) => {
        const cur = $.model.consoles as ReadonlyArray<BoxConsoleTab>;
        if (cur.length <= 1 || cur[0]?.id === id) {return $.set($.model);}
        const next = cur.filter((c) => c.id !== id);
        const nextActive = $.model.activeConsoleId === id ? next.at(-1)?.id || "c1" : $.model.activeConsoleId;
        return $.set({ ...$.model, consoles: next, activeConsoleId: nextActive });
      },
      DrawerOpened: ({ tab }) => {
        const next = $.set({ ...$.model, drawerTab: tab });
        if (!tab || !$.model.box) {return next;}
        if (tab === "traces") {
          return next.run(
            LoadBoxStatusCmd.make({ box: $.model.box }),
            RunWaveActionCmd.make({
              action: "traces.refresh",
              arg: $.model.box,
              waveHub: $.model.waveHub,
              activeBox: $.model.box,
            })
          );
        }
        if (tab === "rail") {
          return next.run(
            LoadBoxStatusCmd.make({ box: $.model.box }),
            RunWaveActionCmd.make({
              action: "rail.load",
              arg: $.model.box,
              waveHub: $.model.waveHub,
              activeBox: $.model.box,
            })
          );
        }
        return next.run(LoadBoxStatusCmd.make({ box: $.model.box }));
      },
      AllowlistUrlChanged: ({ value }) => {
        const f = $.model.allowlistForm as AllowlistFormState;
        return $.set({ ...$.model, allowlistForm: { ...f, url: value, error: null } });
      },
      AllowlistMethodToggled: ({ method }) => {
        const f = $.model.allowlistForm as AllowlistFormState;
        const exists = f.methods.includes(method);
        const nextMethods = exists ? f.methods.filter((m) => m !== method) : [...f.methods, method];
        return $.set({ ...$.model, allowlistForm: { ...f, methods: nextMethods, error: null } });
      },
      AllowlistHeaderNameChanged: ({ value }) => {
        const f = $.model.allowlistForm as AllowlistFormState;
        return $.set({ ...$.model, allowlistForm: { ...f, headerName: value, error: null } });
      },
      AllowlistHeaderValueChanged: ({ value }) => {
        const f = $.model.allowlistForm as AllowlistFormState;
        return $.set({ ...$.model, allowlistForm: { ...f, headerValue: value, error: null } });
      },
      AllowlistNoteChanged: ({ value }) => {
        const f = $.model.allowlistForm as AllowlistFormState;
        return $.set({ ...$.model, allowlistForm: { ...f, note: value } });
      },
      AllowlistRuleSubmitted: () => {
        const f = $.model.allowlistForm as AllowlistFormState;
        if (!$.model.box) {return $.set($.model);}
        return $.set({ ...$.model, allowlistForm: { ...f, busy: true, error: null } }).run(
          CreateNetRuleCmd.make({
            box: $.model.box,
            url: f.url,
            methods: [...f.methods],
            headerName: f.headerName,
            headerValue: f.headerValue,
            note: f.note,
          })
        );
      },
      AllowlistRuleToggled: ({ id, enabled }) => {
        if (!$.model.box) {return $.set($.model);}
        return $.set($.model).run(ToggleNetRuleCmd.make({ box: $.model.box, id, enabled }));
      },
      AllowlistRuleDeleted: ({ id }) => {
        if (!$.model.box) {return $.set($.model);}
        return $.set($.model).run(DeleteNetRuleCmd.make({ box: $.model.box, id }));
      },
      NetRulesUpdated: ({ payload }) => {
        const f = $.model.allowlistForm as AllowlistFormState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({
            ...$.model,
            allowlistForm: {
              ...f,
              busy: false,
              error: String(p?.error || "Failed to update allowlist rule"),
            },
          });
        }
        const policy = (p.policy || {}) as { rules?: Array<NetAllowlistRule>; allow?: Array<string> };
        const rules = Array.isArray(policy.rules) ? policy.rules : ($.model.netRules as Array<NetAllowlistRule>);
        const st = $.model.boxStatus as BoxStatus;
        return $.set({
          ...$.model,
          netRules: rules,
          boxStatus: {
            ...st,
            netAllowed: Array.isArray(policy.allow) ? policy.allow : st.netAllowed,
          },
          allowlistForm: p.op === "create" ? INITIAL_ALLOWLIST_FORM : { ...f, busy: false, error: null },
        });
      },
      BoxDisplayToggled: () =>
        $.set({
          ...$.model,
          boxDisplayOpen: !$.model.boxDisplayOpen,
        }),
      BoxDisplayLaunchClicked: ({ appId }) => {
        if (!$.model.box) {return $.set($.model);}
        return $.set({
          ...$.model,
          boxDisplayOpen: true,
          boxDisplayBusy: true,
          boxDisplayNotice: `Compiling ${appId}.c with tcc inside ${$.model.box}…`,
        }).run(LaunchBoxDisplayCmd.make({ box: $.model.box, appId }));
      },
      BoxDisplayLaunched: ({ payload }) => {
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({
            ...$.model,
            boxDisplayBusy: false,
            boxDisplayNotice: `Display launch error: ${String(p?.error || "failed")}`,
          });
        }
        return $.set({
          ...$.model,
          boxDisplayOpen: true,
          boxDisplayBusy: false,
          boxDisplayEpoch: $.model.boxDisplayEpoch + 1,
          boxDisplayNotice: `Live /dev/fb0 · ${String(p.appId || "hud")}.c (${Number(p.compileMs || 0)}ms compile · ${Math.round(Number(p.binaryBytes || 0) / 1024)} KB ELF)`,
        });
      },
      ShareEmailChanged: ({ value }) =>
        $.set({ ...$.model, shareEmailInput: value, shareError: null }),
      ShareEmailAdded: () => {
        const meta = $.model.boxMeta as SavedBox | null;
        const email = $.model.shareEmailInput.trim().toLowerCase();
        if (!$.model.box || !$.model.repoOwner || !meta || $.model.shareBusy || $.model.visibilitySaving) {return $;}
        if (!email || !email.includes("@") || !email.includes(".")) {
          return $.set({ ...$.model, shareError: "Enter a valid email address." });
        }
        const cur = Array.isArray(meta.sharedWith) ? meta.sharedWith : [];
        if (cur.includes(email)) {
          return $.set({ ...$.model, shareEmailInput: "", shareError: null });
        }
        const nextList = [...cur, email];
        return $.set({ ...$.model, shareBusy: true, shareError: null }).run(
          UpdateBoxSharesCmd.make({ owner:$.model.repoOwner, box: $.model.box, sharedWith: nextList })
        );
      },
      ShareEmailRemoved: ({ email }) => {
        const meta = $.model.boxMeta as SavedBox | null;
        if (!$.model.box || !$.model.repoOwner || !meta || $.model.shareBusy || $.model.visibilitySaving) {return $;}
        const cur = Array.isArray(meta.sharedWith) ? meta.sharedWith : [];
        const nextList = cur.filter((e) => e !== email);
        return $.set({ ...$.model, shareBusy: true, shareError: null }).run(
          UpdateBoxSharesCmd.make({ owner:$.model.repoOwner, box: $.model.box, sharedWith: nextList })
        );
      },
      BoxSharesUpdated: ({ payload }) => {
        const p = payload as {ok?:boolean;box?:SavedBox;target:string;owner:string;error?:string};
        if (p.target!==$.model.box || p.owner!==$.model.repoOwner) {return $;}
        if (!p?.ok || !p.box) {
          return $.set({
            ...$.model,
            shareBusy: false,
            shareError: String(p?.error || "Failed to update collaborators"),
          });
        }
        const updated = p.box;
        const nextBoxes = upsertBoxInList($.model.boxes as ReadonlyArray<SavedBox>,updated);
        return $.set({
          ...$.model,
          shareBusy: false,
          shareEmailInput: "",
          shareError: null,
          boxMeta: updated,
          boxes: nextBoxes,
        });
      },
      SynthPresetSelected: ({ preset, expr }) => {
        const st = $.model.synth as SynthLabState;
        return $.set({ ...$.model, synth: { ...st, preset, expr, error: null } });
      },
      SynthExprChanged: ({ value }) => {
        const st = $.model.synth as SynthLabState;
        return $.set({ ...$.model, synth: { ...st, expr: value, error: null } });
      },
      SynthRunClicked: () => {
        const st = $.model.synth as SynthLabState;
        return $.set({ ...$.model, synth: { ...st, running: true, error: null } }).run(
          RunSynthCmd.make({ preset: st.preset, expr: st.expr })
        );
      },
      SynthRunDone: ({ payload }) => {
        const st = $.model.synth as SynthLabState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({ ...$.model, synth: { ...st, running: false, error: String(p?.error || "Compile failed") } });
        }
        return $.set({
          ...$.model,
          synth: {
            ...st,
            running: false,
            error: null,
            wallMs: Number(p.wallMs || 0),
            binaryBytes: Number(p.binaryBytes || 0),
            wavBytes: Number(p.wavBytes || 0),
            sampleRate: Number(p.sampleRate || 22_050),
            durationSec: Number(p.durationSec || 3),
            peaks: Array.isArray(p.peaks) ? (p.peaks as Array<number>) : [],
            wavBase64: String(p.wavBase64 || ""),
            source: String(p.source || ""),
          },
        });
      },
      KpatchRunClicked: () => {
        const st = $.model.kpatch as KpatchLabState;
        return $.set({ ...$.model, kpatch: { ...st, running: true, error: null } }).run(RunKpatchCmd.make());
      },
      KpatchRunDone: ({ payload }) => {
        const st = $.model.kpatch as KpatchLabState;
        const p = payload as Record<string, unknown>;
        if (p?.error && !p?.before) {
          return $.set({ ...$.model, kpatch: { ...st, running: false, error: String(p.error) } });
        }
        return $.set({
          ...$.model,
          kpatch: { ...st, running: false, error: null, result: p as KpatchLabState["result"] },
        });
      },
      SaveTreeRunClicked: () => {
        const st = $.model.savetree as SaveTreeLabState;
        return $.set({ ...$.model, savetree: { ...st, running: true, error: null } }).run(RunSaveTreeCmd.make());
      },
      SaveTreeRunDone: ({ payload }) => {
        const st = $.model.savetree as SaveTreeLabState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok && !p?.root) {
          return $.set({ ...$.model, savetree: { ...st, running: false, error: String(p?.error || "Fork failed") } });
        }
        return $.set({
          ...$.model,
          savetree: {
            running: false,
            error: null,
            wallMs: Number(p.wallMs || 0),
            root: (p.root as SaveTreeLabState["root"]) || null,
            branches: Array.isArray(p.branches) ? (p.branches as SaveTreeLabState["branches"]) : [],
          },
        });
      },
      BrowserFsUrlChanged: ({ value }) => {
        const st = $.model.browserfs as BrowserFsLabState;
        return $.set({ ...$.model, browserfs: { ...st, url: value, error: null } });
      },
      BrowserFsRunClicked: ({ url }) => {
        const st = $.model.browserfs as BrowserFsLabState;
        const target = url || st.url;
        return $.set({ ...$.model, browserfs: { ...st, url: target, running: true, error: null } }).run(
          RunBrowserFsCmd.make({ url: target })
        );
      },
      BrowserFsRunDone: ({ payload }) => {
        const st = $.model.browserfs as BrowserFsLabState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({
            ...$.model,
            browserfs: { ...st, running: false, error: String(p?.error || "Fetch failed") },
          });
        }
        return $.set({
          ...$.model,
          browserfs: { ...st, running: false, error: null, result: p as BrowserFsLabState["result"] },
        });
      },
      OscFaultSelected: ({ fault }) => {
        const st = $.model.oscilloscope as OscilloscopeLabState;
        return $.set({ ...$.model, oscilloscope: { ...st, fault, running: true, error: null } }).run(
          RunOscilloscopeCmd.make({ fault })
        );
      },
      OscRunDone: ({ payload }) => {
        const st = $.model.oscilloscope as OscilloscopeLabState;
        const p = payload as Record<string, unknown>;
        const faultObj = (p?.fault || {}) as { label?: string };
        return $.set({
          ...$.model,
          oscilloscope: {
            ...st,
            running: false,
            error: p?.ok ? null : String(p?.error || "Oscilloscope error"),
            compileMs: typeof p?.compileMs === "number" ? p.compileMs : st.compileMs,
            label: faultObj.label || st.label,
            epoch: p?.ok ? st.epoch + 1 : st.epoch,
          },
        });
      },
      CamFilterClicked: ({ filter, frame }) => {
        const st = $.model.cam as CamLabState;
        return $.set({ ...$.model, cam: { ...st, filter, frame, running: true, error: null } }).run(
          RunCamCmd.make({ filter, frame })
        );
      },
      CamRunDone: ({ payload }) => {
        const st = $.model.cam as CamLabState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({ ...$.model, cam: { ...st, running: false, error: String(p?.error || "Vision shader failed") } });
        }
        return $.set({
          ...$.model,
          cam: {
            ...st,
            running: false,
            error: null,
            wallMs: Number(p.wallMs || 0),
            ascii: String(p.ascii || ""),
          },
        });
      },
      ProofMintClicked: ({ preset }) => {
        const st = $.model.proof as ProofLabState;
        return $.set({
          ...$.model,
          proof: { ...st, preset, running: true, error: null, verifyResult: null },
        }).run(RunProofMintCmd.make({ preset }));
      },
      ProofMintDone: ({ payload }) => {
        const st = $.model.proof as ProofLabState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok || !p.bundle) {
          return $.set({ ...$.model, proof: { ...st, running: false, error: String(p?.error || "Proof failed") } });
        }
        return $.set({
          ...$.model,
          proof: { ...st, running: false, error: null, bundle: p.bundle as ProofBundleView },
        });
      },
      ProofVerifyClicked: ({ hash }) => {
        const st = $.model.proof as ProofLabState;
        return $.set({ ...$.model, proof: { ...st, verifying: true, error: null } }).run(
          RunProofVerifyCmd.make({ hash })
        );
      },
      ProofVerifyDone: ({ payload }) => {
        const st = $.model.proof as ProofLabState;
        const p = payload as Record<string, unknown>;
        if (!p?.verdict) {
          return $.set({ ...$.model, proof: { ...st, verifying: false, error: String(p?.error || "Verify failed") } });
        }
        const rerun = (p.rerun || {}) as { box?: string; wallMs?: number };
        return $.set({
          ...$.model,
          proof: {
            ...st,
            verifying: false,
            error: null,
            verifyResult: {
              ok: Boolean(p.ok),
              verdict: String(p.verdict),
              signatureValid: Boolean(p.signatureValid),
              bitIdentical: Boolean(p.bitIdentical),
              rerunBox: String(rerun.box || ""),
              rerunWallMs: Number(rerun.wallMs || 0),
            },
          },
        });
      },
      TracesRunClicked: ({ mode }) => {
        const st = $.model.traces as TraceToolsState;
        return $.set({ ...$.model, traces: { ...st, mode, running: true, error: null } }).run(
          RunTracesShowcaseCmd.make({ mode })
        );
      },
      TracesRunDone: ({ payload }) => {
        const st = $.model.traces as TraceToolsState;
        const p = payload as Record<string, unknown>;
        if (!p?.ok) {
          return $.set({ ...$.model, traces: { ...st, running: false, error: String(p?.error || "Trace run failed") } });
        }
        return $.set({
          ...$.model,
          traces: {
            ...st,
            running: false,
            error: null,
            wallMs: Number(p.wallMs || 0),
            sequenceCompiler: (p.sequenceCompiler as TraceToolsState["sequenceCompiler"]) ?? st.sequenceCompiler,
            loopBreaker: (p.loopBreaker as TraceToolsState["loopBreaker"]) ?? st.loopBreaker,
            skillGradients: (p.skillGradients as TraceToolsState["skillGradients"]) ?? st.skillGradients,
            report: (p.report as TraceToolsState["report"]) ?? st.report,
          },
        });
      },
      V8PresetSelected: ({ preset, code }) => {
        const st = $.model.v8sidecar as V8SidecarState;
        return $.set({ ...$.model, v8sidecar: { ...st, preset, code, error: null } });
      },
      V8CodeChanged: ({ value }) => {
        const st = $.model.v8sidecar as V8SidecarState;
        return $.set({ ...$.model, v8sidecar: { ...st, code: value, error: null } });
      },
      V8RunClicked: () => {
        const st = $.model.v8sidecar as V8SidecarState;
        return $.set({ ...$.model, v8sidecar: { ...st, running: true, error: null } }).run(
          RunV8SidecarCmd.make({ preset: st.preset, code: st.code })
        );
      },
      V8RunDone: ({ payload }) => {
        const st = $.model.v8sidecar as V8SidecarState;
        const p = payload as Record<string, unknown>;
        return $.set({
          ...$.model,
          v8sidecar: {
            ...st,
            running: false,
            error: p?.ok ? null : String(p?.error || (p?.v8 as { error?: string })?.error || "V8 eval failed"),
            wallMs: Number(p.wallMs || 0),
            speedupX: typeof p.speedupX === "number" ? p.speedupX : null,
            v8: (p.v8 as V8SidecarState["v8"]) || null,
            qjs: (p.qjs as V8SidecarState["qjs"]) || null,
          },
        });
      },
      NavigatedExplore: () => {
        const curHub = $.model.waveHub as WaveHubState;
        const needsFeed = curHub.community.items.length === 0 && !curHub.community.loading;
        const nextHub = needsFeed ? markWaveBusy(curHub, "community.load", "") : curHub;
        const next = $.set({ ...$.model, page: "explore", box: null, switcherOpen: false, waveHub: nextHub });
        const pushCmd = PushUrl.make({ page: "explore", docSlug: "install", box: null });
        return needsFeed
          ? next.run(pushCmd, RunWaveActionCmd.make({ action: "community.load", arg: "", waveHub: nextHub, activeBox: null }))
          : next.run(pushCmd);
      },
      SketchAction: ({ action, arg }) =>
        $.set({ ...$.model, sketch: getSketchMod() ? getSketchMod()!.reduceSketchState(($.model.sketch as SketchState | null) ?? getSketchMod()!.INITIAL_SKETCH_STATE, action, arg) : $.model.sketch }),
      NavigatedDemo: () => {
        const cur = $.model.demo as DemoPageState;
        const shouldRun = !cur.result && !cur.running;
        const nextDemo: DemoPageState = shouldRun ? { ...cur, running: true, error: null } : cur;
        const next = $.set({ ...$.model, page: "demo", box: null, switcherOpen: false, demo: nextDemo });
        const pushCmd = PushUrl.make({ page: "demo", docSlug: "install", box: null });
        return shouldRun
          ? next.run(pushCmd, RunDemoVerifiedCmd.make({ task: nextDemo.task, runMode: nextDemo.mode }))
          : next.run(pushCmd);
      },
      HomeFeedTabSelected: ({ tab }) => {
        const curHub = $.model.waveHub as WaveHubState;
        const needsFeed = (tab === "community" || tab === "starred") && curHub.community.items.length === 0 && !curHub.community.loading;
        const nextHub = needsFeed ? markWaveBusy(curHub, "community.load", "") : curHub;
        const next = $.set({ ...$.model, homeFeedTab: tab, waveHub: nextHub });
        return needsFeed
          ? next.run(RunWaveActionCmd.make({ action: "community.load", arg: "", waveHub: nextHub, activeBox: null }))
          : next;
      },
      HomeBoxFilterChanged: ({ query }) => $.set({ ...$.model, homeBoxFilter: query }),
      NavigatedProfile: ({ handle }) => {
        const hub = $.model.waveHub as WaveHubState;
        if ($.model.page==="profile" && $.model.box===handle && (hub.profile.loading || hub.profile.profile?.handle===handle)) {
          return $.set({...$.model,switcherOpen:false});
        }
        const nextHub = markWaveBusy({ ...hub, profile: { ...hub.profile, ...profileQuery("") } }, "profile.load", handle);
        return $.set({ ...$.model, page: "profile", box: handle, switcherOpen: false, waveHub: nextHub }).run(
          PushUrl.make({ page: "profile", docSlug: "install", box: handle }),
          RunWaveActionCmd.make({ action: "profile.load", arg: handle, waveHub: nextHub, activeBox: null })
        );
      },
      NavigatedAccount: () => {
        const authUser = ($.model.auth as AuthState).user;
        const handle =
          authUser?.handle ||
          authUser?.email?.split("@")[0].toLowerCase().replaceAll(/[^a-z0-9-]+/g, "-") ||
          "";
        if (handle) {
          const nextHub = markWaveBusy($.model.waveHub as WaveHubState, "profile.load", handle);
          return $.set({ ...$.model, page: "account", box: null, switcherOpen: false, waveHub: nextHub }).run(
            PushUrl.make({ page: "account", docSlug: "install", box: null }),
            RunWaveActionCmd.make({ action: "profile.load", arg: handle, waveHub: nextHub, activeBox: null })
          );
        }
        return $.set({ ...$.model, page: "account", box: null, switcherOpen: false }).run(
          PushUrl.make({ page: "account", docSlug: "install", box: null })
        );
      },
      NavigatedRepo: ({ box, owner }) => {
        const found = savedRepo($.model.boxes as ReadonlyArray<SavedBox>,box,owner);
        const resolvedOwner = explicitOwner(owner) || explicitOwner(found?.ownerHandle);
        if (!resolvedOwner) {return $;}
        const nextHub = markWaveBusy({...($.model.waveHub as WaveHubState),repo:INITIAL_WAVE_HUB_STATE.repo}, "repo.load", box);
        return $.set({
          ...$.model,
          page: "repo",
          box,
          boxMeta: found,
          branchParent: "",
          repoOwner: resolvedOwner,
          visibilitySaving:false, shareBusy:false, shareError:null, shareEmailInput:"",
          shell: resetSporeShellForBox(box),
          switcherOpen: false,
          waveHub: nextHub,
        }).run(
          PushUrl.make({ page: "repo", docSlug: "install", box, owner: resolvedOwner }),
          LoadBoxMetaCmd.make({ box, owner: resolvedOwner }),
          RunWaveActionCmd.make({ owner: resolvedOwner, action: "repo.load", arg: box, waveHub: nextHub, activeBox: box })
        );
      },
            SporeLiveEventReceived: ({ box, owner, eventType, path }) => {
        const curShell = $.model.shell as SporeShellState;
        const curHub = $.model.waveHub as WaveHubState;
        const isMutation =
          eventType === "files_changed" ||
          eventType === "git_pushed" ||
          eventType === "branch_changed" ||
          eventType === "repo_updated" ||
          eventType === "step_changed" ||
          eventType === "snapshot_changed";
        if (box === "__global__") {
          if (isMutation && ($.model.page === "home" || $.model.page === "explore")) {
            invalidateDedupedGet("/api/");
            return $.run(
              RunWaveActionCmd.make({ action: "community.load", arg: "", waveHub: curHub, activeBox: null })
            );
          }
          return $;
        }
        if (box === "__owner__") {
          if (isMutation && $.model.page === "profile") {
            const handle = owner || curHub.profile.handle || $.model.repoOwner;
            if (handle) {
              invalidateDedupedGet("/api/");
              return $.run(
                RunWaveActionCmd.make({ owner: handle, action: "profile.load", arg: handle, waveHub: curHub, activeBox: null })
              );
            }
          }
          return $;
        }
        if (box !== $.model.box || owner !== $.model.repoOwner) {return $;}
        if (eventType === "connected") {
          return $.set({ ...$.model, shell: reduceSporeShellState(curShell, "ws-connected") });
        }
        if (eventType === "disconnected") {
          return $.set({ ...$.model, shell: reduceSporeShellState(curShell, "ws-disconnected") });
        }
        if (isMutation) {
          invalidateDedupedGet("/api/");
          const bumped = reduceSporeShellState(curShell, "display-bump");
          if (eventType === "files_changed" && curHub.repo.saving && path.replace(/^\/+/, "") === curHub.repo.selectedPath) {
            return $.set({ ...$.model, shell: bumped });
          }
          const cmds = [
            RunWaveActionCmd.make({ owner: $.model.repoOwner, action: "repo.load", arg: box, waveHub: curHub, activeBox: box }),
            LoadBoxMetaCmd.make({ box, owner: $.model.repoOwner }),
          ];
          if (curHub.repo.selectedPath && !curHub.repo.editing) {
            cmds.push(
              RunWaveActionCmd.make({
                owner: $.model.repoOwner,
                action: "repo.open",
                arg: curHub.repo.selectedPath,
                waveHub: curHub,
                activeBox: box,
              })
            );
          }
          return $.set({ ...$.model, shell: bumped }).run(...cmds);
        }
        return $;
      },
      ShellActionTriggered: ({ action, arg }) => {
        const curHub = $.model.waveHub as WaveHubState;
        const curShell = $.model.shell as SporeShellState;
        const activeBox =
          $.model.page === "labs" && $.model.activeLab
            ? resolveLabBoxName($.model.activeLab)
            : $.model.box || curHub.repo.box || "";
        const fallbackFile =
          curHub.repo.selectedPath ||
          curHub.repo.files.find((f) => f.path.toLowerCase() === "readme.md")?.path ||
          curHub.repo.files[0]?.path ||
          "README.md";
        if (action === "accept-draft") {
          const key=workspaceDraftKey($.model.auth as AuthState,$.model.repoOwner,activeBox,curHub.repo.selectedPath);
          const repo=persistWorkspaceDraft(key,{...curHub.repo,draftConflict:false});
          return $.set({...$.model,waveHub:{...curHub,repo}});
        }
        const nextShell = reduceSporeShellState(curShell, action, arg, fallbackFile);
        if (action === "open-new-file") {
          const cleanDir = String(arg || "").replace(/^\/+|\/+$/g, "");
          const nextRepo = {
            ...curHub.repo,
            newFilePath: cleanDir ? `${cleanDir}/` : "",
            error: null,
          };
          return $.set({ ...$.model, shell: nextShell, waveHub: { ...curHub, repo: nextRepo } });
        }
        const wantsFile =
          (action === "select-file" || action === "stage-file" || action === "stage-split") &&
          (nextShell.stage.kind === "file" || nextShell.stage.kind === "split")
            ? nextShell.stage.path
            : null;
        const cleanWants = wantsFile ? wantsFile.replace(/^\/+/, "") : null;
        if ($.model.page === "repo" && activeBox) {
          if ($.model.repoOwner && typeof window !== "undefined" && (action === "workspace" || action === "toggle-terminal" || action === "toggle-settings" || (action === "close-overlay" && location.pathname.endsWith("/settings")))) {
            const view = action === "workspace" ? arg : nextShell.terminal.open ? "terminal" : nextShell.overlay.kind === "modal" ? "settings" : nextShell.stage.kind === "display" ? "preview" : nextShell.stage.kind === "branches" ? "branches" : "files";
            const href = $.model.branchParent && ["files","preview","terminal"].includes(view)
              ? branchPath($.model.repoOwner, $.model.branchParent, activeBox, view)
              : workspacePath($.model.repoOwner, activeBox, view as Parameters<typeof workspacePath>[2]);
            if (location.pathname !== href) {history.pushState({}, "", href);}
          } else if (!$.model.branchParent && !(typeof window !== "undefined" && location.pathname.endsWith("/files"))) {
            // Workspace selections are not immutable Git blobs. Keep the workspace address.
            if (cleanWants || action === "stage-files" || action === "close-file") {
              syncRepoFileUrl($.model.repoOwner, activeBox, cleanWants);
            }
          }
        }
        const cleanSelected = (curHub.repo.selectedPath || "").replace(/^\/+/, "");
        if (cleanWants && activeBox && (cleanSelected !== cleanWants || curHub.repo.fileContent === null)) {
          const busyHub = markWaveBusy(curHub, "repo.open", cleanWants);
          return $.set({ ...$.model, shell: nextShell, waveHub: busyHub }).run(
            RunWaveActionCmd.make({ owner: $.model.repoOwner, action: "repo.open", arg: cleanWants, waveHub: busyHub, activeBox })
          );
        }
        if(cleanWants && $.model.page==="repo") {
          const key=workspaceDraftKey($.model.auth as AuthState,$.model.repoOwner,activeBox,cleanWants);
          const repo=restoreWorkspaceDraft(key,curHub.repo);
          return $.set({...$.model,shell:nextShell,waveHub:{...curHub,repo}});
        }
        if ($.model.page === "repo" && nextShell.stage.kind === "display" && !$.model.branchParent) {
          const previewLab = (getDropletMod()?.resolveInteractiveRepoLab ? getDropletMod()!.resolveInteractiveRepoLab($.model.repoOwner, activeBox) : null);
          if (previewLab && ["kernel3d", "universes", "splat", "world3d", "swarm3d"].includes(previewLab) && !curHub.three.results[previewLab]) {
            const busyHub = markWaveBusy(curHub, "three.run", previewLab);
            return $.set({ ...$.model, shell: nextShell, waveHub: busyHub }).run(
              RunWaveActionCmd.make({ action: "three.run", arg: previewLab, waveHub: busyHub, activeBox })
            );
          }
          if (previewLab && ["circuit", "policy-circuit", "divergence"].includes(previewLab) && !curHub.marionette.results[previewLab]) {
            const busyHub = markWaveBusy(curHub, "marionette.run", previewLab);
            return $.set({ ...$.model, shell: nextShell, waveHub: busyHub }).run(
              RunWaveActionCmd.make({ action: "marionette.run", arg: previewLab, waveHub: busyHub, activeBox })
            );
          }
          if (previewLab === "skin" && !(($.model.skin as SkinState).html)) {
            return $.set({ ...$.model, shell: nextShell }).run(
              RunSkinActionCmd.make({ box: ($.model.skin as SkinState).box, action: "render" })
            );
          }
        }
        return $.set({ ...$.model, shell: nextShell });
      },
      ShellCopyClicked: ({ key, text }) => {
        try {
          void navigator.clipboard?.writeText(text);
        } catch {}
        return $.set({
          ...$.model,
          shell: reduceSporeShellState($.model.shell as SporeShellState, "copied", key),
        });
      },
      NavigatedCell: () => {
        const nextHub = markWaveBusy($.model.waveHub as WaveHubState, "cell.load", "");
        return $.set({ ...$.model, page: "cell", box: null, switcherOpen: false, waveHub: nextHub }).run(
          PushUrl.make({ page: "cell", docSlug: "install", box: null }),
          RunWaveActionCmd.make({ action: "cell.load", arg: "", waveHub: nextHub, activeBox: null })
        );
      },
      NavigatedOffline: () =>
        $.set({ ...$.model, page: "offline", box: null, switcherOpen: false }).run(
          PushUrl.make({ page: "offline", docSlug: "install", box: null })
        ),
      NavigatedAdmin: () => {
        const cur = $.model.admin as AdminState;
        return $.set({ ...$.model, page: "admin", box: null, switcherOpen: false, admin: { ...cur, loading: true, error: null } }).run(
          PushUrl.make({ page: "admin", docSlug: "install", box: null }),
          LoadAdminOverviewCmd.make({})
        );
      },
      AdminRefreshClicked: () => {
        const cur = $.model.admin as AdminState;
        return $.set({ ...$.model, admin: { ...cur, loading: true, error: null } }).run(LoadAdminOverviewCmd.make({}));
      },
      AdminLoaded: ({ status, payload, error }) => {
        const cur = $.model.admin as AdminState;
        return $.set({
          ...$.model,
          admin: {
            ...cur,
            loading: false,
            status,
            error,
            data: (payload as AdminOverviewData | null) || cur.data,
          },
        });
      },
      AdminTabSelected: ({ tab }) => {
        const cur = $.model.admin as AdminState;
        return $.set({ ...$.model, admin: { ...cur, tab } });
      },
      AdminBoxFilterSelected: ({ filter }) => {
        const cur = $.model.admin as AdminState;
        return $.set({ ...$.model, admin: { ...cur, boxFilter: filter } });
      },
      AdminBoxQueryChanged: ({ query }) => {
        const cur = $.model.admin as AdminState;
        return $.set({ ...$.model, admin: { ...cur, boxQuery: query } });
      },
      AdminCopied: ({ key, text }) => {
        const cur = $.model.admin as AdminState;
        return $.set({ ...$.model, admin: { ...cur, copiedKey: key } }).run(CopyTextCmd.make({ text }));
      },
      DemoModeChanged: ({ mode }) => {
        const cur = $.model.demo as DemoPageState;
        const isDefault = cur.task.trim() === "" || cur.task === DEMO_DEFAULT_TASKS.normal || cur.task === DEMO_DEFAULT_TASKS.redteam;
        const nextTask = isDefault ? DEMO_DEFAULT_TASKS[mode] : cur.task;
        if (typeof history !== "undefined" && typeof location !== "undefined") {
          const url = new URL(location.href);
          if (mode === "redteam") {
            url.searchParams.set("mode", "redteam");
          } else {
            url.searchParams.delete("mode");
          }
          history.replaceState(null, "", url.pathname + url.search);
        }
        const nextDemo: DemoPageState = { ...cur, mode, task: nextTask, running: true, error: null, copiedKey: null };
        return $.set({ ...$.model, demo: nextDemo }).run(RunDemoVerifiedCmd.make({ task: nextTask, runMode: mode }));
      },
      DemoTaskChanged: ({ task }) => {
        const cur = $.model.demo as DemoPageState;
        return $.set({ ...$.model, demo: { ...cur, task } });
      },
      DemoRunClicked: () => {
        const cur = $.model.demo as DemoPageState;
        const task = cur.task.trim() || DEMO_DEFAULT_TASKS[cur.mode];
        return $.set({ ...$.model, demo: { ...cur, task, running: true, error: null, copiedKey: null } }).run(
          RunDemoVerifiedCmd.make({ task, runMode: cur.mode })
        );
      },
      DemoRunDone: ({ payload, error }) => {
        const cur = $.model.demo as DemoPageState;
        return $.set({
          ...$.model,
          demo: {
            ...cur,
            running: false,
            error,
            result: error ? cur.result : ((payload as VerifiedRunResult | null) || cur.result),
          },
        });
      },
      DemoSnippetLangChanged: ({ lang }) => {
        const cur = $.model.demo as DemoPageState;
        return $.set({ ...$.model, demo: { ...cur, snippetLang: lang, copiedKey: null } });
      },
      DemoCopied: ({ key, text }) => {
        const cur = $.model.demo as DemoPageState;
        return $.set({ ...$.model, demo: { ...cur, copiedKey: key } }).run(CopyTextCmd.make({ text }));
      },
      WaveFieldChanged: ({ field, value }) => {
        let nextHub = applyWaveFieldChange($.model.waveHub as WaveHubState, field, value);
        if(field==="repo.draft" && $.model.page==="repo") {
          const key=workspaceDraftKey($.model.auth as AuthState,$.model.repoOwner,$.model.box,nextHub.repo.selectedPath);
          if(nextHub.repo.draftConflict && value!==nextHub.repo.fileContent) {return $;}
          const repo=persistWorkspaceDraft(key,{...nextHub.repo,error:null});
          nextHub={...nextHub,repo:{...repo,draftConflict:!!repo.draftConflict && repo.draftContent!==repo.fileContent}};
        }
        if ($.model.page === "profile" && $.model.box && typeof window !== "undefined" &&
            ["profile.tab", "profile.query", "profile.visFilter", "profile.sort"].includes(field)) {
          const path = profilePath($.model.box, nextHub.profile);
          if (path !== location.pathname + location.search) {
            const method = field === "profile.query" ? "replaceState" : "pushState";
            history[method]({ page: "profile", box: $.model.box }, "", path);
            document.title = profileTitle($.model.box, nextHub.profile.tab);
          }
        }
        if (field === "community.sort") {
          const busyHub = markWaveBusy(nextHub, "community.load", "");
          return $.set({ ...$.model, waveHub: busyHub }).run(
            RunWaveActionCmd.make({ action: "community.load", arg: "", waveHub: busyHub, activeBox: $.model.box })
          );
        }
        if (field === "repo.draft" && ($.model.shell as SporeShellState).codeMenuOpen) {
          return $.set({
            ...$.model,
            waveHub: nextHub,
            shell: reduceSporeShellState($.model.shell as SporeShellState, "close-code-menu"),
          });
        }
        return $.set({ ...$.model, waveHub: nextHub });
      },
      WaveActionTriggered: ({ action, arg }) => {
        if(action==="repo.save") {
          const repo=($.model.waveHub as WaveHubState).repo;
          if(repo.saving || repo.fileLoading || repo.fileContent===null || repo.draftConflict) {return $;}
        }
        const nextHub = markWaveBusy($.model.waveHub as WaveHubState, action, arg);
        return $.set({ ...$.model, waveHub: nextHub }).run(
          RunWaveActionCmd.make({ owner: $.model.repoOwner, action, arg, waveHub: nextHub, activeBox: $.model.box })
        );
      },
      WaveActionDone: ({ action, arg, payload, owner, activeBox }) => {
        if (action==="community.fork" && (owner!==$.model.repoOwner || activeBox!==$.model.box || $.model.page!=="repo")) {return $;}
        if (action.startsWith("repo.") && owner && (owner !== $.model.repoOwner || activeBox !== $.model.box)) {return $;}
        const p = (payload || {}) as Record<string, unknown>;
        const hub=$.model.waveHub as WaveHubState;
        if (action==="profile.load" && (hub.profile.handle!==arg || ($.model.page==="profile" && $.model.box!==arg))) {return $;}
        if (action.startsWith("profile.") && action!=="profile.load" && activeBox && hub.profile.handle!==activeBox) {return $;}
        if(action==="repo.open" && hub.repo.selectedPath!==arg) {return $;}
        if(action==="repo.save" && p.path && p.path!==hub.repo.selectedPath) {
          return $.set({...$.model,waveHub:{...hub,repo:{...hub.repo,saving:false}}});
        }
        let nextHub = applyWaveActionResult(hub, action, arg, p);
        if($.model.page==="repo" && p.ok && (action==="repo.open" || action==="repo.save")) {
          const key=workspaceDraftKey($.model.auth as AuthState,$.model.repoOwner,$.model.box,nextHub.repo.selectedPath);
          nextHub={...nextHub,repo:action==="repo.open" ? restoreWorkspaceDraft(key,nextHub.repo) : persistWorkspaceDraft(key,nextHub.repo)};
        }
        if (action === "account.deleteConfirm" && (p.ok || p.verifiedClean)) {
          const auth = $.model.auth as AuthState;
          return $.set({
            ...$.model,
            auth: { ...auth, authenticated: false, authMode: "anonymous", user: null },
            boxes: [],
            waveHub: nextHub,
          });
        }
        if (action === "profile.save" && p.ok && p.profile && typeof p.profile === "object") {
          const savedHandle = String((p.profile as Record<string, unknown>).handle || "");
          const auth = $.model.auth as AuthState;
          const nextAuth =
            savedHandle && auth.user && savedHandle !== "spore"
              ? { ...auth, user: { ...auth.user, handle: savedHandle } }
              : auth;
          const boxes=afterRename($.model.boxes as ReadonlyArray<SavedBox>,hub.profile.handle,savedHandle);
          if (savedHandle && $.model.page === "profile" && savedHandle !== $.model.box) {
            return $.set({ ...$.model, auth: nextAuth, boxes, box: savedHandle, waveHub: nextHub }).run(
              PushUrl.make({ page: "profile", docSlug: "install", box: savedHandle, renamedFrom:hub.profile.handle })
            );
          }
          return $.set({ ...$.model, auth: nextAuth, boxes, waveHub: nextHub });
        }
        if (action === "repo.create" && p.ok && typeof p.path === "string" && p.path) {
          const curShell = $.model.shell as SporeShellState;
          const nextShell = reduceSporeShellState(curShell, "select-file", p.path, p.path);
          return $.set({ ...$.model, shell: nextShell, waveHub: nextHub });
        }
        if ((action === "repo.rename" || action === "repo.duplicate") && p.ok && typeof p.path === "string" && p.path) {
          const curShell = $.model.shell as SporeShellState;
          const nextShell = reduceSporeShellState(curShell, "select-file", p.path, p.path);
          return $.set({ ...$.model, shell: nextShell, waveHub: nextHub });
        }
        if (action === "repo.delete" && p.ok) {
          const curShell = $.model.shell as SporeShellState;
          const deletedPath = String(p.deletedPath || arg || "").replace(/^\/+/, "");
          const openPath = curShell.stage.kind === "file" || curShell.stage.kind === "split" ? curShell.stage.path.replace(/^\/+/, "") : "";
          const closedOverlay = reduceSporeShellState(curShell, "close-overlay");
          const nextShell = openPath === deletedPath ? reduceSporeShellState(closedOverlay, "stage-files", "") : closedOverlay;
          return $.set({ ...$.model, shell: nextShell, waveHub: nextHub });
        }
        if (action === "community.fork" && p.ok && typeof p.target === "string") {
          const authUser = ($.model.auth as AuthState).user;
          const resolvedOwner = explicitOwner(p.ownerHandle);
          if (!resolvedOwner) {return $.set({...$.model,waveHub:nextHub}).run(LoadAuthAndBoxesCmd.make({}));}
          const nextRepoHub = markWaveBusy(nextHub, "repo.load", p.target);
          const nextState = $.set({
            ...$.model,
            waveHub: nextRepoHub,
            page: "repo",
            box: p.target,
            branchParent: "",
            repoOwner: resolvedOwner,
            visibilitySaving:false, shareBusy:false, shareError:null, shareEmailInput:"",
            boxMeta:null,
            shell: resetSporeShellForBox(p.target, $.model.shell as SporeShellState),
            sessionEpoch: $.model.sessionEpoch + 1,
          });
          return authUser
            ? nextState.run(
                PushUrl.make({ page: "repo", docSlug: "install", box: p.target, owner: resolvedOwner }),
                RunWaveActionCmd.make({ owner: resolvedOwner, action: "repo.load", arg: p.target, waveHub: nextRepoHub, activeBox: p.target }),
                LoadBoxMetaCmd.make({ box: p.target, owner: resolvedOwner }),
                LoadAuthAndBoxesCmd.make({})
              )
            : nextState.run(
                PushUrl.make({ page: "repo", docSlug: "install", box: p.target, owner: resolvedOwner }),
                RunWaveActionCmd.make({ owner: resolvedOwner, action: "repo.load", arg: p.target, waveHub: nextRepoHub, activeBox: p.target })
              );
        }
        return $.set({ ...$.model, waveHub: nextHub });
      },
    }),
  view: (h, model) => {
    const typed = model as AppModel;
    const sectionData = typed.repoSection as RepoSectionBootData | null;
    if (sectionData && typed.page === "repo") {
      const repoModSec = getRepoMod(); if (!repoModSec) { void preloadLazyViewForPage("repo"); return h.div.class("p-8 text-sm text-[var(--sp-text-muted)]").children("Loading…"); }
      return repoModSec.renderRepoSectionView(h, sectionData, AppMessage.WaveFieldChanged({ field: "noop", value: "" }));
    }
    const snapshot = typed.gitPage as ServerBootPayload["gitPage"];
    if (snapshot && typed.page === "repo") {
      const { owner, name, ref, filePath, view } = snapshot.route;
      return h.main.class("max-w-6xl mx-auto p-5 min-w-0").children(
        h.nav.class("flex flex-wrap gap-4 text-sm mb-5").children(
          h.a.attr("href", `/${owner}/${name}`).children(`${owner}/${name}`),
          h.span.children(`${view === "edit" ? "Edit" : view === "blame" ? "Blame" : "Read only"} · ${ref}`),
          h.a.attr("href", snapshot.permanent).children(`Permalink · ${snapshot.oid.slice(0, 8)}`),
          ...(snapshot.blobUrl ? [h.a.attr("href", snapshot.blobUrl).children("Blob")] : []),
          ...(snapshot.editUrl ? [h.a.attr("href", snapshot.editUrl).children("Edit")] : []),
          ...(snapshot.blameUrl ? [h.a.attr("href", snapshot.blameUrl).children("Blame")] : []),
          ...(snapshot.download ? [h.a.attr("href", snapshot.download).children("Download")] : [])
        ),
        h.h1.class("text-lg font-mono break-all mb-3").children(filePath || "/"),
        ...(filePath ? [h.a.attr("href", snapshot.parent).children("↑ Parent directory")] : []),
        snapshot.entries
          ? h.ul.class("mt-4 font-mono").children(...snapshot.entries.map((entry) =>
            h.li.key(entry.name).children(h.a.class("block py-2 break-all").attr("href", entry.href)
              .children(entry.name + (entry.view === "tree" ? "/" : "")))))
          : snapshot.content === null
            ? h.p.children(`Binary or large file · ${snapshot.size} bytes. Use Download for the original.`)
            : view === "blame" && snapshot.blame
              ? h.table.class("mt-4 w-full font-mono text-xs border-collapse").children(
                  h.tbody.children(...snapshot.blame.map((row) =>
                    h.tr.key(String(row.line)).id(`L${row.line}`).class("border-b border-[var(--sp-hairline)]").children(
                      h.td.class("py-1 pr-3 text-[var(--sp-text-muted)] whitespace-nowrap").children(
                        h.a.attr("href", `/${owner}/${name}/commit/${row.sha}`).children(row.sha.slice(0, 7))
                      ),
                      h.td.class("py-1 pr-3 text-[var(--sp-text-muted)] text-right select-none").children(h.a.attr("href",`#L${row.line}`).attr("aria-label",`Line ${row.line}`).children(String(row.line))),
                      h.td.class("py-1 whitespace-pre-wrap break-all").children(row.text)
                    )
                  ))
                )
              : view === "edit"
                ? h.div.class("mt-4 flex flex-col gap-3").children(
                    h.textarea
                      .id("git-edit-draft")
                      .class("w-full min-h-[360px] p-3 font-mono text-sm border border-[var(--sp-hairline)] rounded bg-[var(--sp-recessed)]")
                      .attr("aria-label", `Edit ${filePath}`)
                      .prop("value", snapshot.content),
                    h.p.id("draft-status").attr("role","status").children(`Saving replaces ${owner}/${name}'s workspace file, not the Git revision.`),
                    h.div.class("flex gap-2").children(
                      h.button.id("save-draft").attr("type", "button").class("sp-btn sp-btn-primary sp-btn-sm").children("Save to workspace"),
                      h.button.id("discard-draft").attr("type", "button").class("sp-btn sp-btn-secondary sp-btn-sm").children("Discard draft")
                    )
                  )
                : h.pre.class("mt-4 p-4 overflow-auto text-sm").children(snapshot.content)
      );
    }
    const sharedNav = {
      loginReturn: typed.loginReturn,
      auth: typed.auth,
      boxes: typed.boxes,
      switcherOpen: typed.switcherOpen,
      switcherQuery: typed.switcherQuery,
      onHome: () => AppMessage.NavigatedHome(),
      onToggleSwitcher: () => AppMessage.ToggledSwitcher(),
      onCloseSwitcher: () => AppMessage.ClosedSwitcher(),
      onSwitcherQuery: (query: string) => AppMessage.SwitcherQueryChanged({ query }),
      onSelectBox: (name: string, owner?: string | null) => AppMessage.SwitchedBox({ name, owner }),
      onNewBox: () => AppMessage.NavigatedNew(),
      onLogout: () => AppMessage.LogoutClicked(),
      onLabs: () => AppMessage.NavigatedLabs(),
      onDocs: () => AppMessage.NavigatedDoc({ slug: "install" }),
      onDemo: () => AppMessage.NavigatedDemo(),
      onExplore: () => AppMessage.NavigatedExplore(),
      onCell: () => AppMessage.NavigatedCell(),
      onProfile: (handle: string) => AppMessage.NavigatedProfile({ handle }),
      onAccount: () => AppMessage.NavigatedAccount(),
      onToggleTheme: () => AppMessage.ToggledTheme(),
    };

    const repoActions: RepoActions<AppMessage> = {
      onBackExplore: () => AppMessage.NavigatedExplore(),
      onOpenProfile: (handle: string) => AppMessage.NavigatedProfile({ handle }),
      onOpenTerminal: (boxName) => AppMessage.SwitchedBox({ name: boxName }),
      onForkBox: (boxName, targetName) =>
        AppMessage.WaveActionTriggered({
          action: "community.fork",
          arg: targetName ? `${boxName}\0${targetName}` : boxName,
        }),
      onRefresh: (boxName) => AppMessage.WaveActionTriggered({ action: "repo.load", arg: boxName }),
      onSelectTab: (tab) => AppMessage.WaveFieldChanged({ field: "repo.tab", value: tab }),
      onSelectFile: (path) => AppMessage.WaveActionTriggered({ action: "repo.open", arg: path }),
      onToggleEdit: () => AppMessage.WaveFieldChanged({ field: "repo.toggleEdit", value: "1" }),
      onDraftChange: (v) => AppMessage.WaveFieldChanged({ field: "repo.draft", value: v }),
      onSaveFile: () => AppMessage.WaveActionTriggered({ action: "repo.save", arg: "" }),
      onNewFilePath: (v) => AppMessage.WaveFieldChanged({ field: "repo.newFilePath", value: v }),
      onCreateFile: () => AppMessage.WaveActionTriggered({ action: "repo.create", arg: "" }),
      onRenameFile: (fromPath, toPath) =>
        AppMessage.WaveActionTriggered({ action: "repo.rename", arg: `${fromPath}\0${toPath}` }),
      onDuplicateFile: (path) => AppMessage.WaveActionTriggered({ action: "repo.duplicate", arg: path }),
      onDeleteFile: (path) => AppMessage.WaveActionTriggered({ action: "repo.delete", arg: path }),
      onRewindStep: (step) => AppMessage.WaveActionTriggered({ action: "repo.rewind", arg: String(step) }),
      onSealRepo: () => AppMessage.WaveActionTriggered({ action: "repo.seal", arg: "" }),
      onAskQuestionChange: (v) => AppMessage.WaveFieldChanged({ field: "repo.askQuestion", value: v }),
      onAskSubmit: () => AppMessage.WaveActionTriggered({ action: "repo.ask", arg: "" }),
      onCopyClone: (url) => {
        navigator.clipboard?.writeText(`git clone ${url}`).catch(() => {});
        return AppMessage.WaveFieldChanged({ field: "repo.copiedClone", value: "1" });
      },
    };

    const stageActions = {
      onForkRegret: () => AppMessage.RegretForkClicked(),
      onSettleRegret: (winnerId: string) => AppMessage.RegretSettleClicked({ winnerId }),
      onCrashUrlChange: (url: string) => AppMessage.CrashUrlChanged({ url }),
      onRunCrashTest: () => AppMessage.CrashRunClicked(),
      onToolShedField: (field: "name" | "source" | "sampleInput", value: string) =>
        AppMessage.ToolShedFieldChanged({ field, value }),
      onPublishToolShed: () => AppMessage.ToolShedPublishClicked(),
      onCallToolShedMcp: () => AppMessage.ToolShedCallClicked(),
    };

    const unhingedActions = {
      onFaultMode: (mode: "unsafe" | "delete" | "wal") => AppMessage.FaultModeChanged({ mode }),
      onRunFault: () => AppMessage.FaultRunClicked(),
      onValkeyJump: (seconds: number) => AppMessage.ValkeyJumpChanged({ seconds }),
      onRunValkey: () => AppMessage.ValkeyRunClicked(),
      onHeisenScript: (script: string) => AppMessage.HeisenScriptChanged({ script }),
      onRunHeisen: (replaySeed: number | null) => AppMessage.HeisenRunClicked({ replaySeed }),
      onSplitAction: (action: "init" | "partition" | "resolve" | "rewind") =>
        AppMessage.SplitActionClicked({ action }),
      onDetonatePayload: (payload: string) => AppMessage.DetonatePayloadChanged({ payload }),
      onRunDetonate: () => AppMessage.DetonateRunClicked(),
    };

    const wave2Actions = {
      onSwarmField: (side: "a" | "b", value: string) => AppMessage.SwarmFieldChanged({ side, value }),
      onRunSwarmFs: () => AppMessage.SwarmRunClicked(),
      onLlmPrompt: (prompt: string) => AppMessage.LlmPromptChanged({ prompt }),
      onRunLlmFs: () => AppMessage.LlmRunClicked(),
      onTccSource: (source: string) => AppMessage.TccSourceChanged({ source }),
      onRunTcc: () => AppMessage.TccRunClicked(),
      onCadicalPreset: (preset: "leaky" | "hardened") => AppMessage.CadicalPresetChanged({ preset }),
      onRunCadical: () => AppMessage.CadicalRunClicked(),
      onNatsMessage: (message: string) => AppMessage.NatsMessageChanged({ message }),
      onRunNats: () => AppMessage.NatsRunClicked(),
      onXrayCmd: (cmd: string) => AppMessage.XrayCmdChanged({ cmd }),
      onRunXray: () => AppMessage.XrayRunClicked(),
      onRedTeamSource: (source: string) => AppMessage.RedTeamSourceChanged({ source }),
      onRunRedTeam: () => AppMessage.RedTeamRunClicked(),
    };

    const renderTerminal = (hh: Html.H<AppMessage>) =>
      hh.div
        .key(`box-term-${typed.box || "empty"}-${typed.sessionEpoch}`)
        .id("cloudterm-host")
        .class("w-full h-full")
        .onMount(
          SporeTerminal({
            box: typed.box || "spore-01",
            epoch: typed.sessionEpoch,
            initialCmd: typed.pendingCmd,
          })
        );

    const labsViewProps: LabsViewProps<typeof AppMessage.Type> = {
      ...sharedNav,
      activeLab: typed.activeLab,
      labsQuery: typed.labsQuery,
      labsCategory: typed.labsCategory,
      labsSort: typed.labsSort,
      gui: typed.gui,
      guiActions: {
        renderCanvas: (h2) =>
          h2.div
            .key(`gui-canvas-${typed.gui.box}-${typed.gui.epoch}`)
            .class("w-full")
            .onMount(DisplayCanvasMount({ box: typed.gui.box, epoch: typed.gui.epoch })),
        onLaunch: (appId?: GuiAppId) => AppMessage.GuiLaunchClicked({ appId: appId ?? null }),
        onStop: () => AppMessage.GuiStopClicked(),
        onPromptChange: (value: string) => AppMessage.GuiPromptChanged({ value }),
        onEvolve: (prompt?: string) => AppMessage.GuiEvolveClicked({ prompt: prompt ?? null }),
        onToggleSource: () => AppMessage.GuiSourceToggled(),
      },
      regret: typed.regret,
      crash: typed.crash,
      toolshed: typed.toolshed,
      fault: typed.fault,
      valkey: typed.valkey,
      heisen: typed.heisen,
      split: typed.split,
      detonate: typed.detonate,
      swarmfs: typed.swarmfs,
      llmfs: typed.llmfs,
      tcc: typed.tcc,
      cadical: typed.cadical,
      nats: typed.nats,
      xray: typed.xray,
      redteamc: typed.redteamc,
      polyglot: typed.polyglot,
      assay: typed.assay,
      passport: typed.passport,
      semguard: typed.semguard,
      grounding: typed.grounding,
      thesis: typed.thesis,
      synth: typed.synth,
      kpatch: typed.kpatch,
      savetree: typed.savetree,
      browserfs: typed.browserfs,
      oscilloscope: typed.oscilloscope,
      cam: typed.cam,
      proof: typed.proof,
      traces: typed.traces,
      v8sidecar: typed.v8sidecar,
      researchActions: {
        onTracesRun: (mode: string) => AppMessage.TracesRunClicked({ mode }),
        onV8Preset: (preset: string, code: string) => AppMessage.V8PresetSelected({ preset, code }),
        onV8Code: (value: string) => AppMessage.V8CodeChanged({ value }),
        onV8Run: () => AppMessage.V8RunClicked(),
        onSynthPreset: (preset: string, expr: string) => AppMessage.SynthPresetSelected({ preset, expr }),
        onSynthExpr: (value: string) => AppMessage.SynthExprChanged({ value }),
        onSynthRun: () => AppMessage.SynthRunClicked(),
        onKpatchRun: () => AppMessage.KpatchRunClicked(),
        onSaveTreeRun: () => AppMessage.SaveTreeRunClicked(),
        onBrowserFsUrl: (value: string) => AppMessage.BrowserFsUrlChanged({ value }),
        onBrowserFsRun: (url?: string) => AppMessage.BrowserFsRunClicked({ url: url ?? null }),
        renderOscCanvas: (h2) =>
          h2.div
            .key(`osc-canvas-${typed.oscilloscope.box}-${typed.oscilloscope.epoch}`)
            .class("w-full")
            .onMount(DisplayCanvasMount({ box: typed.oscilloscope.box, epoch: typed.oscilloscope.epoch })),
        onOscFault: (fault: string) => AppMessage.OscFaultSelected({ fault }),
        onCamFilter: (filter: string, frame: number) => AppMessage.CamFilterClicked({ filter, frame }),
        onProofMint: (preset: string) => AppMessage.ProofMintClicked({ preset }),
        onProofVerify: (hash: string) => AppMessage.ProofVerifyClicked({ hash }),
      },
      stageActions,
      unhingedActions,
      wave2Actions,
      onRunPolyglot: () => AppMessage.PolyglotRunClicked(),
      assayActions: {
        onRunCycle: AppMessage.AssayRunCycleClicked(),
        onRunCustom: AppMessage.AssayRunCustomClicked(),
        onChangeCode: (code: string) => AppMessage.AssayCodeChanged({ code }),
      },
      passportActions: {
        onRun: AppMessage.PassportRunClicked(),
        onChangeAmount: (amount: string) => AppMessage.PassportAmountChanged({ amount }),
      },
      semguardActions: {
        onRun: AppMessage.SemguardRunClicked(),
        onChangeRule: (rule: string) => AppMessage.SemguardRuleChanged({ rule }),
      },
      groundingActions: {
        onRun: AppMessage.GroundingRunClicked(),
        onChangeClaim: (text: string) => AppMessage.GroundingClaimChanged({ text }),
      },
      thesisActions: {
        onAmountChange: (amount: string) => AppMessage.ThesisAmountChanged({ amount }),
        onViewMode: (mode: "human" | "agent") => AppMessage.ThesisViewModeChanged({ mode }),
        onRun: () => AppMessage.ThesisRunClicked(),
      },
      timetravel: typed.timetravel,
      tui: typed.tui,
      multiplayer: typed.multiplayer,
      skin: typed.skin,
      wave3Actions: {
        onTtRecord: () => AppMessage.TtRecordClicked(),
        onTtSelectStep: (step: number) => AppMessage.TtStepSelected({ step }),
        onTtTakeOver: (step: number) => AppMessage.TtTakeOverClicked({ step }),
        renderTtForkPty: (h2) =>
          h2.div
            .key(`tt-pty-${typed.timetravel.forkedBox || "none"}-${typed.timetravel.ptyEpoch}`)
            .class("h-full w-full")
            .onMount(
              EmbeddedPtyMount({
                id: "tt-fork",
                box: typed.timetravel.forkedBox || "lab-timetravel",
                session: null,
                epoch: typed.timetravel.ptyEpoch,
                initialCmd: "cat /workspace/timeline.txt && echo counter=$(cat /workspace/counter.txt 2>/dev/null || echo none) && ls -la /workspace",
                restoreSnapshot: null,
              })
            ),
        onTuiLaunch: () => AppMessage.TuiLaunchClicked({ mode: "tui" }),
        onTuiVi: () => AppMessage.TuiLaunchClicked({ mode: "vi" }),
        onTuiHibernate: () => AppMessage.TuiHibernateClicked(),
        onTuiWake: () => AppMessage.TuiWakeClicked(),
        renderTuiPty: (h2) =>
          h2.div
            .key(`tui-pty-${typed.tui.box}-${typed.tui.ptyEpoch}`)
            .class("h-full w-full")
            .onMount(
              EmbeddedPtyMount({
                id: "tui-live",
                box: typed.tui.box,
                session: null,
                epoch: typed.tui.ptyEpoch,
                initialCmd: typed.tui.pendingCmd,
                restoreSnapshot: typed.tui.screenSnapshot,
              })
            ),
        onMpAliceDemo: () => AppMessage.MpSendDemoClicked({ target: "alice" }),
        onMpBobDemo: () => AppMessage.MpSendDemoClicked({ target: "bob" }),
        onMpForkUniverse: () => AppMessage.MpForkUniverseClicked(),
        renderMpAlicePty: (h2) =>
          h2.div
            .key(`mp-alice-${typed.multiplayer.roomBox}`)
            .class("h-full w-full")
            .onMount(
              EmbeddedPtyMount({
                id: "mp-alice",
                box: typed.multiplayer.roomBox,
                session: "shared",
                epoch: 1,
                initialCmd: null,
                restoreSnapshot: null,
              })
            ),
        renderMpBobPty: (h2) =>
          h2.div
            .key(`mp-bob-${typed.multiplayer.bobForkedBox || typed.multiplayer.roomBox}-${typed.multiplayer.bobEpoch}`)
            .class("h-full w-full")
            .onMount(
              EmbeddedPtyMount({
                id: "mp-bob",
                box: typed.multiplayer.bobForkedBox || typed.multiplayer.roomBox,
                session: typed.multiplayer.bobForkedBox ? null : "shared",
                epoch: typed.multiplayer.bobEpoch,
                initialCmd: typed.multiplayer.bobForkedBox
                  ? 'echo "PRIVATE FORK: $(hostname) · $(ls /workspace)"'
                  : null,
                restoreSnapshot: null,
              })
            ),
        onSkinRender: (action) => AppMessage.SkinActionClicked({ action }),
        renderSkinPty: (h2) =>
          h2.div
            .key(`skin-pty-${typed.skin.box}`)
            .class("h-full w-full")
            .onMount(
              EmbeddedPtyMount({
                id: "skin-live",
                box: typed.skin.box,
                session: null,
                epoch: 1,
                initialCmd: "ls -la /workspace && head -n 12 /workspace/skin.sh 2>/dev/null || echo 'click Render Preview to seed /workspace/skin.sh'",
                restoreSnapshot: null,
              })
            ),
      },
      onSelectLab: (lab: ActiveLabId | null) => AppMessage.SelectedLab({ lab }),
      onLabsQuery: (query: string) => AppMessage.LabsQueryChanged({ query }),
      onLabsSelectPrimitive: (prim: string) => AppMessage.LabsPrimitiveSelected({ prim }),
      onLabsCategory: (category: LabCategoryId) => AppMessage.LabsCategoryChanged({ category }),
      onLabsSort: (sort: LabSortId) => AppMessage.LabsSortChanged({ sort }),
      onLabsClearFilters: () => AppMessage.LabsFiltersCleared(),
      waveHub: typed.waveHub,
      shell: typed.shell,
      repoActions,
      onShellAction: (action: string, arg = "") => AppMessage.ShellActionTriggered({ action, arg }),
      onShellCopy: (key: string, text: string) => AppMessage.ShellCopyClicked({ key, text }),
      renderShellEventsMount: (boxName: string) =>
        h.span
          .key(`lab-events-${boxName}`)
          .class("hidden")
          .onMount(SporeEventsMount({ box: boxName, owner: "" }))
          .children(""),
      onWaveAction: (action: string, arg = "") => AppMessage.WaveActionTriggered({ action, arg }),
      onWaveField: (field: string, value: string) => AppMessage.WaveFieldChanged({ field, value }),
    };

    const liveScopeMount =
      typed.page === "home" || typed.page === "explore"
        ? h.span
            .key("events-global")
            .class("hidden")
            .onMount(SporeEventsMount({ box: "__global__", owner: "" }))
            .children("")
        : typed.page === "profile" && (typed.waveHub.profile.handle || typed.repoOwner || typed.box)
          ? h.span
              .key(`events-owner-${typed.waveHub.profile.handle || typed.repoOwner || typed.box}`)
              .class("hidden")
              .onMount(SporeEventsMount({ box: "__owner__", owner: typed.waveHub.profile.handle || typed.repoOwner || typed.box || "" }))
              .children("")
          : h.span.key("events-none").class("hidden").children("");

    return h.div
      .key("spore-app-shell")
      .onMount(HistoryListener())
      .children(
        liveScopeMount,
        typed.page === "notFound"
          ? appShell(
              h,
              { nav: { ...sharedNav, activeBox: null, activeNav: "home" }, mainClass: "flex-1 grid place-items-center p-5" },
              renderNotFound(h, readServerBootPayload()?.notFound, typed.repoUrlInput, (value) => AppMessage.RepoUrlChanged({ value }))
            )
          : typed.page === "new"
            ? (() => { const m = getDropletMod(); if (!m) { void preloadLazyViewForPage("droplet"); return h.div.class("p-8 text-sm text-[var(--sp-text-muted)]").children("Loading…"); } return m.renderCreateBox(h, {
              ...sharedNav,
              form: typed.createForm,
              onSelectRuntime: (runtime: SporeRuntimeId) => AppMessage.FormRuntimeSelected({ runtime }),
              onSelectVisibility: (visibility: "private" | "public") => AppMessage.FormVisibilitySelected({ visibility }),
              onSelectImage: (image: StarterImageId) => AppMessage.FormImageSelected({ image }),
              onToggleAddon: (key) => AppMessage.FormAddonToggled({ key }),
              onNameChange: (name: string) => AppMessage.FormNameChanged({ name }),
              onSubmit: () => AppMessage.FormSubmitted(),
              onCancel: () => AppMessage.NavigatedHome(),
            }); })()
          : typed.page === "labs"
            ? (() => { const m = getDropletMod(); if (!m) { void preloadLazyViewForPage("droplet"); return h.div.class("p-8 text-sm text-[var(--sp-text-muted)]").children("Loading…"); } return m.renderLabsView(h, labsViewProps); })()
            : typed.page === "explore"
              ? appShell(
                  h,
                  { nav: { ...sharedNav, activeBox: null, activeNav: "explore" }, showFooter: true },
                  (() => { const m = getExploreMod(); if (!m) { void preloadLazyViewForPage("explore"); return h.div.class("p-8 text-sm text-[var(--sp-text-muted)]").children("Loading…"); } return m.renderCommunityFeedView(h, typed.waveHub.community, {
                    onQuery: (v) => AppMessage.WaveFieldChanged({ field: "community.query", value: v }),
                    onSort: (s) => AppMessage.WaveFieldChanged({ field: "community.sort", value: s }),
                    onScope: (scope) => AppMessage.WaveFieldChanged({ field: "community.scope", value: scope }),
                    onCategory: (cat) => AppMessage.WaveFieldChanged({ field: "community.category", value: cat }),
                    onRefresh: () => AppMessage.WaveActionTriggered({ action: "community.load", arg: "" }),
                    onStar: (boxName,owner) => AppMessage.WaveActionTriggered({ action: "community.star", arg: `${owner}/${boxName}` }),
                    onFork: (boxName) => AppMessage.WaveActionTriggered({ action: "community.fork", arg: boxName }),
                    onOpenBox: (boxName) => AppMessage.SwitchedBox({ name: boxName }),
                    onOpenRepo: (boxName,owner) => AppMessage.NavigatedRepo({ box: boxName, owner }),
                    onOpenLab: (id) => AppMessage.SelectedLab({ lab: id }),
                    onOpenProfile: (handle) => AppMessage.NavigatedProfile({ handle }),
                    onCopyGit: (boxName, cloneUrl) => {
                      navigator.clipboard?.writeText(`git clone ${cloneUrl}`).catch(() => {});
                      return AppMessage.WaveFieldChanged({ field: "community.copiedBox", value: boxName });
                    },
                  }); })()
                )
            : typed.page === "account"
              ? appShell(
                  h,
                  { nav: { ...sharedNav, activeBox: null, activeNav: "account" }, showFooter: true },
                  (() => { const m = getAccountMod(); if (!m) { void preloadLazyViewForPage("account"); return h.div.class("p-8 text-sm text-[var(--sp-text-muted)]").children("Loading…"); } return m.renderAccountView(h, {
                    auth: typed.auth,
                    theme: typed.theme,
                    profile: typed.waveHub.profile,
                    accountDelete: typed.waveHub.accountDelete,
                    onToggleTheme: () => AppMessage.ToggledTheme(),
                    onFieldChange: (field, value) => AppMessage.WaveFieldChanged({ field: `profile.${field}`, value }),
                    onSaveProfile: () => AppMessage.WaveActionTriggered({ action: "profile.save", arg: "" }),
                    onOpenPublicProfile: (handle) => AppMessage.NavigatedProfile({ handle }),
                    onOpenDocs: () => AppMessage.NavigatedDoc({ slug: "cell" }),
                    onSignOut: () => AppMessage.LogoutClicked(),
                    onOpenDeletePreview: () => AppMessage.WaveActionTriggered({ action: "account.deletePreview", arg: "" }),
                    onCloseDeleteModal: () => AppMessage.WaveFieldChanged({ field: "accountDelete.close", value: "1" }),
                    onToggleDeleteAck: (checked) =>
                      AppMessage.WaveFieldChanged({ field: "accountDelete.ack", value: checked ? "1" : "0" }),
                    onDeletePhraseChange: (value) => AppMessage.WaveFieldChanged({ field: "accountDelete.phrase", value }),
                    onConfirmDeleteAll: () => AppMessage.WaveActionTriggered({ action: "account.deleteConfirm", arg: "" }),
                  }); })()
                )
            : typed.page === "repo"
              ? (() => {
                  const activeBox = typed.box || typed.waveHub.repo.box || "default";
                  const bootPayload = readServerBootPayload();
                  const bootExt = bootPayload?.externalPreview || null;
                  const isExternalPreview = Boolean(bootExt && bootExt.boxName === activeBox);
                  const bootAuto = bootPayload?.autoImport || null;
                  const isAutoImport = Boolean(!isExternalPreview && bootAuto && bootAuto.ok && bootAuto.boxName === activeBox);
                  const displayOwner = isExternalPreview && bootExt
                    ? `${bootExt.host}/${bootExt.ownerSegment}`
                    : isAutoImport && bootAuto?.owner
                      ? bootAuto.owner
                      : typed.repoOwner;
                  if (!displayOwner) {return h.main.children("Repository owner unavailable.");}
                  const displayRepo = isExternalPreview && bootExt
                    ? bootExt.repoName
                    : isAutoImport && bootAuto?.repo
                      ? bootAuto.repo
                      : activeBox;
                  const interactiveLab =
                    !isExternalPreview && !isAutoImport && !typed.branchParent
                      ? (getDropletMod()?.resolveInteractiveRepoLab ? getDropletMod()!.resolveInteractiveRepoLab(displayOwner, displayRepo) : null)
                      : null;
                  const interactiveMeta = interactiveLab ? getLabEntry(interactiveLab) : null;
                  const summary = isExternalPreview && bootExt
                    ? (bootExt.description || `Read-only live preview of ${bootExt.host}/${bootExt.repoPath}. Fork or Claim with Git to keep it in Spore.`)
                    : isAutoImport
                      ? `Temporary preview of ${displayOwner}/${displayRepo}. Fork to keep permanently in Spore.`
                      : interactiveMeta
                        ? interactiveMeta.summary
                        : "Live Git repository with an instant preview and shell.";
                  const repoMod = getRepoMod();
                  if (!repoMod) { void preloadLazyViewForPage("repo"); return h.div.class("p-8 text-sm text-[var(--sp-text-muted)]").children("Loading…"); }
                  const externalBanner = isExternalPreview && bootExt
                    ? h.div
                        .key(`unclaimed-banner-${bootExt.boxName}-${bootExt.status || "ready"}`)
                        .onMount(
                          repoMod.UnclaimedBannerMount({
                            boxName: bootExt.boxName,
                            host: bootExt.host,
                            repoPath: bootExt.repoPath,
                            canonicalUrl: bootExt.canonicalUrl,
                            headOid: bootExt.headOid || "",
                            expiresAt: bootExt.expiresAt || "",
                            status: bootExt.status || "ready",
                            ref: bootExt.ref || "",
                          })
                        )
                        .children("")
                    : undefined;
                  return repoMod.renderSporeShellView(h, {
                    meta: {
                      ownerHandle: displayOwner,
                      displayName: displayRepo,
                      boxName: activeBox,
                      title: interactiveMeta ? interactiveMeta.title : `${displayOwner}/${displayRepo}`,
                      summary,
                      badge: isExternalPreview
                        ? "Unclaimed Preview"
                        : isAutoImport
                          ? "Temp Preview · 24h"
                          : interactiveMeta?.badge || "Live",
                      endpoint: interactiveMeta?.endpoint,
                      tags: interactiveMeta?.tags,
                    },
                    branchParent: typed.branchParent,
                    shell: typed.shell,
                    repo: typed.waveHub.repo,
                    repoActions,
                    externalBanner,
                    connectMeta: {
                      readOnly: isExternalPreview,
                      sourceCloneUrl: isExternalPreview && bootExt ? bootExt.cloneUrl : "",
                      canonicalPath: isExternalPreview && bootExt
                        ? bootExt.canonicalPath
                        : `/${encodeURIComponent(displayOwner)}/${encodeURIComponent(displayRepo)}`,
                    },
                    forking: typed.waveHub.community.forkingBox === activeBox,
                    forkError: typed.waveHub.community.error,
                    eventsMount: h.span
                      .key(`events-${activeBox}`)
                      .class("hidden")
                      .onMount(SporeEventsMount({ box: activeBox, owner: typed.repoOwner || "" }))
                      .children(""),
                    settings: {
                      boxMeta: typed.boxMeta,
                      shareEmailInput: typed.shareEmailInput,
                      shareBusy: typed.shareBusy,
                      shareError: typed.shareError,
                      onToggleVisibility: (nextVis) => AppMessage.BoxVisibilityClicked({ visibility: nextVis }),
                      onShareEmailChange: (value) => AppMessage.ShareEmailChanged({ value }),
                      onInviteCollaborator: () => AppMessage.ShareEmailAdded(),
                      onRemoveCollaborator: (email) => AppMessage.ShareEmailRemoved({ email }),
                      onTakeSnapshot: () => AppMessage.SnapshotTakeClicked(),
                      onDeleteSpore: () => AppMessage.DestroyedBox(),
                    },
                    displayNode: interactiveLab
                      ? h.div.class("p-5 sm:p-6 lg:p-8").children((() => { const m = getDropletMod(); if (!m) { void preloadLazyViewForPage("droplet"); return h.div.class("p-8 text-sm text-[var(--sp-text-muted)]").children("Loading…"); } return m.renderActiveLabStage(h, interactiveLab, labsViewProps); })())
                      : h.iframe
                          .key(`app-${activeBox}-${typed.shell.displayRev}`)
                          .attr("src", `${typed.branchParent ? previewPath(displayOwner, typed.branchParent, activeBox) : mountPath(displayOwner, displayRepo)}?rev=${typed.shell.displayRev}&scout=1`)
                          .attr("title", `Live app for ${activeBox}`)
                          .attr("allow", "microphone *; camera *; fullscreen *; autoplay *; clipboard-read *; clipboard-write *")
                          .class("h-full w-full border-0 bg-[var(--sp-base)] block")
                          .children(""),
                    onShellAction: (action, arg = "") => AppMessage.ShellActionTriggered({ action, arg }),
                    onHome: () => AppMessage.NavigatedHome(),
                    onOpenOwner: (handle) => AppMessage.NavigatedProfile({ handle }),
                    onCopyText: (key, text) => AppMessage.ShellCopyClicked({ key, text }),
                  });
                })()
            : typed.page === "profile"
              ? appShell(
                  h,
                  { nav: { ...sharedNav, activeBox: null, activeNav: "profile" }, showFooter: true },
                  (() => { const m = getProfileMod(); if (!m) { void preloadLazyViewForPage("profile"); return h.div.class("p-8 text-sm text-[var(--sp-text-muted)]").children("Loading…"); } return m.renderPublicProfileView(h, typed.waveHub.profile, {
                    onTabChange: (tab) => AppMessage.WaveFieldChanged({ field: "profile.tab", value: tab }),
                    onQueryChange: (v) => AppMessage.WaveFieldChanged({ field: "profile.query", value: v }),
                    onVisibilityFilterChange: (v) => AppMessage.WaveFieldChanged({ field: "profile.visFilter", value: v }),
                    onSortChange: (v) => AppMessage.WaveFieldChanged({ field: "profile.sort", value: v }),
                    onTogglePreviewPublic: (preview) =>
                      AppMessage.WaveFieldChanged({ field: "profile.previewPublic", value: preview ? "1" : "0" }),
                    onToggleEdit: (editing) => AppMessage.WaveFieldChanged({ field: "profile.editing", value: editing ? "1" : "0" }),
                    onHandleChange: (v) => AppMessage.WaveFieldChanged({ field: "profile.handle", value: v }),
                    onDisplayNameChange: (v) => AppMessage.WaveFieldChanged({ field: "profile.displayName", value: v }),
                    onBioChange: (v) => AppMessage.WaveFieldChanged({ field: "profile.bio", value: v }),
                    onCompanyChange: (v) => AppMessage.WaveFieldChanged({ field: "profile.company", value: v }),
                    onLocationChange: (v) => AppMessage.WaveFieldChanged({ field: "profile.location", value: v }),
                    onWebsiteChange: (v) => AppMessage.WaveFieldChanged({ field: "profile.website", value: v }),
                    onGithubChange: (v) => AppMessage.WaveFieldChanged({ field: "profile.github", value: v }),
                    onXHandleChange: (v) => AppMessage.WaveFieldChanged({ field: "profile.xHandle", value: v }),
                    onCellUrlChange: (v) => AppMessage.WaveFieldChanged({ field: "profile.cellUrl", value: v }),
                    onSaveProfile: () => AppMessage.WaveActionTriggered({ action: "profile.save", arg: "" }),
                    onCopyProfileLink: (handle) => {
                      const origin = typeof location !== "undefined" ? location.origin : "";
                      navigator.clipboard?.writeText(origin + profilePath(handle, typed.waveHub.profile)).catch(() => {});
                      return AppMessage.WaveFieldChanged({ field: "profile.copiedLink", value: "1" });
                    },
                    onTogglePin: (boxName) => AppMessage.WaveActionTriggered({ action: "profile.togglePin", arg: boxName }),
                    onToggleBoxVisibility: (boxName, nextVis) =>
                      AppMessage.WaveActionTriggered({ action: "profile.toggleVisibility", arg: `${boxName}:${nextVis}` }),
                    onNewBox: () => AppMessage.NavigatedNew(),
                    onOpenRepo: (box, owner) => AppMessage.NavigatedRepo({ box, owner }),
                    onOpenLab: (id) => AppMessage.SelectedLab({ lab: id }),
                    onStarBox: (boxName,owner) => AppMessage.WaveActionTriggered({ action: "community.star", arg: `${owner}/${boxName}` }),
                    onBackToExplore: () => AppMessage.NavigatedExplore(),
                  }); })()
                )
            : typed.page === "cell"
              ? appShell(
                  h,
                  { nav: { ...sharedNav, activeBox: null, activeNav: "cell" }, showFooter: true },
                  (() => { const m = getWaveRenderMod(); if (!m) { void preloadLazyViewForPage("cell"); return h.div.class("p-8 text-sm text-[var(--sp-text-muted)]").children("Loading…"); } return m.renderWaveLabStage(
                    h,
                    "cell",
                    typed.waveHub,
                    (action, arg = "") => AppMessage.WaveActionTriggered({ action, arg }),
                    (field, value) => AppMessage.WaveFieldChanged({ field, value })
                  ); })()
                )
            : typed.page === "offline"
              ? appShell(
                  h,
                  { nav: { ...sharedNav, activeBox: null, activeNav: "offline" }, showFooter: true },
                  (() => { const m = getWaveRenderMod(); if (!m) { void preloadLazyViewForPage("offline"); return h.div.class("p-8 text-sm text-[var(--sp-text-muted)]").children("Loading…"); } return m.renderWaveLabStage(
                    h,
                    "offline",
                    typed.waveHub,
                    (action, arg = "") => AppMessage.WaveActionTriggered({ action, arg }),
                    (field, value) => AppMessage.WaveFieldChanged({ field, value })
                  ); })()
                )
            : typed.page === "sketch"
              ? (() => { const m = getSketchMod(); if (!m) { void preloadLazyViewForPage("sketch"); return h.div.class("p-8 text-sm text-[var(--sp-text-muted)]").children("Loading…"); } return m.renderSketchPage(h, (typed.sketch as SketchState | null) ?? m.INITIAL_SKETCH_STATE, {
                  onAction: (action, arg = "") => AppMessage.SketchAction({ action, arg }),
                  onHome: () => AppMessage.NavigatedHome(),
                  onToggleTheme: () => AppMessage.ToggledTheme(),
                }); })()
            : typed.page === "demo"
              ? appShell(
                  h,
                  { nav: { ...sharedNav, activeBox: null, activeNav: "demo" }, showFooter: true },
                  (() => { const m = getDemoMod(); if (!m) { void preloadLazyViewForPage("demo"); return h.div.class("p-8 text-sm text-[var(--sp-text-muted)]").children("Loading…"); } return m.renderDemoPage(h, typed.demo, {
                    onMode: (mode) => AppMessage.DemoModeChanged({ mode }),
                    onTask: (task) => AppMessage.DemoTaskChanged({ task }),
                    onRun: () => AppMessage.DemoRunClicked(),
                    onSnippetLang: (lang) => AppMessage.DemoSnippetLangChanged({ lang }),
                    onCopy: (key, text) => AppMessage.DemoCopied({ key, text }),
                  }); })()
                )
            : typed.page === "admin"
              ? h.div
                  .class("min-h-screen flex flex-col bg-[var(--sp-canvas)] text-[var(--sp-text)]")
                  .children(
                    sharedTopBar(h, { ...sharedNav, activeBox: null, activeNav: "home" }),
                    (() => { const m = getAdminMod(); if (!m) { void preloadLazyViewForPage("admin"); return h.div.class("p-8 text-sm text-[var(--sp-text-muted)]").children("Loading…"); } return m.renderAdminPage(h, typed.admin, {
                      onRefresh: () => AppMessage.AdminRefreshClicked(),
                      onTab: (tab) => AppMessage.AdminTabSelected({ tab }),
                      onBoxFilter: (filter) => AppMessage.AdminBoxFilterSelected({ filter }),
                      onBoxQuery: (query) => AppMessage.AdminBoxQueryChanged({ query }),
                      onCopy: (key, text) => AppMessage.AdminCopied({ key, text }),
                    }); })()
                  )
            : typed.page === "docs"
              ? appShell(
                  h,
                  { nav: { ...sharedNav, activeBox: null, activeNav: "docs" }, showFooter: true },
                  (() => { const m = getDocsMod(); if (!m) { void preloadLazyViewForPage("docs"); return h.div.class("p-8 text-sm text-[var(--sp-text-muted)]").children("Loading…"); } return m.renderDocs(h, {
                    slug: typed.docSlug,
                    copiedKey: typed.copiedDocKey,
                    onNavigateDoc: (slug: DocSlug) => AppMessage.NavigatedDoc({ slug }),
                    onCopyText: (key: string, text: string) => AppMessage.CopiedDocBlock({ key, text }),
                    onLaunchSpore: (id: string, cmd?: string) =>
                      AppMessage.LaunchedFromDocs({ id, cmd: cmd ?? null }),
                  }); })()
                )
              : typed.page === "box" && typed.box
                ? (() => { const m = getDropletMod(); if (!m) { void preloadLazyViewForPage("droplet"); return h.div.class("p-8 text-sm text-[var(--sp-text-muted)]").children("Loading…"); } return m.renderBoxView(h, {
                    ...sharedNav,
                    box: typed.box,
                    image: typed.image,
                    tab: typed.tab,
                    drawerTab: typed.drawerTab,
                    consoles: typed.consoles,
                    activeConsoleId: typed.activeConsoleId,
                    boxDisplayOpen: typed.boxDisplayOpen,
                    boxDisplayBusy: typed.boxDisplayBusy,
                    boxDisplayNotice: typed.boxDisplayNotice,
                    netRules: typed.netRules,
                    netLog: typed.netLog,
                    traces: typed.waveHub.boxTraces,
                    tracesLoading: typed.waveHub.boxTracesLoading,
                    loopFrozen: typed.waveHub.boxLoopFrozen,
                    loopReason: typed.waveHub.boxLoopReason,
                    onRefreshTraces: () =>
                      AppMessage.WaveActionTriggered({ action: "traces.refresh", arg: typed.box || "default" }),
                    onUnfreezeLoop: () =>
                      AppMessage.WaveActionTriggered({ action: "traces.unfreeze", arg: typed.box || "default" }),
                    allowlistForm: typed.allowlistForm,
                    shareEmailInput: typed.shareEmailInput,
                    shareBusy: typed.shareBusy,
                    shareError: typed.shareError,
                    status: typed.boxStatus,
                    boxMeta: typed.boxMeta,
                    boxAccessError: typed.boxAccessError,
                    visibilitySaving: typed.visibilitySaving,
                    bootMs: typed.bootMs,
                    resetFeedback: typed.resetFeedback,
                    renderTerminal,
                    renderExtraConsole: (h2, consoleTab) =>
                      h2.div
                        .key(`extra-con-${typed.box}-${consoleTab.id}-${typed.sessionEpoch}`)
                        .class("w-full h-full")
                        .onMount(
                          EmbeddedPtyMount({
                            id: `box-${typed.box}-${consoleTab.id}`,
                            box: typed.box!,
                            session: `${typed.box}-${consoleTab.id}`,
                            epoch: typed.sessionEpoch,
                            initialCmd: null,
                            restoreSnapshot: null,
                          })
                        ),
                    renderBoxDisplay: (h2) =>
                      h2.div
                        .key(`box-display-${typed.box}-${typed.boxDisplayEpoch}`)
                        .class("w-full")
                        .onMount(DisplayCanvasMount({ box: typed.box!, epoch: typed.boxDisplayEpoch })),
                    onSelectConsole: (id: string) => AppMessage.ConsoleSelected({ id }),
                    onAddConsole: () => AppMessage.ConsoleAdded(),
                    onCloseConsole: (id: string) => AppMessage.ConsoleClosed({ id }),
                    onToggleBoxDisplay: () => AppMessage.BoxDisplayToggled(),
                    onLaunchBoxDisplay: (appId) => AppMessage.BoxDisplayLaunchClicked({ appId }),
                    onOpenDrawer: (tab) => AppMessage.DrawerOpened({ tab }),
                    onAllowlistUrl: (value: string) => AppMessage.AllowlistUrlChanged({ value }),
                    onToggleAllowlistMethod: (method: string) => AppMessage.AllowlistMethodToggled({ method }),
                    onAllowlistHeaderName: (value: string) => AppMessage.AllowlistHeaderNameChanged({ value }),
                    onAllowlistHeaderValue: (value: string) => AppMessage.AllowlistHeaderValueChanged({ value }),
                    onAllowlistNote: (value: string) => AppMessage.AllowlistNoteChanged({ value }),
                    onCreateAllowlistRule: () => AppMessage.AllowlistRuleSubmitted(),
                    onToggleAllowlistRule: (id: string, enabled: boolean) =>
                      AppMessage.AllowlistRuleToggled({ id, enabled }),
                    onDeleteAllowlistRule: (id: string) => AppMessage.AllowlistRuleDeleted({ id }),
                    onShareEmailChange: (value: string) => AppMessage.ShareEmailChanged({ value }),
                    onAddShareEmail: () => AppMessage.ShareEmailAdded(),
                    onRemoveShareEmail: (email: string) => AppMessage.ShareEmailRemoved({ email }),
                    onSelectTab: (tab: BoxTab) => AppMessage.SelectedTab({ tab }),
                    onSetVisibility: (visibility) => AppMessage.BoxVisibilityClicked({ visibility }),
                    onReboot: (wipe: boolean) => AppMessage.RebootedBox({ wipe }),
                    onDestroyBox: () => AppMessage.DestroyedBox(),
                    onRunStarter: (cmd: string) => AppMessage.RanStarter({ cmd }),
                    onSendKey: (seq: string) => AppMessage.SentTermKey({ seq }),
                    onAdjustFont: (delta: number) => AppMessage.AdjustedTermFont({ delta }),
                    onEnableAddon: (addon) => AppMessage.AddonEnableClicked({ addon }),
                    onTakeSnapshot: () => AppMessage.SnapshotTakeClicked(),
                    onRestoreSnapshot: (gen: number) => AppMessage.SnapshotRestoreClicked({ gen }),
                    rail: typed.waveHub.boxRail,
                    doos: typed.waveHub.boxDoOs,
                    onRailAction: (action) => AppMessage.WaveActionTriggered({ action, arg: typed.box || "" }),
                    onDoOsAction: (action, arg = "") => AppMessage.WaveActionTriggered({ action, arg }),
                  }); })()
                : (() => { const m = getHomeMod(); if (!m) { void preloadLazyViewForPage("home"); return h.div.class("p-8 text-sm text-[var(--sp-text-muted)]").children("Loading…"); } return m.renderHomePage(h, {
                    nav: sharedNav,
                    auth: typed.auth,
                    boxes: typed.boxes,
                    community: typed.waveHub.community,
                    cellUrl: typed.waveHub.cell.cellUrl || null,
                    feedTab: typed.homeFeedTab,
                    boxFilter: typed.homeBoxFilter,
                    onFeedTab: (tab) => AppMessage.HomeFeedTabSelected({ tab }),
                    onBoxFilter: (query) => AppMessage.HomeBoxFilterChanged({ query }),
                    onQuickStart: () => AppMessage.QuickStarted(),
                    onNewBox: () => AppMessage.NavigatedNew(),
                    onOpenBox: (name,owner) => AppMessage.SwitchedBox({ name,owner }),
                    onOpenRepo: (name,owner) => AppMessage.NavigatedRepo({ box: name,owner }),
                    onOpenLab: (id) => AppMessage.SelectedLab({ lab: id }),
                    onOpenProfile: (handle) => AppMessage.NavigatedProfile({ handle }),
                    onExplore: () => AppMessage.NavigatedExplore(),
                    onDemo: () => AppMessage.NavigatedDemo(),
                    onCell: () => AppMessage.NavigatedCell(),
                    onStar: (boxName,owner) => AppMessage.WaveActionTriggered({ action: "community.star", arg: `${owner}/${boxName}` }),
                  }); })()
      );
  },
});

export function buildInitialAppProps(opts: {
  readonly pathname: string;
  readonly search: string;
  readonly theme: Theme;
  readonly bootPayload: ServerBootPayload | null;
}) {
  const initialRoute = parseRoute(opts.pathname, opts.search, opts.bootPayload);
  const bootPayload = opts.bootPayload;
  const extPreviewBox =
    bootPayload?.externalPreview?.boxName
      ? bootPayload.externalPreview.boxName
      : null;
  const autoImportBox =
    !extPreviewBox && bootPayload?.autoImport?.ok && bootPayload.autoImport.boxName
      ? bootPayload.autoImport.boxName
      : null;
  return {
    route: initialRoute,
    props: {
      initialTheme: opts.theme,
      initialParent: initialRoute.parent || "",
      initialWorkspace: initialRoute.workspace || "",
      initialSearch: opts.search,
      initialPath: opts.pathname,
      initialPage: initialRoute.page,
      initialDoc: initialRoute.docSlug,
      initialBox: extPreviewBox || autoImportBox || initialRoute.box,
      initialTab: initialRoute.tab,
      initialLab: initialRoute.lab,
      initialOwner:
        (bootPayload?.externalPreview ? `${bootPayload.externalPreview.host}/${bootPayload.externalPreview.ownerSegment}` : null) ||
        bootPayload?.autoImport?.owner ||
        initialRoute.owner,
      initialFile: initialRoute.filePath,
      initialBoot: bootPayload,
    },
  };
}

