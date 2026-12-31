import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { INSTALL_SCRIPT_VERSION, buildInstallScript, sha256InstallScript } from "../src/install-script.mjs";

test("buildInstallScript produces valid POSIX sh targeting all major agent harnesses without auto-executing claude mcp add", async () => {
  const script = buildInstallScript("https://spore.customer0.dev");
  assert.match(script, /^#!\/bin\/sh\n/);
  assert.match(script, new RegExp(`SPORE_INSTALL_VERSION="${INSTALL_SCRIPT_VERSION}"`));
  assert.match(script, /SPORE_ORIGIN:-https:\/\/spore\.customer0\.dev/);
  assert.match(script, /SKILL_URL="\$\{SPORE_ORIGIN\}\/SKILL\.md"/);
  assert.match(script, /MCP_URL="\$\{SPORE_ORIGIN\}\/mcp"/);
  assert.match(script, /\.agents\/skills\/spore\/SKILL\.md/);
  assert.match(script, /\.claude\/skills\/spore\/SKILL\.md/);
  assert.match(script, /\.codex\/skills\/spore\/SKILL\.md/);
  assert.match(script, /\.cursor\/skills\/spore\/SKILL\.md/);
  assert.match(script, /\.config\/opencode\/skills\/spore\/SKILL\.md/);
  assert.match(script, /\.pi\/agent\/skills\/spore\/SKILL\.md/);
  assert.match(script, /Opt-in Claude Code MCP: claude mcp add --transport http spore/);
  assert.doesNotMatch(script, /if claude mcp add/);
  const sha = await sha256InstallScript(script);
  assert.match(sha, /^[0-9a-f]{64}$/);
  const syntax = spawnSync("sh", ["-n"], { input: script, encoding: "utf8" });
  assert.equal(syntax.status, 0, syntax.stderr);
});
