import type * as Html from "effect/ui/html/Html";
import { animatedSporeMark, appShell } from "./chrome";
import type { AuthState, SavedBox, TopBarProps } from "./chrome";
import type { ActiveLabId } from "./droplet";
import { LAB_CATALOG, OFFICIAL_STARTER_IDS } from "./labs-catalog";
import type { LabCatalogEntry } from "./labs-catalog";
import {
  arrowRightIcon,
  cloudIcon,
  codeIcon,
  forkIcon,
  globeIcon,
  lockIcon,
  plusIcon,
  repoIcon,
  shieldCheckIcon,
  starIcon,
  terminalIcon,
} from "./spores/icons";
import { CopyAgentInstructionMount, EjectRepoMount } from "./spores/repo-meta-rail";
import type { CommunityFeedState, FeedBoxItem } from "./spores/stage-community";

export type HomeFeedTab = "community" | "starred" | "official";

export interface HomePageProps<M> {
  readonly nav: Omit<TopBarProps<M>, "activeBox" | "activeNav" | "fullBleed">;
  readonly auth: AuthState;
  readonly boxes: ReadonlyArray<SavedBox>;
  readonly community: CommunityFeedState;
  readonly cellUrl: string | null;
  readonly feedTab: HomeFeedTab;
  readonly boxFilter: string;
  readonly onFeedTab: (tab: HomeFeedTab) => M;
  readonly onBoxFilter: (query: string) => M;
  readonly onQuickStart: () => M;
  readonly onNewBox: () => M;
  readonly onOpenBox: (name: string, owner?: string | null) => M;
  readonly onOpenRepo: (name: string, owner?: string | null) => M;
  readonly onOpenLab: (id: ActiveLabId) => M;
  readonly onOpenProfile: (handle: string) => M;
  readonly onExplore: () => M;
  readonly onDemo: () => M;
  readonly onCell: () => M;
  readonly onStar: (boxName: string,owner:string) => M;
}

function handleFromEmail(email: string | undefined, explicitHandle?: string): string {
  if (explicitHandle) {return explicitHandle;}
  if (!email) {return "spore";}
  return email.split("@")[0].toLowerCase().replaceAll(/[^a-z0-9-]+/g, "-") || "spore";
}

function renderCommunityCard<M>(
  h: Html.H<M>,
  item: FeedBoxItem,
  opts: {
    onOpenProfile: (handle: string) => M;
    onOpenRepo: (name: string, owner?: string | null) => M;
    onStar: (boxName: string,owner:string) => M;
  }
) {
  return h.article
    .key(`home-feed-${item.ownerHandle}/${item.name}`)
    .class(
      "group relative sp-surface p-5 hover:border-[var(--sp-control-hover)] hover:bg-[var(--sp-hover)]/40 transition-colors flex flex-col justify-between gap-4 cursor-pointer"
    )
    .children(
      h.div.class("flex flex-col gap-2.5 min-w-0").children(
        h.div.class("flex items-start justify-between gap-3").children(
          h.div.class("flex items-center gap-1.5 text-[15px] tracking-tight min-w-0").children(
            repoIcon(h),
            h.button
              .attr("type", "button")
              .class("relative z-10 inline-flex items-center min-h-6 text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:underline cursor-pointer truncate shrink-0")
              .on("click", opts.onOpenProfile(item.ownerHandle))
              .children(item.ownerHandle),
            h.span.class("text-[var(--sp-control)] shrink-0").children("/"),
            h.a
              .attr("href", `/${encodeURIComponent(item.ownerHandle)}/${encodeURIComponent(item.name)}`)
              .class(
                "inline-flex items-center min-h-6 font-mono font-semibold text-[14.5px] text-[var(--sp-text)] group-hover:text-[var(--sp-accent)] no-underline truncate after:content-[''] after:absolute after:inset-0"
              )
              .on(
                "click",
                (ev) => {
                  if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                  return opts.onOpenRepo(item.name,item.ownerHandle);
                },
                { preventDefault: true }
              )
              .children(item.name)
          ),
          h.button
            .attr("type", "button")
            .attr("aria-pressed", item.starredByViewer ? "true" : "false")
            .attr("aria-label", item.starredByViewer ? `Unstar ${item.ownerHandle}/${item.name}` : `Star ${item.ownerHandle}/${item.name}`)
            .class(
              item.starredByViewer
                ? "relative z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono tabular-nums border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] cursor-pointer shrink-0 transition-colors"
                : "relative z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono tabular-nums border border-[var(--sp-hairline)] bg-[var(--sp-canvas)] text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:border-[var(--sp-control-hover)] cursor-pointer shrink-0 transition-colors"
            )
            .on("click", opts.onStar(item.name,item.ownerHandle))
            .children(starIcon(h, item.starredByViewer), h.span.children(String(item.stars)))
        ),
        item.description
          ? h.p.class("m-0 text-sm text-[var(--sp-text-subtle)] leading-relaxed line-clamp-2").children(item.description)
          : h.span.class("hidden").children("")
      ),
      h.div.class("flex items-center justify-between gap-3 text-xs text-[var(--sp-text-muted)]").children(
        h.div.class("flex items-center gap-3.5 min-w-0 font-mono").children(
          h.span.class("inline-flex items-center gap-1.5 truncate").children(
            h.span.class("w-2 h-2 rounded-full bg-[var(--sp-accent-dot)] shrink-0").children(""),
            h.span.class("truncate").children(item.image)
          ),
          h.span.class("inline-flex items-center gap-1 tabular-nums shrink-0").children(
            forkIcon(h, "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]"),
            h.span.children(String(item.forks ?? 0))
          )
        ),
        h.span.class("text-[var(--sp-text-muted)] opacity-50 group-hover:opacity-100 group-hover:text-[var(--sp-text)] group-hover:translate-x-0.5 transition-all shrink-0").children(
          arrowRightIcon(h)
        )
      )
    );
}

function renderFeaturedSporeCard<M>(
  h: Html.H<M>,
  item: LabCatalogEntry,
  opts: {
    onOpenProfile: (handle: string) => M;
    onOpenRepo: (boxName: string, owner?: string) => M;
  }
) {
  const legacyAlias: Record<string, string> = {
    aigw: "lab-aigw",
    cell: "lab-cell",
    detonate: "lab-detonate",
    grounding: "lab-grounding",
    "heist-os": "lab-heist-os",
    iceberg: "lab-iceberg",
    ifcverify: "lab-ifcverify",
    llmfs: "lab-llmfs",
    mailfs: "lab-mailfs",
    memfs: "lab-memfs",
    nats: "lab-nats",
    queues: "lab-queues",
    savetree: "lab-savetree-root",
    "train-do": "lab-train-do",
    tui: "lab-tui-live",
    workflows: "lab-workflows",
  };
  const repoSlug = legacyAlias[item.id] || item.id;
  return h.article
    .key(`home-spore-${item.id}`)
    .attr("data-scout-entity", `spore:${item.id}`)
    .attr("data-scout-href", `/acoyfellow/${encodeURIComponent(repoSlug)}`)
    .class(
      "group relative sp-surface p-5 hover:border-[var(--sp-control-hover)] hover:bg-[var(--sp-hover)]/40 transition-colors flex flex-col justify-between gap-4 cursor-pointer"
    )
    .children(
      h.div.class("flex flex-col gap-2 min-w-0").children(
        h.div.class("flex items-center justify-between gap-2 min-w-0").children(
          h.div.class("flex items-center gap-1.5 text-[15px] tracking-tight min-w-0").children(
            repoIcon(h),
            h.button
              .attr("type", "button")
              .class("relative z-10 inline-flex items-center min-h-6 text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:underline cursor-pointer shrink-0")
              .on("click", opts.onOpenProfile("acoyfellow"))
              .children("acoyfellow"),
            h.span.class("text-[var(--sp-control)] shrink-0").children("/"),
            h.a
              .attr("href", `/acoyfellow/${encodeURIComponent(repoSlug)}`)
              .class(
                "inline-flex items-center min-h-6 font-mono font-semibold text-[14.5px] text-[var(--sp-text)] group-hover:text-[var(--sp-accent)] no-underline truncate after:content-[''] after:absolute after:inset-0"
              )
              .on(
                "click",
                (ev) => {
                  if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                  return opts.onOpenRepo(repoSlug, "acoyfellow");
                },
                { preventDefault: true }
              )
              .children(repoSlug)
          ),
          h.span
            .class("shrink-0 px-2 py-0.5 rounded-full text-[10.5px] font-mono border border-[var(--sp-hairline)] bg-[var(--sp-surface)] text-[var(--sp-text-subtle)]")
            .children(item.badge)
        ),
        h.div.class("text-[13.5px] font-semibold text-[var(--sp-text)] tracking-tight leading-snug").children(
          item.shortTitle
        ),
        h.p.attr("data-scout-field", "description").class("m-0 text-sm text-[var(--sp-text-subtle)] leading-relaxed line-clamp-2").children(item.summary)
      ),
      h.div.class("flex items-center justify-between gap-3 text-xs text-[var(--sp-text-muted)]").children(
        h.span.class("inline-flex items-center gap-1.5 font-mono truncate").children(
          h.span.class("w-2 h-2 rounded-full bg-[var(--sp-accent-dot)] shrink-0").children(""),
          h.span.class("truncate").children("linux-do")
        ),
        h.span.class("text-[var(--sp-text-muted)] opacity-50 group-hover:opacity-100 group-hover:text-[var(--sp-text)] group-hover:translate-x-0.5 transition-all shrink-0").children(
          arrowRightIcon(h)
        )
      )
    );
}

function renderLoggedOutHome<M>(h: Html.H<M>, p: HomePageProps<M>) {
  const featured = LAB_CATALOG.filter((item) => OFFICIAL_STARTER_IDS.has(item.id)).sort(
    (a, b) => a.featuredRank - b.featuredRank
  );
  const communityItems = p.community.items.slice(0, 6);

  return appShell(
    h,
    {
      nav: { ...p.nav, activeBox: null, activeNav: "home" },
      mainClass: "flex-1 sp-shell py-10 sm:py-14 lg:py-16 flex flex-col gap-14",
      showFooter: true,
    },
    h.section
      .attr("aria-label", "Introduction")
      .class("flex flex-col items-start gap-5 max-w-2xl")
      .children(
        h.div.class("flex items-center gap-3").children(
          animatedSporeMark(h, 40, "home-hero-mark"),
          h.span.class("inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono border border-[var(--sp-hairline)] bg-[var(--sp-surface)] text-[var(--sp-text-subtle)]").children(
            h.span.class("w-1.5 h-1.5 rounded-full bg-[var(--sp-accent-dot)]").children(""),
            h.span.children("Linux 7.3 on Durable Objects · 0 containers")
          )
        ),
        h.h1
          .class("m-0 text-3xl sm:text-5xl font-semibold tracking-tight leading-[1.08] text-[var(--sp-text)]")
          .children("Build, fork, and verify code together on the edge."),
        h.p
          .class("m-0 text-[15px] sm:text-base text-[var(--sp-text-subtle)] leading-relaxed max-w-xl")
          .children(
            "Every Spore repo is a live Linux Durable Object with Git, browser terminal, MCP, and signed receipts. Try a live run now or sign in to save private boxes."
          ),
        h.div.class("flex flex-wrap items-center gap-3 pt-1").children(
          h.a
            .attr("href", "/demo")
            .id("btn-home-try-demo")
            .class("sp-btn sp-btn-primary no-underline")
            .on(
              "click",
              (ev) => {
                if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                return p.onDemo();
              },
              { preventDefault: true }
            )
            .children("Try live demo →"),
          h.a
            .attr("href", `${p.auth.loginUrl}?next=${encodeURIComponent("/")}`)
            .id("btn-home-signin")
            .class("sp-btn sp-btn-secondary no-underline")
            .children("Sign in with Cloudflare"),
          h.button
            .attr("type", "button")
            .id("btn-copy-agent-instruction-home")
            .key("copy-agent-home-out")
            .class("sp-btn sp-btn-ghost sp-btn-icon")
            .onMount(
              CopyAgentInstructionMount({
                boxName: "demo",
                repoSlug: "",
                label: "Copy Agent Instruction",
              })
            )
            .children(""),
          h.a
            .attr("href", "/explore")
            .id("btn-home-explore")
            .class("sp-btn sp-btn-ghost no-underline")
            .on(
              "click",
              (ev) => {
                if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                return p.onExplore();
              },
              { preventDefault: true }
            )
            .children("Explore all →"),
          h.div
            .key("eject-repo-home-out")
            .onMount(EjectRepoMount({ buttonLabel: "Eject from GitHub" }))
            .children("")
        )
      ),

    h.section
      .attr("aria-label", "Point your agent")
      .class("sp-surface p-5 sm:p-6 flex flex-col gap-3 max-w-3xl")
      .children(
        h.div.class("flex flex-wrap items-center justify-between gap-2").children(
          h.div.class("flex items-center gap-2").children(
            terminalIcon(h, "w-4 h-4 text-[var(--sp-text-subtle)] shrink-0"),
            h.h2.class("m-0 text-sm font-semibold text-[var(--sp-text)]").children("Point your agent in 10 seconds")
          ),
          h.a
            .attr("href", "/SKILL.md")
            .class("text-xs font-mono text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] no-underline")
            .children("SKILL.md · /llms.txt →")
        ),
        h.div.class("grid grid-cols-1 gap-2").children(
          ...[
            {
              id: "agent-cmd-claude",
              label: "Claude Code",
              cmd: "claude mcp add --transport http spore https://spore.customer0.dev/mcp?box=quickstart",
            },
            {
              id: "agent-cmd-cursor",
              label: "Cursor / MCP",
              cmd: '{ "mcpServers": { "spore": { "url": "https://spore.customer0.dev/mcp?box=quickstart" } } }',
            },
            {
              id: "agent-cmd-skill",
              label: "Any Agent",
              cmd: "curl -fsSL https://spore.customer0.dev/SKILL.md",
            },
          ].map((row) =>
            h.div
              .key(row.id)
              .class("flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-base)] min-w-0")
              .children(
                h.div.class("flex items-center gap-3 min-w-0 flex-1").children(
                  h.span.class("text-[11px] font-mono font-medium text-[var(--sp-text-subtle)] w-20 shrink-0").children(row.label),
                  h.code.class("text-xs font-mono text-[var(--sp-text)] truncate").children(row.cmd)
                ),
                h.button
                  .attr("type", "button")
                  .class("sp-btn sp-btn-ghost sp-btn-sm shrink-0 text-xs font-mono")
                  .on("click", () => {
                    if (typeof navigator !== "undefined" && navigator.clipboard) {
                      void navigator.clipboard.writeText(row.cmd);
                    }
                    return p.onBoxFilter(p.boxFilter);
                  })
                  .children("Copy")
              )
          )
        )
      ),

    h.section
      .attr("aria-label", "Featured runnable repositories")
      .class("flex flex-col gap-4")
      .children(
        h.div.class("flex items-baseline justify-between gap-4").children(
          h.div.class("flex items-baseline gap-2.5").children(
            h.h2.class("m-0 text-base font-semibold tracking-tight text-[var(--sp-text)]").children("Featured repositories"),
            h.span.class("text-xs text-[var(--sp-text-muted)]").children("Open and run without signing in")
          ),
          h.a
            .attr("href", "/explore")
            .class("min-h-6 py-0.5 text-xs font-mono text-[var(--sp-accent)] hover:underline no-underline inline-flex items-center gap-1 shrink-0")
            .on(
              "click",
              (ev) => {
                if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                return p.onExplore();
              },
              { preventDefault: true }
            )
            .children(`All ${LAB_CATALOG.length}`, arrowRightIcon(h, "w-3 h-3"))
        ),
        h.div.class("grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4").children(
          ...featured.map((item) =>
            renderFeaturedSporeCard(h, item, {
              onOpenProfile: p.onOpenProfile,
              onOpenRepo: p.onOpenRepo,
            })
          )
        )
      ),

    h.section
      .attr("aria-label", "Live proof hot paths")
      .class("grid grid-cols-1 md:grid-cols-3 gap-4")
      .children(
        h.a
          .attr("href", "/demo")
          .class("group sp-surface p-5 no-underline hover:border-[var(--sp-control-hover)] hover:bg-[var(--sp-hover)]/40 transition-colors flex flex-col justify-between gap-3")
          .on(
            "click",
            (ev) => {
              if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
              return p.onDemo();
            },
            { preventDefault: true }
          )
          .children(
            h.div.class("flex flex-col gap-2").children(
              h.div.class("flex items-center gap-2 text-sm font-semibold text-[var(--sp-text)] group-hover:text-[var(--sp-accent)] transition-colors").children(
                shieldCheckIcon(h, "w-4 h-4 text-[var(--sp-accent)] shrink-0"),
                h.span.children("Verified execution & receipts")
              ),
              h.p.class("m-0 text-xs text-[var(--sp-text-subtle)] leading-relaxed").children(
                "Watch a normal run pass 4 hidden checks and a redteam exfil hit kernel -EPERM with an Ed25519 receipt."
              )
            ),
            h.span.class("inline-flex items-center gap-1 text-xs font-mono text-[var(--sp-text-muted)] group-hover:text-[var(--sp-text)]").children(
              "Open /demo",
              arrowRightIcon(h, "w-3 h-3")
            )
          ),
        h.a
          .attr("href", "/acoyfellow/lab-aigw")
          .class("group sp-surface p-5 no-underline hover:border-[var(--sp-control-hover)] hover:bg-[var(--sp-hover)]/40 transition-colors flex flex-col justify-between gap-3")
          .on(
            "click",
            (ev) => {
              if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
              return p.onOpenRepo("lab-aigw", "acoyfellow");
            },
            { preventDefault: true }
          )
          .children(
            h.div.class("flex flex-col gap-2").children(
              h.div.class("flex items-center gap-2 text-sm font-semibold text-[var(--sp-text)] group-hover:text-[var(--sp-accent)] transition-colors").children(
                codeIcon(h, "w-4 h-4 text-[var(--sp-accent)] shrink-0"),
                h.span.children("Two-way Git repos")
              ),
              h.p.class("m-0 text-xs text-[var(--sp-text-subtle)] leading-relaxed").children(
                "Browse code, history, and live previews in the browser or git clone and push directly into a live spore."
              )
            ),
            h.span.class("inline-flex items-center gap-1 text-xs font-mono text-[var(--sp-text-muted)] group-hover:text-[var(--sp-text)]").children(
              "Inspect /spore/aigw",
              arrowRightIcon(h, "w-3 h-3")
            )
          ),
        h.a
          .attr("href", "/cell")
          .class("group sp-surface p-5 no-underline hover:border-[var(--sp-control-hover)] hover:bg-[var(--sp-hover)]/40 transition-colors flex flex-col justify-between gap-3")
          .on(
            "click",
            (ev) => {
              if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
              return p.onCell();
            },
            { preventDefault: true }
          )
          .children(
            h.div.class("flex flex-col gap-2").children(
              h.div.class("flex items-center gap-2 text-sm font-semibold text-[var(--sp-text)] group-hover:text-[var(--sp-accent)] transition-colors").children(
                cloudIcon(h, "w-4 h-4 text-[var(--sp-accent)] shrink-0"),
                h.span.children("Run on your own Cloudflare cell")
              ),
              h.p.class("m-0 text-xs text-[var(--sp-text-subtle)] leading-relaxed").children(
                "Deploy a zero-container Linux cell directly onto your own Cloudflare account with full binding ownership."
              )
            ),
            h.span.class("inline-flex items-center gap-1 text-xs font-mono text-[var(--sp-text-muted)] group-hover:text-[var(--sp-text)]").children(
              "Configure /cell",
              arrowRightIcon(h, "w-3 h-3")
            )
          )
      ),

    communityItems.length > 0
      ? h.section
          .attr("aria-label", "Community repositories")
          .class("flex flex-col gap-4")
          .children(
            h.div.class("flex items-baseline justify-between gap-4").children(
              h.h2.class("m-0 text-base font-semibold tracking-tight text-[var(--sp-text)]").children("Active in the community"),
              h.button
                .attr("type", "button")
                .class("min-h-6 py-0.5 text-xs font-mono text-[var(--sp-accent)] hover:underline cursor-pointer inline-flex items-center gap-1")
                .on("click", p.onExplore())
                .children("Explore feed", arrowRightIcon(h, "w-3 h-3"))
            ),
            h.div.class("grid grid-cols-1 md:grid-cols-2 gap-4").children(
              ...communityItems.map((item) =>
                renderCommunityCard(h, item, {
                  onOpenProfile: p.onOpenProfile,
                  onOpenRepo: p.onOpenRepo,
                  onStar: p.onStar,
                })
              )
            )
          )
      : h.span.class("hidden").children("")
  );
}

function renderLoggedInHome<M>(h: Html.H<M>, p: HomePageProps<M>) {
  const handle = handleFromEmail(p.auth.user?.email, p.auth.user?.handle);
  const needle = p.boxFilter.trim().toLowerCase();
  const filteredBoxes = needle
    ? p.boxes.filter((b) => `${b.name} ${b.image} ${b.visibility ?? "private"}`.toLowerCase().includes(needle))
    : p.boxes;

  const starredItems = p.community.items.filter((item) => item.starredByViewer);
  const officialFeatured = LAB_CATALOG.filter((item) => OFFICIAL_STARTER_IDS.has(item.id)).sort(
    (a, b) => a.featuredRank - b.featuredRank
  );

  const leftRail = h.aside
    .attr("aria-label", "Your spores")
    .class("lg:col-span-4 flex flex-col gap-4 lg:sticky lg:top-20 self-start")
    .children(
      h.div.class("sp-surface p-4 flex flex-col gap-3.5").children(
        h.div.class("flex flex-wrap items-center justify-between gap-x-2 gap-y-2").children(
          h.div.class("flex items-center gap-2 min-w-0 shrink-0").children(
            h.h1.class("m-0 text-sm font-semibold tracking-tight whitespace-nowrap text-[var(--sp-text)]").children("Your spores"),
            h.span.class("px-1.5 py-0.5 rounded-full text-[11px] font-mono tabular-nums bg-[var(--sp-subtle)] text-[var(--sp-text-muted)]").children(
              String(p.boxes.length)
            )
          ),
          h.div.class("flex flex-wrap items-center justify-end gap-1.5 ml-auto min-w-0").children(
            h.button
              .attr("type", "button")
              .id("btn-copy-agent-instruction-home")
              .key("copy-agent-home-in")
              .class("sp-btn sp-btn-ghost sp-btn-xs sp-btn-icon")
              .onMount(
                CopyAgentInstructionMount({
                  boxName: p.boxes[0]?.name || "demo",
                  repoSlug: "",
                  label: "Copy Agent Instruction",
                })
              )
              .children(""),
            h.button
              .attr("type", "button")
              .id("btn-dash-new-box")
              .class("sp-btn sp-btn-primary sp-btn-xs inline-flex items-center gap-1 whitespace-nowrap shrink-0")
              .on("click", p.onNewBox())
              .children(plusIcon(h, "w-3 h-3"), h.span.children("New"))
          )
        ),

        p.boxes.length > 0
          ? h.input
              .attr("aria-label", "Find a spore")
              .id("input-dash-box-filter")
              .attr("type", "search")
              .attr("placeholder", "Find a spore…")
              .prop("value", p.boxFilter)
              .class("sp-input sp-input-sm w-full")
              .on("input", (ev) => p.onBoxFilter(ev.value))
          : h.span.class("hidden").children(""),

        p.boxes.length === 0
          ? h.div.class("rounded-lg border border-dashed border-[var(--sp-control)] p-4 flex flex-col gap-3 text-xs text-[var(--sp-text-subtle)]").children(
              h.p.class("m-0 leading-relaxed").children("No saved spores yet. Boot a blank Linux spore in seconds or fork one from Explore."),
              h.div.class("flex flex-wrap gap-2").children(
                h.button
                  .attr("type", "button")
                  .id("btn-dash-blank-linux")
                  .class("sp-btn sp-btn-secondary sp-btn-xs")
                  .on("click", p.onQuickStart())
                  .children("Blank Linux →"),
                h.button
                  .attr("type", "button")
                  .class("sp-btn sp-btn-ghost sp-btn-xs")
                  .on("click", p.onNewBox())
                  .children("Choose runtime")
              )
            )
          : filteredBoxes.length === 0
            ? h.div.class("py-5 text-center text-xs text-[var(--sp-text-muted)]").children("No spores match that filter.")
            : h.div.class("flex flex-col divide-y divide-[var(--sp-hairline)] max-h-[380px] overflow-y-auto -mx-1 px-1").children(
                ...filteredBoxes.map((b) => {
                  const isPublic = b.visibility === "public";
                  return h.div
                    .key(`dash-box-${b.id || b.name}`)
                    .class("py-2 flex items-center justify-between gap-2 group")
                    .children(
                      h.button
                        .attr("type", "button")
                        .attr("data-dash-open-box", b.name)
                        .class("flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer hover:text-[var(--sp-accent)] transition-colors")
                        .on("click", p.onOpenBox(b.name,b.ownerHandle))
                        .children(
                          isPublic
                            ? globeIcon(h, "w-3.5 h-3.5 shrink-0 text-[var(--sp-accent)]")
                            : lockIcon(h, "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]"),
                          h.span.class("font-mono text-xs font-medium text-[var(--sp-text)] group-hover:text-[var(--sp-accent)] truncate").children(b.name),
                          h.span.class("text-[11px] font-mono text-[var(--sp-text-muted)] shrink-0").children(b.image)
                        ),
                      h.a
                        .attr("href", b.ownerHandle ? `/${encodeURIComponent(b.ownerHandle)}/${encodeURIComponent(b.name)}` : undefined)
                        .attr("title", `Browse repo ${b.name}`)
                        .attr("aria-label", `Browse repo ${b.name}`)
                        .class("inline-flex items-center justify-center w-7 h-7 rounded-md text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] hover:bg-[var(--sp-hover)] no-underline shrink-0")
                        .on(
                          "click",
                          (ev) => {
                            if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                            return p.onOpenRepo(b.name,b.ownerHandle);
                          },
                          { preventDefault: true }
                        )
                        .children(codeIcon(h, "w-3.5 h-3.5"))
                    );
                })
              )
      ),

      h.div.class("sp-surface p-4 flex flex-col gap-2.5 text-xs").children(
        h.div.class("flex items-center justify-between gap-2").children(
          h.span.class("text-[var(--sp-text-muted)]").children("Profile"),
          h.a
            .attr("href", `/${encodeURIComponent(handle)}`)
            .class("font-mono text-[var(--sp-text)] hover:text-[var(--sp-accent)] hover:underline no-underline truncate")
            .on(
              "click",
              (ev) => {
                if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                return p.onOpenProfile(handle);
              },
              { preventDefault: true }
            )
            .children(`@${handle}`)
        ),
        h.div.class("flex items-center justify-between gap-2 pt-2 border-t border-[var(--sp-hairline)]").children(
          h.span.class("inline-flex items-center gap-1.5 text-[var(--sp-text-muted)]").children(
            cloudIcon(h, "w-3.5 h-3.5"),
            h.span.children("Cloudflare cell")
          ),
          h.button
            .attr("type", "button")
            .class("font-mono text-[var(--sp-accent)] hover:underline cursor-pointer truncate max-w-[180px]")
            .on("click", p.onCell())
            .children(p.cellUrl ? "Connected →" : "Connect →")
        ),
        h.div.class("flex items-center justify-between gap-2 pt-2 border-t border-[var(--sp-hairline)]").children(
          h.span.class("text-[var(--sp-text-muted)] truncate").children(p.auth.user?.email || "Signed in"),
          h.button
            .attr("type", "button")
            .id("btn-dash-signout")
            .class("text-[var(--sp-text-subtle)] hover:text-[var(--sp-danger)] cursor-pointer shrink-0")
            .on("click", p.nav.onLogout())
            .children("Sign out")
        )
      )
    );

  const mainCol = h.div.class("lg:col-span-8 min-w-0 flex flex-col gap-6").children(
    h.section
      .attr("aria-label", "Quick actions")
      .class("grid grid-cols-1 sm:grid-cols-3 gap-3")
      .children(
        h.button
          .attr("type", "button")
          .id("btn-dash-quick-linux")
          .class("group sp-surface p-4 text-left hover:border-[var(--sp-control-hover)] hover:bg-[var(--sp-hover)]/40 transition-colors cursor-pointer flex flex-col gap-1.5")
          .on("click", p.onQuickStart())
          .children(
            h.div.class("flex items-center gap-2 text-xs font-semibold text-[var(--sp-text)] group-hover:text-[var(--sp-accent)]").children(
              terminalIcon(h, "w-3.5 h-3.5 text-[var(--sp-accent)]"),
              h.span.children("Blank Linux spore")
            ),
            h.span.class("text-xs text-[var(--sp-text-muted)]").children("Instant private DO terminal")
          ),
        h.button
          .attr("type", "button")
          .id("btn-dash-quick-template")
          .class("group sp-surface p-4 text-left hover:border-[var(--sp-control-hover)] hover:bg-[var(--sp-hover)]/40 transition-colors cursor-pointer flex flex-col gap-1.5")
          .on("click", p.onNewBox())
          .children(
            h.div.class("flex items-center gap-2 text-xs font-semibold text-[var(--sp-text)] group-hover:text-[var(--sp-accent)]").children(
              plusIcon(h, "w-3.5 h-3.5 text-[var(--sp-accent)]"),
              h.span.children("Choose a runtime")
            ),
            h.span.class("text-xs text-[var(--sp-text-muted)]").children("Linux, V8, Mario VM, Circuit, or XNU")
          ),
        h.a
          .attr("href", "/demo")
          .class("group sp-surface p-4 text-left no-underline hover:border-[var(--sp-control-hover)] hover:bg-[var(--sp-hover)]/40 transition-colors flex flex-col gap-1.5")
          .on(
            "click",
            (ev) => {
              if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
              return p.onDemo();
            },
            { preventDefault: true }
          )
          .children(
            h.div.class("flex items-center gap-2 text-xs font-semibold text-[var(--sp-text)] group-hover:text-[var(--sp-accent)]").children(
              shieldCheckIcon(h, "w-3.5 h-3.5 text-[var(--sp-accent)]"),
              h.span.children("Verified run demo")
            ),
            h.span.class("text-xs text-[var(--sp-text-muted)]").children("Bitproof, warden & Ed25519")
          )
      ),

    h.section
      .attr("aria-label", "Community feed")
      .class("flex flex-col gap-4")
      .children(
        h.div.class("flex flex-wrap items-center justify-between gap-3").children(
          h.div.class("sp-seg").attr("role", "tablist").attr("aria-label", "Home feed filter").children(
            ...(
              [
                { id: "official" as const, label: "Featured" },
                { id: "community" as const, label: `Community (${p.community.items.length})` },
                { id: "starred" as const, label: `Starred (${starredItems.length})` },
              ] as const
            ).map((tab) =>
              h.button
                .key(`home-tab-${tab.id}`)
                .attr("type", "button")
                .attr("role", "tab")
                .attr("aria-selected", p.feedTab === tab.id ? "true" : "false")
                .attr("aria-pressed", p.feedTab === tab.id ? "true" : "false")
                .on("click", p.onFeedTab(tab.id))
                .children(tab.label)
            )
          ),
          h.a
            .attr("href", "/explore")
            .class("text-xs font-mono text-[var(--sp-accent)] hover:underline no-underline inline-flex items-center gap-1")
            .on(
              "click",
              (ev) => {
                if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                return p.onExplore();
              },
              { preventDefault: true }
            )
            .children("Explore all", arrowRightIcon(h, "w-3 h-3"))
        ),

        p.feedTab === "official"
          ? h.div.class("grid grid-cols-1 md:grid-cols-2 gap-4").children(
              ...officialFeatured.map((item) =>
                renderFeaturedSporeCard(h, item, {
                  onOpenProfile: p.onOpenProfile,
                  onOpenRepo: p.onOpenRepo,
                })
              )
            )
          : p.feedTab === "starred"
            ? starredItems.length > 0
              ? h.div.class("grid grid-cols-1 md:grid-cols-2 gap-4").children(
                  ...starredItems.map((item) =>
                    renderCommunityCard(h, item, {
                      onOpenProfile: p.onOpenProfile,
                      onOpenRepo: p.onOpenRepo,
                      onStar: p.onStar,
                    })
                  )
                )
              : h.div.class("rounded-xl border border-dashed border-[var(--sp-control)] p-8 text-center flex flex-col items-center gap-3 text-sm text-[var(--sp-text-subtle)]").children(
                  h.span.children("You have not starred any community repositories yet."),
                  h.button
                    .attr("type", "button")
                    .class("sp-btn sp-btn-secondary sp-btn-sm")
                    .on("click", p.onExplore())
                    .children("Browse Explore →")
                )
            : p.community.items.length > 0
              ? h.div.class("grid grid-cols-1 md:grid-cols-2 gap-4").children(
                  ...p.community.items.map((item) =>
                    renderCommunityCard(h, item, {
                      onOpenProfile: p.onOpenProfile,
                      onOpenRepo: p.onOpenRepo,
                      onStar: p.onStar,
                    })
                  )
                )
              : h.div.class("min-h-[260px] flex items-center justify-center rounded-xl border border-dashed border-[var(--sp-control)] p-8 text-center text-sm text-[var(--sp-text-subtle)]").children(
                  p.community.loading ? "Loading community repositories…" : "No public community repositories yet."
                )
      )
  );

  return appShell(
    h,
    {
      nav: { ...p.nav, activeBox: null, activeNav: "home" },
      mainClass: "flex-1 sp-shell py-8 sm:py-10",
      showFooter: true,
    },
    h.div
      .key("home-dashboard")
      .class("grid grid-cols-1 lg:grid-cols-12 gap-8 items-start")
      .children(leftRail, mainCol)
  );
}

export function renderHomePage<M>(h: Html.H<M>, p: HomePageProps<M>) {
  return p.auth.authenticated ? renderLoggedInHome(h, p) : renderLoggedOutHome(h, p);
}
