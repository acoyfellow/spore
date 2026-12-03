import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const PUB = path.join(ROOT, "site", "public");
const SRC_ASSETS = path.join(ROOT, "src", "assets");

fs.mkdirSync(PUB, { recursive: true });
fs.mkdirSync(SRC_ASSETS, { recursive: true });

const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <rect width="64" height="64" rx="16" fill="#070B08"/>
  <path d="M 31.08 7.02 A 25 25 0 1 0 56.73 35.68 A 19.5 19.5 0 0 1 31.08 7.02 Z" fill="#22C55E"/>
  <circle cx="38.2" cy="23.8" r="3.4" fill="#84FF4E"/>
  <circle cx="47.4" cy="28.4" r="2.7" fill="#4ADE80"/>
  <circle cx="45.2" cy="16.4" r="1.7" fill="#14B8A6"/>
</svg>
`;

const ICON_ANY_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
  <rect width="512" height="512" rx="112" fill="#070B08"/>
  <rect x="8" y="8" width="496" height="496" rx="104" stroke="#1E3024" stroke-width="8"/>
  <g transform="translate(56, 56) scale(6.25)">
    <path d="M 31.08 7.02 A 25 25 0 1 0 56.73 35.68 A 19.5 19.5 0 0 1 31.08 7.02 Z" fill="#22C55E"/>
    <circle cx="38.2" cy="23.8" r="3.4" fill="#84FF4E"/>
    <circle cx="47.4" cy="28.4" r="2.7" fill="#4ADE80"/>
    <circle cx="45.2" cy="16.4" r="1.7" fill="#14B8A6"/>
  </g>
</svg>
`;

const ICON_FULLBLEED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
  <rect width="512" height="512" fill="#070B08"/>
  <g transform="translate(88, 88) scale(5.25)">
    <path d="M 31.08 7.02 A 25 25 0 1 0 56.73 35.68 A 19.5 19.5 0 0 1 31.08 7.02 Z" fill="#22C55E"/>
    <circle cx="38.2" cy="23.8" r="3.4" fill="#84FF4E"/>
    <circle cx="47.4" cy="28.4" r="2.7" fill="#4ADE80"/>
    <circle cx="45.2" cy="16.4" r="1.7" fill="#14B8A6"/>
  </g>
</svg>
`;

const ICON_MASKABLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
  <rect width="512" height="512" fill="#070B08"/>
  <g transform="translate(112, 112) scale(4.5)">
    <path d="M 31.08 7.02 A 25 25 0 1 0 56.73 35.68 A 19.5 19.5 0 0 1 31.08 7.02 Z" fill="#22C55E"/>
    <circle cx="38.2" cy="23.8" r="3.4" fill="#84FF4E"/>
    <circle cx="47.4" cy="28.4" r="2.7" fill="#4ADE80"/>
    <circle cx="45.2" cy="16.4" r="1.7" fill="#14B8A6"/>
  </g>
</svg>
`;

const OG_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630" fill="none">
  <defs>
    <radialGradient id="glow" cx="50%" cy="22%" r="65%">
      <stop offset="0%" stop-color="#22C55E" stop-opacity="0.22"/>
      <stop offset="60%" stop-color="#070B08" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="630" fill="#070B08"/>
  <rect width="1200" height="630" fill="url(#glow)"/>
  <rect x="36" y="36" width="1128" height="558" rx="20" stroke="#1E3024" stroke-width="2" fill="#0E1611" fill-opacity="0.55"/>
  <g transform="translate(110, 185) scale(3.6)">
    <path d="M 31.08 7.02 A 25 25 0 1 0 56.73 35.68 A 19.5 19.5 0 0 1 31.08 7.02 Z" fill="#22C55E"/>
    <circle cx="38.2" cy="23.8" r="3.4" fill="#84FF4E"/>
    <circle cx="47.4" cy="28.4" r="2.7" fill="#4ADE80"/>
    <circle cx="45.2" cy="16.4" r="1.7" fill="#14B8A6"/>
  </g>
  <text x="390" y="275" fill="#ECFDF2" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, monospace" font-size="92" font-weight="700" letter-spacing="-2">spore</text>
  <text x="394" y="348" fill="#8AA391" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, monospace" font-size="30">Linux 7.3 inside a Cloudflare Durable Object</text>
  <g transform="translate(394, 404)">
    <rect x="0" y="0" width="206" height="44" rx="8" fill="#152219" stroke="#22C55E" stroke-opacity="0.45"/>
    <text x="103" y="29" text-anchor="middle" fill="#84FF4E" font-family="ui-monospace, Menlo, monospace" font-size="20">~26 ms boot</text>
    <rect x="224" y="0" width="212" height="44" rx="8" fill="#152219" stroke="#1E3024"/>
    <text x="330" y="29" text-anchor="middle" fill="#ECFDF2" font-family="ui-monospace, Menlo, monospace" font-size="20">0 containers</text>
    <rect x="454" y="0" width="234" height="44" rx="8" fill="#152219" stroke="#1E3024"/>
    <text x="571" y="29" text-anchor="middle" fill="#ECFDF2" font-family="ui-monospace, Menlo, monospace" font-size="20">Ed25519 receipts</text>
  </g>
  <text x="1124" y="556" text-anchor="end" fill="#4E6154" font-family="ui-monospace, Menlo, monospace" font-size="22">spore.customer0.dev</text>
</svg>
`;

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "spore-pwa-"));

function renderSvgToPng(svgContent, size, outPng) {
  const svgPath = path.join(tmpDir, `${path.basename(outPng)}.svg`);
  fs.writeFileSync(svgPath, svgContent);
  execFileSync("qlmanage", ["-t", "-s", String(size), "-o", tmpDir, svgPath], { stdio: "ignore" });
  const produced = `${svgPath}.png`;
  fs.copyFileSync(produced, outPng);
}

fs.writeFileSync(path.join(PUB, "favicon.svg"), FAVICON_SVG);

const iconAny1024 = path.join(tmpDir, "any-1024.png");
const iconFull1024 = path.join(tmpDir, "full-1024.png");
const iconMask1024 = path.join(tmpDir, "mask-1024.png");
const og1200 = path.join(tmpDir, "og-1200.png");

renderSvgToPng(ICON_ANY_SVG, 1024, iconAny1024);
renderSvgToPng(ICON_FULLBLEED_SVG, 1024, iconFull1024);
renderSvgToPng(ICON_MASKABLE_SVG, 1024, iconMask1024);
renderSvgToPng(OG_SVG, 1200, og1200);

const pyHelper = path.join(tmpDir, "resize.py");
fs.writeFileSync(
  pyHelper,
  `import sys
from PIL import Image

any_img = Image.open(sys.argv[1]).convert("RGBA")
full_img = Image.open(sys.argv[2]).convert("RGBA")
mask_img = Image.open(sys.argv[3]).convert("RGBA")
og_img = Image.open(sys.argv[4]).convert("RGB")
pub = sys.argv[5]
src_assets = sys.argv[6]

def save_sq(img, sz, dest):
    resized = img.resize((sz, sz), Image.Resampling.LANCZOS)
    resized.save(dest, "PNG", optimize=True)

save_sq(any_img, 16, f"{pub}/favicon-16x16.png")
save_sq(any_img, 32, f"{pub}/favicon-32x32.png")
save_sq(any_img, 192, f"{pub}/icon-192.png")
save_sq(any_img, 512, f"{pub}/icon-512.png")
save_sq(any_img, 192, f"{src_assets}/icon-192.png")
save_sq(any_img, 512, f"{src_assets}/icon-512.png")
save_sq(full_img, 180, f"{pub}/apple-touch-icon.png")
save_sq(mask_img, 192, f"{pub}/icon-maskable-192.png")
save_sq(mask_img, 512, f"{pub}/icon-maskable-512.png")

any_img.save(f"{pub}/favicon.ico", format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])

og_exact = og_img.resize((1200, 630), Image.Resampling.LANCZOS)
og_exact.save(f"{pub}/og.png", "PNG", optimize=True)
og_exact.save(f"{src_assets}/og.png", "PNG", optimize=True)
print("Generated all PWA PNG, ICO, and OG assets.")
`
);

execFileSync("python3", [pyHelper, iconAny1024, iconFull1024, iconMask1024, og1200, PUB, SRC_ASSETS], {
  stdio: "inherit",
});

fs.rmSync(tmpDir, { recursive: true, force: true });
