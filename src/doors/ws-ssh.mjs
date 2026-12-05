import { Effect } from "effect";
import { makeSporeBoxLayer } from "../core/live.mjs";
import { runSporeOperation } from "../core/service.mjs";
import { sanitizeBoxName } from "../shell.mjs";

export function parseWsFrame(raw) {
  const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
  const trimmed = text.trim();
  if (!trimmed) {return { kind: "noop" };}
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object") {
        if (typeof parsed.op === "string") {
          return { kind: "op", id: parsed.id ?? null, op: parsed.op, input: parsed.input || {} };
        }
        if (typeof parsed.cmd === "string") {
          return {
            kind: "op",
            id: parsed.id ?? null,
            op: "exec",
            input: {
              cmd: parsed.cmd,
              ...(parsed.shadow ? { shadow: true } : {}),
              ...(parsed.cwd ? { cwd: parsed.cwd } : {}),
            },
          };
        }
      }
    } catch {}
  }
  if (trimmed === "exit" || trimmed === "logout" || trimmed === ":quit") {
    return { kind: "exit" };
  }
  if (trimmed === ":bins") {return { kind: "op", id: null, op: "bins_status", input: {} };}
  if (trimmed === ":spores") {return { kind: "op", id: null, op: "list_spores", input: {} };}
  if (trimmed === ":diff") {return { kind: "op", id: null, op: "repo_diff", input: {} };}
  if (trimmed === ":reset") {return { kind: "op", id: null, op: "reset", input: { wipe: false } };}
  if (trimmed === ":wipe") {return { kind: "op", id: null, op: "reset", input: { wipe: true } };}
  if (trimmed.startsWith(":mount ")) {
    const parts = trimmed.slice(7).trim().split(/\s+/);
    return {
      kind: "op",
      id: null,
      op: "mount_repo",
      input: { repo: parts[0], ...(parts[1] ? { ref: parts[1] } : {}) },
    };
  }
  return { kind: "op", id: null, op: "exec", input: { cmd: trimmed } };
}

function formatRawResult(op, result) {
  const body = result?.body;
  if (typeof body === "string") {return body;}
  if (op === "exec" && body && typeof body === "object") {
    const chunks = [];
    if (body.stdout) {chunks.push(String(body.stdout).replace(/\n$/, ""));}
    if (body.stderr) {chunks.push(String(body.stderr).replace(/\n$/, ""));}
    if (body.error) {chunks.push(`error: ${body.error}`);}
    return chunks.join("\n");
  }
  return JSON.stringify(body, null, 2);
}

export function handleWsUpgrade(request, env, url) {
  const upgrade = request.headers.get("upgrade") || "";
  const box = sanitizeBoxName(url.searchParams.get("box"));
  const format = url.searchParams.get("format") === "raw" ? "raw" : "json";

  if (upgrade.toLowerCase() !== "websocket") {
    return Response.json(
      {
        ok: true,
        protocol: "spore-ws-v1",
        box,
        wsUrl: `${url.origin.replace(/^http/, "ws")}/ws?box=${encodeURIComponent(box)}`,
        rawUrl: `${url.origin.replace(/^http/, "ws")}/ws?box=${encodeURIComponent(box)}&format=raw`,
        cli: `node bin/spore.mjs ssh ${box} --url ${url.origin}`,
        hint: "Connect with WebSocket upgrade for an interactive shell over the Effect v4 SporeBox core.",
      },
      { status: 426, headers: { upgrade: "websocket" } }
    );
  }

  const pair = new WebSocketPair();
  const client = pair[0];
  const server = pair[1];
  const layer = makeSporeBoxLayer({ env, box });

  server.accept();

  if (format === "raw") {
    server.send(`spore@${box} (linux 7.3 wasm · effect-v4 core · type 'exit' to close)\n`);
  } else {
    server.send(
      JSON.stringify({
        type: "ready",
        protocol: "spore-ws-v1",
        core: "effect-v4",
        box,
      })
    );
  }

  let queue = Promise.resolve();

  server.addEventListener("message", (event) => {
    queue = queue.then(async () => {
      const frame = parseWsFrame(event.data);
      if (frame.kind === "noop") {return;}
      if (frame.kind === "exit") {
        if (format === "raw") {server.send("logout\n");}
        else {server.send(JSON.stringify({ type: "exit", box }));}
        server.close(1000, "exit");
        return;
      }
      try {
        const result = await Effect.runPromise(
          runSporeOperation(frame.op, frame.input).pipe(Effect.provide(layer))
        );
        if (format === "raw") {
          const out = formatRawResult(frame.op, result);
          if (out) {server.send(out + "\n");}
        } else {
          server.send(
            JSON.stringify({
              type: "result",
              id: frame.id,
              op: frame.op,
              status: result.status,
              body: result.body,
            })
          );
        }
      } catch (error) {
        const message = String(error?.message || error);
        if (format === "raw") {
          server.send(`error: ${message}\n`);
        } else {
          server.send(
            JSON.stringify({
              type: "error",
              id: frame.id,
              op: frame.op,
              error: message,
            })
          );
        }
      }
    });
  });

  return new Response(null, { status: 101, webSocket: client });
}
