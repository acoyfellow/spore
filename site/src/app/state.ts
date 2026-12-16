import type { FileRoute } from "../../../shared/canonical-route.mjs";
import type { RepoSectionBootData } from "../spores/repo-section-view";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import type { AdminState } from '../admin';
import type { DemoPageState } from '../demo';
import type { HomeFeedTab } from '../home';
import type { AuthState, SavedBox } from '../chrome';
import type { BoxStatus, CreateBoxForm } from '../droplet';
import type { CrashStageState, RegretStageState, ToolShedStageState } from '../stages';
import type {
  DetonateState,
  FaultDiskState,
  HeisenbugState,
  SplitBrainState,
  ValkeyStageState,
} from '../stages-unhinged';
import type {
  CadicalState,
  LlmFsState,
  NatsState,
  RedTeamCState,
  SwarmFsState,
  TccRenderState,
  XrayState,
} from '../stages-unhinged2';
import type { PolyglotState } from '../stages-polyglot';
import type { AssayState } from '../stages-assay';
import type { PassportState } from '../stages-passport';
import type { SemguardState } from '../stages-semguard';
import type { GroundingState } from '../stages-grounding';
import type { ThesisState } from '../stages-thesis';
import type { GuiLabState } from '../stages-gui';
import type { SynthLabState } from '../spores/stage-synth';
import type { KpatchLabState } from '../spores/stage-kpatch';
import type { SaveTreeLabState } from '../spores/stage-savetree';
import type { BrowserFsLabState } from '../spores/stage-browserfs';
import type { OscilloscopeLabState } from '../spores/stage-oscilloscope';
import type { CamLabState } from '../spores/stage-cam';
import type { ProofLabState } from '../spores/stage-proof';
import type { TraceToolsState } from '../spores/stage-traces';
import type { V8SidecarState } from '../spores/stage-v8sidecar';
import type { WaveHubState } from '../spores/stage-wave-interactive';
import type { SporeShellState } from "../spores/spore-shell";
import type { SketchState } from "../sketch";
import type { AllowlistFormState, NetAllowlistRule, NetLogEntry } from '../box-drawer';
import type { BoxConsoleTab } from "../droplet";
import type { MultiplayerState, SkinState, TimeTravelState, TuiState } from '../stages-wave3';


export const randomBoxName = (): string => `spore-${Math.random().toString(36).slice(2, 6)}`;

export const upsertBoxInList = (boxes: ReadonlyArray<SavedBox>, box: SavedBox): Array<SavedBox> => {
  const idx = boxes.findIndex((b) => (b.id && box.id ? b.id === box.id : b.name === box.name));
  if (idx >= 0) {
    const next = [...boxes];
    next[idx] = { ...next[idx], ...box };
    return next;
  }
  return [box, ...boxes];
};

export const removeBoxFromList = (boxes: ReadonlyArray<SavedBox>, name: string): Array<SavedBox> =>
  boxes.filter((b) => b.name !== name && b.id !== name);

export const Theme = Schema.Literals(["light", "dark"]);
export type Theme = typeof Theme.Type;

export const PageKind = Schema.Literals(["home", "box", "new", "labs", "docs", "explore", "profile", "account", "repo", "cell", "offline", "admin", "demo", "sketch", "notFound"]);
export type PageKind = typeof PageKind.Type;

export const BoxTabSchema = Schema.Literals(["console", "resources", "settings"]);
export const StarterImageSchema = Schema.Literals(["blank", "dev", "data", "mcp"]);
export const ActiveLabSchema = Schema.Literals([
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
export const LabCategorySchema = Schema.Literals(["all", "latest", "pty", "security", "timetravel", "plan9", "runtimes"]);
export const LabSortSchema = Schema.Literals(["latest", "featured", "az", "fast"]);
export const DocSlugSchema = Schema.Literals([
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

export const AppProps = Schema.Struct({
  initialTheme: Theme,
  initialPage: PageKind,
  initialDoc: DocSlugSchema,
  initialBox: Schema.NullOr(Schema.String),
  initialTab: BoxTabSchema,
  initialLab: Schema.NullOr(ActiveLabSchema),
  initialWorkspace: Schema.String,
  initialParent: Schema.String,
  initialSearch: Schema.String,
  initialPath: Schema.String,
  initialOwner: Schema.NullOr(Schema.String),
  initialFile: Schema.NullOr(Schema.String),
  initialBoot: Schema.Unknown,
});

export interface GitHubAutoImportBoot {
  readonly ok: boolean;
  readonly cached?: boolean;
  readonly temporary?: boolean;
  readonly boxName?: string;
  readonly owner?: string;
  readonly repo?: string;
  readonly ref?: string;
  readonly sourceUrl?: string;
  readonly fileCount?: number;
  readonly skippedCount?: number;
  readonly expiresAt?: string;
  readonly error?: string;
}

export interface ExternalPreviewBoot {
  readonly kind: "unclaimed-external";
  readonly status?: "probed" | "ready";
  readonly readOnly?: boolean;
  readonly boxName: string;
  readonly host: string;
  readonly repoPath: string;
  readonly ownerSegment: string;
  readonly repoName: string;
  readonly canonicalPath: string;
  readonly canonicalUrl: string;
  readonly cloneUrl: string;
  readonly headOid?: string;
  readonly defaultBranch?: string;
  readonly fileCount?: number;
  readonly description?: string;
  readonly hasWebPreview?: boolean;
  readonly expiresAt?: string;
  readonly ref?: string;
}

export interface NotFoundDetails {
  readonly pathname: string;
  readonly status: number;
  readonly title: string;
  readonly subtitle: string;
  readonly suggestions: ReadonlyArray<string>;
}

export interface ServerBootPayload {
  readonly repoSection?: RepoSectionBootData | null;
  readonly gitPage?: {
    readonly route: FileRoute;
    readonly oid: string;
    readonly entries: ReadonlyArray<{ name: string; view: string; href: string }> | null;
    readonly content: string | null;
    readonly blame?: ReadonlyArray<{ readonly line: number; readonly sha: string; readonly text: string }> | null;
    readonly size: number;
    readonly parent: string;
    readonly permanent: string;
    readonly download: string | null;
    readonly blobUrl?: string | null;
    readonly editUrl?: string | null;
    readonly blameUrl?: string | null;
  };
  readonly notFound?: NotFoundDetails;
  readonly auth?: AuthState;
  readonly boxes?: ReadonlyArray<SavedBox>;
  readonly boxMeta?: SavedBox | null;
  readonly boxAccessError?: { readonly status: number; readonly error: string } | null;
  readonly autoImport?: GitHubAutoImportBoot | null;
  readonly externalPreview?: ExternalPreviewBoot | null;
  readonly community?: Record<string, unknown> | null;
  readonly profile?: Record<string, unknown> | null;
  readonly repo?: Record<string, unknown> | null;
  readonly repoOpen?: { readonly ok: boolean; readonly path: string; readonly content: string } | null;
}

export const readServerBootPayload = (): ServerBootPayload | null => {
  if (typeof document === "undefined") {return null;}
  try {
    const el = document.getElementById("spore-boot");
    if (!el || !el.textContent) {return null;}
    const parsed = JSON.parse(el.textContent) as ServerBootPayload;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
};

export const AppModel = Schema.Struct({
  theme: Theme,
  page: PageKind,
  repoUrlInput: Schema.String,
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
  loginReturn: Schema.String,
  repoSection: Schema.Unknown,
  gitPage: Schema.Unknown,
  branchParent: Schema.String,
  repoOwner: Schema.NullOr(Schema.String),
  homeFeedTab: Schema.Literals(["community", "starred", "official"]),
  homeBoxFilter: Schema.String,
});

export type AppModel = Omit<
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
  readonly loginReturn: string;
  readonly repoOwner: string | null;
  readonly homeFeedTab: HomeFeedTab;
  readonly homeBoxFilter: string;
};

export const AppMessage = UiSchema.TaggedEnum({
  RepoUrlChanged: { value: Schema.String },
  NavigatedHome: {},
  NavigatedNew: {},
  NavigatedLabs: {},
  NavigatedDoc: { slug: DocSlugSchema },
  QuickStarted: {},
  HistoryPopped: {
    parent: Schema.String,
    workspace: Schema.String,
    search: Schema.String,
    owner: Schema.NullOr(Schema.String),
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
  SwitchedBox: { name: Schema.String, owner: Schema.optional(Schema.NullOr(Schema.String)) },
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
    owner: Schema.String,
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
  WaveActionDone: { owner: Schema.optional(Schema.NullOr(Schema.String)), activeBox: Schema.optional(Schema.NullOr(Schema.String)), action: Schema.String, arg: Schema.String, payload: Schema.Unknown },
});

export type AppMessage = typeof AppMessage.Type;

