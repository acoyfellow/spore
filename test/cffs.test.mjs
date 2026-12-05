import test from "node:test";
import assert from "node:assert/strict";
import {
  searchCfCatalog,
  runCfFsLab,
  renderCloudflareConfig,
  redactSensitive,
  mintPassport,
  attemptPreviewDeploy,
  CF_NEXTGEN_BINDINGS,
  CF_CLI_CATALOG,
} from "../src/spores/cffs.mjs";
import { IfcLattice, IFC_LABELS } from "../src/ifc-lattice.mjs";
import * as esbuild from "esbuild";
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

test("search rejects empty, single-char, redacted-only and unmatched queries", () => {
  assert.deepEqual(searchCfCatalog(""), []);
  assert.deepEqual(searchCfCatalog(undefined), []);
  assert.deepEqual(searchCfCatalog("a"), []);
  assert.deepEqual(searchCfCatalog("x y z"), []);
  assert.deepEqual(searchCfCatalog("me@example.com"), []);
  assert.deepEqual(searchCfCatalog("zzzzqqq"), []);
});

test("search caps at five, is deterministic and sorted by score", () => {
  const hits = searchCfCatalog("cf " + "agent ".repeat(3) + "manage query create");
  assert.equal(hits.length, 5);
  assert.deepEqual(searchCfCatalog("cf manage query create"), searchCfCatalog("cf manage query create"));
  for (let i = 1; i < hits.length; i += 1) {
    assert.ok(hits[i - 1].score >= hits[i].score);
  }
  const all = searchCfCatalog("cf");
  assert.equal(all.length, 5);
  assert.deepEqual(all.map((h) => h.command), CF_CLI_CATALOG.slice(0, 5).map((e) => e.command));
});

test("redactSensitive scrubs emails, hex ids, long tokens, prefixed keys and bearers", () => {
  const raw = [
    "bob@x.io",
    "0123456789abcdef0123456789ABCDEF",
    "A".repeat(40),
    "ghp_abcdefgh12",
    "sk_abcdefgh12",
    "Bearer abc.def",
  ].join(" ");
  assert.equal(redactSensitive(raw), Array(6).fill("[redacted]").join(" "));
  assert.equal(redactSensitive(null), "");
  assert.equal(redactSensitive("deploy worker"), "deploy worker");
});

test("generated cloudflare.config.ts evaluates to one entry per nextgen binding", async () => {
  const source = renderCloudflareConfig().replace(/^import .*$/m, "const { defineConfig, bindings } = __stub;");
  const { code } = await esbuild.transform(source, { loader: "ts", format: "iife", globalName: "__mod" });
  const stub = {
    defineConfig: (config) => config,
    bindings: new Proxy({}, { get: (_t, kind) => (options) => ({ kind, ...options }) }),
  };
  const config = new Function("__stub", `${code}\nreturn __mod.default;`)(stub);
  assert.equal(config.name, "spore-preview");
  const kinds = Object.values(config.bindings).map((b) => b.kind);
  assert.deepEqual(kinds, CF_NEXTGEN_BINDINGS.map((b) => b.key.replace("bindings.", "")));
});

test("passport redeems once and rejects forged or replayed nonces", () => {
  const passport = mintPassport();
  assert.match(passport.nonce, /^[0-9a-f]{32}$/);
  assert.equal(passport.redeem("forged"), false);
  assert.equal(passport.redeem(undefined), false);
  assert.equal(passport.redeem(passport.nonce), true);
  assert.equal(passport.redeem(passport.nonce), false);
  assert.notEqual(mintPassport().nonce, passport.nonce);
});

test("preview deploy fails closed on bad passport and tainted lattice", async () => {
  const passport = mintPassport();
  const clean = new IfcLattice();
  const forged = await attemptPreviewDeploy({ lattice: clean, passport, presented: "nope", config: "c" });
  assert.equal(forged.verdict, "BLOCKED_BAD_PASSPORT");
  assert.equal(forged.allowed, false);
  assert.equal(forged.blocked, true);
  const tainted = new IfcLattice();
  tainted.join(IFC_LABELS.SECRET_ENV, "x");
  const blocked = await attemptPreviewDeploy({ lattice: tainted, passport, presented: passport.nonce, config: "c" });
  assert.deepEqual(blocked.blockedBy, ["SECRET_ENV"]);
  const ok = await attemptPreviewDeploy({ lattice: clean, passport, presented: passport.nonce, config: "c" });
  assert.equal(ok.allowed, true);
  const replay = await attemptPreviewDeploy({ lattice: clean, passport, presented: passport.nonce, config: "c" });
  assert.equal(replay.verdict, "BLOCKED_BAD_PASSPORT");
});
