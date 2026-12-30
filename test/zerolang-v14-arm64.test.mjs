import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, mkdtempSync, readFileSync, rmSync, statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {ZERO, ZERO_ASSETS, ZERO_VERSION, ZERO_TARGETS, ZERO_LEAF_HEX, ZERO_ARM64_LEAF_HEX, ZERO_ARM64_TRAP_HEX, ZERO_ARM64_TRAP_BYTES, ZERO_ARM64_TRAP_OFFSET, ZERO_VERIFY, ZERO_VERIFY_ARM64, zeroAsset, zeroReleaseUrl, loadZero} from '../src/zerolang.mjs';

const CHECKSUMS = {
  'zero-darwin-arm64': '5a2090a4e52fc9c80a8043645b8671cf3de8993b00b18f2c278399ac63f1b4e4',
  'zero-linux-arm64': '45d9e0a9e60328d56318aa46d7a2b1710d2575d575387888bfb17a8aef43fa4f',
  'zero-linux-musl-arm64': '137b8697325fb1e193bf4c221b9d32dd5954f1f77d2a610f250cf70997ceafba',
  'zero-linux-x64': 'f989d79df1d823530637db9dd826937a0de7966a74ad661dda138ae88aff3729',
};
const CANDIDATES = [process.env.ZERO_BIN, '/tmp/zero-v14-verify/zero-darwin-arm64', join(process.cwd(), 'zero-darwin-arm64')].filter(Boolean);
const ZERO_BIN = CANDIDATES.find(path => existsSync(path));
const SKIP = ZERO_BIN ? false : 'no pinned Zero v0.21.0 binary on this host';
const ASSET = ZERO_BIN ? Object.keys(CHECKSUMS).find(name => ZERO_BIN.endsWith(name)) : null;

function parseJson(text) {
  const trimmed = String(text || '').trim();
  try {return JSON.parse(trimmed);} catch {}
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) {return JSON.parse(trimmed.slice(start, end + 1));}
  throw new Error('Zero emitted no JSON');
}

function zero(args) {
  const r = spawnSync(ZERO_BIN, args, {encoding: 'utf8', timeout: 120000, env: {PATH: '/usr/bin:/bin', LANG: 'C'}});
  if (r.error) {throw r.error;}
  return {status: r.status, body: parseJson(r.stdout || r.stderr)};
}

test('Zero v0.21.0 pins four release assets by size and SHA-256', () => {
  assert.equal(ZERO_VERSION, '0.21.0');
  assert.equal(ZERO.version, '0.21.0');
  assert.deepEqual(Object.keys(ZERO_ASSETS).sort(), Object.keys(CHECKSUMS).sort());
  for (const [name, sha256] of Object.entries(CHECKSUMS)) {
    const pin = zeroAsset(name);
    assert.equal(pin.version, '0.21.0');
    assert.equal(pin.asset, name);
    assert.equal(pin.sha256, sha256);
    assert.ok(Number.isInteger(pin.size) && pin.size > 0);
    assert.equal(zeroReleaseUrl(name).endsWith(`/download/v0.21.0/${name}`), true);
    assert.equal(zeroReleaseUrl(name).startsWith('https:'), true);
  }
  assert.equal(ZERO.sha256, CHECKSUMS[ZERO.asset]);
  assert.equal(ZERO.size, zeroAsset(ZERO.asset).size);
  assert.throws(() => zeroAsset('zero-plan9-mips64'), /Unknown Zero asset/);
  assert.throws(() => zeroReleaseUrl('zero-plan9-mips64'), /Unknown Zero asset/);
});

test('Zero adapter pins the AArch64 target, ABI and oracle', () => {
  assert.deepEqual(ZERO_TARGETS.arm64, {target: 'linux-aarch64', abi: 'zerolang-leaf-arm64-v1', oracle: 'builtin-arm64'});
  assert.deepEqual(ZERO_TARGETS.x64, {target: 'linux-x86_64', abi: 'zerolang-leaf-v1', oracle: 'builtin-x64'});
  assert.equal(ZERO_VERIFY.includes(ZERO_LEAF_HEX), true);
  assert.equal(ZERO_VERIFY.includes('--target'), false);
  assert.equal(ZERO_VERIFY_ARM64.includes(ZERO_ARM64_LEAF_HEX), true);
  assert.equal(ZERO_VERIFY_ARM64.includes('--target linux-aarch64'), true);
  assert.equal(ZERO_VERIFY_ARM64.startsWith('/opt/spore/zero verify-leaf'), true);
  assert.notEqual(ZERO_VERIFY, ZERO_VERIFY_ARM64);
  assert.equal(ZERO_ARM64_TRAP_OFFSET, 4);
  assert.equal(ZERO_ARM64_TRAP_BYTES, '00 00 00 00');
});

test('Zero loader enforces the per-asset pin and never caches a bad download', async () => {
  const seen = [];
  let n = 0;
  const fetchImpl = async url => {
    seen.push(url);
    return new Response(new Uint8Array(n++ ? ZERO_ASSETS['zero-darwin-arm64'].size : 1));
  };
  await assert.rejects(loadZero({fetchImpl, allowRelease: true, asset: 'zero-darwin-arm64'}), /Zero size mismatch/);
  await assert.rejects(loadZero({fetchImpl, allowRelease: true, asset: 'zero-darwin-arm64'}), /Zero checksum mismatch/);
  assert.equal(seen.length, 2);
  assert.equal(seen[0], zeroReleaseUrl('zero-darwin-arm64'));
  assert.equal(seen[0].endsWith('/v0.21.0/zero-darwin-arm64'), true);
  const keys = [];
  const bucket = {get: async key => {keys.push(key); return null;}};
  await assert.rejects(loadZero({bucket, allowRelease: false, asset: 'zero-linux-x64'}), /Zero unavailable/);
  assert.deepEqual(keys, ['zerolang/v0.21.0/zero-linux-x64']);
  await assert.rejects(loadZero({allowRelease: false}), /Zero unavailable/);
  await assert.rejects(loadZero({allowRelease: true, fetchImpl: async () => ({ok: false}), asset: 'zero-linux-arm64'}), /Zero release unavailable/);
});

test('pinned Zero v0.21.0 binary matches the SHA-256 pin for its asset', {skip: SKIP}, () => {
  assert.ok(ASSET, `unknown Zero asset for ${ZERO_BIN}`);
  const bytes = readFileSync(ZERO_BIN);
  assert.equal(bytes.length, ZERO_ASSETS[ASSET].size);
  assert.equal(statSync(ZERO_BIN).size, ZERO_ASSETS[ASSET].size);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), ZERO_ASSETS[ASSET].sha256);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), CHECKSUMS[ASSET]);
  const {body} = zero(['--version', '--json']);
  assert.equal(body.name, 'zero');
  assert.equal(body.version, '0.21.0');
  assert.equal(body.contract, 'v1');
});

test('valid ARM64 leaf verifies under the builtin-arm64 oracle', {skip: SKIP}, () => {
  const {status, body} = zero(['verify-leaf', '--hex', ZERO_ARM64_LEAF_HEX, '--target', ZERO_TARGETS.arm64.target, '--json']);
  assert.equal(status, 0);
  assert.equal(body.ok, true);
  assert.equal(body.code, 'verified');
  assert.equal(body.leaf.profile, ZERO_TARGETS.arm64.abi);
  assert.equal(body.leaf.hex, ZERO_ARM64_LEAF_HEX);
  assert.equal(body.leaf.bytes, 8);
  assert.equal(body.leaf.sha256, 'sha256:4009fea0cfd27dce07fc75f16edea3c268316d4f138bbcd08a766ca0dc0f947d');
  assert.deepEqual(body.oracle, {used: true, name: 'builtin-arm64', checked: 2});
  assert.deepEqual(body.instructions.map(i => i.offset), [0, 4]);
  assert.deepEqual(body.instructions.map(i => i.length), [4, 4]);
  assert.deepEqual(body.instructions.map(i => i.opClass), ['mov', 'ret']);
  assert.equal(body.facts.bytes, 8);
  assert.equal(body.facts.instructions, 2);
  assert.equal(body.facts.loops, 0);
  assert.equal(body.facts.calls, 0);
  assert.equal(body.offset, null);
  assert.equal(body.violatedInvariant, null);
});

test('x86-64 target still verifies the x86-64 leaf and rejects the ARM64 leaf', {skip: SKIP}, () => {
  const good = zero(['verify-leaf', '--hex', ZERO_LEAF_HEX, '--target', ZERO_TARGETS.x64.target, '--json']);
  assert.equal(good.status, 0);
  assert.equal(good.body.code, 'verified');
  assert.equal(good.body.leaf.profile, ZERO_TARGETS.x64.abi);
  assert.equal(good.body.oracle.name, 'builtin-x64');
  const wrong = zero(['verify-leaf', '--hex', ZERO_ARM64_LEAF_HEX, '--json']);
  assert.equal(wrong.status, 1);
  assert.equal(wrong.body.ok, false);
  assert.equal(wrong.body.code, 'opcode-not-allowed');
  assert.equal(wrong.body.offset, 0);
  assert.equal(wrong.body.violatedInvariant, 'decoding');
});

test('ARM64 leaf emulates in the built-in AArch64 emulator', {skip: SKIP}, () => {
  const hex = ZERO_ARM64_LEAF_HEX.replaceAll(' ', '');
  const {status, body} = zero(['run-leaf', '--code-hex', hex, '--target', ZERO_TARGETS.arm64.target, '--json']);
  assert.equal(status, 0);
  assert.equal(body.ok, true);
  assert.equal(body.mode, 'leaf');
  assert.equal(body.outcome, 'returned');
  assert.equal(body.verified, true);
  assert.equal(body.result, '0x2a');
  assert.equal(body.resultDec, '42');
  assert.equal(body.exit, 0);
  assert.equal(body.fault, null);
  assert.equal(body.isolation.seccomp, true);
  assert.equal(body.isolation.required, true);
  assert.equal(typeof body.wallUs, 'number');
  assert.equal(body.regions.some(region => region.name === 'code' && region.perms === 'rx'), true);
});

test('invalid ARM64 instruction fails closed with the exact byte offset', {skip: SKIP}, () => {
  const first = zero(['verify-leaf', '--hex', ZERO_ARM64_TRAP_HEX, '--target', ZERO_TARGETS.arm64.target, '--json']);
  assert.equal(first.status, 1);
  assert.equal(first.body.ok, false);
  assert.equal(first.body.code, 'opcode-not-allowed');
  assert.equal(first.body.offset, ZERO_ARM64_TRAP_OFFSET);
  assert.equal(first.body.bytesHex, ZERO_ARM64_TRAP_BYTES);
  assert.equal(first.body.violatedInvariant, 'decoding');
  assert.equal(first.body.message.includes('udf'), true);
  assert.equal(first.body.facts, null);
  assert.deepEqual(first.body.instructions, []);
  const later = zero(['verify-leaf', '--hex', `${ZERO_ARM64_LEAF_HEX} ${ZERO_ARM64_TRAP_BYTES}`, '--target', ZERO_TARGETS.arm64.target, '--json']);
  assert.equal(later.status, 1);
  assert.equal(later.body.ok, false);
  assert.equal(later.body.offset, 8);
  assert.equal(later.body.bytesHex, ZERO_ARM64_TRAP_BYTES);
  assert.equal(later.body.violatedInvariant, 'decoding');
  const run = zero(['run-leaf', '--code-hex', ZERO_ARM64_TRAP_HEX.replaceAll(' ', ''), '--target', ZERO_TARGETS.arm64.target, '--json']);
  assert.equal(run.body.ok, false);
  assert.equal(run.body.error, 'unverified');
  assert.equal(run.body.code, 'opcode-not-allowed');
  assert.equal(run.body.message.includes('udf'), true);
});

test('ARM64 PIE program verifies, runs and fuzzes clean', {skip: SKIP}, () => {
  const root = mkdtempSync(join(tmpdir(), 'spore-zero-v14-'));
  try {
    const dir = join(root, 'armproj');
    const created = zero(['new', dir, '--template', 'elf64-pie-arm64', '--json']);
    assert.equal(created.status, 0);
    assert.equal(created.body.ok, true);
    assert.equal(created.body.template, 'elf64-pie-arm64');
    assert.equal(created.body.starter_hex, 'e0 03 01 aa c0 03 5f d6');
    const verified = zero(['verify', '--project', dir, '--json']);
    assert.equal(verified.status, 0);
    assert.equal(verified.body.ok, true);
    assert.equal(verified.body.code, 'verified');
    assert.equal(verified.body.target, ZERO_TARGETS.arm64.target);
    assert.equal(verified.body.abi, ZERO_TARGETS.arm64.abi);
    assert.equal(verified.body.elf.elf.machine, 183);
    const elf = join(dir, 'app');
    const run = zero(['run-elf', '--elf', elf, '--project', dir, '--json']);
    assert.equal(run.status, 0);
    assert.equal(run.body.ok, true);
    assert.equal(run.body.mode, 'elf');
    assert.equal(run.body.outcome, 'exited');
    assert.equal(run.body.exit, 0);
    assert.equal(run.body.fault, null);
    assert.equal(run.body.isolation.seccomp, true);
    const fuzzed = zero(['fuzz', '--elf', elf, '--iterations', '16', '--seed', '7', '--json']);
    assert.equal(fuzzed.status, 0);
    assert.equal(fuzzed.body.ok, true);
    assert.equal(fuzzed.body.code, 'fuzzed');
    assert.equal(fuzzed.body.mode, 'elf');
    assert.equal(fuzzed.body.iterations, 16);
    assert.equal(fuzzed.body.cases, 16);
    assert.equal(fuzzed.body.crashes, 0);
    assert.equal(fuzzed.body.seed, 7);
    assert.deepEqual(fuzzed.body.faults, []);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
