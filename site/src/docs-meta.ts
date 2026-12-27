export type DocSlug =
  | "install"
  | "concepts"
  | "cell"
  | "mcp"
  | "api"
  | "git"
  | "bindings"
  | "storage"
  | "network"
  | "snapshots"
  | "swarms"
  | "languages"
  | "benchmarks"
  | "limits"
  | "gvx";

export interface DocPageMeta {
  readonly slug: DocSlug;
  readonly path: string;
  readonly label: string;
  readonly title: string;
  readonly summary: string;
}

export const DOC_PAGES: ReadonlyArray<DocPageMeta> = [
  {
    slug: "install",
    path: "/docs",
    label: "Quickstart",
    title: "Quickstart",
    summary: "Start a running Spore in 60 seconds, call it over HTTP, Git, or MCP, or deploy your own Private Cell to Cloudflare.",
  },
  {
    slug: "concepts",
    path: "/docs/concepts",
    label: "Concepts",
    title: "Core concepts",
    summary: "Every Spore term defined once: Spore, how you connect, Private Cell, snapshots, and kernel taint enforcement.",
  },
  {
    slug: "cell",
    path: "/docs/cell",
    label: "Self-host & Cell",
    title: "Self-host & Private Cell",
    summary: "Deploy a standalone Spore Worker in your own Cloudflare account with zero central hub required, plus offline browser mode.",
  },
  {
    slug: "mcp",
    path: "/docs/mcp",
    label: "MCP & Agents",
    title: "MCP & AI agents",
    summary: "Connect Claude Code, Cursor, or any MCP client to 27 sandbox tools, Plan 9 /mnt/mcp, and semguard Datalog gates.",
  },
  {
    slug: "api",
    path: "/docs/api",
    label: "HTTP, CLI & PTY",
    title: "HTTP API, OpenAPI & PTY",
    summary: "Control the same Durable Object over REST, OpenAPI 3.1, WebSocket PTY, or the CLI.",
  },
  {
    slug: "git",
    path: "/docs/git",
    label: "Git & Profiles",
    title: "Git Smart HTTP & public profiles",
    summary: "Clone and push directly to any running Spore over /:owner/:repo.git, browse files in the Workbench, and share at /:username.",
  },
  {
    slug: "bindings",
    path: "/docs/bindings",
    label: "Plan 9 Bindings",
    title: "Cloudflare bindings as Plan 9 files",
    summary: "Workflows, Vectorize, Queues, R2, Email, AI Gateway, KV, Browser Rendering, and Worker Loaders mounted as plain files.",
  },
  {
    slug: "storage",
    path: "/docs/storage",
    label: "Storage & R2",
    title: "SQLite, lazy 9p & writable R2",
    summary: "Durable /workspace in DO SQLite, lazy /opt/spore toolchains, zero-clone /repo mounts, and read/write /mnt/r2.",
  },
  {
    slug: "network",
    path: "/docs/network",
    label: "Networking",
    title: "Safe-by-default outbound networking",
    summary: "Deny-by-default host allowlists, host-side secret injection, automatic taint cutoff, and SQLite replay.",
  },
  {
    slug: "snapshots",
    path: "/docs/snapshots",
    label: "Snapshots & Rewind",
    title: "Snapshots, rewind & RAM deltas",
    summary: "Rewind /workspace to any prior step or checkpoint 4 KiB RAM page deltas with SHA-256 verification.",
  },
  {
    slug: "swarms",
    path: "/docs/swarms",
    label: "Swarms & Forks",
    title: "Parallel Durable Object swarms",
    summary: "Fork 1–8 isolated child Durable Objects in parallel, pinpoint first syscall divergence, and keep the cleanest run.",
  },
  {
    slug: "languages",
    path: "/docs/languages",
    label: "Languages",
    title: "Languages & polyglot runtimes",
    summary: "Every language and binary staged inside Linux 7.3 aarch64 right now, how to invoke it, and honest status for experimental runners.",
  },
  {
    slug: "benchmarks",
    path: "/docs/benchmarks",
    label: "Benchmarks",
    title: "Benchmarks & comparison",
    summary: "Live measured Spore Durable Object latency alongside honest, dated numbers for E2B, Modal, Daytona, Vercel Sandbox, Fly Sprites, Cloudflare Containers, and GitHub Codespaces.",
  },
  {
    slug: "limits",
    path: "/docs/limits",
    label: "Limits & Errors",
    title: "Limits, defaults & error codes",
    summary: "Exact memory ceilings, execution timeouts, bundle budgets, and how to handle every Spore error cleanly.",
  },
  {
    slug: "gvx",
    path: "/docs/gvx",
    label: "Local gvx & Analytics",
    title: "Local gvx bridge (HVF) & Analytics",
    summary: "Run multi-GB Linux workloads locally on Apple Silicon HVF with the same Spore contract and query Analytics Engine.",
  },
];

export const docPathFromSlug = (slug: DocSlug): string =>
  slug === "install" ? "/docs" : `/docs/${slug}`;

export const docSlugFromPath = (pathname: string): DocSlug | null => {
  const clean = pathname.replace(/\/+$/, "");
  if (clean === "/docs") {return "install";}
  if (!clean.startsWith("/docs/")) {return null;}
  const sub = clean.slice("/docs/".length);
  const found = DOC_PAGES.find((p) => p.slug === sub);
  return found ? found.slug : null;
};
