# spore

**Real Linux 7.x (`aarch64`) booting in ~21 ms inside a Cloudflare Durable Object.**

Powered by [`unkernel`](https://github.com/pithings/unkernel) (Linux compiled to WebAssembly + JSPI) running inside `workerd` — no containers, no VMs to schedule, and state stays warm in memory across requests.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/acoyfellow/spore)

**Live demo:** [spore.customer0.dev](https://spore.customer0.dev)

---

## Why spore?

- **~21 ms cold boot to `/init`** inside a single Cloudflare Durable Object (`Linux unkernel 7.3.4+ aarch64`).
- **Warm persistence across requests** — files written to `/tmp` stay alive while the Durable Object stays warm.
- **One isolated Linux box per `?box=<name>`** — give every user, chat session, or AI agent its own VM with a single URL parameter.
- **No dynamic Wasm compilation** — runs inside `workerd` with `memoryMiB: 64` and `jit: false`.
- **Tiny codebase** — ~250 lines of plain ESM (`src/index.mjs` + `src/shell.mjs`), zero framework dependencies.

---

## Quickstart (30 seconds)

```bash
git clone https://github.com/acoyfellow/spore.git
cd spore
npm install
npm run deploy
```

`npm install` automatically runs `scripts/prepare.mjs` to stage `vendor/unkernel.wasm` (11.3 MB raw / 4.4 MB gzipped) and its JS glue for `wrangler`.

To run locally first:

```bash
npm run dev
```

---

## Try it with `curl`

Replace `URL` with your deployed `*.workers.dev` URL (or `https://spore.customer0.dev`):

```bash
URL="https://spore.customer0.dev"

# 1. Cold boot and check kernel version
curl -s -X POST "$URL/api/exec?box=demo" \
  -H 'content-type: application/json' \
  -d '{"cmd":"uname -a"}'

# 2. Write a file in the warm VM
curl -s -X POST "$URL/api/exec?box=demo" \
  -H 'content-type: application/json' \
  -d '{"cmd":"echo spore-edge > /tmp/proof && cat /tmp/proof"}'

# 3. Read it back on the next request + check VM uptime
curl -s -X POST "$URL/api/exec?box=demo" \
  -H 'content-type: application/json' \
  -d '{"cmd":"cat /tmp/proof && cat /proc/uptime"}'

# 4. Inspect Durable Object VM status
curl -s "$URL/api/status?box=demo"
```

Observed output on Cloudflare's edge:

```json
{
  "ok": true,
  "exitCode": 0,
  "stdout": "Linux unkernel 7.3.4+ #61333373f687 Tue Nov 24 17:43:08 UTC 2026 aarch64 Linux\n",
  "execMs": 0,
  "coldBoot": true,
  "bootMs": 21,
  "commandsRun": 1
}
```

---

## Use from JavaScript / AI Agents

```js
async function execInBox(baseUrl, box, cmd) {
  const res = await fetch(`${baseUrl}/api/exec?box=${encodeURIComponent(box)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ cmd }),
  });
  return res.json();
}

const out = await execInBox("https://spore.customer0.dev", "agent-42", "ls -la /");
console.log(out.stdout);
```

---

## How it works

```text
HTTP Request (?box=agent-42)
   │
   ▼
Cloudflare Worker (src/index.mjs)
   │  env.SPORE.idFromName("agent-42")
   ▼
LinuxBox Durable Object
   │  createKernel({ kernel: unkernel.wasm, memoryMiB: 64, jit: false })
   ▼
Warm Linux 7.3 aarch64 VM in DO memory
   └─ Serialized command queue → stdout + exitCode JSON
```

---

## API

| Method | Path | Body / Params | Description |
| --- | --- | --- | --- |
| `GET` | `/` | `?box=name` | Built-in web terminal UI |
| `POST` | `/api/exec` | `?box=name`, `{"cmd":"..."}` | Run a shell command in the warm VM; boots on first call |
| `GET` | `/api/status` | `?box=name` | Return `{ booted, bootMs, uptimeMs, commandsRun, memoryMiB }` |
| `POST` | `/api/reset` | `?box=name` | Power off and reset the Durable Object VM |

---

## Requirements & Limits

- **Cloudflare Workers Paid plan** is required for Durable Objects with SQLite storage and the 4.4 MB gzipped Wasm bundle.
- **64 MiB guest RAM** (`MEMORY_MIB = 64` in `src/index.mjs`).
- **15 s command timeout** per `/api/exec` call (`EXEC_TIMEOUT_MS = 15000`).
- **Ephemeral filesystem** — state persists across warm requests inside the same Durable Object, and resets on `POST /api/reset` or DO eviction.
- **No outbound guest networking** inside the Wasm Linux VM by default.
- **No built-in auth** — put Cloudflare Access, a bearer token, or your own Worker middleware in front before exposing publicly.

---

## Credits & License

- Built on [`unkernel`](https://github.com/pithings/unkernel) by Pooya Parsa (`MIT AND GPL-2.0-only`).
- `spore` wrapper code is licensed under [MIT](./LICENSE).
