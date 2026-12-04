import { ownerScopeHash } from "./auth.mjs";

export const VALID_VISIBILITIES = new Set(["private", "public"]);
export const VALID_IMAGES = new Set(["blank", "dev", "data", "mcp"]);

export function sanitizeRegistryBoxName(raw) {
  const cleaned = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return cleaned || "";
}

function normalizeEmailList(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const e = String(item || "").trim().toLowerCase();
    if (!e || !e.includes("@") || seen.has(e)) continue;
    seen.add(e);
    out.push(e);
  }
  return out;
}

function parseJsonArray(raw) {
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(String(raw || "[]"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function rowToRecord(row) {
  if (!row) return null;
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
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function isBoxOwner(record, identity) {
  if (!record || !identity?.authenticated || !identity?.user) return false;
  const u = identity.user;
  if (u.sub && record.ownerSub && u.sub === record.ownerSub) return true;
  if (u.email && record.ownerEmail && u.email.toLowerCase() === record.ownerEmail.toLowerCase()) return true;
  return false;
}

export function isInvitedViewer(record, identity) {
  if (!record || !identity?.authenticated || !identity?.user?.email) return false;
  const email = identity.user.email.toLowerCase();
  return Array.isArray(record.sharedWith) && record.sharedWith.includes(email);
}

export function canReadBox(record, identity) {
  if (!record) return { allow: false, status: 404, code: "BOX_NOT_FOUND", role: "none" };
  if (isBoxOwner(record, identity)) return { allow: true, status: 200, code: "OK", role: "owner" };
  if (identity?.authenticated && identity?.user?.isAdmin) return { allow: true, status: 200, code: "OK", role: "admin" };
  if (isInvitedViewer(record, identity)) return { allow: true, status: 200, code: "OK", role: "invited" };
  if (record.visibility === "public") return { allow: true, status: 200, code: "OK", role: "public" };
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
  if (!record) return { allow: false, status: 404, code: "BOX_NOT_FOUND" };
  if (!identity?.authenticated || !identity?.user) {
    return { allow: false, status: 401, code: "AUTH_REQUIRED", error: "Sign in to manage boxes." };
  }
  if (isBoxOwner(record, identity) || identity.user.isAdmin) {
    return { allow: true, status: 200, code: "OK" };
  }
  return { allow: false, status: 403, code: "FORBIDDEN_NOT_OWNER", error: "Only the box owner can change settings." };
}

export function canCreateLabListing(identity) {
  if (!identity?.authenticated || !identity?.user) {
    return { allow: false, status: 401, code: "AUTH_REQUIRED", error: "Sign in required." };
  }
  if (identity.user.isAdmin) return { allow: true, status: 200, code: "OK" };
  return {
    allow: false,
    status: 403,
    code: "ADMIN_REQUIRED_FOR_LAB",
    error: "Only admins can create or publish lab listings.",
  };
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
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_box_registry_owner_email ON box_registry(owner_email);
        CREATE INDEX IF NOT EXISTS idx_box_registry_name ON box_registry(name);
      `);
    }
  }

  getById(id) {
    if (!id) return null;
    if (!this.sql) return this.mem.get(id) || null;
    const rows = this.sql.exec("SELECT * FROM box_registry WHERE id = ? LIMIT 1", id).toArray();
    return rowToRecord(rows[0] || null);
  }

  getByDoName(doName) {
    if (!doName) return null;
    if (!this.sql) {
      for (const r of this.mem.values()) {
        if (r.doName === doName) return r;
      }
      return null;
    }
    const rows = this.sql.exec("SELECT * FROM box_registry WHERE do_name = ? LIMIT 1", doName).toArray();
    return rowToRecord(rows[0] || null);
  }

  findForOwnerAndName(ownerEmail, name) {
    const cleanEmail = String(ownerEmail || "").trim().toLowerCase();
    const cleanName = sanitizeRegistryBoxName(name);
    if (!cleanEmail || !cleanName) return null;
    if (!this.sql) {
      for (const r of this.mem.values()) {
        if (r.ownerEmail === cleanEmail && r.name === cleanName) return r;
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
    if (!raw) return null;
    const byId = this.getById(raw);
    if (byId) return byId;
    const byDo = this.getByDoName(raw);
    if (byDo) return byDo;
    const clean = sanitizeRegistryBoxName(raw);
    if (!clean) return null;
    if (!this.sql) {
      let fallback = null;
      for (const r of this.mem.values()) {
        if (r.name === clean) {
          if (r.visibility === "public") return r;
          if (!fallback) fallback = r;
        }
      }
      return fallback;
    }
    const pub = this.sql
      .exec("SELECT * FROM box_registry WHERE name = ? AND visibility = 'public' ORDER BY updated_at DESC LIMIT 1", clean)
      .toArray();
    if (pub[0]) return rowToRecord(pub[0]);
    const any = this.sql
      .exec("SELECT * FROM box_registry WHERE name = ? ORDER BY updated_at DESC LIMIT 1", clean)
      .toArray();
    return rowToRecord(any[0] || null);
  }

  listForUser(identity) {
    if (!identity?.authenticated || !identity?.user) return [];
    const email = identity.user.email.toLowerCase();
    const sub = identity.user.sub;
    const all = this.sql
      ? this.sql.exec("SELECT * FROM box_registry ORDER BY updated_at DESC").toArray().map(rowToRecord)
      : Array.from(this.mem.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return all.filter(
      (r) => r.ownerEmail === email || r.ownerSub === sub || (Array.isArray(r.sharedWith) && r.sharedWith.includes(email))
    );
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

  async createBox({ name, image = "blank", visibility = "private", isLab = false, labTags = [], sharedWith = [], identity }) {
    if (!identity?.authenticated || !identity?.user) {
      return { ok: false, status: 401, code: "AUTH_REQUIRED", error: "Sign in with Cloudflare to create a box." };
    }
    if (isLab) {
      const labGate = canCreateLabListing(identity);
      if (!labGate.allow) return { ok: false, ...labGate };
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
    const doName = `${prefix}--${cleanName}`;
    const id = doName;
    const now = new Date().toISOString();
    const cleanTags = Array.isArray(labTags) ? labTags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8) : [];
    const cleanShared = normalizeEmailList(sharedWith);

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
      createdAt: now,
      updatedAt: now,
    };

    if (this.sql) {
      this.sql.exec(
        `INSERT INTO box_registry (id, name, do_name, owner_sub, owner_email, image, visibility, is_lab, lab_tags, shared_with, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    if (!gate.allow) return { ok: false, ...gate };

    if (patch.isLab !== undefined && Boolean(patch.isLab) !== record.isLab) {
      const labGate = canCreateLabListing(identity);
      if (!labGate.allow) return { ok: false, ...labGate };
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
    const updatedAt = new Date().toISOString();

    const updated = {
      ...record,
      visibility: nextVisibility,
      isLab: nextIsLab,
      labTags: nextTags,
      sharedWith: nextShared,
      updatedAt,
    };

    if (this.sql) {
      this.sql.exec(
        `UPDATE box_registry SET visibility = ?, is_lab = ?, lab_tags = ?, shared_with = ?, updated_at = ? WHERE id = ?`,
        updated.visibility,
        updated.isLab ? 1 : 0,
        JSON.stringify(updated.labTags),
        JSON.stringify(updated.sharedWith),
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
    if (!gate.allow) return { ok: false, ...gate };
    if (this.sql) {
      this.sql.exec("DELETE FROM box_registry WHERE id = ?", record.id);
    } else {
      this.mem.delete(record.id);
    }
    return { ok: true, status: 200, deletedId: record.id, doName: record.doName };
  }
}
