import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { gzipSync } from "node:zlib";
import {
  autoImportGitHubRepo,
  buildGitHubImportBoxName,
  fetchGitHubTarballFiles,
  isGitHubImportBoxName,
  isValidGitHubOwnerRepo,
  parseGitHubUrlShortcut,
  parseTarArchive,
} from "../src/github-auto-import.mjs";

function makeTar(entries) {
  const chunks = [];
  const enc = new TextEncoder();
  for (const { path, content, typeFlag = "0" } of entries) {
    const body = content instanceof Uint8Array ? content : enc.encode(String(content ?? ""));
    const header = new Uint8Array(512);
    header.set(enc.encode(path).subarray(0, 100), 0);
    header.set(enc.encode("0000644\0"), 100);
    header.set(enc.encode("0000000\0"), 108);
    header.set(enc.encode("0000000\0"), 116);
    header.set(enc.encode(`${body.length.toString(8).padStart(11, "0")}\0`), 124);
    header.set(enc.encode("00000000000\0"), 136);
    header.set(enc.encode("        "), 148);
    header[156] = typeFlag.charCodeAt(0);
    header.set(enc.encode("ustar\0"), 257);
    header.set(enc.encode("00"), 263);
    let sum = 0;
    for (let i = 0; i < 512; i += 1) sum += header[i];
    header.set(enc.encode(`${sum.toString(8).padStart(6, "0")}\0 `), 148);
    chunks.push(header);
    if (body.length > 0) {
      const padded = new Uint8Array(Math.ceil(body.length / 512) * 512);
      padded.set(body, 0);
      chunks.push(padded);
    }
  }
  chunks.push(new Uint8Array(1024));
  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function makeMockSporeEnv() {
  const filesByBox = new Map();
  const getBoxMap = (box) => {
    if (!filesByBox.has(box)) filesByBox.set(box, new Map());
    return filesByBox.get(box);
  };
  return {
    filesByBox,
    SPORE: {
      idFromName(name) {
        return name;
      },
      get(id) {
        return {
          async fetch(req) {
            const url = new URL(req.url);
            const box = url.searchParams.get("box") || id;
            const map = getBoxMap(box);
            if (url.pathname === "/reset" && req.method === "POST") {
              map.clear();
              return Response.json({ ok: true });
            }
            if (url.pathname.startsWith("/files/")) {
              const relPath = decodeURIComponent(url.pathname.slice("/files/".length));
              if (req.method === "PUT") {
                map.set(relPath, await req.text());
                return Response.json({ ok: true, path: relPath });
              }
              if (req.method === "GET") {
                if (!map.has(relPath)) return new Response("not found", { status: 404 });
                return new Response(map.get(relPath), { status: 200 });
              }
            }
            return new Response("not found", { status: 404 });
          },
        };
      },
    },
  };
}

describe("GitHub 1-URL temporary auto-import", () => {
  it("builds deterministic gh-- box names and parses /github.com/ shortcuts", () => {
    const box = buildGitHubImportBoxName("EricClemmons", "effect-days-2026");
    assert.equal(box, "gh--ericclemmons--effect-days-2026");
    assert.equal(isGitHubImportBoxName(box), true);
    assert.equal(isGitHubImportBoxName("starter-vite"), false);
    assert.equal(isValidGitHubOwnerRepo("ericclemmons", "effect-days-2026"), true);
    assert.equal(isValidGitHubOwnerRepo("../etc", "passwd"), false);

    assert.deepEqual(parseGitHubUrlShortcut("/github.com/ericclemmons/effect-days-2026"), {
      owner: "ericclemmons",
      repo: "effect-days-2026",
      ref: "",
    });
    assert.deepEqual(parseGitHubUrlShortcut("/github.com/ericclemmons/effect-days-2026/tree/main"), {
      owner: "ericclemmons",
      repo: "effect-days-2026",
      ref: "main",
    });
    assert.equal(parseGitHubUrlShortcut("/spore/starter-vite"), null);
  });

  it("extracts gzipped tarballs, strips root prefix, and drops secrets and binaries", async () => {
    const tar = makeTar([
      { path: "effect-days-2026-main/README.md", content: "# Effect Days 2026\n" },
      { path: "effect-days-2026-main/src/index.ts", content: "export const ok = true;\n" },
      { path: "effect-days-2026-main/.env", content: "SECRET=do_not_import\n" },
      { path: "effect-days-2026-main/logo.png", content: new Uint8Array([137, 80, 78, 71, 0, 0, 1]) },
    ]);
    const direct = parseTarArchive(tar);
    assert.equal(direct.files["README.md"], "# Effect Days 2026\n");
    assert.equal(direct.files["src/index.ts"], "export const ok = true;\n");
    assert.equal(direct.files["logo.png"], undefined);

    const gz = gzipSync(tar);
    let seenUrl = "";
    const fetched = await fetchGitHubTarballFiles({
      owner: "ericclemmons",
      repo: "effect-days-2026",
      fetchImpl: async (url) => {
        seenUrl = String(url);
        return new Response(gz, { status: 200 });
      },
    });
    assert.equal(seenUrl, "https://codeload.github.com/ericclemmons/effect-days-2026/tar.gz/HEAD");
    assert.equal(fetched.ok, true);
    assert.equal(fetched.fileCount, 2);
    assert.equal(fetched.files["README.md"], "# Effect Days 2026\n");
    assert.equal(fetched.files[".env"], undefined);
  });

  it("caches temporary imports for 24h, refreshes on force, and handles 404 cleanly", async () => {
    const env = makeMockSporeEnv();
    const gz = gzipSync(
      makeTar([
        { path: "effect-days-2026-main/README.md", content: "# Talk Slides\n" },
        { path: "effect-days-2026-main/package.json", content: '{"name":"effect-days-2026"}\n' },
      ]),
    );
    let fetchCalls = 0;
    const fetchImpl = async () => {
      fetchCalls += 1;
      return new Response(gz, { status: 200 });
    };

    const first = await autoImportGitHubRepo({
      env,
      owner: "ericclemmons",
      repo: "effect-days-2026",
      fetchImpl,
    });
    assert.equal(first.ok, true);
    assert.equal(first.cached, false);
    assert.equal(first.temporary, true);
    assert.equal(first.boxName, "gh--ericclemmons--effect-days-2026");
    assert.equal(first.fileCount, 2);
    assert.equal(fetchCalls, 1);

    const second = await autoImportGitHubRepo({
      env,
      owner: "ericclemmons",
      repo: "effect-days-2026",
      fetchImpl,
    });
    assert.equal(second.ok, true);
    assert.equal(second.cached, true);
    assert.equal(fetchCalls, 1);

    const refreshed = await autoImportGitHubRepo({
      env,
      owner: "ericclemmons",
      repo: "effect-days-2026",
      force: true,
      fetchImpl,
    });
    assert.equal(refreshed.ok, true);
    assert.equal(refreshed.cached, false);
    assert.equal(fetchCalls, 2);

    const missing = await autoImportGitHubRepo({
      env,
      owner: "ericclemmons",
      repo: "does-not-exist-99999",
      fetchImpl: async () => new Response("Not Found", { status: 404 }),
    });
    assert.equal(missing.ok, false);
    assert.equal(missing.status, 404);
  });
});
