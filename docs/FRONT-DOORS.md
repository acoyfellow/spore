# Spore Front Doors & Effect v4 Core

Every way of driving a Spore Linux 7.3 Durable Object goes through **one shared Effect v4 core** (`src/core/`).

That keeps speed, safety (`kw_warden` + Sundog Warden), lazy 9p mounts (`/repo` + `/opt/spore`), and Ed25519 receipts identical across every interface — so agent cook-offs isolate **interface preference and ergonomics**, not backend performance differences.

## Architecture

```text
src/core/
  schema.mjs   — Effect v4 Schema definitions + SporeError (Data.TaggedError)
  service.mjs  — SporeBox Context.Service + 16 canonical operations + runSporeOperation
  live.mjs     — Single Effect Layer wired to LinuxBox Durable Object + R2 + SQLite
  openapi.mjs  — Effect v4 HttpApi + OpenApi.fromApi() -> live OpenAPI 3.1 + /api discovery

Thin front doors on top:
  Browser      — site/ (effect/ui + cloudterm) at /
  REST API     — /api/* + /api discovery + /openapi.json
  MCP          — /mcp (Streamable HTTP JSON-RPC, all 16 tools generated from Schema)
  WebSocket    — /ws?box=NAME (JSON frames or format=raw interactive terminal)
  CLI / SSH    — bin/spore.mjs (exec, ssh, mount, diff, bins, rewind, fork, race, receipts)
```

## The 5 Front Doors

### 1. Browser (`/`)
Open `https://spore.customer0.dev/`, pick any of the 11 spores, and run commands inside `cloudterm`. Click any starter command or type `exit` to return to the picker.

### 2. HTTP REST API (`/api` & `/openapi.json`)
Inspect all doors and operations:

```sh
curl -sS https://spore.customer0.dev/api
curl -sS https://spore.customer0.dev/openapi.json
```

Run a command (any of the 14 lazy R2 static aarch64 binaries in `/opt/spore` work immediately):

```sh
curl -sS -X POST "https://spore.customer0.dev/api/exec?box=demo" \
  -H "content-type: application/json" \
  -d '{"cmd":"micropython -c \"print(sum(x*x for x in range(10)))\""}'
```

### 3. Complete MCP (`/mcp`, 16 tools)
Point Claude Code, Pi, Cursor, or any Streamable HTTP MCP client at:

```json
{
  "mcpServers": {
    "spore": {
      "url": "https://spore.customer0.dev/mcp?box=demo"
    }
  }
}
```

All 16 tools are generated directly from `src/core/schema.mjs`:
`exec`, `eval_js`, `read_file`, `write_file`, `list_files`, `mount_repo`, `repo_diff`, `list_spores`, `bins_status`, `history`, `rewind`, `fork`, `race`, `receipts`, `amber`, `reset`.

### 4. Interactive WebSocket / SSH-style shell (`/ws` + `spore ssh`)
Open a live interactive terminal into any Durable Object box from your local terminal:

```sh
node bin/spore.mjs ssh demo --url https://spore.customer0.dev
```

Or connect with any raw WebSocket client:

```sh
websocat "wss://spore.customer0.dev/ws?box=demo&format=raw"
```

Shortcuts inside the interactive session: `:mount owner/repo`, `:diff`, `:bins`, `:spores`, `:reset`, `:wipe`, `exit`.

> **Honest note on raw TCP SSH vs. WebSocket SSH on Cloudflare Workers:** Standard Cloudflare Workers & Durable Objects support native full-duplex WebSockets (`wss://.../ws`) on every edge POP with zero add-ons, while raw inbound TCP on port 22 requires Cloudflare Spectrum (Enterprise) or a tunnel proxy. `bin/spore.mjs ssh` and `/ws?format=raw` give you an instant interactive terminal directly into the Durable Object over standard HTTPS/WSS.

### 5. CLI (`bin/spore.mjs`)
Every operation is one command away:

```sh
node bin/spore.mjs spores --url https://spore.customer0.dev
node bin/spore.mjs mount acoyfellow/spore --box demo --url https://spore.customer0.dev
node bin/spore.mjs exec "ls /repo" --box demo --url https://spore.customer0.dev
node bin/spore.mjs bins --box demo --url https://spore.customer0.dev
node bin/spore.mjs receipts --verify --box demo --url https://spore.customer0.dev
```

## Verifying Parity Across All Doors

Run the automated parity verifier against local dev or production:

```sh
node scripts/verify-doors.mjs http://127.0.0.1:8921
node scripts/verify-doors.mjs https://spore.customer0.dev
```

It writes a file via **MCP**, reads the exact same file via **REST**, **WebSocket/SSH**, and **CLI**, checks **OpenAPI 3.1** + **Browser 200**, and wipes the box when done.
