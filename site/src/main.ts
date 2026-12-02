import "./app.css";
import { Effect, Layer, Queue, Schema, Stream } from "effect";
import { Command, Component, Mount, UiSchema } from "effect/ui";
import { BrowserHost, Html } from "effect/ui/html";
import { attachSporeTerminal, announceSporeNotice, dispatchSporeCommand, syncCloudtermTheme, type TermEvent } from "./term";
import { CAPABILITIES, renderLanding, wireSnippet, type WireDoor } from "./landing";
import { DOC_PAGES, docPathFromSlug, docSlugFromPath, renderDocs, type DocSlug } from "./docs";
import { themeIconButton } from "./chrome";
import { SPORES as INITIAL_SPORES } from "../../src/spores.mjs";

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

const FALLBACK_SPORES: readonly SporeProfile[] = INITIAL_SPORES;

const Theme = Schema.Literals(["light", "dark"]);
type Theme = typeof Theme.Type;

const PageKind = Schema.Literals(["home", "docs", "spore"]);
type PageKind = typeof PageKind.Type;

const DocSlugSchema = Schema.Literals(["install", "mcp", "api", "storage", "network", "snapshots", "swarms"]);

const WireDoorSchema = Schema.Literals(["deploy", "http", "mcp", "ssh"]);

const ProbeState = Schema.Struct({
  status: Schema.Literals(["booting", "ready", "error"]),
  kernel: Schema.NullOr(Schema.String),
  ms: Schema.NullOr(Schema.Number),
  coldBoot: Schema.Boolean,
});

const AppProps = Schema.Struct({
  initialTheme: Theme,
  initialPage: PageKind,
  initialDoc: DocSlugSchema,
  initialSpore: Schema.NullOr(Schema.String),
  initialBox: Schema.NullOr(Schema.String),
});

const AppModel = Schema.Struct({
  theme: Theme,
  page: PageKind,
  docSlug: DocSlugSchema,
  copiedDocKey: Schema.NullOr(Schema.String),
  spores: Schema.Array(SporeProfile),
  probe: ProbeState,
  cursor: Schema.Number,
  wireDoor: WireDoorSchema,
  copiedWire: Schema.Boolean,
  activeSporeId: Schema.NullOr(Schema.String),
  pendingCmd: Schema.NullOr(Schema.String),
  box: Schema.String,
  sessionEpoch: Schema.Number,
  commandsRun: Schema.Number,
  bootMs: Schema.NullOr(Schema.Number),
  resetFeedback: Schema.NullOr(Schema.Literals(["rebooting", "rebooted", "wiping", "wiped"])),
});

type AppModel = typeof AppModel.Type;

const AppMessage = UiSchema.TaggedEnum({
  LoadedSpores: { spores: Schema.Array(SporeProfile) },
  ProbeFinished: {
    ok: Schema.Boolean,
    kernel: Schema.NullOr(Schema.String),
    ms: Schema.NullOr(Schema.Number),
    coldBoot: Schema.Boolean,
  },
  ReprobedBoot: {},
  MovedCursor: { delta: Schema.Number },
  HoveredCap: { index: Schema.Number },
  SelectedDoor: { door: WireDoorSchema },
  CopiedWire: {},
  CopyCleared: {},
  CopiedDocBlock: { key: Schema.String, text: Schema.String },
  DocCopyCleared: {},
  NavigatedHome: {},
  NavigatedDoc: { slug: DocSlugSchema },
  EnteredSpore: { id: Schema.String, initialCmd: Schema.NullOr(Schema.String) },
  ExitedSpore: {},
  HistoryPopped: {
    page: PageKind,
    docSlug: DocSlugSchema,
    sporeId: Schema.NullOr(Schema.String),
    box: Schema.NullOr(Schema.String),
  },
  ToggledTheme: {},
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

const parseRoute = (
  pathname: string,
  search: string
): { page: PageKind; docSlug: DocSlug; sporeId: string | null; box: string | null } => {
  const params = new URLSearchParams(search);
  const box = params.get("box");
  const doc = docSlugFromPath(pathname);
  if (doc) {
    return { page: "docs", docSlug: doc, sporeId: null, box: null };
  }
  if (pathname.startsWith("/spore/")) {
    const slug = decodeURIComponent(pathname.slice("/spore/".length)).replace(/\/+$/, "");
    if (slug) return { page: "spore", docSlug: "install", sporeId: slug, box };
  }
  const qSpore = params.get("spore");
  if (qSpore) return { page: "spore", docSlug: "install", sporeId: qSpore, box };
  return { page: "home", docSlug: "install", sporeId: null, box };
};

const syncDocumentTitle = (page: PageKind, docSlug: DocSlug, sporeId: string | null) => {
  if (page === "docs") {
    const meta = DOC_PAGES.find((d) => d.slug === docSlug);
    document.title = meta ? `${meta.label} · docs — spore` : "docs — spore";
    return;
  }
  if (page === "spore" && sporeId) {
    document.title = `spore/${sporeId} — spore`;
    return;
  }
  document.title = "spore — A little Linux computer inside a Durable Object";
};

const pushRouteUrl = (page: PageKind, docSlug: DocSlug, sporeId: string | null, box: string | null) => {
  try {
    let target = "/";
    if (page === "docs") {
      target = docPathFromSlug(docSlug);
    } else if (page === "spore" && sporeId) {
      const params = new URLSearchParams();
      if (box && box !== sporeId) params.set("box", box);
      const search = params.toString();
      target = `/spore/${encodeURIComponent(sporeId)}${search ? "?" + search : ""}`;
    }
    if (location.pathname + location.search !== target) {
      history.pushState({ page, docSlug, sporeId, box }, "", target);
    }
    syncDocumentTitle(page, docSlug, sporeId);
    if (page !== "spore") window.scrollTo(0, 0);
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

const ProbeBoot = Command.make("ProbeBoot", {}, () =>
  Effect.promise(async () => {
    const t0 = performance.now();
    try {
      const res = await fetch("/api/exec?box=hello", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd: "uname -srm" }),
      });
      const roundTripMs = Math.max(1, Math.round(performance.now() - t0));
      if (!res.ok) {
        return AppMessage.ProbeFinished({ ok: false, kernel: null, ms: null, coldBoot: false });
      }
      const data = (await res.json()) as {
        stdout?: string;
        coldBoot?: boolean;
        bootMs?: number;
        execMs?: number;
      };
      const kernel = (data.stdout || "").trim().split("\n")[0] || "Linux 7.3 aarch64";
      const coldBoot = Boolean(data.coldBoot);
      const ms = coldBoot
        ? typeof data.bootMs === "number" && data.bootMs > 0
          ? Math.round(data.bootMs)
          : roundTripMs
        : typeof data.execMs === "number" && data.execMs > 0
          ? Math.round(data.execMs)
          : roundTripMs;
      return AppMessage.ProbeFinished({ ok: true, kernel, ms, coldBoot });
    } catch {
      return AppMessage.ProbeFinished({ ok: false, kernel: null, ms: null, coldBoot: false });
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
      sporeId: Schema.NullOr(Schema.String),
      box: Schema.NullOr(Schema.String),
    },
  },
  ({ page, docSlug, sporeId, box }) =>
    Effect.sync(() => {
      pushRouteUrl(page, docSlug, sporeId, box);
      return Component.noop;
    })
);

const SyncTitle = Command.make(
  "SyncTitle",
  { args: { page: PageKind, docSlug: DocSlugSchema, sporeId: Schema.NullOr(Schema.String) } },
  ({ page, docSlug, sporeId }) =>
    Effect.sync(() => {
      syncDocumentTitle(page, docSlug, sporeId);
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

const ClearCopyCmd = Command.make("ClearCopyCmd", {}, () =>
  Effect.sleep("1600 millis").pipe(Effect.as(AppMessage.CopyCleared()))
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

const HistoryListener = Mount.makeStream("HistoryListener", {}, () =>
  Stream.callback<AppMessage>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const onPop = () => {
          const next = parseRoute(location.pathname, location.search);
          Queue.offerUnsafe(queue, AppMessage.HistoryPopped(next));
        };
        window.addEventListener("popstate", onPop);
        return () => window.removeEventListener("popstate", onPop);
      }),
      (stop) => Effect.sync(stop)
    ).pipe(Effect.andThen(Effect.never))
  )
);

const SporeTerminal = Mount.makeStream(
  "SporeTerminal",
  {
    args: {
      sporeId: Schema.String,
      box: Schema.String,
      epoch: Schema.Number,
      initialCmd: Schema.NullOr(Schema.String),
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
            initialCmd: args.initialCmd,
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

const bootloaderView = (h: Html.H<AppMessage>, model: AppModel) =>
  h.div
    .class("outline-none")
    .attr("tabindex", "0")
    .on(
      "keydown",
      (ev) => {
        if (ev.key === "ArrowDown" || ev.key === "j") return AppMessage.MovedCursor({ delta: 1 });
        if (ev.key === "ArrowUp" || ev.key === "k") return AppMessage.MovedCursor({ delta: -1 });
        if (ev.key === "Enter") {
          const picked = CAPABILITIES[model.cursor];
          return picked ? AppMessage.EnteredSpore({ id: picked.id, initialCmd: picked.cmd }) : undefined;
        }
        return undefined;
      },
      { preventDefault: true }
    )
    .children(
      renderLanding(h, {
        probe: model.probe,
        cursor: model.cursor,
        door: model.wireDoor,
        copied: model.copiedWire,
        onHome: () => AppMessage.NavigatedHome(),
        onDocs: () => AppMessage.NavigatedDoc({ slug: "install" }),
        onMcpDocs: () => AppMessage.NavigatedDoc({ slug: "mcp" }),
        onToggleTheme: () => AppMessage.ToggledTheme(),
        onReprobe: () => AppMessage.ReprobedBoot(),
        onHoverCap: (index: number) => AppMessage.HoveredCap({ index }),
        onLaunchCap: (id: string, cmd: string) => AppMessage.EnteredSpore({ id, initialCmd: cmd }),
        onSelectDoor: (door: WireDoor) => AppMessage.SelectedDoor({ door }),
        onCopyWire: () => AppMessage.CopiedWire(),
      })
    );

const docsView = (h: Html.H<AppMessage>, model: AppModel) =>
  renderDocs(h, {
    slug: model.docSlug,
    copiedKey: model.copiedDocKey,
    onHome: () => AppMessage.NavigatedHome(),
    onNavigateDoc: (slug: DocSlug) => AppMessage.NavigatedDoc({ slug }),
    onToggleTheme: () => AppMessage.ToggledTheme(),
    onCopyText: (key: string, text: string) => AppMessage.CopiedDocBlock({ key, text }),
    onLaunchSpore: (id: string, cmd?: string) =>
      AppMessage.EnteredSpore({ id, initialCmd: cmd ?? null }),
  });

const activeSporeView = (h: Html.H<AppMessage>, model: AppModel) => {
  const spore = model.spores.find((s) => s.id === model.activeSporeId) || FALLBACK_SPORES[0];

  return h.div
    .class("h-screen flex flex-col overflow-hidden bg-[#f5f7f3] dark:bg-[#070b08]")
    .children(
      h.header
        .class(
          "shrink-0 flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[#dce3d8] dark:border-[#1e3024] bg-white/80 dark:bg-[#0b120d]"
        )
        .children(
          h.div
            .class("flex items-center gap-3 min-w-0")
            .children(
              h.a
                .attr("href", "/")
                .id("btn-exit-spore")
                .class(
                  "rounded-md border border-[#cdd7c9] dark:border-[#1e3024] px-2.5 py-1 text-xs text-[#0e1711] dark:text-[#ecfdf2] hover:border-[#16a34a] dark:hover:border-[#84ff4e] cursor-pointer shrink-0 no-underline transition-colors"
                )
                .on(
                  "click",
                  (ev) => {
                    if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) return undefined;
                    return AppMessage.ExitedSpore();
                  },
                  { preventDefault: true }
                )
                .children("← spores"),
              h.div
                .class("flex items-center gap-2 min-w-0")
                .children(
                  h.img.attrs({ src: "/brand/spore-mark.svg", alt: "", width: "16", height: "16", class: "shrink-0" }),
                  h.span.class("text-xs font-semibold truncate").children(`spore/${spore.name}`),
                  h.span
                    .class("hidden sm:inline text-xs text-[#4e6154] dark:text-[#8aa391] truncate")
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
              themeIconButton(h, AppMessage.ToggledTheme()),
              h.button
                .attr("type", "button")
                .id("btn-reboot")
                .class(
                  model.resetFeedback === "rebooted"
                    ? "rounded-md border border-emerald-500/60 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-700 dark:text-[#84ff4e] transition-colors cursor-pointer"
                    : "rounded-md border border-[#cdd7c9] dark:border-[#1e3024] px-2.5 py-1 text-xs text-[#0e1711] dark:text-[#ecfdf2] hover:border-[#16a34a] dark:hover:border-[#84ff4e] transition-colors cursor-pointer"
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
                    : "hidden sm:inline-block rounded-md border border-[#cdd7c9] dark:border-[#1e3024] px-2.5 py-1 text-xs text-[#0e1711] dark:text-[#ecfdf2] hover:border-red-500/60 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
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
                initialCmd: model.pendingCmd,
              })
            )
        ),
      h.footer
        .class(
          "shrink-0 flex items-center gap-2 px-4 py-2 border-t border-[#dce3d8] dark:border-[#1e3024] bg-white/80 dark:bg-[#0b120d] overflow-x-auto"
        )
        .children(
          h.span.class("text-[11px] text-[#4e6154] dark:text-[#6f8978] shrink-0").children("try:"),
          ...spore.starters.map((cmd) =>
            h.button
              .key(cmd)
              .attr("type", "button")
              .attr("data-starter", cmd)
              .class(
                "shrink-0 rounded-md border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#0e1611] px-2.5 py-1 text-xs text-[#0e1711] dark:text-[#dcfce7] hover:border-[#16a34a] dark:hover:border-[#84ff4e] cursor-pointer"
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
      $.props.initialPage === "spore" &&
      $.props.initialSpore &&
      FALLBACK_SPORES.some((s) => s.id === $.props.initialSpore)
        ? $.props.initialSpore
        : null;
    const page: PageKind = initialActive ? "spore" : $.props.initialPage === "docs" ? "docs" : "home";
    const base = $.set({
      theme: $.props.initialTheme,
      page,
      docSlug: $.props.initialDoc,
      copiedDocKey: null,
      spores: [...FALLBACK_SPORES],
      probe: { status: "booting", kernel: null, ms: null, coldBoot: false },
      cursor: 0,
      wireDoor: "deploy",
      copiedWire: false,
      activeSporeId: initialActive,
      pendingCmd: null,
      box: $.props.initialBox || (initialActive ? initialActive : "default"),
      sessionEpoch: 0,
      commandsRun: 0,
      bootMs: null,
      resetFeedback: null,
    });
    return page === "home" ? base.run(LoadSpores.make(), ProbeBoot.make()) : base.run(LoadSpores.make());
  },
  update: ($, message) =>
    AppMessage.match(message, {
      LoadedSpores: ({ spores }) => {
        const list = [...spores];
        const route = parseRoute(location.pathname, location.search);
        if (
          $.model.page !== "spore" &&
          route.page === "spore" &&
          route.sporeId &&
          list.some((s) => s.id === route.sporeId && s.ready)
        ) {
          return $.set({
            ...$.model,
            page: "spore",
            spores: list,
            activeSporeId: route.sporeId,
            box: route.box || route.sporeId,
            sessionEpoch: $.model.sessionEpoch + 1,
          }).run(SyncTitle.make({ page: "spore", docSlug: $.model.docSlug, sporeId: route.sporeId }));
        }
        return $.set({ ...$.model, spores: list });
      },
      ProbeFinished: ({ ok, kernel, ms, coldBoot }) =>
        $.set({
          ...$.model,
          probe: { status: ok ? "ready" : "error", kernel, ms, coldBoot },
        }),
      ReprobedBoot: () =>
        $.set({
          ...$.model,
          probe: { status: "booting", kernel: $.model.probe.kernel, ms: null, coldBoot: false },
        }).run(ProbeBoot.make()),
      MovedCursor: ({ delta }) =>
        $.set({
          ...$.model,
          cursor: ($.model.cursor + delta + CAPABILITIES.length) % CAPABILITIES.length,
        }),
      HoveredCap: ({ index }) => $.set({ ...$.model, cursor: index }),
      SelectedDoor: ({ door }) => $.set({ ...$.model, wireDoor: door, copiedWire: false }),
      CopiedWire: () =>
        $.set({ ...$.model, copiedWire: true }).run(
          CopyTextCmd.make({ text: wireSnippet($.model.wireDoor) }),
          ClearCopyCmd.make()
        ),
      CopyCleared: () => $.set({ ...$.model, copiedWire: false }),
      CopiedDocBlock: ({ key, text }) =>
        $.set({ ...$.model, copiedDocKey: key }).run(
          CopyTextCmd.make({ text }),
          ClearDocCopyCmd.make()
        ),
      DocCopyCleared: () => $.set({ ...$.model, copiedDocKey: null }),
      NavigatedHome: () => {
        const next = $.set({ ...$.model, page: "home", activeSporeId: null, pendingCmd: null });
        return $.model.probe.status === "ready"
          ? next.run(PushUrl.make({ page: "home", docSlug: "install", sporeId: null, box: null }))
          : next.run(
              PushUrl.make({ page: "home", docSlug: "install", sporeId: null, box: null }),
              ProbeBoot.make()
            );
      },
      NavigatedDoc: ({ slug }) =>
        $.set({ ...$.model, page: "docs", docSlug: slug, activeSporeId: null, pendingCmd: null }).run(
          PushUrl.make({ page: "docs", docSlug: slug, sporeId: null, box: null })
        ),
      EnteredSpore: ({ id, initialCmd }) => {
        const target = $.model.spores.find((s) => s.id === id && s.ready);
        if (!target) return $;
        const params = new URLSearchParams(location.search);
        const box = params.get("box") || target.id;
        return $.set({
          ...$.model,
          page: "spore",
          activeSporeId: target.id,
          pendingCmd: initialCmd,
          box,
          sessionEpoch: $.model.sessionEpoch + 1,
          commandsRun: 0,
          bootMs: null,
        }).run(PushUrl.make({ page: "spore", docSlug: $.model.docSlug, sporeId: target.id, box }));
      },
      ExitedSpore: () => {
        const next = $.set({ ...$.model, page: "home", activeSporeId: null, pendingCmd: null });
        return $.model.probe.status === "ready"
          ? next.run(PushUrl.make({ page: "home", docSlug: "install", sporeId: null, box: null }))
          : next.run(
              PushUrl.make({ page: "home", docSlug: "install", sporeId: null, box: null }),
              ProbeBoot.make()
            );
      },
      HistoryPopped: ({ page, docSlug, sporeId, box }) => {
        if (page === "docs") {
          return $.set({
            ...$.model,
            page: "docs",
            docSlug,
            activeSporeId: null,
            pendingCmd: null,
            resetFeedback: null,
          }).run(SyncTitle.make({ page: "docs", docSlug, sporeId: null }));
        }
        if (page !== "spore" || !sporeId) {
          const next = $.set({
            ...$.model,
            page: "home",
            activeSporeId: null,
            pendingCmd: null,
            resetFeedback: null,
          });
          return $.model.probe.status === "ready"
            ? next.run(SyncTitle.make({ page: "home", docSlug: "install", sporeId: null }))
            : next.run(SyncTitle.make({ page: "home", docSlug: "install", sporeId: null }), ProbeBoot.make());
        }
        const target = $.model.spores.find((s) => s.id === sporeId && s.ready);
        if (!target) {
          return $.set({ ...$.model, page: "home", activeSporeId: null, pendingCmd: null }).run(
            SyncTitle.make({ page: "home", docSlug: "install", sporeId: null })
          );
        }
        const nextBox = box || target.id;
        if ($.model.page === "spore" && $.model.activeSporeId === target.id && $.model.box === nextBox) {
          return $.run(SyncTitle.make({ page: "spore", docSlug: $.model.docSlug, sporeId: target.id }));
        }
        return $.set({
          ...$.model,
          page: "spore",
          activeSporeId: target.id,
          pendingCmd: null,
          box: nextBox,
          sessionEpoch: $.model.sessionEpoch + 1,
          commandsRun: 0,
          bootMs: null,
          resetFeedback: null,
        }).run(SyncTitle.make({ page: "spore", docSlug: $.model.docSlug, sporeId: target.id }));
      },
      ToggledTheme: () => {
        const next: Theme = $.model.theme === "dark" ? "light" : "dark";
        return $.set({ ...$.model, theme: next }).run(ApplyTheme.make({ theme: next }));
      },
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
  view: (h, model) =>
    h.div
      .key("spore-app-shell")
      .onMount(HistoryListener())
      .children(
        model.page === "spore" && model.activeSporeId
          ? activeSporeView(h, model)
          : model.page === "docs"
            ? docsView(h, model)
            : bootloaderView(h, model)
      ),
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
  const initialRoute = parseRoute(location.pathname, location.search);
  syncDocumentTitle(initialRoute.page, initialRoute.docSlug, initialRoute.sporeId);
  const props = {
    initialTheme: readInitialTheme(),
    initialPage: initialRoute.page,
    initialDoc: initialRoute.docSlug,
    initialSpore: initialRoute.sporeId,
    initialBox: initialRoute.box,
  };
  Effect.runFork(Layer.launch(BrowserHost.mount(SporeApp, props, rootEl)));
}
