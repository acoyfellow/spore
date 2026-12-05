const SLASH = String.fromCharCode(47);
const URL_PREFIX_HTTP = `http:${SLASH}${SLASH}`;
const URL_PREFIX_HTTPS = `https:${SLASH}${SLASH}`;
const HANDLE_MAX = 32;
const HANDLE_PATTERN = /^[a-z0-9][a-z0-9-]{1,31}$/;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS profiles (
    handle TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    display_name TEXT,
    bio TEXT,
    website TEXT,
    cell_url TEXT,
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

const SPORE_EMAIL = "spore@customer0.dev";
const SPORE_ORIGIN = `${URL_PREFIX_HTTPS}spore.customer0.dev`;

export const SHOWCASE_PUBLIC_BOXES = [
  {
    name: "lab-memfs",
    ownerEmail: SPORE_EMAIL,
    ownerHandle: "spore",
    image: "dev",
    visibility: "public",
    description:
      "Plan 9 /mnt/mem semantic memory FS backed by Workers AI @cf/baai/bge-small-en-v1.5 inside a Durable Object",
    tags: ["vectorize", "ai", "plan9"],
  },
  {
    name: "lab-aigw",
    ownerEmail: SPORE_EMAIL,
    ownerHandle: "spore",
    image: "dev",
    visibility: "public",
    description: "Zero-container tcc -static ELF compiler + content-addressed KV artifact cache on Cloudflare DOs",
    tags: ["tcc", "kv", "aigw"],
  },
  {
    name: "lab-queues",
    ownerEmail: SPORE_EMAIL,
    ownerHandle: "spore",
    image: "dev",
    visibility: "public",
    description: "Durable Queue + Dead-Letter Queue with RAM snapshot restore & deterministic replay",
    tags: ["queues", "snapshots", "dlq"],
  },
  {
    name: "lab-mailfs",
    ownerEmail: SPORE_EMAIL,
    ownerHandle: "spore",
    image: "mcp",
    visibility: "public",
    description: "Email Routing projected into /workspace/mail with UNTRUSTED_MAIL kernel taint & kw_warden gate",
    tags: ["email", "warden", "plan9"],
  },
  {
    name: "lab-iceberg",
    ownerEmail: SPORE_EMAIL,
    ownerHandle: "spore",
    image: "data",
    visibility: "public",
    description: "BoxTracer v2 partitioned NDJSON Iceberg lake export + W3C PROV taint reachability",
    tags: ["iceberg", "r2", "traces"],
  },
];

export const DEFAULT_SPORE_PROFILE = Object.freeze({
  handle: "spore",
  email: SPORE_EMAIL,
  displayName: "Spore Core",
  bio: "Zero-container programmable Durable Objects · Linux 7.3 aarch64 · Pure Effect · Native Git Smart HTTP",
  website: SPORE_ORIGIN,
  cellUrl: SPORE_ORIGIN,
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

function normalizeBoxName(raw) {
  return String(raw ?? "").trim().toLowerCase().slice(0, 64);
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

function rowToProfile(row) {
  if (!row) {return null;}
  return {
    handle: String(row.handle),
    email: String(row.email),
    displayName: row.display_name ? String(row.display_name) : "",
    bio: row.bio ? String(row.bio) : "",
    website: row.website ? String(row.website) : "",
    cellUrl: row.cell_url ? String(row.cell_url) : "",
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
  const seen = new Set();
  const merged = [];
  for (const box of boxes) {
    const name = box && typeof box === "object" ? normalizeBoxName(box.name) : "";
    if (!name || seen.has(name)) {continue;}
    seen.add(name);
    merged.push(box);
  }
  for (const box of SHOWCASE_PUBLIC_BOXES) {
    if (seen.has(box.name)) {continue;}
    seen.add(box.name);
    merged.push(box);
  }
  return merged;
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
  }

  rows(query, ...bindings) {
    return [...this.sql.exec(query, ...bindings)];
  }

  getProfileByHandle(handle) {
    const clean = sanitizeHandle(handle);
    if (!clean) {return null;}
    const [row] = this.rows(
      "SELECT handle, email, display_name, bio, website, cell_url, updated_at FROM profiles WHERE handle = ?",
      clean
    );
    const profile = rowToProfile(row);
    if (profile) {return profile;}
    if (clean === DEFAULT_SPORE_PROFILE.handle) {return { ...DEFAULT_SPORE_PROFILE };}
    return null;
  }

  getProfileByEmail(email) {
    const clean = normalizeEmail(email);
    if (!clean) {return null;}
    const [row] = this.rows(
      "SELECT handle, email, display_name, bio, website, cell_url, updated_at FROM profiles WHERE email = ?",
      clean
    );
    return rowToProfile(row);
  }

  upsertProfile({ email, handle, displayName, bio, website, cellUrl } = {}) {
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail) {
      return { ok: false, status: 400, code: "INVALID_EMAIL", error: "A valid email address is required." };
    }
    const cleanHandle = sanitizeHandle(handle);
    if (!cleanHandle) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_HANDLE",
        error: "Handle must be 2-32 lowercase letters, digits, or hyphens and start with a letter or digit.",
      };
    }
    const holder = this.getProfileByHandle(cleanHandle);
    if (holder && holder.email !== cleanEmail) {
      return { ok: false, status: 409, code: "HANDLE_TAKEN", error: `@${cleanHandle} is already taken.` };
    }
    const updatedAt = String(this.now());
    const display = String(displayName ?? "").trim().slice(0, 64) || cleanHandle;
    const record = {
      handle: cleanHandle,
      email: cleanEmail,
      displayName: display,
      bio: String(bio ?? "").trim().slice(0, 280),
      website: cleanUrl(website),
      cellUrl: cleanUrl(cellUrl),
      updatedAt,
    };
    const existing = this.getProfileByEmail(cleanEmail);
    if (existing) {
      this.sql.exec(
        "UPDATE profiles SET handle = ?, display_name = ?, bio = ?, website = ?, cell_url = ?, updated_at = ? WHERE email = ?",
        record.handle,
        record.displayName,
        record.bio,
        record.website,
        record.cellUrl,
        updatedAt,
        cleanEmail
      );
    } else {
      this.sql.exec(
        "INSERT INTO profiles (handle, email, display_name, bio, website, cell_url, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        record.handle,
        record.email,
        record.displayName,
        record.bio,
        record.website,
        record.cellUrl,
        updatedAt
      );
    }
    return { ok: true, profile: this.getProfileByEmail(cleanEmail) };
  }

  toggleStar({ boxName, userEmail } = {}) {
    const box = normalizeBoxName(boxName);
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
    const box = normalizeBoxName(boxName);
    if (!box) {return { stars: 0, forks: 0 };}
    const [starRow] = this.rows("SELECT COUNT(*) AS n FROM stars WHERE box_name = ?", box);
    const [forkRow] = this.rows("SELECT COUNT(*) AS n FROM forks WHERE source_box = ?", box);
    return { stars: Number(starRow?.n ?? 0), forks: Number(forkRow?.n ?? 0) };
  }

  recordFork({ sourceBox, targetBox, actorHandle } = {}) {
    const source = normalizeBoxName(sourceBox);
    const target = normalizeBoxName(targetBox);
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
      const stars = starCounts.get(name) ?? 0;
      const forks = forkCounts.get(name) ?? 0;
      items.push({
        ...box,
        name,
        ownerEmail,
        ownerHandle,
        stars,
        forks,
        starredByViewer: viewerStars.has(name),
        gitCloneUrl: `${base}/git/${name}.git`,
        profileUrl: ownerHandle ? `/u/${ownerHandle}` : "",
      });
    }

    const sorted = sortFeedItems(items, sort);
    return { ok: true, items: sorted, total: sorted.length };
  }
}
