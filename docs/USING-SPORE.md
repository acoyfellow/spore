# Using Spore

A Spore is a single Cloudflare Durable Object that acts as a Git repo (`/workspace`), a Linux 7.3 (`aarch64`) machine, a live preview, and an MCP/HTTP endpoint.

---

## 1. Creating a Spore (`/new`)

The `/new` page has **two separate flows** with **two separate submit buttons**:

### A. Import an existing GitHub repo into `/workspace`
Use the top card (**Import from GitHub (public or private)**):
1. Enter `owner/repo` or a GitHub URL (branch, `/tree/subdir`, or `/pull/N` all work).
2. Optionally set a monorepo `subdir`, custom spore name, or in-memory GitHub token for private repos.
3. Click **`Import into Private Spore →`** inside that card.

This pulls the repo's files into `/workspace` in a new private Spore and opens the workbench.

### B. Create a fresh starter Spore
Use the lower form (**Name & visibility**, **Runtime**, **Starter template**, **Mounts & add-ons**):
1. Pick a name, visibility, runtime (default: Linux 7.3 DO), and optional add-ons (`/mnt/r2 Storage`, `Cloudflare Docs MCP`, `Lazy Git Repo`, `Pre-warm Tools`).
2. Click **`Create Box`** at the bottom.

> **Common gotcha:** Filling in the top GitHub input and then clicking **`Create Box`** at the bottom ignores the GitHub input and creates a blank starter Spore (`spore.json`, `README.md`, `main.sh`, `index.html`). To import a GitHub repo, click **`Import into Private Spore →`** in the top card.

---

## 2. Two Ways to Use a GitHub Repo

| Goal | How | Where it appears |
| --- | --- | --- |
| **Full editable copy** (with GitHub diff/push back) | Top card on `/new` → **`Import into Private Spore →`** | `/workspace` (visible in the file tree) |
| **Zero-clone lazy mount** (0 bytes fetched until read, copy-on-write edits) | Via API (`POST /api/repo/mount?box=<name>`) or MCP (`mount_repo`) | `/repo` (browse/search from the terminal, inspect edits via `GET /api/repo/diff?box=<name>`) |

Note: The **`Lazy Git Repo`** checkbox on `/new` is a quick demo mount of `acoyfellow/spore` at `/repo`—not a custom repo input. To lazy-mount your own repo, call `POST /api/repo/mount?box=<name>` with `{"repo":"owner/repo"}` (or use MCP `mount_repo`).

---

## 3. What Runs Automatically vs. Manually

When you create a blank Linux 7.3 Spore, `/workspace` is seeded with four starter files:
- `spore.json` — runtime metadata
- `README.md` — quick reference
- `main.sh` — starter shell script (`uname -a` + `ls -la /workspace`)
- `index.html` — starter page for the live Display

**Does `main.sh` auto-run?**
**No.** `main.sh` is just a convenience script in `/workspace`. Editing or saving it does not execute it automatically.

- **To run `main.sh` (or any command):** open the terminal (`⌃\``) and run `sh main.sh` (or call `POST /api/exec?box=<name>` / MCP `exec`).
- **Live Vite HMR & instant Display (no dev-server container):**
  - Save a file in the browser editor, `git push`, write from the terminal, or let an agent edit over MCP — Spore broadcasts changes over WebSocket and hot-reloads modules in the live Display (`/apps/<handle>/<name>/`) without running a container or waiting on a build queue.
  - **Vite / TypeScript ESM apps** (`vite.config.*`, `index.html` + `src/*.ts|tsx`) resolve and transform on the fly straight from DO SQLite with live HMR.
  - **`index.html`** renders directly in Display; **`worker.js`** executes live inside an isolated Cloudflare Worker (`env.LOADER`).

---

## 4. Filesystem Layout Inside Linux 7.3

| Path | Backing store | Persistence |
| --- | --- | --- |
| `/workspace` | Durable Object SQLite (also the Git repo at `/<handle>/<name>.git`) | Persistent per Spore, shown in the file explorer |
| `/repo` | Lazy 9p GitHub mount (`POST /api/repo/mount`) | On-demand reads + copy-on-write overlay (`GET /api/repo/diff`) |
| `/mnt/r2` | Read/write 9p mount backed by the Spore's R2 prefix | Persistent across resets/reboots |
| `/mnt/mcp/<name>` | Plan 9 MCP filesystem mount (e.g. `/mnt/mcp/cfdocs`) | Live remote MCP tools/resources as files |
| `/opt/spore` | Lazy R2 static binary cache | `micropython`, `rg`, `esbuild`, `tcc`, `lua`, `janet`, `valkey`, `nats`, `typst`, `cadical`, `opa`, `semguard`, etc. |

---

## 5. Quick Terminal & Git Cheat Sheet

```sh
# Run your starter script
sh /workspace/main.sh

# From your local machine (or MCP mount_repo) — lazy-mount any public GitHub repo at /repo (0 clone)
curl -X POST "https://spore.customer0.dev/api/repo/mount?box=<spore-name>" \
  -H "content-type: application/json" \
  -d '{"repo":"owner/repo"}'
# Then inside the Linux shell:
ls /repo

# Persist files to R2
echo "hello" > /mnt/r2/note.txt
ls -la /mnt/r2
```

Push or pull `/workspace` over standard Git Smart HTTP:

```sh
git clone https://spore.customer0.dev/<handle>/<spore-name>.git
```

Connect an AI agent over Streamable HTTP MCP:

```text
https://spore.customer0.dev/mcp?box=<spore-name>
```

---

## 6. Crew Passports & Isolated App Origins

- **Crew Passports:** Enroll scoped agent tokens (`spk_...`) via `POST /api/crew/enroll` and issue time-bounded grants via `POST /api/crew/agents/:id/grants`. Both support `allowPaths` / `denyPaths` globs (deny-over-allow, `..` traversal rejected) and `shellless: true` (blocks `exec` with `403 FORBIDDEN_SHELLLESS_PASSPORT` while keeping `read_file`, `write_file`, `write_files`, and `git_commit`).
- **Isolated App Origins:** `/apps/<handle>/<name>/` runs inside a `sandbox` CSP so untrusted previews share no origin with `spore.customer0.dev`. Custom domains (e.g. `trycosmic.dev`, `code-vad-wasm.customer0.dev`) drop the `sandbox` CSP so `getUserMedia()`, `localStorage`, and `ServiceWorker` work normally.
