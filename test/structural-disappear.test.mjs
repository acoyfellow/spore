import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  KW_WARDEN_ALLOW,
  KW_WARDEN_DENY,
  KW_WARDEN_OP_CONNECT,
  KW_WARDEN_OP_OPENAT,
  SporeWarden,
  createKwWardenHost,
} from "../src/kw-warden-host.mjs";
import { LAZY_SDK_PAGE_BYTES, MerkleBlockVfs, buildSparseSdkManifest } from "../src/lazy-sdk-pager.mjs";
import { PREVIEW_MCP_TOOLS, handleMcpRequest } from "../src/mcp.mjs";

const ENC = new TextEncoder();
const DEC = new TextDecoder();

function loadWardenPack() {
  return new Uint8Array(fs.readFileSync(path.resolve("src/warden/warden_gen1.bin")));
}

function writeGuestCString(memory, offset, text) {
  const bytes = ENC.encode(`${text}\0`);
  new Uint8Array(memory.buffer, offset, bytes.length).set(bytes);
  return bytes.length;
}

function writeGuestIpv4Sockaddr(memory, offset, octets, port) {
  const view = new DataView(memory.buffer, offset, 16);
  view.setUint16(0, 2, true);
  view.setUint16(2, port, false);
  const bytes = new Uint8Array(memory.buffer, offset, 16);
  bytes[4] = octets[0];
  bytes[5] = octets[1];
  bytes[6] = octets[2];
  bytes[7] = octets[3];
  return 16;
}

test("MOVE-2: kw_warden 2 KB provenance bitset synchronously blocks external connect even under encryption/propagation", () => {
  const memory = new WebAssembly.Memory({ initial: 4 });
  const host = createKwWardenHost({
    warden: new SporeWarden(loadWardenPack()),
    memory,
  });
  host.arm(true);

  const secretPathOffset = 2 * 4096 + 16;
  const secretPathLen = writeGuestCString(memory, secretPathOffset, "/workspace/.dev.vars");
  const openDecision = host.kw_host_allow(KW_WARDEN_OP_OPENAT, secretPathOffset, secretPathLen);
  assert.equal(openDecision, KW_WARDEN_ALLOW);
  assert.equal(host.snapshot().pageIfc.bitsetBytes, 2048);
  assert.equal(host.checkGuestPageEgress(2).allowed, false);

  const prop = host.propagateGuestPageTaint(2, 9, "aes256_gcm_ciphertext_copy");
  assert.equal(prop.ok, true);
  assert.equal(host.checkGuestPageEgress(9).allowed, false);

  host.tainted = false;
  const sockaddrOffset = 3 * 4096 + 32;
  const sockaddrLen = writeGuestIpv4Sockaddr(memory, sockaddrOffset, [93, 184, 216, 34], 443);
  const connectDecision = host.kw_host_allow(KW_WARDEN_OP_CONNECT, sockaddrOffset, sockaddrLen);
  assert.equal(connectDecision, KW_WARDEN_DENY, "2 KB provenance bitset must block external connect synchronously");
  assert.ok(host.snapshot().pageIfc.blockedEgressCount >= 1);
});

test("MOVE-3: /mcp exposes preview_state, preview_wait_settled, and preview_claim evaluated strictly out-of-realm", async () => {
  assert.deepEqual(
    PREVIEW_MCP_TOOLS.map((t) => t.name),
    ["preview_state", "preview_wait_settled", "preview_claim"]
  );

  let ramFrozen = false;
  const fakeEnv = {
    SPORE: {
      idFromName: (name) => name,
      get: () => ({
        async fetch(req) {
          const u = new URL(req.url);
          if (u.pathname === "/file") {
            return Response.json({
              ok: true,
              content:
                '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Peach Wallet</title></head><body><main id="wallet-root"><button class="primary">Send</button></main></body></html>',
            });
          }
          if (u.pathname === "/ram-xray/status") {
            return Response.json({ ok: true, ramClean: !ramFrozen, ramFrozen });
          }
          return Response.json({ ok: true, tools: [] });
        },
      }),
    },
  };

  const url = new URL("https://spore.customer0.dev/mcp?box=peach-claims-demo");

  const stateRes = await handleMcpRequest(
    new Request(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "preview_state", arguments: { route: "/" } },
      }),
    }),
    fakeEnv,
    url
  );
  const stateData = (await stateRes.json()).result.structuredContent;
  assert.equal(stateData.ok, true);
  assert.equal(stateData.evaluationRealm, "host-out-of-realm");
  assert.equal(stateData.navigation.title, "Peach Wallet");

  const claimPassRes = await handleMcpRequest(
    new Request(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "preview_claim",
          arguments: {
            route: "/",
            claims: [
              { kind: "route_is", route: "/" },
              { kind: "animations_settled" },
              { kind: "selector_exists", selector: "#wallet-root" },
              { kind: "selector_exists", selector: ".primary" },
              { kind: "title_contains", text: "Peach Wallet" },
              { kind: "ram_clean" },
            ],
          },
        },
      }),
    }),
    fakeEnv,
    url
  );
  const claimPass = (await claimPassRes.json()).result.structuredContent;
  assert.equal(claimPass.ok, true);
  assert.equal(claimPass.gateState, "ready_for_human");
  assert.equal(claimPass.evaluationRealm, "host-out-of-realm");

  ramFrozen = true;
  const claimFrozenRes = await handleMcpRequest(
    new Request(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "preview_claim",
          arguments: {
            route: "/",
            claims: [{ kind: "route_is", route: "/" }, { kind: "ram_clean" }],
          },
        },
      }),
    }),
    fakeEnv,
    url
  );
  const claimFrozenBody = await claimFrozenRes.json();
  assert.equal(claimFrozenBody.result.isError, true);
  assert.equal(claimFrozenBody.result.structuredContent.gateState, "killed");
});

test("MOVE-4: MerkleBlockVfs mounts /mnt/blk with 0 eager bytes, demand-pages exact 4KB blocks, and throws EIO on tamper", async () => {
  const manifest = buildSparseSdkManifest({
    sdkName: "spore-mobile-uikit-sysroot-v1",
    totalBytes: 16 * 1024 * 1024,
    symbolCount: 128,
  });
  const vfs = new MerkleBlockVfs({ manifest, maxCachePages: 8 });
  assert.equal(vfs.pager.stats().bytesFetched, 0);

  const rootEntries = vfs.readdir("/").map((e) => e.name);
  assert.deepEqual(rootEntries, ["image.bin", "manifest.json", "stats.json", "symbols"]);

  const imgHandle = await vfs.open("/image.bin");
  const slice = await imgHandle.read(32 * LAZY_SDK_PAGE_BYTES, 64);
  assert.equal(slice.byteLength, 64);
  assert.ok(DEC.decode(slice).includes("SPORE-LAZY-SDK:spore-mobile-uikit-sysroot-v1:page=32"));
  assert.equal(vfs.pager.stats().bytesFetched, LAZY_SDK_PAGE_BYTES);
  assert.ok(vfs.pager.stats().savingsRatio >= 0.999);

  await imgHandle.read(32 * LAZY_SDK_PAGE_BYTES + 16, 32);
  assert.equal(vfs.pager.stats().cacheHits, 1);

  const symHandle = await vfs.open(`/symbols/${manifest.symbolList[0].name}.bin`);
  const symHeader = DEC.decode(await symHandle.read(0, 64));
  assert.ok(symHeader.includes("page=0"));

  const corruptBucket = {
    async get(_key, options = {}) {
      const len = Number(options?.range?.length || LAZY_SDK_PAGE_BYTES);
      const bad = new Uint8Array(len);
      bad.fill(0xab);
      return {
        async arrayBuffer() {
          return bad.buffer;
        },
      };
    },
  };
  const corruptVfs = new MerkleBlockVfs({ manifest, bucket: corruptBucket, maxCachePages: 4 });
  const badHandle = await corruptVfs.open("/image.bin");
  await assert.rejects(() => badHandle.read(0, 64), (err) => err && err.code === "EIO");
  assert.equal(corruptVfs.pager.stats().integrityRejections, 1);
  assert.equal(corruptVfs.pager.stats().cachePages, 0);
});
