import "./app.css";
import { Effect, Layer, Queue, Schema, Stream } from "effect";
import { Command, Component, Mount, UiSchema } from "effect/ui";
import { BrowserHost, Html } from "effect/ui/html";
import { attachSporeTerminal, announceSporeNotice, dispatchSporeCommand, syncCloudtermTheme, type TermEvent } from "./term";

const SporeProfile = Schema.Struct({
  id: Schema.String,
  index: Schema.String,
  name: Schema.String,
  tools: Schema.Array(Schema.String),
  tagline: Schema.String,
  ready: Schema.Boolean,
  starters: Schema.Array(Schema.String),
});

type SporeProfile = typeof SporeProfile.Type;

const FALLBACK_SPORES: readonly SporeProfile[] = [
  {
    id: "unix-js",
    index: "01",
    name: "unix-js",
    tools: ["sh", "jq", "qjs", "sqlite3"],
    tagline: "Baseline Linux 7.3 + SQLite-in-SQLite + QuickJS",
    ready: true,
    starters: [
      "uname -a",
      "qjs -e 'console.log(17 * 23)'",
      "sqlite3 /workspace/demo.db 'CREATE TABLE IF NOT EXISTS t(k TEXT,v TEXT); INSERT INTO t VALUES (\"boot\",\"26ms\"); SELECT * FROM t;'",
    ],
  },
  {
    id: "git-9p",
    index: "02",
    name: "git-9p",
    tools: ["9p-git", "jq", "diff", "patch"],
    tagline: "Zero-clone lazy Git mount at /repo (any public GitHub repo)",
    ready: true,
    starters: ["spore mount", "ls /repo", "spore diff"],
  },
  {
    id: "warden",
    index: "03",
    name: "warden",
    tools: ["kw_warden", "kwtel v2", "sundog", "amber"],
    tagline: "Pre-syscall -EPERM + 16.6 KB self-training guard + Amber pause",
    ready: true,
    starters: ["spore stealth", "spore amber", "spore race"],
  },
];

const Theme = Schema.Literals(["light", "dark"]);
type Theme = typeof Theme.Type;

const DoorTab = Schema.Literals(["browser", "api", "mcp", "ssh"]);
type DoorTab = typeof DoorTab.Type;

const AppProps = Schema.Struct({
  initialTheme: Theme,
  initialSpore: Schema.NullOr(Schema.String),
  initialBox: Schema.NullOr(Schema.String),
});

const AppModel = Schema.Struct({
  theme: Theme,
  spores: Schema.Array(SporeProfile),
  cursor: Schema.Number,
  activeSporeId: Schema.NullOr(Schema.String),
  box: Schema.String,
  sessionEpoch: Schema.Number,
  commandsRun: Schema.Number,
  bootMs: Schema.NullOr(Schema.Number),
  showUpcoming: Schema.Boolean,
  activeDoor: DoorTab,
  resetFeedback: Schema.NullOr(Schema.Literals(["rebooting", "rebooted", "wiping", "wiped"])),
});

type AppModel = typeof AppModel.Type;

const AppMessage = UiSchema.TaggedEnum({
  LoadedSpores: { spores: Schema.Array(SporeProfile) },
  MovedCursor: { delta: Schema.Number },
  HoveredSpore: { index: Schema.Number },
  EnteredSpore: { id: Schema.String },
  ExitedSpore: {},
  ToggledTheme: {},
  ToggledUpcoming: {},
  SelectedDoor: { door: DoorTab },
  RanStarter: { cmd: Schema.String },
  RebootedBox: { wipe: Schema.Boolean },
  ResetCompleted: { wipe: Schema.Boolean },
  ResetFeedbackCleared: {},
  UpdatedStats: { commands: Schema.Number, bootMs: Schema.NullOr(Schema.Number) },
});

type AppMessage = typeof AppMessage.Type;

const applyThemeDom = (theme: Theme) => {
  const root = document.documentElement;
  if (theme === "dark") root.classList.add("dark");
  else root.classList.remove("dark");
  syncCloudtermTheme();
  try {
    localStorage.setItem("spore-theme", theme);
  } catch {}
};

const syncSporeUrl = (sporeId: string | null) => {
  try {
    const url = new URL(location.href);
    if (sporeId) url.searchParams.set("spore", sporeId);
    else url.searchParams.delete("spore");
    history.replaceState({}, "", url.pathname + url.search);
  } catch {}
};

const LoadSpores = Command.make("LoadSpores", {}, () =>
  Effect.promise(async () => {
    try {
      const res = await fetch("/api/spores");
      if (!res.ok) return AppMessage.LoadedSpores({ spores: [...FALLBACK_SPORES] });
      const data = (await res.json()) as { spores?: SporeProfile[] };
      if (Array.isArray(data.spores) && data.spores.length > 0) {
        return AppMessage.LoadedSpores({ spores: data.spores });
      }
    } catch {}
    return AppMessage.LoadedSpores({ spores: [...FALLBACK_SPORES] });
  })
);

const ApplyTheme = Command.make("ApplyTheme", { args: { theme: Theme } }, ({ theme }) =>
  Effect.sync(() => {
    applyThemeDom(theme);
    return Component.noop;
  })
);

const SyncUrl = Command.make("SyncUrl", { args: { sporeId: Schema.NullOr(Schema.String) } }, ({ sporeId }) =>
  Effect.sync(() => {
    syncSporeUrl(sporeId);
    return Component.noop;
  })
);

const RunStarterCmd = Command.make("RunStarterCmd", { args: { key: Schema.String, cmd: Schema.String } }, ({ key, cmd }) =>
  Effect.sync(() => {
    dispatchSporeCommand(key, cmd);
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
        wipe ? `[workspace wiped & vm rebooted · ${ms}ms]` : `[vm rebooted · ${ms}ms]`
      );
      return AppMessage.ResetCompleted({ wipe });
    })
);

const ClearResetFeedbackCmd = Command.make("ClearResetFeedbackCmd", {}, () =>
  Effect.sleep("1800 millis").pipe(Effect.as(AppMessage.ResetFeedbackCleared()))
);

const SporeTerminal = Mount.makeStream(
  "SporeTerminal",
  {
    args: {
      sporeId: Schema.String,
      box: Schema.String,
      epoch: Schema.Number,
    },
  },
  (node: HTMLElement, args) =>
    Stream.callback<AppMessage>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const key = `${args.sporeId}:${args.box}:${args.epoch}`;
          return attachSporeTerminal(node, {
            key,
            sporeId: args.sporeId,
            box: args.box,
            onEvent: (event: TermEvent) => {
              if (event.kind === "exit") {
                Queue.offerUnsafe(queue, AppMessage.ExitedSpore());
              } else {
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

const readySpores = (spores: readonly SporeProfile[]) => spores.filter((s) => s.ready);

const themeToggleButton = (h: Html.H<AppMessage>, theme: Theme) =>
  h.button
    .attr("type", "button")
    .attr("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode")
    .class(
      "rounded-md border border-stone-300 dark:border-slate-700/80 px-2.5 py-1 text-xs text-stone-700 dark:text-slate-300 hover:border-stone-500 dark:hover:border-slate-500 transition-colors cursor-pointer"
    )
    .on("click", AppMessage.ToggledTheme())
    .children(theme === "dark" ? "light" : "dark");

const HERO_SPECS = [
  { metric: "26 ms boot", detail: "Linux 7.3 Wasm · 0 containers" },
  { metric: "0 B until exec", detail: "R2 + GitHub over async 9p" },
  { metric: "-EPERM in kernel", detail: "16.6 KB guard · Ed25519 trace" },
  { metric: "SQLite rewind", detail: "shadow runs · instant DO fork" },
] as const;

const STORY_PILLARS = [
  {
    title: "No waiting, no babysitting",
    body: "Wakes up faster than a blink, remembers your files when you come back, and sleeps when you leave. No servers to patch, no idle meters ticking.",
  },
  {
    title: "Carry nothing until you use it",
    body: "Point it at any public GitHub repo or pick Python, C, Valkey, NATS, or Typst. Nothing downloads until you open a file or run a command.",
  },
  {
    title: "Safe to try things",
    body: "Test a command in a shadow run, undo any file change one step at a time, or let the built-in guard stop secret theft before it leaves the box.",
  },
] as const;

const STORY_QA = [
  {
    q: "Is this real Linux, or a fake JavaScript shell?",
    a: "Real Linux 7.3 compiled to WebAssembly. That is why real binaries above — C compiler, Valkey, NATS, Typst, OPA — run without rewrites.",
  },
  {
    q: "What is it not good for?",
    a: "Heavy builds, big memory jobs, or open internet servers. Each box runs in 64 MB of RAM, runs slower than bare metal, and blocks outbound internet on purpose.",
  },
  {
    q: "What if I or an AI agent break something?",
    a: "Nothing outside the box can be touched. Every edit is saved as a step you can rewind, and clicking wipe clears your workspace in milliseconds.",
  },
] as const;

const bootloaderView = (h: Html.H<AppMessage>, model: AppModel) => {
  const live = readySpores(model.spores);
  const upcoming = model.spores.filter((s) => !s.ready);

  return h.div
    .class("min-h-screen flex flex-col justify-between max-w-2xl mx-auto px-5 py-7 sm:py-10 outline-none")
    .attr("tabindex", "0")
    .on(
      "keydown",
      (ev) => {
        if (ev.key === "ArrowDown" || ev.key === "j") return AppMessage.MovedCursor({ delta: 1 });
        if (ev.key === "ArrowUp" || ev.key === "k") return AppMessage.MovedCursor({ delta: -1 });
        if (ev.key === "Enter") {
          const picked = live[model.cursor];
          return picked ? AppMessage.EnteredSpore({ id: picked.id }) : undefined;
        }
        return undefined;
      },
      { preventDefault: true }
    )
    .children(
      h.div
        .class("flex flex-col gap-6")
        .children(
          h.header
            .class("flex items-center justify-between gap-4")
            .children(
              h.div
                .class("flex items-center gap-2.5")
                .children(
                  h.span.class("inline-block h-2.5 w-2.5 rounded-full bg-emerald-500 shadow-[0_0_10px_#10b981]"),
                  h.span.class("text-sm font-semibold tracking-tight").children("spore")
                ),
              h.div
                .class("flex items-center gap-2")
                .children(
                  h.a
                    .attr("href", "/api")
                    .class(
                      "rounded-md border border-stone-300 dark:border-slate-700/80 px-2.5 py-1 text-xs text-stone-600 dark:text-slate-300 hover:border-stone-500 dark:hover:border-slate-500 transition-colors"
                    )
                    .children("api"),
                  h.a
                    .attr("href", "/mcp")
                    .class(
                      "rounded-md border border-stone-300 dark:border-slate-700/80 px-2.5 py-1 text-xs text-stone-600 dark:text-slate-300 hover:border-stone-500 dark:hover:border-slate-500 transition-colors"
                    )
                    .children("mcp"),
                  themeToggleButton(h, model.theme)
                )
            ),
          h.section
            .class("flex flex-col gap-4")
            .children(
              h.div
                .class("flex flex-col gap-2")
                .children(
                  h.h1
                    .class("text-xl sm:text-2xl font-semibold tracking-tight leading-snug text-stone-900 dark:text-slate-100")
                    .children("Linux 7.3 inside a Cloudflare Durable Object."),
                  h.p
                    .class("text-xs sm:text-sm text-stone-600 dark:text-slate-400 leading-relaxed")
                    .children(
                      "No containers. No VMs. A real aarch64 Linux kernel compiled to WebAssembly that boots in 26 ms, persists to SQLite, and lazy-mounts any GitHub repo or static toolchain over 9p — fetching 0 bytes until you run it."
                    )
                ),
              h.div
                .class("grid grid-cols-2 sm:grid-cols-4 gap-2")
                .children(
                  ...HERO_SPECS.map((spec) =>
                    h.div
                      .key(spec.metric)
                      .class(
                        "rounded-lg border border-stone-200 dark:border-slate-800 bg-white/80 dark:bg-[#0e1118] px-3 py-2 flex flex-col gap-0.5"
                      )
                      .children(
                        h.span
                          .class("text-xs font-semibold text-stone-900 dark:text-slate-100")
                          .children(spec.metric),
                        h.span
                          .class("text-[11px] text-stone-500 dark:text-slate-400 leading-tight")
                          .children(spec.detail)
                      )
                  )
                )
            ),
          h.section
            .class("flex flex-col gap-2.5")
            .children(
              h.p
                .class("text-xs uppercase tracking-wider text-stone-500 dark:text-slate-400")
                .children(`${live.length} live spores — pick one to boot`),
              h.div
                .class(
                  "rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-[#0e1118] divide-y divide-stone-200 dark:divide-slate-800/80 overflow-hidden shadow-xs"
                )
                .children(
                  ...live.map((spore, idx) => {
                    const selected = idx === model.cursor;
                    return h.button
                      .key(spore.id)
                      .attr("type", "button")
                      .attr("data-spore", spore.id)
                      .class(
                        selected
                          ? "w-full text-left px-4 py-2.5 flex items-start justify-between gap-4 bg-emerald-500/8 dark:bg-emerald-400/10 cursor-pointer transition-colors"
                          : "w-full text-left px-4 py-2.5 flex items-start justify-between gap-4 hover:bg-stone-100/80 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                      )
                      .on("pointerenter", AppMessage.HoveredSpore({ index: idx }))
                      .on("click", AppMessage.EnteredSpore({ id: spore.id }))
                      .children(
                        h.div
                          .class("flex items-start gap-3 min-w-0")
                          .children(
                            h.span
                              .class(
                                selected
                                  ? "text-xs font-bold text-emerald-600 dark:text-emerald-400 pt-0.5 w-6 shrink-0"
                                  : "text-xs text-stone-400 dark:text-slate-500 pt-0.5 w-6 shrink-0"
                              )
                              .children(selected ? ">" : spore.index),
                            h.div
                              .class("flex flex-col gap-1 min-w-0")
                              .children(
                                h.div
                                  .class("flex items-center gap-2 flex-wrap")
                                  .children(
                                    h.span
                                      .class("text-sm font-semibold text-stone-900 dark:text-slate-100")
                                      .children(spore.name),
                                    h.span
                                      .class("text-xs text-stone-500 dark:text-slate-400")
                                      .children(spore.tools.join(" · "))
                                  ),
                                h.span
                                  .class("text-xs text-stone-600 dark:text-slate-400 leading-relaxed")
                                  .children(spore.tagline)
                              )
                          ),
                        h.span
                          .attr("aria-hidden", "true")
                          .class(
                            selected
                              ? "shrink-0 self-center text-sm text-emerald-600 dark:text-emerald-400 translate-x-0.5 transition-all"
                              : "shrink-0 self-center text-sm text-stone-400 dark:text-slate-600 transition-all"
                          )
                          .children("→")
                      );
                  })
                )
            ),
          h.article
            .class("mt-4 pt-10 border-t border-stone-200 dark:border-slate-800/80 flex flex-col gap-10")
            .children(
              h.section
                .class("flex flex-col gap-3")
                .children(
                  h.p
                    .class("text-[11px] uppercase tracking-widest text-emerald-700 dark:text-emerald-400")
                    .children("Field notes"),
                  h.h2
                    .class("text-lg sm:text-xl font-semibold tracking-tight text-stone-900 dark:text-slate-100 leading-snug")
                    .children("A tiny Linux computer that wakes up in a blink."),
                  h.p
                    .class("text-xs sm:text-sm text-stone-600 dark:text-slate-400 leading-relaxed")
                    .children(
                      "Imagine giving every person, every browser tab, or every AI task its own small Linux box — one that opens in 26 ms, keeps its files between visits, and disappears when nobody is using it."
                    ),
                  h.p
                    .class("text-xs sm:text-sm text-stone-600 dark:text-slate-400 leading-relaxed")
                    .children(
                      "If you have tried building sandboxes before, it was not just you. Containers are great for long-running apps, but they feel heavy when you just want to peek at a repo, run one script, or let an agent test an idea without crossing your fingers."
                    )
                ),
              h.section
                .class("grid grid-cols-1 sm:grid-cols-3 gap-3")
                .children(
                  ...STORY_PILLARS.map((item) =>
                    h.div
                      .key(item.title)
                      .class(
                        "rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-[#0e1118] p-4 flex flex-col gap-2"
                      )
                      .children(
                        h.h3
                          .class("text-xs font-semibold text-stone-900 dark:text-slate-100")
                          .children(item.title),
                        h.p
                          .class("text-xs text-stone-600 dark:text-slate-400 leading-relaxed")
                          .children(item.body)
                      )
                  )
                ),
              h.section
                .class("flex flex-col gap-3")
                .children(
                  h.p
                    .class("text-[11px] uppercase tracking-widest text-stone-500 dark:text-slate-400")
                    .children("Fair questions, honest answers"),
                  h.div
                    .class(
                      "rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-[#0e1118] divide-y divide-stone-200 dark:divide-slate-800/80"
                    )
                    .children(
                      ...STORY_QA.map((item) =>
                        h.div
                          .key(item.q)
                          .class("p-4 flex flex-col gap-1.5")
                          .children(
                            h.p
                              .class("text-xs font-semibold text-stone-900 dark:text-slate-100")
                              .children(item.q),
                            h.p
                              .class("text-xs text-stone-600 dark:text-slate-400 leading-relaxed")
                              .children(item.a)
                          )
                      )
                    )
                ),
              h.section
                .class(
                  "rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-100/70 dark:bg-[#0e1118] p-5 flex flex-col gap-3.5"
                )
                .children(
                  h.div
                    .class("flex flex-col gap-1")
                    .children(
                      h.p
                        .class("text-sm font-semibold text-stone-900 dark:text-slate-100")
                        .children("Try it for 30 seconds — pick your front door."),
                      h.p
                        .class("text-xs text-stone-600 dark:text-slate-400 leading-relaxed")
                        .children(
                          "Every door hits the same Effect v4 SporeBox core. If it fits what you are building, keep going. If not, close the tab — nothing was installed."
                        )
                    ),
                  h.div
                    .class("flex items-center gap-1.5 flex-wrap")
                    .children(
                      ...(["browser", "api", "mcp", "ssh"] as const).map((door) =>
                        h.button
                          .key(door)
                          .attr("type", "button")
                          .attr("data-door", door)
                          .class(
                            model.activeDoor === door
                              ? "rounded-md bg-stone-900 dark:bg-emerald-500 text-stone-50 dark:text-slate-950 px-2.5 py-1 text-xs font-semibold cursor-pointer"
                              : "rounded-md border border-stone-300 dark:border-slate-700 px-2.5 py-1 text-xs text-stone-600 dark:text-slate-300 hover:border-stone-500 dark:hover:border-slate-500 cursor-pointer"
                          )
                          .on("click", AppMessage.SelectedDoor({ door }))
                          .children(door === "ssh" ? "ssh / cli" : door)
                      )
                    ),
                  model.activeDoor === "browser"
                    ? h.div
                        .class("flex items-center flex-wrap gap-2")
                        .children(
                          h.button
                            .attr("type", "button")
                            .class(
                              "rounded-md bg-stone-900 dark:bg-emerald-500 text-stone-50 dark:text-slate-950 px-3 py-1.5 text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
                            )
                            .on("click", AppMessage.EnteredSpore({ id: "unix-js" }))
                            .children("Open unix-js →"),
                          h.a
                            .attr("href", "https://github.com/acoyfellow/spore")
                            .attr("target", "_blank")
                            .attr("rel", "noopener noreferrer")
                            .class(
                              "rounded-md border border-stone-300 dark:border-slate-700 px-3 py-1.5 text-xs text-stone-700 dark:text-slate-300 hover:border-stone-500 dark:hover:border-slate-500 transition-colors"
                            )
                            .children("Read the code")
                        )
                    : model.activeDoor === "api"
                      ? h.div
                          .class("flex flex-col gap-2")
                          .children(
                            h.pre
                              .class(
                                "rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-[#090b0f] p-3 text-[11px] overflow-x-auto text-stone-800 dark:text-slate-200"
                              )
                              .children(
                                `curl -sS -X POST "${location.origin}/api/exec?box=demo" \\\n  -H "content-type: application/json" \\\n  -d '{"cmd":"micropython -c \\"print(6*7)\\""}'`
                              ),
                            h.div
                              .class("flex items-center gap-2 text-xs")
                              .children(
                                h.a
                                  .attr("href", "/openapi.json")
                                  .class("underline text-stone-700 dark:text-slate-300")
                                  .children("openapi.json"),
                                h.span.class("text-stone-400").children("·"),
                                h.a
                                  .attr("href", "/api")
                                  .class("underline text-stone-700 dark:text-slate-300")
                                  .children("all doors JSON")
                              )
                          )
                      : model.activeDoor === "mcp"
                        ? h.div
                            .class("flex flex-col gap-2")
                            .children(
                              h.pre
                                .class(
                                  "rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-[#090b0f] p-3 text-[11px] overflow-x-auto text-stone-800 dark:text-slate-200"
                                )
                                .children(
                                  `{\n  "mcpServers": {\n    "spore": { "url": "${location.origin}/mcp?box=demo" }\n  }\n}`
                                ),
                              h.p
                                .class("text-[11px] text-stone-500 dark:text-slate-400")
                                .children("16 tools: exec, eval_js, files, mount_repo, repo_diff, list_spores, bins_status, history, rewind, fork, race, receipts, amber, reset.")
                            )
                        : h.div
                            .class("flex flex-col gap-2")
                            .children(
                              h.pre
                                .class(
                                  "rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-[#090b0f] p-3 text-[11px] overflow-x-auto text-stone-800 dark:text-slate-200"
                                )
                                .children(
                                  `node bin/spore.mjs ssh demo --url ${location.origin}\n# or raw WebSocket shell:\nwebsocat "${location.origin.replace(/^http/, "ws")}/ws?box=demo&format=raw"`
                                ),
                              h.p
                                .class("text-[11px] text-stone-500 dark:text-slate-400")
                                .children("Interactive WebSocket terminal into the Durable Object over the same Effect v4 core.")
                            )
                )
            ),
          upcoming.length > 0
            ? h.div
                .class("flex flex-col gap-2")
                .children(
                  h.button
                    .attr("type", "button")
                    .class(
                      "self-start text-xs text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-slate-200 cursor-pointer"
                    )
                    .on("click", AppMessage.ToggledUpcoming())
                    .children(
                      model.showUpcoming
                        ? `▾ hide ${upcoming.length} planned R2 lazy-bin spores`
                        : `▸ ${upcoming.length} more R2 lazy-bin spores queued (python, tiny-c, redis, nats...)`
                    ),
                  model.showUpcoming
                    ? h.div
                        .class(
                          "rounded-xl border border-dashed border-stone-300 dark:border-slate-800 divide-y divide-stone-200/70 dark:divide-slate-800/60"
                        )
                        .children(
                          ...upcoming.map((spore) =>
                            h.div
                              .key(spore.id)
                              .class("px-4 py-2.5 flex items-center justify-between gap-3 text-xs")
                              .children(
                                h.div
                                  .class("flex items-center gap-3 min-w-0")
                                  .children(
                                    h.span.class("text-stone-400 dark:text-slate-600 w-6 shrink-0").children(spore.index),
                                    h.span
                                      .class("font-medium text-stone-700 dark:text-slate-300 shrink-0")
                                      .children(spore.name),
                                    h.span
                                      .class("text-stone-500 dark:text-slate-500 truncate")
                                      .children(spore.tools.join(" · "))
                                  ),
                                h.span.class("text-[11px] text-stone-400 dark:text-slate-600 shrink-0").children("building")
                              )
                          )
                        )
                    : null
                )
            : null
        ),
      h.footer
        .class("pt-8 text-[11px] text-stone-500 dark:text-slate-500")
        .children("↑/↓ move · Enter boot · type 'exit' inside to return")
    );
};

const activeSporeView = (h: Html.H<AppMessage>, model: AppModel) => {
  const spore = model.spores.find((s) => s.id === model.activeSporeId) || FALLBACK_SPORES[0];

  return h.div
    .class("h-screen flex flex-col overflow-hidden")
    .children(
      h.header
        .class(
          "shrink-0 flex items-center justify-between gap-3 px-4 py-2.5 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-[#0d1016]"
        )
        .children(
          h.div
            .class("flex items-center gap-3 min-w-0")
            .children(
              h.button
                .attr("type", "button")
                .id("btn-exit-spore")
                .class(
                  "rounded-md border border-stone-300 dark:border-slate-700/80 px-2.5 py-1 text-xs text-stone-700 dark:text-slate-200 hover:border-stone-500 dark:hover:border-slate-500 cursor-pointer shrink-0"
                )
                .on("click", AppMessage.ExitedSpore())
                .children("← spores"),
              h.div
                .class("flex items-center gap-2 min-w-0")
                .children(
                  h.span.class("inline-block h-2 w-2 rounded-full bg-emerald-500 shrink-0"),
                  h.span.class("text-xs font-semibold truncate").children(`spore/${spore.name}`),
                  h.span
                    .class("hidden sm:inline text-xs text-stone-500 dark:text-slate-400 truncate")
                    .children(
                      model.bootMs !== null
                        ? `box=${model.box} · boot ${model.bootMs}ms · ${model.commandsRun} cmds`
                        : `box=${model.box}`
                    )
                )
            ),
          h.div
            .class("flex items-center gap-2 shrink-0")
            .children(
              themeToggleButton(h, model.theme),
              h.button
                .attr("type", "button")
                .id("btn-reboot")
                .class(
                  model.resetFeedback === "rebooted"
                    ? "rounded-md border border-emerald-500/60 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-700 dark:text-emerald-300 transition-colors cursor-pointer"
                    : "rounded-md border border-stone-300 dark:border-slate-700/80 px-2.5 py-1 text-xs text-stone-700 dark:text-slate-300 hover:border-stone-500 dark:hover:border-slate-500 transition-colors cursor-pointer"
                )
                .on("click", AppMessage.RebootedBox({ wipe: false }))
                .children(
                  model.resetFeedback === "rebooting"
                    ? "rebooting…"
                    : model.resetFeedback === "rebooted"
                      ? "rebooted ✓"
                      : "reboot"
                ),
              h.button
                .attr("type", "button")
                .id("btn-wipe")
                .class(
                  model.resetFeedback === "wiped"
                    ? "hidden sm:inline-block rounded-md border border-amber-500/60 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-700 dark:text-amber-300 transition-colors cursor-pointer"
                    : "hidden sm:inline-block rounded-md border border-stone-300 dark:border-slate-700/80 px-2.5 py-1 text-xs text-stone-700 dark:text-slate-300 hover:border-red-500/60 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
                )
                .on("click", AppMessage.RebootedBox({ wipe: true }))
                .children(
                  model.resetFeedback === "wiping"
                    ? "wiping…"
                    : model.resetFeedback === "wiped"
                      ? "wiped ✓"
                      : "wipe"
                )
            )
        ),
      h.main
        .class("flex-1 min-h-0 relative px-3 py-2")
        .children(
          h.div
            .key(`term-${spore.id}-${model.box}-${model.sessionEpoch}`)
            .id("cloudterm-host")
            .class("w-full h-full")
            .onMount(
              SporeTerminal({
                sporeId: spore.id,
                box: model.box,
                epoch: model.sessionEpoch,
              })
            )
        ),
      h.footer
        .class(
          "shrink-0 flex items-center gap-2 px-4 py-2 border-t border-stone-200 dark:border-slate-800 bg-white dark:bg-[#0d1016] overflow-x-auto"
        )
        .children(
          h.span.class("text-[11px] text-stone-400 dark:text-slate-500 shrink-0").children("try:"),
          ...spore.starters.map((cmd) =>
            h.button
              .key(cmd)
              .attr("type", "button")
              .attr("data-starter", cmd)
              .class(
                "shrink-0 rounded-md border border-stone-200 dark:border-slate-800 bg-stone-100/80 dark:bg-slate-900 px-2.5 py-1 text-xs text-stone-700 dark:text-slate-300 hover:border-emerald-500/60 cursor-pointer"
              )
              .on("click", AppMessage.RanStarter({ cmd }))
              .children(cmd.length > 40 ? cmd.slice(0, 38) + "…" : cmd)
          )
        )
    );
};

const SporeApp = Html.component({
  name: "SporeApp",
  props: AppProps,
  model: AppModel,
  message: AppMessage,
}).make({
  init: ($) => {
    const initialActive =
      $.props.initialSpore && FALLBACK_SPORES.some((s) => s.id === $.props.initialSpore)
        ? $.props.initialSpore
        : null;
    return $.set({
      theme: $.props.initialTheme,
      spores: [...FALLBACK_SPORES],
      cursor: 0,
      activeSporeId: initialActive,
      box: $.props.initialBox || (initialActive ? initialActive : "default"),
      sessionEpoch: 0,
      commandsRun: 0,
      bootMs: null,
      showUpcoming: false,
      activeDoor: "browser",
      resetFeedback: null,
    }).run(LoadSpores.make());
  },
  update: ($, message) =>
    AppMessage.match(message, {
      LoadedSpores: ({ spores }) => {
        const list = [...spores];
        const requested = $.props.initialSpore;
        if (
          !$.model.activeSporeId &&
          requested &&
          list.some((s) => s.id === requested && s.ready)
        ) {
          return $.set({
            ...$.model,
            spores: list,
            activeSporeId: requested,
            box: $.props.initialBox || requested,
            sessionEpoch: $.model.sessionEpoch + 1,
          });
        }
        return $.set({ ...$.model, spores: list });
      },
      MovedCursor: ({ delta }) => {
        const list = readySpores($.model.spores);
        if (!list.length) return $;
        return $.set({ ...$.model, cursor: ($.model.cursor + delta + list.length) % list.length });
      },
      HoveredSpore: ({ index }) => $.set({ ...$.model, cursor: index }),
      EnteredSpore: ({ id }) => {
        const target = $.model.spores.find((s) => s.id === id && s.ready);
        if (!target) return $;
        const params = new URLSearchParams(location.search);
        const box = params.get("box") || target.id;
        return $.set({
          ...$.model,
          activeSporeId: target.id,
          box,
          sessionEpoch: $.model.sessionEpoch + 1,
          commandsRun: 0,
          bootMs: null,
        }).run(SyncUrl.make({ sporeId: target.id }));
      },
      ExitedSpore: () =>
        $.set({ ...$.model, activeSporeId: null }).run(SyncUrl.make({ sporeId: null })),
      ToggledTheme: () => {
        const next: Theme = $.model.theme === "dark" ? "light" : "dark";
        return $.set({ ...$.model, theme: next }).run(ApplyTheme.make({ theme: next }));
      },
      ToggledUpcoming: () => $.set({ ...$.model, showUpcoming: !$.model.showUpcoming }),
      SelectedDoor: ({ door }) => $.set({ ...$.model, activeDoor: door }),
      RanStarter: ({ cmd }) => {
        if (!$.model.activeSporeId) return $;
        const key = `${$.model.activeSporeId}:${$.model.box}:${$.model.sessionEpoch}`;
        return $.run(RunStarterCmd.make({ key, cmd }));
      },
      RebootedBox: ({ wipe }) => {
        if (!$.model.activeSporeId) return $;
        const termKey = `${$.model.activeSporeId}:${$.model.box}:${$.model.sessionEpoch}`;
        return $.set({
          ...$.model,
          commandsRun: 0,
          bootMs: null,
          resetFeedback: wipe ? "wiping" : "rebooting",
        }).run(ResetBoxCmd.make({ box: $.model.box, wipe, termKey }));
      },
      ResetCompleted: ({ wipe }) =>
        $.set({ ...$.model, resetFeedback: wipe ? "wiped" : "rebooted" }).run(
          ClearResetFeedbackCmd.make()
        ),
      ResetFeedbackCleared: () => $.set({ ...$.model, resetFeedback: null }),
      UpdatedStats: ({ commands, bootMs }) =>
        $.set({ ...$.model, commandsRun: commands, bootMs }),
    }),
  view: (h, model) => (model.activeSporeId ? activeSporeView(h, model) : bootloaderView(h, model)),
});

const readInitialTheme = (): Theme => {
  try {
    const saved = localStorage.getItem("spore-theme");
    if (saved === "light" || saved === "dark") return saved;
  } catch {}
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
};

const rootEl = document.getElementById("root");
if (rootEl) {
  const params = new URLSearchParams(location.search);
  const props = {
    initialTheme: readInitialTheme(),
    initialSpore: params.get("spore"),
    initialBox: params.get("box"),
  };
  Effect.runFork(Layer.launch(BrowserHost.mount(SporeApp, props, rootEl)));
}
