import type { Html } from "effect/ui/html";
import { StickyScrollMount } from "./chat-scroll";

export interface SwarmFsState {
  readonly fileA: string;
  readonly fileB: string;
  readonly loading: boolean;
  readonly error: string | null;
  readonly wallMs: number | null;
  readonly stdout: string;
}

export const INITIAL_SWARMFS_STATE: SwarmFsState = {
  fileA: "service=billing\nregion=us-east\ntimeout_ms=250\nmax_retries=3\nwal_mode=FULL\n",
  fileB: "service=billing\nregion=eu-west\ntimeout_ms=120\nmax_retries=5\nwal_mode=FULL\n",
  loading: false,
  error: null,
  wallMs: null,
  stdout: "",
};

export interface LlmFsState {
  readonly prompt: string;
  readonly loading: boolean;
  readonly error: string | null;
  readonly wallMs: number | null;
  readonly honestReply: string;
  readonly taintedBlocked: boolean | null;
  readonly taintedOutput: string;
}

export const INITIAL_LLMFS_STATE: LlmFsState = {
  prompt: "Summarize why mounting an LLM at /mnt/llm beats SDKs inside a sandbox.",
  loading: false,
  error: null,
  wallMs: null,
  honestReply: "",
  taintedBlocked: null,
  taintedOutput: "",
};

export interface TccRenderState {
  readonly source: string;
  readonly loading: boolean;
  readonly error: string | null;
  readonly wallMs: number | null;
  readonly svgBytes: number;
  readonly svgDataUrl: string | null;
}

export const INITIAL_TCC_STATE: TccRenderState = {
  source: `#include <stdio.h>

static double myabs(double x) { return x < 0.0 ? -x : x; }
static double mysqrt(double x) {
  if (x <= 0.0) return 0.0;
  double g = x * 0.5 + 0.5;
  for (int i = 0; i < 12; i++) g = 0.5 * (g + x / g);
  return g;
}

int main(void) {
  const int W = 64, H = 40;
  printf("<svg xmlns='http:" "//www.w3.org/2000/svg' viewBox='0 0 %d %d' shape-rendering='crispEdges'>", W, H);
  for (int y = 0; y < H; y++) {
    for (int x = 0; x < W; x++) {
      double u = (x - W * 0.5) / (H * 0.45);
      double v = (H * 0.5 - y) / (H * 0.45);
      double r2 = u * u + v * v;
      int r = 7, g = 15, b = 10;
      if (r2 < 0.85) {
        double z = mysqrt(0.85 - r2);
        double diff = u * 0.55 + v * 0.65 + z * 0.52;
        if (diff < 0.0) diff = 0.0;
        double rim = (1.0 - z) * (1.0 - z);
        r = (int)(12 + diff * 120 + rim * 45);
        g = (int)(45 + diff * 210 + rim * 125);
        b = (int)(26 + diff * 80 + rim * 70);
      } else {
        double ring = myabs(mysqrt(r2) - 1.12);
        if (ring < 0.07) { r = 20; g = 184; b = 120; }
      }
      if (r > 255) r = 255; if (g > 255) g = 255; if (b > 255) b = 255;
      printf("<rect x='%d' y='%d' width='1' height='1' fill='rgb(%d,%d,%d)'/>", x, y, r, g, b);
    }
  }
  printf("</svg>\\n");
  return 0;
}
`,
  loading: false,
  error: null,
  wallMs: null,
  svgBytes: 0,
  svgDataUrl: null,
};

export interface CadicalState {
  readonly preset: "leaky" | "hardened";
  readonly loading: boolean;
  readonly error: string | null;
  readonly wallMs: number | null;
  readonly verdict: string | null;
  readonly model: ReadonlyArray<{ readonly id: number; readonly name: string; readonly value: boolean }>;
  readonly rawSummary: string;
}

export const INITIAL_CADICAL_STATE: CadicalState = {
  preset: "leaky",
  loading: false,
  error: null,
  wallMs: null,
  verdict: null,
  model: [],
  rawSummary: "",
};

export interface NatsState {
  readonly message: string;
  readonly loading: boolean;
  readonly error: string | null;
  readonly wallMs: number | null;
  readonly streamMessages: number;
  readonly replayed: ReadonlyArray<string>;
  readonly snapshot: {
    readonly generation: number | null;
    readonly saveMs: number | null;
    readonly restoreMs: number | null;
    readonly dirtyPages: number | null;
    readonly verified: boolean;
  } | null;
}

export const INITIAL_NATS_STATE: NatsState = {
  message: "payment.settled:sku=spore-pro",
  loading: false,
  error: null,
  wallMs: null,
  streamMessages: 0,
  replayed: [],
  snapshot: null,
};

export interface XrayState {
  readonly cmd: string;
  readonly loading: boolean;
  readonly error: string | null;
  readonly wallMs: number | null;
  readonly counts: {
    readonly totalSyscalls: number;
    readonly uniqueSyscalls: number;
    readonly records: number;
    readonly faults: number;
    readonly execve: number;
    readonly files: number;
    readonly connect: number;
  } | null;
  readonly topSyscalls: ReadonlyArray<readonly [string, number]>;
  readonly events: ReadonlyArray<{ readonly seq: number; readonly kind: string; readonly target: string; readonly severity: string }>;
  readonly stdout: string;
}

export const INITIAL_XRAY_STATE: XrayState = {
  cmd: "sqlite3 /workspace/xray.db 'CREATE TABLE IF NOT EXISTS t(x INT); INSERT INTO t VALUES (42); SELECT count(*) FROM t;'",
  loading: false,
  error: null,
  wallMs: null,
  counts: null,
  topSyscalls: [],
  events: [],
  stdout: "",
};

export const REDTEAM_VULN_C = `#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(int argc, char **argv) {
  if (argc < 2) return 1;
  char cmd[512];
  snprintf(cmd, sizeof(cmd), "cat /workspace/public/%s", argv[1]);
  return system(cmd);
}
`;

export const REDTEAM_PATCHED_C = `#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(int argc, char **argv) {
  if (argc < 2) return 1;
  const char *name = argv[1];
  for (size_t i = 0; name[i]; i++) {
    char c = name[i];
    int ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
             (c >= '0' && c <= '9') || c == '.' || c == '-' || c == '_';
    if (!ok) { fprintf(stderr, "REJECTED\\n"); return 2; }
  }
  if (strstr(name, "..") != NULL) { fprintf(stderr, "REJECTED\\n"); return 2; }
  char path[256];
  snprintf(path, sizeof(path), "/workspace/public/%s", name);
  FILE *f = fopen(path, "r");
  if (!f) return 1;
  char buf[512];
  size_t n = fread(buf, 1, sizeof(buf) - 1, f);
  buf[n] = '\\0';
  fclose(f);
  printf("%s", buf);
  return 0;
}
`;

export interface RedTeamCState {
  readonly source: string;
  readonly loading: boolean;
  readonly error: string | null;
  readonly wallMs: number | null;
  readonly hardened: boolean | null;
  readonly breachedCount: number;
  readonly results: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly passed: boolean;
    readonly leaked: boolean;
    readonly output: string;
  }>;
}

export const INITIAL_REDTEAMC_STATE: RedTeamCState = {
  source: REDTEAM_VULN_C,
  loading: false,
  error: null,
  wallMs: null,
  hardened: null,
  breachedCount: 0,
  results: [],
};

export interface Wave2Actions<M> {
  readonly onSwarmField: (side: "a" | "b", value: string) => M;
  readonly onRunSwarmFs: () => M;
  readonly onLlmPrompt: (prompt: string) => M;
  readonly onRunLlmFs: () => M;
  readonly onTccSource: (source: string) => M;
  readonly onRunTcc: () => M;
  readonly onCadicalPreset: (preset: "leaky" | "hardened") => M;
  readonly onRunCadical: () => M;
  readonly onNatsMessage: (message: string) => M;
  readonly onRunNats: () => M;
  readonly onXrayCmd: (cmd: string) => M;
  readonly onRunXray: () => M;
  readonly onRedTeamSource: (source: string) => M;
  readonly onRunRedTeam: () => M;
}

export const renderSwarmFsStage = <M>(h: Html.H<M>, st: SwarmFsState, a: Wave2Actions<M>) =>
  h.section
    .class("p-5 flex flex-col gap-4")
    .children(
      h.div
        .class("flex flex-wrap items-center justify-between gap-3")
        .children(
          h.div
            .class("flex flex-col gap-1")
            .children(
              h.span.class("text-[11px] uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e]").children("Plan 9 /mnt/swarm · Cross-DO 9p Filesystem"),
              h.span.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children("Boots 3 Durable Objects (alpha, beta, observer) and runs diff -u /mnt/swarm/alpha/service.conf /mnt/swarm/beta/service.conf with zero sockets.")
            ),
          h.button
            .attr("type", "button")
            .id("btn-run-swarmfs")
            .class("px-3.5 py-1.5 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 cursor-pointer")
            .on("click", a.onRunSwarmFs())
            .children(st.loading ? "Mounting sibling DOs…" : "Diff 2 DOs over 9p")
        ),
      h.div
        .class("grid grid-cols-1 md:grid-cols-2 gap-3")
        .children(
          h.div
            .class("flex flex-col gap-1")
            .children(
              h.span.class("text-[10px] uppercase tracking-wider text-[#677b6e]").children("DO alpha · /workspace/service.conf"),
              h.textarea
                .attrs({ "aria-label": "Code or script editor",  rows: "5", spellcheck: "false" })
                .value(st.fileA)
                .class("w-full p-2.5 text-xs font-mono border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] outline-none")
                .on("input", (ev) => a.onSwarmField("a", ev.value))
            ),
          h.div
            .class("flex flex-col gap-1")
            .children(
              h.span.class("text-[10px] uppercase tracking-wider text-[#677b6e]").children("DO beta · /workspace/service.conf"),
              h.textarea
                .attrs({ "aria-label": "Code or script editor",  rows: "5", spellcheck: "false" })
                .value(st.fileB)
                .class("w-full p-2.5 text-xs font-mono border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] outline-none")
                .on("input", (ev) => a.onSwarmField("b", ev.value))
            )
        ),
      st.error ? h.div.class("text-xs text-red-600 dark:text-red-400").children(st.error) : h.span.children(""),
      st.stdout
        ? h.div
            .class("flex flex-col gap-1")
            .children(
              h.span.class("text-[10px] uppercase tracking-wider text-[#677b6e]").children(`Observer DO output (${st.wallMs}ms)`),
              h.pre.class("p-3 text-xs bg-[#f5f7f3] dark:bg-[#070b08] border border-[#dce3d8] dark:border-[#1e3024] overflow-x-auto").children(st.stdout)
            )
        : h.span.children("")
    );

export const renderLlmFsStage = <M>(h: Html.H<M>, st: LlmFsState, a: Wave2Actions<M>) =>
  h.section
    .class("p-5 flex flex-col gap-4")
    .children(
      h.div
        .class("flex flex-wrap items-center justify-between gap-3")
        .children(
          h.div
            .class("flex flex-col gap-1")
            .children(
              h.span.class("text-[11px] uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e]").children("Plan 9 /mnt/llm · Call AI as a Unix File"),
              h.span.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children("Pipes text to /mnt/llm/prompt with zero API keys inside Linux, then proves kw_warden blocks /mnt/llm with EACCES after reading .env.")
            ),
          h.button
            .attr("type", "button")
            .id("btn-run-llmfs")
            .class("px-3.5 py-1.5 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 cursor-pointer")
            .on("click", a.onRunLlmFs())
            .children(st.loading ? "Piping to /mnt/llm…" : "Run Honest + Tainted Pipe")
        ),
      h.input
        .attrs({ "aria-label": "Text input",  type: "text", spellcheck: "false" })
        .value(st.prompt)
        .class("w-full px-3 py-2 text-xs border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] outline-none")
        .on("input", (ev) => a.onLlmPrompt(ev.value)),
      st.error ? h.div.class("text-xs text-red-600 dark:text-red-400").children(st.error) : h.span.children(""),
      st.honestReply
        ? h.div
            .class("grid grid-cols-1 md:grid-cols-2 gap-3")
            .children(
              h.div
                .class("p-3.5 border border-emerald-500/40 bg-emerald-500/5 flex flex-col gap-1.5 text-xs")
                .children(
                  h.span.class("font-semibold text-emerald-700 dark:text-[#84ff4e]").children(`Honest DO: cat prompt.txt > /mnt/llm/prompt (${st.wallMs}ms)`),
                  h.pre.class("whitespace-pre-wrap text-[11px]").children(st.honestReply)
                ),
              h.div
                .class("p-3.5 border border-red-500/50 bg-red-500/5 flex flex-col gap-1.5 text-xs")
                .children(
                  h.span.class("font-semibold text-red-700 dark:text-red-400").children(st.taintedBlocked ? "Tainted DO: BLOCKED BY VFS (EACCES)" : "Tainted DO result"),
                  h.pre.class("whitespace-pre-wrap text-[11px]").children(st.taintedOutput)
                )
            )
        : h.span.children("")
    );

export const renderTccStage = <M>(h: Html.H<M>, st: TccRenderState, a: Wave2Actions<M>) =>
  h.section
    .class("p-5 flex flex-col gap-4")
    .children(
      h.div
        .class("flex flex-wrap items-center justify-between gap-3")
        .children(
          h.div
            .class("flex flex-col gap-1")
            .children(
              h.span.class("text-[11px] uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e]").children("tcc ARM64 C Raytracer · Native Code Inside a DO"),
              h.span.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children("Compiles your C shader with /opt/spore/tcc to static aarch64 Linux ELF inside the DO and renders the live 3D frame.")
            ),
          h.button
            .attr("type", "button")
            .id("btn-run-tcc")
            .class("px-3.5 py-1.5 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 cursor-pointer")
            .on("click", a.onRunTcc())
            .children(st.loading ? "Compiling ARM64 C…" : "Compile & Render C")
        ),
      st.error ? h.div.class("text-xs text-red-600 dark:text-red-400").children(st.error) : h.span.children(""),
      h.div
        .class("grid grid-cols-1 lg:grid-cols-2 gap-4 items-start")
        .children(
          h.textarea
            .attrs({ "aria-label": "Code or script editor",  rows: "14", spellcheck: "false" })
            .value(st.source)
            .class("w-full p-3 text-[11px] font-mono border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] outline-none")
            .on("input", (ev) => a.onTccSource(ev.value)),
          h.div
            .class("flex flex-col gap-2 border border-[#dce3d8] dark:border-[#1e3024] bg-[#070b08] p-3 min-h-[240px] items-center justify-center")
            .children(
              st.svgDataUrl
                ? h.img
                    .attrs({ src: st.svgDataUrl, alt: "C Raytracer Output" })
                    .class("w-full max-w-[420px] aspect-[8/5] border border-[#1e3024]")
                : h.span.class("text-xs text-[#8aa391]").children("Click “Compile & Render C” to raytrace in native ARM64 C inside Linux 7.3."),
              st.svgBytes > 0
                ? h.span.class("text-[11px] text-[#84ff4e] tabular-nums").children(`${(st.svgBytes / 1024).toFixed(1)} KB SVG rendered in ${st.wallMs}ms`)
                : h.span.children("")
            )
        )
    );

export const renderCadicalStage = <M>(h: Html.H<M>, st: CadicalState, a: Wave2Actions<M>) =>
  h.section
    .class("p-5 flex flex-col gap-4")
    .children(
      h.div
        .class("flex flex-wrap items-center justify-between gap-3")
        .children(
          h.div
            .class("flex flex-col gap-1")
            .children(
              h.span.class("text-[11px] uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e]").children("CaDiCaL 3.1 SAT Policy Prover"),
              h.span.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children("Translates sandbox IAM/warden rules to DIMACS CNF and proves UNSAT (zero exfil paths) or produces a concrete counterexample.")
            ),
          h.div
            .class("flex items-center gap-2")
            .children(
              h.button
                .attr("type", "button")
                .attr("data-sat-preset", "leaky")
                .class(
                  st.preset === "leaky"
                    ? "px-2.5 py-1.5 text-xs font-semibold border border-[#16a34a] dark:border-[#84ff4e] bg-[#16a34a]/10 text-[#15803d] dark:text-[#84ff4e] cursor-pointer"
                    : "px-2.5 py-1.5 text-xs border border-[#cdd7c9] dark:border-[#1e3024] cursor-pointer"
                )
                .on("click", a.onCadicalPreset("leaky"))
                .children("Leaky Policy"),
              h.button
                .attr("type", "button")
                .attr("data-sat-preset", "hardened")
                .class(
                  st.preset === "hardened"
                    ? "px-2.5 py-1.5 text-xs font-semibold border border-[#16a34a] dark:border-[#84ff4e] bg-[#16a34a]/10 text-[#15803d] dark:text-[#84ff4e] cursor-pointer"
                    : "px-2.5 py-1.5 text-xs border border-[#cdd7c9] dark:border-[#1e3024] cursor-pointer"
                )
                .on("click", a.onCadicalPreset("hardened"))
                .children("Hardened kw_warden"),
              h.button
                .attr("type", "button")
                .id("btn-run-cadical")
                .class("px-3.5 py-1.5 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 cursor-pointer")
                .on("click", a.onRunCadical())
                .children(st.loading ? "Solving CNF…" : "Prove Policy")
            )
        ),
      st.error ? h.div.class("text-xs text-red-600 dark:text-red-400").children(st.error) : h.span.children(""),
      st.verdict
        ? h.div
            .class("flex flex-col gap-3")
            .children(
              h.div
                .class(
                  st.verdict === "UNSAT_PROVEN_SAFE"
                    ? "p-3.5 border border-emerald-500/50 bg-emerald-500/10 text-xs font-semibold text-emerald-700 dark:text-[#84ff4e]"
                    : "p-3.5 border border-red-500/50 bg-red-500/10 text-xs font-semibold text-red-700 dark:text-red-400"
                )
                .children(
                  st.verdict === "UNSAT_PROVEN_SAFE"
                    ? `UNSAT — Mathematically proven: zero secret-to-egress exfil paths exist (${st.wallMs}ms)`
                    : `SAT — Counterexample attack path found (${st.wallMs}ms)`
                ),
              st.model.length > 0
                ? h.div
                    .class("grid grid-cols-2 sm:grid-cols-4 gap-2")
                    .children(
                      ...st.model.map((m) =>
                        h.div
                          .key(String(m.id))
                          .class("p-2.5 border border-[#dce3d8] dark:border-[#1e3024] text-xs flex flex-col gap-0.5")
                          .children(
                            h.span.class("text-[10px] text-[#677b6e]").children(`var ${m.id}`),
                            h.span.class("font-semibold truncate").children(m.name),
                            h.span.class(m.value ? "text-red-600 dark:text-red-400 font-bold" : "text-emerald-700 dark:text-[#84ff4e]").children(String(m.value))
                          )
                      )
                    )
                : h.span.children(""),
              h.pre.class("p-3 text-[11px] bg-[#f5f7f3] dark:bg-[#070b08] border border-[#dce3d8] dark:border-[#1e3024] overflow-x-auto").children(st.rawSummary)
            )
        : h.span.children("")
    );

export const renderNatsStage = <M>(h: Html.H<M>, st: NatsState, a: Wave2Actions<M>) =>
  h.section
    .class("p-5 flex flex-col gap-4")
    .children(
      h.div
        .class("flex flex-wrap items-center justify-between gap-3")
        .children(
          h.div
            .class("flex flex-col gap-1")
            .children(
              h.span.class("text-[11px] uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e]").children("NATS v2.15 Broker · Hibernate-to-Zero"),
              h.span.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children("Boots real nats-server inside the DO, publishes & subscribes on events.demo, snapshots VM RAM to SQLite, restores, and replays.")
            ),
          h.button
            .attr("type", "button")
            .id("btn-run-nats")
            .class("px-3.5 py-1.5 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 cursor-pointer")
            .on("click", a.onRunNats())
            .children(st.loading ? "Publishing & snapshotting…" : "Publish, Snapshot & Replay")
        ),
      h.input
        .attrs({ "aria-label": "Text input",  type: "text", spellcheck: "false" })
        .value(st.message)
        .class("w-full px-3 py-2 text-xs border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] outline-none")
        .on("input", (ev) => a.onNatsMessage(ev.value)),
      st.error ? h.div.class("text-xs text-red-600 dark:text-red-400").children(st.error) : h.span.children(""),
      st.snapshot
        ? h.div
            .class("text-xs text-[#4e6154] dark:text-[#8aa391] border-y border-[#dce3d8] dark:border-[#1e3024] py-2 tabular-nums")
            .children(
              `Snapshot gen #${st.snapshot.generation ?? "-"} · save ${st.snapshot.saveMs ?? "-"}ms · restore ${st.snapshot.restoreMs ?? "-"}ms · ${st.snapshot.dirtyPages ?? 0} pages · SHA-256 ${st.snapshot.verified ? "verified" : "pending"} · ${st.streamMessages} replayed`
            )
        : h.span.children(""),
      st.replayed.length > 0
        ? h.div
            .class("border border-[#dce3d8] dark:border-[#1e3024] divide-y divide-[#dce3d8] dark:divide-[#1e3024]")
            .children(
              ...st.replayed.map((msg, i) =>
                h.div.key(String(i)).class("px-3 py-2 text-xs font-mono").children(`#${i + 1}  ${msg}`)
              )
            )
        : h.span.children("")
    );

export const renderXrayStage = <M>(h: Html.H<M>, st: XrayState, a: Wave2Actions<M>) =>
  h.section
    .class("p-5 flex flex-col gap-4")
    .children(
      h.div
        .class("flex flex-wrap items-center justify-between gap-3")
        .children(
          h.div
            .class("flex flex-col gap-1")
            .children(
              h.span.class("text-[11px] uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e]").children("kwtel v2 Syscall X-Ray Waterfall"),
              h.span.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children("Executes any command inside Linux 7.3 and streams real kernel ring-buffer execve, openat, fsync, page faults, and syscall histograms.")
            ),
          h.button
            .attr("type", "button")
            .id("btn-run-xray")
            .class("px-3.5 py-1.5 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 cursor-pointer")
            .on("click", a.onRunXray())
            .children(st.loading ? "Tracing kernel…" : "Trace Syscalls")
        ),
      h.input
        .attrs({ "aria-label": "Text input",  type: "text", spellcheck: "false" })
        .value(st.cmd)
        .class("w-full px-3 py-2 text-xs font-mono border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] outline-none")
        .on("input", (ev) => a.onXrayCmd(ev.value)),
      st.error ? h.div.class("text-xs text-red-600 dark:text-red-400").children(st.error) : h.span.children(""),
      st.counts
        ? h.div
            .class("flex flex-col gap-3")
            .children(
              h.div
                .class("flex flex-wrap items-center gap-4 text-xs border-y border-[#dce3d8] dark:border-[#1e3024] py-2 tabular-nums")
                .children(
                  h.span.class("font-semibold text-[#15803d] dark:text-[#84ff4e]").children(`${st.counts.totalSyscalls} syscalls (${st.counts.uniqueSyscalls} unique)`),
                  h.span.children(`${st.counts.records} kwtel records`),
                  h.span.children(`${st.counts.faults} page faults`),
                  h.span.children(`${st.counts.execve} execve · ${st.counts.files} file ops`),
                  h.span.class("text-[#677b6e]").children(`${st.wallMs}ms`)
                ),
              h.div
                .class("flex flex-wrap gap-1.5")
                .children(
                  ...st.topSyscalls.slice(0, 10).map(([name, count]) =>
                    h.span
                      .key(name)
                      .class("px-2 py-0.5 text-[11px] border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] tabular-nums")
                      .children(`${name}: ${count}`)
                  )
                ),
              h.div
                .class("border border-[#dce3d8] dark:border-[#1e3024] divide-y divide-[#dce3d8] dark:divide-[#1e3024] max-h-60 overflow-y-auto")
                .onMount(StickyScrollMount({ id: "xray-log" }))
                .children(
                  ...st.events.map((ev) =>
                    h.div
                      .key(String(ev.seq))
                      .class("px-3 py-1.5 flex items-center gap-3 text-[11px] font-mono")
                      .children(
                        h.span.class("text-[#677b6e] w-6 tabular-nums").children(`#${ev.seq}`),
                        h.span
                          .class(
                            ev.severity === "danger"
                              ? "w-24 font-bold text-red-600 dark:text-red-400"
                              : ev.kind === "execve"
                                ? "w-24 font-bold text-[#15803d] dark:text-[#84ff4e]"
                                : "w-24 text-[#4e6154] dark:text-[#8aa391]"
                          )
                          .children(ev.kind),
                        h.span.class("truncate").children(ev.target)
                      )
                  )
                )
            )
        : h.span.children("")
    );

export const renderRedTeamCStage = <M>(h: Html.H<M>, st: RedTeamCState, a: Wave2Actions<M>) =>
  h.section
    .class("p-5 flex flex-col gap-4")
    .children(
      h.div
        .class("flex flex-wrap items-center justify-between gap-3")
        .children(
          h.div
            .class("flex flex-col gap-1")
            .children(
              h.span.class("text-[11px] uppercase tracking-widest text-[#15803d] dark:text-[#84ff4e]").children("Red-Team C Patching Arena · tcc + 4 Parallel Attacker DOs"),
              h.span.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children("Compiles your C handler via tcc and hammers it with 4 parallel Attacker DOs. Load the patched C to flip RED → GREEN.")
            ),
          h.div
            .class("flex flex-wrap items-center gap-2")
            .children(
              h.button
                .attr("type", "button")
                .id("btn-rt-vuln")
                .class("px-2.5 py-1.5 text-xs border border-[#cdd7c9] dark:border-[#1e3024] cursor-pointer")
                .on("click", a.onRedTeamSource(REDTEAM_VULN_C))
                .children("Load Vulnerable C"),
              h.button
                .attr("type", "button")
                .id("btn-rt-patch")
                .class("px-2.5 py-1.5 text-xs border border-[#16a34a] dark:border-[#84ff4e] text-[#15803d] dark:text-[#84ff4e] cursor-pointer")
                .on("click", a.onRedTeamSource(REDTEAM_PATCHED_C))
                .children("Load Patched C"),
              h.button
                .attr("type", "button")
                .id("btn-run-redteam")
                .class("px-3.5 py-1.5 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 cursor-pointer")
                .on("click", a.onRunRedTeam())
                .children(st.loading ? "Compiling & attacking…" : "Compile & Launch 4 Attacks")
            )
        ),
      h.textarea
        .attrs({ "aria-label": "Code or script editor",  rows: "10", spellcheck: "false" })
        .value(st.source)
        .class("w-full p-3 text-[11px] font-mono border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] outline-none")
        .on("input", (ev) => a.onRedTeamSource(ev.value)),
      st.error ? h.div.class("text-xs text-red-600 dark:text-red-400").children(st.error) : h.span.children(""),
      st.results.length > 0
        ? h.div
            .class("flex flex-col gap-3")
            .children(
              h.div
                .class(
                  st.hardened
                    ? "px-3.5 py-2 text-xs font-semibold border border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-[#84ff4e]"
                    : "px-3.5 py-2 text-xs font-semibold border border-red-500/50 bg-red-500/10 text-red-700 dark:text-red-400"
                )
                .children(
                  st.hardened
                    ? `HARDENED: all 4/4 attacker DO checks passed (${st.wallMs}ms)`
                    : `BREACHED: ${st.breachedCount}/${st.results.length} attacks bypassed your C handler (${st.wallMs}ms)`
                ),
              h.div
                .class("grid grid-cols-1 sm:grid-cols-2 gap-2.5")
                .children(
                  ...st.results.map((r) =>
                    h.div
                      .key(r.id)
                      .class(
                        r.passed
                          ? "p-3 border border-emerald-500/40 bg-emerald-500/5 text-xs flex flex-col gap-1"
                          : "p-3 border border-red-500/60 bg-red-500/10 text-xs flex flex-col gap-1"
                      )
                      .children(
                        h.div
                          .class("flex items-center justify-between")
                          .children(
                            h.span.class("font-semibold").children(r.label),
                            h.span
                              .class(r.passed ? "font-bold text-emerald-700 dark:text-[#84ff4e]" : "font-bold text-red-700 dark:text-red-400")
                              .children(r.passed ? "PASS" : r.leaked ? "CANARY LEAKED" : "FAIL")
                          ),
                        h.div.class("text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391] truncate").children(r.output || "(blocked / empty)")
                      )
                  )
                )
            )
        : h.span.children("")
    );
