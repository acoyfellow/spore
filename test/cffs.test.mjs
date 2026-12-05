import test from "node:test";
import assert from "node:assert/strict";
import { searchCfCatalog, runCfFsLab, CF_NEXTGEN_BINDINGS } from "../src/spores/cffs.mjs";
import { queryAnalyticsSummary } from "../src/analytics.mjs";

function mockEnv() {
  const files = new Map();
  const stub = {
    async fetch(req) {
      const url = new URL(req.url);
      if (req.method === "PUT") {
        files.set(url.pathname.replace("/files/", ""), await req.text());
        return new Response("ok");
      }
      const { cmd } = await req.json();
      const out = (files.get("cf/search.json") || "").slice(0, 400);
      return Response.json({ stdout: cmd.includes("head -c 400") ? out : "" });
    },
  };
  return { files, env: { SPORE: { idFromName: (n) => n, get: () => stub } } };
}

test("search ranks and redacts", () => {
  const hits = searchCfCatalog("deploy preview worker me@example.com");
  assert.equal(hits[0].command, "cf previews deploy");
  assert.ok(hits.length <= 5);
  const raw = JSON.stringify(
    searchCfCatalog("analytics " + "a".repeat(40) + " " + "0123456789abcdef".repeat(2) + " bob@x.io")
  );
  assert.ok(!/@/.test(raw));
  assert.ok(!/[0-9a-f]{32}/.test(raw));
  assert.equal(CF_NEXTGEN_BINDINGS.length, 4);
});

test("lab gates tainted vs clean", async () => {
  const { env, files } = mockEnv();
  const out = await runCfFsLab({ env });
  assert.equal(out.ok, true);
  assert.equal(out.taintedAttempt.blocked, true);
  assert.equal(out.taintedAttempt.verdict, "BLOCKED_BY_IFC_LATTICE");
  assert.equal(out.cleanAttempt.allowed, true);
  assert.equal(out.cleanAttempt.verdict, "ALLOWED_WITH_PASSPORT");
  assert.match(out.cleanAttempt.receiptHash, /^[0-9a-f]{64}$/);
  assert.ok(out.unixPipeOut.includes("cf previews deploy"));
  assert.equal(out.guestTokensExposed, 0);
  assert.ok(files.has("cf/cloudflare.config.ts"));
  assert.ok(files.has("cf/schema.json"));
});

test("analytics uses ANALYTICS_SQL binding", async () => {
  const rows = [{ event: "x", events: 1 }];
  const out = await queryAnalyticsSummary({ ANALYTICS_SQL: { query: async () => ({ data: rows }) } });
  assert.equal(out.bindingMode, "cf-analytics-sql-binding");
  assert.deepEqual(out.sqlRows, rows);
  const ring = await queryAnalyticsSummary({});
  assert.equal(ring.bindingMode, "isolate-ring");
});
