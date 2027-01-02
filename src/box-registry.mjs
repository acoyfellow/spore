import {socialKey} from "./spores/social-key.mjs";
import {findProfileRepo} from "./spores/route-owner.mjs";
import {repoPath} from "../shared/canonical-route.mjs";
import {watchTopic} from "./spores/route-owner.mjs";
import { ownerScopeHash } from "./auth.mjs";
import { CellRegistryStore } from "./cell/deployer.mjs";
import { isValidCellUrl } from "./cell/proxy.mjs";
import { CommunityStore, OFFICIAL_SPORE_BOX_NAMES, SHOWCASE_PUBLIC_BOXES } from "./community.mjs";
import { CrewPassportStore } from "./crew-passports.mjs";
import { sanitizeRegistryBoxName } from "./core/primitives.mjs";
import { PushSubscriptionStore, dispatchRepoPush } from "./push-notifications.mjs";

export { sanitizeRegistryBoxName };

export const VALID_VISIBILITIES = new Set(["private", "public"]);
export const VALID_IMAGES = new Set(["blank", "dev", "data", "mcp", "multiplayer"]);
export const ANON_OWNER_EMAIL = "anon@spore.local";
export const ANON_OWNER_SUB = "anon";
export const ANON_BOX_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const DEFAULT_MAX_ANON_BOXES = 64;
const RESERVED_ANON_PREFIXES = ["u-", "admin", "system", "registry", "internal", "__"];

const STATIC_BUILTIN_PUBLIC_BOXES = [
  "default",
  "demo",
  "public-demo",
  "muse-test",
  "polyglot",
  "starter-vite",
  "lab-aigw",
  "lab-apk",
  "lab-browser",
  "lab-cffs",
  "lab-circuit",
  "lab-dual-verify",
  "lab-engram",
  "lab-grove",
  "lab-iceberg",
  "lab-kernel3d",
  "lab-kitchen-sink",
  "lab-libcf-coproc",
  "lab-mailfs",
  "lab-mariovm",
  "lab-memfs",
  "lab-mp",
  "lab-policy-circuit",
  "lab-polyglot",
  "lab-qjs-snap",
  "lab-queues",
  "lab-skin",
  "lab-splat",
  "lab-timetravel",
  "lab-traces",
  "lab-tui",
  "lab-universes",
  "lab-v8-sidecar",
  "lab-world3d",
  "lab-xnu",
];

export const BUILTIN_PUBLIC_BOX_ALLOWLIST = new Set([
  ...STATIC_BUILTIN_PUBLIC_BOXES,
  ...SHOWCASE_PUBLIC_BOXES.map((item) => String(item.name || "").trim().toLowerCase()).filter(Boolean),
]);

export function isBuiltinPublicBox(raw) {
  const clean = String(raw || "").trim().toLowerCase();
  if (!clean) {return true;}
  return BUILTIN_PUBLIC_BOX_ALLOWLIST.has(clean);
}

export function isValidAnonymousBoxName(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{1,47}$/.test(s)) {return false;}
  if (s.includes("..")) {return false;}
  if (RESERVED_ANON_PREFIXES.some((prefix) => s.startsWith(prefix))) {return false;}
  return true;
}

export const REGISTRY_SOCIAL_ROUTES = Object.freeze(["/cell", "/profile", "/star", "/fork-event", "/feed"]);

const SOCIAL_ROUTE_SET = new Set(REGISTRY_SOCIAL_ROUTES);

function normalizeEmailList(list) {
  if (!Array.isArray(list)) {return [];}
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const e = String(item || "").trim().toLowerCase();
    if (!e || !e.includes("@") || seen.has(e)) {continue;}
    seen.add(e);
    out.push(e);
  }
  return out;
}

function parseJsonArray(raw) {
  if (Array.isArray(raw)) {return raw;}
  try {
    const parsed = JSON.parse(String(raw || "[]"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function normalizeBoxDescription(raw) {
  return String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 280);
}

function normalizeProveReceipt(value) {
  if (value === null || value === "") {return null;}
  let parsed = value;
  if (typeof parsed === "string") {
    const trimmed = parsed.trim();
    if (!trimmed) {return null;}
    try {parsed = JSON.parse(trimmed);} catch {return null;}
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {return null;}
  const encoded = JSON.stringify(parsed);
  if (encoded.length > 16384) {return null;}
  return parsed;
}

function rowToRecord(row) {
  if (!row) {return null;}
  return {
    id: String(row.id),
    name: String(row.name),
    doName: String(row.do_name),
    ownerSub: String(row.owner_sub),
    ownerEmail: String(row.owner_email),
    image: VALID_IMAGES.has(row.image) ? String(row.image) : "blank",
    visibility: VALID_VISIBILITIES.has(row.visibility) ? String(row.visibility) : "private",
    isLab: Boolean(Number(row.is_lab || 0)),
    labTags: parseJsonArray(row.lab_tags),
    sharedWith: parseJsonArray(row.shared_with),
    artifactsRepoId: row.artifacts_repo_id ? String(row.artifacts_repo_id) : "",
    description: normalizeBoxDescription(row.description),
    proveReceipt: normalizeProveReceipt(row.prove_receipt),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function isBoxOwner(record, identity) {
  if (!record || !identity?.authenticated || !identity?.user) {return false;}
  const u = identity.user;
  if (u.sub && record.ownerSub && u.sub === record.ownerSub) {return true;}
  if (u.email && record.ownerEmail && u.email.toLowerCase() === record.ownerEmail.toLowerCase()) {return true;}
  return false;
}

export function isInvitedViewer(record, identity) {
  if (!record || !identity?.authenticated || !identity?.user?.email) {return false;}
  const email = identity.user.email.toLowerCase();
  return Array.isArray(record.sharedWith) && record.sharedWith.includes(email);
}

export function canReadBox(record, identity) {
  if (!record) {return { allow: false, status: 404, code: "BOX_NOT_FOUND", role: "none" };}
  if (isBoxOwner(record, identity)) {return { allow: true, status: 200, code: "OK", role: "owner" };}
  if (identity?.authenticated && (identity?.user?.isAdmin || identity?.user?.delegatorIsAdmin)) {return { allow: true, status: 200, code: "OK", role: "admin" };}
  if (isInvitedViewer(record, identity)) {return { allow: true, status: 200, code: "OK", role: "invited" };}
  if (record.visibility === "public") {return { allow: true, status: 200, code: "OK", role: "public" };}
  if (!identity?.authenticated) {
    return {
      allow: false,
      status: 401,
      code: "AUTH_REQUIRED",
      role: "anonymous",
      error: "This box is private. Sign in with Cloudflare to access it.",
    };
  }
  return {
    allow: false,
    status: 403,
    code: "FORBIDDEN_PRIVATE_BOX",
    role: "forbidden",
    error: "You do not have access to this private box.",
  };
}

export function canManageBox(record, identity) {
  if (!record) {return { allow: false, status: 404, code: "BOX_NOT_FOUND" };}
  if (!identity?.authenticated || !identity?.user) {
    return { allow: false, status: 401, code: "AUTH_REQUIRED", error: "Sign in to manage boxes." };
  }
  if (isBoxOwner(record, identity) || identity.user.isAdmin || identity.user.delegatorIsAdmin) {
    return { allow: true, status: 200, code: "OK" };
  }
  return { allow: false, status: 403, code: "FORBIDDEN_NOT_OWNER", error: "Only the box owner can change settings." };
}

export function canCreateLabListing(identity) {
  if (!identity?.authenticated || !identity?.user) {
    return { allow: false, status: 401, code: "AUTH_REQUIRED", error: "Sign in required." };
  }
  if (identity.user.isAdmin) {return { allow: true, status: 200, code: "OK" };}
  return {
    allow: false,
    status: 403,
    code: "ADMIN_REQUIRED_FOR_LAB",
    error: "Only admins can create or publish lab listings.",
  };
}

export function isCowBranchRecord(record) {
  if (!record) {return false;}
  const tags = Array.isArray(record.labTags) ? record.labTags : [];
  if (tags.includes("cow:branch")) {return true;}
  return /^.+--(pr|issue|branch)-.+/.test(String(record.name || ""));
}

export function getParentBoxNameFromRecord(record) {
  if (!record) {return "";}
  const tags = Array.isArray(record.labTags) ? record.labTags : [];
  const explicit = tags.find((t) => String(t).startsWith("parent:"));
  if (explicit) {return String(explicit).slice("parent:".length);}
  const m = String(record.name || "").match(/^(.+?)--(pr|issue|branch)-/);
  return m ? m[1] : "";
}

function attachBranchCounts(records, { includeBranches = false } = {}) {
  const counts = new Map();
  for (const r of records) {
    if (isCowBranchRecord(r)) {
      const parent = getParentBoxNameFromRecord(r);
      if (parent) {const key=JSON.stringify([r.ownerEmail,parent]);counts.set(key,(counts.get(key)||0)+1);}
    }
  }
  const visible = includeBranches ? records : records.filter((r) => !isCowBranchRecord(r));
  return visible.map((r) => ({
    ...r,
    branchCount: counts.get(JSON.stringify([r.ownerEmail,r.name])) || 0,
  }));
}

export function serializeBoxForCaller(record, identity) {
  const readCheck = canReadBox(record, identity);
  const manageCheck = canManageBox(record, identity);
  return {
    id: record.id,
    name: record.name,
    doName: record.doName,
    image: record.image,
    visibility: record.visibility,
    isLab: record.isLab,
    labTags: record.labTags,
    description: normalizeBoxDescription(record.description),
    proveReceipt: normalizeProveReceipt(record.proveReceipt),
    branchCount: Number(record.branchCount || 0),
    sharedWith: manageCheck.allow ? record.sharedWith : [],
    ownerEmail: manageCheck.allow ? record.ownerEmail : undefined,
    accessRole: readCheck.role,
    canManage: manageCheck.allow,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export class BoxRegistryStore {
  constructor(sql = null) {
    this.sql = sql;
    this.mem = new Map();
    if (this.sql) {
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS box_registry (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          do_name TEXT NOT NULL UNIQUE,
          owner_sub TEXT NOT NULL,
          owner_email TEXT NOT NULL,
          image TEXT NOT NULL DEFAULT 'blank',
          visibility TEXT NOT NULL DEFAULT 'private',
          is_lab INTEGER NOT NULL DEFAULT 0,
          lab_tags TEXT NOT NULL DEFAULT '[]',
          shared_with TEXT NOT NULL DEFAULT '[]',
          artifacts_repo_id TEXT,
          description TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_box_registry_owner_email ON box_registry(owner_email);
        CREATE INDEX IF NOT EXISTS idx_box_registry_name ON box_registry(name);
      `);
      try {
        this.sql.exec("ALTER TABLE box_registry ADD COLUMN artifacts_repo_id TEXT");
      } catch {}
      try {
        this.sql.exec("ALTER TABLE box_registry ADD COLUMN description TEXT NOT NULL DEFAULT ''");
      } catch {
      }
      try {
        this.sql.exec("ALTER TABLE box_registry ADD COLUMN prove_receipt TEXT NOT NULL DEFAULT ''");
      } catch {}
    }
  }

  getById(id) {
    if (!id) {return null;}
    if (!this.sql) {return this.mem.get(id) || null;}
    const rows = this.sql.exec("SELECT * FROM box_registry WHERE id = ? LIMIT 1", id).toArray();
    return rowToRecord(rows[0] || null);
  }

  getByDoName(doName) {
    if (!doName) {return null;}
    if (!this.sql) {
      for (const r of this.mem.values()) {
        if (r.doName === doName) {return r;}
      }
      return null;
    }
    const rows = this.sql.exec("SELECT * FROM box_registry WHERE do_name = ? LIMIT 1", doName).toArray();
    return rowToRecord(rows[0] || null);
  }

  findForOwnerAndName(ownerEmail, name) {
    const cleanEmail = String(ownerEmail || "").trim().toLowerCase();
    const cleanName = sanitizeRegistryBoxName(name);
    if (!cleanEmail || !cleanName) {return null;}
    if (!this.sql) {
      for (const r of this.mem.values()) {
        if (r.ownerEmail === cleanEmail && r.name === cleanName) {return r;}
      }
      return null;
    }
    const rows = this.sql
      .exec("SELECT * FROM box_registry WHERE owner_email = ? AND name = ? LIMIT 1", cleanEmail, cleanName)
      .toArray();
    return rowToRecord(rows[0] || null);
  }

  findPublicOrByIdOrName(nameOrId) {
    const raw = String(nameOrId || "").trim();
    if (!raw) {return null;}
    const byId = this.getById(raw);
    if (byId) {return byId;}
    const byDo = this.getByDoName(raw);
    if (byDo) {return byDo;}
    const clean = sanitizeRegistryBoxName(raw);
    if (!clean) {return null;}
    if (!this.sql) {
      let fallback = null;
      for (const r of this.mem.values()) {
        if (r.name === clean) {
          if (r.visibility === "public") {return r;}
          if (!fallback) {fallback = r;}
        }
      }
      return fallback;
    }
    const pub = this.sql
      .exec("SELECT * FROM box_registry WHERE name = ? AND visibility = 'public' ORDER BY updated_at DESC LIMIT 1", clean)
      .toArray();
    if (pub[0]) {return rowToRecord(pub[0]);}
    const any = this.sql
      .exec("SELECT * FROM box_registry WHERE name = ? ORDER BY updated_at DESC LIMIT 1", clean)
      .toArray();
    return rowToRecord(any[0] || null);
  }

  visibleBranches(parent,identity) {
    if (!parent || !canReadBox(parent,identity).allow) {return [];}
    const rows = this.sql
      ? this.sql.exec("SELECT * FROM box_registry WHERE owner_email = ? ORDER BY updated_at DESC",parent.ownerEmail).toArray().map(rowToRecord)
      : [...this.mem.values()].filter(r=>r.ownerEmail === parent.ownerEmail);
    return rows.filter(row=>row.name !== parent.name && canReadBox(row,identity).allow &&
      row.labTags?.includes('cow:branch') && row.labTags.includes(`parent:${parent.name}`) &&
      row.labTags.filter(tag=>tag.startsWith('parent:')).length===1);
  }

  listForUser(identity, { includeBranches = false } = {}) {
    if (!identity?.authenticated || !identity?.user) {return [];}
    const email = identity.user.email.toLowerCase();
    const sub = identity.user.sub;
    const all = this.sql
      ? this.sql.exec("SELECT * FROM box_registry ORDER BY updated_at DESC").toArray().map(rowToRecord)
      : Array.from(this.mem.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const owned = all.filter(
      (r) => r.ownerEmail === email || r.ownerSub === sub || (Array.isArray(r.sharedWith) && r.sharedWith.includes(email))
    );
    return attachBranchCounts(owned, { includeBranches });
  }

  listPublicBoxes() {
    const all = this.sql
      ? this.sql
          .exec("SELECT * FROM box_registry WHERE visibility = 'public' AND owner_email != ? ORDER BY updated_at DESC", ANON_OWNER_EMAIL)
          .toArray()
          .map(rowToRecord)
      : Array.from(this.mem.values()).filter((r) => r.visibility === "public" && r.ownerEmail !== ANON_OWNER_EMAIL);
    return attachBranchCounts(all, { includeBranches: false });
  }

  listPublicLabs() {
    const all = this.sql
      ? this.sql
          .exec("SELECT * FROM box_registry WHERE visibility = 'public' AND is_lab = 1 ORDER BY updated_at DESC")
          .toArray()
          .map(rowToRecord)
      : Array.from(this.mem.values()).filter((r) => r.visibility === "public" && r.isLab);
    return all;
  }

  listAllBoxes() {
    return this.sql
      ? this.sql.exec("SELECT * FROM box_registry ORDER BY updated_at DESC").toArray().map(rowToRecord)
      : Array.from(this.mem.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  listBoxesByOwnerEmail(email) {
    const clean = String(email || "").trim().toLowerCase();
    if (!clean) {return [];}
    return this.sql
      ? this.sql
          .exec("SELECT * FROM box_registry WHERE lower(owner_email) = ? ORDER BY updated_at DESC", clean)
          .toArray()
          .map(rowToRecord)
      : Array.from(this.mem.values())
          .filter((r) => String(r.ownerEmail || "").toLowerCase() === clean)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async createBox({ name, image = "blank", visibility = "private", isLab = false, labTags = [], sharedWith = [], description = "", identity }) {
    if (!identity?.authenticated || !identity?.user) {
      return { ok: false, status: 401, code: "AUTH_REQUIRED", error: "Sign in with Cloudflare to create a box." };
    }
    if (isLab) {
      const labGate = canCreateLabListing(identity);
      if (!labGate.allow) {return { ok: false, ...labGate };}
    }
    const cleanName = sanitizeRegistryBoxName(name);
    if (!cleanName) {
      return { ok: false, status: 400, code: "INVALID_NAME", error: "Box name must use letters, digits, hyphens, or dots." };
    }
    const cleanVis = VALID_VISIBILITIES.has(visibility) ? visibility : "private";
    const cleanImage = VALID_IMAGES.has(image) ? image : "blank";
    const ownerEmail = identity.user.email.toLowerCase();
    const ownerSub = identity.user.sub;
    const existing = this.findForOwnerAndName(ownerEmail, cleanName);
    if (existing) {
      return { ok: true, status: 200, existed: true, record: existing };
    }

    const prefix = await ownerScopeHash(ownerEmail);
    return this.insertNew({prefix,ownerEmail,ownerSub,cleanName,cleanVis,cleanImage,isLab,labTags,sharedWith,description});
  }

  insertNew({prefix,ownerEmail,ownerSub,cleanName,cleanVis='private',cleanImage='blank',isLab=false,labTags=[],sharedWith=[],description=''}) {
    const doName = `${prefix}--${cleanName}`;
    const id = doName;
    const now = new Date().toISOString();
    const cleanTags = Array.isArray(labTags) ? labTags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8) : [];
    const cleanShared = normalizeEmailList(sharedWith);
    const cleanDescription = normalizeBoxDescription(description);

    const record = {
      id,
      name: cleanName,
      doName,
      ownerSub,
      ownerEmail,
      image: cleanImage,
      visibility: cleanVis,
      isLab: Boolean(isLab),
      labTags: cleanTags,
      sharedWith: cleanShared,
      artifactsRepoId: crypto.randomUUID(),
      description: cleanDescription,
      createdAt: now,
      updatedAt: now,
    };

    if (this.sql) {
      this.sql.exec(
        `INSERT INTO box_registry (id, name, do_name, owner_sub, owner_email, image, visibility, is_lab, lab_tags, shared_with, artifacts_repo_id, description, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        record.id,
        record.name,
        record.doName,
        record.ownerSub,
        record.ownerEmail,
        record.image,
        record.visibility,
        record.isLab ? 1 : 0,
        JSON.stringify(record.labTags),
        JSON.stringify(record.sharedWith),
        record.artifactsRepoId,
        record.description,
        record.createdAt,
        record.updatedAt
      );
    } else {
      this.mem.set(record.id, record);
    }
    return { ok: true, status: 201, existed: false, record };
  }

  updateBox(record, patch, identity) {
    const gate = canManageBox(record, identity);
    if (!gate.allow) {return { ok: false, ...gate };}

    if (patch.isLab !== undefined && Boolean(patch.isLab) !== record.isLab) {
      const labGate = canCreateLabListing(identity);
      if (!labGate.allow) {return { ok: false, ...labGate };}
    }

    const nextVisibility =
      patch.visibility !== undefined
        ? VALID_VISIBILITIES.has(patch.visibility)
          ? patch.visibility
          : record.visibility
        : record.visibility;
    const nextIsLab = patch.isLab !== undefined ? Boolean(patch.isLab) : record.isLab;
    const nextTags =
      patch.labTags !== undefined
        ? Array.isArray(patch.labTags)
          ? patch.labTags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8)
          : record.labTags
        : record.labTags;
    const nextShared = patch.sharedWith !== undefined ? normalizeEmailList(patch.sharedWith) : record.sharedWith;
    const nextDescription =
      patch.description !== undefined
        ? normalizeBoxDescription(patch.description)
        : normalizeBoxDescription(record.description);
    const nextProveReceipt =
      patch.proveReceipt !== undefined
        ? normalizeProveReceipt(patch.proveReceipt)
        : normalizeProveReceipt(record.proveReceipt);
    const updatedAt = new Date().toISOString();

    const updated = {
      ...record,
      visibility: nextVisibility,
      isLab: nextIsLab,
      labTags: nextTags,
      sharedWith: nextShared,
      description: nextDescription,
      proveReceipt: nextProveReceipt,
      updatedAt,
    };

    if (this.sql) {
      this.sql.exec(
        `UPDATE box_registry SET visibility = ?, is_lab = ?, lab_tags = ?, shared_with = ?, description = ?, prove_receipt = ?, updated_at = ? WHERE id = ?`,
        updated.visibility,
        updated.isLab ? 1 : 0,
        JSON.stringify(updated.labTags),
        JSON.stringify(updated.sharedWith),
        updated.description,
        updated.proveReceipt ? JSON.stringify(updated.proveReceipt) : "",
        updated.updatedAt,
        updated.id
      );
    } else {
      this.mem.set(updated.id, updated);
    }
    return { ok: true, status: 200, record: updated };
  }

  deleteBox(record, identity) {
    const gate = canManageBox(record, identity);
    if (!gate.allow) {return { ok: false, ...gate };}
    if (this.sql) {
      this.sql.exec("DELETE FROM box_registry WHERE id = ?", record.id);
    } else {
      this.mem.delete(record.id);
    }
    return { ok: true, status: 200, deletedId: record.id, doName: record.doName };
  }

  listAnonymousBoxes() {
    return this.sql
      ? this.sql
          .exec("SELECT * FROM box_registry WHERE owner_email = ? ORDER BY updated_at ASC", ANON_OWNER_EMAIL)
          .toArray()
          .map(rowToRecord)
      : Array.from(this.mem.values())
          .filter((r) => r.ownerEmail === ANON_OWNER_EMAIL)
          .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  }

  pruneExpiredAnonymousBoxes(nowMs = Date.now(), ttlMs = ANON_BOX_TTL_MS) {
    const anonBoxes = this.listAnonymousBoxes();
    const pruned = [];
    for (const rec of anonBoxes) {
      const updatedMs = Date.parse(rec.updatedAt || rec.createdAt || "") || 0;
      if (nowMs - updatedMs >= ttlMs) {
        if (this.sql) {
          this.sql.exec("DELETE FROM box_registry WHERE id = ?", rec.id);
        } else {
          this.mem.delete(rec.id);
        }
        pruned.push(rec.doName);
      }
    }
    return { pruned };
  }

  ensureAnonymousBox({ name, maxAnonBoxes = DEFAULT_MAX_ANON_BOXES, nowMs = Date.now(), ttlMs = ANON_BOX_TTL_MS } = {}) {
    const { pruned } = this.pruneExpiredAnonymousBoxes(nowMs, ttlMs);
    const cleanName = String(name || "").trim().toLowerCase();
    if (!isValidAnonymousBoxName(cleanName)) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_ANONYMOUS_BOX_NAME",
        error: "Anonymous box names must be 2-48 lowercase letters, digits, dots, underscores, or hyphens and cannot use reserved prefixes.",
        pruned,
      };
    }
    const existing = this.findPublicOrByIdOrName(cleanName);
    if (existing) {
      if (existing.ownerEmail !== ANON_OWNER_EMAIL) {
        return {
          ok: false,
          status: 409,
          code: "BOX_NAME_RESERVED",
          error: "This box name is owned by a registered workspace.",
          pruned,
        };
      }
      const nowIso = new Date(nowMs).toISOString();
      const expiresIso = new Date(nowMs + ttlMs).toISOString();
      const updated = {
        ...existing,
        labTags: ["anonymous", "ttl:7d", `expires:${expiresIso}`],
        updatedAt: nowIso,
      };
      if (this.sql) {
        this.sql.exec(
          "UPDATE box_registry SET lab_tags = ?, updated_at = ? WHERE id = ?",
          JSON.stringify(updated.labTags),
          updated.updatedAt,
          updated.id
        );
      } else {
        this.mem.set(updated.id, updated);
      }
      return { ok: true, status: 200, existed: true, record: updated, pruned };
    }
    const cap = Math.max(1, Number(maxAnonBoxes) || DEFAULT_MAX_ANON_BOXES);
    const active = this.listAnonymousBoxes();
    if (active.length >= cap) {
      return {
        ok: false,
        status: 429,
        code: "ANONYMOUS_BOX_CAP_REACHED",
        error: `Anonymous box limit (${cap}) reached. Sign in with Cloudflare to create private boxes.`,
        pruned,
      };
    }
    const nowIso = new Date(nowMs).toISOString();
    const expiresIso = new Date(nowMs + ttlMs).toISOString();
    const record = {
      id: cleanName,
      name: cleanName,
      doName: cleanName,
      ownerSub: ANON_OWNER_SUB,
      ownerEmail: ANON_OWNER_EMAIL,
      image: "blank",
      visibility: "public",
      isLab: false,
      labTags: ["anonymous", "ttl:7d", `expires:${expiresIso}`],
      sharedWith: [],
      artifactsRepoId: crypto.randomUUID(),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    if (this.sql) {
      this.sql.exec(
        `INSERT INTO box_registry (id, name, do_name, owner_sub, owner_email, image, visibility, is_lab, lab_tags, shared_with, artifacts_repo_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        record.id,
        record.name,
        record.doName,
        record.ownerSub,
        record.ownerEmail,
        record.image,
        record.visibility,
        0,
        JSON.stringify(record.labTags),
        "[]",
        record.artifactsRepoId,
        record.createdAt,
        record.updatedAt
      );
    } else {
      this.mem.set(record.id, record);
    }
    return { ok: true, status: 201, existed: false, record, pruned };
  }
}

export function matchRegistrySocialRoute(pathname) {
  const path = String(pathname || "");
  if (path.startsWith("/_registry/")) {
    const route = path.slice("/_registry".length);
    return SOCIAL_ROUTE_SET.has(route) ? route : null;
  }
  return SOCIAL_ROUTE_SET.has(path) ? path : null;
}

function registryJson(payload, status = 200) {
  return Response.json(payload, { status, headers: { "cache-control": "no-store" } });
}

async function readRegistryJson(request) {
  try {
    const body = await request.json();
    return body && typeof body === "object" ? body : {};
  } catch {
    return {};
  }
}

function normalizeRegistryEmail(raw) {
  const email = String(raw || "").trim().toLowerCase();
  if (!email || !email.includes("@")) {return "";}
  return email;
}

export function serializePublicBox(record) {
  if (!record) {return null;}
  return {
    id: record.id,
    name: record.name,
    doName: record.doName,
    image: record.image,
    visibility: record.visibility,
    isLab: record.isLab,
    labTags: record.labTags,
    description: normalizeBoxDescription(record.description),
    branchCount: Number(record.branchCount || 0),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function handleCellRoute({ request, url, cellRegistry }) {
  const method = String(request.method || "GET").toUpperCase();
  if (method === "GET") {
    const email = normalizeRegistryEmail(url.searchParams.get("email"));
    const cell = email ? cellRegistry.getCell(email) : null;
    return registryJson({ ok: true, found: Boolean(cell), cell });
  }
  if (method === "POST") {
    return readRegistryJson(request).then((body) => {
      const email = normalizeRegistryEmail(body.email);
      if (!email) {
        return registryJson({ ok: false, code: "INVALID_EMAIL", error: "A valid email is required." }, 400);
      }
      const cellUrl = String(body.cellUrl || "").trim();
      if (!isValidCellUrl(cellUrl)) {
        return registryJson(
          { ok: false, code: "INVALID_CELL_URL", error: "cellUrl must be a public https origin." },
          400
        );
      }
      const cell = cellRegistry.saveCell(email, {
        accountId: body.accountId,
        workerName: body.workerName,
        cellUrl,
        bindings: body.bindings,
      });
      return registryJson({ ok: true, cell }, 201);
    });
  }
  if (method === "DELETE") {
    return readRegistryJson(request).then((body) => {
      const email = normalizeRegistryEmail(url.searchParams.get("email") || body.email);
      if (!email) {
        return registryJson({ ok: false, code: "INVALID_EMAIL", error: "A valid email is required." }, 400);
      }
      cellRegistry.deleteCell(email);
      return registryJson({ ok: true, deleted: true, email });
    });
  }
  return registryJson({ ok: false, error: "Method not allowed" }, 405);
}

function handleProfileRoute({ request, url, boxRegistry, cellRegistry, communityStore }) {
  const method = String(request.method || "GET").toUpperCase();
  if (method === "GET") {
    const handle = url.searchParams.get("handle") || "";
    const email = url.searchParams.get("email") || "";
    const rawProfile = handle
      ? communityStore.getProfileByHandle(handle)
      : email
        ? communityStore.getProfileByEmail(email)
        : null;
    if (!rawProfile) {
      return registryJson({ ok: true, found: false, profile: null, boxes: [], starredBoxes: [] });
    }
    const cellRecord = cellRegistry && rawProfile.email ? cellRegistry.getCell(rawProfile.email) : null;
    const profile = {
      ...rawProfile,
      cellUrl: rawProfile.cellUrl || cellRecord?.cellUrl || "",
    };
    const includeBoxes = url.searchParams.get("includeBoxes") === "1";
    if (!includeBoxes || !boxRegistry) {
      return registryJson({ ok: true, found: true, profile });
    }
    const includePrivate = url.searchParams.get("includePrivate") === "1";
    const viewer = url.searchParams.get("viewer") || "";
    const origin = url.searchParams.get("origin") || "";
    const includeBranches = url.searchParams.get("includeBranches") === "1";
    const extraEmails = String(url.searchParams.get("extraEmails") || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const ownerEmails = [profile.email, ...extraEmails].filter(Boolean);
    const seenBoxNames = new Set();
    const mergedOwned = [];
    for (const ownerEmail of ownerEmails) {
      for (const rec of boxRegistry.listBoxesByOwnerEmail(ownerEmail)) {
        const key = String(rec.name || "").toLowerCase();
        if (!key || seenBoxNames.has(key)) {continue;}
        seenBoxNames.add(key);
        mergedOwned.push(rec);
      }
    }
    const rawOwned = mergedOwned.filter((r) => includePrivate || r.visibility === "public");
    const ownedRecords = attachBranchCounts(rawOwned, { includeBranches })
      .map((r) => ({
        ...serializePublicBox(r),
        visibility: r.visibility,
        ownerHandle: profile.handle,
      }));
    const ownedWithShowcase =
      profile.handle === "spore"
        ? [
            ...ownedRecords,
            ...SHOWCASE_PUBLIC_BOXES.filter(
              (s) => OFFICIAL_SPORE_BOX_NAMES.has(s.name) && !ownedRecords.some((r) => r.name === s.name)
            ),
          ]
        : profile.handle === "acoyfellow"
          ? [
              ...ownedRecords,
              ...SHOWCASE_PUBLIC_BOXES.filter(
                (s) => !OFFICIAL_SPORE_BOX_NAMES.has(s.name) && !ownedRecords.some((r) => r.name === s.name)
              ).map((s) => ({ ...s, ownerHandle: "acoyfellow" })),
            ]
          : ownedRecords;
    const ownedFeed = communityStore.buildFeed({
      publicBoxes: ownedWithShowcase,
      includeShowcase: false,
      sort: "newest",
      viewerEmail: viewer,
      origin,
    });
    const starredNames = new Set(communityStore.listStarredBoxNames(profile.email));
    let starredBoxes = [];
    if (starredNames.size > 0) {
      const accessible=boxRegistry.listPublicBoxes();
      if (viewer && viewer===profile.email) {
        const mine=boxRegistry.listForUser({authenticated:true,user:{email:viewer}});
        accessible.push(...mine.filter(r=>r.visibility==='private' && (r.ownerEmail===viewer || r.sharedWith?.includes(viewer))));
      }
      const publicRecords = accessible.map((r) => ({
        ...serializePublicBox(r),
        visibility: r.visibility,
        ownerHandle: communityStore.getProfileByEmail(r.ownerEmail)?.handle || "",
      }));
      const pool = [
        ...publicRecords,
        ...SHOWCASE_PUBLIC_BOXES.filter((s) => !publicRecords.some((r) => r.name === s.name && r.ownerHandle===s.ownerHandle)),
      ].filter((b) => b.ownerHandle && starredNames.has(socialKey(b)));
      const starredFeed = communityStore.buildFeed({
        publicBoxes: pool,
        includeShowcase: false,
        sort: "trending",
        viewerEmail: viewer,
        origin,
      });
      starredBoxes = starredFeed.items || [];
    }
    return registryJson({
      ok: true,
      found: true,
      profile,
      boxes: ownedFeed.items || [],
      starredBoxes,
    });
  }
  if (method === "PUT" || method === "POST") {
    return readRegistryJson(request).then((body) => {
      if (body.ensure === true) {
        const ensured = communityStore.ensureProfileForEmail({
          email: body.email,
          displayName: body.displayName,
        });
        if (!ensured.ok) {return registryJson(ensured, ensured.status || 400);}
        return registryJson({ ok: true, profile: ensured.profile, created: ensured.created });
      }
      const result = communityStore.upsertProfile({
        email: body.email,
        handle: body.handle,
        displayName: body.displayName,
        bio: body.bio,
        location: body.location,
        company: body.company,
        website: body.website,
        github: body.github,
        xHandle: body.xHandle,
        cellUrl: body.cellUrl,
        avatarUrl: body.avatarUrl,
        pinned: body.pinned,
        partial: Boolean(body.partial),
      });
      if (!result.ok) {return registryJson(result, result.status || 400);}
      return registryJson({ ok: true, profile: result.profile });
    });
  }
  return registryJson({ ok: false, error: "Method not allowed" }, 405);
}

function handleStarRoute({ request, communityStore, boxRegistry }) {
  if (String(request.method || "GET").toUpperCase() !== "POST") {
    return registryJson({ ok: false, error: "Method not allowed" }, 405);
  }
  return readRegistryJson(request).then((body) => {
    const identity=body.identity;
    if (!identity?.authenticated || !identity.user?.email) {return registryJson({ok:false},401);}
    const profile=communityStore.getProfileByHandle(body.owner);
    const record=profile?.handle===body.owner ? findProfileRepo(boxRegistry,profile,body.boxName) : null;
    const box=record || SHOWCASE_PUBLIC_BOXES.find(b=>b.ownerHandle===body.owner && b.name===body.boxName);
    if (!box || box.name!==body.boxName || (record && !canReadBox(record,identity).allow)) {return registryJson({ok:false},404);}
    const result = communityStore.toggleStar({boxName:socialKey(box),userEmail:identity.user.email});
    if (result.ok) {result.viewerProfile=communityStore.getProfileByEmail(identity.user.email)?.handle || null;}
    return registryJson(result, result.ok ? 200 : result.status || 400);
  });
}

function handleForkEventRoute({ request, communityStore }) {
  if (String(request.method || "GET").toUpperCase() !== "POST") {
    return registryJson({ ok: false, error: "Method not allowed" }, 405);
  }
  return readRegistryJson(request).then((body) => {
    const result = communityStore.recordFork({
      sourceBox: body.sourceBox,
      targetBox: body.targetBox,
      actorHandle: body.actorHandle,
    });
    return registryJson(result, result.ok ? 200 : result.status || 400);
  });
}

function handleFeedRoute({ url, boxRegistry, communityStore }) {
  const publicBoxes = boxRegistry.listPublicBoxes().map((record) => ({
    ...serializePublicBox(record),
    ownerHandle: communityStore.getProfileByEmail(record.ownerEmail)?.handle || "",
  }));
  const feed = communityStore.buildFeed({
    publicBoxes,
    query: url.searchParams.get("q") || "",
    sort: url.searchParams.get("sort") || "trending",
    viewerEmail: url.searchParams.get("viewer") || "",
    origin: url.searchParams.get("origin") || "",
  });
  return registryJson(feed);
}

export async function handleRegistrySocialRoute({ route, request, url, boxRegistry, cellRegistry, communityStore }) {
  if (route === "/cell") {return handleCellRoute({ request, url, cellRegistry });}
  if (route === "/profile") {return handleProfileRoute({ request, url, boxRegistry, cellRegistry, communityStore });}
  if (route === "/star") {return handleStarRoute({ request, communityStore, boxRegistry });}
  if (route === "/fork-event") {return handleForkEventRoute({ request, communityStore });}
  if (route === "/feed") {
    if (String(request.method || "GET").toUpperCase() !== "GET") {
      return registryJson({ ok: false, error: "Method not allowed" }, 405);
    }
    return handleFeedRoute({ url, boxRegistry, communityStore });
  }
  return registryJson({ ok: false, error: "Unknown registry route" }, 404);
}

export class RegistryServices {
  constructor(ctx) {
    this.ctx = ctx;
    this.boxes = null;
    this.cells = null;
    this.community = null;
    this.crew = null;
    this.push = null;
  }

  get sql() {
    return this.ctx?.storage?.sql || null;
  }

  get boxRegistry() {
    if (!this.boxes) {this.boxes = new BoxRegistryStore(this.sql);}
    return this.boxes;
  }

  get cellRegistry() {
    if (!this.cells) {this.cells = new CellRegistryStore(this.sql);}
    return this.cells;
  }

  get communityStore() {
    if (!this.community) {this.community = new CommunityStore(this.sql);}
    return this.community;
  }

  get crewPassports() {
    if (!this.crew) {this.crew = new CrewPassportStore(this.sql);}
    return this.crew;
  }

  get pushSubscriptions() {
    if (!this.push) {this.push = new PushSubscriptionStore(this.sql);}
    return this.push;
  }
}

export async function handleRegistryCrewAndPushRoute({ pathname, request, url, services, env = {} }) {
  const crew = services.crewPassports;
  const push = services.pushSubscriptions;
  const method = String(request.method || "GET").toUpperCase();

  if (pathname === "/_registry/crew/authenticate" && method === "POST") {
    const body = await readRegistryJson(request);
    const auth = await crew.authenticateBearerToken(body.token, body.nowMs || Date.now());
    return registryJson(auth, auth.status || (auth.ok ? 200 : 401));
  }
  if (pathname === "/_registry/crew/authorize" && method === "POST") {
    const body = await readRegistryJson(request);
    const agent = body.agentId ? crew.getAgentById(body.agentId) : body.agent || null;
    const check = crew.authorizeAction(agent, {
      box: body.box,
      action: body.action,
      path: body.path || "",
      paths: Array.isArray(body.paths) ? body.paths : [],
      nowMs: body.nowMs || Date.now(),
    });
    return registryJson({ ok: check.allow, ...check }, check.status || (check.allow ? 200 : 403));
  }
  if (pathname === "/_registry/crew/enroll" && method === "POST") {
    const body = await readRegistryJson(request);
    const res = await crew.enrollAgent(body);
    return registryJson(res, res.status || (res.ok ? 201 : 400));
  }
  if (pathname === "/_registry/crew/agents" && method === "GET") {
    const ownerEmail = url.searchParams.get("ownerEmail") || "";
    const includeRevoked = url.searchParams.get("includeRevoked") !== "0";
    return registryJson({ ok: true, agents: crew.listAgents({ ownerEmail, includeRevoked }) });
  }
  if (pathname === "/_registry/crew/revoke" && method === "POST") {
    const body = await readRegistryJson(request);
    const res = crew.revokeAgent(body);
    return registryJson(res, res.status || (res.ok ? 200 : 404));
  }
  if (pathname === "/_registry/crew/grant" && method === "POST") {
    const body = await readRegistryJson(request);
    const res = crew.issueBoxGrant(body);
    return registryJson(res, res.status || (res.ok ? 201 : 400));
  }
  if (pathname === "/_registry/crew/verdict" && method === "POST") {
    const body = await readRegistryJson(request);
    const agent = body.agentId ? crew.getAgentById(body.agentId) : body.agent || null;
    const res = await crew.recordVerdict({ ...body, agent });
    return registryJson(res, res.status || (res.ok ? 201 : 400));
  }
  if (pathname === "/_registry/crew/verdicts" && method === "GET") {
    const box = url.searchParams.get("box") || "";
    const fullSha = url.searchParams.get("sha") || "";
    const verdicts = crew.listVerdicts({ box, fullSha });
    const mergeGate = box && fullSha ? crew.evaluateMergeGate({ box, fullSha }) : null;
    return registryJson({ ok: true, box, fullSha, verdicts, mergeGate });
  }
  if (pathname === "/_registry/crew/merge-gate" && method === "POST") {
    const body = await readRegistryJson(request);
    const gate = crew.evaluateMergeGate({
      box: body.box,
      fullSha: body.fullSha,
      ownerIdentity: body.ownerIdentity || null,
    });
    return registryJson({ ok: gate.allowMerge, gate }, gate.allowMerge ? 200 : 412);
  }
  if (pathname === "/_registry/crew/audit" && method === "POST") {
    const body = await readRegistryJson(request);
    const agent = body.agentId ? crew.getAgentById(body.agentId) : body.agent || null;
    const entry = crew.appendAudit({ ...body, agent });
    return registryJson({ ok: Boolean(entry), entry }, entry ? 201 : 400);
  }
  if (pathname === "/_registry/crew/audit" && method === "GET") {
    const box = url.searchParams.get("box") || "";
    const agentId = url.searchParams.get("agentId") || "";
    const limit = Number(url.searchParams.get("limit") || 50);
    return registryJson({ ok: true, entries: crew.listAudit({ box, agentId, limit }) });
  }

  if (pathname === "/_registry/push/vapid-key" && method === "GET") {
    const vapid = await push.ensureVapidKeys(env);
    return registryJson({ ok: true, publicKey: vapid.publicKey });
  }
  if (pathname === "/_registry/push/subscribe" && method === "POST") {
    const body = await readRegistryJson(request);
    const res = push.subscribe(body);
    return registryJson(res, res.status || (res.ok ? 201 : 400));
  }
  if (pathname === "/_registry/push/unsubscribe" && method === "POST") {
    const body = await readRegistryJson(request);
    const res = push.unsubscribe(body);
    return registryJson(res, res.status || (res.ok ? 200 : 400));
  }
  if (pathname === "/_registry/push/subscriptions" && method === "GET") {
    const box = url.searchParams.get("box") || "";
    const ownerEmail = url.searchParams.get("ownerEmail") || "";
    if (!box || !ownerEmail) {return registryJson({ok:false},400);}
    const subscriptions=push.listSubscriptions({box,ownerEmail}).map(({endpoint,events})=>({endpoint,events}));
    return registryJson({ok:true,subscribed:subscriptions.length>0,subscriptions});
  }
  if (pathname === "/_registry/push/dispatch" && method === "POST") {
    const body = await readRegistryJson(request);
    const record=body.doName ? services.boxRegistry.getByDoName(body.doName)
      : services.boxRegistry.findForOwnerAndName(body.repositoryEmail,body.box);
    const box=watchTopic(record);
    const owner=box && services.communityStore.getProfileByEmail(record.ownerEmail)?.handle;
    if (!owner) {return registryJson({ok:false,sent:0},404);}
    const res = await dispatchRepoPush({
      store: push,env,box,
      recipientAllowed:email=>canReadBox(record,{authenticated:true,user:{email}}).allow,
      eventType: body.eventType,
      title: body.title,
      body: body.body,
      url: repoPath(owner,record.name),
      tag: body.tag,
    });
    return registryJson(res, 200);
  }
  return null;
}
