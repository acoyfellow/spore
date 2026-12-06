import { DatabaseSync } from "node:sqlite";

export function createSeededDoSqlite() {
  const db = new DatabaseSync(":memory:");
  const writes = [];
  const sql = {
    exec(query, ...params) {
      const normalized = String(query).trim();
      if (/^(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(normalized)) {
        writes.push({ query: normalized, params });
      }
      if (params.length === 0 && normalized.includes(";")) {
        db.exec(normalized);
        return { toArray: () => [], one: () => null };
      }
      const stmt = db.prepare(normalized);
      if (/^(SELECT|PRAGMA)\b/i.test(normalized)) {
        const rows = stmt.all(...params);
        return {
          toArray: () => rows,
          one: () => rows[0] ?? null,
          [Symbol.iterator]: () => rows[Symbol.iterator](),
        };
      }
      stmt.run(...params);
      return { toArray: () => [], one: () => null };
    },
  };
  return { db, sql, writes };
}
