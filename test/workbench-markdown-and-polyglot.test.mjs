import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderMarkdownToSafeHtml } from "../src/branch-swarm.mjs";
import { CommunityStore } from "../src/community.mjs";
import { runPolyglotPing } from "../src/polyglot.mjs";
import { createSeededDoSqlite } from "./helpers/do-sqlite.mjs";

const SAFE_IMG = ["https:", "", "assets.example.dev", "demo.png"].join("/");
const SAFE_URL = ["https:", "", "spore.customer0.dev", "docs"].join("/");

describe("renderMarkdownToSafeHtml", () => {
  it("renders headings, lists, fenced code blocks, safe links, and safe images", () => {
    const md = [
      "# Heading One",
      "## Sub Heading",
      "Inline `code` and **bold** and [docs](" + SAFE_URL + ")",
      "![demo](" + SAFE_IMG + ")",
      "- first item",
      "```sh",
      "echo hello <world>",
      "```",
    ].join("\n");

    const html = renderMarkdownToSafeHtml(md);
    assert.match(html, /<h2 class="md-h2">Heading One<\/h2>/);
    assert.match(html, /<h3 class="md-h3">Sub Heading<\/h3>/);
    assert.match(html, /<code>code<\/code>/);
    assert.match(html, /<strong>bold<\/strong>/);
    assert.match(html, /<a href="https:\/\/spore\.customer0\.dev\/docs"/);
    assert.match(html, /<img class="md-img" src="https:\/\/assets\.example\.dev\/demo\.png"/);
    assert.match(html, /<ul class="md-list"><li>first item<\/li><\/ul>/);
    assert.match(html, /<pre class="md-pre"><code>echo hello &lt;world&gt;<\/code><\/pre>/);
  });

  it("strips unsafe javascript URLs and escapes raw script tags", () => {
    const md = [
      '<script>alert("xss")</script>',
      "[click](javascript:alert(1))",
      "![bad](javascript:alert(2))",
    ].join("\n");

    const html = renderMarkdownToSafeHtml(md);
    assert.equal(/<script>/i.test(html), false);
    assert.equal(/href="javascript:/i.test(html), false);
    assert.equal(/src="javascript:/i.test(html), false);
    assert.match(html, /&lt;script&gt;alert/);
  });
});

describe("CommunityStore.getForkSource", () => {
  it("returns fork lineage when recorded and null for un-forked boxes", () => {
    const { sql } = createSeededDoSqlite();
    const store = new CommunityStore(sql);

    assert.equal(store.getForkSource("fresh-box"), null);

    store.recordFork({ sourceBox: "origin-repo", targetBox: "child-fork", actorHandle: "acoyfellow" });
    const lineage = store.getForkSource("child-fork");
    assert.equal(lineage?.sourceBox, "origin-repo");
    assert.equal(lineage?.actorHandle, "acoyfellow");
    assert.equal(typeof lineage?.createdAt, "string");
  });
});

describe("runPolyglotPing", () => {
  it("pings a single runtime and returns execMs, syscalls, and stdout", async () => {
    const calls = [];
    const env = {
      SPORE: {
        idFromName: (name) => name,
        get: (id) => ({
          fetch: async (req) => {
            const url = new URL(req.url);
            const body = await req.json();
            calls.push({ id, path: url.pathname, body });
            if (url.pathname === "/exec") {
              return Response.json({
                ok: true,
                exitCode: 0,
                execMs: 7,
                stdout: "hello from quickjs {\"ok\":true}\n",
                stderr: "",
                kernel: { syscalls: { total: 210, unique: 28 }, faults: 42 },
              });
            }
            return Response.json({ ok: true });
          },
        }),
      },
    };

    const res = await runPolyglotPing({ env, langId: "qjs" });
    assert.equal(res.ok, true);
    assert.equal(res.id, "qjs");
    assert.equal(res.execMs, 7);
    assert.equal(res.syscallsTotal, 210);
    assert.equal(res.faults, 42);
    assert.equal(res.stdout, 'hello from quickjs {"ok":true}');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].id, "polyglot-lang-qjs");
  });

  it("supports pipe ping mode", async () => {
    const env = {
      SPORE: {
        idFromName: (name) => name,
        get: () => ({
          fetch: async (req) => {
            const url = new URL(req.url);
            if (url.pathname === "/bins/warm") {return Response.json({ ok: true });}
            return Response.json({
              ok: true,
              exitCode: 0,
              execMs: 41,
              stdout: "ALPHA 20",
              stderr: "",
              kernel: { syscalls: { total: 800, unique: 40 }, faults: 99 },
            });
          },
        }),
      },
    };

    const res = await runPolyglotPing({ env, langId: "pipe" });
    assert.equal(res.ok, true);
    assert.equal(res.id, "pipe");
    assert.equal(res.execMs, 41);
    assert.equal(res.stdout, "ALPHA 20");
  });

  it("pings env.LIBCF C++23 Wasm and SIMD128 vector search endpoints", async () => {
    const outBuf = new ArrayBuffer(32);
    const dv = new DataView(outBuf);
    dv.setUint32(0, 77, true);
    dv.setInt32(4, 12345, true);

    const env = {
      LIBCF: {
        fetch: async (req) => {
          const url = new URL(req.url);
          if (url.pathname === "/search") {
            return new Response(outBuf, { status: 200 });
          }
          return new Response("a".repeat(64), { status: 200 });
        },
      },
    };

    const digestRes = await runPolyglotPing({ env, langId: "libcf" });
    assert.equal(digestRes.ok, true);
    assert.equal(digestRes.id, "libcf");
    assert.match(digestRes.stdout, /^sha256=a{24}.../);

    const simdRes = await runPolyglotPing({ env, langId: "libcf-simd" });
    assert.equal(simdRes.ok, true);
    assert.equal(simdRes.id, "libcf-simd");
    assert.match(simdRes.stdout, /id=77 score=12345 \(32B\)/);

    const unbound = await runPolyglotPing({ env: {}, langId: "libcf" });
    assert.equal(unbound.ok, false);
    assert.match(unbound.stderr, /not bound/);
  });
});
