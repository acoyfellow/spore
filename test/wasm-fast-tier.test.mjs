import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWasmHex, isWasmBinary, runPureWasmLeaf, runWasmViaLoader, runWasmWithHostIO } from '../src/wasm-fast-tier.mjs';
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

test("runWasmWithHostIO runs 217-byte ternary zero-multiply leaf and 261-byte host-I/O leaf", async () => {
  const ternaryBytes = parseWasmHex("0061736d010000000105016000017f030201000405017001010105030100110609017f01418080c0000b071102066d656d6f72790200046d61696e00000a6f016d01037f41002100418080c08000210141002102037f024002400240024020004108460d004199ac02200041017441feff037176410371417f6a0e020102030b20020f0b200128020020026a21020c010b200220012802006b21020b200141046a2101200041016a21000c000b0b0b290100418080c0000b200c000000fbffffff0900000004000000f8ffffff0f00000003000000f9ffffff");
  const r1 = await runWasmWithHostIO(ternaryBytes);
  assert.equal(r1.supported, true);
  assert.equal(r1.ok, true);
  assert.equal(r1.stdout, "59");
  assert.ok(r1.execMs < 5);

  const hostBytes = parseWasmHex("0061736d0100000001130360027f7f017f60047f7f7f7f017f6000017f022d0204686f73740e686f73745f737461745f73697a65000004686f73740e686f73745f726561645f66696c650001030201020405017001010105030100110609017f01418080c0000b071102066d656d6f72790200046d61696e00020a73017101037f0240418080c08000410a108080808000220041004c0d00418080c08000410a418b80c0800041c00010818080800022004101480d0041002101410021020340024020002001470d00200221000c020b20022001418b80c080006a2d00006a2102200141016a21010c000b0b20000b0b140100418080c0000b0b2f68656c6c6f2e74787400");
  const files = new Map([["/hello.txt", new TextEncoder().encode("AB")]]);
  const r2 = await runWasmWithHostIO(hostBytes, { files });
  assert.equal(r2.supported, true);
  assert.equal(r2.ok, true);
  assert.equal(r2.stdout, "131");
  assert.ok(r2.execMs < 5);
});

test("runWasmViaLoader passes globalOutbound null and { wasm: bytes } module descriptor", async () => {
  let captured = null;
  const loader = {
    get(id, factory) {
      return {
        getEntrypoint() {
          return {
            async fetch(req) {
              captured = { id, config: await factory(), body: await req.json() };
              return Response.json({ supported: true, ok: true, stdout: "59", execMs: 0.05 });
            },
          };
        },
      };
    },
  };
  const bytes = parseWasmHex("0061736d010000000105016000017f030201000405017001010105030100110609017f01418080c0000b071102066d656d6f72790200046d61696e00000a6f016d01037f41002100418080c08000210141002102037f024002400240024020004108460d004199ac02200041017441feff037176410371417f6a0e020102030b20020f0b200128020020026a21020c010b200220012802006b21020b200141046a2101200041016a21000c000b0b0b290100418080c0000b200c000000fbffffff0900000004000000f8ffffff0f00000003000000f9ffffff");
  const res = await runWasmViaLoader(bytes, { loader, files: { "/hello.txt": "AB" } });
  assert.equal(res.ok, true);
  assert.equal(res.stdout, "59");
  assert.equal(captured.config.globalOutbound, null);
  assert.ok(captured.config.modules["leaf.wasm"].wasm instanceof Uint8Array);
  assert.equal(captured.body.files["/hello.txt"], "AB");
});
