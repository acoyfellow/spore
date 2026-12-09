---
name: spore
description: Drive Spore (Linux 7.3 Durable Object sandboxes on Cloudflare) via compact MCP, Codemode-over-MCPFS, semantic browserfs v2, Git Smart HTTP, and verified runs.
---

# Spore Agent Skill

Use Spore when you need an isolated, persistent Linux 7.3 Durable Object workspace with Git, MCP, Plan 9 virtual filesystems, semantic headless browsing, and signed Ed25519 receipts.

## 1. Connect via Compact MCP (Recommended)

Use compact discovery mode to keep tool schema overhead minimal:

- Endpoint: `https://spore.customer0.dev/mcp?box=<box>&mode=compact`
- Meta-tools:
  - `search_tools({ query, limit })` — find tools by keyword
  - `describe_tool({ name })` — read one tool's full schema
  - `call_tool({ name, arguments })` — invoke any Spore tool through the Effect v4 core
  - `audit_log({ limit })` — inspect recent compact calls and Ed25519 receipts

Full tool list mode remains available at `https://spore.customer0.dev/mcp?box=<box>`.

## 2. Codemode-over-MCPFS Inside Linux (`/mnt/mcp`)

Every mounted MCP server exposes an auto-generated ESM module at `/mnt/mcp/<server>/index.mjs` callable from QuickJS (`qjs --std -m`) in a single turn:

```sh
qjs --std -m -e '
import peer from "/mnt/mcp/peer/index.mjs";
const tools = peer.listTools();
print(JSON.stringify({ count: tools.length }));
'
```

All calls stay subject to `kw_warden` taint rules and `ToolPassport` write fences.

## 3. Semantic Headless Browsing (`browserfs` v2)

Call `POST /api/browser?box=<box>` or MCP `browser_action`:

- Targets use semantic refs (`@e1`, `@e2`, ...) or CSS selectors.
- Every action returns `nextSnapshot` (`refs`, `snapshotText`, `url`, `title`) and projects to `/workspace/browser/snapshot.txt` and `/workspace/browser/refs.json`.
- Set `fidelity: "fast"` (default, text + `@e1..@eN` refs) or `fidelity: "visual"` (also captures PNG screenshot).
- All web reads stamp `UNTRUSTED_WEB` taint in the IFC lattice.

## 4. Verified Runs & Git Door

- Run proof-carrying CI verification: `POST https://spore.customer0.dev/api/verified-run` (or use `uses: acoyfellow/spore@main` via `action.yml`).
- Clone/push any box via standard Git: `git clone https://spore.customer0.dev/git/<box>.git`.
- Run shell commands via CLI: `npx --yes --package=github:acoyfellow/spore spore exec "uname -a" --box <box>`.
