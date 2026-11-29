import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("static aarch64 sqlite3 binary is staged for /opt/bin", () => {
  assert.equal(existsSync(join(root, "vendor", "bin", "sqlite3.bin")), true);
});
