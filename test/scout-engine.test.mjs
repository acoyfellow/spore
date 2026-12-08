import test from "node:test";
import assert from "node:assert/strict";
import {
  auditStaticHtmlDeterministic,
  buildScoutReport,
  computeScoutGrade,
  decodeExportedFileMap,
  injectPreviewScoutSensor,
  runSporeScoutCheck,
  serveScoutSensorScript,
} from "../src/scout-engine.mjs";
import { parseRailConfig, probeCandidatePreview } from "../src/rail-gate.mjs";
import { handleMcpRequest } from "../src/mcp.mjs";

test("computeScoutGrade assigns grades A-F deterministically without LLM calls", () => {
  assert.equal(computeScoutGrade([]).grade, "A");
  assert.equal(computeScoutGrade([]).score, 100);
  assert.equal(
    computeScoutGrade([{ severity: "medium", category: "a11y" }]).grade,
    "B"
  );
  assert.equal(
    computeScoutGrade([
      { severity: "medium", category: "a11y" },
      { severity: "medium", category: "a11y" },
      { severity: "medium", category: "a11y" },
    ]).grade,
    "C"
  );
  assert.equal(
    computeScoutGrade([{ severity: "high", category: "a11y" }]).grade,
    "D"
  );
  assert.equal(
    computeScoutGrade([{ severity: "high", category: "runtime" }]).grade,
    "F"
  );
});

test("auditStaticHtmlDeterministic gives clean HTML grade A and catches real a11y/HTML bugs", () => {
  const cleanHtml = `<!doctype html><html lang="en"><head><title>Clean</title></head><body><label for="q">Search</label><input id="q" type="search"><img src="/a.png" alt="Logo"><button type="button">Go</button></body></html>`;
  const cleanFindings = auditStaticHtmlDeterministic(cleanHtml);
  assert.equal(cleanFindings.length, 0);

  const buggyHtml = `<html><head></head><body><input id="bad-in" type="text"><img src="/x.png"><button id="empty-btn"></button></body></html>`;
  const buggyFindings = auditStaticHtmlDeterministic(buggyHtml);
  const rules = new Set(buggyFindings.map((f) => f.rule));
  assert.ok(rules.has("wcag-3.1.1-html-lang"));
  assert.ok(rules.has("wcag-2.4.2-page-title"));
  assert.ok(rules.has("wcag-1.3.1-form-label"));
  assert.ok(rules.has("wcag-1.1.1-img-alt"));
  assert.ok(rules.has("wcag-4.1.2-button-name"));

  const report = buildScoutReport(buggyFindings, { box: "buggy-app" });
  assert.equal(report.ok, true);
  assert.equal(report.zeroInference, true);
  assert.equal(report.grade, "F");
});

test("injectPreviewScoutSensor injects sensor once before </body> and preserves idempotency", () => {
  const html = "<!doctype html><html lang='en'><body><h1>Hi</h1></body></html>";
  const injected = injectPreviewScoutSensor(html, "demo-box");
  assert.ok(injected.indexOf("data-spore-scout-sensor") !== -1);
  assert.ok(injected.indexOf("spore:scout") !== -1);
  assert.equal(injectPreviewScoutSensor(injected, "demo-box"), injected);
});

test("runSporeScoutCheck audits live preview fileMap deterministically and decodeExportedFileMap handles strings and b64", async () => {
  const decoded = decodeExportedFileMap({
    "index.html": "<!doctype html><html lang='en'><head><title>App</title></head><body><h1>OK</h1></body></html>",
    "bin.txt": { b64: btoa("hello") },
  });
  assert.equal(decoded.get("index.html")?.length > 20, true);
  assert.equal(new TextDecoder().decode(decoded.get("bin.txt")), "hello");

  const goodReport = await runSporeScoutCheck({
    env: {},
    boxName: "good-app",
    fileMap: decoded,
    origin: "https://spore.customer0.dev",
    preferBrowser: false,
  });
  assert.equal(goodReport.ok, true);
  assert.equal(goodReport.zeroInference, true);
  assert.equal(goodReport.grade, "A");
  assert.equal(goodReport.findings.length, 0);

  const badReport = await runSporeScoutCheck({
    env: {},
    boxName: "bad-app",
    fileMap: new Map([["index.html", "<html><body><input type='text'><img src='/a.png'></body></html>"]]),
    origin: "https://spore.customer0.dev",
    preferBrowser: false,
  });
  assert.equal(badReport.ok, true);
  assert.ok(badReport.findings.length >= 2);
  assert.notEqual(badReport.grade, "A");
});

test("rail.json scout gate blocks high-severity preview regressions and passes Grade A previews", async () => {
  const parsed = parseRailConfig(new Map([["rail.json", JSON.stringify({ scout: true })]]));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.config.scout, true);

  const bad = await probeCandidatePreview({
    env: {},
    boxName: "rail-bad",
    fileMap: new Map([["index.html", "<!doctype html><html lang='en'><head><title>Bad</title></head><body><input id='x' type='text'></body></html>"]]),
    railConfig: parsed.config,
    origin: "https://spore.customer0.dev",
  });
  assert.equal(bad.ok, false);
  assert.ok(String(bad.error).startsWith("scout gate blocked"));

  const good = await probeCandidatePreview({
    env: {},
    boxName: "rail-good",
    fileMap: new Map([["index.html", "<!doctype html><html lang='en'><head><title>Good</title></head><body><label for='x'>Name</label><input id='x' type='text'></body></html>"]]),
    railConfig: parsed.config,
    origin: "https://spore.customer0.dev",
  });
  assert.equal(good.ok, true);
});

test("MCP exposes scout_check tool and executes zero-inference check against box workspace", async () => {
  const fakeStub = {
    async fetch(req) {
      const u = new URL(req.url);
      if (u.pathname === "/_export") {
        return Response.json({
          files: {
            "index.html": "<!doctype html><html lang='en'><head><title>MCP Box</title></head><body><h1>Clean</h1></body></html>",
          },
        });
      }
      return Response.json({ ok: true });
    },
  };
  const fakeEnv = {
    SPORE: {
      idFromName: (n) => n,
      get: () => fakeStub,
    },
  };
  const req = new Request("https://spore.customer0.dev/mcp?box=mcp-scout-box", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 77,
      method: "tools/call",
      params: { name: "scout_check", arguments: { preferBrowser: false } },
    }),
  });
  const res = await handleMcpRequest(req, fakeEnv, new URL(req.url));
  const rpc = await res.json();
  const payload = JSON.parse(rpc.result.content[0].text);
  assert.equal(payload.ok, true);
  assert.equal(payload.zeroInference, true);
  assert.equal(payload.grade, "A");
  assert.equal(payload.findings.length, 0);
});

test("env.SCOUT Service Binding RPC upgrades Spore scans and /_scout/sensor.js without redeploying Spore", async () => {
  const scoutCalls = [];
  const fakeScoutBinding = {
    async scan(targetUrl, opts) {
      scoutCalls.push({ targetUrl, opts });
      return {
        ok: true,
        slug: "spore-preview",
        url: targetUrl,
        cached: false,
        report: {
          schemaVersion: 2,
          grade: "A+",
          score: 100,
          durationMs: 412,
          metrics: { mobileOverflowPx: 0, consoleErrors: 0, pageErrors: 0, failedRequests: 0 },
          layers: [{ id: "core:invariants", status: "pass", findings: 0, durationMs: 120, output: "ok" }],
          findings: [],
        },
      };
    },
    async version() {
      return { version: "0.2.0", schemaVersion: 2, layerCount: 22, layers: ["core:invariants"] };
    },
    async fetch(req) {
      return new Response(`window.__SCOUT_LIVE_SENSOR__ = ${JSON.stringify(req.url)};`, {
        status: 200,
        headers: { "content-type": "application/javascript; charset=utf-8", "x-scout-version": "0.2.0" },
      });
    },
  };

  const fileMap = new Map([["index.html", "<!doctype html><html lang='en'><head><title>App</title><meta name='viewport' content='width=device-width,initial-scale=1'></head><body><main><h1>Ready</h1></main></body></html>"]]);
  const origin = ["https:", "", "spore.customer0.dev"].join("/");
  const report = await runSporeScoutCheck({
    env: { SCOUT: fakeScoutBinding },
    boxName: "demo-upgrade",
    fileMap,
    origin,
    preferBrowser: true,
  });

  assert.equal(report.engine, "scout-service-binding");
  assert.equal(report.grade, "A");
  assert.equal(report.scoutGrade, "A+");
  assert.equal(report.scoutVersion, "0.2.0");
  assert.equal(report.scoutLayers, 22);
  assert.equal(scoutCalls.length, 1);
  assert.equal(scoutCalls[0].opts.refresh, false);
  assert.equal(scoutCalls[0].opts.persist, true);

  const sensorRes = await serveScoutSensorScript({ SCOUT: fakeScoutBinding }, { boxName: "demo-upgrade" });
  assert.equal(sensorRes.status, 200);
  assert.equal(sensorRes.headers.get("x-scout-source"), "service-binding");
  assert.equal(sensorRes.headers.get("x-scout-version"), "0.2.0");
  assert.match(await sensorRes.text(), /__SCOUT_LIVE_SENSOR__/);

  const fallbackRes = await serveScoutSensorScript({}, { boxName: "demo-upgrade" });
  assert.equal(fallbackRes.status, 200);
  assert.equal(fallbackRes.headers.get("x-scout-source"), "builtin-fallback");

  const html = injectPreviewScoutSensor("<html><body><h1>Hi</h1></body></html>", "demo-upgrade", { useExternalSensor: true });
  assert.match(html, /\/_scout\/sensor\.js\?box=demo-upgrade/);
});

test("env.SCOUT.scan targets /app/:box/ with refresh+persist, returns reportUrl, and auto-injects external sensor", async () => {
  const calls = [];
  const scoutOrigin = ["https:", "", "scout.customer0.dev"].join("/");
  const fakeScout = {
    async scan(targetUrl, opts) {
      calls.push({ targetUrl, opts });
      return {
        ok: true,
        slug: "spore-app-lab-kitchen-sink",
        url: targetUrl,
        cached: false,
        reportUrl: `${scoutOrigin}/r/spore-app-lab-kitchen-sink`,
        shotUrl: `${scoutOrigin}/r/spore-app-lab-kitchen-sink/shot.jpg`,
        badgeUrl: `${scoutOrigin}/badge/spore-app-lab-kitchen-sink.svg`,
        report: {
          schemaVersion: 2,
          grade: "A",
          score: 100,
          durationMs: 320,
          metrics: { mobileOverflowPx: 0, consoleErrors: 0, pageErrors: 0, failedRequests: 0 },
          layers: [{ id: "core:invariants", status: "pass", findings: 0, durationMs: 90, output: "ok" }],
          findings: [],
        },
      };
    },
    async version() {
      return { version: "0.1.0", schemaVersion: 2, layerCount: 23, layers: ["core:invariants"] };
    },
  };

  const origin = ["https:", "", "spore.customer0.dev"].join("/");
  const fileMap = new Map([["index.html", "<!doctype html><html lang='en'><head><title>KS</title><meta name='viewport' content='width=device-width,initial-scale=1'></head><body><main><h1>KS</h1></main></body></html>"]]);
  const report = await runSporeScoutCheck({
    env: { SCOUT: fakeScout },
    boxName: "lab-kitchen-sink",
    fileMap,
    origin,
    preferBrowser: true,
    refresh: true,
  });

  assert.equal(report.engine, "scout-service-binding");
  assert.equal(report.targetUrl, `${origin}/app/lab-kitchen-sink/`);
  assert.equal(report.reportUrl, `${scoutOrigin}/r/spore-app-lab-kitchen-sink`);
  assert.equal(report.shotUrl, `${scoutOrigin}/r/spore-app-lab-kitchen-sink/shot.jpg`);
  assert.equal(report.badgeUrl, `${scoutOrigin}/badge/spore-app-lab-kitchen-sink.svg`);
  assert.equal(report.slug, "spore-app-lab-kitchen-sink");
  assert.equal(report.cached, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].targetUrl, `${origin}/app/lab-kitchen-sink/`);
  assert.equal(calls[0].opts.refresh, true);
  assert.equal(calls[0].opts.persist, true);

  const extOnly = injectPreviewScoutSensor("<html><body><h1>Live App</h1></body></html>", "lab-kitchen-sink", {
    inline: false,
    useExternalSensor: true,
  });
  assert.match(extOnly, /\/_scout\/sensor\.js\?box=lab-kitchen-sink/);
  assert.equal(extOnly.includes("data-spore-scout-sensor"), false);
  assert.equal(
    injectPreviewScoutSensor(extOnly, "lab-kitchen-sink", { inline: false, useExternalSensor: true }),
    extOnly
  );
});
