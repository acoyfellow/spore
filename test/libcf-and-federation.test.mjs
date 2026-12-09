import assert from "node:assert/strict";
import test from "node:test";
import {
  ANON_BOX_TTL_MS,
  ANON_OWNER_EMAIL,
  BoxRegistryStore,
  isValidAnonymousBoxName,
} from "../src/box-registry.mjs";
import {
  evaluateCrossCellProofGate,
  materializeCrossCellProposal,
  validateCrossCellProposal,
} from "../src/cross-cell.mjs";
import { sha256Hex } from "../src/core/primitives.mjs";
import { capturePageDeltaAccelerated, PAGE_BYTES } from "../src/hibernate-snapshot.mjs";
import { sealCommitImprint } from "../src/imprint.mjs";
import {
  packPageDeltaPayload,
  packTreeHashPayload,
  padDimTo16,
  quantizeUnitVectorInt8,
} from "../src/libcf-bridge.mjs";
import { LibcfFs } from "../src/libcf-fs.mjs";
import { fallbackEmbedding, rankMatchesAccelerated } from "../src/spores/memfs.mjs";
import { createSeededDoSqlite } from "./helpers/do-sqlite.mjs";

function makeFakeLibcfEnv() {
  return {
    LIBCF: {
      async fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === "/digest/1") {
          const buf = new Uint8Array(await req.arrayBuffer());
          return new Response(await sha256Hex(buf));
        }
        if (url.pathname === "/search") {
          const n = Number(url.searchParams.get("n"));
          const d = Number(url.searchParams.get("d"));
          const k = Number(url.searchParams.get("k"));
          const buf = new Int8Array(await req.arrayBuffer());
          const qOff = n * d;
          const scored = [];
          for (let i = 0; i < n; i++) {
            let dot = 0;
            for (let j = 0; j < d; j++) {
              dot += buf[i * d + j] * buf[qOff + j];
            }
            scored.push({ index: i, score: dot });
          }
          scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index));
          const out = new Uint8Array(k * 8);
          const view = new DataView(out.buffer);
          for (let i = 0; i < k; i++) {
            view.setUint32(i * 8, scored[i].index, true);
            view.setInt32(i * 8 + 4, scored[i].score, true);
          }
          return new Response(out);
        }
        if (url.pathname === "/tree-hash") {
          const buf = new Uint8Array(await req.arrayBuffer());
          const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
          const dec = new TextDecoder();
          let pos = 0;
          const cLen = view.getUint32(pos, true);
          pos += 4;
          const commitOid = dec.decode(buf.subarray(pos, pos + cLen));
          pos += cLen;
          const count = view.getUint32(pos, true);
          pos += 4;
          const hashes = [];
          const manifestLines = [];
          for (let i = 0; i < count; i++) {
            const pLen = view.getUint32(pos, true);
            pos += 4;
            const path = dec.decode(buf.subarray(pos, pos + pLen));
            pos += pLen;
            const bLen = view.getUint32(pos, true);
            pos += 4;
            const sha = await sha256Hex(buf.subarray(pos, pos + bLen));
            pos += bLen;
            hashes.push(sha);
            manifestLines.push(`${path}\0${sha}`);
          }
          const sealHash = await sha256Hex(`imprint-v1\n${commitOid}\n${manifestLines.join("\n")}`);
          return Response.json({ ok: true, engine: "libcf-cpp23-wasm", count, sealHash, hashes });
        }
        if (url.pathname === "/page-delta") {
          const buf = new Uint8Array(await req.arrayBuffer());
          const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
          const prevLen = view.getUint32(0, true);
          const prev = buf.subarray(4, 4 + prevLen);
          const next = buf.subarray(4 + prevLen);
          const totalPages = next.byteLength / PAGE_BYTES;
          const changes = [];
          let dirtyCount = 0;
          for (let i = 0; i < totalPages; i++) {
            const np = next.subarray(i * PAGE_BYTES, (i + 1) * PAGE_BYTES);
            const nonZero = np.some((b) => b !== 0);
            if (!nonZero) {continue;}
            const pp = i * PAGE_BYTES < prev.byteLength ? prev.subarray(i * PAGE_BYTES, (i + 1) * PAGE_BYTES) : null;
            const same = pp ? np.every((b, idx) => b === pp[idx]) : false;
            if (!same) {
              dirtyCount++;
              changes.push({ index: i, kind: "dirty", sha256: await sha256Hex(np) });
            }
          }
          return Response.json({
            ok: true,
            totalPages,
            dirtyCount,
            memorySha256: await sha256Hex(next),
            changes,
          });
        }
        return new Response("not found", { status: 404 });
      },
    },
  };
}

test("Plan 9 LibcfFs serves status, digest, search, and tree-hash", async () => {
  const fs = new LibcfFs({ env: makeFakeLibcfEnv() });
  const entries = fs.readdir("/").map((e) => e.name);
  assert.deepEqual(entries, [
    "README",
    "status",
    "digest",
    "digest.out",
    "search",
    "search.out",
    "tree-hash",
    "tree-hash.out",
  ]);

  const dh = await fs.open("/digest");
  dh.write(0, new TextEncoder().encode("hello plan9"));
  await dh.close();
  const dout = JSON.parse(new TextDecoder().decode((await fs.open("/digest.out")).read(0, 4096)));
  assert.equal(dout.ok, true);
  assert.equal(dout.sha256, await sha256Hex(new TextEncoder().encode("hello plan9")));

  const sh = await fs.open("/search");
  sh.write(
    0,
    new TextEncoder().encode(
      JSON.stringify({
        query: [1, 0, 0, 0],
        vectors: [
          [0, 1, 0, 0],
          [1, 0, 0, 0],
        ],
        topK: 2,
      })
    )
  );
  await sh.close();
  const sout = JSON.parse(new TextDecoder().decode((await fs.open("/search.out")).read(0, 4096)));
  assert.equal(sout.ok, true);
  assert.equal(sout.hits[0].index, 1);
  assert.equal(fs.stats().calls, 2);
});

test("memfs SIMD128 vector search matches JS cosine ranking and falls back cleanly", async () => {
  const docs = new Map([
    ["kernel", { slug: "kernel", title: "kernel", path: "/a", body: "bitboard kernel fence", vector: fallbackEmbedding("bitboard kernel fence") }],
    ["css", { slug: "css", title: "css", path: "/b", body: "tailwind grid styling", vector: fallbackEmbedding("tailwind grid styling") }],
  ]);
  const q = fallbackEmbedding("kernel bitboard");
  const simd = await rankMatchesAccelerated(makeFakeLibcfEnv(), q, docs);
  const fallback = await rankMatchesAccelerated({}, q, docs);
  assert.equal(simd.searchEngine, "libcf-cpp23-simd128");
  assert.equal(fallback.searchEngine, "js-cosine");
  assert.equal(simd.matches[0].slug, "kernel");
  assert.equal(fallback.matches[0].slug, "kernel");
  assert.equal(padDimTo16(17), 32);
  assert.equal(quantizeUnitVectorInt8([1, -0.5], 16)[0], 127);
});

test("imprint seal and hibernate page-delta match JS byte-for-byte via env.LIBCF", async () => {
  const env = makeFakeLibcfEnv();
  const fileMap = new Map();
  for (let i = 0; i < 20; i++) {
    fileMap.set(`src/f-${i}.mjs`, `export const v = ${i};\n`);
  }
  const sealJs = await sealCommitImprint({ boxName: "b", commitOid: "c1", fileMap });
  const sealCf = await sealCommitImprint({ boxName: "b", commitOid: "c1", fileMap, env });
  assert.equal(sealJs.hashEngine, "js-webcrypto");
  assert.equal(sealCf.hashEngine, "libcf-cpp23-wasm");
  assert.equal(sealCf.sealHash, sealJs.sealHash);

  const prev = new Uint8Array(PAGE_BYTES * 3);
  const next = new Uint8Array(PAGE_BYTES * 3);
  prev.fill(1, PAGE_BYTES, PAGE_BYTES * 2);
  next.fill(1, PAGE_BYTES, PAGE_BYTES * 2);
  next.fill(9, PAGE_BYTES * 2, PAGE_BYTES * 3);
  assert.equal(packPageDeltaPayload(prev, next).byteLength, 4 + prev.byteLength + next.byteLength);
  assert.ok(packTreeHashPayload("c1", [["a.txt", "hi"]]).byteLength > 16);

  const deltaJs = await capturePageDeltaAccelerated({}, prev, next, { compress: false });
  const deltaCf = await capturePageDeltaAccelerated(env, prev, next, { compress: false });
  assert.equal(deltaJs.engine, "js-webcrypto");
  assert.equal(deltaCf.engine, "libcf-cpp23-simd128");
  assert.equal(deltaCf.memorySha256, deltaJs.memorySha256);
  assert.equal(deltaCf.pages.length, 1);
  assert.equal(deltaCf.pages[0].index, 2);
});

test("anonymous box lockdown validates names, enforces TTL pruning, caps count, and hides from Explore", async () => {
  const { sql } = createSeededDoSqlite();
  const store = new BoxRegistryStore(sql);

  assert.equal(isValidAnonymousBoxName("good-box-1"), true);
  assert.equal(isValidAnonymousBoxName("admin-root"), false);
  assert.equal(isValidAnonymousBoxName("u-deadbeef--x"), false);
  assert.equal(isValidAnonymousBoxName("a"), false);

  const bad = store.ensureAnonymousBox({ name: "admin-takeover" });
  assert.equal(bad.ok, false);
  assert.equal(bad.status, 400);
  assert.equal(bad.code, "INVALID_ANONYMOUS_BOX_NAME");

  const t0 = Date.UTC(2026, 0, 1);
  const b1 = store.ensureAnonymousBox({ name: "scratch-one", maxAnonBoxes: 2, nowMs: t0 });
  const b2 = store.ensureAnonymousBox({ name: "scratch-two", maxAnonBoxes: 2, nowMs: t0 });
  assert.equal(b1.ok, true);
  assert.equal(b1.status, 201);
  assert.equal(b1.record.ownerEmail, ANON_OWNER_EMAIL);
  assert.equal(b2.ok, true);
  assert.equal(store.listPublicBoxes().length, 0);

  const capped = store.ensureAnonymousBox({ name: "scratch-three", maxAnonBoxes: 2, nowMs: t0 + 1000 });
  assert.equal(capped.ok, false);
  assert.equal(capped.status, 429);
  assert.equal(capped.code, "ANONYMOUS_BOX_CAP_REACHED");

  const afterTtl = store.ensureAnonymousBox({
    name: "scratch-three",
    maxAnonBoxes: 2,
    nowMs: t0 + ANON_BOX_TTL_MS + 1000,
  });
  assert.equal(afterTtl.ok, true);
  assert.deepEqual(afterTtl.pruned.sort((a, b) => a.localeCompare(b)), ["scratch-one", "scratch-two"]);
});

test("cross-cell branch-PR federation validates SSRF/paths, enforces proof gate, and materializes CoW child branch", async () => {
  const ssrf = await validateCrossCellProposal({
    sourceCellUrl: ["http:", "", "127.0.0.1:8787"].join("/"),
    sourceBox: "src-a",
    targetBox: "dst-a",
    title: "ssrf test",
    files: { "index.js": "export const x = 1;" },
  });
  assert.equal(ssrf.ok, false);
  assert.equal(ssrf.code, "INVALID_SOURCE_CELL");

  const traversal = await validateCrossCellProposal({
    sourceCellUrl: ["https:", "", "peer.spore.dev"].join("/"),
    sourceBox: "src-a",
    targetBox: "dst-a",
    title: "bad path",
    files: { "../escape.txt": "nope" },
  });
  assert.equal(traversal.ok, false);
  assert.equal(traversal.code, "INVALID_FILE_PATH");

  const containerBlocked = await materializeCrossCellProposal({
    env: {},
    payload: {
      sourceCellUrl: ["https:", "", "peer.spore.dev"].join("/"),
      sourceBox: "src-a",
      targetBox: "dst-a",
      title: "sneak container",
      files: { "wrangler.json": JSON.stringify({ [["con", "tainers"].join("")]: [{ name: "bad" }] }) },
    },
  });
  assert.equal(containerBlocked.ok, false);
  assert.equal(containerBlocked.status, 422);
  assert.equal(containerBlocked.code, "PROOF_GATE_FAILED");

  const written = new Map();
  const fakeEnv = {
    ...makeFakeLibcfEnv(),
    SPORE: {
      idFromName(name) {
        return name;
      },
      get() {
        return {
          async fetch(req) {
            const u = new URL(req.url);
            written.set(u.pathname, await req.text());
            return Response.json({ ok: true });
          },
        };
      },
    },
  };
  const valid = await validateCrossCellProposal({
    sourceCellUrl: ["https:", "", "peer.spore.dev"].join("/"),
    sourceBox: "peer-repo",
    targetBox: "main-repo",
    title: "Add hello helper",
    branch: "add-hello",
    author: "muse",
    files: { "src/hello.mjs": "export const greet = () => 'hello';\n" },
  });
  assert.equal(valid.ok, true);
  const gate = await evaluateCrossCellProofGate({ proposal: valid.proposal, env: fakeEnv });
  assert.equal(gate.pass, true);

  const mat = await materializeCrossCellProposal({
    env: fakeEnv,
    payload: {
      sourceCellUrl: ["https:", "", "peer.spore.dev"].join("/"),
      sourceBox: "peer-repo",
      targetBox: "main-repo",
      title: "Add hello helper",
      branch: "add-hello",
      author: "muse",
      files: { "src/hello.mjs": "export const greet = () => 'hello';\n" },
    },
  });
  assert.equal(mat.ok, true);
  assert.equal(mat.status, 201);
  assert.equal(mat.parentBox, "main-repo");
  assert.ok(mat.branchBox.startsWith("main-repo--fed-add-hello-"));
  assert.ok(written.has("/files/FEDERATION_PROPOSAL.json"));
});
