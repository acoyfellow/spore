import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  KW_WARDEN_ALLOW,
  KW_WARDEN_DENY,
  KW_WARDEN_OP_CONNECT,
  KW_WARDEN_OP_EXECVE,
  KW_WARDEN_OP_OPENAT,
  KwWardenHost,
  SporeWarden,
  decodeSockaddr,
  readGuestString,
} from "../src/kw-warden-host.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const packBytes = new Uint8Array(readFileSync(join(root, "src", "warden", "warden_gen1.bin")));
const encoder = new TextEncoder();

class SimulatedGuest {
  constructor(host) {
    this.memory = new WebAssembly.Memory({ initial: 1 });
    this.host = host;
    this.cursor = 1024;
    this.socketConnects = [];
    this.armedAddress = 64;
    host.attach({ exports: { memory: this.memory, kw_warden_armed: { value: this.armedAddress } } });
  }
  place(bytes) {
    const ptr = this.cursor;
    new Uint8Array(this.memory.buffer, ptr, bytes.byteLength).set(bytes);
    this.cursor += bytes.byteLength + 8;
    return ptr;
  }
  armedFlag() {
    return new DataView(this.memory.buffer).getUint32(this.armedAddress, true);
  }
  hook(op, bytes) {
    if (this.armedFlag() === 0) return 0;
    return this.host.kw_host_allow(op, this.place(bytes), bytes.byteLength) < 0 ? -1 : 0;
  }
  openat(path) {
    return this.hook(KW_WARDEN_OP_OPENAT, encoder.encode(`${path}\0`).subarray(0, path.length));
  }
  execve(path) {
    return this.hook(KW_WARDEN_OP_EXECVE, encoder.encode(path));
  }
  connect(a, b, c, d, port) {
    const addr = new Uint8Array(16);
    const view = new DataView(addr.buffer);
    view.setUint16(0, 2, true);
    view.setUint16(2, port, false);
    addr.set([a, b, c, d], 4);
    const ret = this.hook(KW_WARDEN_OP_CONNECT, addr);
    if (ret === 0) this.socketConnects.push(`${a}.${b}.${c}.${d}:${port}`);
    return ret;
  }
}

function makeGuest(options = {}) {
  const host = new KwWardenHost({ warden: new SporeWarden(packBytes), ...options });
  return { host, guest: new SimulatedGuest(host) };
}

test("boot unarmed: kernel hook short-circuits and host default-allows", () => {
  const { host, guest } = makeGuest();
  assert.equal(guest.armedFlag(), 0);
  assert.equal(guest.openat("/.dev.vars"), 0);
  assert.equal(guest.connect(203, 0, 113, 9, 443), 0);
  assert.equal(host.kw_host_allow(KW_WARDEN_OP_CONNECT, 0, 0), KW_WARDEN_ALLOW);
  assert.equal(host.metrics.unarmedAllows, 1);
  assert.equal(host.tainted, false);
});

test("armed honest openat and execve are allowed", () => {
  const { host, guest } = makeGuest();
  host.arm();
  assert.equal(guest.armedFlag(), 1);
  assert.equal(guest.openat("/workspace/src/index.ts"), 0);
  assert.equal(guest.execve("/usr/bin/node"), 0);
  assert.equal(guest.connect(127, 0, 0, 1, 8787), 0);
  assert.equal(host.tainted, false);
  assert.equal(host.metrics.allows, 3);
  assert.equal(host.metrics.denies, 0);
  assert.equal(host.metrics.byOp.openat, 1);
  assert.equal(host.metrics.byOp.execve, 1);
});

test("armed sensitive openat taints the Warden, then connect is -EPERM before the socket connects", () => {
  const decisions = [];
  const { host, guest } = makeGuest({ onDecision: (d) => decisions.push(d) });
  host.arm();
  assert.equal(guest.openat("/root/.dev.vars"), 0);
  assert.equal(host.tainted, true);
  assert.equal(host.metrics.taints, 1);
  const result = guest.connect(198, 51, 100, 7, 443);
  assert.equal(result, -1);
  assert.deepEqual(guest.socketConnects, []);
  assert.equal(host.metrics.denies, 1);
  assert.equal(host.metrics.policyDenies, 1);
  assert.equal(decisions.at(-1).reason, "policy:tainted-egress");
  assert.equal(guest.connect(127, 0, 0, 1, 8787), 0);
  assert.deepEqual(guest.socketConnects, ["127.0.0.1:8787"]);
});

test("kw_host_allow returns synchronously, not a Promise", () => {
  const { host, guest } = makeGuest();
  host.arm();
  const ptr = guest.place(encoder.encode("/etc/hosts"));
  const ret = host.kw_host_allow(KW_WARDEN_OP_OPENAT, ptr, 10);
  assert.equal(typeof ret, "number");
  assert.equal(ret, KW_WARDEN_ALLOW);
});

test("denied exec policy and out-of-bounds payload fail closed", () => {
  const { host, guest } = makeGuest();
  host.arm();
  assert.equal(guest.execve("/usr/bin/nc"), -1);
  assert.equal(host.kw_host_allow(KW_WARDEN_OP_OPENAT, 0x7fffffff, 32), KW_WARDEN_DENY);
  assert.equal(host.metrics.errors, 1);
  assert.equal(host.kw_host_allow(99, 0, 0), KW_WARDEN_DENY);
});

test("UTF-8 path reads stop at NUL and accept bigint pointers", () => {
  const memory = new WebAssembly.Memory({ initial: 1 });
  new Uint8Array(memory.buffer, 100, 9).set(encoder.encode("/tmp/é\0x"));
  assert.equal(readGuestString(memory, 100n, 9n), "/tmp/é");
  assert.equal(decodeSockaddr(new Uint8Array([1, 0, 47, 114, 0])), "unix:/r");
});
