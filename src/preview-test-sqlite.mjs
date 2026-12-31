const BASE = "__spore_test__";

export const TEST_SQLITE_PATHS = { api: `${BASE}/sqlite.mjs`, driver: `${BASE}/sqlite-driver.mjs`, engine: `${BASE}/sqlite-engine.wasm`, wrappers: `${BASE}/sqlite-wrappers.mjs` };
export const TEST_SQLITE_ALIASES = new Map([["node:sqlite", TEST_SQLITE_PATHS.api]]);

const WRAPPERS = ["60017f00", "60017f017f", "60027f7f00", "60027f7e017f", "60027f7f017f", "60037f7f7f017f", "60047f7f7f7f017f", "60047f7f7f7e017f", "60057f7f7f7f7f017f"].map((type) => {
  const size = (type.length / 2 + 1).toString(16).padStart(2, "0");
  return `0061736d0100000001${size}01${type}02070101650166000007050101660000`;
});

export const SQLITE_WRAPPERS_SOURCE = `${WRAPPERS.map((_hex, index) => `import w${index} from "./sqlite-wrapper-${index}.wasm";`).join("\n")}
const modules = new Map([${WRAPPERS.map((hex, index) => `["${hex}", w${index}]`).join(", ")}]);
export function wrapperModule(code) {
  const module = modules.get(code.map((byte) => byte.toString(16).padStart(2, "0")).join(""));
  if (!module) {throw new Error("This SQLite callback type is not supported in Spore tests");}
  return module;
}
`;

export function sqliteWrapperModules() {
  return new Map(WRAPPERS.map((hex, index) => [`${BASE}/sqlite-wrapper-${index}.wasm`, Uint8Array.from(hex.match(/../g), (byte) => Number.parseInt(byte, 16))]));
}

export const SQLITE_SOURCE = String.raw`import engine from "./sqlite-engine.wasm";
import { t as init } from "./sqlite-driver.mjs";
const { capi, wasm, oo1 } = await init({
  print() {},
  printErr() {},
  instantiateWasm(imports, done) {
    WebAssembly.instantiate(engine, imports).then((instance) => done(instance, engine));
    return {};
  },
});
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const OPTIONS = new Set(["open", "readOnly", "enableForeignKeyConstraints", "enableDoubleQuotedStringLiterals", "allowExtension", "timeout", "readBigInts", "returnArrays", "allowBareNamedParameters", "allowUnknownNamedParameters", "defensive"]);
const MAX_INT64 = 9223372036854775807n;
const MIN_INT64 = -9223372036854775808n;

function fault(Type, code, message) {
  return Object.assign(new Type(message), { code });
}

function unsupported(name) {
  return () => {throw fault(Error, "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM", "node:sqlite " + name + " is not supported in Spore tests");};
}

function sqliteError(db) {
  const errcode = capi.sqlite3_extended_errcode(db);
  return Object.assign(new Error(capi.sqlite3_errmsg(db)), { code: "ERR_SQLITE_ERROR", errcode, errstr: capi.sqlite3_errstr(errcode) });
}

function copyIn(bytes) {
  const pointer = capi.sqlite3_malloc(bytes.byteLength || 1);
  if (!pointer) {throw new Error("SQLite is out of memory");}
  wasm.heap8u().set(bytes, pointer);
  return pointer;
}

function bytesAt(pointer, length) {
  return wasm.heap8u().slice(pointer, pointer + length);
}

function requireString(value, name) {
  if (typeof value !== "string") {throw fault(TypeError, "ERR_INVALID_ARG_TYPE", 'The "' + name + '" argument must be a string.');}
}

function requireBoolean(value, name) {
  if (typeof value !== "boolean") {throw fault(TypeError, "ERR_INVALID_ARG_TYPE", 'The "' + name + '" argument must be a boolean.');}
}

class Statement {
  #db;
  #pointer;
  #owner;
  #settings;
  #bare;
  #run = 0;

  constructor(owner, db, pointer, settings) {
    if (!pointer) {throw fault(TypeError, "ERR_ILLEGAL_CONSTRUCTOR", "Illegal constructor");}
    this.#owner = owner;
    this.#db = db;
    this.#pointer = pointer;
    this.#settings = settings;
  }

  #check() {
    if (!this.#pointer || !this.#owner.isOpen || !this.#owner.owns(this)) {throw fault(Error, "ERR_INVALID_STATE", "statement has been finalized");}
  }

  #bindOne(index, value) {
    const statement = this.#pointer;
    let code;
    if (value === null || value === undefined) {
      code = capi.sqlite3_bind_null(statement, index);
    } else if (typeof value === "boolean") {
      code = capi.sqlite3_bind_int(statement, index, value ? 1 : 0);
    } else if (typeof value === "number") {
      code = capi.sqlite3_bind_double(statement, index, value);
    } else if (typeof value === "bigint") {
      if (value > MAX_INT64 || value < MIN_INT64) {throw fault(TypeError, "ERR_INVALID_ARG_VALUE", "BigInt value is too large to bind.");}
      code = capi.sqlite3_bind_int64(statement, index, value);
    } else if (typeof value === "string") {
      const bytes = encoder.encode(value);
      code = wasm.exports.sqlite3_bind_text(statement, index, copyIn(bytes), bytes.byteLength, freePointer());
    } else if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
      const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      code = wasm.exports.sqlite3_bind_blob(statement, index, copyIn(bytes), bytes.byteLength, freePointer());
    } else {
      throw fault(TypeError, "ERR_INVALID_ARG_TYPE", "Provided value cannot be bound to SQLite parameter " + index + ".");
    }
    if (code !== 0) {throw sqliteError(this.#db);}
  }

  #bareNames() {
    if (this.#bare) {return this.#bare;}
    const names = new Map();
    for (let index = 1; index <= capi.sqlite3_bind_parameter_count(this.#pointer); index += 1) {
      const full = capi.sqlite3_bind_parameter_name(this.#pointer, index);
      if (!full) {continue;}
      const bare = full.slice(1);
      if (names.has(bare) && names.get(bare) !== full) {
        throw fault(Error, "ERR_INVALID_STATE", "Cannot create bare named parameter '" + bare + "' because of conflicting names '" + names.get(bare) + "' and '" + full + "'.");
      }
      names.set(bare, full);
    }
    this.#bare = names;
    return names;
  }

  #bind(args) {
    this.#check();
    this.#run += 1;
    capi.sqlite3_reset(this.#pointer);
    capi.sqlite3_clear_bindings(this.#pointer);
    const values = [...args];
    const [first] = values;
    if (first !== null && typeof first === "object" && !ArrayBuffer.isView(first) && !(first instanceof ArrayBuffer)) {
      values.shift();
      for (const name of Object.keys(first)) {
        let index = capi.sqlite3_bind_parameter_index(this.#pointer, name);
        if (index === 0 && this.#settings.bare) {
          const full = this.#bareNames().get(name);
          if (full) {index = capi.sqlite3_bind_parameter_index(this.#pointer, full);}
        }
        if (index === 0) {
          if (this.#settings.unknown) {continue;}
          throw fault(Error, "ERR_INVALID_STATE", "Unknown named parameter '" + name + "'");
        }
        this.#bindOne(index, first[name]);
      }
    }
    let index = 1;
    for (const value of values) {
      for (;;) {
        const name = capi.sqlite3_bind_parameter_name(this.#pointer, index);
        if (!name || name.startsWith("?")) {break;}
        index += 1;
      }
      this.#bindOne(index, value);
      index += 1;
    }
  }

  #step() {
    const code = capi.sqlite3_step(this.#pointer);
    if (code === capi.SQLITE_ROW) {return true;}
    if (code === capi.SQLITE_DONE) {return false;}
    const error = sqliteError(this.#db);
    capi.sqlite3_reset(this.#pointer);
    throw error;
  }

  #value(column) {
    const statement = this.#pointer;
    const type = capi.sqlite3_column_type(statement, column);
    if (type === capi.SQLITE_NULL) {return null;}
    if (type === capi.SQLITE_FLOAT) {return capi.sqlite3_column_double(statement, column);}
    if (type === capi.SQLITE_INTEGER) {
      const value = BigInt(wasm.exports.sqlite3_column_int64(statement, column));
      if (this.#settings.bigints) {return value;}
      const number = Number(value);
      if (!Number.isSafeInteger(number)) {throw fault(RangeError, "ERR_OUT_OF_RANGE", "Value is too large to be represented as a JavaScript number: " + value);}
      return number;
    }
    const pointer = type === capi.SQLITE_TEXT ? wasm.exports.sqlite3_column_text(statement, column) : wasm.exports.sqlite3_column_blob(statement, column);
    const bytes = bytesAt(pointer, wasm.exports.sqlite3_column_bytes(statement, column));
    return type === capi.SQLITE_TEXT ? decoder.decode(bytes) : bytes;
  }

  #row() {
    const count = capi.sqlite3_column_count(this.#pointer);
    const values = Array.from({ length: count }, (_value, column) => this.#value(column));
    if (this.#settings.arrays) {return values;}
    const row = Object.create(null);
    for (let column = 0; column < count; column += 1) {row[capi.sqlite3_column_name(this.#pointer, column)] = values[column];}
    return row;
  }

  all(...args) {
    this.#bind(args);
    try {
      const rows = [];
      while (this.#step()) {rows.push(this.#row());}
      return rows;
    } finally {
      capi.sqlite3_reset(this.#pointer);
    }
  }

  get(...args) {
    this.#bind(args);
    try {
      return this.#step() && capi.sqlite3_column_count(this.#pointer) > 0 ? this.#row() : undefined;
    } finally {
      capi.sqlite3_reset(this.#pointer);
    }
  }

  run(...args) {
    this.#bind(args);
    try {
      this.#step();
    } finally {
      capi.sqlite3_reset(this.#pointer);
    }
    const convert = (value) => (this.#settings.bigints ? BigInt(value) : Number(value));
    return { lastInsertRowid: convert(capi.sqlite3_last_insert_rowid(this.#db)), changes: convert(capi.sqlite3_changes64(this.#db)) };
  }

  iterate(...args) {
    this.#bind(args);
    const run = this.#run;
    let done = false;
    const finish = () => {
      if (!done && this.#pointer && this.#run === run) {capi.sqlite3_reset(this.#pointer);}
      done = true;
      return Object.assign(Object.create(null), { done: true, value: null });
    };
    const next = () => {
      this.#check();
      if (done) {return finish();}
      if (this.#run !== run) {throw fault(Error, "ERR_INVALID_STATE", "iterator was invalidated");}
      return this.#step() ? Object.assign(Object.create(null), { done: false, value: this.#row() }) : finish();
    };
    return Object.assign(Object.create(Iterator.prototype), { next, return: () => {this.#check(); return finish();} });
  }

  columns() {
    this.#check();
    const statement = this.#pointer;
    return Array.from({ length: capi.sqlite3_column_count(statement) }, (_value, index) => Object.assign(Object.create(null), {
      column: capi.sqlite3_column_origin_name(statement, index),
      database: capi.sqlite3_column_database_name(statement, index),
      name: capi.sqlite3_column_name(statement, index),
      table: capi.sqlite3_column_table_name(statement, index),
      type: capi.sqlite3_column_decltype(statement, index),
    }));
  }

  get sourceSQL() {
    this.#check();
    return capi.sqlite3_sql(this.#pointer);
  }

  get expandedSQL() {
    this.#check();
    return capi.sqlite3_expanded_sql(this.#pointer);
  }

  setReadBigInts(value) {
    this.#check();
    requireBoolean(value, "readBigInts");
    this.#settings.bigints = value;
  }

  setReturnArrays(value) {
    this.#check();
    requireBoolean(value, "returnArrays");
    this.#settings.arrays = value;
  }

  setAllowBareNamedParameters(value) {
    this.#check();
    requireBoolean(value, "allowBareNamedParameters");
    this.#settings.bare = value;
  }

  setAllowUnknownNamedParameters(value) {
    this.#check();
    requireBoolean(value, "enabled");
    this.#settings.unknown = value;
  }

  close() {
    this.#check();
    capi.sqlite3_finalize(this.#pointer);
    this.#owner.disown(this);
    this.#pointer = 0;
  }
}

let freeFunction = 0;
function freePointer() {
  freeFunction ||= wasm.installFunction("v(i)", (pointer) => {capi.sqlite3_free(pointer);});
  return freeFunction;
}

class Database {
  #handle = null;
  #options;
  #statements = new Map();
  #owner;

  constructor(location, ...rest) {
    const options = rest.length > 0 ? rest[0] : {};
    if (typeof location !== "string" && !(location instanceof Uint8Array) && !(location instanceof URL)) {
      throw fault(TypeError, "ERR_INVALID_ARG_TYPE", 'The "path" argument must be a string, Uint8Array, or URL without null bytes.');
    }
    if (location !== ":memory:") {throw fault(Error, "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM", "Spore tests only support :memory: SQLite databases");}
    if (!options || typeof options !== "object") {throw fault(TypeError, "ERR_INVALID_ARG_TYPE", 'The "options" argument must be an object.');}
    for (const [name, value] of Object.entries(options)) {
      if (value === undefined) {continue;}
      if (!OPTIONS.has(name) || (name === "allowExtension" && value) || (name === "readOnly" && value)) {unsupported("option " + name)();}
      if (name === "timeout" ? !Number.isInteger(value) : typeof value !== "boolean") {throw fault(TypeError, "ERR_INVALID_ARG_TYPE", 'The "options.' + name + '" argument must be ' + (name === "timeout" ? "an integer." : "a boolean."));}
    }
    this.#options = { ...options };
    const isOpen = () => this.isOpen;
    const statements = this.#statements;
    this.#owner = { get isOpen() {return isOpen();}, owns: (statement) => statements.has(statement), disown: (statement) => statements.delete(statement) };
    if (options.open !== false) {this.open();}
  }

  #check() {
    if (!this.#handle) {throw fault(Error, "ERR_INVALID_STATE", "database is not open");}
    return this.#handle.pointer;
  }

  open() {
    if (this.#handle) {throw fault(Error, "ERR_INVALID_STATE", "database is already open");}
    this.#handle = new oo1.DB(":memory:", "c");
    const quoted = this.#options.enableDoubleQuotedStringLiterals ? 1 : 0;
    for (const [setting, value] of [
      [capi.SQLITE_DBCONFIG_DQS_DML, quoted],
      [capi.SQLITE_DBCONFIG_DQS_DDL, quoted],
      [capi.SQLITE_DBCONFIG_ENABLE_FKEY, this.#options.enableForeignKeyConstraints === false ? 0 : 1],
      [capi.SQLITE_DBCONFIG_DEFENSIVE, this.#options.defensive === false ? 0 : 1],
    ]) {
      if (capi.sqlite3_db_config(this.#handle.pointer, setting, value, 0) !== 0) {throw sqliteError(this.#handle.pointer);}
    }
  }

  close() {
    this.#check();
    for (const pointer of this.#statements.values()) {capi.sqlite3_finalize(pointer);}
    this.#statements.clear();
    this.#handle.close();
    this.#handle = null;
  }

  [Symbol.dispose]() {
    if (this.#handle) {this.close();}
  }

  exec(sql) {
    const db = this.#check();
    requireString(sql, "sql");
    if (capi.sqlite3_exec(db, sql, 0, 0, 0) !== 0) {throw sqliteError(db);}
  }

  prepare(sql, options = {}) {
    const db = this.#check();
    requireString(sql, "sql");
    const scope = wasm.scopedAllocPush();
    let pointer;
    try {
      const target = wasm.scopedAlloc(8);
      wasm.poke(target, 0, "*");
      if (capi.sqlite3_prepare_v2(db, sql, -1, target, null) !== 0) {throw sqliteError(db);}
      pointer = wasm.peek(target, "*");
    } finally {
      wasm.scopedAllocPop(scope);
    }
    if (!pointer) {throw fault(TypeError, "ERR_INVALID_ARG_VALUE", "The SQL query contains no statements.");}
    const pick = (name, fallback) => options[name] ?? this.#options[name] ?? fallback;
    const statement = new Statement(this.#owner, db, pointer, {
      bigints: pick("readBigInts", false), arrays: pick("returnArrays", false), bare: pick("allowBareNamedParameters", true), unknown: pick("allowUnknownNamedParameters", false),
    });
    this.#statements.set(statement, pointer);
    return statement;
  }

  location() {
    this.#check();
    return null;
  }

  enableDefensive(value) {
    const db = this.#check();
    requireBoolean(value, "active");
    if (capi.sqlite3_db_config(db, capi.SQLITE_DBCONFIG_DEFENSIVE, value ? 1 : 0, 0) !== 0) {throw sqliteError(db);}
  }

  get isOpen() {
    return this.#handle !== null;
  }

  get isTransaction() {
    return capi.sqlite3_get_autocommit(this.#check()) === 0;
  }
}

for (const name of ["function", "aggregate", "createSession", "applyChangeset", "enableLoadExtension", "loadExtension", "createTagStore", "serialize", "deserialize", "setAuthorizer", "createModule"]) {
  Database.prototype[name] = unsupported(name);
}
for (const name of ["stat", "resetStats"]) {Statement.prototype[name] = unsupported(name);}

export { Database, Database as DatabaseSync, Statement, Statement as StatementSync };
export const backup = unsupported("backup");
export const constants = Object.freeze(Object.fromEntries(Object.entries(capi).filter(([name, value]) => name.startsWith("SQLITE_") && typeof value === "number")));
export default { Database, DatabaseSync: Database, Statement, StatementSync: Statement, backup, constants };
`;
