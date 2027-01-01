import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import {
  PKT_FLUSH,
  pktLine,
  sha1Bytes,
  bytesToHex,
  hexToBytes,
  zlibDeflate,
  zlibInflate,
  hashGitObject,
  inflateZlibChunk,
  buildWorkspaceGitObjects,
  buildPackfile,
  handleGitInfoRefs,
  handleGitUploadPack,
  parsePktLines,
  handleGitReceivePack,
  unpackPackfile,
  extractFilesFromCommit,
} from "../src/git-smart-http.mjs";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const ZERO_OID = "0".repeat(40);

function concatBytes(parts) {
  let total = 0;
  for (const part of parts) {total += part.length;}
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function readUint32(bytes, offset) {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function parseTreeEntries(content) {
  const entries = [];
  let offset = 0;
  while (offset < content.length) {
    let end = offset;
    while (end < content.length && content[end] !== 0) {end += 1;}
    const header = decoder.decode(content.subarray(offset, end));
    const separator = header.indexOf(" ");
    entries.push({
      mode: header.slice(0, separator),
      name: header.slice(separator + 1),
      hash: bytesToHex(content.subarray(end + 1, end + 21)),
    });
    offset = end + 21;
  }
  return entries;
}

function gitAvailable() {
  try {
    execFileSync("git", ["--version"], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}

const workspace = {
  "README.md": "# spore workspace\n",
  "src/index.mjs": "export const answer = 42;\n",
  "src/core/git.mjs": "export const pack = 'PACK';\n",
  "src-core-notes.txt": "sorts before src/\n",
  "bin/spore": "#!/bin/sh\nexec spore\n",
};

test("pktLine prefixes 4 hex chars of byte length", () => {
  assert.equal(pktLine("NAK\n"), "0008NAK\n");
  assert.equal(pktLine("a"), "0005a");
  assert.equal(pktLine("").slice(0, 4), "0004");
  const bytes = pktLine(encoder.encode("NAK\n"));
  assert.ok(bytes instanceof Uint8Array);
  assert.equal(bytesToHex(bytes), bytesToHex(encoder.encode("0008NAK\n")));
  assert.equal(PKT_FLUSH, "0000");
});

test("pktLine counts UTF-8 bytes, not characters", () => {
  const line = pktLine("\u00e9\n");
  const byteLength = encoder.encode("\u00e9\n").length;
  assert.equal(line.slice(0, 4), (byteLength + 4).toString(16).padStart(4, "0"));
});

test("sha1Bytes matches the known blob hash and hex helpers round-trip", async () => {
  const blob = await hashGitObject("blob", encoder.encode("hello\n"));
  assert.equal(blob.hash, "ce013625030ba8dba906f756967f9e9ca394464a");
  assert.equal(blob.type, "blob");
  assert.equal(bytesToHex(blob.hashBytes), blob.hash);
  assert.equal(hexToBytes(blob.hash).length, 20);
  assert.deepEqual(hexToBytes(bytesToHex(Uint8Array.of(0, 15, 255))), Uint8Array.of(0, 15, 255));
  assert.equal(bytesToHex(await sha1Bytes(new Uint8Array(0))), "da39a3ee5e6b4b0d3255bfef95601890afd80709");
  assert.throws(() => hexToBytes("abc"));
});

test("hashGitObject header uses type, byte length, and a NUL separator", async () => {
  const content = encoder.encode("hello\n");
  const blob = await hashGitObject("blob", content);
  assert.deepEqual(blob.content, content);
  const header = encoder.encode(`blob ${content.length}\u0000`);
  assert.equal(blob.hash, bytesToHex(await sha1Bytes(concatBytes([header, content]))));
  const empty = await hashGitObject("blob", new Uint8Array(0));
  assert.equal(empty.hash, "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
});

test("zlibDeflate emits a zlib stream that git can inflate", async () => {
  const payload = encoder.encode("git object payload\n".repeat(20));
  const deflated = await zlibDeflate(payload);
  assert.equal(deflated[0], 0x78);
  assert.equal((deflated[0] * 256 + deflated[1]) % 31, 0);
  assert.ok(deflated.length < payload.length);
  assert.deepEqual(await zlibInflate(deflated), payload);
  assert.deepEqual(await zlibInflate(await zlibDeflate(new Uint8Array(0))), new Uint8Array(0));
});

test("an object is inflated from the middle of a pack, and bad ones are refused", async () => {
  for (const raw of [new Uint8Array(0), new Uint8Array(70).fill(7), new Uint8Array(1024 * 1024).fill(3), new Uint8Array(3_000_000).map((_, index) => (index * index) >> 3)]) {
    const packed = deflateSync(raw);
    const pack = Buffer.concat([Buffer.alloc(5, 9), packed, Buffer.alloc(50, 9)]);
    const { inflated, bytesConsumed } = await inflateZlibChunk(pack, 5, raw.length);
    assert.deepEqual(inflated, raw);
    assert.equal(bytesConsumed, packed.length);
    assert.equal((await inflateZlibChunk(pack, 5, 2 ** 40)).inflated.length, raw.length);
    await assert.rejects(inflateZlibChunk(pack.subarray(0, packed.length + 2), 5, raw.length), /unexpected end/);
    const corrupt = Buffer.from(pack);
    corrupt[packed.length + 4] ^= 1;
    await assert.rejects(inflateZlibChunk(corrupt, 5, raw.length), /incorrect data check/);
    if (raw.length > 0) {await assert.rejects(inflateZlibChunk(pack, 5, raw.length - 1), RangeError);}
  }
});

test("buildWorkspaceGitObjects builds blobs, nested trees, and a commit", async () => {
  const snapshot = await buildWorkspaceGitObjects(workspace, { timestamp: 1_700_000_000 });
  assert.match(snapshot.headOid, /^[0-9a-f]{40}$/);
  assert.equal(snapshot.headOid, snapshot.commitOid);
  assert.match(snapshot.treeOid, /^[0-9a-f]{40}$/);

  const blobs = snapshot.objects.filter((object) => object.type === "blob");
  assert.equal(blobs.length, Object.keys(workspace).length);
  const readme = blobs.find((blob) => decoder.decode(blob.content) === workspace["README.md"]);
  assert.equal(readme.hash, (await hashGitObject("blob", encoder.encode(workspace["README.md"]))).hash);

  const trees = snapshot.objects.filter((object) => object.type === "tree");
  assert.equal(trees.length, 4);
  const root = trees.find((tree) => tree.hash === snapshot.treeOid);
  const rootEntries = parseTreeEntries(root.content);
  assert.deepEqual(
    rootEntries.map((entry) => entry.name),
    ["README.md", "bin", "src-core-notes.txt", "src"],
  );
  assert.equal(rootEntries.find((entry) => entry.name === "src").mode, "40000");
  assert.equal(rootEntries.find((entry) => entry.name === "README.md").mode, "100644");

  const commit = snapshot.objects.at(-1);
  assert.equal(commit.type, "commit");
  const text = decoder.decode(commit.content);
  assert.ok(text.startsWith(`tree ${snapshot.treeOid}\n`));
  assert.match(text, /\nauthor Spore <spore@spore\.local> 1700000000 \+0000\n/);
  assert.match(text, /\ncommitter Spore <spore@spore\.local> 1700000000 \+0000\n/);
  assert.ok(text.endsWith("\n\nSpore workspace snapshot\n"));
});

test("buildWorkspaceGitObjects sorts directories with a trailing slash", async () => {
  const snapshot = await buildWorkspaceGitObjects(
    { "a.txt": "file\n", "a/b.txt": "nested\n", "a-c.txt": "dash\n", "a0.txt": "zero\n" },
    { timestamp: 1_700_000_000 },
  );
  const root = snapshot.objects.find((object) => object.type === "tree" && object.hash === snapshot.treeOid);
  assert.deepEqual(
    parseTreeEntries(root.content).map((entry) => entry.name),
    ["a-c.txt", "a.txt", "a", "a0.txt"],
  );
});

test("buildWorkspaceGitObjects is deterministic and accepts Maps", async () => {
  const first = await buildWorkspaceGitObjects(workspace, { timestamp: 1_700_000_000 });
  const second = await buildWorkspaceGitObjects(workspace, { timestamp: 1_700_000_000 });
  assert.equal(first.headOid, second.headOid);
  const mapped = await buildWorkspaceGitObjects(new Map(Object.entries(workspace)), { timestamp: 1_700_000_000 });
  assert.equal(mapped.headOid, first.headOid);
  const empty = await buildWorkspaceGitObjects(new Map(), { timestamp: 1_700_000_000 });
  assert.match(empty.headOid, /^[0-9a-f]{40}$/);
  assert.equal(empty.objects.filter((object) => object.type === "tree").length, 1);
});

test("buildPackfile writes PACK v2, object count, and a 20-byte SHA-1 trailer", async () => {
  const snapshot = await buildWorkspaceGitObjects(workspace, { timestamp: 1_700_000_000 });
  const pack = await buildPackfile(snapshot.objects);
  assert.equal(decoder.decode(pack.subarray(0, 4)), "PACK");
  assert.equal(readUint32(pack, 4), 2);
  assert.equal(readUint32(pack, 8), snapshot.objects.length);
  const body = pack.subarray(0, pack.length - 20);
  const trailer = pack.subarray(pack.length - 20);
  assert.equal(bytesToHex(trailer), bytesToHex(await sha1Bytes(body)));
  assert.ok(pack.length > 32);
});

test("buildPackfile rejects unknown object types", async () => {
  await assert.rejects(() => buildPackfile([{ type: "nope", content: new Uint8Array(0) }]), /unsupported git object type/);
});

test("handleGitInfoRefs advertises upload-pack and receive-pack refs", async () => {
  const snapshot = await buildWorkspaceGitObjects(workspace, { timestamp: 1_700_000_000 });
  for (const service of ["git-upload-pack", "git-receive-pack"]) {
    const response = await handleGitInfoRefs({ service, fileMap: workspace, boxName: "box-a", timestamp: 1_700_000_000 });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), `application/x-${service}-advertisement`);
    const text = await response.text();
    const headLine = `${snapshot.headOid} HEAD\u0000report-status side-band-64k ofs-delta agent=spore-git/1.0 symref=HEAD:refs/heads/main\n`;
    const mainLine = `${snapshot.headOid} refs/heads/main\n`;
    assert.equal(text, pktLine(`# service=${service}\n`) + PKT_FLUSH + pktLine(headLine) + pktLine(mainLine) + PKT_FLUSH);
    assert.ok(text.startsWith(pktLine(`# service=${service}\n`) + PKT_FLUSH));
    const parsed = parsePktLines(encoder.encode(text));
    assert.equal(parsed.lines.length, 3);
    assert.equal(parsed.lines[0].text, `# service=${service}\n`);
    const advertised = parsed.lines[1].text;
    assert.ok(advertised.startsWith(`${snapshot.headOid} HEAD\u0000`));
    assert.equal(parsed.lines[2].text, mainLine);
    for (const capability of [
      "report-status",
      "side-band-64k",
      "ofs-delta",
      "agent=spore-git/1.0",
      "symref=HEAD:refs/heads/main",
    ]) {
      assert.ok(advertised.includes(capability), capability);
    }
    assert.equal(parsed.flushed, true);
    assert.ok(text.endsWith(PKT_FLUSH));
  }
});

test("handleGitInfoRefs advertises a zero oid for an empty workspace", async () => {
  const response = await handleGitInfoRefs({ service: "git-upload-pack", fileMap: {}, boxName: "empty" });
  const text = await response.text();
  assert.equal(response.headers.get("content-type"), "application/x-git-upload-pack-advertisement");
  const expected =
    pktLine("# service=git-upload-pack\n") +
    PKT_FLUSH +
    pktLine(
      `${ZERO_OID} refs/heads/main\u0000report-status side-band-64k ofs-delta agent=spore-git/1.0 symref=HEAD:refs/heads/main\n`,
    ) +
    PKT_FLUSH;
  assert.equal(text, expected);
  assert.equal(parsePktLines(encoder.encode(text)).lines.length, 2);
});

test("handleGitUploadPack returns 0008NAK followed by a raw packfile", async () => {
  const snapshot = await buildWorkspaceGitObjects(workspace, { timestamp: 1_700_000_000 });
  const response = await handleGitUploadPack({ fileMap: workspace, boxName: "box-a", timestamp: 1_700_000_000 });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/x-git-upload-pack-result");
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.equal(decoder.decode(bytes.subarray(0, 8)), "0008NAK\n");
  assert.equal(decoder.decode(bytes.subarray(8, 12)), "PACK");
  assert.equal(readUint32(bytes, 12), 2);
  assert.equal(readUint32(bytes, 16), snapshot.objects.length);
  const expectedPack = await buildPackfile(snapshot.objects);
  assert.equal(bytesToHex(bytes.subarray(8)), bytesToHex(expectedPack));
});

test("parsePktLines reads data lines, the flush, and the offset of trailing pack bytes", () => {
  const command = `${ZERO_OID} ${"a".repeat(40)} refs/heads/main\u0000 report-status agent=spore-git/1.0\n`;
  const pack = encoder.encode("PACKstub");
  const stream = concatBytes([encoder.encode(pktLine(command)), encoder.encode(PKT_FLUSH), pack]);
  const parsed = parsePktLines(stream);
  assert.equal(parsed.lines.length, 1);
  assert.equal(parsed.lines[0].text, command);
  assert.equal(parsed.flushed, true);
  assert.equal(parsed.offset, encoder.encode(pktLine(command)).length + 4);
  assert.equal(decoder.decode(stream.subarray(parsed.offset)), "PACKstub");
});

test("parsePktLines stops on truncated or malformed input", () => {
  assert.deepEqual(parsePktLines(new Uint8Array(0)), { lines: [], flushed: false, offset: 0, bytesRead: 0 });
  const truncated = parsePktLines(encoder.encode("0009abc"));
  assert.equal(truncated.lines.length, 0);
  assert.equal(truncated.offset, 0);
  const malformed = parsePktLines(encoder.encode("zzzzNAK\n"));
  assert.equal(malformed.lines.length, 0);
});

test("handleGitReceivePack parses ref updates and validates the packfile", async () => {
  const snapshot = await buildWorkspaceGitObjects(workspace, { timestamp: 1_700_000_000 });
  const pack = await buildPackfile(snapshot.objects);
  const command = `${ZERO_OID} ${snapshot.headOid} refs/heads/main\u0000 report-status side-band-64k agent=spore-git/1.0\n`;
  const commandBytes = encoder.encode(pktLine(command));
  const body = concatBytes([commandBytes, encoder.encode(PKT_FLUSH), pack]);

  const result = await handleGitReceivePack({ bodyBytes: body, boxName: "box-a" });
  assert.equal(result.ok, true);
  assert.equal(result.packValid, true);
  assert.equal(result.refUpdates.length, 1);
  assert.deepEqual(
    { oldOid: result.refUpdates[0].oldOid, newOid: result.refUpdates[0].newOid, ref: result.refUpdates[0].ref },
    { oldOid: ZERO_OID, newOid: snapshot.headOid, ref: "refs/heads/main" },
  );
  assert.equal(result.refUpdates[0].capabilities, "report-status side-band-64k agent=spore-git/1.0");
  assert.equal(result.packOffset, commandBytes.length + 4);
  assert.equal(result.packHeader.version, 2);
  assert.equal(result.packHeader.count, snapshot.objects.length);
  assert.equal(bytesToHex(result.packBytes), bytesToHex(pack));
  assert.equal(result.responseText, "000eunpack ok\n" + "0017ok refs/heads/main\n" + "0000");
  const sideBandLines = parsePktLines(result.responseBytes).lines;
  assert.equal(sideBandLines.length, 1);
  assert.equal(sideBandLines[0].data[0], 1);
  assert.equal(decoder.decode(sideBandLines[0].data.subarray(1)), result.responseText);
});

test("handleGitReceivePack rejects a corrupt pack signature", async () => {
  const snapshot = await buildWorkspaceGitObjects(workspace, { timestamp: 1_700_000_000 });
  const pack = await buildPackfile(snapshot.objects);
  const corrupt = pack.slice();
  corrupt[0] = 0x42;
  const command = `${ZERO_OID} ${snapshot.headOid} refs/heads/main\u0000 report-status\n`;
  const body = concatBytes([encoder.encode(pktLine(command)), encoder.encode(PKT_FLUSH), corrupt]);
  const result = await handleGitReceivePack({ bodyBytes: body });
  assert.equal(result.ok, false);
  assert.equal(result.packValid, false);
  assert.equal(result.refUpdates.length, 1);
});

test("handleGitReceivePack handles ref deletion without a packfile", async () => {
  const command = `${"b".repeat(40)} ${ZERO_OID} refs/heads/main\u0000 report-status\n`;
  const body = concatBytes([encoder.encode(pktLine(command)), encoder.encode(PKT_FLUSH)]);
  const result = await handleGitReceivePack({ bodyBytes: body });
  assert.equal(result.ok, true);
  assert.equal(result.packOffset, -1);
  assert.equal(result.packBytes.length, 0);
  assert.equal(result.refUpdates[0].newOid, ZERO_OID);
  assert.equal(result.responseText, "000eunpack ok\n" + "0017ok refs/heads/main\n" + "0000");
});

test("handleGitReceivePack reports failure for an empty request body", async () => {
  const result = await handleGitReceivePack({ bodyBytes: new Uint8Array(0), boxName: "empty" });
  assert.equal(result.ok, false);
  assert.equal(result.refUpdates.length, 0);
  assert.equal(result.packOffset, -1);
  assert.equal(decoder.decode(result.responseBytes), result.responseText);
});

test("git accepts the generated packfile and tree objects", { skip: !gitAvailable() }, async () => {
  const snapshot = await buildWorkspaceGitObjects(workspace, { timestamp: 1_700_000_000 });
  const pack = await buildPackfile(snapshot.objects);
  const dir = mkdtempSync(join(tmpdir(), "spore-git-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd: dir, stdio: "pipe" });
    const packPath = join(dir, "objects.pack");
    writeFileSync(packPath, pack);
    const indexOutput = execFileSync("git", ["index-pack", "-v", packPath], { cwd: dir, stdio: "pipe" });
    assert.equal(indexOutput.toString().trim(), bytesToHex(pack.subarray(pack.length - 20)));
    execFileSync("git", ["unpack-objects", "-r"], { cwd: dir, input: Buffer.from(pack), stdio: "pipe" });

    const commitOut = execFileSync("git", ["cat-file", "-t", snapshot.headOid], { cwd: dir, stdio: "pipe" });
    assert.equal(commitOut.toString().trim(), "commit");
    const treeOut = execFileSync("git", ["cat-file", "-t", snapshot.treeOid], { cwd: dir, stdio: "pipe" });
    assert.equal(treeOut.toString().trim(), "tree");
    const listing = execFileSync("git", ["cat-file", "-p", snapshot.treeOid], { cwd: dir, stdio: "pipe" }).toString();
    assert.match(listing, /040000 tree [0-9a-f]{40}\tsrc\n/);
    assert.match(listing, /100644 blob [0-9a-f]{40}\tREADME\.md\n/);

    const treeContent = snapshot.objects.find((object) => object.hash === snapshot.treeOid).content;
    const hashedTree = execFileSync("git", ["hash-object", "-t", "tree", "--stdin"], {
      cwd: dir,
      input: Buffer.from(treeContent),
      stdio: "pipe",
    });
    assert.equal(hashedTree.toString().trim(), snapshot.treeOid);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("unpackPackfile and extractFilesFromCommit round-trip buildPackfile and git pack-objects", { skip: !gitAvailable() }, async () => {
  const snapshot = await buildWorkspaceGitObjects(workspace, { timestamp: 1_700_000_000 });
  const built = await buildPackfile(snapshot.objects);
  const dir = mkdtempSync(join(tmpdir(), "spore-git-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd: dir, stdio: "pipe" });
    execFileSync("git", ["unpack-objects"], { cwd: dir, input: Buffer.from(built), stdio: "pipe" });
    const real = execFileSync("git", ["pack-objects", "--stdout", "--revs"], {
      cwd: dir,
      input: Buffer.from(snapshot.headOid + "\n"),
      stdio: "pipe",
      maxBuffer: 1 << 24,
    });
    for (const pack of [built, new Uint8Array(real)]) {
      const objects = await unpackPackfile(pack);
      const files = extractFilesFromCommit(objects, snapshot.headOid);
      assert.deepEqual(Object.keys(files).sort(), Object.keys(workspace).sort());
      for (const [path, text] of Object.entries(workspace)) {
        assert.deepEqual(files[path], encoder.encode(text));
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("handleGitReceivePack returns pushedFiles from the pushed commit", async () => {
  const snapshot = await buildWorkspaceGitObjects(workspace, { timestamp: 1_700_000_000 });
  const pack = await buildPackfile(snapshot.objects);
  const command = pktLine(`${ZERO_OID} ${snapshot.headOid} refs/heads/main\0report-status\n`);
  const body = concatBytes([encoder.encode(command + PKT_FLUSH), pack]);
  const result = await handleGitReceivePack({ bodyBytes: body, existingFileMap: {} });
  assert.equal(result.ok, true);
  assert.deepEqual(result.pushedFiles["README.md"], encoder.encode(workspace["README.md"]));
});
