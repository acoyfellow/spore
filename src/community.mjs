import {socialKey} from "./spores/social-key.mjs";
import {RESERVED_OWNERS} from "../shared/canonical-route.mjs";
import canonicalDescriptions from "../shared/spore-descriptions.json" with { type: "json" };
import { normalizeBoxKey as normalizeBoxName } from "./core/primitives.mjs";

const SLASH = String.fromCharCode(47);
const URL_PREFIX_HTTP = `http:${SLASH}${SLASH}`;
const URL_PREFIX_HTTPS = `https:${SLASH}${SLASH}`;
const HANDLE_MAX = 32;
const HANDLE_PATTERN = /^[a-z0-9][a-z0-9-]{1,31}$/;
const MAX_PINNED = 6;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS profiles (
    handle TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    display_name TEXT,
    bio TEXT,
    website TEXT,
    cell_url TEXT,
    avatar_url TEXT,
    location TEXT,
    company TEXT,
    github TEXT,
    x_handle TEXT,
    pinned_json TEXT,
    created_at TEXT,
    updated_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS stars (
    box_name TEXT NOT NULL,
    user_email TEXT NOT NULL,
    created_at TEXT,
    PRIMARY KEY (box_name, user_email)
  )`,
  `CREATE TABLE IF NOT EXISTS forks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_box TEXT NOT NULL,
    target_box TEXT NOT NULL,
    actor_handle TEXT,
    created_at TEXT
  )`,
];

const PROFILE_EXTRA_COLUMNS = [
  "ALTER TABLE profiles ADD COLUMN location TEXT",
  "ALTER TABLE profiles ADD COLUMN company TEXT",
  "ALTER TABLE profiles ADD COLUMN github TEXT",
  "ALTER TABLE profiles ADD COLUMN x_handle TEXT",
  "ALTER TABLE profiles ADD COLUMN pinned_json TEXT",
  "ALTER TABLE profiles ADD COLUMN created_at TEXT",
  "ALTER TABLE profiles ADD COLUMN avatar_url TEXT",
];

const SPORE_EMAIL = "spore@customer0.dev";
const ACOYFELLOW_EMAIL = "acoyfellow@customer0.dev";
const SPORE_ORIGIN = `${URL_PREFIX_HTTPS}spore.customer0.dev`;

const LEGACY_SPORE_REPO_ALIASES = Object.freeze({
  aigw: "lab-aigw",
  cell: "lab-cell",
  detonate: "lab-detonate",
  engram: "lab-engram",
  grounding: "lab-grounding",
  "heist-os": "lab-heist-os",
  iceberg: "lab-iceberg",
  ifcverify: "lab-ifcverify",
  "kitchen-sink": "lab-kitchen-sink",
  llmfs: "lab-llmfs",
  mailfs: "lab-mailfs",
  memfs: "lab-memfs",
  nats: "lab-nats",
  queues: "lab-queues",
  savetree: "lab-savetree-root",
  "train-do": "lab-train-do",
  tui: "lab-tui-live",
  workflows: "lab-workflows",
});

export function resolveLegacySporeRedirect(url) {
  if (url.pathname === "/spore" || url.pathname === "/spore/") {
    return `${url.origin}/acoyfellow${url.search}`;
  }
  if (!url.pathname.startsWith("/spore/")) {return null;}
  const rest = url.pathname.slice("/spore/".length);
  const slashIdx = rest.indexOf("/");
  const rawSlug = decodeURIComponent(slashIdx === -1 ? rest : rest.slice(0, slashIdx)).replace(/\/+$/, "");
  if (!rawSlug) {return `${url.origin}/acoyfellow${url.search}`;}
  const suffix = slashIdx === -1 ? "" : rest.slice(slashIdx);
  const isGitSuffix = rawSlug.endsWith(".git");
  const cleanSlug = isGitSuffix ? rawSlug.slice(0, -4) : rawSlug;
  const mapped = Object.hasOwn(LEGACY_SPORE_REPO_ALIASES, cleanSlug)
    ? LEGACY_SPORE_REPO_ALIASES[cleanSlug]
    : cleanSlug;
  if (!mapped) {return null;}
  const targetRepo = `${encodeURIComponent(mapped)}${isGitSuffix ? ".git" : ""}`;
  return `${url.origin}/acoyfellow/${targetRepo}${suffix}${url.search}`;
}

export const OFFICIAL_SPORE_BOX_NAMES = new Set([
  "starter-vite",
  "lab-kitchen-sink",
  "lab-polyglot",
  "lab-engram",
  "lab-memfs",
]);

export const SHOWCASE_PUBLIC_BOXES = [
  {
    name: "spore",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description:
      "Spore — self-hosted zero-container edge OS, persistent Git host, and live computer runtime on Cloudflare Durable Objects.",
    tags: ["spore", "self-hosted", "git", "edge-os"],
  },
  {
    name: "blood",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description:
      "Blood systems language tools (bgrep, bfd, bdu, bjq, bawk) running natively on Linux 7.3 aarch64 inside a zero-container Durable Object.",
    tags: ["blood", "aarch64", "glibc", "bench"],
  },
  {
    name: "crucible",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description:
      "Spore Crucible — interactive showcase and live arXiv + Internet Archive hypothesis engine launching 4 real C99 paper-spores inside Linux 7.3 Durable Objects.",
    tags: ["crucible", "arxiv", "showcase", "linux"],
  },
  {
    name: "triad",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description:
      "Spore Triad — 3-node self-healing edge swarm (Owner, Doctor, Witness) with Bank A/B zero-reboot C99 hot-swap, forward+reverse verification, and Ed25519 receipts.",
    tags: ["swarm", "self-healing", "c99", "ed25519"],
  },
  {
    name: "sporenet",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "multiplayer",
    visibility: "public",
    description:
      "SporeNet — dual-plane UDP (WebRTC unreliable RTCDataChannel + DO binary datagrams & HTTP/3 burst) + TCP (Hibernatable WebSocket) multiplayer transport with Linux 7.3 Plan 9 /mnt/net.",
    tags: ["multiplayer", "udp", "webrtc", "plan9"],
  },
  {
    name: "ghost",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description:
      "Spore Crucible #1 (arXiv:2612.16915v1 NOAH): 64 MiB Linux 7.3 DO paging a 256 MiB /mnt/ai/pages backing store — Control LRU vs NOAH Ghost Admission.",
    tags: ["crucible", "arxiv", "c99", "pager"],
  },
  {
    name: "dam",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description:
      "Spore Crucible #2 (arXiv:2612.16987v1 DAM): radix-sorted extent coalescing over 256 MiB /mnt/ai/pages cutting random storage requests >= 4x.",
    tags: ["crucible", "arxiv", "c99", "gnn"],
  },
  {
    name: "pipe",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description:
      "Spore Crucible #3 (arXiv:2612.17260v1 PipeTempo): 4-stage local async accumulation cutting pipeline bubble stalls >= 1.5x at matched accuracy.",
    tags: ["crucible", "arxiv", "c99", "pipeline"],
  },
  {
    name: "amnesia",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description:
      "Spore Crucible #4 (arXiv:2612.17046v1 Dual Bases): 16-node self-stabilizing leader election recovering from total memory wipe with <= 0.5x interactions.",
    tags: ["crucible", "arxiv", "c99", "consensus"],
  },
  {
    name: "ram-xray-arena",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description:
      "Blind outside-the-guest neural RAM introspection over live Linux 7.3 Durable Object memory: <=8 KB Bitproof freeze, <=43 KB 100-seed Int8 scanner, Page-IFC, Shadow-Fork speculation & Immune Hot-Patch.",
    tags: ["ram-xray", "bitproof", "security", "linux"],
  },
  {
    name: "wasm-airgap-sandbox",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description:
      "Execute untrusted agent JavaScript inside no-JIT Wasm-QuickJS (unkernel.wasm) with zero V8 JIT exposure, zero workerd JSG wrappers, and active kw_warden + Page-IFC.",
    tags: ["security", "wasm-airgap", "quickjs", "isolation"],
  },
  {
    name: "zero-secret-broker",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description:
      "Secret-less execution Worker + pure-TS Ed25519 capability-scoped Secret Broker neutralizing cross-tenant native heap secret dumps with IFC taint cutoffs and output redaction.",
    tags: ["security", "zero-secret", "ed25519", "ifc"],
  },
  {
    name: "jsg-handle-lab",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description:
      "Interactive C99 (tcc) + RAM X-Ray model of JSG wrapper-handle confusion -> GC UAF -> allocator reuse -> arbitrary read, plus typed tag+generation hot-patch and formal BFS proof.",
    tags: ["security", "jsg", "ram-xray", "c99"],
  },
  {
    name: "nday-patch-radar",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description:
      "Continuous upstream V8/workerd/unkernel security commit classifier, patch-gap exposure calculator, shadow DO probe runner, and Ed25519-signed Patch-Gap Receipts.",
    tags: ["security", "nday-radar", "ed25519", "receipts"],
  },
  {
    name: "peach-claims-demo",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description:
      "Agent-native live preview protocol with Navigation State, Animation Settling Awareness, falsifiable UI Claims gating branch promotion, and 4 KB function-level Lazy SDK paging.",
    tags: ["preview-claims", "lazy-sdk", "agents", "mobile"],
  },
  {
    name: "starter-vite",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description:
      "Zero-container TypeScript + Vite 8 + Rolldown WASM starter built via env.VITE with live edge previews.",
    tags: ["vite", "typescript", "rolldown", "starter"],
  },
  {
    name: "lab-kitchen-sink",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description:
      "Full-stack nested Spore app (16 files across 7 folders): V8 env.LOADER REST + MCP server + HTML UI + C99/tcc native tool + Rail gate",
    tags: ["kitchen-sink", "v8-loader", "mcp", "tcc"],
  },
  {
    name: "lab-memfs",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description:
      "Plan 9 /mnt/mem semantic memory FS backed by Workers AI @cf/baai/bge-small-en-v1.5 inside a Durable Object",
    tags: ["vectorize", "ai", "plan9"],
  },
  {
    name: "lab-aigw",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description: "Zero-container tcc -static ELF compiler + content-addressed KV artifact cache on Cloudflare DOs",
    tags: ["tcc", "kv", "aigw"],
  },
  {
    name: "lab-queues",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description: "Durable Queue + Dead-Letter Queue with RAM snapshot restore & deterministic replay",
    tags: ["queues", "snapshots", "dlq"],
  },
  {
    name: "lab-mailfs",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "mcp",
    visibility: "public",
    description: "Email Routing projected into /workspace/mail with UNTRUSTED_MAIL kernel taint & kw_warden gate",
    tags: ["email", "warden", "plan9"],
  },
  {
    name: "lab-iceberg",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "data",
    visibility: "public",
    description: "BoxTracer v2 partitioned NDJSON Iceberg lake export + W3C PROV taint reachability",
    tags: ["iceberg", "r2", "traces"],
  },
  {
    name: "lab-engram",
    ownerEmail: ACOYFELLOW_EMAIL,
    ownerHandle: "acoyfellow",
    image: "dev",
    visibility: "public",
    description: "Query R2-streamed sparse n-gram embedding tables through a bounded 2-4 MiB hot-page LRU in /mnt/ai using a native C99 tcc client.",
    tags: ["engram", "ai", "r2", "tcc"],
  },
].map((box) => {
  const labId = box.name.startsWith("lab-") ? box.name.slice(4) : box.name;
  return canonicalDescriptions[labId] ? { ...box, description: canonicalDescriptions[labId] } : box;
});

export const DEFAULT_SPORE_PROFILE = Object.freeze({
  handle: "spore",
  email: SPORE_EMAIL,
  displayName: "Spore Core",
  bio: "Zero-container code home on Cloudflare Durable Objects · Native Git · Live Vite HMR · Signed branch checks",
  location: "Cloudflare Edge",
  company: "Spore",
  website: SPORE_ORIGIN,
  github: "acoyfellow/spore",
  xHandle: "",
  avatarUrl: "",
  cellUrl: SPORE_ORIGIN,
  pinned: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});

export const DEFAULT_ACOYFELLOW_PROFILE = Object.freeze({
  handle: "acoyfellow",
  email: ACOYFELLOW_EMAIL,
  displayName: "Jordan Coeyman",
  bio: "Experimental kernel, Plan 9, 3D, security, and zero-container Cloudflare Durable Object spores.",
  location: "Cloudflare Edge",
  company: "Cloudflare",
  website: SPORE_ORIGIN,
  github: "acoyfellow",
  xHandle: "acoyfellow",
  avatarUrl: "",
  cellUrl: SPORE_ORIGIN,
  pinned: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});

export function sanitizeHandle(raw) {
  const cleaned = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9-]+/g, "-")
    .replaceAll(/-+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, HANDLE_MAX)
    .replaceAll(/-+$/g, "");
  return HANDLE_PATTERN.test(cleaned) ? cleaned : null;
}

export function deriveDefaultHandle(email) {
  const value = String(email ?? "").trim().toLowerCase();
  if (!value) {return null;}
  const at = value.indexOf("@");
  const local = at === -1 ? value : value.slice(0, at);
  const fromLocal = sanitizeHandle(local);
  if (fromLocal) {return fromLocal;}
  return sanitizeHandle(value.replaceAll('@', "-"));
}

function normalizeEmail(raw) {
  const value = String(raw ?? "").trim().toLowerCase();
  if (!value || !value.includes("@")) {return "";}
  const at = value.indexOf("@");
  if (at === 0 || at === value.length - 1) {return "";}
  return value.slice(0, 254);
}

function trimTrailingSlashes(value) {
  let out = String(value ?? "");
  while (out.endsWith(SLASH)) {out = out.slice(0, -1);}
  return out;
}

function cleanUrl(raw) {
  const value = String(raw ?? "").trim();
  if (!value) {return "";}
  if (!value.startsWith(URL_PREFIX_HTTP) && !value.startsWith(URL_PREFIX_HTTPS)) {return "";}
  return value.slice(0, 512);
}

function cleanAvatarUrl(raw) {
  const value = String(raw ?? "").trim();
  if (!value) {return "";}
  if (/^\/api\/avatars\/[a-zA-Z0-9._-]{4,120}$/.test(value)) {return value;}
  return cleanUrl(value);
}

function cleanTextField(raw, maxLen) {
  return String(raw ?? "").trim().slice(0, maxLen);
}

function cleanSocialHandle(raw, hostPrefixes) {
  let value = String(raw ?? "").trim();
  if (!value) {return "";}
  for (const prefix of hostPrefixes) {
    if (value.toLowerCase().startsWith(prefix)) {
      value = value.slice(prefix.length);
    }
  }
  value = value.replace(/^@+/, "").replace(/^\/+|\/+$/g, "");
  return value.replaceAll(/[^a-zA-Z0-9._/-]/g, "").slice(0, 64);
}

function cleanPinnedList(raw) {
  const arr = Array.isArray(raw) ? raw : [];
  const out = [];
  const seen = new Set();
  for (const item of arr) {
    const clean = normalizeBoxName(item);
    if (!clean || seen.has(clean)) {continue;}
    seen.add(clean);
    out.push(clean);
    if (out.length >= MAX_PINNED) {break;}
  }
  return out;
}

function parsePinnedJson(raw) {
  if (Array.isArray(raw)) {return cleanPinnedList(raw);}
  try {
    return cleanPinnedList(JSON.parse(String(raw || "[]")));
  } catch {
    return [];
  }
}

export function stripProfileEmail(profile) {
  if (!profile || typeof profile !== "object") {return null;}
  const { email: _omitted, ...publicFields } = profile;
  return publicFields;
}

function rowToProfile(row) {
  if (!row) {return null;}
  return {
    handle: String(row.handle),
    email: String(row.email),
    displayName: row.display_name ? String(row.display_name) : "",
    bio: row.bio ? String(row.bio) : "",
    location: row.location ? String(row.location) : "",
    company: row.company ? String(row.company) : "",
    website: row.website ? String(row.website) : "",
    github: row.github ? String(row.github) : "",
    xHandle: row.x_handle ? String(row.x_handle) : "",
    cellUrl: row.cell_url ? String(row.cell_url) : "",
    avatarUrl: row.avatar_url ? String(row.avatar_url) : "",
    pinned: parsePinnedJson(row.pinned_json),
    createdAt: row.created_at ? String(row.created_at) : row.updated_at ? String(row.updated_at) : "",
    updatedAt: row.updated_at ? String(row.updated_at) : "",
  };
}

function boxTimestamp(box) {
  const raw = box.updatedAt || box.createdAt || "";
  const parsed = Date.parse(String(raw));
  return Number.isFinite(parsed) ? parsed : 0;
}

function compareText(a, b) {
  if (a === b) {return 0;}
  return a < b ? -1 : 1;
}

function boxTags(box) {
  const source = Array.isArray(box.labTags) ? box.labTags : Array.isArray(box.tags) ? box.tags : [];
  return source.map((tag) => String(tag ?? "")).filter(Boolean);
}

function shouldIncludeShowcase({ hasList, listLength, includeShowcase }) {
  if (includeShowcase === false) {return false;}
  if (includeShowcase === true) {return true;}
  return hasList && listLength === 0;
}

function mergeShowcaseBoxes(boxes) {
  const seen=new Set();
  return [...boxes,...SHOWCASE_PUBLIC_BOXES].filter(box=>{
    if (!box?.name) {return false;}
    const key=JSON.stringify([box.ownerHandle || box.ownerEmail,box.name]);
    if (seen.has(key)) {return false;}
    seen.add(key);
    return true;
  });
}

// Never truncate a scoped identity (long owner/repo pairs can share a prefix).
function socialStorageKey(value) {
  return String(value ?? '').trim().toLowerCase();
}

function sortFeedItems(items, sort) {
  const byName = (a, b) => compareText(a.name, b.name);
  if (sort === "newest") {
    return items.sort((a, b) => boxTimestamp(b) - boxTimestamp(a) || byName(a, b));
  }
  if (sort === "forked") {
    return items.sort((a, b) => b.forks - a.forks || b.stars - a.stars || byName(a, b));
  }
  return items.sort((a, b) => b.stars * 3 + b.forks * 2 - (a.stars * 3 + a.forks * 2) || b.stars - a.stars || b.forks - a.forks || byName(a, b));
}

export class CommunityStore {
  constructor(source, options = {}) {
    const sql = source && source.storage && source.storage.sql ? source.storage.sql : source;
    if (!sql || typeof sql.exec !== "function") {throw new TypeError("CommunityStore needs ctx.storage.sql");}
    this.sql = sql;
    this.now = options.now ?? (() => new Date().toISOString());
    for (const statement of SCHEMA) {this.sql.exec(statement);}
    for (const alter of PROFILE_EXTRA_COLUMNS) {
      try {
        this.sql.exec(alter);
      } catch {
      }
    }
  }

  rows(query, ...bindings) {
    return [...this.sql.exec(query, ...bindings)];
  }

  getProfileByHandle(handle) {
    const clean = sanitizeHandle(handle);
    if (!clean) {return null;}
    const [row] = this.rows(
      "SELECT handle, email, display_name, bio, location, company, website, github, x_handle, cell_url, avatar_url, pinned_json, created_at, updated_at FROM profiles WHERE handle = ?",
      clean
    );
    const profile = rowToProfile(row);
    if (profile) {return profile;}
    if (clean === DEFAULT_SPORE_PROFILE.handle) {return { ...DEFAULT_SPORE_PROFILE, avatarUrl: "", pinned: [] };}
    if (clean === DEFAULT_ACOYFELLOW_PROFILE.handle) {return { ...DEFAULT_ACOYFELLOW_PROFILE, avatarUrl: "", pinned: [] };}
    return null;
  }

  getProfileByEmail(email) {
    const clean = normalizeEmail(email);
    if (!clean) {return null;}
    const [row] = this.rows(
      "SELECT handle, email, display_name, bio, location, company, website, github, x_handle, cell_url, avatar_url, pinned_json, created_at, updated_at FROM profiles WHERE email = ?",
      clean
    );
    if (row) {return rowToProfile(row);}
    if (clean === "acoyfellow@customer0.dev") {return this.getProfileByHandle("acoyfellow");}
    return null;
  }

  ensureProfileForEmail({ email, displayName } = {}) {
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail) {
      return { ok: false, status: 400, code: "INVALID_EMAIL", error: "A valid email address is required." };
    }
    const existing = this.getProfileByEmail(cleanEmail);
    if (existing) {return { ok: true, profile: existing, created: false };}
    const base = deriveDefaultHandle(cleanEmail) || "user";
    let candidate = base;
    for (let suffix = 2; suffix < 100; suffix += 1) {
      const holder = this.getProfileByHandle(candidate);
      if (!holder && !RESERVED_OWNERS.has(candidate)) {break;}
      const trimmedBase = base.slice(0, Math.max(2, HANDLE_MAX - String(suffix).length - 1));
      candidate = sanitizeHandle(`${trimmedBase}-${suffix}`) || `user-${suffix}`;
    }
    const created = this.upsertProfile({
      email: cleanEmail,
      handle: candidate,
      displayName: cleanTextField(displayName, 64) || candidate,
    });
    if (!created.ok) {return created;}
    return { ok: true, profile: created.profile, created: true };
  }

  listStarredBoxNames(email) {
    const clean = normalizeEmail(email);
    if (!clean) {return [];}
    return this.rows(
      "SELECT box_name FROM stars WHERE user_email = ? ORDER BY created_at DESC, box_name ASC",
      clean
    ).map((row) => String(row.box_name));
  }

  upsertProfile({ email, handle, displayName, bio, location, company, website, github, xHandle, cellUrl, avatarUrl, pinned, partial = false } = {}) {
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail) {
      return { ok: false, status: 400, code: "INVALID_EMAIL", error: "A valid email address is required." };
    }
    const cleanHandle = sanitizeHandle(handle);
    if (!cleanHandle || RESERVED_OWNERS.has(cleanHandle)) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_HANDLE",
        error: "Choose a non-reserved handle with 2-32 lowercase letters, digits, or hyphens and start with a letter or digit.",
      };
    }
    const holder = this.getProfileByHandle(cleanHandle);
    if (holder && holder.email !== cleanEmail) {
      return { ok: false, status: 409, code: "HANDLE_TAKEN", error: `@${cleanHandle} is already taken.` };
    }
    const existing = this.getProfileByEmail(cleanEmail);
    const updatedAt = String(this.now());
    const createdAt = existing?.createdAt || updatedAt;
    const keep = partial && existing;
    const display =
      displayName !== undefined
        ? cleanTextField(displayName, 64) || cleanHandle
        : keep
          ? existing.displayName || cleanHandle
          : cleanHandle;
    const record = {
      handle: cleanHandle,
      email: cleanEmail,
      displayName: display,
      bio: bio !== undefined ? cleanTextField(bio, 280) : keep ? existing.bio || "" : "",
      location: location !== undefined ? cleanTextField(location, 80) : keep ? existing.location || "" : "",
      company: company !== undefined ? cleanTextField(company, 80) : keep ? existing.company || "" : "",
      website: website !== undefined ? cleanUrl(website) : keep ? existing.website || "" : "",
      github:
        github !== undefined
          ? cleanSocialHandle(github, [
              `${URL_PREFIX_HTTPS}github.com/`,
              `${URL_PREFIX_HTTP}github.com/`,
              "github.com/",
            ])
          : keep
            ? existing.github || ""
            : "",
      xHandle:
        xHandle !== undefined
          ? cleanSocialHandle(xHandle, [
              `${URL_PREFIX_HTTPS}x.com/`,
              `${URL_PREFIX_HTTP}x.com/`,
              `${URL_PREFIX_HTTPS}twitter.com/`,
              `${URL_PREFIX_HTTP}twitter.com/`,
              "x.com/",
              "twitter.com/",
            ])
          : keep
            ? existing.xHandle || ""
            : "",
      cellUrl: cellUrl !== undefined ? cleanUrl(cellUrl) : keep ? existing.cellUrl || "" : "",
      avatarUrl: avatarUrl !== undefined ? cleanAvatarUrl(avatarUrl) : existing?.avatarUrl || "",
      pinnedJson: JSON.stringify(
        pinned !== undefined ? cleanPinnedList(pinned) : existing?.pinned || []
      ),
      createdAt,
      updatedAt,
    };
    if (existing) {
      this.sql.exec(
        "UPDATE profiles SET handle = ?, display_name = ?, bio = ?, location = ?, company = ?, website = ?, github = ?, x_handle = ?, cell_url = ?, avatar_url = ?, pinned_json = ?, updated_at = ? WHERE email = ?",
        record.handle,
        record.displayName,
        record.bio,
        record.location,
        record.company,
        record.website,
        record.github,
        record.xHandle,
        record.cellUrl,
        record.avatarUrl,
        record.pinnedJson,
        updatedAt,
        cleanEmail
      );
    } else {
      this.sql.exec(
        "INSERT INTO profiles (handle, email, display_name, bio, location, company, website, github, x_handle, cell_url, avatar_url, pinned_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        record.handle,
        record.email,
        record.displayName,
        record.bio,
        record.location,
        record.company,
        record.website,
        record.github,
        record.xHandle,
        record.cellUrl,
        record.avatarUrl,
        record.pinnedJson,
        createdAt,
        updatedAt
      );
    }
    return { ok: true, profile: this.getProfileByEmail(cleanEmail) };
  }

  toggleStar({ boxName, userEmail } = {}) {
    const box = socialStorageKey(boxName);
    if (!box) {
      return { ok: false, status: 400, code: "INVALID_BOX", error: "A box name is required." };
    }
    const email = normalizeEmail(userEmail);
    if (!email) {
      return { ok: false, status: 401, code: "AUTH_REQUIRED", error: "Sign in to star a box." };
    }
    const [existing] = this.rows("SELECT box_name FROM stars WHERE box_name = ? AND user_email = ?", box, email);
    let starred = false;
    if (existing) {
      this.sql.exec("DELETE FROM stars WHERE box_name = ? AND user_email = ?", box, email);
    } else {
      this.sql.exec("INSERT INTO stars (box_name, user_email, created_at) VALUES (?, ?, ?)", box, email, String(this.now()));
      starred = true;
    }
    const [countRow] = this.rows("SELECT COUNT(*) AS n FROM stars WHERE box_name = ?", box);
    return { ok: true, starred, starCount: Number(countRow?.n ?? 0) };
  }

  getBoxSocialStats(boxName) {
    const box = socialStorageKey(boxName);
    if (!box) {return { stars: 0, forks: 0 };}
    const [starRow] = this.rows("SELECT COUNT(*) AS n FROM stars WHERE box_name = ?", box);
    const [forkRow] = this.rows("SELECT COUNT(*) AS n FROM forks WHERE source_box = ?", box);
    return { stars: Number(starRow?.n ?? 0), forks: Number(forkRow?.n ?? 0) };
  }

  getForkSource(targetBox) {
    const box = socialStorageKey(targetBox);
    if (!box) {return null;}
    const [row] = this.rows(
      "SELECT source_box, actor_handle, created_at FROM forks WHERE target_box = ? ORDER BY id DESC LIMIT 1",
      box
    );
    if (!row?.source_box) {return null;}
    return {
      sourceBox: String(row.source_box),
      actorHandle: String(row.actor_handle || ""),
      createdAt: String(row.created_at || ""),
    };
  }

  recordFork({ sourceBox, targetBox, actorHandle } = {}) {
    const source = socialStorageKey(sourceBox);
    const target = socialStorageKey(targetBox);
    if (!source || !target) {
      return { ok: false, status: 400, code: "INVALID_BOX", error: "Source and target box names are required." };
    }
    const createdAt = String(this.now());
    const handle = sanitizeHandle(actorHandle) ?? "";
    this.sql.exec(
      "INSERT INTO forks (source_box, target_box, actor_handle, created_at) VALUES (?, ?, ?, ?)",
      source,
      target,
      handle,
      createdAt
    );
    const { forks } = this.getBoxSocialStats(source);
    return { ok: true, fork: { sourceBox: source, targetBox: target, actorHandle: handle, createdAt }, forkCount: forks };
  }

  buildFeed({ publicBoxes, includeShowcase, query = "", sort = "trending", viewerEmail = "", origin = "" } = {}) {
    const provided = Array.isArray(publicBoxes) ? publicBoxes : [];
    const showcase = shouldIncludeShowcase({
      hasList: Array.isArray(publicBoxes),
      listLength: provided.length,
      includeShowcase,
    });
    const boxes = showcase ? mergeShowcaseBoxes(provided) : provided;
    const viewer = normalizeEmail(viewerEmail);
    const base = trimTrailingSlashes(origin);

    const starCounts = new Map();
    for (const row of this.rows("SELECT box_name, COUNT(*) AS n FROM stars GROUP BY box_name")) {
      starCounts.set(String(row.box_name), Number(row.n));
    }
    const forkCounts = new Map();
    for (const row of this.rows("SELECT source_box, COUNT(*) AS n FROM forks GROUP BY source_box")) {
      forkCounts.set(String(row.source_box), Number(row.n));
    }
    const viewerStars = new Set();
    if (viewer) {
      for (const row of this.rows("SELECT box_name FROM stars WHERE user_email = ?", viewer)) {
        viewerStars.add(String(row.box_name));
      }
    }
    const handlesByEmail = new Map();
    for (const row of this.rows("SELECT handle, email FROM profiles")) {
      handlesByEmail.set(String(row.email), String(row.handle));
    }

    const needle = String(query ?? "").trim().toLowerCase();
    const items = [];
    for (const box of boxes) {
      if (!box || typeof box !== "object") {continue;}
      const name = normalizeBoxName(box.name);
      if (!name) {continue;}
      const ownerEmail = normalizeEmail(box.ownerEmail);
      const ownerHandle = handlesByEmail.get(ownerEmail) ?? (box.ownerHandle ? String(box.ownerHandle) : "");
      const image = String(box.image ?? "");
      const tags = boxTags(box);
      if (needle) {
        const haystack = [name, ownerHandle, image, ...tags].join(" ").toLowerCase();
        if (!haystack.includes(needle)) {continue;}
      }
      const key=box.doName || ownerHandle ? socialKey({...box,ownerHandle,name}) : null;
      const stars = starCounts.get(key) ?? 0;
      const forks = forkCounts.get(key) ?? 0;
      items.push({
        ...box,
        name,
        ownerEmail,
        ownerHandle,
        stars,
        forks,
        starredByViewer: viewerStars.has(key),
        gitCloneUrl: ownerHandle ? `${base}/${encodeURIComponent(ownerHandle)}/${encodeURIComponent(name)}.git` : "",
        profileUrl: ownerHandle ? `/${encodeURIComponent(ownerHandle)}` : "",
      });
    }

    const sorted = sortFeedItems(items, sort);
    return { ok: true, items: sorted, total: sorted.length };
  }
}
