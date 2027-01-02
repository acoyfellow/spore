import { pktLine } from "./git-smart-http.mjs";

const LIMITS = Object.freeze({ bodyBytes: 8 * 1024 * 1024, inflatedBytes: 32 * 1024 * 1024 });
const READY = `${pktLine("acknowledgments\n")}${pktLine("ready\n")}0001`;
const FULL_PACK_ONLY = /^(?:wait-for-done|sideband-all|shallow |deepen|filter |want-ref |packfile-uris )/;
const SECTIONS = ["packfile\n", "shallow-info\n", "wanted-refs\n", "packfile-uris\n"].map((name) => pktLine(name));
const PEEK_BYTES = Math.max(...SECTIONS.map((line) => line.length));

async function readBytes(stream, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.byteLength;
    if (size > limit) {throw new RangeError("The Git fetch request is too large");}
    chunks.push(chunk);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

function readLines(bytes) {
  const text = new TextDecoder("latin1").decode(bytes);
  const lines = new Set();
  let offset = 0;
  while (offset + 4 <= text.length) {
    const size = Number.parseInt(text.slice(offset, offset + 4), 16);
    if (!(size >= 0) || offset + size > text.length) {break;}
    if (size > 4) {lines.add(text.slice(offset + 4, offset + size).trimEnd());}
    offset += Math.max(size, 4);
  }
  return lines;
}

export async function readFetchRequest(request, limits = LIMITS) {
  const body = await readBytes(request.body, limits.bodyBytes);
  const isGzip = /^(?:x-)?gzip$/i.test(request.headers.get("content-encoding") || "");
  const plain = isGzip ? await readBytes(new Blob([body]).stream().pipeThrough(new DecompressionStream("gzip")), limits.inflatedBytes) : body;
  const lines = readLines(plain);
  const isFetch = lines.has("command=fetch");
  const readOids = (name) => [...lines].flatMap((line) => new RegExp(`^${name} ([0-9a-f]{40})$`).exec(line)?.[1] ?? []);
  const wants = readOids("want");
  const haves = readOids("have");
  const canRepack = isFetch && wants.length > 0 && ![...lines].some((line) => FULL_PACK_ONLY.test(line));
  return { body, wants, haves, canRepack, canTrim: canRepack && haves.length > 0, isOpen: isFetch && !lines.has("done") && !lines.has("wait-for-done") };
}

export async function acknowledgeFetch(response, { isOpen }) {
  if (!isOpen || !response.ok || !response.body) {return response;}
  const reader = response.body.getReader();
  const held = [];
  let size = 0;
  let isDone = false;
  while (size < PEEK_BYTES && !isDone) {
    const { done, value } = await reader.read();
    isDone = done;
    if (value) {
      held.push(value);
      size += value.byteLength;
    }
  }
  const start = new TextDecoder("latin1").decode(await new Blob(held).slice(0, PEEK_BYTES).arrayBuffer());
  const headers = new Headers(response.headers);
  const init = { status: response.status, headers };
  if (SECTIONS.some((line) => start.startsWith(line))) {
    headers.delete("content-length");
    held.unshift(new TextEncoder().encode(READY));
  }
  return new Response(new ReadableStream({
    async pull(controller) {
      if (held.length > 0) {
        controller.enqueue(held.shift());
        return;
      }
      const { done, value } = await reader.read();
      if (done) {controller.close();} else {controller.enqueue(value);}
    },
    cancel: (reason) => reader.cancel(reason),
  }), init);
}
