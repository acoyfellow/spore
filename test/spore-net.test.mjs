import assert from "node:assert/strict";
import test from "node:test";
import { VALID_IMAGES } from "../src/box-registry.mjs";
import { SHOWCASE_PUBLIC_BOXES } from "../src/community.mjs";
import { NetVfs } from "../src/net-vfs.mjs";
import { buildRuntimeStarterFiles } from "../src/spores/runtime-seed-files.mjs";
import {
  SPORENET_HEADER_BYTES,
  SPORENET_MAX_DGRAM_PAYLOAD,
  SporeNetFlags,
  SporeNetKind,
  SporeNetRoom,
  buildIceConfig,
  createWebTransportAdapter,
  decodeDatagramFrame,
  encodeDatagramFrame,
} from "../src/spore-net.mjs";
import { buildLabSeedFiles } from "../src/spores/lab-seed-files.mjs";

function makeFakeSocket() {
  const sent = [];
  return {
    sent,
    bufferedAmount: 0,
    closed: false,
    send(data) {
      sent.push(data);
    },
    close() {
      this.closed = true;
    },
  };
}

test("SporeNet binary datagram framing round-trips 14-byte header and enforces 1200B MTU", () => {
  const frame = encodeDatagramFrame({
    kind: SporeNetKind.DGRAM_UNRELIABLE,
    flags: SporeNetFlags.DROP_IF_STALE | SporeNetFlags.BROADCAST,
    seq: 42,
    tsMs: 123456,
    peerSlot: 7,
    payload: "pos:10,20",
  });
  assert.equal(frame.byteLength, SPORENET_HEADER_BYTES + 9);
  const decoded = decodeDatagramFrame(frame);
  assert.equal(decoded.ok, true);
  assert.equal(decoded.seq, 42);
  assert.equal(decoded.tsMs, 123456);
  assert.equal(decoded.peerSlot, 7);
  assert.equal(new TextDecoder().decode(decoded.payload), "pos:10,20");

  assert.throws(() => encodeDatagramFrame({ payload: new Uint8Array(SPORENET_MAX_DGRAM_PAYLOAD + 1) }), /MTU cap/);
  assert.equal(decodeDatagramFrame(new Uint8Array([0, 1, 2])).ok, false);
});

test("SporeNetRoom routes WebRTC SDP/ICE signals, drops stale/backpressured UDP datagrams, and delivers reliable WS streams", () => {
  const clock = 10_000;
  const room = new SporeNetRoom({ roomName: "arena-1", maxAgeMs: 200, maxBufferedBytes: 1024, now: () => clock });
  const sockA = makeFakeSocket();
  const sockB = makeFakeSocket();

  room.attachSocket(sockA, { peerId: "alice", name: "Alice" });
  room.attachSocket(sockB, { peerId: "bob", name: "Bob" });

  room.handleSocketMessage(sockA, JSON.stringify({ type: "rtc_offer", to: "bob", sdp: { type: "offer", sdp: "v=0" } }));
  const bobOffer = sockB.sent.map((x) => (typeof x === "string" ? JSON.parse(x) : null)).find((m) => m?.type === "rtc_offer");
  assert.equal(bobOffer?.from, "alice");
  assert.equal(room.counters.webrtcSignals, 1);

  const freshFrame = encodeDatagramFrame({ seq: 5, tsMs: clock - 10, peerSlot: 1, payload: "tick-5" });
  room.handleSocketMessage(sockA, freshFrame);
  assert.equal(room.counters.dgramsIn, 1);
  assert.equal(room.counters.dgramsOut, 1);

  const staleSeqFrame = encodeDatagramFrame({ seq: 3, tsMs: clock, peerSlot: 1, payload: "tick-3" });
  room.handleSocketMessage(sockA, staleSeqFrame);
  assert.equal(room.counters.droppedStale, 1);

  const staleAgeFrame = encodeDatagramFrame({ seq: 6, tsMs: clock - 500, peerSlot: 1, payload: "old-6" });
  room.handleSocketMessage(sockA, staleAgeFrame);
  assert.equal(room.counters.droppedStale, 2);

  sockB.bufferedAmount = 8192;
  const backpressuredFrame = encodeDatagramFrame({ seq: 7, tsMs: clock, peerSlot: 1, payload: "bp-7" });
  room.handleSocketMessage(sockA, backpressuredFrame);
  assert.equal(room.counters.droppedBackpressure, 1);

  sockB.bufferedAmount = 0;
  room.handleSocketMessage(sockA, JSON.stringify({ type: "stream", payload: "reliable-hello", seq: 8 }));
  const bobStream = sockB.sent.map((x) => (typeof x === "string" ? JSON.parse(x) : null)).find((m) => m?.type === "stream");
  assert.equal(bobStream?.payload, "reliable-hello");
});

test("NetVfs exposes /mnt/net/{dgram,stream,peers,stats,room,outbox} for Linux 7.3 guest POSIX I/O", () => {
  const room = new SporeNetRoom({ roomName: "vfs-room" });
  const sock = makeFakeSocket();
  room.attachSocket(sock, { peerId: "p1" });
  room.ingestDatagramFrame(encodeDatagramFrame({ seq: 1, tsMs: Date.now(), payload: "input:jump" }), room.peers.get("p1"));
  room.handleSocketMessage(sock, JSON.stringify({ type: "stream", payload: "chat:hi" }));

  const vfs = new NetVfs({ room });
  const entries = new Set(vfs.readdir("/").map((e) => e.name));
  assert.ok(entries.has("dgram") && entries.has("stream") && entries.has("stats"));

  const rd = vfs.open("/dgram", {});
  const dgramText = new TextDecoder().decode(rd.read(0, 4096));
  rd.close();
  assert.match(dgramText, /input:jump/);

  const wr = vfs.open("/dgram", { write: true });
  wr.write(0, new TextEncoder().encode("world:tick=99\n"));
  wr.close();
  assert.equal(room.counters.guestDgramsOut, 1);
  assert.ok(sock.sent.some((m) => m instanceof Uint8Array));

  const wrStream = vfs.open("/stream", { write: true });
  wrStream.write(0, new TextEncoder().encode("checkpoint:99\n"));
  wrStream.close();
  assert.ok(sock.sent.some((m) => typeof m === "string" && m.includes("checkpoint:99")));
});

test("WebTransport adapter, ICE config fallback, and /app/sporenet seed files are valid", async () => {
  const ice = await buildIceConfig({});
  assert.equal(ice.ok, true);
  assert.ok(Array.isArray(ice.iceServers) && ice.iceServers.length >= 1);

  const wt = createWebTransportAdapter("https://spore.example/wt/room");
  assert.equal(wt.transport, "webtransport-quic");
  if (!wt.supported) {
    const res = await wt.connect();
    assert.equal(res.ok, false);
    assert.equal(res.fallback, "webrtc-datachannel+do-dgram");
  }

  const seeds = buildLabSeedFiles("sporenet");
  assert.ok(seeds && seeds["index.html"] && seeds["game_server.c"] && seeds["run.sh"]);
  assert.match(seeds["game_server.c"], /\/mnt\/net\/dgram/);
  assert.match(seeds["index.html"], /ordered:\s*false,\s*maxRetransmits:\s*0/);

  assert.equal(VALID_IMAGES.has("multiplayer"), true);
  assert.equal(SHOWCASE_PUBLIC_BOXES.some((b) => b.name === "sporenet" && b.image === "multiplayer"), true);
  const starter = buildRuntimeStarterFiles({ name: "my-arena", runtime: "linux-do", image: "multiplayer" });
  assert.ok(starter["game_server.c"] && starter["index.html"] && starter["run.sh"]);
  assert.match(starter["index.html"], /my-arena/);
});
