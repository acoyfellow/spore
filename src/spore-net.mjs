export const SPORENET_MAGIC_0 = 0x53;
export const SPORENET_MAGIC_1 = 0x4e;
export const SPORENET_HEADER_BYTES = 14;
export const SPORENET_MAX_DGRAM_PAYLOAD = 1200;

export const SporeNetKind = Object.freeze({
  DGRAM_UNRELIABLE: 1,
  STREAM_RELIABLE: 2,
  HEARTBEAT: 3,
  WORLD_SNAPSHOT: 4,
});

export const SporeNetFlags = Object.freeze({
  DROP_IF_STALE: 1,
  BROADCAST: 2,
  GUEST_LINUX: 4,
});

const ENC = new TextEncoder();
const DEC = new TextDecoder();
const HTTPS = "https:" + String.fromCharCode(47, 47);

export function encodeDatagramFrame({
  kind = SporeNetKind.DGRAM_UNRELIABLE,
  flags = SporeNetFlags.DROP_IF_STALE | SporeNetFlags.BROADCAST,
  seq = 0,
  tsMs = Date.now(),
  peerSlot = 0,
  payload = new Uint8Array(0),
} = {}) {
  const bytes =
    payload instanceof Uint8Array
      ? payload
      : typeof payload === "string"
        ? ENC.encode(payload)
        : new Uint8Array(payload || 0);
  if (bytes.byteLength > SPORENET_MAX_DGRAM_PAYLOAD) {
    throw new Error(`Datagram payload ${bytes.byteLength} exceeds MTU cap ${SPORENET_MAX_DGRAM_PAYLOAD}`);
  }
  const out = new Uint8Array(SPORENET_HEADER_BYTES + bytes.byteLength);
  const view = new DataView(out.buffer);
  out[0] = SPORENET_MAGIC_0;
  out[1] = SPORENET_MAGIC_1;
  out[2] = kind & 0xff;
  out[3] = flags & 0xff;
  view.setUint32(4, seq >>> 0, false);
  view.setUint32(8, Number(tsMs) >>> 0, false);
  view.setUint16(12, peerSlot & 0xffff, false);
  out.set(bytes, SPORENET_HEADER_BYTES);
  return out;
}

export function decodeDatagramFrame(raw) {
  const bytes =
    raw instanceof Uint8Array
      ? raw
      : raw instanceof ArrayBuffer
        ? new Uint8Array(raw)
        : ArrayBuffer.isView(raw)
          ? new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
          : null;
  if (!bytes || bytes.byteLength < SPORENET_HEADER_BYTES) {
    return { ok: false, error: "FRAME_TOO_SHORT" };
  }
  if (bytes[0] !== SPORENET_MAGIC_0 || bytes[1] !== SPORENET_MAGIC_1) {
    return { ok: false, error: "BAD_MAGIC" };
  }
  const payload = bytes.subarray(SPORENET_HEADER_BYTES);
  if (payload.byteLength > SPORENET_MAX_DGRAM_PAYLOAD) {
    return { ok: false, error: "MTU_EXCEEDED" };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    ok: true,
    kind: bytes[2],
    flags: bytes[3],
    seq: view.getUint32(4, false),
    tsMs: view.getUint32(8, false),
    peerSlot: view.getUint16(12, false),
    payload,
  };
}

export function normalizeRoomName(raw) {
  const clean = String(raw || "lobby")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return clean || "lobby";
}

export async function buildIceConfig(env) {
  const iceServers = [{ urls: ["stun:stun.cloudflare.com:3478"] }];
  const turnId = String(env?.CF_TURN_TOKEN_ID || "").trim();
  const turnToken = String(env?.CF_TURN_API_TOKEN || "").trim();
  if (turnId && turnToken) {
    try {
      const res = await fetch(
        `${HTTPS}rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(turnId)}/credentials/generate-ice-servers`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${turnToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ ttl: 3600 }),
        }
      );
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
          return { ok: true, provider: "cloudflare-realtime-turn", iceServers: data.iceServers };
        }
      }
    } catch {}
  }
  return { ok: true, provider: "cloudflare-stun-default", iceServers };
}

export function createWebTransportAdapter(url, options = {}) {
  const supported = typeof globalThis.WebTransport === "function";
  let transport = null;
  let dgramWriter = null;
  let streamWriter = null;
  const dgramHandlers = new Set();
  const streamHandlers = new Set();

  return {
    transport: "webtransport-quic",
    supported,
    async connect() {
      if (!supported) {
        return { ok: false, fallback: "webrtc-datachannel+do-dgram", reason: "WebTransport unavailable in runtime" };
      }
      transport = new globalThis.WebTransport(url, options);
      await transport.ready;
      dgramWriter = transport.datagrams.writable.getWriter();
      const bidi = await transport.createBidirectionalStream();
      streamWriter = bidi.writable.getWriter();
      (async () => {
        const reader = transport.datagrams.readable.getReader();
        while (true) {
          const { value, done } = await reader.read();
          if (done) {break;}
          for (const fn of dgramHandlers) {fn(value);}
        }
      })().catch(() => {});
      (async () => {
        const reader = bidi.readable.getReader();
        while (true) {
          const { value, done } = await reader.read();
          if (done) {break;}
          for (const fn of streamHandlers) {fn(value);}
        }
      })().catch(() => {});
      return { ok: true, transport: "webtransport-quic" };
    },
    async sendDatagram(bytes) {
      if (!dgramWriter) {throw new Error("WebTransport datagram writer not connected");}
      const chunk = bytes instanceof Uint8Array ? bytes : ENC.encode(String(bytes || ""));
      await dgramWriter.write(chunk);
    },
    async sendStream(bytes) {
      if (!streamWriter) {throw new Error("WebTransport stream writer not connected");}
      const chunk = bytes instanceof Uint8Array ? bytes : ENC.encode(String(bytes || ""));
      await streamWriter.write(chunk);
    },
    onDatagram(fn) {
      dgramHandlers.add(fn);
      return () => dgramHandlers.delete(fn);
    },
    onStream(fn) {
      streamHandlers.add(fn);
      return () => streamHandlers.delete(fn);
    },
    close() {
      try {
        transport?.close();
      } catch {}
    },
  };
}

export class SporeNetRoom {
  constructor({
    roomName = "lobby",
    ctx = null,
    maxAgeMs = 250,
    maxBufferedBytes = 32768,
    maxQueueLen = 128,
    now = () => Date.now(),
  } = {}) {
    this.roomName = normalizeRoomName(roomName);
    this.ctx = ctx;
    this.maxAgeMs = Math.max(20, Number(maxAgeMs) || 250);
    this.maxBufferedBytes = Math.max(2048, Number(maxBufferedBytes) || 32768);
    this.maxQueueLen = Math.max(16, Number(maxQueueLen) || 128);
    this.now = now;
    this.peers = new Map();
    this.socketToPeerId = new WeakMap();
    this.nextSlot = 1;
    this.guestDgramInbox = [];
    this.guestDgramOutbox = [];
    this.guestStreamInbox = [];
    this.guestStreamOutbox = [];
    this.counters = {
      dgramsIn: 0,
      dgramsOut: 0,
      httpDgramsIn: 0,
      droppedStale: 0,
      droppedBackpressure: 0,
      droppedInvalid: 0,
      streamsIn: 0,
      streamsOut: 0,
      webrtcSignals: 0,
      guestDgramsIn: 0,
      guestDgramsOut: 0,
    };
    this.sql = ctx?.storage?.sql || null;
    this.initStorage();
  }

  initStorage() {
    if (!this.sql) {return;}
    try {
      this.sql.exec("CREATE TABLE IF NOT EXISTS sporenet_state (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
      const rows = this.sql.exec("SELECT v FROM sporenet_state WHERE k = 'snapshot'").toArray();
      if (rows.length > 0 && rows[0]?.v) {
        const snap = JSON.parse(String(rows[0].v));
        if (snap.roomName) {this.roomName = normalizeRoomName(snap.roomName);}
        if (snap.counters && typeof snap.counters === "object") {
          this.counters = { ...this.counters, ...snap.counters };
        }
        if (Array.isArray(snap.guestDgramInbox)) {this.guestDgramInbox = snap.guestDgramInbox;}
        if (Array.isArray(snap.guestDgramOutbox)) {this.guestDgramOutbox = snap.guestDgramOutbox;}
        if (Array.isArray(snap.guestStreamInbox)) {this.guestStreamInbox = snap.guestStreamInbox;}
        if (Array.isArray(snap.guestStreamOutbox)) {this.guestStreamOutbox = snap.guestStreamOutbox;}
      }
    } catch {}
  }

  persistState() {
    if (!this.sql) {return;}
    try {
      const payload = JSON.stringify({
        roomName: this.roomName,
        counters: this.counters,
        guestDgramInbox: this.guestDgramInbox,
        guestDgramOutbox: this.guestDgramOutbox,
        guestStreamInbox: this.guestStreamInbox,
        guestStreamOutbox: this.guestStreamOutbox,
      });
      this.sql.exec(
        "INSERT INTO sporenet_state (k, v) VALUES ('snapshot', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
        payload
      );
    } catch {}
  }

  allocatePeerSlot() {
    const slot = this.nextSlot;
    this.nextSlot = this.nextSlot >= 65530 ? 1 : this.nextSlot + 1;
    return slot;
  }

  rehydratePeers() {
    if (!this.ctx || typeof this.ctx.getWebSockets !== "function") {return;}
    const sockets = this.ctx.getWebSockets();
    for (const ws of sockets) {
      if (this.socketToPeerId.has(ws)) {continue;}
      if (typeof ws.deserializeAttachment !== "function") {continue;}
      const meta = ws.deserializeAttachment();
      if (!meta || meta.kind !== "sporenet-mp" || !meta.peerId) {continue;}
      const peerSlot = Number(meta.peerSlot) || this.allocatePeerSlot();
      if (peerSlot >= this.nextSlot) {this.nextSlot = peerSlot + 1;}
      this.peers.set(meta.peerId, {
        peerId: meta.peerId,
        peerSlot,
        name: String(meta.name || meta.peerId),
        socket: ws,
        joinedAt: Number(meta.joinedAt) || this.now(),
        lastSeq: 0,
      });
      this.socketToPeerId.set(ws, meta.peerId);
    }
  }

  listPeers() {
    this.rehydratePeers();
    return [...this.peers.values()].map((p) => ({
      peerId: p.peerId,
      peerSlot: p.peerSlot,
      name: p.name,
      joinedAt: p.joinedAt,
      lastSeq: p.lastSeq,
    }));
  }

  stats() {
    this.rehydratePeers();
    return {
      ok: true,
      room: this.roomName,
      transports: {
        udpPeerPlane: "webrtc-datachannel(ordered=false,maxRetransmits=0)",
        udpDoPlane: "do-dgram-binary-14b+http3-burst",
        tcpPlane: "hibernatable-websocket",
        quicNative: "webtransport-adapter-ready",
      },
      peerCount: this.peers.size,
      peers: this.listPeers(),
      queues: {
        guestDgramInbox: this.guestDgramInbox.length,
        guestDgramOutbox: this.guestDgramOutbox.length,
        guestStreamInbox: this.guestStreamInbox.length,
        guestStreamOutbox: this.guestStreamOutbox.length,
      },
      counters: { ...this.counters },
    };
  }

  pushBounded(arr, item) {
    arr.push(item);
    if (arr.length > this.maxQueueLen) {
      arr.splice(0, arr.length - this.maxQueueLen);
    }
  }

  safeSendJson(ws, obj) {
    try {
      ws.send(JSON.stringify(obj));
      return true;
    } catch {
      return false;
    }
  }

  safeSendBinary(ws, frameBytes, dropOnBackpressure = true) {
    if (dropOnBackpressure && typeof ws.bufferedAmount === "number" && ws.bufferedAmount > this.maxBufferedBytes) {
      this.counters.droppedBackpressure += 1;
      return false;
    }
    try {
      ws.send(frameBytes);
      return true;
    } catch {
      return false;
    }
  }

  attachSocket(serverSocket, { peerId = "", name = "", room = "" } = {}) {
    if (room) {this.roomName = normalizeRoomName(room);}
    const cleanPeerId =
      String(peerId || "")
        .trim()
        .replace(/[^a-zA-Z0-9_-]+/g, "")
        .slice(0, 32) || `p-${Math.random().toString(36).slice(2, 10)}`;
    const peerSlot = this.allocatePeerSlot();
    const peer = {
      peerId: cleanPeerId,
      peerSlot,
      name: String(name || cleanPeerId).slice(0, 32),
      socket: serverSocket,
      joinedAt: this.now(),
      lastSeq: 0,
    };
    const prev = this.peers.get(cleanPeerId);
    if (prev && prev.socket !== serverSocket) {
      try {
        prev.socket.close(1000, "replaced");
      } catch {}
    }
    this.peers.set(cleanPeerId, peer);
    this.socketToPeerId.set(serverSocket, cleanPeerId);

    const peerList = this.listPeers();
    this.safeSendJson(serverSocket, {
      type: "welcome",
      room: this.roomName,
      peerId: cleanPeerId,
      peerSlot,
      peers: peerList,
      capabilities: {
        webrtcUdp: true,
        doDgram: true,
        http3DgramBurst: true,
        wsTcpStream: true,
        webTransportAdapter: true,
        guestVfsPath: "/mnt/net",
      },
    });

    for (const other of this.peers.values()) {
      if (other.peerId === cleanPeerId) {continue;}
      this.safeSendJson(other.socket, {
        type: "peer_joined",
        room: this.roomName,
        peer: { peerId: peer.peerId, peerSlot: peer.peerSlot, name: peer.name },
        peers: peerList,
      });
    }
    return peer;
  }

  detachSocket(serverSocket) {
    this.rehydratePeers();
    let peerId = this.socketToPeerId.get(serverSocket);
    if (!peerId && typeof serverSocket?.deserializeAttachment === "function") {
      const meta = serverSocket.deserializeAttachment();
      if (meta && meta.kind === "sporenet-mp" && meta.peerId) {
        peerId = meta.peerId;
      }
    }
    if (!peerId) {return;}
    const peer = this.peers.get(peerId);
    if (peer) {
      this.peers.delete(peerId);
      const peerList = this.listPeers();
      for (const other of this.peers.values()) {
        this.safeSendJson(other.socket, {
          type: "peer_left",
          room: this.roomName,
          peerId,
          peers: peerList,
        });
      }
    }
  }

  handleWebSocketUpgrade(request, roomName = "") {
    if ((request.headers.get("upgrade") || "").toLowerCase() !== "websocket") {
      return Response.json(
        { ok: false, error: "WebSocket upgrade required on /ws/mp/:room" },
        { status: 426, headers: { upgrade: "websocket" } }
      );
    }
    const url = new URL(request.url);
    const room = normalizeRoomName(roomName || url.searchParams.get("room") || this.roomName);
    const peerId = url.searchParams.get("peer") || "";
    const name = url.searchParams.get("name") || peerId;

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    if (this.ctx && typeof this.ctx.acceptWebSocket === "function") {
      this.rehydratePeers();
      this.ctx.acceptWebSocket(server, [`sporenet:${room}`]);
      const peer = this.attachSocket(server, { peerId, name, room });
      if (typeof server.serializeAttachment === "function") {
        server.serializeAttachment({
          kind: "sporenet-mp",
          room,
          peerId: peer.peerId,
          peerSlot: peer.peerSlot,
          name: peer.name,
          joinedAt: peer.joinedAt,
        });
      }
    } else {
      server.accept();
      this.attachSocket(server, { peerId, name, room });
      server.addEventListener("message", (ev) => {
        this.handleSocketMessage(server, ev.data);
      });
      server.addEventListener("close", () => {
        this.detachSocket(server);
      });
      server.addEventListener("error", () => {
        this.detachSocket(server);
      });
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  resolvePeerForSocket(ws) {
    this.rehydratePeers();
    let peerId = this.socketToPeerId.get(ws);
    if (!peerId && typeof ws?.deserializeAttachment === "function") {
      const meta = ws.deserializeAttachment();
      if (meta && meta.kind === "sporenet-mp" && meta.peerId) {
        peerId = meta.peerId;
        this.socketToPeerId.set(ws, peerId);
        const existing = this.peers.get(peerId);
        if (existing) {existing.socket = ws;}
      }
    }
    return peerId ? this.peers.get(peerId) || null : null;
  }

  ingestDatagramFrame(rawBytes, senderPeer = null, source = "ws-binary") {
    this.rehydratePeers();
    const decoded = decodeDatagramFrame(rawBytes);
    if (!decoded.ok) {
      this.counters.droppedInvalid += 1;
      return { ok: false, dropped: true, reason: decoded.error };
    }
    this.counters.dgramsIn += 1;
    if (source === "http3-burst") {this.counters.httpDgramsIn += 1;}

    if (senderPeer && decoded.seq > 0) {
      if (decoded.seq <= senderPeer.lastSeq) {
        this.counters.droppedStale += 1;
        return { ok: true, dropped: true, reason: "STALE_SEQ", seq: decoded.seq };
      }
      senderPeer.lastSeq = decoded.seq;
    }

    if (decoded.flags & SporeNetFlags.DROP_IF_STALE) {
      const nowLow = this.now() >>> 0;
      const ageMs = (nowLow - decoded.tsMs) >>> 0;
      if (ageMs > this.maxAgeMs && ageMs < 600_000) {
        this.counters.droppedStale += 1;
        return { ok: true, dropped: true, reason: "STALE_AGE", ageMs };
      }
    }

    const peerSlot = senderPeer ? senderPeer.peerSlot : decoded.peerSlot;
    const outbound = encodeDatagramFrame({
      kind: decoded.kind,
      flags: decoded.flags,
      seq: decoded.seq,
      tsMs: decoded.tsMs,
      peerSlot,
      payload: decoded.payload,
    });

    this.pushBounded(this.guestDgramInbox, {
      seq: decoded.seq,
      tsMs: decoded.tsMs,
      peerSlot,
      fromPeer: senderPeer ? senderPeer.peerId : `slot-${peerSlot}`,
      source,
      text: DEC.decode(decoded.payload),
      bytes: decoded.payload.byteLength,
    });

    let delivered = 0;
    for (const target of this.peers.values()) {
      if (senderPeer && target.peerId === senderPeer.peerId) {continue;}
      if (this.safeSendBinary(target.socket, outbound, true)) {
        delivered += 1;
        this.counters.dgramsOut += 1;
      }
    }
    this.persistState();
    return { ok: true, dropped: false, seq: decoded.seq, peerSlot, delivered, bytes: decoded.payload.byteLength };
  }

  handleSocketMessage(ws, message) {
    const peer = this.resolvePeerForSocket(ws);
    if (!peer) {return;}

    if (message instanceof ArrayBuffer || ArrayBuffer.isView(message)) {
      this.ingestDatagramFrame(message, peer, "ws-binary");
      return;
    }

    let msg;
    try {
      msg = JSON.parse(String(message || ""));
    } catch {
      this.counters.droppedInvalid += 1;
      this.persistState();
      return;
    }

    const type = String(msg?.type || "");
    if (type === "rtc_offer" || type === "rtc_answer" || type === "rtc_ice") {
      this.counters.webrtcSignals += 1;
      const targetId = String(msg.to || "");
      const target = this.peers.get(targetId);
      if (target) {
        this.safeSendJson(target.socket, {
          type,
          from: peer.peerId,
          to: targetId,
          sdp: msg.sdp,
          candidate: msg.candidate,
        });
      }
      this.persistState();
      return;
    }

    if (type === "stream" || type === "chat" || type === "checkpoint") {
      this.counters.streamsIn += 1;
      const envelope = {
        type: "stream",
        channel: type,
        from: peer.peerId,
        peerSlot: peer.peerSlot,
        seq: Number(msg.seq || 0),
        ts: this.now(),
        payload: msg.payload ?? msg.text ?? "",
      };
      this.pushBounded(this.guestStreamInbox, envelope);
      const targetId = msg.to ? String(msg.to) : "";
      for (const other of this.peers.values()) {
        if (targetId && other.peerId !== targetId) {continue;}
        if (!targetId && other.peerId === peer.peerId) {continue;}
        if (this.safeSendJson(other.socket, envelope)) {
          this.counters.streamsOut += 1;
        }
      }
      this.persistState();
      return;
    }

    if (type === "ping") {
      this.safeSendJson(ws, { type: "pong", t: msg.t || 0, serverTs: this.now() });
    }
  }

  async handleHttpDatagram(request, roomName = "") {
    this.rehydratePeers();
    if (roomName) {this.roomName = normalizeRoomName(roomName);}
    const ct = (request.headers.get("content-type") || "").toLowerCase();
    let frameBytes;
    const senderId = request.headers.get("x-spore-peer") || "";
    const senderPeer = senderId ? this.peers.get(senderId) || null : null;

    if (ct.includes("application/octet-stream")) {
      const buf = new Uint8Array(await request.arrayBuffer());
      frameBytes = buf;
    } else {
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return Response.json({ ok: false, error: "Invalid datagram body" }, { status: 400 });
      }
      const seq = Number(body.seq || Date.now() & 0xfffffff);
      const tsMs = Number(body.tsMs || this.now());
      const payloadStr = typeof body.payload === "string" ? body.payload : JSON.stringify(body.payload ?? "");
      try {
        frameBytes = encodeDatagramFrame({
          kind: SporeNetKind.DGRAM_UNRELIABLE,
          flags: SporeNetFlags.DROP_IF_STALE | SporeNetFlags.BROADCAST,
          seq,
          tsMs,
          peerSlot: senderPeer ? senderPeer.peerSlot : Number(body.peerSlot || 0),
          payload: payloadStr,
        });
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 400 });
      }
    }

    const res = this.ingestDatagramFrame(frameBytes, senderPeer, "http3-burst");
    return Response.json({ ...res, room: this.roomName }, { status: res.ok ? 200 : 400 });
  }

  guestSendDatagram(text) {
    this.rehydratePeers();
    const clean = String(text || "").trim();
    if (!clean) {return { ok: false, delivered: 0 };}
    const seq = this.counters.guestDgramsOut + 1;
    const tsMs = this.now();
    const frame = encodeDatagramFrame({
      kind: SporeNetKind.WORLD_SNAPSHOT,
      flags: SporeNetFlags.BROADCAST | SporeNetFlags.GUEST_LINUX,
      seq,
      tsMs,
      peerSlot: 0,
      payload: clean.slice(0, SPORENET_MAX_DGRAM_PAYLOAD),
    });
    this.counters.guestDgramsOut += 1;
    this.pushBounded(this.guestDgramOutbox, { seq, tsMs, text: clean, bytes: frame.byteLength });
    let delivered = 0;
    for (const target of this.peers.values()) {
      if (this.safeSendBinary(target.socket, frame, true)) {
        delivered += 1;
        this.counters.dgramsOut += 1;
      }
    }
    this.persistState();
    return { ok: true, seq, delivered, bytes: frame.byteLength };
  }

  guestReadDatagrams() {
    const rows = this.guestDgramInbox.splice(0, this.guestDgramInbox.length);
    this.counters.guestDgramsIn += rows.length;
    this.persistState();
    return rows;
  }

  guestSendStream(text) {
    this.rehydratePeers();
    const clean = String(text || "").trim();
    if (!clean) {return { ok: false, delivered: 0 };}
    const envelope = {
      type: "stream",
      channel: "guest-linux",
      from: "linux-guest",
      peerSlot: 0,
      ts: this.now(),
      payload: clean,
    };
    this.pushBounded(this.guestStreamOutbox, envelope);
    let delivered = 0;
    for (const target of this.peers.values()) {
      if (this.safeSendJson(target.socket, envelope)) {
        delivered += 1;
        this.counters.streamsOut += 1;
      }
    }
    this.persistState();
    return { ok: true, delivered };
  }

  guestReadStreams() {
    const rows = this.guestStreamInbox.splice(0, this.guestStreamInbox.length);
    this.persistState();
    return rows;
  }
}
