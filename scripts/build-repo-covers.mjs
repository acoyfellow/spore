import { mkdir } from "node:fs/promises";
import sharp from "sharp";

const covers = [
  { name: "blood", lines: ["Unix tools written in Blood.", "Run them on Linux at the edge."], accent: "#ff785e", tag: "bgrep    bfd    bdu    bjq    bawk" },
  { name: "spore", lines: ["A Git repository that doubles", "as a live Linux computer."], accent: "#83ff72", tag: "Git    ·    Linux    ·    Durable Objects" },
];

const directory = new URL("../site/public/assets/covers/", import.meta.url);
await mkdir(directory, { recursive: true });
for (const { name, lines, accent, tag } of covers) {
  const svg = `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <radialGradient id="glow"><stop stop-color="${accent}" stop-opacity=".18"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient>
      <pattern id="grid" width="28" height="28" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.3" fill="#bbbbbb" opacity=".25"/></pattern>
    </defs>
    <rect width="1200" height="630" fill="#07100d"/>
    <circle cx="960" cy="310" r="440" fill="url(#glow)"/>
    <rect x="640" width="560" height="630" fill="url(#grid)"/>
    <g transform="translate(930 307)">
      <g stroke="${accent}" fill="none" opacity=".32"><circle r="207"/><circle r="237" stroke-dasharray="3 13"/></g>
      <path d="M0 -152A152 152 0 1 0 152 22A102 102 0 0 1 0 -152" fill="${accent}"/>
      <circle cx="42" cy="-44" r="23" fill="#fcffeb"/><circle cx="101" cy="-14" r="15" fill="${accent}"/><circle cx="92" cy="-105" r="9" fill="#32daba"/>
    </g>
    <g font-family="Arial, sans-serif" fill="#f4faf6">
      <text x="76" y="108" font-size="33" fill="#acc2b8">acoyfellow /</text>
      <text x="69" y="243" font-size="132" font-weight="bold" letter-spacing="-6">${name}</text>
      <text x="76" y="335" font-size="39">${lines[0]}</text>
      <text x="76" y="388" font-size="39">${lines[1]}</text>
      <text x="76" y="467" font-family="monospace" font-size="22" fill="${accent}" xml:space="preserve">${tag}</text>
      <text x="76" y="553" font-size="27" font-weight="bold" fill="#a2b3aa">spore.customer0.dev</text>
    </g>
  </svg>`;
  await sharp(Buffer.from(svg)).png().toFile(new URL(`${name}.png`, directory).pathname);
}
