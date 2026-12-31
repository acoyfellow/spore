export const INSTALL_SCRIPT_VERSION = "2026-12-31.1";

export function buildInstallScript(origin) {
  const safeOrigin = String(origin || "https://spore.customer0.dev").replace(/\/+$/, "");
  const cont = String.fromCharCode(92);
  const nl = String.fromCharCode(92, 110);
  return [
    "#!/bin/sh",
    "set -eu",
    "",
    `SPORE_INSTALL_VERSION="${INSTALL_SCRIPT_VERSION}"`,
    `SPORE_ORIGIN="\${SPORE_ORIGIN:-${safeOrigin}}"`,
    'SKILL_URL="${SPORE_ORIGIN}/SKILL.md"',
    'MCP_URL="${SPORE_ORIGIN}/mcp"',
    "",
    `printf "Spore agent setup (%s, v%s)${nl}" "$SPORE_ORIGIN" "$SPORE_INSTALL_VERSION"`,
    'TMP_SKILL="$(mktemp "${TMPDIR:-/tmp}/spore-skill.XXXXXX")"',
    "trap 'rm -f \"$TMP_SKILL\"' EXIT INT TERM",
    'curl -fsSL "$SKILL_URL" -o "$TMP_SKILL"',
    "",
    'install_skill() {',
    '  dest="$1"',
    '  mkdir -p "$(dirname "$dest")"',
    '  cp "$TMP_SKILL" "$dest"',
    `  printf "  + skill -> %s${nl}" "$dest"`,
    '}',
    "",
    'install_skill "${HOME}/.agents/skills/spore/SKILL.md"',
    "",
    'DETECTED=""',
    `for entry in ${cont}`,
    `  "Claude Code:\${HOME}/.claude:\${HOME}/.claude/skills/spore/SKILL.md" ${cont}`,
    `  "Codex:\${HOME}/.codex:\${HOME}/.codex/skills/spore/SKILL.md" ${cont}`,
    `  "Cursor:\${HOME}/.cursor:\${HOME}/.cursor/skills/spore/SKILL.md" ${cont}`,
    `  "OpenCode:\${HOME}/.config/opencode:\${HOME}/.config/opencode/skills/spore/SKILL.md" ${cont}`,
    `  "Pi:\${HOME}/.pi:\${HOME}/.pi/agent/skills/spore/SKILL.md" ${cont}`,
    '  "Windsurf:${HOME}/.codeium/windsurf:${HOME}/.codeium/windsurf/skills/spore/SKILL.md"; do',
    '  label="${entry%%:*}"',
    '  rest="${entry#*:}"',
    '  probe="${rest%%:*}"',
    '  target="${rest#*:}"',
    '  if [ -d "$probe" ]; then',
    '    install_skill "$target"',
    '    DETECTED="${DETECTED}${DETECTED:+, }${label}"',
    '  fi',
    'done',
    "",
    `printf "${nl}Done. Detected harnesses: %s${nl}" "\${DETECTED:-universal (~/.agents/skills/spore)}"`,
    `printf "MCP URL:  %s${nl}" "$MCP_URL"`,
    `printf "Skill:    %s${nl}" "$SKILL_URL"`,
    `printf "Opt-in Claude Code MCP: claude mcp add --transport http spore \"%s\"${nl}" "$MCP_URL"`,
    `printf "Try now:  curl -sS -X POST %s/try${nl}" "$SPORE_ORIGIN"`,
    "",
  ].join("\n");
}

export async function sha256InstallScript(body) {
  const bytes = new TextEncoder().encode(String(body || ""));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
