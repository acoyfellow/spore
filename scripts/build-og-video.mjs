import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");
const PUB = path.join(ROOT, "site", "public");
const OUT_MP4 = path.join(PUB, "og.mp4");

const sharpMod = await import(
  pathToFileURL(path.resolve(ROOT, "..", "customer0", "node_modules", "sharp", "lib", "index.js")).href
);
const sharp = sharpMod.default;

const FPS = 30;
const DURATION_SEC = 4.5;
const TOTAL_FRAMES = Math.round(FPS * DURATION_SEC);

const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

const restMask = { x: 41.5, y: 23.5, r: 19.5 };
const restEyes = [
  { x: 38.2, y: 23.8, rx: 3.1, ry: 3.1, fill: "#84FF4E" },
  { x: 47.4, y: 28.4, rx: 2.5, ry: 2.5, fill: "#4ADE80" },
  { x: 45.2, y: 16.4, rx: 1.5, ry: 1.5, fill: "#14B8A6" },
];
const frontEyes = [
  { x: 26.2, y: 33.4, rx: 3.1, ry: 3.3 },
  { x: 37.8, y: 33.4, rx: 2.7, ry: 2.9 },
  { x: 32.0, y: 24.4, rx: 1.55, ry: 1.55 },
];

function frameSvg(frameIdx) {
  const t = frameIdx / FPS;
  const wakeIn = smoothstep(0.45, 1.15, t);
  const wakeOut = 1 - smoothstep(3.35, 4.05, t);
  const k = Math.min(wakeIn, wakeOut);

  const glanceX =
    Math.sin(Math.max(0, t - 1.1) * 2.4) * 0.45 * smoothstep(1.1, 1.4, t) * (1 - smoothstep(3.0, 3.4, t));
  const glanceY =
    Math.cos(Math.max(0, t - 1.1) * 1.9) * 0.25 * smoothstep(1.1, 1.4, t) * (1 - smoothstep(3.0, 3.4, t));

  const blinkWave = Math.exp(-Math.pow((t - 2.25) / 0.065, 2));
  const blinkFactor = lerp(1, 0.14, blinkWave);

  const breathe = 1 + Math.sin((t / DURATION_SEC) * Math.PI * 2) * 0.018;
  const glowOp = (0.16 + 0.09 * k + 0.02 * Math.sin(t * 2.5)).toFixed(3);

  const mx = lerp(restMask.x, 32 + glanceX * 5.8, k);
  const my = lerp(restMask.y, 32 + glanceY * 5.4, k);
  const mr = lerp(restMask.r, 17.6, k);

  const lookOffX = glanceX * 7.6 * k;
  const lookOffY = glanceY * 6.8 * k;

  const eyesSvg = restEyes
    .map((re, i) => {
      const fe = frontEyes[i];
      const ex = lerp(re.x, fe.x + lookOffX, k).toFixed(2);
      const ey = lerp(re.y, fe.y + lookOffY, k).toFixed(2);
      const rx = lerp(re.rx, fe.rx, k).toFixed(2);
      const ry = (lerp(re.ry, fe.ry, k) * blinkFactor).toFixed(2);
      return `<ellipse cx="${ex}" cy="${ey}" rx="${rx}" ry="${ry}" fill="${re.fill}"/>`;
    })
    .join("");

  const scale = (5.4 * breathe).toFixed(4);
  const tx = (600 - 32 * parseFloat(scale)).toFixed(2);
  const ty = (315 - 32 * parseFloat(scale)).toFixed(2);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630" fill="none">
  <defs>
    <radialGradient id="g" cx="50%" cy="50%" r="46%">
      <stop offset="0%" stop-color="#22C55E" stop-opacity="${glowOp}"/>
      <stop offset="100%" stop-color="#070B08" stop-opacity="0"/>
    </radialGradient>
    <mask id="m">
      <rect x="0" y="0" width="64" height="64" fill="white"/>
      <circle cx="${mx.toFixed(2)}" cy="${my.toFixed(2)}" r="${mr.toFixed(2)}" fill="black"/>
    </mask>
  </defs>
  <rect width="1200" height="630" fill="#070B08"/>
  <rect width="1200" height="630" fill="url(#g)"/>
  <g transform="translate(${tx}, ${ty}) scale(${scale})">
    <circle cx="32" cy="32" r="25" fill="#22C55E" mask="url(#m)"/>
    ${eyesSvg}
  </g>
</svg>`;
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "spore-og-vid-"));
for (let i = 0; i < TOTAL_FRAMES; i += 1) {
  const svg = frameSvg(i);
  const framePath = path.join(tmpDir, `frame_${String(i).padStart(4, "0")}.png`);
  await sharp(Buffer.from(svg, "utf8")).resize(1200, 630).flatten({ background: "#070B08" }).png().toFile(framePath);
}

execFileSync(
  "ffmpeg",
  [
    "-y",
    "-framerate",
    String(FPS),
    "-i",
    path.join(tmpDir, "frame_%04d.png"),
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    "-crf",
    "22",
    "-an",
    OUT_MP4,
  ],
  { stdio: "ignore" }
);

fs.rmSync(tmpDir, { recursive: true, force: true });
console.log("Generated animated og.mp4:", fs.statSync(OUT_MP4).size, "bytes");
