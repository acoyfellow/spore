import type { Html } from "effect/ui/html";
import { animatedSporeMark, sharedTopBar, type AuthState, type SavedBox } from "./chrome";
import {
  renderCrashTestStage,
  renderRegretStage,
  renderToolShedStage,
  type CrashStageState,
  type RegretStageState,
  type StageActions,
  type ToolShedStageState,
} from "./stages";
import {
  renderDetonationStage,
  renderFaultDiskStage,
  renderHeisenbugStage,
  renderSplitBrainStage,
  renderValkeyStage,
  type DetonateState,
  type FaultDiskState,
  type HeisenbugState,
  type SplitBrainState,
  type UnhingedActions,
  type ValkeyStageState,
} from "./stages-unhinged";
import {
  renderCadicalStage,
  renderLlmFsStage,
  renderNatsStage,
  renderRedTeamCStage,
  renderSwarmFsStage,
  renderTccStage,
  renderXrayStage,
  type CadicalState,
  type LlmFsState,
  type NatsState,
  type RedTeamCState,
  type SwarmFsState,
  type TccRenderState,
  type Wave2Actions,
  type XrayState,
} from "./stages-unhinged2";
import {
  renderMultiplayerStage,
  renderSkinStage,
  renderTimeTravelStage,
  renderTuiStage,
  type MultiplayerState,
  type SkinState,
  type TimeTravelState,
  type TuiState,
} from "./stages-wave3";
import { renderPolyglotStage, type PolyglotState } from "./stages-polyglot";
import { renderAssayStage, type AssayState } from "./stages-assay";
import { renderPassportStage, type PassportState } from "./stages-passport";
import { renderSemguardStage, type SemguardState } from "./stages-semguard";
import { renderGroundingStage, type GroundingState } from "./stages-grounding";
import { renderThesisStage, type ThesisState } from "./stages-thesis";
import {
  renderLabDetailChrome,
  renderLabsDirectory,
  type LabCategoryId,
  type LabSortId,
} from "./labs-catalog";

export type BoxTab = "console" | "resources" | "settings";
export type StarterImageId = "blank" | "dev" | "data" | "mcp";
export type ActiveLabId =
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
  | "redteamc";

export interface StarterImage {
  readonly id: StarterImageId;
  readonly name: string;
  readonly spec: string;
  readonly starters: readonly string[];
  readonly bootCmd: string | null;
}

export const STARTER_IMAGES: readonly StarterImage[] = [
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
  readonly mcpServers: readonly string[];
  readonly r2Files: number;
  readonly repoMounted: string | null;
  readonly netAllowed: readonly string[];
  readonly snapshots: readonly SnapshotItem[];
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
  readonly boxes: readonly SavedBox[];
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
  readonly status: BoxStatus;
  readonly boxMeta: SavedBox | null;
  readonly boxAccessError: { readonly status: number; readonly error: string } | null;
  readonly visibilitySaving: boolean;
  readonly bootMs: number | null;
  readonly resetFeedback: "rebooting" | "rebooted" | "wiping" | "wiped" | null;
  readonly renderTerminal: (h: Html.H<M>) => Html.Element<M, never, Html.EventsOf<"div">, HTMLDivElement, "div">;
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
  readonly onLabsCategory: (category: LabCategoryId) => M;
  readonly onLabsSort: (sort: LabSortId) => M;
  readonly onLabsClearFilters: () => M;
}

const formatBytes = (n: number): string => {
  if (n <= 0) return "0 B";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
};

const deployHref =
  "https:" + "//deploy.workers.cloudflare.com/?url=" + encodeURIComponent("https:" + "//github.com/acoyfellow/spore");
const deploySvg = "https:" + "//deploy.workers.cloudflare.com/button";

function buildBootstrapRecipe(box: string, st: BoxStatus): string {
  const lines = [
    "git clone https:" + "//github.com/acoyfellow/spore && cd spore",
    "npm install && npm run deploy",
    "npx wrangler secret put SPORE_AUTH_TOKEN",
  ];
  const base = "https:" + "//spore.<your-subdomain>.workers.dev";
  if (st.mcpServers.includes("cfdocs")) {
    lines.push(
      `curl -X POST "${base}/api/mcpfs/mount?box=${box}" -H "Authorization: Bearer $SPORE_AUTH_TOKEN" -H 'content-type: application/json' -d '{"name":"cfdocs","url":"https:` +
        `//docs.mcp.cloudflare.com/mcp"}'`
    );
  }
  if (st.repoMounted) {
    lines.push(
      `curl -X POST "${base}/api/mount?box=${box}" -H "Authorization: Bearer $SPORE_AUTH_TOKEN" -H 'content-type: application/json' -d '{"repo":"${st.repoMounted}"}'`
    );
  }
  if (st.binsFetched > 0) {
    lines.push(
      `curl -X POST "${base}/api/bins/warm?box=${box}" -H "Authorization: Bearer $SPORE_AUTH_TOKEN" -H 'content-type: application/json' -d '{"names":["micropython","rg"]}'`
    );
  }
  if (st.netAllowed.length > 0) {
    lines.push(
      `curl -X POST "${base}/api/net/policy?box=${box}" -H "Authorization: Bearer $SPORE_AUTH_TOKEN" -H 'content-type: application/json' -d '{"allowHosts":${JSON.stringify(st.netAllowed)}}'`
    );
  }
  return lines.join("\n");
}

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
                if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) return undefined;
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
                if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) return undefined;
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

const meterBar = <M>(h: Html.H<M>, label: string, valueText: string, pct: number) =>
  h.div
    .class("p-4 border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] flex flex-col gap-2")
    .children(
      h.div
        .class("flex items-baseline justify-between text-xs")
        .children(
          h.span.class("text-[#4e6154] dark:text-[#8aa391]").children(label),
          h.span.class("font-semibold tabular-nums").children(valueText)
        ),
      h.div
        .class("h-1.5 w-full bg-[#e4ece1] dark:bg-[#16241b] overflow-hidden")
        .children(
          h.div
            .attr("style", `width:${Math.max(4, Math.min(100, Math.round(pct)))}%`)
            .class("h-full bg-[#16a34a] dark:bg-[#84ff4e] transition-all")
        )
    );

export const renderBoxView = <M>(h: Html.H<M>, p: BoxViewProps<M>) => {
  const imgMeta = STARTER_IMAGES.find((i) => i.id === p.image) || STARTER_IMAGES[0];
  const st = p.status;
  const hasCfDocs = st.mcpServers.includes("cfdocs");
  const isConsole = p.tab === "console";

  const tabs: ReadonlyArray<{ id: BoxTab; label: string; count?: string }> = [
    { id: "console", label: "Console" },
    { id: "resources", label: "Resources", count: st.snapshots.length ? String(st.snapshots.length) : undefined },
    { id: "settings", label: "Settings" },
  ];

  const addonsList: ReadonlyArray<{
    id: "r2" | "cfdocs" | "repo" | "warm" | "net";
    title: string;
    detail: string;
    active: boolean;
    statusText: string;
  }> = [
    {
      id: "r2",
      title: "/mnt/r2 Storage",
      detail: "Writable Cloudflare R2 bucket mounted inside Linux",
      active: st.r2Files > 0,
      statusText: st.r2Files > 0 ? `${st.r2Files} file(s)` : "Ready",
    },
    {
      id: "cfdocs",
      title: "Cloudflare Docs MCP",
      detail: "Mount docs.mcp.cloudflare.com as /mnt/mcp/cfdocs",
      active: hasCfDocs,
      statusText: hasCfDocs ? "Mounted" : "Off",
    },
    {
      id: "repo",
      title: "Lazy Git Repo (/repo)",
      detail: "Mount acoyfellow/spore without cloning",
      active: Boolean(st.repoMounted),
      statusText: st.repoMounted ? st.repoMounted : "Off",
    },
    {
      id: "warm",
      title: "Pre-warmed Tools (/opt/spore)",
      detail: "Load MicroPython & ripgrep eagerly from R2",
      active: st.binsFetched >= 2,
      statusText: `${st.binsFetched} / ${st.binsTotal} loaded`,
    },
    {
      id: "net",
      title: "Outbound Allowlist",
      detail: "Allow host-proxied HTTPS to api.github.com",
      active: st.netAllowed.length > 0,
      statusText: st.netAllowed.length > 0 ? st.netAllowed.join(", ") : "Deny all",
    },
  ];

  return h.div
    .class(
      isConsole
        ? "spore-console-shell flex flex-col overflow-hidden bg-[#f5f7f3] dark:bg-[#070b08] text-[#0e1711] dark:text-[#ecfdf2]"
        : "min-h-[100dvh] flex flex-col bg-[#f5f7f3] dark:bg-[#070b08] text-[#0e1711] dark:text-[#ecfdf2]"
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
        : h.nav
        .class("shrink-0 px-4 border-b border-[#dce3d8] dark:border-[#1e3024] bg-white/75 dark:bg-[#0b120d]/75 flex items-center gap-6")
        .children(
          ...tabs.map((t) => {
            const active = p.tab === t.id;
            return h.button
              .key(t.id)
              .attr("type", "button")
              .attr("data-tab", t.id)
              .class(
                active
                  ? "shrink-0 py-2.5 text-xs font-semibold text-[#15803d] dark:text-[#84ff4e] border-b-2 border-[#16a34a] dark:border-[#84ff4e] -mb-px flex items-center gap-1.5 cursor-pointer"
                  : "shrink-0 py-2.5 text-xs text-[#4e6154] dark:text-[#8aa391] hover:text-[#0e1711] dark:hover:text-[#ecfdf2] border-b-2 border-transparent -mb-px flex items-center gap-1.5 cursor-pointer"
              )
              .on("click", p.onSelectTab(t.id))
              .children(
                h.span.children(t.label),
                t.count
                  ? h.span.class("text-[10px] px-1.5 py-0.5 bg-[#e4ece1] dark:bg-[#16241b] tabular-nums").children(t.count)
                  : h.span.children("")
              );
          })
        ),

      p.boxAccessError
        ? h.span.class("hidden").children("")
        : isConsole
          ? h.div
              .class("flex-1 min-h-0 flex flex-col bg-[#f5f7f3] dark:bg-[#070b08]")
            .children(
              h.main.class("flex-1 min-h-0 relative px-1.5 py-1.5 sm:px-3 sm:py-2 bg-[#f5f7f3] dark:bg-[#070b08]").children(p.renderTerminal(h)),
              h.footer
                .class(
                  "shrink-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-3 px-2 sm:px-4 py-1.5 border-t border-[#dce3d8] dark:border-[#1e3024] bg-white/90 dark:bg-[#0b120d] text-[11px] text-[#4e6154] dark:text-[#6f8978]"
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
                              ["↑", "\x1b[A"],
                              ["↓", "\x1b[B"],
                              ["^C", "\x03"],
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
            )
        : p.tab === "resources"
          ? h.main
              .class("max-w-4xl w-full mx-auto px-6 py-8 flex flex-col gap-8")
              .children(
                h.div
                  .class("grid grid-cols-1 sm:grid-cols-3 gap-3")
                  .children(
                    meterBar(h, "Workspace (SQLite)", `${st.wsFiles} files · ${formatBytes(st.wsBytes)}`, Math.min(100, (st.wsBytes / 65536) * 100)),
                    meterBar(h, "Tools (/opt/spore)", `${st.binsFetched} / ${st.binsTotal} loaded`, (st.binsFetched / Math.max(1, st.binsTotal)) * 100),
                    meterBar(h, "Mounts", `${st.mcpServers.length} MCP · ${st.r2Files} R2`, Math.min(100, (st.mcpServers.length + st.r2Files) * 20))
                  ),
                st.addonNotice
                  ? h.div
                      .class("px-4 py-2.5 text-xs border border-[#16a34a]/40 bg-[#16a34a]/10 text-[#15803d] dark:text-[#84ff4e]")
                      .children(st.addonNotice)
                  : h.span.children(""),
                h.section
                  .class("flex flex-col gap-2.5")
                  .children(
                    h.h2.class("text-xs font-semibold uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("Mounts & Add-ons"),
                    h.div
                      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] divide-y divide-[#dce3d8] dark:divide-[#1e3024]")
                      .children(
                        ...addonsList.map((a) =>
                          h.div
                            .key(a.id)
                            .class("p-4 flex items-center justify-between gap-4")
                            .children(
                              h.div
                                .class("flex flex-col gap-0.5")
                                .children(
                                  h.div
                                    .class("flex items-center gap-2")
                                    .children(
                                      h.span.class("text-sm font-semibold").children(a.title),
                                      h.span
                                        .class(
                                          a.active
                                            ? "text-[10px] px-1.5 py-0.5 bg-[#16a34a]/15 text-[#15803d] dark:text-[#84ff4e]"
                                            : "text-[10px] px-1.5 py-0.5 bg-[#e4ece1] dark:bg-[#16241b] text-[#4e6154] dark:text-[#8aa391]"
                                        )
                                        .children(a.statusText)
                                    ),
                                  h.span.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children(a.detail)
                                ),
                              h.button
                                .attr("type", "button")
                                .attr("data-enable-addon", a.id)
                                .class(
                                  "shrink-0 px-3 py-1.5 text-xs font-semibold border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] dark:hover:border-[#84ff4e] cursor-pointer"
                                )
                                .on("click", p.onEnableAddon(a.id))
                                .children(st.busyAddon === a.id ? "Working…" : a.active ? "Refresh" : "Enable")
                            )
                        )
                      )
                  ),
                h.section
                  .class("flex flex-col gap-2.5")
                  .children(
                    h.div
                      .class("flex items-center justify-between")
                      .children(
                        h.h2.class("text-xs font-semibold uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("VM Snapshots"),
                        h.button
                          .attr("type", "button")
                          .id("btn-take-snapshot")
                          .class(
                            "px-3 py-1.5 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 cursor-pointer"
                          )
                          .on("click", p.onTakeSnapshot())
                          .children(st.busyAddon === "snapshot" ? "Saving…" : "Take Snapshot")
                      ),
                    h.div
                      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] px-4 py-3")
                      .children(
                        st.snapshots.length === 0
                          ? h.div.class("text-xs text-[#4e6154] dark:text-[#8aa391] py-2").children("No snapshots saved yet. Snapshots save compressed 4 KiB RAM page deltas in DO SQLite.")
                          : h.div
                              .class("divide-y divide-[#dce3d8] dark:divide-[#1e3024]")
                              .children(
                                ...st.snapshots.map((sn) =>
                                  h.div
                                    .key(String(sn.generation))
                                    .class("py-2.5 flex items-center justify-between text-xs")
                                    .children(
                                      h.div
                                        .class("flex items-center gap-3")
                                        .children(
                                          h.span.class("font-semibold").children(`gen #${sn.generation}`),
                                          h.span.class("text-[#4e6154] dark:text-[#8aa391]").children(sn.label || "checkpoint"),
                                          sn.bytes
                                            ? h.span.class("text-[#677b6e] tabular-nums").children(formatBytes(sn.bytes))
                                            : h.span.children("")
                                        ),
                                      h.button
                                        .attr("type", "button")
                                        .class("px-2.5 py-1 text-xs border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] cursor-pointer")
                                        .on("click", p.onRestoreSnapshot(sn.generation))
                                        .children("Restore")
                                    )
                                )
                              )
                      )
                  )
              )
          : h.main
              .class("max-w-3xl w-full mx-auto px-6 py-8 flex flex-col gap-6")
              .children(
                p.boxMeta
                  ? h.div
                      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-5 flex flex-col gap-4")
                      .children(
                        h.div
                          .class("flex flex-wrap items-center justify-between gap-3")
                          .children(
                            h.div
                              .class("flex flex-col gap-0.5")
                              .children(
                                h.h2.class("text-sm font-semibold").children("Access & Visibility"),
                                h.p
                                  .class("text-xs text-[#4e6154] dark:text-[#8aa391]")
                                  .children(
                                    p.boxMeta.visibility === "public"
                                      ? "Anyone with the link can access this box. Only you can change settings or delete it."
                                      : "Private by default. Only your account can access this box."
                                  )
                              ),
                            p.boxMeta.canManage
                              ? h.div
                                  .class("inline-flex border border-[#cdd7c9] dark:border-[#1e3024] text-xs")
                                  .children(
                                    h.button
                                      .attr("type", "button")
                                      .id("btn-vis-private")
                                      .attr("disabled", p.visibilitySaving ? "true" : undefined)
                                      .class(
                                        p.boxMeta.visibility !== "public"
                                          ? "px-3 py-1.5 font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] cursor-pointer"
                                          : "px-3 py-1.5 text-[#4e6154] dark:text-[#8aa391] hover:text-[#0e1711] dark:hover:text-[#ecfdf2] cursor-pointer"
                                      )
                                      .on("click", p.onSetVisibility("private"))
                                      .children("Private"),
                                    h.button
                                      .attr("type", "button")
                                      .id("btn-vis-public")
                                      .attr("disabled", p.visibilitySaving ? "true" : undefined)
                                      .class(
                                        p.boxMeta.visibility === "public"
                                          ? "px-3 py-1.5 font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] cursor-pointer"
                                          : "px-3 py-1.5 text-[#4e6154] dark:text-[#8aa391] hover:text-[#0e1711] dark:hover:text-[#ecfdf2] cursor-pointer"
                                      )
                                      .on("click", p.onSetVisibility("public"))
                                      .children("Public")
                                  )
                              : h.span
                                  .class("text-[11px] px-2 py-1 border border-[#dce3d8] dark:border-[#1e3024] text-[#4e6154] dark:text-[#8aa391]")
                                  .children(`Role: ${p.boxMeta.accessRole || "public"}`)
                          ),
                        p.boxMeta.visibility === "public"
                          ? h.div
                              .class("p-2.5 text-xs bg-[#f5f7f3] dark:bg-[#070b08] border border-[#dce3d8] dark:border-[#1e3024] flex items-center justify-between gap-2")
                              .children(
                                h.span.class("text-[#4e6154] dark:text-[#8aa391] truncate").children(`Share link: ${location.origin}/box/${encodeURIComponent(p.boxMeta.id || p.box)}`),
                                h.span.class("text-[10px] text-[#15803d] dark:text-[#84ff4e] shrink-0").children("PUBLIC")
                              )
                          : h.span.class("hidden").children(""),
                        h.div
                          .class("pt-2 border-t border-[#dce3d8] dark:border-[#1e3024] flex items-center justify-between text-[11px] text-[#677b6e] dark:text-[#6f8978]")
                          .children(
                            h.span.children("Invited shared boxes (email & team access)"),
                            h.span.class("uppercase tracking-wider text-[10px]").children("Coming soon")
                          )
                      )
                  : h.span.class("hidden").children(""),
                h.div
                  .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-5 flex flex-col gap-4")
                  .children(
                    h.div
                      .class("flex flex-col gap-0.5")
                      .children(
                        h.h2.class("text-sm font-semibold").children("SSH & connect to this box"),
                        h.p
                          .class("text-xs text-[#4e6154] dark:text-[#8aa391]")
                          .children("Spore exposes an interactive WebSocket shell (/ws), HTTP exec (/api/exec), and 25 MCP tools (/mcp) for every box.")
                      ),
                    h.div
                      .class("flex flex-col gap-2.5 text-xs")
                      .children(
                        h.div
                          .class("flex flex-col gap-1")
                          .children(
                            h.span.class("text-[11px] font-semibold text-[#4e6154] dark:text-[#8aa391]").children("1. Interactive SSH shell (Spore CLI)"),
                            h.pre
                              .class("p-3 text-xs bg-[#f5f7f3] dark:bg-[#070b08] border border-[#dce3d8] dark:border-[#1e3024] overflow-x-auto")
                              .children(
                                `# From any machine with Node 22+\nnpx github:acoyfellow/spore ssh ${p.box} --url ${location.origin}\n\n# Or from a local clone\nnode bin/spore.mjs ssh ${p.box} --url ${location.origin}\n\n# Against a token-locked fork\nSPORE_AUTH_TOKEN=<token> node bin/spore.mjs ssh ${p.box} --url <your-url>`
                              )
                          ),
                        h.div
                          .class("flex flex-col gap-1")
                          .children(
                            h.span.class("text-[11px] font-semibold text-[#4e6154] dark:text-[#8aa391]").children("2. Direct WebSocket shell (websocat) · HTTP exec · MCP"),
                            h.pre
                              .class("p-3 text-xs bg-[#f5f7f3] dark:bg-[#070b08] border border-[#dce3d8] dark:border-[#1e3024] overflow-x-auto")
                              .children(
                                `# Raw interactive WebSocket\nwebsocat "${location.origin.replace(/^http/, "ws")}/ws?box=${encodeURIComponent(p.box)}&format=raw"\n\n# One-shot HTTP exec\ncurl -s -X POST "${location.origin}/api/exec?box=${encodeURIComponent(p.box)}" \\\n  -H 'content-type: application/json' \\\n  -d '{"cmd":"uname -a"}'\n\n# Streamable HTTP MCP (25 tools)\n${location.origin}/mcp?box=${encodeURIComponent(p.box)}`
                              )
                          )
                      )
                  ),

                h.div
                  .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-5 flex flex-col gap-4")
                  .children(
                    h.div
                      .class("flex flex-wrap items-center justify-between gap-3")
                      .children(
                        h.div
                          .class("flex flex-col gap-0.5")
                          .children(
                            h.h2.class("text-sm font-semibold").children("Fork & make it yours"),
                            h.p.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children("This site is an open public demo. Fork to run private boxes on your own Cloudflare account.")
                          ),
                        h.a
                          .attr("href", deployHref)
                          .attr("target", "_blank")
                          .attr("rel", "noopener noreferrer")
                          .class("hover:opacity-90")
                          .children(h.img.attrs({ src: deploySvg, alt: "Deploy to Cloudflare", class: "h-8 w-auto block" }))
                      ),
                    h.pre
                      .class("p-3 text-xs bg-[#f5f7f3] dark:bg-[#070b08] border border-[#dce3d8] dark:border-[#1e3024] overflow-x-auto")
                      .children(buildBootstrapRecipe(p.box, st)),
                    h.div
                      .class("grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-[#4e6154] dark:text-[#8aa391]")
                      .children(
                        h.div.class("p-2.5 border border-[#dce3d8] dark:border-[#1e3024]").children(
                          h.div.class("font-semibold text-[#0e1711] dark:text-[#ecfdf2]").children("wrangler.jsonc"),
                          h.div.children("DO, R2 & custom domain")
                        ),
                        h.div.class("p-2.5 border border-[#dce3d8] dark:border-[#1e3024]").children(
                          h.div.class("font-semibold text-[#0e1711] dark:text-[#ecfdf2]").children("src/mcp-fs.mjs"),
                          h.div.children("Default /mnt/mcp mounts")
                        ),
                        h.div.class("p-2.5 border border-[#dce3d8] dark:border-[#1e3024]").children(
                          h.div.class("font-semibold text-[#0e1711] dark:text-[#ecfdf2]").children("site/src/droplet.ts"),
                          h.div.children("Images, tabs & console UI")
                        )
                      )
                  ),

                h.div
                  .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-5 flex flex-col gap-3")
                  .children(
                    h.h2.class("text-sm font-semibold").children("Add authentication on your fork (already wired)"),
                    h.div
                      .class("grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs")
                      .children(
                        h.div
                          .class("p-3.5 border border-[#dce3d8] dark:border-[#1e3024] flex flex-col gap-1.5")
                          .children(
                            h.span.class("font-semibold").children("1. Cloudflare Access (teams & browser)"),
                            h.span
                              .class("text-[#4e6154] dark:text-[#8aa391] leading-relaxed")
                              .children("Put Access in front of your custom domain (0 code changes). Spore reads Cf-Access-Authenticated-User-Email and isolates every user's boxes automatically.")
                          ),
                        h.div
                          .class("p-3.5 border border-[#dce3d8] dark:border-[#1e3024] flex flex-col gap-1.5")
                          .children(
                            h.span.class("font-semibold").children("2. Bearer token (agents & CI)"),
                            h.span
                              .class("text-[#4e6154] dark:text-[#8aa391] leading-relaxed")
                              .children("Run `npx wrangler secret put SPORE_AUTH_TOKEN`. When set, /api/*, /mcp, and /ws/* fail closed with 401 unless Authorization: Bearer <token> is sent.")
                          )
                      )
                  ),

                h.div
                  .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] divide-y divide-[#dce3d8] dark:divide-[#1e3024]")
                  .children(
                    h.div
                      .class("p-5 flex items-center justify-between gap-4")
                      .children(
                        h.div
                          .class("flex flex-col gap-0.5")
                          .children(
                            h.span.class("text-sm font-semibold").children("Reboot VM"),
                            h.span.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children("Restart Linux while keeping /workspace files.")
                          ),
                        h.button
                          .attr("type", "button")
                          .id("btn-reboot")
                          .class("px-3.5 py-1.5 text-xs font-semibold border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] cursor-pointer")
                          .on("click", p.onReboot(false))
                          .children(p.resetFeedback === "rebooting" ? "Rebooting…" : p.resetFeedback === "rebooted" ? "Rebooted ✓" : "Reboot")
                      ),
                    h.div
                      .class("p-5 flex items-center justify-between gap-4")
                      .children(
                        h.div
                          .class("flex flex-col gap-0.5")
                          .children(
                            h.span.class("text-sm font-semibold text-red-700 dark:text-red-400").children("Destroy Box"),
                            h.span.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children("Wipe workspace files and remove this box from your list.")
                          ),
                        h.button
                          .attr("type", "button")
                          .id("btn-destroy-box")
                          .class("px-3.5 py-1.5 text-xs font-semibold border border-red-500/50 text-red-700 dark:text-red-400 hover:bg-red-500/10 cursor-pointer")
                          .on("click", p.onDestroyBox())
                          .children("Destroy Box")
                      )
                  )
              )
    );
};

export const renderLabsView = <M>(h: Html.H<M>, p: LabsViewProps<M>) => {
  const renderActiveStage = (lab: ActiveLabId) => {
    const inner =
      lab === "thesis"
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
                                        : renderToolShedStage(h, p.toolshed, p.stageActions);
    return lab === "timetravel" ||
      lab === "tui" ||
      lab === "multiplayer" ||
      lab === "skin" ||
      lab === "grounding" ||
      lab === "semguard" ||
      lab === "passport" ||
      lab === "assay"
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
