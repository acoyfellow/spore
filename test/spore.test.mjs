import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildExecMarkers, buildExecScript, parseExecOutput, sanitizeBoxName, stripAnsi } from "../src/shell.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("stripAnsi removes escape codes and carriage returns", () => {
  assert.equal(stripAnsi("\x1b[32mhello\x1b[0m\r\nworld\r\n"), "hello\nworld\n");
});

test("sanitizeBoxName trims input and defaults when empty", () => {
  assert.equal(sanitizeBoxName(""), "default");
  assert.equal(sanitizeBoxName("   "), "default");
  assert.equal(sanitizeBoxName(" agent-42 "), "agent-42");
});

test("parseExecOutput extracts clean stdout between start and end markers", () => {
  const { startMark, endMark } = buildExecMarkers("abc_123");
  const script = buildExecScript("uname -a", startMark, endMark);
  assert.match(script, /__SPORE_S_abc_123__/);
  assert.match(script, /__SPORE_E_abc_123__/);

  const raw = `noise\r\n${startMark}\r\nLinux unkernel 7.3.4+ aarch64\r\n${endMark}:0\r\n`;
  assert.equal(parseExecOutput(raw, startMark, endMark), "Linux unkernel 7.3.4+ aarch64\n");
});

test("vendor assets are prepared from unkernel", () => {
  assert.equal(existsSync(join(root, "vendor", "unkernel.wasm")), true);
  assert.equal(existsSync(join(root, "vendor", "web.mjs")), true);
  assert.equal(existsSync(join(root, "vendor", "_chunks", "core.mjs")), true);
});
