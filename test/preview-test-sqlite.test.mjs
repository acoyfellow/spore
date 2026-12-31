import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import { runPreviewTestFile } from "../src/preview-tests.mjs";
import { SQLITE_SOURCE, SQLITE_WRAPPERS_SOURCE, sqliteWrapperModules, TEST_SQLITE_PATHS } from "../src/preview-test-sqlite.mjs";

const folder = mkdtempSync(path.join(os.tmpdir(), "spore-sqlite-"));
after(() => rmSync(folder, { recursive: true, force: true }));
const asset = (name) => readFileSync(new URL(`../src/preview-sqlite/${name}`, import.meta.url));
const place = (name, source) => writeFileSync(path.join(folder, path.basename(name)), source);
const linkWasm = (source) => source.replace(/\.wasm"/g, '.wasm.mjs"');
for (const [name, bytes] of [[TEST_SQLITE_PATHS.engine, asset("engine.bin")], ...sqliteWrapperModules()]) {
  place(name, bytes);
  place(`${name}.mjs`, `import { readFileSync } from "node:fs";\nexport default new WebAssembly.Module(readFileSync(new URL(${JSON.stringify(`./${path.basename(name)}`)}, import.meta.url)));\n`);
}
place(TEST_SQLITE_PATHS.driver, asset("driver.bin"));
place(TEST_SQLITE_PATHS.wrappers, linkWasm(SQLITE_WRAPPERS_SOURCE));
place(TEST_SQLITE_PATHS.api, linkWasm(SQLITE_SOURCE));
const shim = await import(pathToFileURL(path.join(folder, "sqlite.mjs")));

const SCHEMA = "CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT UNIQUE, score REAL, raw BLOB, any); INSERT INTO t VALUES (1, 'a', 1.5, x'0102', 7), (2, 'b', NULL, x'', 'x');";
const seeded = (Database) => {
  const db = new Database(":memory:");
  db.exec(SCHEMA);
  return db;
};
const echo = (...args) => (Database) => new Database(":memory:").prepare(`SELECT ${args.map((_arg, index) => `? AS v${index}`).join(", ")}, ${args.map((_arg, index) => `typeof(?) AS t${index}`).join(", ")}`).all(...args, ...args);

const CASES = {
  version: (Database) => new Database(":memory:").prepare("SELECT 1 + 1 AS two").get(),
  rows: (Database) => seeded(Database).prepare("SELECT * FROM t ORDER BY id").all(),
  "empty results": (Database) => [seeded(Database).prepare("SELECT * FROM t WHERE id = 9").get(), seeded(Database).prepare("SELECT * FROM t WHERE id = 9").all()],
  numbers: echo(1, 1.5, -0, 2 ** 40),
  "not finite": echo(NaN, Infinity),
  bigint: echo(5n, -5n),
  "bigint too large": echo(2n ** 63n),
  text: echo("", "héllo 🌱", "quote's"),
  "text with zero byte": echo("a\0b"),
  blobs: echo(new Uint8Array([0, 255]), new Uint8Array([1, 2, 3, 4]).subarray(1, 3)),
  "empty blob": echo(new Uint8Array(0)),
  nulls: echo(null),
  "undefined value": echo(undefined),
  "boolean value": echo(true),
  "number stored in untyped column": (Database) => {
    const db = seeded(Database);
    db.prepare("INSERT INTO t (id, any) VALUES (?, ?)").run(3, 4);
    return db.prepare("SELECT any, typeof(any) AS kind, any || '' AS text FROM t WHERE id = 3").get();
  },
  "undefined options": (Database) => new Database(":memory:", undefined),
  "object value": echo(1, {}),
  "array buffer": echo(1, new ArrayBuffer(2)),
  "unsafe integer": (Database) => new Database(":memory:").prepare("SELECT 9007199254740993").get(),
  "big integers": (Database) => {
    const statement = new Database(":memory:").prepare("SELECT 9007199254740993 AS n");
    statement.setReadBigInts(true);
    return statement.get();
  },
  "return arrays": (Database) => {
    const statement = seeded(Database).prepare("SELECT id, id FROM t");
    statement.setReturnArrays(true);
    return statement.all();
  },
  "named parameters": (Database) => seeded(Database).prepare("SELECT :a AS a, $b AS b, @c AS c, ? AS d").get({ a: 1, $b: "two", c: 3 }, 4),
  "numbered parameters": (Database) => seeded(Database).prepare("SELECT ?2 AS a, ?1 AS b").get("one", "two"),
  "unknown named parameter": (Database) => seeded(Database).prepare("SELECT :a").get({ nope: 1 }),
  "missing parameters are null": (Database) => seeded(Database).prepare("SELECT ? AS a, ? AS b").get(1),
  "bindings are cleared": (Database) => {
    const statement = seeded(Database).prepare("SELECT ? AS a");
    return [statement.get(1), statement.get()];
  },
  "too many parameters": (Database) => seeded(Database).prepare("SELECT ?").get(1, 2),
  "run result": (Database) => {
    const db = seeded(Database);
    return [db.prepare("INSERT INTO t (name) VALUES (?)").run("c"), db.prepare("UPDATE t SET score = 0").run(), db.prepare("DELETE FROM t WHERE id = 99").run()];
  },
  "insert returning": (Database) => seeded(Database).prepare("INSERT INTO t (name) VALUES ('z') RETURNING id, name").all(),
  "get on a write": (Database) => {
    const db = seeded(Database);
    return [db.prepare("INSERT INTO t (name) VALUES ('z')").get(), db.prepare("SELECT count(*) AS n FROM t").get()];
  },
  "unique violation": (Database) => seeded(Database).prepare("INSERT INTO t (name) VALUES (?)").run("a"),
  "exec violation": (Database) => seeded(Database).exec("INSERT INTO t (name) VALUES ('a')"),
  "syntax error": (Database) => new Database(":memory:").prepare("SELEC 1"),
  "missing table": (Database) => new Database(":memory:").exec("SELECT * FROM nope"),
  "foreign keys": (Database) => new Database(":memory:").exec("CREATE TABLE a (id PRIMARY KEY); CREATE TABLE b (a REFERENCES a (id)); INSERT INTO b VALUES (1);"),
  "foreign keys off": (Database) => new Database(":memory:", { enableForeignKeyConstraints: false }).exec("CREATE TABLE a (id PRIMARY KEY); CREATE TABLE b (a REFERENCES a (id)); INSERT INTO b VALUES (1);"),
  "double quoted strings": (Database) => new Database(":memory:").prepare('SELECT "text"').get(),
  "double quoted strings allowed": (Database) => new Database(":memory:", { enableDoubleQuotedStringLiterals: true }).prepare('SELECT "text" AS t').get(),
  transactions: (Database) => {
    const db = seeded(Database);
    const states = [db.isTransaction];
    db.exec("BEGIN");
    states.push(db.isTransaction);
    db.exec("DELETE FROM t; ROLLBACK");
    return [...states, db.isTransaction, db.prepare("SELECT count(*) AS n FROM t").get()];
  },
  "separate databases": (Database) => {
    const [one, two] = [seeded(Database), seeded(Database)];
    one.exec("DELETE FROM t");
    return [one, two].map((db) => db.prepare("SELECT count(*) AS n FROM t").get());
  },
  iterate: (Database) => [...seeded(Database).prepare("SELECT id FROM t ORDER BY id").iterate()],
  "iterate end": (Database) => {
    const rows = seeded(Database).prepare("SELECT id FROM t WHERE id = 1").iterate();
    return [rows.next(), rows.next(), rows.next(), rows.map((row) => row).toArray()];
  },
  "iterate then rerun": (Database) => {
    const statement = seeded(Database).prepare("SELECT id FROM t");
    const rows = statement.iterate();
    rows.next();
    statement.all();
    return rows.next();
  },
  columns: (Database) => seeded(Database).prepare("SELECT id AS key, name, 1 + 1 AS two FROM t").columns(),
  "source and expanded sql": (Database) => {
    const statement = seeded(Database).prepare("SELECT ? AS a");
    statement.get("it's");
    return [statement.sourceSQL, statement.expandedSQL];
  },
  "only the first statement is prepared": (Database) => seeded(Database).prepare("SELECT 1 AS a; SELECT 2 AS b").all(),
  "empty sql": (Database) => new Database(":memory:").prepare(""),
  "sql type": (Database) => new Database(":memory:").prepare(1),
  "exec type": (Database) => new Database(":memory:").exec(),
  "duplicate column names": (Database) => seeded(Database).prepare("SELECT id AS a, name AS a FROM t").all(),
  "numeric column names": (Database) => Object.keys(new Database(":memory:").prepare("SELECT 'x' AS b, 'y' AS \"1\"").get()),
  "use after close": (Database) => {
    const db = seeded(Database);
    const statement = db.prepare("SELECT 1");
    db.close();
    return [db.isOpen, statement.get()];
  },
  "close twice": (Database) => {
    const db = new Database(":memory:");
    db.close();
    db.close();
  },
  "not opened": (Database) => new Database(":memory:", { open: false }).exec("SELECT 1"),
  "open twice": (Database) => new Database(":memory:").open(),
  "location type": (Database) => new Database(1),
  "full text search": (Database) => {
    const db = new Database(":memory:");
    db.exec("CREATE VIRTUAL TABLE f USING fts5(body); INSERT INTO f VALUES ('hello spore'), ('other');");
    return db.prepare("SELECT rowid, body FROM f WHERE f MATCH ?").all("spore");
  },
  json: (Database) => new Database(":memory:").prepare("SELECT value FROM json_each(?)").all("[1,2.5,\"x\",null]"),
  dates: (Database) => new Database(":memory:").prepare("SELECT datetime(0, 'unixepoch') AS d, length(randomblob(8)) AS n").get(),
};

function observe(run, Database) {
  try {
    return { value: run(Database) };
  } catch (error) {
    return { error: { name: error.name, code: error.code, errcode: error.errcode, errstr: error.errstr, message: error.message } };
  }
}

for (const [name, run] of Object.entries(CASES)) {
  test(`matches node:sqlite: ${name}`, () => {
    assert.deepStrictEqual(observe(run, shim.DatabaseSync), observe(run, DatabaseSync));
  });
}

test("unsupported features fail loudly", () => {
  assert.throws(() => new shim.DatabaseSync("/tmp/file.db"), /only support :memory:/);
  assert.throws(() => new shim.DatabaseSync(":memory:", { readOnly: true }), /not supported/);
  assert.throws(() => new shim.DatabaseSync(":memory:", { surprise: true }), /not supported/);
  const db = new shim.DatabaseSync(":memory:");
  assert.throws(() => db.function("f", () => 1), /not supported/);
  assert.throws(() => db.createSession(), /not supported/);
  assert.throws(() => shim.backup(), /not supported/);
});

test("only tests that import node:sqlite load the engine, and the receipt covers it", async () => {
  const run = async (source, engine = asset("engine.bin")) => {
    let modules;
    const loader = { get: (_id, code) => {
      ({ modules } = code());
      return { getEntrypoint: () => ({ fetch: async () => Response.json([{ name: "a", status: "pass" }]) }) };
    } };
    const { summary } = await runPreviewTestFile({ loader, workspace: new Map([["test/a.test.mjs", source]]), file: "test/a.test.mjs", loadSqlite: () => ({ driver: asset("driver.bin"), engine }) });
    return { summary, wasm: Object.values(modules).filter((module) => module.wasm).length };
  };
  const plain = await run('import "node:test";');
  assert.deepEqual([plain.wasm, plain.summary.sqliteSha256], [0, undefined]);
  const withSqlite = await run('import "node:sqlite";');
  assert.equal(withSqlite.wasm, 1 + sqliteWrapperModules().size);
  assert.match(withSqlite.summary.sqliteSha256, /^[0-9a-f]{64}$/);
  assert.equal(withSqlite.summary.sourceCount, 1);
  const changed = await run('import "node:sqlite";', new Uint8Array([1]));
  assert.notEqual(changed.summary.sqliteSha256, withSqlite.summary.sqliteSha256);
});
