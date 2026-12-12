import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import canonicalDescriptions from "../shared/spore-descriptions.json" with { type: "json" };
import { SHOWCASE_PUBLIC_BOXES } from "../src/community.mjs";
import { auditCrossRouteEntityParity } from "../src/scout-engine.mjs";
import { SPORES } from "../src/spores.mjs";
import { buildLabSeedFiles } from "../src/spores/lab-seed-files.mjs";

test("all 61 spores share one canonical description across Home catalog, SHOWCASE_PUBLIC_BOXES, SPORES, and seeded READMEs", () => {
  const catalogSrc = fs.readFileSync(new URL("../site/src/labs-catalog.ts", import.meta.url), "utf8");
  const ids = Object.keys(canonicalDescriptions);
  assert.equal(ids.length, 61);

  for (const id of ids) {
    const desc = canonicalDescriptions[id];
    assert.ok(desc.length > 10, `empty canonical description for ${id}`);
    const escaped = JSON.stringify(desc);
    assert.ok(catalogSrc.indexOf(escaped) !== -1, `labs-catalog.ts drifted for ${id}`);
    const seed = buildLabSeedFiles(`lab-${id}`);
    assert.ok(seed && typeof seed["README.md"] === "string", `missing README seed for lab-${id}`);
    if (id !== "kitchen-sink") {
      assert.ok(seed["README.md"].indexOf(desc) !== -1, `seeded README.md drifted for lab-${id}`);
    }
  }

  for (const box of SHOWCASE_PUBLIC_BOXES) {
    const labId = box.name.startsWith("lab-") ? box.name.slice(4) : box.name;
    if (canonicalDescriptions[labId]) {
      assert.equal(box.description, canonicalDescriptions[labId], `SHOWCASE_PUBLIC_BOXES drifted for ${box.name}`);
    }
  }

  for (const spore of SPORES) {
    if (canonicalDescriptions[spore.id]) {
      assert.equal(spore.tagline, canonicalDescriptions[spore.id], `SPORES tagline drifted for ${spore.id}`);
    }
  }
});

test("lab-polyglot seeds real runnable backend worker, benchmark scripts, and multi-language sources", () => {
  const files = buildLabSeedFiles("lab-polyglot");
  const expected = [
    "README.md",
    "worker.mjs",
    "bench.sh",
    "blood_bench.sh",
    "pipe.sh",
    "libcf_coproc.sh",
    "hello.blood",
    "hello.c",
    "hello.js",
    "hello.py",
    "hello.lua",
    "hello.sql",
    "index.html",
    "spore.json",
  ];
  for (const name of expected) {
    assert.equal(typeof files[name], "string", `missing ${name} in lab-polyglot`);
    assert.ok(files[name].length > 10, `empty ${name} in lab-polyglot`);
  }
});

test("Scout auditCrossRouteEntityParity passes synced pages and catches ENTITY_COPY_DRIFT on drift", () => {
  const synced = auditCrossRouteEntityParity([
    {
      route: "/",
      html: '<article data-scout-entity="spore:polyglot"><p data-scout-field="description">Run 12 runtimes in one DO.</p></article>',
    },
    {
      route: "/spore/polyglot",
      html: '<section data-scout-canonical-entity="spore:polyglot"><p data-scout-canonical-field="description">Run 12 runtimes in one DO.</p></section>',
    },
  ]);
  assert.equal(synced.ok, true);
  assert.equal(synced.checkedReferences, 1);
  assert.equal(synced.findings.length, 0);

  const drifted = auditCrossRouteEntityParity([
    {
      route: "/",
      html: '<article data-scout-entity="spore:polyglot"><p data-scout-field="description">Old homepage copy.</p></article>',
    },
    {
      route: "/spore/polyglot",
      html: '<section data-scout-canonical-entity="spore:polyglot"><p data-scout-canonical-field="description">New repo description.</p></section>',
    },
  ]);
  assert.equal(drifted.ok, false);
  assert.equal(drifted.findings.length, 1);
  assert.equal(drifted.findings[0].rule, "ENTITY_COPY_DRIFT");
  assert.equal(drifted.findings[0].severity, "high");
});
