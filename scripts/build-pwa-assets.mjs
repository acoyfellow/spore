import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");
const PUB = path.join(ROOT, "site", "public");
const BRAND = path.join(PUB, "brand");
const SRC_ASSETS = path.join(ROOT, "src", "assets");

fs.mkdirSync(PUB, { recursive: true });
fs.mkdirSync(BRAND, { recursive: true });
fs.mkdirSync(SRC_ASSETS, { recursive: true });

async function loadSharp() {
  const candidates = [
    "sharp",
    path.resolve(ROOT, "..", "customer0", "node_modules", "sharp", "lib", "index.js"),
  ];
  for (const c of candidates) {
    try {
      const mod = await import(c.startsWith("/") ? pathToFileURL(c).href : c);
      if (mod?.default) return mod.default;
    } catch {}
  }
  return null;
}

const SPORE_STATE0_LIGHT = `
  <path d="M 31.08 7.02 A 25 25 0 1 0 56.73 35.68 A 19.5 19.5 0 0 1 31.08 7.02 Z" fill="#15803D"/>
  <circle cx="38.2" cy="23.8" r="3.1" fill="#15803D"/>
  <circle cx="47.4" cy="28.4" r="2.5" fill="#15803D"/>
  <circle cx="45.2" cy="16.4" r="1.5" fill="#0F766E"/>
`;

const SPORE_STATE0_DARK = `
  <path d="M 31.08 7.02 A 25 25 0 1 0 56.73 35.68 A 19.5 19.5 0 0 1 31.08 7.02 Z" fill="#22C55E"/>
  <circle cx="38.2" cy="23.8" r="3.1" fill="#84FF4E"/>
  <circle cx="47.4" cy="28.4" r="2.5" fill="#4ADE80"/>
  <circle cx="45.2" cy="16.4" r="1.5" fill="#2DD4BF"/>
`;

const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <style>
    .sp-dish { fill: #15803D; }
    .sp-dot1 { fill: #15803D; }
    .sp-dot2 { fill: #15803D; }
    .sp-dot3 { fill: #0F766E; }
    @media (prefers-color-scheme: dark) {
      .sp-dish { fill: #22C55E; }
      .sp-dot1 { fill: #84FF4E; }
      .sp-dot2 { fill: #4ADE80; }
      .sp-dot3 { fill: #2DD4BF; }
    }
  </style>
  <g transform="translate(-3.84, -3.84) scale(1.12)">
    <path class="sp-dish" d="M 31.08 7.02 A 25 25 0 1 0 56.73 35.68 A 19.5 19.5 0 0 1 31.08 7.02 Z"/>
    <circle class="sp-dot1" cx="38.2" cy="23.8" r="3.1"/>
    <circle class="sp-dot2" cx="47.4" cy="28.4" r="2.5"/>
    <circle class="sp-dot3" cx="45.2" cy="16.4" r="1.5"/>
  </g>
</svg>
`;

const FAVICON_PNG_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <g transform="translate(-3.84, -3.84) scale(1.12)">${SPORE_STATE0_DARK}</g>
</svg>
`;

const ICON_ANY_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
  <rect width="512" height="512" rx="112" fill="#070B08"/>
  <rect x="8" y="8" width="496" height="496" rx="104" stroke="#1E3024" stroke-width="8"/>
  <g transform="translate(56, 56) scale(6.25)">${SPORE_STATE0_DARK}</g>
</svg>
`;

const ICON_FULLBLEED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
  <rect width="512" height="512" fill="#070B08"/>
  <g transform="translate(88, 88) scale(5.25)">${SPORE_STATE0_DARK}</g>
</svg>
`;

const ICON_MASKABLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
  <rect width="512" height="512" fill="#070B08"/>
  <g transform="translate(112, 112) scale(4.5)">${SPORE_STATE0_DARK}</g>
</svg>
`;

const OG_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630" fill="none">
  <defs>
    <radialGradient id="glow" cx="50%" cy="50%" r="48%">
      <stop offset="0%" stop-color="#22C55E" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#070B08" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="630" fill="#070B08"/>
  <rect width="1200" height="630" fill="url(#glow)"/>
  <g transform="translate(420, 135) scale(5.625)">${SPORE_STATE0_DARK}</g>
</svg>
`;

const sharp = await loadSharp();
if (!sharp) {
  throw new Error("sharp is required to render exact-ratio PWA and OG PNG assets.");
}

fs.writeFileSync(path.join(PUB, "favicon.svg"), FAVICON_SVG);
fs.writeFileSync(path.join(BRAND, "spore-favicon.svg"), FAVICON_SVG);
void SPORE_STATE0_LIGHT;

async function svgToPng(svg, width, height, dest, { alpha = true } = {}) {
  const buf = Buffer.from(svg, "utf8");
  let img = sharp(buf, { density: 288 }).resize(width, height, { fit: "fill" });
  if (!alpha) {img = img.flatten({ background: "#070B08" });}
  await img.png({ compressionLevel: 9, palette: width <= 512 }).toFile(dest);
}

await svgToPng(FAVICON_PNG_SVG, 16, 16, path.join(PUB, "favicon-16x16.png"));
await svgToPng(FAVICON_PNG_SVG, 32, 32, path.join(PUB, "favicon-32x32.png"));
await svgToPng(FAVICON_PNG_SVG, 48, 48, path.join(PUB, "favicon-48x48.png"));
await svgToPng(ICON_ANY_SVG, 192, 192, path.join(PUB, "icon-192.png"));
await svgToPng(ICON_ANY_SVG, 512, 512, path.join(PUB, "icon-512.png"));
await svgToPng(ICON_ANY_SVG, 192, 192, path.join(SRC_ASSETS, "icon-192.png"));
await svgToPng(ICON_ANY_SVG, 512, 512, path.join(SRC_ASSETS, "icon-512.png"));
await svgToPng(ICON_FULLBLEED_SVG, 180, 180, path.join(PUB, "apple-touch-icon.png"), { alpha: false });
await svgToPng(ICON_MASKABLE_SVG, 192, 192, path.join(PUB, "icon-maskable-192.png"), { alpha: false });
await svgToPng(ICON_MASKABLE_SVG, 512, 512, path.join(PUB, "icon-maskable-512.png"), { alpha: false });
await svgToPng(OG_SVG, 1200, 630, path.join(PUB, "og.png"), { alpha: false });
await svgToPng(OG_SVG, 1200, 630, path.join(SRC_ASSETS, "og.png"), { alpha: false });

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "spore-ico-"));
const icoPy = path.join(tmpDir, "ico.py");
fs.writeFileSync(
  icoPy,
  `import sys
from PIL import Image
img = Image.open(sys.argv[1]).convert("RGBA")
img.save(sys.argv[2], format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])
`
);
const favIcoSrc = path.join(tmpDir, "favicon-256.png");
await svgToPng(FAVICON_PNG_SVG, 256, 256, favIcoSrc);
execFileSync("python3", [icoPy, favIcoSrc, path.join(PUB, "favicon.ico")], {
  stdio: "inherit",
});
fs.rmSync(path.join(PUB, "favicon-48x48.png"), { force: true });
fs.rmSync(tmpDir, { recursive: true, force: true });

console.log("Generated off-center moon/tray Spore favicons, PWA icons, and clean logo-only 1200x630 OG.");
