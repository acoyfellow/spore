import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = join(import.meta.dirname, "..");

test("static aarch64 sqlite3 binary is staged for /opt/bin", () => {
  assert.equal(existsSync(join(root, "vendor", "bin", "sqlite3.bin")), true);
});
