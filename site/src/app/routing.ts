import { syncCloudtermTheme } from '../term';
import { DOC_PAGES, docPathFromSlug, docSlugFromPath } from '../docs';
import type { DocSlug } from '../docs';
import type { ActiveLabId, BoxTab } from '../droplet';
import { getLabEntry } from '../labs-catalog';


import type { PageKind, Theme } from "./state";
import { readServerBootPayload } from "./state";

export const applyThemeDom = (theme: Theme) => {
  const root = document.documentElement;
  if (theme === "dark") {root.classList.add("dark");}
  else {root.classList.remove("dark");}
  syncCloudtermTheme();
  try {
    localStorage.setItem("spore-theme", theme);
  } catch {}
};

export const parseRoute = (
  pathname: string,
  search: string
): {
  page: PageKind;
  docSlug: DocSlug;
  box: string | null;
  tab: BoxTab;
  lab: ActiveLabId | null;
  owner: string | null;
  filePath: string | null;
} => {
  if (readServerBootPayload()?.notFound?.pathname === pathname) {
    return { page: "notFound", docSlug: "install", box: null, tab: "console", lab: null, owner: null, filePath: null };
  }
  const params = new URLSearchParams(search);
  const queryFile = params.get("file") ? String(params.get("file")).replace(/^\/+/, "") : null;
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
    return { page: "new", docSlug: "install", box: null, tab: "console", lab: null, owner: null, filePath: null };
  }
  if (clean === "/account") {
    return { page: "account", docSlug: "install", box: null, tab: "console", lab: null, owner: null, filePath: null };
  }
  if (clean === "/explore" || clean === "/feed") {
    return { page: "explore", docSlug: "install", box: null, tab: "console", lab: null, owner: null, filePath: null };
  }
  if (clean === "/cell") {
    return { page: "cell", docSlug: "install", box: null, tab: "console", lab: null, owner: null, filePath: null };
  }
  if (clean === "/offline") {
    return { page: "offline", docSlug: "install", box: null, tab: "console", lab: null, owner: null, filePath: null };
  }
  if (clean === "/admin") {
    return { page: "admin", docSlug: "install", box: null, tab: "console", lab: null, owner: null, filePath: null };
  }
  if (clean === "/demo") {
    return { page: "demo", docSlug: "install", box: null, tab: "console", lab: null, owner: null, filePath: null };
  }
  if (clean === "/sketch") {
    return { page: "sketch", docSlug: "install", box: null, tab: "console", lab: null, owner: null, filePath: null };
  }
  if (clean.startsWith("/u/")) {
    const handle = decodeURIComponent(clean.slice("/u/".length)).replaceAll(/[^a-zA-Z0-9._-]/g, "");
    if (handle) {return { page: "profile", docSlug: "install", box: handle, tab: "console", lab: null, owner: null, filePath: null };}
  }
  if (clean.startsWith("/repo/")) {
    const box = decodeURIComponent(clean.slice("/repo/".length)).replaceAll(/[^a-zA-Z0-9._-]/g, "");
    if (box) {return { page: "repo", docSlug: "install", box, tab: "console", lab: null, owner: "spore", filePath: queryFile };}
  }
  if (clean === "/labs" || clean.startsWith("/labs/") || (clean === "" && params.get("lab"))) {
    const qLab = clean.startsWith("/labs/") ? decodeURIComponent(clean.slice("/labs/".length)) : params.get("lab");
    const lab = qLab && validLabs.has(qLab as ActiveLabId) ? (qLab as ActiveLabId) : null;
    return { page: "labs", docSlug: "install", box: null, tab: "console", lab, owner: lab ? "spore" : null, filePath: null };
  }
  if (clean.startsWith("/p/")) {
    return { page: "labs", docSlug: "install", box: null, tab: "console", lab: "proof", owner: "spore", filePath: null };
  }
  const doc = docSlugFromPath(pathname);
  if (doc) {
    return { page: "docs", docSlug: doc, box: null, tab: "console", lab: null, owner: null, filePath: null };
  }
  if (clean.startsWith("/box/")) {
    const name = decodeURIComponent(clean.slice("/box/".length)).replaceAll(/[^a-zA-Z0-9._-]/g, "");
    if (name) {return { page: "repo", docSlug: "install", box: name, tab: "console", lab: null, owner: null, filePath: queryFile };}
  }
  const slash = String.fromCharCode(47);
  const blobMatch = new RegExp(
    `^${slash}([a-z0-9][a-z0-9_-]{1,31})${slash}([a-z0-9][a-z0-9._-]{0,63})${slash}blob${slash}([^${slash}]+)${slash}(.+)$`,
    "i"
  ).exec(clean);
  if (blobMatch) {
    const blobFile = blobMatch[4]
      .split(slash)
      .filter(Boolean)
      .map((seg) => {
        try {
          return decodeURIComponent(seg);
        } catch {
          return seg;
        }
      })
      .join(slash);
    return {
      page: "repo",
      docSlug: "install",
      box: blobMatch[2],
      tab: "console",
      lab: null,
      owner: blobMatch[1].toLowerCase(),
      filePath: blobFile || null,
    };
  }
  if (clean.startsWith("/spore/") || clean.startsWith("/acoyfellow/")) {
    const isAcoyfellow = clean.startsWith("/acoyfellow/");
    const owner = isAcoyfellow ? "acoyfellow" : "spore";
    const slug = decodeURIComponent(clean.slice(isAcoyfellow ? "/acoyfellow/".length : "/spore/".length));
    if (slug === "regret-button") {
      return { page: "labs", docSlug: "install", box: null, tab: "console", lab: "regret", owner, filePath: null };
    }
    if (slug === "mcp-crash-test") {
      return { page: "labs", docSlug: "install", box: null, tab: "console", lab: "crash", owner, filePath: null };
    }
    if (slug === "tool-shed") {
      return { page: "labs", docSlug: "install", box: null, tab: "console", lab: "shed", owner, filePath: null };
    }
    if (validLabs.has(slug as ActiveLabId)) {
      return { page: "labs", docSlug: "install", box: null, tab: "console", lab: slug as ActiveLabId, owner, filePath: null };
    }
    const cleanBox = (params.get("box") || slug).replaceAll(/[^a-zA-Z0-9._-]/g, "");
    if (cleanBox.startsWith("lab-")) {
      const maybeLab = cleanBox.slice("lab-".length) as ActiveLabId;
      if (validLabs.has(maybeLab)) {
        return { page: "labs", docSlug: "install", box: null, tab: "console", lab: maybeLab, owner, filePath: null };
      }
      return { page: "repo", docSlug: "install", box: cleanBox, tab: "console", lab: null, owner, filePath: queryFile };
    }
    return { page: "repo", docSlug: "install", box: cleanBox || slug, tab: "console", lab: null, owner, filePath: queryFile };
  }
  const extHostMatch = /^\/([a-z0-9][a-z0-9.-]*\.[a-z]{2,})\/(.+)$/i.exec(clean);
  if (extHostMatch) {
    const extHost = extHostMatch[1].toLowerCase();
    const restParts = extHostMatch[2].split("/").filter(Boolean);
    const repoLeaf = (restParts[restParts.length - 1] || "").replace(/\.git$/i, "");
    const ownerPart = restParts.length > 1 ? `${extHost}/${restParts.slice(0, -1).join("/")}` : extHost;
    return { page: "repo", docSlug: "install", box: repoLeaf, tab: "console", lab: null, owner: ownerPart, filePath: queryFile };
  }
  const ghMatch = /^\/([a-z0-9][a-z0-9_-]{1,31})\/([a-z0-9][a-z0-9._-]{0,63})$/i.exec(clean);
  if (ghMatch) {
    return { page: "repo", docSlug: "install", box: ghMatch[2], tab: "console", lab: null, owner: ghMatch[1], filePath: queryFile };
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
      return { page: "profile", docSlug: "install", box: candidate, tab: "console", lab: null, owner: null, filePath: null };
    }
  }
  return { page: "home", docSlug: "install", box: null, tab: "console", lab: null, owner: null, filePath: null };
};

export const syncRepoFileUrl = (owner: string | null, box: string | null, filePath: string | null) => {
  if (typeof window === "undefined" || !box) {return;}
  try {
    const cleanOwner = (owner || "spore").toLowerCase();
    const slug = formatRepoUrlSlug(cleanOwner, box);
    if (box.startsWith("ext--")) {
      const next = new URL(window.location.href);
      if (filePath) {next.searchParams.set("file", filePath);}
      else {next.searchParams.delete("file");}
      const target = next.pathname + next.search;
      if (window.location.pathname + window.location.search !== target) {
        history.pushState({ page: "repo", box, owner: cleanOwner, filePath }, "", target);
      }
      return;
    }
    const encodedFile = filePath
      ? filePath
          .replace(/^\/+/, "")
          .split("/")
          .filter(Boolean)
          .map(encodeURIComponent)
          .join("/")
      : "";
    const target = encodedFile
      ? `/${encodeURIComponent(cleanOwner)}/${encodeURIComponent(slug)}/blob/main/${encodedFile}`
      : `/${encodeURIComponent(cleanOwner)}/${encodeURIComponent(slug)}`;
    if (window.location.pathname + window.location.search !== target) {
      history.pushState({ page: "repo", box, owner: cleanOwner, filePath: filePath || null }, "", target);
      document.title = filePath ? `${filePath} · ${cleanOwner}/${slug} — spore` : `${slug} — spore`;
    }
  } catch {}
};

export const syncDocumentTitle = (
  page: PageKind,
  docSlug: DocSlug,
  box: string | null,
  lab: ActiveLabId | null = null
) => {
  if (page === "notFound") {
    document.title = (readServerBootPayload()?.notFound?.title || "Page not found") + " · Spore";
    return;
  }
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

const formatRepoUrlSlug = (owner: string | null, box: string): string => {
  const cleanOwner = (owner || "spore").toLowerCase();
  const prefix = `gh--${cleanOwner}--`;
  if (box.toLowerCase().startsWith(prefix) && box.length > prefix.length) {
    return box.slice(prefix.length);
  }
  return box;
};

export const pushRouteUrl = (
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
    else if (page === "repo" && box) {
      const segs = typeof location !== "undefined" ? location.pathname.split("/").filter(Boolean) : [];
      if (box.startsWith("ext--") && segs.length >= 2 && segs[0].includes(".")) {
        target = location.pathname + location.search;
      } else {
        target = `/${encodeURIComponent(owner || "spore")}/${encodeURIComponent(formatRepoUrlSlug(owner, box))}`;
      }
    }
    else if (page === "labs") {target = lab ? `/spore/${encodeURIComponent(lab)}` : "/explore";}
    else if (page === "box" && box) {target = `/${encodeURIComponent(owner || "spore")}/${encodeURIComponent(formatRepoUrlSlug(owner, box))}`;}
    if (location.pathname + location.search !== target) {
      history.pushState({ page, docSlug, box, lab, owner }, "", target);
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      }
    }
    syncDocumentTitle(page, docSlug, box, lab);
  } catch {}
};

