import assert from 'node:assert/strict';
import test from 'node:test';
import { CAST_RULE_PRESETS, runCastMarioLab } from '../src/spores/cast-mario.mjs';
import { Plan9BoardStore, mergeLogs, runTalkToLab } from '../src/spores/talkto.mjs';
import { TRAIN_DEFAULT_DATASET, runTrainDoLab } from '../src/spores/train-do.mjs';
import { HotSwapVfsRegistry } from '../src/vfs-registry.mjs';

test('cast-mario: every preset matches oracle on 1000 decisions at $0', () => {
  for (const preset of Object.keys(CAST_RULE_PRESETS)) {
    const r = runCastMarioLab({ preset });
    assert.equal(r.ok, true);
    assert.equal(r.exactMatchCount, 1000);
    assert.equal(r.accuracyPct, 100);
    assert.equal(r.llmCallsUsed, 0);
    assert.equal(r.estimatedCostUsd, 0);
    assert.ok(r.totalGasUsed > 0);
    assert.equal(r.bcdumpHex.length, r.bcdumpBytes * 2);
    assert.equal(Buffer.from(r.bcdumpHex, 'hex').subarray(0, 4).toString(), 'MVM1');
  }
});

test('cast-mario: batch clamped, unknown preset fails closed, deterministic', () => {
  assert.equal(runCastMarioLab({ batchSize: 999999 }).batchSize, 5000);
  assert.equal(runCastMarioLab({ batchSize: -5 }).batchSize, 1);
  assert.equal(runCastMarioLab({ batchSize: 0 }).batchSize, 1);
  assert.equal(runCastMarioLab({ preset: '__proto__' }).ok, false);
  assert.equal(runCastMarioLab({ preset: 'nope' }).ok, false);
  const a = runCastMarioLab({ batchSize: 300 });
  const b = runCastMarioLab({ batchSize: 300 });
  assert.equal(a.bcdumpHex, b.bcdumpHex);
  assert.equal(a.totalGasUsed, b.totalGasUsed);
});

test('talkto: lab merges three boxes commutatively', async () => {
  const r = await runTalkToLab({ message: 'hello' });
  assert.equal(r.ok, true);
  assert.equal(r.commutativeVerified, true);
  assert.equal(r.messageCount, 5);
  assert.equal(r.plan9Path, '/mnt/board/#general');
  assert.equal(r.boardText.trim().split('\n').length, 5);
  assert.deepEqual(r.boxes, ['box-planner', 'box-builder', 'box-verifier']);
});

test('talkto: invalid channels rejected', async () => {
  const store = new Plan9BoardStore();
  for (const channel of ['../etc', '%2e%2e', 'A', '', 'a/b', 'x'.repeat(33)]) {
    assert.throws(() => store.append({ channel, fromBox: 'b', text: 't' }), { code: 'ERR_BOARD_CHANNEL' });
    assert.throws(() => store.readChannel(channel), { code: 'ERR_BOARD_CHANNEL' });
    await assert.rejects(runTalkToLab({ channel }));
  }
  assert.throws(() => store.append({ channel: 'ok', fromBox: 'b', text: '' }), { code: 'ERR_BOARD_TEXT' });
  assert.throws(() => store.append({ channel: 'ok', text: 't' }), { code: 'ERR_BOARD_FROM' });
  assert.equal(store.projectPlan9Files().size, 0);
});

test('talkto: monotonic seq, sinceSeq, plan9 projection', () => {
  const store = new Plan9BoardStore();
  const seqs = ['a', 'b', 'c'].map((t) => store.append({ channel: 'dev', fromBox: 'x', text: t }).seq);
  assert.deepEqual(seqs, [1, 2, 3]);
  assert.deepEqual(store.readChannel('dev', 1).map((e) => e.text), ['b', 'c']);
  assert.deepEqual(store.readChannel('dev', 3), []);
  assert.deepEqual(store.readChannel('empty'), []);
  const files = store.projectPlan9Files();
  assert.equal(files.get('/mnt/board/#dev'), '[1] x: a\n[2] x: b\n[3] x: c\n');
});

test('talkto: merge is commutative, associative, idempotent', () => {
  const mk = (box, n) => {
    const s = new Plan9BoardStore();
    return Array.from({ length: n }, (_, i) => s.append({ channel: 'g', fromBox: box, text: `m${i}` }));
  };
  const a = mk('a', 3);
  const b = mk('b', 4);
  const c = mk('c', 2);
  assert.deepEqual(mergeLogs(a, b), mergeLogs(b, a));
  assert.deepEqual(mergeLogs(mergeLogs(a, b), c), mergeLogs(a, mergeLogs(b, c)));
  assert.deepEqual(mergeLogs(a, a), mergeLogs(a, []));
  const m = mergeLogs(a, b);
  assert.deepEqual(mergeLogs(m, m), m);
  assert.equal(m.length, 7);
  for (let i = 1; i < m.length; i++) {
    assert.ok(m[i - 1].seq < m[i].seq || (m[i - 1].seq === m[i].seq && m[i - 1].id < m[i].id));
  }
  assert.deepEqual(new Plan9BoardStore().mergeLogs(a, b), m);
});

test('talkto: ingest round-trips and advances clock', () => {
  const src = new Plan9BoardStore();
  src.append({ channel: 'g', fromBox: 'a', text: 'one' });
  src.append({ channel: 'g', fromBox: 'a', text: 'two' });
  const dst = new Plan9BoardStore();
  dst.ingest('g', src.readChannel('g'));
  assert.deepEqual(dst.readChannel('g'), src.readChannel('g'));
  assert.equal(dst.append({ channel: 'g', fromBox: 'b', text: 'three' }).seq, 3);
});

test('train-do: ternary weights, size bound, hot swap without reboot', async () => {
  const registry = new HotSwapVfsRegistry();
  const r = await runTrainDoLab({ vfsRegistry: registry });
  assert.equal(r.ok, true);
  assert.ok(r.ternaryWeights.length === r.vocabSize);
  assert.ok(r.ternaryWeights.every((w) => w === -1 || w === 0 || w === 1));
  assert.ok(r.modelBytes <= 8192);
  assert.match(r.certHash, /^[0-9a-f]{64}$/);
  assert.ok(r.accuracyPct >= 90);
  assert.equal(r.multiplies, 0);
  assert.equal(r.gpusUsed, 0);
  assert.equal(r.hotSwap.rebooted, false);
  assert.equal(r.hotSwap.version, 1);
  const hit = registry.get('ai');
  assert.equal(hit.mountpoint, '/mnt/ai');
  assert.equal(hit.meta.certHash, r.certHash);
  const again = await runTrainDoLab({ vfsRegistry: registry });
  assert.equal(again.hotSwap.version, 2);
  assert.equal(again.certHash, r.certHash);
  assert.equal(registry.reboots, 0);
});

test('train-do: invalid datasets rejected, internal registry works', async () => {
  await assert.rejects(runTrainDoLab({ dataset: [] }));
  await assert.rejects(runTrainDoLab({ dataset: 'x' }));
  await assert.rejects(runTrainDoLab({ dataset: [{ text: 'a', label: 2 }] }));
  await assert.rejects(runTrainDoLab({ dataset: [null] }));
  const r = await runTrainDoLab({ epochs: 1000, dataset: TRAIN_DEFAULT_DATASET });
  assert.equal(r.epochs, 100);
  assert.equal(r.hotSwap.swapped, true);
});
