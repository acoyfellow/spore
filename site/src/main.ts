import "./app.css";
import { startProdHotReloadWatcher, saveReloadState } from './hot-reload';
import { Effect, Layer, Queue, Schema, Stream } from "effect";
import { Command, Component, Mount, UiSchema } from "effect/ui";
import { BrowserHost, Html } from "effect/ui/html";
import { adjustSporeFontSize, announceSporeNotice, attachSporeTerminal, dispatchSporeCommand, sendSporeKey, syncCloudtermTheme } from './term';
import type { TermEvent } from './term';
import { DOC_PAGES, docPathFromSlug, docSlugFromPath, renderDocs } from './docs';
import type { DocSlug } from './docs';
import { INITIAL_ADMIN_STATE, renderAdminPage } from './admin';
import type { AdminOverviewData, AdminState } from './admin';
import { DEMO_DEFAULT_TASKS, INITIAL_DEMO_STATE, renderDemoPage } from './demo';
import type { DemoPageState, VerifiedRunResult } from './demo';
import { renderHomePage } from './home';
import type { HomeFeedTab } from './home';
import { INITIAL_AUTH_STATE, appShell, sharedTopBar } from './chrome';
import type { AuthState, SavedBox } from './chrome';
import { INITIAL_BOX_STATUS, STARTER_IMAGES, renderBoxView, renderCreateBox, renderLabsView } from './droplet';
import type { ActiveLabId, BoxStatus, BoxTab, CreateBoxForm, SnapshotItem, SporeRuntimeId, StarterImageId } from './droplet';
import { INITIAL_CRASH_STATE, INITIAL_REGRET_STATE, INITIAL_TOOLSHED_STATE } from './stages';
import type { CrashStageState, RegretStageState, ToolShedStageState } from './stages';
import { INITIAL_DETONATE_STATE, INITIAL_FAULT_STATE, INITIAL_HEISEN_STATE, INITIAL_SPLIT_STATE, INITIAL_VALKEY_STATE } from './stages-unhinged';
import type { DetonateState, FaultDiskState, HeisenbugState, SplitBrainState, ValkeyStageState } from './stages-unhinged';
import { INITIAL_CADICAL_STATE, INITIAL_LLMFS_STATE, INITIAL_NATS_STATE, INITIAL_REDTEAMC_STATE, INITIAL_SWARMFS_STATE, INITIAL_TCC_STATE, INITIAL_XRAY_STATE } from './stages-unhinged2';
import type { CadicalState, LlmFsState, NatsState, RedTeamCState, SwarmFsState, TccRenderState, XrayState } from './stages-unhinged2';
import { INITIAL_POLYGLOT_STATE } from './stages-polyglot';
import type { PolyglotState } from './stages-polyglot';
import { INITIAL_ASSAY_STATE } from './stages-assay';
import type { AssayState } from './stages-assay';
import { INITIAL_PASSPORT_STATE } from './stages-passport';
import type { PassportState } from './stages-passport';
import { INITIAL_SEMGUARD_STATE } from './stages-semguard';
import type { SemguardState } from './stages-semguard';
import { INITIAL_GROUNDING_STATE } from './stages-grounding';
import type { GroundingState } from './stages-grounding';
import { INITIAL_THESIS_STATE } from './stages-thesis';
import type { ThesisState } from './stages-thesis';
import { INITIAL_GUI_LAB_STATE } from './stages-gui';
import type { GuiAppId, GuiLabState } from './stages-gui';
import { INITIAL_SYNTH_STATE } from './spores/stage-synth';
import type { SynthLabState } from './spores/stage-synth';
import { INITIAL_KPATCH_STATE } from './spores/stage-kpatch';
import type { KpatchLabState } from './spores/stage-kpatch';
import { INITIAL_SAVETREE_STATE } from './spores/stage-savetree';
import type { SaveTreeLabState } from './spores/stage-savetree';
import { INITIAL_BROWSERFS_STATE } from './spores/stage-browserfs';
import type { BrowserFsLabState } from './spores/stage-browserfs';
import { INITIAL_OSCILLOSCOPE_STATE } from './spores/stage-oscilloscope';
import type { OscilloscopeLabState } from './spores/stage-oscilloscope';
import { INITIAL_CAM_STATE } from './spores/stage-cam';
import type { CamLabState } from './spores/stage-cam';
import { INITIAL_PROOF_STATE } from './spores/stage-proof';
import type { ProofBundleView, ProofLabState } from './spores/stage-proof';
import { INITIAL_TRACES_STATE } from './spores/stage-traces';
import type { TraceToolsState } from './spores/stage-traces';
import { INITIAL_V8SIDECAR_STATE } from './spores/stage-v8sidecar';
import type { V8SidecarState } from './spores/stage-v8sidecar';
import { INITIAL_WAVE_HUB_STATE, applyWaveActionResult, applyWaveFieldChange, markWaveBusy, renderWaveLabStage, runWaveActionAsync } from './spores/stage-wave-interactive';
import type { WaveHubState } from './spores/stage-wave-interactive';
import { renderCommunityFeedView } from "./spores/stage-community";
import { renderPublicProfileView } from "./spores/stage-profile";
import { fileIcon } from "./spores/icons";
import { renderAccountView } from "./spores/stage-account";
import { attachSporeEventsSocket } from "./spores/spore-events";
import type { RepoActions } from "./spores/stage-repo";
import {
  reduceSporeShellState,
  renderSporeShellView,
  resetSporeShellForBox,
} from "./spores/spore-shell";
import type { SporeShellState } from "./spores/spore-shell";
import { INITIAL_SKETCH_STATE, reduceSketchState, renderSketchPage } from "./sketch";
import type { SketchState } from "./sketch";
import { resolveLabBoxName } from "./labs-catalog";
import { installPwaViewportHygiene } from "./pwa-viewport";
import { attachDisplayCanvas } from "./display-embed";
import { INITIAL_ALLOWLIST_FORM } from './box-drawer';
import type { AllowlistFormState, NetAllowlistRule, NetLogEntry } from './box-drawer';
import type { BoxConsoleTab } from "./droplet";
import { INITIAL_MULTIPLAYER_STATE, INITIAL_SKIN_STATE, INITIAL_TIMETRAVEL_STATE, INITIAL_TUI_STATE } from './stages-wave3';
import type { MultiplayerState, SkinState, TimeTravelFrame, TimeTravelState, TuiState } from './stages-wave3';
import {
  attachEmbeddedPty,
  disconnectEmbeddedPty,
  sendEmbeddedPtyInput,
  serializeEmbeddedPty,
} from "./pty-embed";
import { getLabEntry } from './labs-catalog';
import type { LabCategoryId, LabSortId } from './labs-catalog';

const randomBoxName = (): string => `spore-${Math.random().toString(36).slice(2, 6)}`;

const upsertBoxInList = (boxes: ReadonlyArray<SavedBox>, box: SavedBox): Array<SavedBox> => {
  const idx = boxes.findIndex((b) => (b.id && box.id ? b.id === box.id : b.name === box.name));
  if (idx >= 0) {
    const next = [...boxes];
    next[idx] = { ...next[idx], ...box };
    return next;
  }
  return [box, ...boxes];
};

const removeBoxFromList = (boxes: ReadonlyArray<SavedBox>, name: string): Array<SavedBox> =>
  boxes.filter((b) => b.name !== name && b.id !== name);

const Theme = Schema.Literals(["light", "dark"]);
type Theme = typeof Theme.Type;

const PageKind = Schema.Literals(["home", "box", "new", "labs", "docs", "explore", "profile", "account", "repo", "cell", "offline", "admin", "demo", "sketch"]);
type PageKind = typeof PageKind.Type;

const BoxTabSchema = Schema.Literals(["console", "resources", "settings"]);
const StarterImageSchema = Schema.Literals(["blank", "dev", "data", "mcp"]);
const ActiveLabSchema = Schema.Literals([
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
const LabCategorySchema = Schema.Literals(["all", "latest", "pty", "security", "timetravel", "plan9", "runtimes"]);
const LabSortSchema = Schema.Literals(["latest", "featured", "az", "fast"]);
const DocSlugSchema = Schema.Literals([
  "install",
  "concepts",
  "mcp",
  "api",
  "storage",
  "network",
  "snapshots",
  "swarms",
  "git",
  "cell",
  "bindings",
  "limits",
  "gvx",
]);

const AppProps = Schema.Struct({
  initialTheme: Theme,
  initialPage: PageKind,
  initialDoc: DocSlugSchema,
  initialBox: Schema.NullOr(Schema.String),
  initialTab: BoxTabSchema,
  initialLab: Schema.NullOr(ActiveLabSchema),
  initialOwner: Schema.NullOr(Schema.String),
  initialBoot: Schema.Unknown,
});

interface ServerBootPayload {
  readonly auth?: AuthState;
  readonly boxes?: ReadonlyArray<SavedBox>;
  readonly boxMeta?: SavedBox | null;
  readonly boxAccessError?: { readonly status: number; readonly error: string } | null;
}

const readServerBootPayload = (): ServerBootPayload | null => {
  try {
    const el = document.getElementById("spore-boot");
    if (!el || !el.textContent) {return null;}
    const parsed = JSON.parse(el.textContent) as ServerBootPayload;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
};

const AppModel = Schema.Struct({
  theme: Theme,
  page: PageKind,
  docSlug: DocSlugSchema,
  copiedDocKey: Schema.NullOr(Schema.String),
  box: Schema.NullOr(Schema.String),
  auth: Schema.Unknown,
  boxes: Schema.Unknown,
  boxMeta: Schema.Unknown,
  boxAccessError: Schema.Unknown,
  visibilitySaving: Schema.Boolean,
  image: StarterImageSchema,
  tab: BoxTabSchema,
  activeLab: Schema.NullOr(ActiveLabSchema),
  labsQuery: Schema.String,
  labsCategory: LabCategorySchema,
  labsSort: LabSortSchema,
  switcherOpen: Schema.Boolean,
  switcherQuery: Schema.String,
  pendingCmd: Schema.NullOr(Schema.String),
  sessionEpoch: Schema.Number,
  commandsRun: Schema.Number,
  bootMs: Schema.NullOr(Schema.Number),
  resetFeedback: Schema.NullOr(Schema.Literals(["rebooting", "rebooted", "wiping", "wiped"])),
  drawerTab: Schema.NullOr(Schema.Literals(["allowlist", "mounts", "snapshots", "traces", "rail", "doos", "settings"])),
  activeConsoleId: Schema.String,
  nextConsoleSeq: Schema.Number,
  boxDisplayOpen: Schema.Boolean,
  boxDisplayBusy: Schema.Boolean,
  boxDisplayNotice: Schema.NullOr(Schema.String),
  boxDisplayEpoch: Schema.Number,
  shareEmailInput: Schema.String,
  shareBusy: Schema.Boolean,
  shareError: Schema.NullOr(Schema.String),
  consoles: Schema.Unknown,
  netRules: Schema.Unknown,
  netLog: Schema.Unknown,
  allowlistForm: Schema.Unknown,
  gui: Schema.Unknown,
  synth: Schema.Unknown,
  kpatch: Schema.Unknown,
  savetree: Schema.Unknown,
  browserfs: Schema.Unknown,
  oscilloscope: Schema.Unknown,
  cam: Schema.Unknown,
  proof: Schema.Unknown,
  traces: Schema.Unknown,
  v8sidecar: Schema.Unknown,
  waveHub: Schema.Unknown,
  createForm: Schema.Unknown,
  boxStatus: Schema.Unknown,
  regret: Schema.Unknown,
  crash: Schema.Unknown,
  toolshed: Schema.Unknown,
  fault: Schema.Unknown,
  valkey: Schema.Unknown,
  heisen: Schema.Unknown,
  split: Schema.Unknown,
  detonate: Schema.Unknown,
  swarmfs: Schema.Unknown,
  llmfs: Schema.Unknown,
  tcc: Schema.Unknown,
  cadical: Schema.Unknown,
  nats: Schema.Unknown,
  xray: Schema.Unknown,
  redteamc: Schema.Unknown,
  polyglot: Schema.Unknown,
  assay: Schema.Unknown,
  passport: Schema.Unknown,
  semguard: Schema.Unknown,
  grounding: Schema.Unknown,
  thesis: Schema.Unknown,
  timetravel: Schema.Unknown,
  tui: Schema.Unknown,
  multiplayer: Schema.Unknown,
  skin: Schema.Unknown,
  admin: Schema.Unknown,
  demo: Schema.Unknown,
  sketch: Schema.Unknown,
  shell: Schema.Unknown,
  repoOwner: Schema.NullOr(Schema.String),
  homeFeedTab: Schema.Literals(["community", "starred", "official"]),
  homeBoxFilter: Schema.String,
});

type AppModel = Omit<
  typeof AppModel.Type,
  | "auth"
  | "boxes"
  | "boxMeta"
  | "boxAccessError"
  | "consoles"
  | "netRules"
  | "netLog"
  | "allowlistForm"
  | "gui"
  | "synth"
  | "kpatch"
  | "savetree"
  | "browserfs"
  | "oscilloscope"
  | "cam"
  | "proof"
  | "traces"
  | "v8sidecar"
  | "waveHub"
  | "createForm"
  | "boxStatus"
  | "regret"
  | "crash"
  | "toolshed"
  | "fault"
  | "valkey"
  | "heisen"
  | "split"
  | "detonate"
  | "swarmfs"
  | "llmfs"
  | "tcc"
  | "cadical"
  | "nats"
  | "xray"
  | "redteamc"
  | "polyglot"
  | "assay"
  | "passport"
  | "semguard"
  | "grounding"
  | "thesis"
  | "timetravel"
  | "tui"
  | "multiplayer"
  | "skin"
  | "admin"
  | "demo"
> & {
  readonly auth: AuthState;
  readonly boxes: ReadonlyArray<SavedBox>;
  readonly boxMeta: SavedBox | null;
  readonly boxAccessError: { readonly status: number; readonly error: string } | null;
  readonly consoles: ReadonlyArray<BoxConsoleTab>;
  readonly netRules: ReadonlyArray<NetAllowlistRule>;
  readonly netLog: ReadonlyArray<NetLogEntry>;
  readonly allowlistForm: AllowlistFormState;
  readonly gui: GuiLabState;
  readonly synth: SynthLabState;
  readonly kpatch: KpatchLabState;
  readonly savetree: SaveTreeLabState;
  readonly browserfs: BrowserFsLabState;
  readonly oscilloscope: OscilloscopeLabState;
  readonly cam: CamLabState;
  readonly proof: ProofLabState;
  readonly waveHub: WaveHubState;
  readonly traces: TraceToolsState;
  readonly v8sidecar: V8SidecarState;
  readonly createForm: CreateBoxForm;
  readonly boxStatus: BoxStatus;
  readonly regret: RegretStageState;
  readonly crash: CrashStageState;
  readonly toolshed: ToolShedStageState;
  readonly fault: FaultDiskState;
  readonly valkey: ValkeyStageState;
  readonly heisen: HeisenbugState;
  readonly split: SplitBrainState;
  readonly detonate: DetonateState;
  readonly swarmfs: SwarmFsState;
  readonly llmfs: LlmFsState;
  readonly tcc: TccRenderState;
  readonly cadical: CadicalState;
  readonly nats: NatsState;
  readonly xray: XrayState;
  readonly redteamc: RedTeamCState;
  readonly polyglot: PolyglotState;
  readonly assay: AssayState;
  readonly passport: PassportState;
  readonly semguard: SemguardState;
  readonly grounding: GroundingState;
  readonly thesis: ThesisState;
  readonly timetravel: TimeTravelState;
  readonly tui: TuiState;
  readonly multiplayer: MultiplayerState;
  readonly skin: SkinState;
  readonly admin: AdminState;
  readonly demo: DemoPageState;
  readonly sketch: SketchState;
  readonly shell: SporeShellState;
  readonly repoOwner: string | null;
  readonly homeFeedTab: HomeFeedTab;
  readonly homeBoxFilter: string;
};

const AppMessage = UiSchema.TaggedEnum({
  NavigatedHome: {},
  NavigatedNew: {},
  NavigatedLabs: {},
  NavigatedDoc: { slug: DocSlugSchema },
  QuickStarted: {},
  HistoryPopped: {
    page: PageKind,
    docSlug: DocSlugSchema,
    box: Schema.NullOr(Schema.String),
    tab: BoxTabSchema,
    lab: Schema.NullOr(ActiveLabSchema),
  },
  ToggledTheme: {},
  CopiedDocBlock: { key: Schema.String, text: Schema.String },
  DocCopyCleared: {},
  SelectedTab: { tab: BoxTabSchema },
  SelectedLab: { lab: Schema.NullOr(ActiveLabSchema) },
  LabsQueryChanged: { query: Schema.String },
  LabsPrimitiveSelected: { prim: Schema.String },
  LabsCategoryChanged: { category: LabCategorySchema },
  LabsSortChanged: { sort: LabSortSchema },
  LabsFiltersCleared: {},
  ToggledSwitcher: {},
  ClosedSwitcher: {},
  SwitcherQueryChanged: { query: Schema.String },
  SwitchedBox: { name: Schema.String },
  LaunchedFromDocs: { id: Schema.String, cmd: Schema.NullOr(Schema.String) },
  FormRuntimeSelected: { runtime: Schema.Literals(["linux-do", "v8-isolate", "mario-vm", "circuit-box", "darwin-xnu"]) },
  FormVisibilitySelected: { visibility: Schema.Literals(["private", "public"]) },
  FormImageSelected: { image: StarterImageSchema },
  FormAddonToggled: { key: Schema.Literals(["addonR2", "addonCfDocs", "addonRepo", "addonWarm"]) },
  FormNameChanged: { name: Schema.String },
  FormSubmitted: {},
  RanStarter: { cmd: Schema.String },
  SentTermKey: { seq: Schema.String },
  AdjustedTermFont: { delta: Schema.Number },
  RebootedBox: { wipe: Schema.Boolean },
  DestroyedBox: {},
  AuthStateLoaded: { payload: Schema.Unknown },
  LogoutClicked: {},
  LogoutDone: {},
  BoxCreatedServer: { payload: Schema.Unknown },
  BoxMetaLoaded: { payload: Schema.Unknown },
  BoxVisibilityClicked: { visibility: Schema.Literals(["private", "public"]) },
  BoxVisibilityUpdated: { payload: Schema.Unknown },
  ResetCompleted: { wipe: Schema.Boolean },
  ResetFeedbackCleared: {},
  UpdatedStats: { commands: Schema.Number, bootMs: Schema.NullOr(Schema.Number) },
  BoxStatusLoaded: { payload: Schema.Unknown },
  AddonEnableClicked: { addon: Schema.Literals(["r2", "cfdocs", "repo", "warm", "net"]) },
  AddonActionDone: { notice: Schema.String },
  SnapshotTakeClicked: {},
  SnapshotRestoreClicked: { gen: Schema.Number },
  RegretForkClicked: {},
  RegretForkDone: { payload: Schema.Unknown },
  RegretSettleClicked: { winnerId: Schema.String },
  RegretSettleDone: { payload: Schema.Unknown },
  CrashUrlChanged: { url: Schema.String },
  CrashRunClicked: {},
  CrashRunDone: { payload: Schema.Unknown },
  ToolShedFieldChanged: { field: Schema.Literals(["name", "source", "sampleInput"]), value: Schema.String },
  ToolShedPublishClicked: {},
  ToolShedPublishDone: { payload: Schema.Unknown },
  ToolShedCallClicked: {},
  ToolShedCallDone: { text: Schema.String },
  FaultModeChanged: { mode: Schema.Literals(["unsafe", "delete", "wal"]) },
  FaultRunClicked: {},
  FaultRunDone: { payload: Schema.Unknown },
  ValkeyJumpChanged: { seconds: Schema.Number },
  ValkeyRunClicked: {},
  ValkeyRunDone: { payload: Schema.Unknown },
  HeisenScriptChanged: { script: Schema.String },
  HeisenRunClicked: { replaySeed: Schema.NullOr(Schema.Number) },
  HeisenRunDone: { payload: Schema.Unknown },
  SplitActionClicked: { action: Schema.Literals(["init", "partition", "resolve", "rewind"]) },
  SplitActionDone: { payload: Schema.Unknown },
  DetonatePayloadChanged: { payload: Schema.String },
  DetonateRunClicked: {},
  DetonateRunDone: { payload: Schema.Unknown },
  SwarmFieldChanged: { side: Schema.Literals(["a", "b"]), value: Schema.String },
  SwarmRunClicked: {},
  SwarmRunDone: { payload: Schema.Unknown },
  LlmPromptChanged: { prompt: Schema.String },
  LlmRunClicked: {},
  LlmRunDone: { payload: Schema.Unknown },
  TccSourceChanged: { source: Schema.String },
  TccRunClicked: {},
  TccRunDone: { payload: Schema.Unknown },
  CadicalPresetChanged: { preset: Schema.Literals(["leaky", "hardened"]) },
  CadicalRunClicked: {},
  CadicalRunDone: { payload: Schema.Unknown },
  NatsMessageChanged: { message: Schema.String },
  NatsRunClicked: {},
  NatsRunDone: { payload: Schema.Unknown },
  XrayCmdChanged: { cmd: Schema.String },
  XrayRunClicked: {},
  XrayRunDone: { payload: Schema.Unknown },
  RedTeamSourceChanged: { source: Schema.String },
  RedTeamRunClicked: {},
  RedTeamRunDone: { payload: Schema.Unknown },
  PolyglotRunClicked: {},
  PolyglotRunDone: { payload: Schema.Unknown },
  AssayRunCycleClicked: {},
  AssayRunCustomClicked: {},
  AssayCodeChanged: { code: Schema.String },
  AssayRunDone: { payload: Schema.Unknown },
  PassportAmountChanged: { amount: Schema.String },
  PassportRunClicked: {},
  PassportRunDone: { payload: Schema.Unknown },
  SemguardRuleChanged: { rule: Schema.String },
  SemguardRunClicked: {},
  SemguardRunDone: { payload: Schema.Unknown },
  GroundingClaimChanged: { text: Schema.String },
  GroundingRunClicked: {},
  GroundingRunDone: { payload: Schema.Unknown },
  ThesisAmountChanged: { amount: Schema.String },
  ThesisViewModeChanged: { mode: Schema.Literals(["human", "agent"]) },
  ThesisRunClicked: {},
  ThesisRunDone: { payload: Schema.Unknown },
  TtRecordClicked: {},
  TtRecordDone: { payload: Schema.Unknown },
  TtStepSelected: { step: Schema.Number },
  TtTakeOverClicked: { step: Schema.Number },
  TtTakeOverDone: { payload: Schema.Unknown },
  TuiLaunchClicked: { mode: Schema.Literals(["tui", "vi"]) },
  TuiSeedDone: { mode: Schema.Literals(["tui", "vi"]), ok: Schema.Boolean },
  TuiHibernateClicked: {},
  TuiHibernateDone: { payload: Schema.Unknown, screenSnapshot: Schema.NullOr(Schema.String) },
  TuiWakeClicked: {},
  TuiWakeDone: { payload: Schema.Unknown },
  MpPeersUpdated: { peers: Schema.Number },
  MpSendDemoClicked: { target: Schema.Literals(["alice", "bob"]) },
  MpForkUniverseClicked: {},
  MpForkUniverseDone: { payload: Schema.Unknown },
  SkinActionClicked: { action: Schema.Literals(["render", "rewrite", "brick", "reset"]) },
  SkinActionDone: { payload: Schema.Unknown },
  GuiLaunchClicked: { appId: Schema.NullOr(Schema.String) },
  GuiStopClicked: {},
  GuiPromptChanged: { value: Schema.String },
  GuiEvolveClicked: { prompt: Schema.NullOr(Schema.String) },
  GuiSourceToggled: {},
  GuiActionDone: { payload: Schema.Unknown },
  GuiStatsUpdated: {
    connected: Schema.Boolean,
    focused: Schema.Boolean,
    width: Schema.Number,
    height: Schema.Number,
    frames: Schema.Number,
    fps: Schema.Number,
    evSent: Schema.Number,
    error: Schema.NullOr(Schema.String),
  },
  ConsoleSelected: { id: Schema.String },
  ConsoleAdded: {},
  ConsoleClosed: { id: Schema.String },
  DrawerOpened: { tab: Schema.NullOr(Schema.Literals(["allowlist", "mounts", "snapshots", "traces", "rail", "doos", "settings"])) },
  AllowlistUrlChanged: { value: Schema.String },
  AllowlistMethodToggled: { method: Schema.String },
  AllowlistHeaderNameChanged: { value: Schema.String },
  AllowlistHeaderValueChanged: { value: Schema.String },
  AllowlistNoteChanged: { value: Schema.String },
  AllowlistRuleSubmitted: {},
  AllowlistRuleToggled: { id: Schema.String, enabled: Schema.Boolean },
  AllowlistRuleDeleted: { id: Schema.String },
  NetRulesUpdated: { payload: Schema.Unknown },
  BoxDisplayToggled: {},
  BoxDisplayLaunchClicked: { appId: Schema.Literals(["hud", "paint", "invaders", "calc", "custom"]) },
  BoxDisplayLaunched: { payload: Schema.Unknown },
  ShareEmailChanged: { value: Schema.String },
  ShareEmailAdded: {},
  ShareEmailRemoved: { email: Schema.String },
  BoxSharesUpdated: { payload: Schema.Unknown },
  SynthPresetSelected: { preset: Schema.String, expr: Schema.String },
  SynthExprChanged: { value: Schema.String },
  SynthRunClicked: {},
  SynthRunDone: { payload: Schema.Unknown },
  KpatchRunClicked: {},
  KpatchRunDone: { payload: Schema.Unknown },
  SaveTreeRunClicked: {},
  SaveTreeRunDone: { payload: Schema.Unknown },
  BrowserFsUrlChanged: { value: Schema.String },
  BrowserFsRunClicked: { url: Schema.NullOr(Schema.String) },
  BrowserFsRunDone: { payload: Schema.Unknown },
  OscFaultSelected: { fault: Schema.String },
  OscRunDone: { payload: Schema.Unknown },
  CamFilterClicked: { filter: Schema.String, frame: Schema.Number },
  CamRunDone: { payload: Schema.Unknown },
  ProofMintClicked: { preset: Schema.String },
  ProofMintDone: { payload: Schema.Unknown },
  ProofVerifyClicked: { hash: Schema.String },
  ProofVerifyDone: { payload: Schema.Unknown },
  TracesRunClicked: { mode: Schema.String },
  TracesRunDone: { payload: Schema.Unknown },
  V8PresetSelected: { preset: Schema.String, code: Schema.String },
  V8CodeChanged: { value: Schema.String },
  V8RunClicked: {},
  V8RunDone: { payload: Schema.Unknown },
  NavigatedExplore: {},
  NavigatedDemo: {},
  SketchAction: { action: Schema.String, arg: Schema.String },
  HomeFeedTabSelected: { tab: Schema.Literals(["community", "starred", "official"]) },
  HomeBoxFilterChanged: { query: Schema.String },
  NavigatedProfile: { handle: Schema.String },
  NavigatedAccount: {},
  NavigatedRepo: { box: Schema.String, owner: Schema.optional(Schema.NullOr(Schema.String)) },
  SporeLiveEventReceived: {
    box: Schema.String,
    eventType: Schema.String,
    path: Schema.String,
    step: Schema.Number,
  },
  ShellActionTriggered: { action: Schema.String, arg: Schema.String },
  ShellCopyClicked: { key: Schema.String, text: Schema.String },
  NavigatedCell: {},
  NavigatedOffline: {},
  NavigatedAdmin: {},
  AdminRefreshClicked: {},
  AdminLoaded: { status: Schema.Number, payload: Schema.Unknown, error: Schema.NullOr(Schema.String) },
  AdminTabSelected: { tab: Schema.Literals(["overview", "boxes", "storage", "telemetry", "community"]) },
  AdminBoxFilterSelected: { filter: Schema.Literals(["all", "user", "lab", "public", "private"]) },
  AdminBoxQueryChanged: { query: Schema.String },
  AdminCopied: { key: Schema.String, text: Schema.String },
  DemoModeChanged: { mode: Schema.Literals(["normal", "redteam"]) },
  DemoTaskChanged: { task: Schema.String },
  DemoRunClicked: {},
  DemoRunDone: { payload: Schema.Unknown, error: Schema.NullOr(Schema.String) },
  DemoSnippetLangChanged: { lang: Schema.Literals(["curl", "sdk"]) },
  DemoCopied: { key: Schema.String, text: Schema.String },
  WaveFieldChanged: { field: Schema.String, value: Schema.String },
  WaveActionTriggered: { action: Schema.String, arg: Schema.String },
  WaveActionDone: { action: Schema.String, arg: Schema.String, payload: Schema.Unknown },
});

type AppMessage = typeof AppMessage.Type;

const applyThemeDom = (theme: Theme) => {
  const root = document.documentElement;
  if (theme === "dark") {root.classList.add("dark");}
  else {root.classList.remove("dark");}
  syncCloudtermTheme();
  try {
    localStorage.setItem("spore-theme", theme);
  } catch {}
};

const parseRoute = (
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
  if (clean.startsWith("/spore/")) {
    const slug = decodeURIComponent(clean.slice("/spore/".length));
    if (slug === "regret-button") {
      return { page: "labs", docSlug: "install", box: null, tab: "console", lab: "regret", owner: "spore" };
    }
    if (slug === "mcp-crash-test") {
      return { page: "labs", docSlug: "install", box: null, tab: "console", lab: "crash", owner: "spore" };
    }
    if (slug === "tool-shed") {
      return { page: "labs", docSlug: "install", box: null, tab: "console", lab: "shed", owner: "spore" };
    }
    if (validLabs.has(slug as ActiveLabId)) {
      return { page: "labs", docSlug: "install", box: null, tab: "console", lab: slug as ActiveLabId, owner: "spore" };
    }
    const cleanBox = (params.get("box") || slug).replaceAll(/[^a-zA-Z0-9._-]/g, "");
    if (cleanBox.startsWith("lab-")) {
      const maybeLab = cleanBox.slice("lab-".length) as ActiveLabId;
      if (validLabs.has(maybeLab)) {
        return { page: "labs", docSlug: "install", box: null, tab: "console", lab: maybeLab, owner: "spore" };
      }
      return { page: "repo", docSlug: "install", box: cleanBox, tab: "console", lab: null, owner: "spore" };
    }
    return { page: "repo", docSlug: "install", box: cleanBox || slug, tab: "console", lab: null, owner: "spore" };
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

const syncDocumentTitle = (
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

const pushRouteUrl = (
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

const RunDemoVerifiedCmd = Command.make(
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

const LoadAdminOverviewCmd = Command.make("LoadAdminOverviewCmd", {}, () =>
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

const LoadBoxStatusCmd = Command.make("LoadBoxStatusCmd", { args: { box: Schema.String } }, ({ box }) =>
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

const UpdateBoxSharesCmd = Command.make(
  "UpdateBoxSharesCmd",
  { args: { box: Schema.String, sharedWith: Schema.Array(Schema.String) } },
  ({ box, sharedWith }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch(`/api/boxes/${encodeURIComponent(box)}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sharedWith }),
        });
        const payload = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
        return AppMessage.BoxSharesUpdated({ payload });
      } catch (error) {
        return AppMessage.BoxSharesUpdated({ payload: { ok: false, error: String(error) } });
      }
    })
);

const LaunchBoxDisplayCmd = Command.make(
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

const RunSynthCmd = Command.make(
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

const RunKpatchCmd = Command.make("RunKpatchCmd", {}, () =>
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

const RunSaveTreeCmd = Command.make("RunSaveTreeCmd", {}, () =>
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

const RunBrowserFsCmd = Command.make(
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

const RunOscilloscopeCmd = Command.make(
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

const RunCamCmd = Command.make(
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

const RunProofMintCmd = Command.make(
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

const RunProofVerifyCmd = Command.make(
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

const LoadProofHashCmd = Command.make(
  "LoadProofHashCmd",
  { args: { hash: Schema.String } },
  ({ hash }) =>
    Effect.promise(async () => {
      const payload = await fetchLabJson(`/api/proof/${encodeURIComponent(hash)}`, { method: "GET" }, "Load Proof");
      return AppMessage.ProofMintDone({ payload });
    })
);

const RunTracesShowcaseCmd = Command.make(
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

const RunV8SidecarCmd = Command.make(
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

const EnableAddonCmd = Command.make(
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
          const res = await fetch(`/api/repo/mount${q}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ repo: "acoyfellow/spore" }),
          });
          const data = await res.json();
          return AppMessage.AddonActionDone({
            notice: data?.ok
              ? `Mounted acoyfellow/spore at /repo (${data.files || 0} files, 0 bytes cloned).`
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

const ProvisionNewBoxAddonsCmd = Command.make(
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
  ({ box, addonR2, addonCfDocs, addonRepo, addonWarm }) =>
    Effect.promise(async () => {
      const q = `?box=${encodeURIComponent(box)}`;
      const tasks: Array<Promise<unknown>> = [];
      if (addonCfDocs) {
        tasks.push(
          fetch(`/api/mcpfs/mount${q}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ name: "cfdocs", url: "https:" + "//docs.mcp.cloudflare.com/mcp" }),
          }).catch(() => {})
        );
      }
      if (addonRepo) {
        tasks.push(
          fetch(`/api/repo/mount${q}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ repo: "acoyfellow/spore" }),
          }).catch(() => {})
        );
      }
      if (addonWarm) {
        tasks.push(
          fetch(`/api/bins/warm${q}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ names: ["micropython", "rg"] }),
          }).catch(() => {})
        );
      }
      if (addonR2) {
        tasks.push(
          fetch(`/api/exec${q}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ cmd: String.raw`printf 'ready\n' > /mnt/r2/readme.txt` }),
          }).catch(() => {})
        );
      }
      if (tasks.length) {await Promise.all(tasks);}
      return AppMessage.AddonActionDone({ notice: tasks.length ? "Add-ons provisioned." : "" });
    })
);

const TakeSnapshotCmd = Command.make("TakeSnapshotCmd", { args: { box: Schema.String } }, ({ box }) =>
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

const RestoreSnapshotCmd = Command.make(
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

const LoadAuthAndBoxesCmd = Command.make("LoadAuthAndBoxesCmd", {}, () =>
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

const LoadBoxMetaCmd = Command.make("LoadBoxMetaCmd", { args: { box: Schema.String } }, ({ box }) =>
  Effect.promise(async () => {
    try {
      const res = await fetch(`/api/boxes/${encodeURIComponent(box)}`, { credentials: "same-origin" });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (res.status === 401 || res.status === 403) {
        return AppMessage.BoxMetaLoaded({
          payload: {
            box,
            denied: {
              status: res.status,
              error: String(data.error || "This box is private. Sign in with Cloudflare to access it."),
            },
          },
        });
      }
      if (res.ok && data.box) {
        return AppMessage.BoxMetaLoaded({ payload: { box, meta: data.box, denied: null } });
      }
      return AppMessage.BoxMetaLoaded({ payload: { box, meta: null, denied: null } });
    } catch {
      return AppMessage.BoxMetaLoaded({ payload: { box, meta: null, denied: null } });
    }
  })
);

const CreateBoxServerCmd = Command.make(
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

const UpdateBoxVisibilityCmd = Command.make(
  "UpdateBoxVisibilityCmd",
  { args: { box: Schema.String, visibility: Schema.Literals(["private", "public"]) } },
  ({ box, visibility }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch(`/api/boxes/${encodeURIComponent(box)}`, {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ visibility }),
        });
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        return AppMessage.BoxVisibilityUpdated({ payload: { ok: res.ok, ...data } });
      } catch (error) {
        return AppMessage.BoxVisibilityUpdated({ payload: { ok: false, error: String(error) } });
      }
    })
);

const LogoutCmd = Command.make("LogoutCmd", {}, () =>
  Effect.promise(async () => {
    await fetch("/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => {});
    return AppMessage.LogoutDone();
  })
);

const DestroyBoxApiCmd = Command.make("DestroyBoxApiCmd", { args: { box: Schema.String } }, ({ box }) =>
  Effect.promise(async () => {
    const delRes = await fetch(`/api/boxes/${encodeURIComponent(box)}`, {
      method: "DELETE",
      credentials: "same-origin",
    }).catch(() => null);
    if (!delRes || delRes.status === 404) {
      await fetch(`/api/reset?box=${encodeURIComponent(box)}&wipe=1`, { method: "POST" }).catch(() => {});
    }
    return Component.noop;
  })
);

const ForkRegretCmd = Command.make("ForkRegretCmd", { args: { box: Schema.String } }, ({ box }) =>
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

const SettleRegretCmd = Command.make(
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

const RunCrashTestCmd = Command.make("RunCrashTestCmd", { args: { url: Schema.String } }, ({ url }) =>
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

const PublishToolShedCmd = Command.make(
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

const CallToolShedMcpCmd = Command.make(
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

const RunFaultDiskCmd = Command.make("RunFaultDiskCmd", { args: { mode: Schema.String } }, ({ mode }) =>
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

const RunValkeyTimeTravelCmd = Command.make(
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

const RunHeisenbugCmd = Command.make(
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

const RunSplitBrainCmd = Command.make(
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

const RunDetonateCmd = Command.make("RunDetonateCmd", { args: { payload: Schema.String } }, ({ payload }) =>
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

const RunSwarmFsCmd = Command.make(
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

const RunLlmFsCmd = Command.make("RunLlmFsCmd", { args: { prompt: Schema.String } }, ({ prompt }) =>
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

const RunTccCmd = Command.make("RunTccCmd", { args: { source: Schema.String } }, ({ source }) =>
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

const RunCadicalCmd = Command.make("RunCadicalCmd", { args: { preset: Schema.String } }, ({ preset }) =>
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

const RunNatsCmd = Command.make("RunNatsCmd", { args: { message: Schema.String } }, ({ message }) =>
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

const RunXrayCmd = Command.make("RunXrayCmd", { args: { cmd: Schema.String } }, ({ cmd }) =>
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

const RunRedTeamCmd = Command.make("RunRedTeamCmd", { args: { source: Schema.String } }, ({ source }) =>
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

async function fetchLabJson(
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

const RunPolyglotCmd = Command.make("RunPolyglotCmd", {}, () =>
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

const RunAssayCmd = Command.make(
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

const RunThesisCmd = Command.make(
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

const RunPassportCmd = Command.make(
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

const RunSemguardCmd = Command.make(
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

const RunGroundingCmd = Command.make(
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

const ApplyTheme = Command.make("ApplyTheme", { args: { theme: Theme } }, ({ theme }) =>
  Effect.sync(() => {
    applyThemeDom(theme);
    return Component.noop;
  })
);

const PushUrl = Command.make(
  "PushUrl",
  {
    args: {
      page: PageKind,
      docSlug: DocSlugSchema,
      box: Schema.NullOr(Schema.String),
      lab: Schema.optional(Schema.NullOr(ActiveLabSchema)),
      owner: Schema.optional(Schema.NullOr(Schema.String)),
    },
  },
  ({ page, docSlug, box, lab, owner }) =>
    Effect.sync(() => {
      pushRouteUrl(page, docSlug, box, lab ?? null, owner ?? null);
      return Component.noop;
    })
);

const SyncTitle = Command.make(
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

const CopyTextCmd = Command.make("CopyTextCmd", { args: { text: Schema.String } }, ({ text }) =>
  Effect.promise(async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {}
    return Component.noop;
  })
);

const ClearDocCopyCmd = Command.make("ClearDocCopyCmd", {}, () =>
  Effect.sleep("1600 millis").pipe(Effect.as(AppMessage.DocCopyCleared()))
);

const RunStarterCmd = Command.make("RunStarterCmd", { args: { key: Schema.String, cmd: Schema.String } }, ({ key, cmd }) =>
  Effect.sync(() => {
    dispatchSporeCommand(key, cmd);
    return Component.noop;
  })
);

const SendTermKeyCmd = Command.make("SendTermKeyCmd", { args: { key: Schema.String, seq: Schema.String } }, ({ key, seq }) =>
  Effect.sync(() => {
    sendSporeKey(key, seq);
    return Component.noop;
  })
);

const AdjustTermFontCmd = Command.make(
  "AdjustTermFontCmd",
  { args: { key: Schema.String, delta: Schema.Number } },
  ({ key, delta }) =>
    Effect.sync(() => {
      adjustSporeFontSize(key, delta);
      return Component.noop;
    })
);

const ResetBoxCmd = Command.make(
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

const ClearResetFeedbackCmd = Command.make("ClearResetFeedbackCmd", {}, () =>
  Effect.sleep("1800 millis").pipe(Effect.as(AppMessage.ResetFeedbackCleared()))
);

const HistoryListener = Mount.makeStream("HistoryListener", {}, () =>
  Stream.callback<AppMessage>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const onPop = () => {
          const next = parseRoute(location.pathname, location.search);
          window.scrollTo({ top: 0, left: 0, behavior: "instant" });
          Queue.offerUnsafe(queue, AppMessage.HistoryPopped(next));
        };
        window.addEventListener("popstate", onPop);
        return () => window.removeEventListener("popstate", onPop);
      }),
      (stop) => Effect.sync(stop)
    ).pipe(Effect.andThen(Effect.never))
  )
);

const EmbeddedPtyMount = Mount.makeStream(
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

const DisplayCanvasMount = Mount.makeStream(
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

const RunGuiLabCmd = Command.make(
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

const CreateNetRuleCmd = Command.make(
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

const ToggleNetRuleCmd = Command.make(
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

const DeleteNetRuleCmd = Command.make(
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

const RunTtRecordCmd = Command.make("RunTtRecordCmd", { args: { box: Schema.String } }, ({ box }) =>
  Effect.promise(async () => {
    const res = await fetch("/api/lab/timetravel/record?box=" + encodeURIComponent(box), { method: "POST" });
    const payload = await res.json().catch(() => ({ ok: false, error: "Invalid JSON" }));
    return AppMessage.TtRecordDone({ payload });
  })
);

const RunTtTakeOverCmd = Command.make(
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

const RunTuiSeedCmd = Command.make(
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

const RunTuiHibernateCmd = Command.make("RunTuiHibernateCmd", { args: { box: Schema.String } }, ({ box }) =>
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

const RunTuiWakeCmd = Command.make(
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

const SendMpDemoCmd = Command.make(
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

const RunMpForkCmd = Command.make("RunMpForkCmd", { args: { fromBox: Schema.String } }, ({ fromBox }) =>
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

const RunSkinActionCmd = Command.make(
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

const RunWaveActionCmd = Command.make(
  "RunWaveActionCmd",
  {
    args: {
      action: Schema.String,
      arg: Schema.String,
      waveHub: Schema.Unknown,
      activeBox: Schema.NullOr(Schema.String),
    },
  },
  ({ action, arg, waveHub, activeBox }) =>
    Effect.promise(async () => {
      const payload = await runWaveActionAsync(action, arg, waveHub as WaveHubState, activeBox);
      return AppMessage.WaveActionDone({ action, arg, payload });
    })
);

const SporeTerminal = Mount.makeStream(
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

const SporeEventsMount = Mount.makeStream(
  "SporeEventsMount",
  { args: { box: Schema.String } },
  (_node: HTMLElement, args) =>
    Stream.callback<AppMessage>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() =>
          attachSporeEventsSocket(args.box, (ev) => {
            Queue.offerUnsafe(
              queue,
              AppMessage.SporeLiveEventReceived({
                box: ev.box,
                eventType: ev.type,
                path: ev.path ?? "",
                step: typeof ev.step === "number" ? ev.step : -1,
              })
            );
          })
        ),
        (detach) => Effect.sync(detach)
      ).pipe(Effect.andThen(Effect.never))
    )
);

const SporeApp = Html.component({
  name: "SporeApp",
  props: AppProps,
  model: AppModel,
  message: AppMessage,
}).make({
  init: ($) => {
    const boot = ($.props.initialBoot as ServerBootPayload | null) || null;
    const hydratedAuth = Boolean(boot?.auth?.loaded);
    const initialAuth: AuthState = hydratedAuth && boot?.auth ? boot.auth : INITIAL_AUTH_STATE;
    const initialBoxes: ReadonlyArray<SavedBox> = Array.isArray(boot?.boxes) ? boot.boxes : [];
    const initialBoxMeta: SavedBox | null =
      boot?.boxMeta ??
      ($.props.initialBox
        ? initialBoxes.find((b) => b.name === $.props.initialBox || b.id === $.props.initialBox) || null
        : null);
    const initialBoxAccessError = boot?.boxAccessError ?? null;
    const base = $.set({
      theme: $.props.initialTheme,
      page: $.props.initialPage,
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
      waveHub: INITIAL_WAVE_HUB_STATE,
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
      sketch: INITIAL_SKETCH_STATE,
      shell: resetSporeShellForBox(
        $.props.initialLab ? resolveLabBoxName($.props.initialLab) : $.props.initialBox || ""
      ),
      repoOwner: $.props.initialOwner,
      homeFeedTab: "official",
      homeBoxFilter: "",
    });
    if ($.props.initialPage === "box" && $.props.initialBox) {
      if (hydratedAuth) {
        return initialBoxAccessError ? base : base.run(LoadBoxStatusCmd.make({ box: $.props.initialBox }));
      }
      return base.run(
        LoadAuthAndBoxesCmd.make({}),
        LoadBoxMetaCmd.make({ box: $.props.initialBox }),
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
      const sporeHub = applyWaveFieldChange(INITIAL_WAVE_HUB_STATE, "community.scope", "spore");
      const busyHub = markWaveBusy(sporeHub, "community.load", "");
      const next = base.set({ ...base.model, page: "explore", activeLab: null, waveHub: busyHub });
      const cmd = RunWaveActionCmd.make({ action: "community.load", arg: "", waveHub: busyHub, activeBox: null });
      return hydratedAuth ? next.run(cmd) : next.run(LoadAuthAndBoxesCmd.make({}), cmd);
    }
    if ($.props.initialPage === "explore") {
      const hub = INITIAL_WAVE_HUB_STATE;
      return hydratedAuth
        ? base.run(RunWaveActionCmd.make({ action: "community.load", arg: "", waveHub: hub, activeBox: null }))
        : base.run(
            LoadAuthAndBoxesCmd.make({}),
            RunWaveActionCmd.make({ action: "community.load", arg: "", waveHub: hub, activeBox: null })
          );
    }
    if ($.props.initialPage === "cell") {
      const hub = INITIAL_WAVE_HUB_STATE;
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
        const hub = markWaveBusy(INITIAL_WAVE_HUB_STATE, "profile.load", handle);
        const next = base.set({ ...base.model, waveHub: hub });
        const cmd = RunWaveActionCmd.make({ action: "profile.load", arg: handle, waveHub: hub, activeBox: null });
        return hydratedAuth ? next.run(cmd) : next.run(LoadAuthAndBoxesCmd.make({}), cmd);
      }
      return hydratedAuth ? base : base.run(LoadAuthAndBoxesCmd.make({}));
    }
    if ($.props.initialPage === "profile" && $.props.initialBox) {
      const hub = markWaveBusy(INITIAL_WAVE_HUB_STATE, "profile.load", $.props.initialBox);
      const next = base.set({ ...base.model, waveHub: hub });
      const cmd = RunWaveActionCmd.make({ action: "profile.load", arg: $.props.initialBox, waveHub: hub, activeBox: null });
      return hydratedAuth ? next.run(cmd) : next.run(LoadAuthAndBoxesCmd.make({}), cmd);
    }
    if ($.props.initialPage === "repo" && $.props.initialBox) {
      const hub = markWaveBusy(INITIAL_WAVE_HUB_STATE, "repo.load", $.props.initialBox);
      const next = base.set({ ...base.model, waveHub: hub });
      const cmd = RunWaveActionCmd.make({ action: "repo.load", arg: $.props.initialBox, waveHub: hub, activeBox: $.props.initialBox });
      return hydratedAuth
        ? next.run(cmd, LoadBoxMetaCmd.make({ box: $.props.initialBox }))
        : next.run(LoadAuthAndBoxesCmd.make({}), LoadBoxMetaCmd.make({ box: $.props.initialBox }), cmd);
    }
    if ($.props.initialPage === "home") {
      const hub = INITIAL_WAVE_HUB_STATE;
      const feedCmd = RunWaveActionCmd.make({ action: "community.load", arg: "", waveHub: hub, activeBox: null });
      return hydratedAuth ? base.run(feedCmd) : base.run(LoadAuthAndBoxesCmd.make({}), feedCmd);
    }
    return hydratedAuth ? base : base.run(LoadAuthAndBoxesCmd.make({}));
  },
  update: ($, message) =>
    AppMessage.match(message, {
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
        const ownerHandle =
          authUser?.handle ||
          authUser?.email?.split("@")[0].toLowerCase().replaceAll(/[^a-z0-9-]+/g, "-") ||
          "spore";
        const boxes = upsertBoxInList($.model.boxes as ReadonlyArray<SavedBox>, optimistic);
        const nextHub = markWaveBusy($.model.waveHub as WaveHubState, "repo.load", name);
        return $.set({
          ...$.model,
          page: "repo",
          box: name,
          repoOwner: ownerHandle,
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
          RunWaveActionCmd.make({ action: "repo.load", arg: name, waveHub: nextHub, activeBox: name })
        );
      },
      HistoryPopped: ({ page, docSlug, box, tab, lab }) => {
        const boxes = $.model.boxes as ReadonlyArray<SavedBox>;
        const found = box ? boxes.find((b) => b.name === box || b.id === box) : null;
        const next = $.set({
          ...$.model,
          page,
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
          sessionEpoch: box !== $.model.box ? $.model.sessionEpoch + 1 : $.model.sessionEpoch,
        });
        return page === "box" && box
          ? next.run(SyncTitle.make({ page, docSlug, box, lab }), LoadBoxStatusCmd.make({ box }))
          : next.run(SyncTitle.make({ page, docSlug, box, lab }));
      },
      ToggledTheme: () => {
        const next: Theme = $.model.theme === "dark" ? "light" : "dark";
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
      SwitchedBox: ({ name }) => {
        const boxes = $.model.boxes as ReadonlyArray<SavedBox>;
        const found = boxes.find((b) => b.name === name) || null;
        const authUser = ($.model.auth as AuthState).user;
        const ownerHandle =
          (found?.canManage
            ? authUser?.handle || authUser?.email?.split("@")[0].toLowerCase().replaceAll(/[^a-z0-9-]+/g, "-")
            : null) ||
          $.model.repoOwner ||
          "spore";
        const nextHub = markWaveBusy($.model.waveHub as WaveHubState, "repo.load", name);
        return $.set({
          ...$.model,
          page: "repo",
          box: name,
          repoOwner: ownerHandle,
          shell: resetSporeShellForBox(name, $.model.shell as SporeShellState),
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
          LoadBoxMetaCmd.make({ box: name }),
          RunWaveActionCmd.make({ action: "repo.load", arg: name, waveHub: nextHub, activeBox: name })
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
          shell: resetSporeShellForBox(targetBox, $.model.shell as SporeShellState),
          boxMeta: null,
          boxAccessError: null,
          tab: "console",
          pendingCmd: cmd,
          sessionEpoch: $.model.sessionEpoch + 1,
          waveHub: nextHub,
        }).run(
          PushUrl.make({ page: "repo", docSlug: "install", box: targetBox, owner: "spore" }),
          LoadBoxMetaCmd.make({ box: targetBox }),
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
        const cleanName = f.name.trim().toLowerCase().replaceAll(/[^a-z0-9._-]/g, "") || randomBoxName();
        const img = STARTER_IMAGES.find((i) => i.id === f.image) || STARTER_IMAGES[0];
        const ownerHandle =
          auth.user?.handle ||
          auth.user?.email?.split("@")[0].toLowerCase().replaceAll(/[^a-z0-9-]+/g, "-") ||
          "spore";
        const optimistic: SavedBox = {
          name: cleanName,
          image: f.image,
          visibility: f.visibility,
          canManage: true,
          accessRole: "owner",
          createdAt: new Date().toISOString(),
        };
        const boxes = upsertBoxInList($.model.boxes as ReadonlyArray<SavedBox>, optimistic);
        const nextHub = markWaveBusy($.model.waveHub as WaveHubState, "repo.load", cleanName);
        return $.set({
          ...$.model,
          page: "repo",
          box: cleanName,
          repoOwner: ownerHandle,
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
          PushUrl.make({ page: "repo", docSlug: "install", box: cleanName }),
          ProvisionNewBoxAddonsCmd.make({
            box: cleanName,
            addonR2: f.addonR2,
            addonCfDocs: f.addonCfDocs,
            addonRepo: f.addonRepo,
            addonWarm: f.addonWarm,
          }),
          RunWaveActionCmd.make({ action: "repo.load", arg: cleanName, waveHub: nextHub, activeBox: cleanName }),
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
        if (!$.model.box) {return $;}
        const target = $.model.box;
        const boxes = removeBoxFromList($.model.boxes as ReadonlyArray<SavedBox>, target);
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
          DestroyBoxApiCmd.make({ box: target }),
          PushUrl.make({ page: "home", docSlug: "install", box: null })
        );
      },
      AuthStateLoaded: ({ payload }) => {
        const p = payload as { auth?: AuthState; boxes?: Array<SavedBox> };
        const nextBoxes = Array.isArray(p.boxes) ? p.boxes : [];
        const currentMeta = $.model.box
          ? nextBoxes.find((b) => b.name === $.model.box || b.id === $.model.box) || ($.model.boxMeta as SavedBox | null)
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
          boxMeta: $.model.box === p.box.name ? p.box : $.model.boxMeta,
        });
      },
      BoxMetaLoaded: ({ payload }) => {
        const p = payload as { box?: string; meta?: SavedBox | null; denied?: { status: number; error: string } | null };
        if (p.box && $.model.box && p.box !== $.model.box) {return $;}
        return $.set({
          ...$.model,
          boxMeta: p.meta ?? $.model.boxMeta,
          boxAccessError: p.denied ?? null,
        });
      },
      BoxVisibilityClicked: ({ visibility }) => {
        if (!$.model.box) {return $;}
        return $.set({ ...$.model, visibilitySaving: true }).run(
          UpdateBoxVisibilityCmd.make({ box: $.model.box, visibility })
        );
      },
      BoxVisibilityUpdated: ({ payload }) => {
        const p = payload as { ok?: boolean; box?: SavedBox };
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
        if (!$.model.box || !meta) {return $.set($.model);}
        if (!email || !email.includes("@") || !email.includes(".")) {
          return $.set({ ...$.model, shareError: "Enter a valid email address." });
        }
        const cur = Array.isArray(meta.sharedWith) ? meta.sharedWith : [];
        if (cur.includes(email)) {
          return $.set({ ...$.model, shareEmailInput: "", shareError: null });
        }
        const nextList = [...cur, email];
        return $.set({ ...$.model, shareBusy: true, shareError: null }).run(
          UpdateBoxSharesCmd.make({ box: $.model.box, sharedWith: nextList })
        );
      },
      ShareEmailRemoved: ({ email }) => {
        const meta = $.model.boxMeta as SavedBox | null;
        if (!$.model.box || !meta) {return $.set($.model);}
        const cur = Array.isArray(meta.sharedWith) ? meta.sharedWith : [];
        const nextList = cur.filter((e) => e !== email);
        return $.set({ ...$.model, shareBusy: true, shareError: null }).run(
          UpdateBoxSharesCmd.make({ box: $.model.box, sharedWith: nextList })
        );
      },
      BoxSharesUpdated: ({ payload }) => {
        const p = payload as Record<string, unknown>;
        if (!p?.ok || !p.box) {
          return $.set({
            ...$.model,
            shareBusy: false,
            shareError: String(p?.error || "Failed to update collaborators"),
          });
        }
        const updated = p.box as SavedBox;
        const nextBoxes = ($.model.boxes as Array<SavedBox>).map((b) => (b.name === updated.name ? updated : b));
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
        $.set({ ...$.model, sketch: reduceSketchState($.model.sketch as SketchState, action, arg) }),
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
        const nextHub = markWaveBusy($.model.waveHub as WaveHubState, "profile.load", handle);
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
        const boxes = $.model.boxes as ReadonlyArray<SavedBox>;
        const found = boxes.find((b) => b.name === box) || null;
        const authUser = ($.model.auth as AuthState).user;
        const resolvedOwner =
          owner ||
          (found?.canManage
            ? authUser?.handle || authUser?.email?.split("@")[0].toLowerCase().replaceAll(/[^a-z0-9-]+/g, "-")
            : null) ||
          "spore";
        const nextHub = markWaveBusy($.model.waveHub as WaveHubState, "repo.load", box);
        return $.set({
          ...$.model,
          page: "repo",
          box,
          boxMeta: found,
          repoOwner: resolvedOwner,
          shell: resetSporeShellForBox(box, $.model.shell as SporeShellState),
          switcherOpen: false,
          waveHub: nextHub,
        }).run(
          PushUrl.make({ page: "repo", docSlug: "install", box, owner: resolvedOwner }),
          LoadBoxMetaCmd.make({ box }),
          RunWaveActionCmd.make({ action: "repo.load", arg: box, waveHub: nextHub, activeBox: box })
        );
      },
      SporeLiveEventReceived: ({ box, eventType }) => {
        const curShell = $.model.shell as SporeShellState;
        if (eventType === "connected") {
          return $.set({ ...$.model, shell: reduceSporeShellState(curShell, "ws-connected") });
        }
        if (eventType === "disconnected") {
          return $.set({ ...$.model, shell: reduceSporeShellState(curShell, "ws-disconnected") });
        }
        if (eventType === "files_changed" || eventType === "step_changed" || eventType === "snapshot_changed") {
          const bumped = reduceSporeShellState(curShell, "display-bump");
          const curHub = $.model.waveHub as WaveHubState;
          return $.set({ ...$.model, shell: bumped }).run(
            RunWaveActionCmd.make({ action: "repo.load", arg: box, waveHub: curHub, activeBox: box })
          );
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
          nextShell.stage.kind !== "display"
            ? nextShell.stage.path
            : null;
        const cleanWants = wantsFile ? wantsFile.replace(/^\/+/, "") : null;
        const cleanSelected = (curHub.repo.selectedPath || "").replace(/^\/+/, "");
        if (cleanWants && activeBox && (cleanSelected !== cleanWants || curHub.repo.fileContent === null)) {
          const busyHub = markWaveBusy(curHub, "repo.open", cleanWants);
          return $.set({ ...$.model, shell: nextShell, waveHub: busyHub }).run(
            RunWaveActionCmd.make({ action: "repo.open", arg: cleanWants, waveHub: busyHub, activeBox })
          );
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
        const nextHub = applyWaveFieldChange($.model.waveHub as WaveHubState, field, value);
        if (field === "community.sort") {
          const busyHub = markWaveBusy(nextHub, "community.load", "");
          return $.set({ ...$.model, waveHub: busyHub }).run(
            RunWaveActionCmd.make({ action: "community.load", arg: "", waveHub: busyHub, activeBox: $.model.box })
          );
        }
        return $.set({ ...$.model, waveHub: nextHub });
      },
      WaveActionTriggered: ({ action, arg }) => {
        const nextHub = markWaveBusy($.model.waveHub as WaveHubState, action, arg);
        return $.set({ ...$.model, waveHub: nextHub }).run(
          RunWaveActionCmd.make({ action, arg, waveHub: nextHub, activeBox: $.model.box })
        );
      },
      WaveActionDone: ({ action, arg, payload }) => {
        const p = (payload || {}) as Record<string, unknown>;
        const nextHub = applyWaveActionResult($.model.waveHub as WaveHubState, action, arg, p);
        if (action === "profile.save" && p.ok && p.profile && typeof p.profile === "object") {
          const savedHandle = String((p.profile as Record<string, unknown>).handle || "");
          const auth = $.model.auth as AuthState;
          const nextAuth =
            savedHandle && auth.user && savedHandle !== "spore"
              ? { ...auth, user: { ...auth.user, handle: savedHandle } }
              : auth;
          if (savedHandle && $.model.page === "profile" && savedHandle !== $.model.box) {
            return $.set({ ...$.model, auth: nextAuth, box: savedHandle, waveHub: nextHub }).run(
              PushUrl.make({ page: "profile", docSlug: "install", box: savedHandle })
            );
          }
          return $.set({ ...$.model, auth: nextAuth, waveHub: nextHub });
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
          const openPath = curShell.stage.kind === "display" ? "" : curShell.stage.path.replace(/^\/+/, "");
          const closedOverlay = reduceSporeShellState(curShell, "close-overlay");
          const nextShell = openPath === deletedPath ? reduceSporeShellState(closedOverlay, "stage-display") : closedOverlay;
          return $.set({ ...$.model, shell: nextShell, waveHub: nextHub });
        }
        if (action === "community.fork" && p.ok && typeof p.target === "string") {
          const authUser = ($.model.auth as AuthState).user;
          const ownerFromResp = typeof p.ownerHandle === "string" && p.ownerHandle.trim() ? p.ownerHandle.trim() : null;
          const resolvedOwner =
            ownerFromResp ||
            authUser?.handle ||
            authUser?.email?.split("@")[0].toLowerCase().replaceAll(/[^a-z0-9-]+/g, "-") ||
            "spore";
          const nextRepoHub = markWaveBusy(nextHub, "repo.load", p.target);
          const nextState = $.set({
            ...$.model,
            waveHub: nextRepoHub,
            page: "repo",
            box: p.target,
            repoOwner: resolvedOwner,
            shell: resetSporeShellForBox(p.target, $.model.shell as SporeShellState),
            sessionEpoch: $.model.sessionEpoch + 1,
          });
          return authUser
            ? nextState.run(
                PushUrl.make({ page: "repo", docSlug: "install", box: p.target, owner: resolvedOwner }),
                RunWaveActionCmd.make({ action: "repo.load", arg: p.target, waveHub: nextRepoHub, activeBox: p.target }),
                LoadBoxMetaCmd.make({ box: p.target }),
                LoadAuthAndBoxesCmd.make({})
              )
            : nextState.run(
                PushUrl.make({ page: "repo", docSlug: "install", box: p.target, owner: resolvedOwner }),
                RunWaveActionCmd.make({ action: "repo.load", arg: p.target, waveHub: nextRepoHub, activeBox: p.target })
              );
        }
        return $.set({ ...$.model, waveHub: nextHub });
      },
    }),
  view: (h, model) => {
    const typed = model as AppModel;
    const sharedNav = {
      auth: typed.auth,
      boxes: typed.boxes,
      switcherOpen: typed.switcherOpen,
      switcherQuery: typed.switcherQuery,
      onHome: () => AppMessage.NavigatedHome(),
      onToggleSwitcher: () => AppMessage.ToggledSwitcher(),
      onCloseSwitcher: () => AppMessage.ClosedSwitcher(),
      onSwitcherQuery: (query: string) => AppMessage.SwitcherQueryChanged({ query }),
      onSelectBox: (name: string) => AppMessage.SwitchedBox({ name }),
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

    return h.div
      .key("spore-app-shell")
      .onMount(HistoryListener())
      .children(
        typed.page === "new"
          ? renderCreateBox(h, {
              ...sharedNav,
              form: typed.createForm,
              onSelectRuntime: (runtime: SporeRuntimeId) => AppMessage.FormRuntimeSelected({ runtime }),
              onSelectVisibility: (visibility: "private" | "public") => AppMessage.FormVisibilitySelected({ visibility }),
              onSelectImage: (image: StarterImageId) => AppMessage.FormImageSelected({ image }),
              onToggleAddon: (key) => AppMessage.FormAddonToggled({ key }),
              onNameChange: (name: string) => AppMessage.FormNameChanged({ name }),
              onSubmit: () => AppMessage.FormSubmitted(),
              onCancel: () => AppMessage.NavigatedHome(),
            })
          : typed.page === "labs"
            ? renderLabsView(h, {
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
                    .onMount(SporeEventsMount({ box: boxName }))
                    .children(""),
                onWaveAction: (action: string, arg = "") => AppMessage.WaveActionTriggered({ action, arg }),
                onWaveField: (field: string, value: string) => AppMessage.WaveFieldChanged({ field, value }),
              })
            : typed.page === "explore"
              ? appShell(
                  h,
                  { nav: { ...sharedNav, activeBox: null, activeNav: "explore" }, showFooter: true },
                  renderCommunityFeedView(h, typed.waveHub.community, {
                    onQuery: (v) => AppMessage.WaveFieldChanged({ field: "community.query", value: v }),
                    onSort: (s) => AppMessage.WaveFieldChanged({ field: "community.sort", value: s }),
                    onScope: (scope) => AppMessage.WaveFieldChanged({ field: "community.scope", value: scope }),
                    onCategory: (cat) => AppMessage.WaveFieldChanged({ field: "community.category", value: cat }),
                    onRefresh: () => AppMessage.WaveActionTriggered({ action: "community.load", arg: "" }),
                    onStar: (boxName) => AppMessage.WaveActionTriggered({ action: "community.star", arg: boxName }),
                    onFork: (boxName) => AppMessage.WaveActionTriggered({ action: "community.fork", arg: boxName }),
                    onOpenBox: (boxName) => AppMessage.SwitchedBox({ name: boxName }),
                    onOpenRepo: (boxName) => AppMessage.NavigatedRepo({ box: boxName }),
                    onOpenLab: (id) => AppMessage.SelectedLab({ lab: id }),
                    onOpenProfile: (handle) => AppMessage.NavigatedProfile({ handle }),
                    onCopyGit: (boxName, cloneUrl) => {
                      navigator.clipboard?.writeText(`git clone ${cloneUrl}`).catch(() => {});
                      return AppMessage.WaveFieldChanged({ field: "community.copiedBox", value: boxName });
                    },
                  })
                )
            : typed.page === "account"
              ? appShell(
                  h,
                  { nav: { ...sharedNav, activeBox: null, activeNav: "account" }, showFooter: true },
                  renderAccountView(h, {
                    auth: typed.auth,
                    theme: typed.theme,
                    profile: typed.waveHub.profile,
                    onToggleTheme: () => AppMessage.ToggledTheme(),
                    onFieldChange: (field, value) => AppMessage.WaveFieldChanged({ field: `profile.${field}`, value }),
                    onSaveProfile: () => AppMessage.WaveActionTriggered({ action: "profile.save", arg: "" }),
                    onOpenPublicProfile: (handle) => AppMessage.NavigatedProfile({ handle }),
                    onOpenDocs: () => AppMessage.NavigatedDoc({ slug: "cell" }),
                    onSignOut: () => AppMessage.LogoutClicked(),
                  })
                )
            : typed.page === "repo"
              ? (() => {
                  const activeBox = typed.box || typed.waveHub.repo.box || "default";
                  return renderSporeShellView(h, {
                    meta: {
                      ownerHandle: typed.repoOwner || "spore",
                      displayName: activeBox,
                      boxName: activeBox,
                      title: `${typed.repoOwner || "spore"}/${activeBox}`,
                      summary: "Live Durable Object workspace with nested files, Git Smart HTTP, and multi-tab PTY.",
                      badge: "Durable Object",
                    },
                    shell: typed.shell,
                    repo: typed.waveHub.repo,
                    repoActions,
                    forking: typed.waveHub.community.forkingBox === activeBox,
                    forkError: typed.waveHub.community.error,
                    eventsMount: h.span
                      .key(`events-${activeBox}`)
                      .class("hidden")
                      .onMount(SporeEventsMount({ box: activeBox }))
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
                    displayNode: h.div.class("h-full w-full flex flex-col bg-[var(--sp-base)]").children(
                      h.div.class("h-9 shrink-0 px-3 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-2 text-xs font-mono text-[var(--sp-text-muted)]").children(
                        h.div.class("flex items-center gap-2 min-w-0").children(
                          typed.shell.explorer !== "tree"
                            ? h.button
                                .attr("type", "button")
                                .id("btn-shell-explorer-toggle")
                                .attr("title", "Show files (⌘B)")
                                .attr("aria-label", "Show files")
                                .attr("aria-pressed", "false")
                                .class("inline-flex items-center justify-center w-6 h-6 rounded-md border border-transparent hover:border-[var(--sp-hairline)] hover:bg-[var(--sp-hover)] text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer shrink-0 transition-colors")
                                .on("click", AppMessage.ShellActionTriggered({ action: "toggle-explorer", arg: "" }))
                                .children(fileIcon(h, "w-3.5 h-3.5"))
                            : h.span.class("hidden").children(""),
                          h.span.class("truncate").children(`/app/${activeBox}/`)
                        ),
                        h.a
                          .attr("href", `/app/${encodeURIComponent(activeBox)}/`)
                          .attr("target", "_blank")
                          .attr("rel", "noreferrer")
                          .class("inline-flex items-center min-h-[26px] px-2 rounded-md text-[var(--sp-accent)] hover:bg-[var(--sp-hover)] hover:underline shrink-0")
                          .children("Open ↗")
                      ),
                      h.iframe
                        .key(`app-${activeBox}-${typed.shell.displayRev}`)
                        .attr("src", `/app/${encodeURIComponent(activeBox)}/?rev=${typed.shell.displayRev}&scout=1`)
                        .attr("title", `Live app for ${activeBox}`)
                        .class("flex-1 w-full border-0 bg-[var(--sp-base)]")
                        .children("")
                    ),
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
                  renderPublicProfileView(h, typed.waveHub.profile, {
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
                      navigator.clipboard?.writeText(`${origin}/${encodeURIComponent(handle)}`).catch(() => {});
                      return AppMessage.WaveFieldChanged({ field: "profile.copiedLink", value: "1" });
                    },
                    onTogglePin: (boxName) => AppMessage.WaveActionTriggered({ action: "profile.togglePin", arg: boxName }),
                    onToggleBoxVisibility: (boxName, nextVis) =>
                      AppMessage.WaveActionTriggered({ action: "profile.toggleVisibility", arg: `${boxName}:${nextVis}` }),
                    onNewBox: () => AppMessage.NavigatedNew(),
                    onOpenRepo: (boxName) => AppMessage.NavigatedRepo({ box: boxName }),
                    onOpenLab: (id) => AppMessage.SelectedLab({ lab: id }),
                    onStarBox: (boxName) => AppMessage.WaveActionTriggered({ action: "community.star", arg: boxName }),
                    onBackToExplore: () => AppMessage.NavigatedExplore(),
                  })
                )
            : typed.page === "cell"
              ? appShell(
                  h,
                  { nav: { ...sharedNav, activeBox: null, activeNav: "cell" }, showFooter: true },
                  renderWaveLabStage(
                    h,
                    "cell",
                    typed.waveHub,
                    (action, arg = "") => AppMessage.WaveActionTriggered({ action, arg }),
                    (field, value) => AppMessage.WaveFieldChanged({ field, value })
                  )
                )
            : typed.page === "offline"
              ? appShell(
                  h,
                  { nav: { ...sharedNav, activeBox: null, activeNav: "offline" }, showFooter: true },
                  renderWaveLabStage(
                    h,
                    "offline",
                    typed.waveHub,
                    (action, arg = "") => AppMessage.WaveActionTriggered({ action, arg }),
                    (field, value) => AppMessage.WaveFieldChanged({ field, value })
                  )
                )
            : typed.page === "sketch"
              ? renderSketchPage(h, typed.sketch, {
                  onAction: (action, arg = "") => AppMessage.SketchAction({ action, arg }),
                  onHome: () => AppMessage.NavigatedHome(),
                  onToggleTheme: () => AppMessage.ToggledTheme(),
                })
            : typed.page === "demo"
              ? appShell(
                  h,
                  { nav: { ...sharedNav, activeBox: null, activeNav: "demo" }, showFooter: true },
                  renderDemoPage(h, typed.demo, {
                    onMode: (mode) => AppMessage.DemoModeChanged({ mode }),
                    onTask: (task) => AppMessage.DemoTaskChanged({ task }),
                    onRun: () => AppMessage.DemoRunClicked(),
                    onSnippetLang: (lang) => AppMessage.DemoSnippetLangChanged({ lang }),
                    onCopy: (key, text) => AppMessage.DemoCopied({ key, text }),
                  })
                )
            : typed.page === "admin"
              ? h.div
                  .class("min-h-screen flex flex-col bg-[var(--sp-canvas)] text-[var(--sp-text)]")
                  .children(
                    sharedTopBar(h, { ...sharedNav, activeBox: null, activeNav: "home" }),
                    renderAdminPage(h, typed.admin, {
                      onRefresh: () => AppMessage.AdminRefreshClicked(),
                      onTab: (tab) => AppMessage.AdminTabSelected({ tab }),
                      onBoxFilter: (filter) => AppMessage.AdminBoxFilterSelected({ filter }),
                      onBoxQuery: (query) => AppMessage.AdminBoxQueryChanged({ query }),
                      onCopy: (key, text) => AppMessage.AdminCopied({ key, text }),
                      onOpenBox: (name) => AppMessage.SwitchedBox({ name }),
                      onOpenRepo: (name) => AppMessage.NavigatedRepo({ box: name }),
                    })
                  )
            : typed.page === "docs"
              ? appShell(
                  h,
                  { nav: { ...sharedNav, activeBox: null, activeNav: "docs" }, showFooter: true },
                  renderDocs(h, {
                    slug: typed.docSlug,
                    copiedKey: typed.copiedDocKey,
                    onNavigateDoc: (slug: DocSlug) => AppMessage.NavigatedDoc({ slug }),
                    onCopyText: (key: string, text: string) => AppMessage.CopiedDocBlock({ key, text }),
                    onLaunchSpore: (id: string, cmd?: string) =>
                      AppMessage.LaunchedFromDocs({ id, cmd: cmd ?? null }),
                  })
                )
              : typed.page === "box" && typed.box
                ? renderBoxView(h, {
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
                  })
                : renderHomePage(h, {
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
                    onOpenBox: (name) => AppMessage.SwitchedBox({ name }),
                    onOpenRepo: (name) => AppMessage.NavigatedRepo({ box: name }),
                    onOpenLab: (id) => AppMessage.SelectedLab({ lab: id }),
                    onOpenProfile: (handle) => AppMessage.NavigatedProfile({ handle }),
                    onExplore: () => AppMessage.NavigatedExplore(),
                    onDemo: () => AppMessage.NavigatedDemo(),
                    onCell: () => AppMessage.NavigatedCell(),
                    onStar: (boxName) => AppMessage.WaveActionTriggered({ action: "community.star", arg: boxName }),
                  })
      );
  },
});

const readInitialTheme = (): Theme => {
  try {
    const saved = localStorage.getItem("spore-theme");
    if (saved === "light" || saved === "dark") {return saved;}
  } catch {}
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
};

const rootEl = document.getElementById("root");
function breakoutIfNestedInSameOriginIframe(): boolean {
  try {
    if (window.self !== window.top && window.top && window.top.location.origin === window.location.origin) {
      window.top.location.assign(window.location.href);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

if (rootEl && !breakoutIfNestedInSameOriginIframe()) {
  installPwaViewportHygiene();
  const initialRoute = parseRoute(location.pathname, location.search);
  syncDocumentTitle(initialRoute.page, initialRoute.docSlug, initialRoute.box, initialRoute.lab);
  startProdHotReloadWatcher({
    onNewVersion: ({ from, to }) => {
      saveReloadState({ path: location.pathname + location.search, from, to, ts: Date.now() });
      const banner = document.createElement("div");
      banner.id = "spore-hot-reload-toast";
      banner.className = "fixed bottom-3 right-3 z-50 px-3 py-2 text-xs font-mono border border-[#16a34a] bg-[#070b08] text-[#84ff4e] shadow-lg flex items-center gap-2";
      banner.textContent = `New Spore deploy live (${to.slice(0, 8)}) — updating…`;
      document.body.append(banner);
      setTimeout(() => location.reload(), 900);
    },
  });
  const props = {
    initialTheme: readInitialTheme(),
    initialPage: initialRoute.page,
    initialDoc: initialRoute.docSlug,
    initialBox: initialRoute.box,
    initialTab: initialRoute.tab,
    initialLab: initialRoute.lab,
    initialOwner: initialRoute.owner,
    initialBoot: readServerBootPayload(),
  };
  Effect.runFork(Layer.launch(BrowserHost.mount(SporeApp, props, rootEl)));
}
