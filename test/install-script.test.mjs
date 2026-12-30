import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { buildInstallScript } from "../src/install-script.mjs";

test("buildInstallScript produces valid POSIX sh targeting all major agent harnesses", () => {
  const script = buildInstallScript("https://spore.customer0.dev");
  assert.match(script, /^#!\/bin\/sh\n/);
  assert.match(script, /SPORE_ORIGIN:-https:\/\/spore\.customer0\.dev/);
  assert.match(script, /SKILL_URL="\$\{SPORE_ORIGIN\}\/SKILL\.md"/);
  assert.match(script, /MCP_URL="\$\{SPORE_ORIGIN\}\/mcp"/);
  assert.match(script, /\.agents\/skills\/spore\/SKILL\.md/);
  assert.match(script, /\.claude\/skills\/spore\/SKILL\.md/);
  assert.match(script, /\.codex\/skills\/spore\/SKILL\.md/);
  assert.match(script, /\.cursor\/skills\/spore\/SKILL\.md/);
  assert.match(script, /\.config\/opencode\/skills\/spore\/SKILL\.md/);
  assert.match(script, /\.pi\/agent\/skills\/spore\/SKILL\.md/);
  const syntax = spawnSync("sh", ["-n"], { input: script, encoding: "utf8" });
  assert.equal(syntax.status, 0, syntax.stderr);
});
