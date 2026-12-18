import test from "node:test";
import assert from "node:assert/strict";
import { handleCrucibleRequest } from "../src/crucible.mjs";
import { serveBoxLivePreview } from "../src/box-preview.mjs";
import {
  injectPreviewScoutSensor,
  runSporeScoutCheck,
  serveScoutSensorScript,
} from "../src/scout-engine.mjs";
import { buildPreviewClaimsBridgeJs } from "../src/preview-claims.mjs";

const SLASH = String.fromCharCode(47);
const ORIGIN = ["https:", "", "spore.customer0.dev"].join(SLASH);

test("crucible handles CORS OPTIONS preflight without credentials", async () => {
  const preflight = await handleCrucibleRequest(
    new Request(`${ORIGIN}/api/crucible/ghost/run`, {
      method: "OPTIONS",
      headers: {
        Origin: "null",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    }),
    {}
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
  assert.equal(preflight.headers.get("access-control-allow-credentials"), null);
  assert.match(preflight.headers.get("access-control-allow-headers") || "", /content-type/i);

  const ledgerRes = await handleCrucibleRequest(new Request(`${ORIGIN}/api/crucible/ledger`), {});
  assert.equal(ledgerRes.status, 200);
  assert.equal(ledgerRes.headers.get("access-control-allow-origin"), "*");
  assert.equal(ledgerRes.headers.get("access-control-allow-credentials"), null);
});

test("serveBoxLivePreview preserves 502 on runtime throws and falls back to docs on unresolved wasm module", async () => {
  const crashLoader = {
    get() {
      return {
        getEntrypoint() {
          return {
            async fetch() {
              throw new Error("boom runtime crash");
            },
          };
        },
      };
    },
  };
  const crashRes = await serveBoxLivePreview({
    env: { LOADER: crashLoader },
    boxName: "bad-worker",
    fileMap: { "src/index.mjs": "export default { fetch() { throw new Error('boom'); } };", "README.md": "# Hi" },
    request: new Request(`${ORIGIN}/apps/acoyfellow/bad-worker/`),
    subpath: "/",
    origin: ORIGIN,
    owner: "acoyfellow",
  });
  assert.equal(crashRes.status, 502);

  const wasmMissingLoader = {
    get() {
      return {
        getEntrypoint() {
          return {
            async fetch() {
              throw new Error('No such module "vendor/unkernel.wasm".\n  imported from "src/index.mjs"');
            },
          };
        },
      };
    },
  };
  const fallbackRes = await serveBoxLivePreview({
    env: { LOADER: wasmMissingLoader },
    boxName: "spore",
    fileMap: {
      "src/index.mjs": 'import wasm from "./vendor/unkernel.wasm"; export default { fetch() { return new Response(String(wasm)); } };',
      "README.md": "# Spore\n\nSelf-hosted OS.",
    },
    request: new Request(`${ORIGIN}/apps/acoyfellow/spore/`),
    subpath: "/",
    origin: ORIGIN,
    owner: "acoyfellow",
  });
  assert.equal(fallbackRes.status, 200);
  assert.equal(fallbackRes.headers.get("x-spore-preview-fallback"), "worker-module-unresolved");
  assert.equal(fallbackRes.headers.get("x-spore-preview-mode"), "markdown-docs");
  const html = await fallbackRes.text();
  assert.match(html, /Self-hosted OS/);
});

test("scout sensor sends CORP cross-origin, catches fetch CORS rejections, and targets canonical /apps/:owner/:box/", async () => {
  const fallbackSensor = await serveScoutSensorScript({}, { boxName: "syscall" });
  assert.equal(fallbackSensor.status, 200);
  assert.equal(fallbackSensor.headers.get("cross-origin-resource-policy"), "cross-origin");
  assert.equal(fallbackSensor.headers.get("access-control-allow-origin"), "*");

  const boundSensor = await serveScoutSensorScript(
    {
      SCOUT: {
        async fetch() {
          return new Response("console.log('scout');", { status: 200, headers: { "x-scout-version": "0.2.0" } });
        },
      },
    },
    { boxName: "syscall" }
  );
  assert.equal(boundSensor.headers.get("cross-origin-resource-policy"), "cross-origin");
  assert.equal(boundSensor.headers.get("access-control-allow-origin"), "*");

  const injected = injectPreviewScoutSensor("<!doctype html><html><body><h1>Hi</h1></body></html>", "lab-cell");
  assert.match(injected, /fetch-network-error/);

  const scannedUrls = [];
  const report = await runSporeScoutCheck({
    env: {
      SCOUT: {
        async scan(targetUrl) {
          scannedUrls.push(targetUrl);
          return { ok: true, grade: "A", score: 100, findings: [] };
        },
      },
    },
    boxName: "lab-cell",
    owner: "acoyfellow",
    fileMap: { "index.html": "<!doctype html><html lang='en'><head><title>Lab</title></head><body><main>OK</main></body></html>" },
    origin: ORIGIN,
    preferBrowser: true,
  });
  assert.equal(report.targetUrl, `${ORIGIN}/apps/acoyfellow/lab-cell/`);
  assert.deepEqual(scannedUrls, [`${ORIGIN}/apps/acoyfellow/lab-cell/`]);
});

test("preview bridge enforces user gesture and relays sandboxed /api/exec POSTs cleanly", () => {
  const js = buildPreviewClaimsBridgeJs({ boxName: "lab-cell", owner: "acoyfellow", bridgeNonce: "n1" });
  assert.match(js, /GESTURE_REQUIRED/);
  assert.match(js, /spore:preview:exec/);
  assert.match(js, /\/api\/preview\/demo-exec/);
});
