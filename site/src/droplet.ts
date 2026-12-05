import type { Html } from "effect/ui/html";
import { animatedSporeMark, sharedTopBar } from './chrome';
import type { AuthState, SavedBox } from './chrome';
import { renderCrashTestStage, renderRegretStage, renderToolShedStage } from './stages';
import type { CrashStageState, RegretStageState, StageActions, ToolShedStageState } from './stages';
import { renderDetonationStage, renderFaultDiskStage, renderHeisenbugStage, renderSplitBrainStage, renderValkeyStage } from './stages-unhinged';
import type { DetonateState, FaultDiskState, HeisenbugState, SplitBrainState, UnhingedActions, ValkeyStageState } from './stages-unhinged';
import { renderCadicalStage, renderLlmFsStage, renderNatsStage, renderRedTeamCStage, renderSwarmFsStage, renderTccStage, renderXrayStage } from './stages-unhinged2';
import type { CadicalState, LlmFsState, NatsState, RedTeamCState, SwarmFsState, TccRenderState, Wave2Actions, XrayState } from './stages-unhinged2';
import { renderMultiplayerStage, renderSkinStage, renderTimeTravelStage, renderTuiStage } from './stages-wave3';
import type { MultiplayerState, SkinState, TimeTravelState, TuiState } from './stages-wave3';
import { renderPolyglotStage } from './stages-polyglot';
import type { PolyglotState } from './stages-polyglot';
import { renderAssayStage } from './stages-assay';
import type { AssayState } from './stages-assay';
import { renderPassportStage } from './stages-passport';
import type { PassportState } from './stages-passport';
import { renderSemguardStage } from './stages-semguard';
import type { SemguardState } from './stages-semguard';
import { renderGroundingStage } from './stages-grounding';
import type { GroundingState } from './stages-grounding';
import { renderThesisStage } from './stages-thesis';
import type { ThesisState } from './stages-thesis';
import { renderGuiLabStage } from './stages-gui';
import type { GuiAppId, GuiLabState } from './stages-gui';
import { renderSynthStage } from './spores/stage-synth';
import type { SynthLabState } from './spores/stage-synth';
import { renderKpatchStage } from './spores/stage-kpatch';
import type { KpatchLabState } from './spores/stage-kpatch';
import { renderSaveTreeStage } from './spores/stage-savetree';
import type { SaveTreeLabState } from './spores/stage-savetree';
import { renderBrowserFsStage } from './spores/stage-browserfs';
import type { BrowserFsLabState } from './spores/stage-browserfs';
import { renderOscilloscopeStage } from './spores/stage-oscilloscope';
import type { OscilloscopeLabState } from './spores/stage-oscilloscope';
import { renderCamStage } from './spores/stage-cam';
import type { CamLabState } from './spores/stage-cam';
import { renderProofStage } from './spores/stage-proof';
import type { ProofLabState } from './spores/stage-proof';
import { renderTracesStage } from './spores/stage-traces';
import type { TraceToolsState } from './spores/stage-traces';
import { renderV8SidecarStage } from './spores/stage-v8sidecar';
import type { V8SidecarState } from './spores/stage-v8sidecar';
import { renderWaveLabStage } from './spores/stage-wave-interactive';
import type { BoxDrawerTraceEntry, WaveHubState } from './spores/stage-wave-interactive';
import { renderBoxDrawer } from './box-drawer';
import type { AllowlistFormState, BoxDrawerProps, BoxDrawerTab, NetAllowlistRule, NetLogEntry } from './box-drawer';
import { renderLabDetailChrome, renderLabsDirectory } from './labs-catalog';
import type { LabCategoryId, LabSortId } from './labs-catalog';

export type BoxTab = "console" | "resources" | "settings";
export type { BoxDrawerTab, NetAllowlistRule, NetLogEntry, AllowlistFormState };
export interface BoxConsoleTab {
  readonly id: string;
  readonly label: string;
}
export type StarterImageId = "blank" | "dev" | "data" | "mcp";
export type ActiveLabId =
  | "traces"
  | "v8sidecar"
  | "synth"
  | "kpatch"
  | "savetree"
  | "browserfs"
  | "oscilloscope"
  | "cam"
  | "proof"
  | "gui"
  | "thesis"
  | "timetravel"
  | "tui"
  | "multiplayer"
  | "skin"
  | "grounding"
  | "semguard"
  | "passport"
  | "assay"
  | "polyglot"
  | "regret"
  | "fault"
  | "valkey"
  | "heisen"
  | "split"
  | "detonate"
  | "crash"
  | "shed"
  | "swarmfs"
  | "llmfs"
  | "tcc"
  | "cadical"
  | "nats"
  | "xray"
  | "redteamc"
  | "cell"
  | "workflows"
  | "memfs"
  | "queues"
  | "iceberg"
  | "mailfs"
  | "aigw"
  | "grove"
  | "ifcverify"
  | "offline"
  | "cffs"
  | "mariovm"
  | "xnu-edge"
  | "killjoy"
  | "heist-os"
  | "cast-mario"
  | "talkto"
  | "train-do"
  | "kernel3d"
  | "universes"
  | "splat"
  | "world3d"
  | "swarm3d";

export const SPEC_ONLY_LABS: ReadonlyArray<ActiveLabId> = [
  "kernel3d",
  "universes",
  "splat",
  "world3d",
  "swarm3d",
  "xnu-edge",
  "killjoy",
  "heist-os",
  "cast-mario",
  "talkto",
  "train-do",
  "mariovm",
  "cffs",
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
];

export interface StarterImage {
  readonly id: StarterImageId;
  readonly name: string;
  readonly spec: string;
  readonly starters: ReadonlyArray<string>;
  readonly bootCmd: string | null;
}

export const STARTER_IMAGES: ReadonlyArray<StarterImage> = [
  {
    id: "blank",
    name: "Blank Linux",
    spec: "Linux 7.3 · empty workspace",
    starters: ["uname -a", "ls -la /workspace /mnt/mcp /opt/spore", "spore status"],
    bootCmd: null,
  },
  {
    id: "dev",
    name: "C & Python",
    spec: "TCC · MicroPython · jq · rg",
    starters: [
      "micropython -c 'print(sum(i*i for i in range(100)))'",
      "tcc -v",
      "rg --version",
    ],
    bootCmd: "spore warm micropython rg",
  },
  {
    id: "data",
    name: "Data & Cache",
    spec: "SQLite · Valkey · DuckDB",
    starters: [
      "sqlite3 :memory: 'select 2+2, sqlite_version();'",
      "valkey-server --version",
      "duckdb :memory: \"select 'ready' as status;\"",
    ],
    bootCmd: "spore warm sqlite3 valkey-server",
  },
  {
    id: "mcp",
    name: "MCP & Swarms",
    spec: "/mnt/mcp · parallel DOs",
    starters: [
      "ls /mnt/mcp/peer/tools",
      "echo '{\"cmd\":\"uname -srm\"}' > /mnt/mcp/peer/tools/exec/call && cat /mnt/mcp/peer/tools/exec/last.txt | jq -r '.stdout'",
      "spore swarm",
    ],
    bootCmd: null,
  },
];

export interface CreateBoxForm {
  readonly image: StarterImageId;
  readonly name: string;
  readonly addonR2: boolean;
  readonly addonCfDocs: boolean;
  readonly addonRepo: boolean;
  readonly addonWarm: boolean;
}

export interface SnapshotItem {
  readonly generation: number;
  readonly label?: string;
  readonly bytes?: number;
  readonly pages?: number;
  readonly createdAt?: string;
}

export interface BoxStatus {
  readonly loading: boolean;
  readonly wsFiles: number;
  readonly wsBytes: number;
  readonly binsFetched: number;
  readonly binsTotal: number;
  readonly mcpServers: ReadonlyArray<string>;
  readonly r2Files: number;
  readonly repoMounted: string | null;
  readonly netAllowed: ReadonlyArray<string>;
  readonly snapshots: ReadonlyArray<SnapshotItem>;
  readonly busyAddon: string | null;
  readonly addonNotice: string | null;
}

export const INITIAL_BOX_STATUS: BoxStatus = {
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

export interface SharedNavActions<M> {
  readonly auth: AuthState;
  readonly boxes: ReadonlyArray<SavedBox>;
  readonly switcherOpen: boolean;
  readonly switcherQuery: string;
  readonly onHome: () => M;
  readonly onToggleSwitcher: () => M;
  readonly onCloseSwitcher: () => M;
  readonly onSwitcherQuery: (q: string) => M;
  readonly onSelectBox: (name: string) => M;
  readonly onNewBox: () => M;
  readonly onLogout: () => M;
  readonly onLabs: () => M;
  readonly onDocs: () => M;
  readonly onExplore?: () => M;
  readonly onCell?: () => M;
  readonly onProfile?: (handle: string) => M;
  readonly onToggleTheme: () => M;
}

export interface HomeEmptyProps<M> extends SharedNavActions<M> {
  readonly onQuickStart: () => M;
}

export interface CreateBoxProps<M> extends SharedNavActions<M> {
  readonly form: CreateBoxForm;
  readonly onSelectImage: (image: StarterImageId) => M;
  readonly onToggleAddon: (key: "addonR2" | "addonCfDocs" | "addonRepo" | "addonWarm") => M;
  readonly onNameChange: (name: string) => M;
  readonly onSubmit: () => M;
  readonly onCancel: () => M;
}

export interface BoxViewProps<M> extends SharedNavActions<M> {
  readonly box: string;
  readonly image: StarterImageId;
  readonly tab: BoxTab;
  readonly drawerTab: BoxDrawerTab | null;
  readonly consoles: ReadonlyArray<BoxConsoleTab>;
  readonly activeConsoleId: string;
  readonly boxDisplayOpen: boolean;
  readonly boxDisplayBusy: boolean;
  readonly boxDisplayNotice: string | null;
  readonly netRules: ReadonlyArray<NetAllowlistRule>;
  readonly netLog: ReadonlyArray<NetLogEntry>;
  readonly traces?: ReadonlyArray<BoxDrawerTraceEntry>;
  readonly tracesLoading?: boolean;
  readonly loopFrozen?: boolean;
  readonly loopReason?: string | null;
  readonly onRefreshTraces?: () => M;
  readonly onUnfreezeLoop?: () => M;
  readonly rail?: BoxDrawerProps<M>["rail"];
  readonly doos?: BoxDrawerProps<M>["doos"];
  readonly onRailAction?: BoxDrawerProps<M>["onRailAction"];
  readonly onDoOsAction?: BoxDrawerProps<M>["onDoOsAction"];
  readonly allowlistForm: AllowlistFormState;
  readonly shareEmailInput: string;
  readonly shareBusy: boolean;
  readonly shareError: string | null;
  readonly status: BoxStatus;
  readonly boxMeta: SavedBox | null;
  readonly boxAccessError: { readonly status: number; readonly error: string } | null;
  readonly visibilitySaving: boolean;
  readonly bootMs: number | null;
  readonly resetFeedback: "rebooting" | "rebooted" | "wiping" | "wiped" | null;
  readonly renderTerminal: (h: Html.H<M>) => Html.Element<M, never, Html.EventsOf<"div">, HTMLDivElement, "div">;
  readonly renderExtraConsole: (
    h: Html.H<M>,
    consoleTab: BoxConsoleTab
  ) => Html.Element<M, never, Html.EventsOf<"div">, HTMLDivElement, "div">;
  readonly renderBoxDisplay: (h: Html.H<M>) => Html.Element<M, never, Html.EventsOf<"div">, HTMLDivElement, "div">;
  readonly onSelectConsole: (id: string) => M;
  readonly onAddConsole: () => M;
  readonly onCloseConsole: (id: string) => M;
  readonly onToggleBoxDisplay: () => M;
  readonly onLaunchBoxDisplay: (appId: GuiAppId) => M;
  readonly onOpenDrawer: (tab: BoxDrawerTab | null) => M;
  readonly onAllowlistUrl: (v: string) => M;
  readonly onToggleAllowlistMethod: (method: string) => M;
  readonly onAllowlistHeaderName: (v: string) => M;
  readonly onAllowlistHeaderValue: (v: string) => M;
  readonly onAllowlistNote: (v: string) => M;
  readonly onCreateAllowlistRule: () => M;
  readonly onToggleAllowlistRule: (id: string, enabled: boolean) => M;
  readonly onDeleteAllowlistRule: (id: string) => M;
  readonly onShareEmailChange: (v: string) => M;
  readonly onAddShareEmail: () => M;
  readonly onRemoveShareEmail: (email: string) => M;
  readonly onSelectTab: (tab: BoxTab) => M;
  readonly onSetVisibility: (visibility: "private" | "public") => M;
  readonly onReboot: (wipe: boolean) => M;
  readonly onDestroyBox: () => M;
  readonly onRunStarter: (cmd: string) => M;
  readonly onSendKey: (seq: string) => M;
  readonly onAdjustFont: (delta: number) => M;
  readonly onEnableAddon: (addon: "r2" | "cfdocs" | "repo" | "warm" | "net") => M;
  readonly onTakeSnapshot: () => M;
  readonly onRestoreSnapshot: (gen: number) => M;
}

export interface LabsViewProps<M> extends SharedNavActions<M> {
  readonly activeLab: ActiveLabId | null;
  readonly labsQuery: string;
  readonly labsCategory: LabCategoryId;
  readonly labsSort: LabSortId;
  readonly gui: GuiLabState;
  readonly guiActions: {
    readonly renderCanvas: (h: Html.H<M>) => Html.Element<M, never, Html.EventsOf<"div">, HTMLDivElement, "div">;
    readonly onLaunch: (appId?: GuiAppId) => M;
    readonly onStop: () => M;
    readonly onPromptChange: (value: string) => M;
    readonly onEvolve: (prompt?: string) => M;
    readonly onToggleSource: () => M;
  };
  readonly synth: SynthLabState;
  readonly kpatch: KpatchLabState;
  readonly savetree: SaveTreeLabState;
  readonly browserfs: BrowserFsLabState;
  readonly oscilloscope: OscilloscopeLabState;
  readonly cam: CamLabState;
  readonly proof: ProofLabState;
  readonly traces: TraceToolsState;
  readonly v8sidecar: V8SidecarState;
  readonly researchActions: {
    readonly onTracesRun: (mode: string) => M;
    readonly onV8Preset: (preset: string, code: string) => M;
    readonly onV8Code: (value: string) => M;
    readonly onV8Run: () => M;
    readonly onSynthPreset: (preset: string, expr: string) => M;
    readonly onSynthExpr: (value: string) => M;
    readonly onSynthRun: () => M;
    readonly onKpatchRun: () => M;
    readonly onSaveTreeRun: () => M;
    readonly onBrowserFsUrl: (value: string) => M;
    readonly onBrowserFsRun: (url?: string) => M;
    readonly renderOscCanvas: (h: Html.H<M>) => Html.Element<M, never, Html.EventsOf<"div">, HTMLDivElement, "div">;
    readonly onOscFault: (fault: string) => M;
    readonly onCamFilter: (filter: string, frame: number) => M;
    readonly onProofMint: (preset: string) => M;
    readonly onProofVerify: (hash: string) => M;
  };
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
  readonly stageActions: StageActions<M>;
  readonly unhingedActions: UnhingedActions<M>;
  readonly wave2Actions: Wave2Actions<M>;
  readonly onRunPolyglot: () => M;
  readonly assayActions: {
    readonly onRunCycle: M;
    readonly onRunCustom: M;
    readonly onChangeCode: (code: string) => M;
  };
  readonly passportActions: {
    readonly onRun: M;
    readonly onChangeAmount: (amount: string) => M;
  };
  readonly semguardActions: {
    readonly onRun: M;
    readonly onChangeRule: (rule: string) => M;
  };
  readonly groundingActions: {
    readonly onRun: M;
    readonly onChangeClaim: (text: string) => M;
  };
  readonly thesisActions: {
    readonly onAmountChange: (v: string) => M;
    readonly onViewMode: (mode: "human" | "agent") => M;
    readonly onRun: () => M;
  };
  readonly timetravel: TimeTravelState;
  readonly tui: TuiState;
  readonly multiplayer: MultiplayerState;
  readonly skin: SkinState;
  readonly wave3Actions: {
    readonly onTtRecord: () => M;
    readonly onTtSelectStep: (step: number) => M;
    readonly onTtTakeOver: (step: number) => M;
    readonly renderTtForkPty: (h: Html.H<M>) => Html.Element<M, never, Html.EventsOf<"div">, HTMLDivElement, "div">;
    readonly onTuiLaunch: () => M;
    readonly onTuiVi: () => M;
    readonly onTuiHibernate: () => M;
    readonly onTuiWake: () => M;
    readonly renderTuiPty: (h: Html.H<M>) => Html.Element<M, never, Html.EventsOf<"div">, HTMLDivElement, "div">;
    readonly onMpAliceDemo: () => M;
    readonly onMpBobDemo: () => M;
    readonly onMpForkUniverse: () => M;
    readonly renderMpAlicePty: (h: Html.H<M>) => Html.Element<M, never, Html.EventsOf<"div">, HTMLDivElement, "div">;
    readonly renderMpBobPty: (h: Html.H<M>) => Html.Element<M, never, Html.EventsOf<"div">, HTMLDivElement, "div">;
    readonly onSkinRender: (action: "render" | "rewrite" | "brick" | "reset") => M;
    readonly renderSkinPty: (h: Html.H<M>) => Html.Element<M, never, Html.EventsOf<"div">, HTMLDivElement, "div">;
  };
  readonly onSelectLab: (lab: ActiveLabId | null) => M;
  readonly onLabsQuery: (query: string) => M;
  readonly onLabsSelectPrimitive: (prim: string) => M;
  readonly onLabsCategory: (category: LabCategoryId) => M;
  readonly onLabsSort: (sort: LabSortId) => M;
  readonly onLabsClearFilters: () => M;
  readonly waveHub: WaveHubState;
  readonly onWaveAction: (action: string, arg?: string) => M;
  readonly onWaveField: (field: string, value: string) => M;
}

const formatBytes = (n: number): string => {
  if (n <= 0) {return "0 B";}
  if (n < 1024) {return `${n} B`;}
  if (n < 1024 * 1024) {return `${(n / 1024).toFixed(1)} KB`;}
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
};

const deployHref =
  "https:" + "//deploy.workers.cloudflare.com/?url=" + encodeURIComponent("https:" + "//github.com/acoyfellow/spore");

export const renderHomeEmptyState = <M>(h: Html.H<M>, p: HomeEmptyProps<M>) =>
  h.div
    .class("min-h-screen flex flex-col bg-[#f5f7f3] dark:bg-[#070b08] text-[#0e1711] dark:text-[#ecfdf2]")
    .children(
      sharedTopBar(h, {
        activeBox: null,
        auth: p.auth,
        boxes: p.boxes,
        switcherOpen: p.switcherOpen,
        switcherQuery: p.switcherQuery,
        activeNav: "home",
        onHome: p.onHome,
        onToggleSwitcher: p.onToggleSwitcher,
        onCloseSwitcher: p.onCloseSwitcher,
        onSwitcherQuery: p.onSwitcherQuery,
        onSelectBox: p.onSelectBox,
        onNewBox: p.onNewBox,
        onLogout: p.onLogout,
        onDocs: p.onDocs,
        onLabs: p.onLabs,
        onExplore: p.onExplore,
        onCell: p.onCell,
        onProfile: p.onProfile,
        onToggleTheme: p.onToggleTheme,
      }),
      h.main
        .class("flex-1 max-w-2xl w-full mx-auto px-6 py-20 flex flex-col items-center justify-center gap-12")
        .children(
          h.div
            .class("flex flex-col items-center text-center gap-4 max-w-md")
            .children(
              animatedSporeMark(h, 76, "home-hero-mark"),
              h.h1.class("text-2xl font-semibold tracking-tight").children("Linux inside a Durable Object"),
              h.p
                .class("text-sm text-[#4e6154] dark:text-[#8aa391] leading-relaxed")
                .children(
                  p.auth.authenticated
                    ? "Your Linux 7.3 boxes are saved server-side and private by default. Toggle any box public whenever you want to share it."
                    : "Sign up with Cloudflare (open to anyone) to spin up private Linux 7.3 boxes saved to your account, or explore public Labs now."
                ),
              h.div
                .class("flex flex-wrap items-center justify-center gap-2.5 pt-2")
                .children(
                  ...(p.auth.authenticated
                    ? [
                        h.button
                          .attr("type", "button")
                          .id("btn-empty-create-box")
                          .class(
                            "px-4 py-2.5 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 cursor-pointer"
                          )
                          .on("click", p.onNewBox())
                          .children("+ Create Box"),
                        h.button
                          .attr("type", "button")
                          .id("btn-empty-browse-labs")
                          .class(
                            "px-4 py-2.5 text-xs font-medium border border-[#cdd7c9] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] hover:border-[#16a34a] dark:hover:border-[#84ff4e] cursor-pointer"
                          )
                          .on("click", p.onLabs())
                          .children("Browse Labs"),
                        h.button
                          .attr("type", "button")
                          .id("btn-empty-quick-start")
                          .class(
                            "px-4 py-2.5 text-xs font-medium border border-[#cdd7c9] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] hover:border-[#16a34a] dark:hover:border-[#84ff4e] cursor-pointer"
                          )
                          .on("click", p.onQuickStart())
                          .children("Blank Linux →"),
                      ]
                    : [
                        h.a
                          .attr("href", `${p.auth.loginUrl}?next=${encodeURIComponent("/")}`)
                          .id("btn-empty-signin")
                          .class(
                            "px-4 py-2.5 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 no-underline"
                          )
                          .children("Sign in with Cloudflare →"),
                        h.button
                          .attr("type", "button")
                          .id("btn-empty-browse-labs")
                          .class(
                            "px-4 py-2.5 text-xs font-medium border border-[#cdd7c9] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] hover:border-[#16a34a] dark:hover:border-[#84ff4e] cursor-pointer"
                          )
                          .on("click", p.onLabs())
                          .children("Browse Labs"),
                      ])
                )
            ),

          p.auth.authenticated && p.boxes.length > 0
            ? h.section
                .class("w-full flex flex-col gap-2.5")
                .children(
                  h.div
                    .class("flex items-center justify-between text-xs text-[#4e6154] dark:text-[#8aa391]")
                    .children(
                      h.span.class("font-semibold uppercase tracking-wider text-[11px]").children(`Your boxes (${p.boxes.length})`),
                      h.span.class("text-[11px]").children("Saved server-side · private by default")
                    ),
                  h.div
                    .class(
                      "border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] divide-y divide-[#dce3d8] dark:divide-[#1e3024]"
                    )
                    .children(
                      ...p.boxes.map((b) => {
                        const vis = b.visibility === "public" ? "public" : "private";
                        return h.button
                          .key(b.id || b.name)
                          .attr("type", "button")
                          .class(
                            "w-full text-left px-4 py-3 flex items-center justify-between gap-4 hover:bg-[#f5f7f3] dark:hover:bg-[#101c14] cursor-pointer"
                          )
                          .on("click", p.onSelectBox(b.name))
                          .children(
                            h.div
                              .class("flex items-center gap-2.5 min-w-0")
                              .children(
                                h.span.class("w-2 h-2 rounded-full bg-[#16a34a] dark:bg-[#84ff4e] shrink-0").children(""),
                                h.span.class("text-xs font-semibold truncate").children(b.name),
                                h.span.class("text-[11px] text-[#677b6e] shrink-0").children(b.image),
                                h.span
                                  .class(
                                    vis === "public"
                                      ? "text-[10px] px-1.5 py-0.5 border border-[#16a34a]/40 dark:border-[#84ff4e]/40 text-[#15803d] dark:text-[#84ff4e] shrink-0"
                                      : "text-[10px] px-1.5 py-0.5 border border-[#dce3d8] dark:border-[#1e3024] text-[#677b6e] shrink-0"
                                  )
                                  .children(vis)
                              ),
                            h.span.class("text-xs text-[#15803d] dark:text-[#84ff4e] shrink-0").children("Open →")
                          );
                      })
                    )
                )
            : h.span.children("")
        ),
      h.footer
        .class(
          "px-6 py-4 border-t border-[#dce3d8] dark:border-[#1e3024] flex flex-wrap items-center justify-center gap-6 text-[11px] text-[#677b6e] dark:text-[#6f8978]"
        )
        .children(
          h.a
            .attr("href", "/labs")
            .id("link-footer-labs")
            .class("hover:text-[#0e1711] dark:hover:text-[#ecfdf2] no-underline")
            .on(
              "click",
              (ev) => {
                if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                return p.onLabs();
              },
              { preventDefault: true }
            )
            .children("Labs"),
          h.a
            .attr("href", deployHref)
            .attr("target", "_blank")
            .attr("rel", "noopener noreferrer")
            .class("hover:text-[#0e1711] dark:hover:text-[#ecfdf2] no-underline")
            .children("Deploy to Cloudflare ↗"),
          h.a
            .attr("href", "https:" + "//github.com/acoyfellow/spore")
            .attr("target", "_blank")
            .attr("rel", "noopener noreferrer")
            .class("hover:text-[#0e1711] dark:hover:text-[#ecfdf2] no-underline")
            .children("Fork on GitHub ↗"),
          h.a
            .attr("href", "/docs")
            .class("hover:text-[#0e1711] dark:hover:text-[#ecfdf2] no-underline")
            .on(
              "click",
              (ev) => {
                if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                return p.onDocs();
              },
              { preventDefault: true }
            )
            .children("Docs")
        )
    );

export const renderCreateBox = <M>(h: Html.H<M>, p: CreateBoxProps<M>) => {
  const addons: ReadonlyArray<{
    key: "addonR2" | "addonCfDocs" | "addonRepo" | "addonWarm";
    title: string;
    detail: string;
    checked: boolean;
  }> = [
    { key: "addonR2", title: "/mnt/r2 Storage", detail: "Persist files to R2", checked: p.form.addonR2 },
    { key: "addonCfDocs", title: "Cloudflare Docs MCP", detail: "Mount /mnt/mcp/cfdocs", checked: p.form.addonCfDocs },
    { key: "addonRepo", title: "Lazy Git Repo", detail: "Mount acoyfellow/spore at /repo", checked: p.form.addonRepo },
    { key: "addonWarm", title: "Pre-warm Tools", detail: "Load MicroPython & ripgrep", checked: p.form.addonWarm },
  ];

  return h.div
    .class("min-h-screen bg-[#f5f7f3] dark:bg-[#070b08] text-[#0e1711] dark:text-[#ecfdf2]")
    .children(
      sharedTopBar(h, {
        activeBox: null,
        auth: p.auth,
        boxes: p.boxes,
        switcherOpen: p.switcherOpen,
        switcherQuery: p.switcherQuery,
        activeNav: "new",
        onHome: p.onHome,
        onToggleSwitcher: p.onToggleSwitcher,
        onCloseSwitcher: p.onCloseSwitcher,
        onSwitcherQuery: p.onSwitcherQuery,
        onSelectBox: p.onSelectBox,
        onNewBox: p.onNewBox,
        onLogout: p.onLogout,
        onDocs: p.onDocs,
        onToggleTheme: p.onToggleTheme,
      }),

      !p.auth.authenticated
        ? h.main
            .class("max-w-lg mx-auto px-6 py-20 flex flex-col items-center text-center gap-4")
            .children(
              h.h1.class("text-xl font-semibold tracking-tight").children("Sign in to create a private Box"),
              h.p
                .class("text-xs text-[#4e6154] dark:text-[#8aa391] leading-relaxed")
                .children("Boxes are saved server-side to your Cloudflare identity and start private by default. Signup is open to anyone."),
              h.div
                .class("flex flex-wrap items-center justify-center gap-2.5 pt-2")
                .children(
                  h.a
                    .attr("href", `${p.auth.loginUrl}?next=${encodeURIComponent("/new")}`)
                    .id("btn-new-signin")
                    .class(
                      "px-4 py-2.5 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 no-underline"
                    )
                    .children("Continue with Cloudflare →"),
                  h.button
                    .attr("type", "button")
                    .class(
                      "px-4 py-2.5 text-xs font-medium border border-[#cdd7c9] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] hover:border-[#16a34a] cursor-pointer"
                    )
                    .on("click", p.onLabs())
                    .children("Browse Public Labs")
                )
            )
        : h.main
            .class("max-w-3xl mx-auto px-6 py-12 flex flex-col gap-10")
            .children(
              h.div
                .class("flex flex-col gap-1.5")
                .children(
                  h.h1.class("text-2xl font-semibold tracking-tight").children("Create a Box"),
                  h.p
                    .class("text-sm text-[#4e6154] dark:text-[#8aa391]")
                    .children("A Linux 7.3 server inside a Cloudflare Durable Object · private by default.")
                ),

          h.section
            .class("flex flex-col gap-2.5")
            .children(
              h.div.class("text-xs font-semibold uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("0. Zero-Container Runtimes (Edge & Tethered)"),
              h.div.class("grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono").children(
                h.div.class("p-2.5 border border-[#16a34a] dark:border-[#84ff4e] bg-[#16a34a]/10 text-[#15803d] dark:text-[#84ff4e] flex flex-col gap-0.5").children(
                  h.span.class("font-semibold").children("Linux 7.3 DO"),
                  h.span.class("text-[10px] opacity-80").children("21ms · aarch64 · active")
                ),
                h.a
                  .attr("href", "/labs/xnu-edge")
                  .class("p-2.5 border border-[#cdd7c9] dark:border-[#1e3024] bg-white/70 dark:bg-[#0b120d] hover:border-[#16a34a] flex flex-col gap-0.5 no-underline")
                  .children(
                    h.span.class("font-semibold").children("Darwin 25.6 XNU"),
                    h.span.class("text-[10px] text-[#4e6154] dark:text-[#8aa391]").children("xnu-edge · DO tether ↗")
                  ),
                h.a
                  .attr("href", "/labs/v8sidecar")
                  .class("p-2.5 border border-[#cdd7c9] dark:border-[#1e3024] bg-white/70 dark:bg-[#0b120d] hover:border-[#16a34a] flex flex-col gap-0.5 no-underline")
                  .children(
                    h.span.class("font-semibold").children("V8 Isolate"),
                    h.span.class("text-[10px] text-[#4e6154] dark:text-[#8aa391]").children("env.LOADER · <2ms ↗")
                  ),
                h.a
                  .attr("href", "/labs/mariovm")
                  .class("p-2.5 border border-[#cdd7c9] dark:border-[#1e3024] bg-white/70 dark:bg-[#0b120d] hover:border-[#16a34a] flex flex-col gap-0.5 no-underline")
                  .children(
                    h.span.class("font-semibold").children("Mario / BEAM"),
                    h.span.class("text-[10px] text-[#4e6154] dark:text-[#8aa391]").children("gas-metered VM ↗")
                  )
              )
            ),

          h.section
            .class("flex flex-col gap-3")
            .children(
              h.div.class("text-xs font-semibold uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("1. Choose an image"),
              h.div
                .class("grid grid-cols-1 sm:grid-cols-2 gap-3")
                .children(
                  ...STARTER_IMAGES.map((img) => {
                    const selected = p.form.image === img.id;
                    return h.button
                      .key(img.id)
                      .attr("type", "button")
                      .attr("data-image", img.id)
                      .class(
                        selected
                          ? "text-left p-4 border border-[#16a34a] dark:border-[#84ff4e] ring-1 ring-inset ring-[#16a34a] dark:ring-[#84ff4e] bg-white dark:bg-[#0e1711] flex flex-col gap-1 cursor-pointer transition-colors"
                          : "text-left p-4 border border-[#cdd7c9] dark:border-[#1e3024] bg-white/70 dark:bg-[#0b120d] hover:border-[#16a34a]/60 dark:hover:border-[#84ff4e]/60 flex flex-col gap-1 cursor-pointer transition-colors"
                      )
                      .on("click", p.onSelectImage(img.id))
                      .children(
                        h.div
                          .class("flex items-center justify-between")
                          .children(
                            h.span.class("text-sm font-semibold").children(img.name),
                            selected
                              ? h.span.class("text-[11px] font-semibold text-[#15803d] dark:text-[#84ff4e]").children("Selected")
                              : h.span.children("")
                          ),
                        h.span.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children(img.spec)
                      );
                  })
                )
            ),

          h.section
            .class("flex flex-col gap-3")
            .children(
              h.div.class("text-xs font-semibold uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("2. Add-ons"),
              h.div
                .class("grid grid-cols-1 sm:grid-cols-2 gap-2.5")
                .children(
                  ...addons.map((a) =>
                    h.button
                      .key(a.key)
                      .attr("type", "button")
                      .attr("data-addon-check", a.key)
                      .class(
                        a.checked
                          ? "text-left px-4 py-3 border border-[#16a34a] dark:border-[#84ff4e] bg-white dark:bg-[#0e1711] flex items-start gap-3 cursor-pointer"
                          : "text-left px-4 py-3 border border-[#cdd7c9] dark:border-[#1e3024] bg-white/60 dark:bg-[#0b120d] hover:border-[#16a34a]/50 flex items-start gap-3 cursor-pointer"
                      )
                      .on("click", p.onToggleAddon(a.key))
                      .children(
                        h.span
                          .class(
                            a.checked
                              ? "mt-0.5 w-4 h-4 shrink-0 inline-flex items-center justify-center bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] text-[10px] font-bold"
                              : "mt-0.5 w-4 h-4 shrink-0 inline-flex items-center justify-center border border-[#9cb0a3] dark:border-[#34503e]"
                          )
                          .children(a.checked ? "✓" : ""),
                        h.div
                          .class("flex flex-col gap-0.5")
                          .children(
                            h.span.class("text-xs font-semibold").children(a.title),
                            h.span.class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children(a.detail)
                          )
                      )
                  )
                )
            ),

          h.section
            .class("flex flex-col gap-2.5")
            .children(
              h.div.class("text-xs font-semibold uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("3. Hostname"),
              h.input
                .attrs({
                  type: "text",
                  id: "input-box-name",
                  value: p.form.name,
                  placeholder: "spore-a4c2",
                })
                .class(
                  "max-w-sm px-3.5 py-2.5 text-sm border border-[#cdd7c9] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] outline-none focus:border-[#16a34a] dark:focus:border-[#84ff4e]"
                )
                .on("input", (ev) => p.onNameChange(ev.value))
            ),

          h.div
            .class("flex items-center gap-4 pt-2 border-t border-[#dce3d8] dark:border-[#1e3024]")
            .children(
              h.button
                .attr("type", "button")
                .id("btn-create-box-submit")
                .class(
                  "px-5 py-2.5 text-sm font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 cursor-pointer"
                )
                .on("click", p.onSubmit())
                .children("Create Box"),
              h.button
                .attr("type", "button")
                .class("px-3 py-2.5 text-xs text-[#4e6154] dark:text-[#8aa391] hover:text-[#0e1711] dark:hover:text-[#ecfdf2] cursor-pointer")
                .on("click", p.onCancel())
                .children("Cancel")
            )
        )
    );
};

export const renderBoxView = <M>(h: Html.H<M>, p: BoxViewProps<M>) => {
  const imgMeta = STARTER_IMAGES.find((i) => i.id === p.image) || STARTER_IMAGES[0];
  const st = p.status;
  const canManage = p.boxMeta ? Boolean(p.boxMeta.canManage) : true;
  const enabledRulesCount = p.netRules.filter((r) => r.enabled).length;
  const extraConsoles = p.consoles.slice(1);
  const primaryId = p.consoles[0]?.id || "c1";

  const activeMountCount =
    (st.r2Files > 0 ? 1 : 0) +
    (st.repoMounted ? 1 : 0) +
    st.mcpServers.filter((name) => name !== "peer").length;
  const controlsBadge = enabledRulesCount + activeMountCount;

  const drawerQuickJumps: ReadonlyArray<{ id: BoxDrawerTab; label: string; count?: number }> = [
    { id: "traces", label: "Traces", count: p.traces?.length || undefined },
    { id: "snapshots", label: "Snapshots", count: st.snapshots.length || undefined },
  ];

  return h.div
    .class(
      "spore-console-shell flex flex-col overflow-hidden bg-[#f5f7f3] dark:bg-[#070b08] text-[#0e1711] dark:text-[#ecfdf2]"
    )
    .children(
      sharedTopBar(h, {
        activeBox: p.box,
        statusMeta: `64 MB · ${formatBytes(st.wsBytes)}`,
        auth: p.auth,
        boxes: p.boxes,
        switcherOpen: p.switcherOpen,
        switcherQuery: p.switcherQuery,
        activeNav: "box",
        onHome: p.onHome,
        onToggleSwitcher: p.onToggleSwitcher,
        onCloseSwitcher: p.onCloseSwitcher,
        onSwitcherQuery: p.onSwitcherQuery,
        onSelectBox: p.onSelectBox,
        onNewBox: p.onNewBox,
        onLogout: p.onLogout,
        onDocs: p.onDocs,
        onLabs: p.onLabs,
        onExplore: p.onExplore,
        onCell: p.onCell,
        onProfile: p.onProfile,
        onToggleTheme: p.onToggleTheme,
      }),

      p.boxAccessError
        ? h.main
            .class("flex-1 max-w-lg w-full mx-auto px-6 py-20 flex flex-col items-center text-center gap-4")
            .children(
              h.span
                .class("px-2 py-0.5 text-[10px] uppercase tracking-wider border border-[#cdd7c9] dark:border-[#1e3024] text-[#4e6154] dark:text-[#8aa391]")
                .children(`HTTP ${p.boxAccessError.status} · Private Box`),
              h.h1.class("text-xl font-semibold tracking-tight").children(`"${p.box}" is private`),
              h.p.class("text-xs text-[#4e6154] dark:text-[#8aa391] leading-relaxed").children(p.boxAccessError.error),
              h.div
                .class("flex flex-wrap items-center justify-center gap-2.5 pt-2")
                .children(
                  !p.auth.authenticated
                    ? h.a
                        .attr("href", `${p.auth.loginUrl}?next=${encodeURIComponent(`/box/${p.box}`)}`)
                        .id("btn-private-box-signin")
                        .class(
                          "px-4 py-2.5 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 no-underline"
                        )
                        .children("Sign in with Cloudflare →")
                    : h.span.class("hidden").children(""),
                  h.button
                    .attr("type", "button")
                    .class(
                      "px-4 py-2.5 text-xs font-medium border border-[#cdd7c9] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] hover:border-[#16a34a] cursor-pointer"
                    )
                    .on("click", p.onLabs())
                    .children("Browse Public Labs")
                )
            )
        : h.div.class("flex-1 min-h-0 flex flex-col").children(
            h.nav
              .class(
                "shrink-0 pl-2 sm:pl-3 pr-2 py-1 border-b border-[#dce3d8] dark:border-[#1e3024] bg-white/85 dark:bg-[#0b120d]/90 flex items-center justify-between gap-1 sm:gap-2 min-w-0"
              )
              .children(
                h.div.class("flex-1 min-w-0 flex items-center gap-1").children(
                  h.div.class("hidden sm:flex max-w-full min-w-0 items-center gap-1").children(
                    h.div
                      .id("spore-console-rail")
                      .class("max-w-full min-w-0 flex items-center gap-0.5 spore-hscroll spore-tab-fade")
                      .children(
                        ...p.consoles.map((c, idx) => {
                          const active = p.activeConsoleId === c.id;
                          return h.div
                            .key(`con-tab-${c.id}`)
                            .class(
                              active
                                ? "shrink-0 flex items-center border-b-2 border-[#16a34a] dark:border-[#84ff4e]"
                                : "shrink-0 flex items-center border-b-2 border-transparent"
                            )
                            .children(
                              h.button
                                .attr("type", "button")
                                .attr("data-console-tab", c.id)
                                .attr("title", c.label)
                                .class(
                                  active
                                    ? "px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-[#15803d] dark:text-[#84ff4e] cursor-pointer flex items-center gap-1.5"
                                    : "px-2.5 py-1.5 text-xs whitespace-nowrap text-[#4e6154] dark:text-[#8aa391] hover:text-[#0e1711] dark:hover:text-[#ecfdf2] cursor-pointer flex items-center gap-1.5"
                                )
                                .on("click", p.onSelectConsole(c.id))
                                .children(
                                  h.span
                                    .class(
                                      active
                                        ? "w-1.5 h-1.5 rounded-full bg-[#16a34a] dark:bg-[#84ff4e]"
                                        : "w-1.5 h-1.5 rounded-full bg-[#9fb0a4] dark:bg-[#334d3b]"
                                    )
                                    .children(""),
                                  h.span.children(c.label)
                                ),
                              idx > 0
                                ? h.button
                                    .attr("type", "button")
                                    .attr("aria-label", `Close ${c.label}`)
                                    .attr("data-close-console", c.id)
                                    .class(
                                      "pr-2 py-1.5 text-[11px] text-[#677b6e] hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                                    )
                                    .on("click", p.onCloseConsole(c.id))
                                    .children("×")
                                : h.span.class("hidden").children("")
                            );
                        })
                      )
                  ),
                  h.div.class("flex sm:hidden flex-1 min-w-0 items-center gap-1.5").children(
                    h.select
                      .attr("aria-label", "Switch console")
                      .class(
                        "flex-1 min-w-0 max-w-full px-1.5 py-1 text-xs font-mono border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#0e1611] text-[#0e1711] dark:text-[#dcfce7] cursor-pointer"
                      )
                      .on("change", (ev) => p.onSelectConsole(ev.value))
                      .children(
                        ...p.consoles.map((c, idx) =>
                          h.option
                            .key(`con-opt-${c.id}`)
                            .attr("value", c.id)
                            .attr("selected", p.activeConsoleId === c.id ? "selected" : undefined)
                            .children(`${c.label} · ${idx + 1}/${p.consoles.length}`)
                        )
                      )
                  ),
                  h.button
                    .id("btn-add-console")
                    .attr("type", "button")
                    .attr("title", "Open another independent PTY console in this Linux VM")
                    .attr("aria-label", "Add console")
                    .class(
                      "shrink-0 w-7 h-7 flex items-center justify-center text-sm leading-none font-mono border border-[#dce3d8] dark:border-[#1e3024] text-[#4e6154] dark:text-[#8aa391] hover:border-[#16a34a] hover:text-[#15803d] dark:hover:border-[#84ff4e] dark:hover:text-[#84ff4e] cursor-pointer"
                    )
                    .on("click", p.onAddConsole())
                    .children("+")
                ),

                h.div.class("shrink-0 flex items-center gap-1 sm:gap-1.5 pl-2 border-l border-[#dce3d8] dark:border-[#1e3024]").children(
                  p.boxMeta
                    ? h.button
                        .attr("type", "button")
                        .id("btn-inline-visibility")
                        .attr("title", "Box visibility (editable in Settings)")
                        .class(
                          p.boxMeta.visibility === "public"
                            ? "hidden min-[480px]:inline-flex items-center px-2 py-1 text-[10px] font-mono uppercase tracking-wider border border-[#16a34a]/50 bg-[#16a34a]/10 text-[#15803d] dark:text-[#84ff4e] cursor-pointer"
                            : "hidden min-[480px]:inline-flex items-center px-2 py-1 text-[10px] font-mono uppercase tracking-wider border border-[#dce3d8] dark:border-[#1e3024] text-[#4e6154] dark:text-[#8aa391] hover:border-[#16a34a] cursor-pointer"
                        )
                        .on("click", p.onOpenDrawer("settings"))
                        .children(p.boxMeta.visibility === "public" ? "Public" : "Private")
                    : h.span.class("hidden").children(""),
                  h.button
                    .id("btn-toggle-display")
                    .attr("type", "button")
                    .attr("title", "Toggle live Linux /dev/fb0 framebuffer display for this box")
                    .class(
                      p.boxDisplayOpen
                        ? "shrink-0 px-2 py-1 text-[11px] font-mono font-semibold border border-[#16a34a] dark:border-[#84ff4e] bg-[#16a34a]/15 dark:bg-[#84ff4e]/15 text-[#15803d] dark:text-[#84ff4e] cursor-pointer"
                        : "shrink-0 px-2 py-1 text-[11px] font-mono border border-[#dce3d8] dark:border-[#1e3024] text-[#4e6154] dark:text-[#8aa391] hover:border-[#16a34a] hover:text-[#15803d] dark:hover:border-[#84ff4e] dark:hover:text-[#84ff4e] cursor-pointer"
                    )
                    .on("click", p.onToggleBoxDisplay())
                    .children("Display"),
                  h.a
                    .attr("href", `/repo/${encodeURIComponent(p.box)}`)
                    .attr("title", "Browse workspace files, git history, and imprint seal on the web")
                    .class(
                      "shrink-0 inline-flex items-center px-2 py-1 text-[11px] font-mono border border-[#dce3d8] dark:border-[#1e3024] text-[#4e6154] dark:text-[#8aa391] hover:border-[#16a34a] hover:text-[#15803d] dark:hover:border-[#84ff4e] dark:hover:text-[#84ff4e] no-underline"
                    )
                    .children("Repo"),
                  h.a
                    .attr("href", `/preview/${encodeURIComponent(p.box)}`)
                    .attr("target", "_blank")
                    .attr("rel", "noopener")
                    .class(
                      "hidden md:inline-flex shrink-0 items-center px-2 py-1 text-[11px] font-mono border border-[#16a34a]/50 text-[#15803d] dark:text-[#84ff4e] hover:bg-[#16a34a]/10 no-underline"
                    )
                    .children("Preview ↗"),
                  ...drawerQuickJumps.map((btn) =>
                    h.button
                      .key(`quick-jump-${btn.id}`)
                      .attr("type", "button")
                      .attr("data-open-drawer", btn.id)
                      .class(
                        p.drawerTab === btn.id
                          ? "hidden xl:inline-flex shrink-0 items-center gap-1 px-2 py-1 text-[11px] font-semibold border border-[#16a34a] dark:border-[#84ff4e] bg-[#16a34a]/15 dark:bg-[#84ff4e]/15 text-[#15803d] dark:text-[#84ff4e] cursor-pointer"
                          : "hidden xl:inline-flex shrink-0 items-center gap-1 px-2 py-1 text-[11px] border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#0e1611] text-[#35463b] dark:text-[#a6bca9] hover:border-[#16a34a] dark:hover:border-[#84ff4e] cursor-pointer"
                      )
                      .on("click", p.onOpenDrawer(p.drawerTab === btn.id ? null : btn.id))
                      .children(
                        h.span.children(btn.label),
                        btn.count !== undefined
                          ? h.span
                              .class("text-[10px] px-1 bg-[#e4ece1] dark:bg-[#16241b] tabular-nums")
                              .children(String(btn.count))
                          : h.span.children("")
                      )
                  ),
                  h.button
                    .id("btn-open-controls")
                    .attr("type", "button")
                    .attr("data-open-drawer", "allowlist")
                    .attr("title", "Workspace controls: allowlist, mounts, snapshots, traces, settings")
                    .class(
                      p.drawerTab
                        ? "shrink-0 flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold border border-[#16a34a] dark:border-[#84ff4e] bg-[#16a34a]/15 dark:bg-[#84ff4e]/15 text-[#15803d] dark:text-[#84ff4e] cursor-pointer"
                        : "shrink-0 flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#0e1611] text-[#35463b] dark:text-[#a6bca9] hover:border-[#16a34a] dark:hover:border-[#84ff4e] cursor-pointer"
                    )
                    .on("click", p.onOpenDrawer(p.drawerTab ? null : "allowlist"))
                    .children(
                      h.span.children("Controls"),
                      controlsBadge > 0
                        ? h.span
                            .class("text-[10px] px-1 bg-[#e4ece1] dark:bg-[#16241b] tabular-nums")
                            .children(String(controlsBadge))
                        : h.span.children("")
                    )
                )
              ),

            h.main
              .class("flex-1 min-h-0 relative px-1.5 py-1.5 sm:px-3 sm:py-2 bg-[#f5f7f3] dark:bg-[#070b08]")
              .children(
                h.div
                  .class(!p.boxDisplayOpen && p.activeConsoleId === primaryId ? "w-full h-full" : "hidden")
                  .children(p.renderTerminal(h)),
                ...extraConsoles.map((c) =>
                  h.div
                    .key(`extra-pane-${c.id}`)
                    .class(!p.boxDisplayOpen && p.activeConsoleId === c.id ? "w-full h-full flex flex-col" : "hidden")
                    .children(p.renderExtraConsole(h, c))
                ),
                h.div
                  .key("box-display-pane")
                  .class(p.boxDisplayOpen ? "w-full h-full flex flex-col bg-[#070b08] text-[#ecfdf2] border border-[#1e3024]" : "hidden")
                  .children(
                    h.div
                      .class("shrink-0 px-3 py-2 border-b border-[#1e3024] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono")
                      .children(
                        h.span.class("text-[#8aa391]").children(
                          p.boxDisplayNotice || "Live /dev/fb0 framebuffer · run any C/fb0 app in Console 1 or launch a preset"
                        ),
                        h.div.class("flex items-center gap-1.5").children(
                          h.button
                            .id("btn-box-launch-hud")
                            .attr("type", "button")
                            .attr("disabled", p.boxDisplayBusy ? "true" : undefined)
                            .class("px-2.5 py-1 text-[11px] bg-[#16a34a] text-white font-semibold disabled:opacity-50 cursor-pointer")
                            .on("click", p.onLaunchBoxDisplay("hud"))
                            .children(p.boxDisplayBusy ? "Compiling…" : "Launch HUD"),
                          h.button
                            .id("btn-box-launch-invaders")
                            .attr("type", "button")
                            .attr("disabled", p.boxDisplayBusy ? "true" : undefined)
                            .class("px-2.5 py-1 text-[11px] border border-[#1e3024] text-[#84ff4e] hover:border-[#84ff4e] disabled:opacity-50 cursor-pointer")
                            .on("click", p.onLaunchBoxDisplay("invaders"))
                            .children("Launch Invaders")
                        )
                      ),
                    h.div.class("flex-1 min-h-0 p-4 flex items-center justify-center overflow-auto").children(
                      h.div.class("w-full max-w-[720px]").children(p.renderBoxDisplay(h))
                    )
                  )
              ),

            h.footer
              .class(
                "spore-safe-bottom shrink-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-3 px-2 sm:px-4 py-1.5 border-t border-[#dce3d8] dark:border-[#1e3024] bg-white/90 dark:bg-[#0b120d] text-[11px] text-[#4e6154] dark:text-[#6f8978]"
              )
              .children(
                h.div
                  .class("flex sm:hidden items-center justify-between gap-1")
                  .children(
                    h.div
                      .class("flex items-center gap-1 overflow-x-auto")
                      .children(
                        ...(
                          [
                            ["Tab", "\t"],
                            ["↑", "\u001b[A"],
                            ["↓", "\u001b[B"],
                            ["^C", "\u0003"],
                            ["Clear", "__CLEAR__"],
                          ] as const
                        ).map(([label, seq]) =>
                          h.button
                            .key(`mkey-${label}`)
                            .attr("type", "button")
                            .class(
                              "shrink-0 border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#0e1611] px-2.5 py-1 text-xs font-medium text-[#0e1711] dark:text-[#dcfce7] active:border-[#16a34a] dark:active:border-[#84ff4e] cursor-pointer"
                            )
                            .on("click", p.onSendKey(seq))
                            .children(label)
                        )
                      ),
                    h.div
                      .class("flex items-center gap-1 shrink-0")
                      .children(
                        h.button
                          .attr("type", "button")
                          .attr("aria-label", "Smaller terminal font")
                          .class(
                            "border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#0e1611] px-2 py-1 text-xs text-[#0e1711] dark:text-[#dcfce7] cursor-pointer"
                          )
                          .on("click", p.onAdjustFont(-1))
                          .children("A-"),
                        h.button
                          .attr("type", "button")
                          .attr("aria-label", "Larger terminal font")
                          .class(
                            "border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#0e1611] px-2 py-1 text-xs text-[#0e1711] dark:text-[#dcfce7] cursor-pointer"
                          )
                          .on("click", p.onAdjustFont(1))
                          .children("A+")
                      )
                  ),
                h.div
                  .class("flex items-center gap-2 overflow-x-auto")
                  .children(
                    h.span.class("shrink-0").children("Try:"),
                    ...imgMeta.starters.map((cmd) =>
                      h.button
                        .key(cmd)
                        .attr("type", "button")
                        .class(
                          "shrink-0 border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#0e1611] px-2 py-0.5 text-xs text-[#0e1711] dark:text-[#dcfce7] hover:border-[#16a34a] dark:hover:border-[#84ff4e] cursor-pointer"
                        )
                        .on("click", p.onRunStarter(cmd))
                        .children(cmd.length > 44 ? cmd.slice(0, 42) + "…" : cmd)
                    )
                  ),
                h.div
                  .class("hidden sm:flex items-center gap-2 shrink-0")
                  .children(
                    h.button
                      .attr("type", "button")
                      .attr("aria-label", "Smaller terminal font")
                      .class(
                        "border border-[#dce3d8] dark:border-[#1e3024] px-1.5 py-0.5 text-[11px] hover:border-[#16a34a] dark:hover:border-[#84ff4e] cursor-pointer"
                      )
                      .on("click", p.onAdjustFont(-1))
                      .children("A-"),
                    h.button
                      .attr("type", "button")
                      .attr("aria-label", "Larger terminal font")
                      .class(
                        "border border-[#dce3d8] dark:border-[#1e3024] px-1.5 py-0.5 text-[11px] hover:border-[#16a34a] dark:hover:border-[#84ff4e] cursor-pointer"
                      )
                      .on("click", p.onAdjustFont(1))
                      .children("A+"),
                    h.span
                      .class("tabular-nums")
                      .children(p.bootMs !== null ? `Linux 7.3 · ${p.bootMs}ms` : "Linux 7.3 aarch64")
                  )
              )
          ),

      !p.boxAccessError && p.drawerTab
        ? renderBoxDrawer(h, {
            box: p.box,
            tab: p.drawerTab,
            canManage,
            boxMeta: p.boxMeta,
            visibilitySaving: p.visibilitySaving,
            resetFeedback: p.resetFeedback,
            wsFiles: st.wsFiles,
            wsBytes: st.wsBytes,
            binsFetched: st.binsFetched,
            binsTotal: st.binsTotal,
            mcpServers: st.mcpServers,
            r2Files: st.r2Files,
            repoMounted: st.repoMounted,
            rules: p.netRules,
            netLog: p.netLog,
            traces: p.traces,
            tracesLoading: p.tracesLoading,
            loopFrozen: p.loopFrozen,
            loopReason: p.loopReason,
            onRefreshTraces: p.onRefreshTraces,
            onUnfreezeLoop: p.onUnfreezeLoop,
            rail: p.rail,
            doos: p.doos,
            onRailAction: p.onRailAction,
            onDoOsAction: p.onDoOsAction,
            gitCloneUrl: `${typeof location !== "undefined" ? location.origin : ""}/git/${p.box}.git`,
            allowlistForm: p.allowlistForm,
            shareEmailInput: p.shareEmailInput,
            shareBusy: p.shareBusy,
            shareError: p.shareError,
            grantedScopes: p.auth.user?.scopes || ["user-details.read"],
            snapshots: st.snapshots,
            busyAddon: st.busyAddon,
            addonNotice: st.addonNotice,
            onClose: () => p.onOpenDrawer(null),
            onSelectDrawerTab: (tab) => p.onOpenDrawer(tab),
            onAllowlistUrl: p.onAllowlistUrl,
            onToggleAllowlistMethod: p.onToggleAllowlistMethod,
            onAllowlistHeaderName: p.onAllowlistHeaderName,
            onAllowlistHeaderValue: p.onAllowlistHeaderValue,
            onAllowlistNote: p.onAllowlistNote,
            onCreateAllowlistRule: p.onCreateAllowlistRule,
            onToggleAllowlistRule: p.onToggleAllowlistRule,
            onDeleteAllowlistRule: p.onDeleteAllowlistRule,
            onShareEmailChange: p.onShareEmailChange,
            onAddShareEmail: p.onAddShareEmail,
            onRemoveShareEmail: p.onRemoveShareEmail,
            onEnableAddon: (addon) => p.onEnableAddon(addon),
            onTakeSnapshot: p.onTakeSnapshot,
            onRestoreSnapshot: p.onRestoreSnapshot,
            onSetVisibility: p.onSetVisibility,
            onReboot: p.onReboot,
            onDestroyBox: p.onDestroyBox,
          })
        : h.span.class("hidden").children("")
    );
};

export const renderLabsView = <M>(h: Html.H<M>, p: LabsViewProps<M>) => {
  const renderActiveStage = (lab: ActiveLabId) => {
    const inner =
      lab === "traces"
        ? renderTracesStage(h, p.traces, { onRun: p.researchActions.onTracesRun })
        : lab === "v8sidecar"
        ? renderV8SidecarStage(h, p.v8sidecar, {
            onPreset: p.researchActions.onV8Preset,
            onCodeChange: p.researchActions.onV8Code,
            onRun: p.researchActions.onV8Run,
          })
        : lab === "synth"
        ? renderSynthStage(h, p.synth, {
            onSelectPreset: p.researchActions.onSynthPreset,
            onExprChange: p.researchActions.onSynthExpr,
            onRun: p.researchActions.onSynthRun,
          })
        : lab === "kpatch"
        ? renderKpatchStage(h, p.kpatch, { onRun: p.researchActions.onKpatchRun })
        : lab === "savetree"
        ? renderSaveTreeStage(h, p.savetree, { onRun: p.researchActions.onSaveTreeRun })
        : lab === "browserfs"
        ? renderBrowserFsStage(h, p.browserfs, {
            onUrlChange: p.researchActions.onBrowserFsUrl,
            onRun: p.researchActions.onBrowserFsRun,
          })
        : lab === "oscilloscope"
        ? renderOscilloscopeStage(h, p.oscilloscope, {
            canvasMount: p.researchActions.renderOscCanvas(h),
            onSelectFault: p.researchActions.onOscFault,
          })
        : lab === "cam"
        ? renderCamStage(h, p.cam, { onRunFilter: p.researchActions.onCamFilter })
        : lab === "proof"
        ? renderProofStage(h, p.proof, {
            onMint: p.researchActions.onProofMint,
            onVerify: p.researchActions.onProofVerify,
          })
        : lab === "gui"
        ? renderGuiLabStage(h, p.gui, {
            canvasMount: p.guiActions.renderCanvas(h),
            onLaunch: p.guiActions.onLaunch,
            onStop: p.guiActions.onStop,
            onPromptChange: p.guiActions.onPromptChange,
            onEvolve: p.guiActions.onEvolve,
            onToggleSource: p.guiActions.onToggleSource,
          })
        : lab === "thesis"
        ? renderThesisStage(h, p.thesis, p.thesisActions)
        : lab === "timetravel"
        ? renderTimeTravelStage(h, {
            state: p.timetravel,
            onRecord: p.wave3Actions.onTtRecord,
            onSelectStep: p.wave3Actions.onTtSelectStep,
            onTakeOver: p.wave3Actions.onTtTakeOver,
            renderForkPty: p.wave3Actions.renderTtForkPty,
          })
        : lab === "tui"
          ? renderTuiStage(h, {
              state: p.tui,
              onLaunchTui: p.wave3Actions.onTuiLaunch,
              onLaunchVi: p.wave3Actions.onTuiVi,
              onHibernate: p.wave3Actions.onTuiHibernate,
              onWake: p.wave3Actions.onTuiWake,
              renderTuiPty: p.wave3Actions.renderTuiPty,
            })
          : lab === "multiplayer"
            ? renderMultiplayerStage(h, {
                state: p.multiplayer,
                onAliceDemo: p.wave3Actions.onMpAliceDemo,
                onBobDemo: p.wave3Actions.onMpBobDemo,
                onForkUniverse: p.wave3Actions.onMpForkUniverse,
                renderAlicePty: p.wave3Actions.renderMpAlicePty,
                renderBobPty: p.wave3Actions.renderMpBobPty,
              })
            : lab === "skin"
              ? renderSkinStage(h, {
                  state: p.skin,
                  onRender: p.wave3Actions.onSkinRender,
                  renderSkinPty: p.wave3Actions.renderSkinPty,
                })
              : lab === "grounding"
        ? renderGroundingStage(h, p.grounding, p.groundingActions)
        : lab === "semguard"
        ? renderSemguardStage(h, p.semguard, p.semguardActions)
        : lab === "passport"
        ? renderPassportStage(h, p.passport, p.passportActions)
        : lab === "assay"
          ? renderAssayStage(h, p.assay, p.assayActions)
          : lab === "polyglot"
            ? renderPolyglotStage(h, p.polyglot, p.onRunPolyglot)
            : lab === "tcc"
              ? renderTccStage(h, p.tcc, p.wave2Actions)
              : lab === "swarmfs"
                ? renderSwarmFsStage(h, p.swarmfs, p.wave2Actions)
                : lab === "llmfs"
                  ? renderLlmFsStage(h, p.llmfs, p.wave2Actions)
                  : lab === "cadical"
                    ? renderCadicalStage(h, p.cadical, p.wave2Actions)
                    : lab === "nats"
                      ? renderNatsStage(h, p.nats, p.wave2Actions)
                      : lab === "xray"
                        ? renderXrayStage(h, p.xray, p.wave2Actions)
                        : lab === "redteamc"
                          ? renderRedTeamCStage(h, p.redteamc, p.wave2Actions)
                          : lab === "fault"
                            ? renderFaultDiskStage(h, p.fault, p.unhingedActions)
                            : lab === "valkey"
                              ? renderValkeyStage(h, p.valkey, p.unhingedActions)
                              : lab === "heisen"
                                ? renderHeisenbugStage(h, p.heisen, p.unhingedActions)
                                : lab === "split"
                                  ? renderSplitBrainStage(h, p.split, p.unhingedActions)
                                  : lab === "detonate"
                                    ? renderDetonationStage(h, p.detonate, p.unhingedActions)
                                    : lab === "regret"
                                      ? renderRegretStage(h, p.regret, p.stageActions)
                                      : lab === "crash"
                                        ? renderCrashTestStage(h, p.crash, p.stageActions)
                                        : SPEC_ONLY_LABS.includes(lab)
                                          ? renderWaveLabStage(h, lab, p.waveHub, p.onWaveAction, p.onWaveField)
                                          : renderToolShedStage(h, p.toolshed, p.stageActions);
    return lab === "gui" ||
      lab === "timetravel" ||
      lab === "tui" ||
      lab === "multiplayer" ||
      lab === "skin" ||
      lab === "grounding" ||
      lab === "semguard" ||
      lab === "passport" ||
      lab === "assay" ||
      SPEC_ONLY_LABS.includes(lab)
      ? inner
      : h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d]").children(inner);
  };

  return h.div
    .class("min-h-screen flex flex-col bg-[#f5f7f3] dark:bg-[#070b08] text-[#0e1711] dark:text-[#ecfdf2]")
    .children(
      sharedTopBar(h, {
        activeBox: null,
        auth: p.auth,
        boxes: p.boxes,
        switcherOpen: p.switcherOpen,
        switcherQuery: p.switcherQuery,
        activeNav: "labs",
        onHome: p.onHome,
        onToggleSwitcher: p.onToggleSwitcher,
        onCloseSwitcher: p.onCloseSwitcher,
        onSwitcherQuery: p.onSwitcherQuery,
        onSelectBox: p.onSelectBox,
        onNewBox: p.onNewBox,
        onLogout: p.onLogout,
        onDocs: p.onDocs,
        onLabs: p.onLabs,
        onExplore: p.onExplore,
        onCell: p.onCell,
        onProfile: p.onProfile,
        onToggleTheme: p.onToggleTheme,
      }),
      h.main
        .class("max-w-6xl w-full mx-auto px-6 py-8 flex flex-col gap-6")
        .children(
          p.activeLab === null
            ? renderLabsDirectory(h, {
                query: p.labsQuery,
                category: p.labsCategory,
                sort: p.labsSort,
                onQuery: p.onLabsQuery,
                onSelectPrimitive: p.onLabsSelectPrimitive,
                onCategory: p.onLabsCategory,
                onSort: p.onLabsSort,
                onOpenLab: (id) => p.onSelectLab(id),
                onClearFilters: p.onLabsClearFilters,
              })
            : renderLabDetailChrome(h, {
                activeLab: p.activeLab,
                stageBody: renderActiveStage(p.activeLab),
                onBackToCatalog: () => p.onSelectLab(null),
                onOpenCategory: (cat) => p.onLabsCategory(cat),
                onOpenLab: (id) => p.onSelectLab(id),
              })
        )
    );
};
