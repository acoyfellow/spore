import assert from "node:assert/strict";
import test from "node:test";
import { runBuildTool } from "../src/build-isolate.mjs";
import { buildSite } from "../src/preview-build.mjs";
import { PREBUILT_PREFIX, sha256Hex } from "../src/preview-prebuilt.mjs";
import { LIGHTNING_WASM, STYLE_FILES, STYLE_TOOLS, compileSiteStyles, findCandidates } from "../src/site-styles.mjs";

const encoder = new TextEncoder();
const find = (text, path) => [...findCandidates(text, path)].sort((a, b) => (a < b ? -1 : 1));

test("class names are found where Tailwind's native scanner finds them", () => {
  const cases = [
    ['<p class="flex mt-[2px] hover:w-1/2">', ["flex", "hover:w-1/2", "mt-[2px]"]],
    ["'p-1.5'", ["p-1.5"]],
    ["{outline: none}", []],
    [" outline: none;", ["outline"]],
    ["<b>outline</b>", ["outline"]],
    [String.raw`'flex\n'`, ["flex"]],
    [" outline}", []],
    ["'2xl:flex' '-mt-1' '!w-1' '*:flex' '@md:flex'", ["!w-1", "*:flex", "-mt-1", "2xl:flex", "@md:flex"]],
    ["'[color:red]' '[fd00::1]' '[outline]'", ["[color:red]"]],
    ["\"[&_svg:not([class*='size-'])]:size-4\"", ["[&_svg:not([class*='size-'])]:size-4"]],
    ["'w-(--gap)' var(--sp-r)", ["--gap", "--sp-r", "w-(--gap)"]],
    ["'w-[a b' 'w-(", []],
  ];
  for (const [text, expected] of cases) {
    const found = find(text);
    for (const name of expected) {assert.ok(found.includes(name), `${name} in ${text}, found ${found}`);}
    if (expected.length === 0) {assert.deepEqual(found.filter((name) => /outline|w-/.test(name)), [], text);}
  }
  assert.ok(!find("'[fd00::1]' '[outline]'").some((name) => name.startsWith("[")));
  assert.deepEqual(find(".flex { color: var(--sp-text) }", "a.css"), ["--sp-text"]);
  assert.ok(find("<p class:cursor-grab={on}>", "a.svelte").includes("cursor-grab"));
  assert.ok(!find("<p class:cursor-grab={on}>", "a.html").includes("cursor-grab"));
});

function createSite({ files = {}, integrity = "sha512-a", result = {} } = {}) {
  const workspace = new Map(Object.entries({
    "site/package-lock.json": JSON.stringify({ packages: { "node_modules/tailwindcss": { integrity } } }),
    "site/index.html": '<head>\n</head>\n<body class="bg-red-500">\n<script type="module" src="/src/main.ts"></script>\n</body>\n',
    "site/src/main.ts": 'const name = "mt-2";',
    "site/src/app.css": '@import "tailwindcss";',
    "site/public/og.png": "grid",
    "src/other.ts": '"mt-9"',
    ...files,
  }).map(([path, text]) => [path, encoder.encode(text)]));
  const tools = new Map([[STYLE_TOOLS, JSON.stringify({ integrity: { "node_modules/tailwindcss": "sha512-a" }, stylesheets: { tailwindcss: "@theme{}" }, script: "tools" })], [LIGHTNING_WASM, new Uint8Array([1, 2])]]);
  const calls = [];
  const run = async (options) => {
    calls.push(options);
    return { css: "a{}\n", used: ["site/src/app.css", "tailwindcss"], ...result };
  };
  return { workspace, tools, calls, compile: () => compileSiteStyles({ workspace, tools, run }) };
}

test("site styles are compiled from the class names in site files only", async () => {
  const { calls, compile } = createSite();
  assert.equal(await compile(), "a{}\n");
  const [{ input, modules }] = calls;
  assert.deepEqual(["bg-red-500", "mt-2", "mt-9", "grid"].map((name) => input.candidates.includes(name)), [true, true, false, false]);
  assert.deepEqual(input.stylesheets, { "site/src/app.css": '@import "tailwindcss";', tailwindcss: "@theme{}" });
  assert.equal(modules["lightningcss.wasm"].wasm.byteLength, 2);
});

test("site styles are refused when Spore would get them wrong", async () => {
  await assert.rejects(createSite({ integrity: "sha512-b" }).compile(), /do not match node_modules\/tailwindcss/);
  await assert.rejects(createSite({ files: { "site/src/extra.css": "b{}" } }).compile(), /extra\.css is not imported/);
  await assert.rejects(createSite({ result: { css: "a{background:url(./a.png)}" } }).compile(), /Relative stylesheet URLs/);
  await assert.rejects(createSite({ result: { css: undefined } }).compile(), /invalid result/);
  assert.equal(await createSite({ result: { css: 'a{background:url("/a.png") url(data:x)}' } }).compile(), 'a{background:url("/a.png") url(data:x)}');
});

test("a site build loads each step's tools apart and names the stylesheet by its content", async () => {
  const { workspace } = createSite();
  const names = [...STYLE_FILES, "node_modules/esbuild-wasm/esbuild.wasm", "node_modules/esbuild-wasm/esm/browser.min.js", "site/node_modules/effect.sources.json"];
  const blobs = new Map(await Promise.all(names.map(async (name) => [`${PREBUILT_PREFIX}${await sha256Hex(encoder.encode(name))}`, encoder.encode(name)])));
  const buildFiles = Object.fromEntries(await Promise.all(names.map(async (name) => [name, { sha256: await sha256Hex(encoder.encode(name)), bytes: name.length }])));
  workspace.set("preview-prebuilt.json", encoder.encode(JSON.stringify({ buildFiles })));
  const bucket = { get: async (key) => ({ size: blobs.get(key).length, arrayBuffer: async () => blobs.get(key).slice().buffer }) };
  const seen = [];
  const build = () => buildSite({
    workspace, bucket, commit: "a".repeat(40), loader: {},
    compileStyles: async ({ tools }) => (seen.push([...tools.keys()]), "a{}\n"),
    bundle: async ({ tools, styles }) => (seen.push([...tools.keys()]), new Map([["index.html", styles[0]]])),
  });
  const { files } = await build();
  const style = `assets/index-${(await sha256Hex(encoder.encode("a{}\n"))).slice(0, 8)}.css`;
  assert.deepEqual(seen, [names.slice(0, 2), names.slice(2)]);
  assert.equal(new TextDecoder().decode([...files].find(([path]) => path.endsWith("index.html"))[1].bytes), style);
  assert.ok([...files.keys()].some((path) => path.endsWith(style)));
  workspace.set("preview-prebuilt.json", encoder.encode("{}"));
  await assert.rejects(build(), /does not pin the build tool/);
});

test("build tools run without network or bindings, and time out", async () => {
  let options;
  const loader = { get: (_name, create) => {
    options = create();
    return { getEntrypoint: () => ({ fetch: () => new Promise(() => {}) }) };
  } };
  await assert.rejects(runBuildTool({ loader, name: "styles", main: "x", modules: {}, input: {}, timeoutMs: 5 }), /styles step did not finish within 5 ms/);
  assert.deepEqual([options.globalOutbound, options.env], [null, {}]);
});
