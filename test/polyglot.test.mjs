import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_BIN_NAMES } from "../src/bin-lazy-fs.mjs";
import { POLYGLOT_FIELD_NOTE, POLYGLOT_LANGUAGES, POLYGLOT_PIPE_CMD } from "../src/polyglot.mjs";

describe("Polyglot Runtimes & R2 Registry", () => {
  it("registers lua, janet, hello-rs, hello-go, micropython, tcc, and atomvm in DEFAULT_BIN_NAMES", () => {
    for (const bin of ["micropython", "lua", "janet", "hello-rs", "hello-go", "tcc", "atomvm"]) {
      assert.ok(DEFAULT_BIN_NAMES.includes(bin), `expected ${bin} in DEFAULT_BIN_NAMES`);
    }
  });

  it("defines all 10 polyglot languages with commands and field notes", () => {
    const ids = POLYGLOT_LANGUAGES.map((l) => l.id);
    assert.deepEqual(ids, ["sh", "lua", "rust", "micropython", "qjs", "janet", "sqlite3", "go", "c", "beam"]);
    assert.ok(POLYGLOT_PIPE_CMD.includes("/opt/spore/micropython"));
    assert.ok(POLYGLOT_PIPE_CMD.includes("/opt/spore/lua"));
    assert.ok(POLYGLOT_PIPE_CMD.includes("qjs"));
    assert.ok(POLYGLOT_PIPE_CMD.includes("/opt/spore/hello-rs"));
    assert.ok(POLYGLOT_PIPE_CMD.includes("/opt/spore/hello-go"));
    assert.ok(POLYGLOT_PIPE_CMD.includes("sqlite3"));
    assert.equal(POLYGLOT_FIELD_NOTE.length, 3);
  });
});
