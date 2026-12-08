import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import vm from "node:vm";
import { buildLabSeedFiles } from "../src/spores/lab-seed-files.mjs";
import { detectPreviewEntrypoint } from "../src/box-preview.mjs";

const SLASHES = String.fromCharCode(47, 47);
const TEST_ORIGIN = "https:" + SLASHES + "preview.spore.internal";

test("lab-kitchen-sink ships 16 nested files across 7 folders and executes real nested ESM Worker routes + MCP", async () => {
  const files = buildLabSeedFiles("lab-kitchen-sink");
  assert.ok(files);
  const paths = Object.keys(files).sort((a, b) => a.localeCompare(b));
  assert.equal(paths.length, 16);
  assert.deepEqual(detectPreviewEntrypoint(files), { mode: "worker-js", entryPath: "worker.mjs" });

  const folders = new Set(paths.filter((p) => p.includes("/")).map((p) => p.slice(0, p.lastIndexOf("/"))));
  for (const expected of ["src", "src/api", "src/mcp", "src/lib", "src/ui", "data", "native", "scripts"]) {
    assert.ok(folders.has(expected), `missing folder ${expected}`);
  }
  assert.equal(JSON.parse(files["rail.json"]).scout, true);

  const root = await mkdtemp(join(tmpdir(), "spore-kitchen-sink-"));
  try {
    for (const [rel, content] of Object.entries(files)) {
      const full = join(root, rel);
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, content, "utf8");
    }
    const mod = await import(pathToFileURL(join(root, "worker.mjs")).href);

    const homeRes = await mod.default.fetch(
      new Request(`${TEST_ORIGIN}/`, { headers: { "x-spore-preview-box": "lab-kitchen-sink", "x-spore-app-base": "/app/lab-kitchen-sink" } })
    );
    assert.equal(homeRes.status, 200);
    assert.ok((homeRes.headers.get("content-security-policy") || "").includes("object-src 'none'"));
    const html = await homeRes.text();
    assert.ok(html.includes("Kitchen Sink"));
    assert.ok(html.includes("/app/lab-kitchen-sink"));
    const scriptStart = html.indexOf("<script>");
    const scriptEnd = html.lastIndexOf("</script>");
    assert.ok(scriptStart > 0 && scriptEnd > scriptStart);
    assert.doesNotThrow(() => new vm.Script(html.slice(scriptStart + 8, scriptEnd)));

    const healthRes = await mod.default.fetch(new Request(`${TEST_ORIGIN}/api/health`));
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.zeroContainers, true);
    assert.equal(health.fileCount, 16);

    const filteredRes = await mod.default.fetch(new Request(`${TEST_ORIGIN}/api/items?q=mcp`));
    const filtered = await filteredRes.json();
    assert.equal(filtered.ok, true);
    assert.equal(filtered.count, 1);

    const createdRes = await mod.default.fetch(
      new Request(`${TEST_ORIGIN}/api/items`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "nested-test-item", folder: "src/api", kind: "test" }),
      })
    );
    assert.equal(createdRes.status, 201);
    const created = await createdRes.json();
    assert.equal(created.ok, true);

    const mcpListRes = await mod.default.fetch(
      new Request(`${TEST_ORIGIN}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      })
    );
    const mcpList = await mcpListRes.json();
    assert.equal(mcpList.result.tools.length, 3);

    const mcpCallRes = await mod.default.fetch(
      new Request(`${TEST_ORIGIN}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "kitchen_checksum", arguments: { text: "spore-kitchen-sink" } },
        }),
      })
    );
    const mcpCall = await mcpCallRes.json();
    const parsed = JSON.parse(mcpCall.result.content[0].text);
    assert.equal(parsed.algorithm, "fnv1a-32");
    assert.match(parsed.hex, /^[0-9a-f]{8}$/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
