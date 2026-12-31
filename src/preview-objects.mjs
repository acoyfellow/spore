export const PREVIEW_OBJECTS_ENV = "__SPORE_PREVIEW_OBJECTS";
export const PREVIEW_TICKET_HEADER = "x-spore-preview-ticket";
const TICKET_MS = 10_000;
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const isIdentifier = (value) => typeof value === "string" && IDENTIFIER.test(value);
const LIMITS = Object.freeze({ bindings: 64, objects: 128, keyLength: 1024, idleMs: 24 * 60 * 60 * 1000 });

export function readObjectBindings(config) {
  const declared = config?.durable_objects?.bindings;
  if (!Array.isArray(declared)) {return [];}
  return declared
    .filter((item) => item && !item.script_name && isIdentifier(item.name) && isIdentifier(item.class_name))
    .slice(0, LIMITS.bindings)
    .map((item) => ({ binding: item.name, className: item.class_name }));
}

export function previewObjectHostName(scope, visitor = "") {
  const cleanVisitor = String(visitor || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
  return cleanVisitor ? `__preview_objects__:${scope}:${cleanVisitor}` : `__preview_objects__:${scope}`;
}

export function createPreviewObjectHost({ ctx, loadWorker, now = Date.now, limits = LIMITS }) {
  const { sql } = ctx.storage;
  sql.exec("CREATE TABLE IF NOT EXISTS preview_objects (name TEXT PRIMARY KEY, used_at INTEGER NOT NULL)");
  const running = new Map();
  const tickets = new Map();

  const remove = (name) => {
    running.delete(name);
    ctx.facets.delete(name);
    sql.exec("DELETE FROM preview_objects WHERE name = ?", name);
  };

  const host = {
    secretValues(names) {
      sql.exec("CREATE TABLE IF NOT EXISTS preview_secrets (name TEXT PRIMARY KEY, value TEXT NOT NULL)");
      return Object.fromEntries(names.map((name) => {
        sql.exec("INSERT INTO preview_secrets (name, value) VALUES (?, ?) ON CONFLICT(name) DO NOTHING", name, `${crypto.randomUUID()}${crypto.randomUUID()}`);
        return [name, sql.exec("SELECT value FROM preview_secrets WHERE name = ?", name).toArray()[0].value];
      }));
    },

    issueTicket(object) {
      const at = now();
      for (const [id, { expires }] of tickets) {if (expires <= at) {tickets.delete(id);}}
      const ticket = crypto.randomUUID();
      tickets.set(ticket, { object, expires: at + TICKET_MS });
      return ticket;
    },

    redeem(request) {
      const ticket = request.headers.get(PREVIEW_TICKET_HEADER);
      const issued = tickets.get(ticket);
      tickets.delete(ticket);
      if (!issued || issued.expires <= now()) {return new Response("Invalid preview ticket", { status: 403 });}
      const headers = new Headers(request.headers);
      headers.delete(PREVIEW_TICKET_HEADER);
      return host.get(issued.object).fetch(new Request(request, { headers }));
    },

    get({ target, className, key }) {
      if (!isIdentifier(className) || typeof key !== "string" || !key || key.length > limits.keyLength) {
        throw new TypeError("Invalid preview Durable Object name");
      }
      const name = `${className}:${key}`;
      const at = now();
      sql.exec("INSERT INTO preview_objects (name, used_at) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET used_at = excluded.used_at", name, at);
      const stale = sql.exec(
        "SELECT name FROM preview_objects WHERE name != ? AND (used_at < ? OR name NOT IN (SELECT name FROM preview_objects ORDER BY used_at DESC, name = ? DESC LIMIT ?))",
        name, at - limits.idleMs, name, limits.objects,
      ).toArray();
      for (const row of stale) {remove(row.name);}
      if (running.has(name) && running.get(name) !== target.isolateId) {
        ctx.facets.abort(name, new Error("The preview code changed"));
      }
      running.set(name, target.isolateId);
      return ctx.facets.get(name, async () => ({ class: loadWorker(target).getDurableObjectClass(className), id: key }));
    },
  };
  return host;
}
