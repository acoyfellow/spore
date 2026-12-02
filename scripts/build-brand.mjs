import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "site", "public", "brand");
const PATTERNS = path.join(OUT, "patterns");

fs.mkdirSync(PATTERNS, { recursive: true });

const TOKENS = {
  name: "spore",
  tagline: "Negative-space Petri Eclipse alien-tech identity",
  palette: {
    obsidian: "#070B08",
    lichen: "#0E1611",
    moss: "#152219",
    lineDark: "#1E3024",
    agar: "#F5F7F3",
    paper: "#FFFFFF",
    lineLight: "#DCE3D8",
    spore: "#22C55E",
    phosphor: "#84FF4E",
    emerald: "#10B981",
    bioteal: "#14B8A6",
    inkDark: "#ECFDF2",
    inkLight: "#0E1711",
    mutedDark: "#8AA391",
    mutedLight: "#4E6154",
  },
  type: {
    display: "ObelMono, ui-monospace, SFMono-Regular, Menlo, monospace",
    mono: "ObelMono, ui-monospace, SFMono-Regular, Menlo, monospace",
  },
};

function crescentPath(cx, cy, r1, ox, oy, r2) {
  const dx = ox - cx;
  const dy = oy - cy;
  const d = Math.hypot(dx, dy);
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const xm = cx + (a * dx) / d;
  const ym = cy + (a * dy) / d;
  const ix1 = xm + (h * dy) / d;
  const iy1 = ym - (h * dx) / d;
  const ix2 = xm - (h * dy) / d;
  const iy2 = ym + (h * dx) / d;
  return `M ${ix1.toFixed(2)} ${iy1.toFixed(2)} A ${r1} ${r1} 0 1 0 ${ix2.toFixed(2)} ${iy2.toFixed(2)} A ${r2} ${r2} 0 0 1 ${ix1.toFixed(2)} ${iy1.toFixed(2)} Z`;
}

const CRESCENT_512 = crescentPath(256, 256, 200, 332, 188, 156);
const CRESCENT_64 = crescentPath(32, 32, 25, 41.5, 23.5, 19.5);

function sporeMarkShapes(opts = {}) {
  const {
    crescentFill = "#22C55E",
    e1Fill = "#84FF4E",
    e2Fill = "#4ADE80",
    e3Fill = "#14B8A6",
  } = opts;
  return `<path d="${CRESCENT_512}" fill="${crescentFill}"/>
  <circle cx="305.6" cy="190.4" r="24.8" fill="${e1Fill}"/>
  <circle cx="379.2" cy="227.2" r="20.0" fill="${e2Fill}"/>
  <circle cx="361.6" cy="131.2" r="12.0" fill="${e3Fill}"/>`;
}

const markColor = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">${sporeMarkShapes()}</svg>`;

const markBwDark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">${sporeMarkShapes({
  crescentFill: "#0E1711",
  e1Fill: "#0E1711",
  e2Fill: "#0E1711",
  e3Fill: "#0E1711",
})}</svg>`;

const markBwLight = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">${sporeMarkShapes({
  crescentFill: "#ECFDF2",
  e1Fill: "#ECFDF2",
  e2Fill: "#ECFDF2",
  e3Fill: "#ECFDF2",
})}</svg>`;

const markSolidDark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
  <rect x="24" y="24" width="464" height="464" rx="112" fill="#0E1711"/>
  <g transform="translate(56 56) scale(0.78125)">${sporeMarkShapes({
    crescentFill: "#ECFDF2",
    e1Fill: "#ECFDF2",
    e2Fill: "#ECFDF2",
    e3Fill: "#ECFDF2",
  })}</g>
</svg>`;

const markSolidLight = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
  <rect x="24" y="24" width="464" height="464" rx="112" fill="#ECFDF2"/>
  <g transform="translate(56 56) scale(0.78125)">${sporeMarkShapes({
    crescentFill: "#0E1711",
    e1Fill: "#0E1711",
    e2Fill: "#0E1711",
    e3Fill: "#0E1711",
  })}</g>
</svg>`;

const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <rect width="64" height="64" rx="16" fill="#070B08"/>
  <path d="${CRESCENT_64}" fill="#22C55E"/>
  <circle cx="38.2" cy="23.8" r="3.4" fill="#84FF4E"/>
  <circle cx="47.4" cy="28.4" r="2.7" fill="#4ADE80"/>
  <circle cx="45.2" cy="16.4" r="1.7" fill="#14B8A6"/>
</svg>`;

const lockupDark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 160" fill="none">
  <g transform="translate(16 12) scale(0.265)">${sporeMarkShapes()}</g>
  <text x="172" y="102" fill="#ECFDF2" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="76" font-weight="600" letter-spacing="-3">spore</text>
  <text x="408" y="102" fill="#84FF4E" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="22" letter-spacing="2">7.3</text>
</svg>`;

const lockupLight = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 160" fill="none">
  <g transform="translate(16 12) scale(0.265)">${sporeMarkShapes({
    crescentFill: "#15803D",
    e1Fill: "#15803D",
    e2Fill: "#16A34A",
    e3Fill: "#0F766E",
  })}</g>
  <text x="172" y="102" fill="#0E1711" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="76" font-weight="600" letter-spacing="-3">spore</text>
  <text x="408" y="102" fill="#15803D" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="22" letter-spacing="2">7.3</text>
</svg>`;

const constructionSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 840 420" fill="none">
  <rect width="840" height="420" fill="#070B08"/>
  <g stroke="#1A2C20" stroke-width="1">
    ${Array.from({ length: 22 }, (_, i) => `<line x1="${i * 40}" y1="0" x2="${i * 40}" y2="420"/>`).join("")}
    ${Array.from({ length: 11 }, (_, i) => `<line x1="0" y1="${i * 40}" x2="840" y2="${i * 40}"/>`).join("")}
  </g>
  <g transform="translate(110 -46) scale(0.8)">
    <circle cx="256" cy="256" r="200" stroke="#22C55E" stroke-opacity="0.4" stroke-dasharray="6 6"/>
    <circle cx="332" cy="188" r="156" stroke="#84FF4E" stroke-opacity="0.45" stroke-dasharray="4 6"/>
    ${sporeMarkShapes()}
  </g>
  <g font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" fill="#8AA391">
    <text x="530" y="96" fill="#84FF4E">NEGATIVE-SPACE FACEMASK</text>
    <text x="530" y="130">Head circle     (256, 256) · R = 200</text>
    <text x="530" y="156">Facemask cut    (332, 188) · R = 156</text>
    <text x="530" y="182">Eye dots (×3)   r = 25 · 20 · 12</text>
    <text x="530" y="232" fill="#4ADE80">RULE</text>
    <text x="530" y="258">Must read in 1-bit black &amp; white first.</text>
    <text x="530" y="278">The cutout is the facemask; the dots</text>
    <text x="530" y="298">are the eyes gliding to the forefront.</text>
  </g>
</svg>`;

const patternSporesDark = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48" fill="none">
  <circle cx="8" cy="8" r="1" fill="#4ADE80" fill-opacity="0.16"/>
  <circle cx="32" cy="8" r="0.8" fill="#8AA391" fill-opacity="0.1"/>
  <circle cx="20" cy="24" r="1.4" fill="#84FF4E" fill-opacity="0.22"/>
  <circle cx="44" cy="24" r="0.8" fill="#4ADE80" fill-opacity="0.12"/>
  <circle cx="8" cy="40" r="0.8" fill="#14B8A6" fill-opacity="0.15"/>
  <circle cx="32" cy="40" r="1" fill="#4ADE80" fill-opacity="0.14"/>
</svg>`;

const patternSporesLight = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48" fill="none">
  <circle cx="8" cy="8" r="1" fill="#15803D" fill-opacity="0.14"/>
  <circle cx="32" cy="8" r="0.8" fill="#0E1711" fill-opacity="0.08"/>
  <circle cx="20" cy="24" r="1.4" fill="#16A34A" fill-opacity="0.18"/>
  <circle cx="44" cy="24" r="0.8" fill="#15803D" fill-opacity="0.1"/>
  <circle cx="8" cy="40" r="0.8" fill="#0F766E" fill-opacity="0.12"/>
  <circle cx="32" cy="40" r="1" fill="#15803D" fill-opacity="0.12"/>
</svg>`;

const patternMyceliumDark = `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 72 72" fill="none">
  <path d="M0 36 H24 L36 24 L48 36 H72 M36 0 V24 M36 48 V72 M24 36 L36 48 L48 36" stroke="#22C55E" stroke-opacity="0.11" stroke-width="1"/>
  <circle cx="36" cy="24" r="1.8" fill="#84FF4E" fill-opacity="0.24"/>
  <circle cx="36" cy="48" r="1.4" fill="#14B8A6" fill-opacity="0.2"/>
</svg>`;

const patternMyceliumLight = `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 72 72" fill="none">
  <path d="M0 36 H24 L36 24 L48 36 H72 M36 0 V24 M36 48 V72 M24 36 L36 48 L48 36" stroke="#15803D" stroke-opacity="0.1" stroke-width="1"/>
  <circle cx="36" cy="24" r="1.8" fill="#16A34A" fill-opacity="0.2"/>
  <circle cx="36" cy="48" r="1.4" fill="#0F766E" fill-opacity="0.16"/>
</svg>`;

const patternRingsDark = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96" fill="none">
  <circle cx="48" cy="48" r="42" stroke="#22C55E" stroke-opacity="0.08" stroke-dasharray="3 5"/>
  <circle cx="48" cy="48" r="24" stroke="#14B8A6" stroke-opacity="0.1"/>
  <circle cx="48" cy="48" r="3" fill="#84FF4E" fill-opacity="0.22"/>
</svg>`;

const patternRingsLight = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96" fill="none">
  <circle cx="48" cy="48" r="42" stroke="#15803D" stroke-opacity="0.09" stroke-dasharray="3 5"/>
  <circle cx="48" cy="48" r="24" stroke="#0F766E" stroke-opacity="0.1"/>
  <circle cx="48" cy="48" r="3" fill="#16A34A" fill-opacity="0.2"/>
</svg>`;

function liveFaceSvg(id, bodyColor, e1Color, e2Color, e3Color) {
  return `<svg id="${id}" viewBox="0 0 64 64" width="160" height="160" fill="none" style="cursor:pointer;overflow:visible">
    <defs>
      <mask id="m-${id}">
        <rect x="0" y="0" width="64" height="64" fill="white"/>
        <circle data-facemask="1" cx="41.5" cy="23.5" r="19.5" fill="black"/>
      </mask>
    </defs>
    <g data-face-body="1">
      <circle cx="32" cy="32" r="25" fill="${bodyColor}" mask="url(#m-${id})"/>
      <g data-face-eyes="1">
        <ellipse data-e1="1" cx="38.2" cy="23.8" rx="3.1" ry="3.1" fill="${e1Color}"/>
        <ellipse data-e2="1" cx="47.4" cy="28.4" rx="2.5" ry="2.5" fill="${e2Color}"/>
        <ellipse data-e3="1" cx="45.2" cy="16.4" rx="1.5" ry="1.5" fill="${e3Color}"/>
      </g>
    </g>
  </svg>`;
}

const brandHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>spore brand</title>
<link rel="icon" href="/brand/spore-favicon.svg" type="image/svg+xml">
<style>
@font-face{font-family:"ObelMono";src:url("/fonts/ObelMono-VF.woff2") format("woff2");font-weight:100 900;font-display:swap}
:root{
  --bg:#070B08;--raise:#0E1611;--line:#1E3024;--text:#ECFDF2;--dim:#8AA391;--faint:#556B5C;--spore:#22C55E;--phosphor:#84FF4E;--teal:#14B8A6;
  --mono:"ObelMono",ui-monospace,SFMono-Regular,Menlo,monospace;
}
*{box-sizing:border-box}
body{
  margin:0;background:var(--bg);color:var(--text);font:400 14px/1.6 var(--mono);
  background-image:radial-gradient(ellipse 70% 40% at 50% -10%,rgba(34,197,94,.16),transparent 65%),url("/brand/patterns/spores-dark.svg");
  -webkit-font-smoothing:antialiased;
}
.wrap{max-width:980px;margin:0 auto;padding:52px 24px 96px}
header{display:flex;align-items:center;justify-content:space-between;gap:24px;padding-bottom:34px;border-bottom:1px solid var(--line)}
header p{margin:6px 0 0;color:var(--dim);font-size:13px}
a{color:var(--phosphor);text-decoration:none}
a:hover{text-decoration:underline}
h1{font-size:24px;font-weight:600;margin:0;letter-spacing:-.02em}
h2{font-size:15px;font-weight:600;margin:0 0 8px;letter-spacing:.08em;text-transform:uppercase;color:var(--spore)}
section{padding:44px 0;border-bottom:1px solid var(--line)}
.lede{color:var(--dim);margin:0 0 24px;max-width:62ch;font-size:13px}
.grid{display:grid;gap:16px}
.g2{grid-template-columns:repeat(2,1fr)}
.g3{grid-template-columns:repeat(3,1fr)}
.g4{grid-template-columns:repeat(4,1fr)}
@media(max-width:740px){.g2,.g3,.g4{grid-template-columns:1fr}}
.tile{border-radius:10px;padding:30px 24px 36px;display:grid;place-items:center;min-height:190px;position:relative;box-shadow:inset 0 0 0 1px var(--line)}
.tile.ink{background:#070B08}
.tile.paper{background:#F5F7F3;box-shadow:inset 0 0 0 1px #DCE3D8}
.tile.raise{background:#0E1611}
.tile.bio{background:linear-gradient(135deg,#22C55E,#84FF4E)}
.tile small{position:absolute;left:12px;bottom:10px;font-size:11px;color:var(--faint)}
.tile.paper small{color:#4E6154}
.tile.bio small{color:#052E16}
.tile img{max-width:100%;display:block}
.big-sw{border-radius:10px;padding:18px;min-height:124px;display:flex;flex-direction:column;justify-content:flex-end;gap:3px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.08)}
.big-sw b{font-weight:600;font-size:13px}
.big-sw code{font-size:12px;opacity:.82}
.pat{min-height:170px;background-repeat:repeat}
.sizes{display:flex;align-items:flex-end;gap:32px;flex-wrap:wrap}
.sizes figure{margin:0;display:grid;gap:10px;justify-items:center}
figcaption{font-size:11px;color:var(--faint)}
.files{width:100%;border-collapse:collapse;font-size:13px}
.files td{padding:10px 0;border-bottom:1px solid var(--line)}
.files td:first-child{width:290px}
</style>
</head>
<body>
<div class="wrap">
<header>
  <div>
    <h1>spore brand</h1>
    <p>Negative-space Petri Eclipse identity · Generated by <code>scripts/build-brand.mjs</code> · <a href="/">Back to spore</a> · <a href="/docs">Docs</a></p>
  </div>
  <img src="/brand/spore-lockup-dark.svg" width="176" alt="spore">
</header>

<section>
  <h2>01 · Mark &amp; Lockups</h2>
  <p class="lede">Works in flat 1-bit black and white first. The circular cutout of the moon is the character's negative-space facemask; the three circles inside are its eyes.</p>
  <div class="grid g2">
    <div class="tile ink"><img src="/brand/spore-mark.svg" width="164" alt="spore mark on obsidian"><small>spore-mark.svg · obsidian</small></div>
    <div class="tile paper"><img src="/brand/spore-mark.svg" width="164" alt="spore mark on agar"><small>spore-mark.svg · agar light</small></div>
    <div class="tile raise"><img src="/brand/spore-lockup-dark.svg" width="320" alt="spore lockup dark"><small>spore-lockup-dark.svg</small></div>
    <div class="tile paper"><img src="/brand/spore-lockup-light.svg" width="320" alt="spore lockup light"><small>spore-lockup-light.svg</small></div>
  </div>
</section>

<section>
  <h2>02 · Monochrome (1-Bit First)</h2>
  <p class="lede">Pure flat shapes — zero gradients, zero 3D shading, zero glows. Every line weight and negative-space cutout holds cleanly from 16px favicon to print stamp.</p>
  <div class="grid g3">
    <div class="tile paper"><img src="/brand/spore-mark-bw-dark.svg" width="136" alt="mono dark"><small>spore-mark-bw-dark.svg</small></div>
    <div class="tile ink"><img src="/brand/spore-mark-bw-light.svg" width="136" alt="mono light"><small>spore-mark-bw-light.svg</small></div>
    <div class="tile bio"><img src="/brand/spore-mark-bw-dark.svg" width="136" alt="mono on phosphor"><small>spore-mark-bw-dark on phosphor</small></div>
    <div class="tile paper"><img src="/brand/spore-mark-solid-dark.svg" width="136" alt="solid dark"><small>spore-mark-solid-dark.svg</small></div>
    <div class="tile ink"><img src="/brand/spore-mark-solid-light.svg" width="136" alt="solid light"><small>spore-mark-solid-light.svg</small></div>
    <div class="tile ink">
      <div class="sizes">
        <figure><img src="/brand/spore-favicon.svg" width="48" alt="48px"><figcaption>48px</figcaption></figure>
        <figure><img src="/brand/spore-favicon.svg" width="24" alt="24px"><figcaption>24px</figcaption></figure>
        <figure><img src="/brand/spore-favicon.svg" width="16" alt="16px"><figcaption>16px</figcaption></figure>
      </div>
      <small>spore-favicon.svg</small>
    </div>
  </div>
</section>

<section>
  <h2>03 · Negative-Space Motion &amp; Construction</h2>
  <p class="lede">Move your pointer across any tile (or click to poke): the negative-space circular facemask glides forward across the circle while the 3 eye dots turn to look at you and blink — purely in flat 2D vector geometry.</p>
  <div class="grid g3" style="margin-bottom:16px">
    <div class="tile paper" style="min-height:240px">${liveFaceSvg("face-bw-paper", "#0E1711", "#0E1711", "#0E1711", "#0E1711")}<small>1-bit black on paper</small></div>
    <div class="tile ink" style="min-height:240px">${liveFaceSvg("face-bw-ink", "#ECFDF2", "#ECFDF2", "#ECFDF2", "#ECFDF2")}<small>1-bit white on obsidian</small></div>
    <div class="tile ink" style="min-height:240px">${liveFaceSvg("face-bio", "#22C55E", "#84FF4E", "#4ADE80", "#14B8A6")}<small>phosphor on obsidian</small></div>
  </div>
  <div class="tile ink" style="padding:16px"><img src="/brand/construction.svg" width="840" alt="spore construction grid"></div>
</section>

<section>
  <h2>04 · Bioluminescent Palette</h2>
  <p class="lede">Deep volcanic obsidian in dark mode, clean agar paper in light mode, lit by phosphor green and bio-teal signals.</p>
  <div class="grid g4">
    <div class="big-sw" style="background:#070B08;color:#ECFDF2"><b>Obsidian</b><code>#070B08</code></div>
    <div class="big-sw" style="background:#0E1611;color:#ECFDF2"><b>Lichen</b><code>#0E1611</code></div>
    <div class="big-sw" style="background:#F5F7F3;color:#0E1711"><b>Agar</b><code>#F5F7F3</code></div>
    <div class="big-sw" style="background:#22C55E;color:#052E16"><b>Spore</b><code>#22C55E</code></div>
    <div class="big-sw" style="background:#84FF4E;color:#052E16"><b>Phosphor</b><code>#84FF4E</code></div>
    <div class="big-sw" style="background:#10B981;color:#042F2E"><b>Emerald</b><code>#10B981</code></div>
    <div class="big-sw" style="background:#14B8A6;color:#042F2E"><b>Bio-Teal</b><code>#14B8A6</code></div>
    <div class="big-sw" style="background:#1E3024;color:#ECFDF2"><b>Membrane</b><code>#1E3024</code></div>
  </div>
</section>

<section>
  <h2>05 · Surface Textures</h2>
  <p class="lede">Subtle tileable SVG textures engineered for both dark obsidian and light agar surfaces without hurting terminal legibility.</p>
  <div class="grid g3">
    <div class="tile ink pat" style="background-image:url('/brand/patterns/spores-dark.svg')"><small>patterns/spores-dark.svg</small></div>
    <div class="tile ink pat" style="background-image:url('/brand/patterns/mycelium-dark.svg')"><small>patterns/mycelium-dark.svg</small></div>
    <div class="tile ink pat" style="background-image:url('/brand/patterns/rings-dark.svg')"><small>patterns/rings-dark.svg</small></div>
    <div class="tile paper pat" style="background-image:url('/brand/patterns/spores-light.svg')"><small>patterns/spores-light.svg</small></div>
    <div class="tile paper pat" style="background-image:url('/brand/patterns/mycelium-light.svg')"><small>patterns/mycelium-light.svg</small></div>
    <div class="tile paper pat" style="background-image:url('/brand/patterns/rings-light.svg')"><small>patterns/rings-light.svg</small></div>
  </div>
</section>

<section style="border-bottom:none">
  <h2>06 · Assets</h2>
  <table class="files">
    <tr><td><a href="/brand/spore-mark.svg">spore-mark.svg</a></td><td>Primary flat Petri Eclipse mark</td></tr>
    <tr><td><a href="/brand/spore-lockup-dark.svg">spore-lockup-dark.svg</a></td><td>Mark + wordmark for dark surfaces</td></tr>
    <tr><td><a href="/brand/spore-lockup-light.svg">spore-lockup-light.svg</a></td><td>Mark + wordmark for light surfaces</td></tr>
    <tr><td><a href="/brand/spore-mark-bw-dark.svg">spore-mark-bw-dark.svg</a></td><td>1-bit monochrome dark ink</td></tr>
    <tr><td><a href="/brand/spore-mark-bw-light.svg">spore-mark-bw-light.svg</a></td><td>1-bit monochrome light ink</td></tr>
    <tr><td><a href="/brand/spore-favicon.svg">spore-favicon.svg</a></td><td>Simplified 16px/32px favicon</td></tr>
    <tr><td><a href="/brand/construction.svg">construction.svg</a></td><td>Negative-space facemask construction</td></tr>
    <tr><td><a href="/brand/tokens.json">tokens.json</a></td><td>Palette and typography tokens</td></tr>
  </table>
</section>
</div>
<script type="module">
import { mountSporeFace } from "/brand/spore-face.js";
for (const id of ["face-bw-paper", "face-bw-ink", "face-bio"]) {
  const el = document.getElementById(id);
  if (el) mountSporeFace(el, { reach: 680 });
}
</script>
</body>
</html>
`;

const files = [
  ["spore-mark.svg", markColor],
  ["spore-mark-bw-dark.svg", markBwDark],
  ["spore-mark-bw-light.svg", markBwLight],
  ["spore-mark-solid-dark.svg", markSolidDark],
  ["spore-mark-solid-light.svg", markSolidLight],
  ["spore-favicon.svg", faviconSvg],
  ["spore-lockup-dark.svg", lockupDark],
  ["spore-lockup-light.svg", lockupLight],
  ["construction.svg", constructionSvg],
  ["tokens.json", JSON.stringify(TOKENS, null, 2) + "\n"],
  ["index.html", brandHtml],
  ["patterns/spores-dark.svg", patternSporesDark],
  ["patterns/spores-light.svg", patternSporesLight],
  ["patterns/mycelium-dark.svg", patternMyceliumDark],
  ["patterns/mycelium-light.svg", patternMyceliumLight],
  ["patterns/rings-dark.svg", patternRingsDark],
  ["patterns/rings-light.svg", patternRingsLight],
];

for (const [rel, content] of files) {
  const dest = path.join(OUT, rel);
  fs.writeFileSync(dest, content, "utf8");
}

console.log(`Generated ${files.length} brand assets in ${path.relative(ROOT, OUT)}`);
