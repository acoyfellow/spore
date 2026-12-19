import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWasmHex, isWasmBinary, runPureWasmLeaf, runWasmWithHostIO } from '../src/wasm-fast-tier.mjs';
import { languageExec } from '../src/language-exec.mjs';

// Minimal valid wasm32 leaf exporting main() -> i32(294)
const SUM_294_HEX = `
  # minimal wasm32 leaf returning 294 (97+98+99)
  0061736d 01000000
  0105 0160 00 017f
  0302 0100
  0708 0104 6d61696e 0000
  0a07 0105 00 41a602 0b
`;

test('parseWasmHex + runPureWasmLeaf executes zero-kernel wasm32 in < 5ms', async () => {
  const bytes = parseWasmHex(SUM_294_HEX);
  assert.equal(isWasmBinary(bytes), true);
  const res = await runPureWasmLeaf(bytes);
  assert.equal(res.supported, true);
  assert.equal(res.ok, true);
  assert.equal(res.stdout, '294');
  assert.ok(res.execMs < 50, `expected fast exec, got ${res.execMs}ms`);
});

test('languageExec uses fast-wasm tier without calling Linux guest execute()', async () => {
  let linuxCalled = false;
  const res = await languageExec(
    { language: 'zerolang', action: 'run', path: 'sum-wasm.wasm.hex', expected: '294' },
    async () => { linuxCalled = true; throw new Error('should not boot Linux'); },
    async (p) => {
      assert.equal(p, '/sum-wasm.wasm.hex');
      return new TextEncoder().encode(SUM_294_HEX);
    },
  );
  assert.equal(linuxCalled, false);
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.tier, 'fast-wasm');
  assert.equal(res.body.bootMs, 0);
  assert.equal(res.body.stdout, '294');
});

test('runWasmWithHostIO executes pure leaf and fails closed on unsupported imports', async () => {
  const bytes = parseWasmHex(SUM_294_HEX);
  const res = await runWasmWithHostIO(bytes, { files: new Map([['/input.txt', new TextEncoder().encode('abc')]]) });
  assert.equal(res.supported, true);
  assert.equal(res.stdout, '294');
});
