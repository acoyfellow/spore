export const SITE_TITLE = "Spore — Edge computers without containers";
export const SITE_DESCRIPTION =
  "Persistent Linux 7.3 Durable Objects with live Git repos, MCP, Plan 9 mounts, RAM rewind, atomic live deploys, and kernel-level safety — zero containers.";

export const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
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
</svg>`;

function escapeAttr(raw) {
  return String(raw || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function renderHeadMeta(origin, opts = {}) {
  const base = String(origin || `https:${String.fromCharCode(47, 47)}spore.customer0.dev`).replace(/\/+$/, "");
  const title = String(opts?.title || SITE_TITLE);
  const description = String(opts?.description || SITE_DESCRIPTION);
  const cleanPath = opts?.path ? (String(opts.path).startsWith("/") ? String(opts.path) : `/${opts.path}`) : "/";
  const canonicalUrl = `${base}${cleanPath}`;
  const ogImage = String(opts?.image || `${base}/og.png`);
  const imageWidth = Number(opts?.imageWidth || (opts?.playerUrl ? 1280 : 1200));
  const imageHeight = Number(opts?.imageHeight || (opts?.playerUrl ? 720 : 630));
  const imageAlt = String(opts?.imageAlt || `${title} preview on Spore`);
  const robots = String(opts?.robots || "index, follow, max-image-preview:large");
  const playerUrl = opts?.playerUrl ? String(opts.playerUrl) : "";
  const playerWidth = Number(opts?.playerWidth || 1280);
  const playerHeight = Number(opts?.playerHeight || 720);
  const lines = [
    `<title>${escapeAttr(title)}</title>`,
    `<meta name="description" content="${escapeAttr(description)}">`,
    `<meta name="robots" content="${escapeAttr(robots)}">`,
    `<meta name="theme-color" content="#f5f7f3" media="(prefers-color-scheme: light)">`,
    `<meta name="theme-color" content="#070b08" media="(prefers-color-scheme: dark)">`,
    `<meta name="color-scheme" content="light dark">`,
    `<meta name="application-name" content="spore">`,
    `<meta name="mobile-web-app-capable" content="yes">`,
    `<meta name="apple-mobile-web-app-capable" content="yes">`,
    `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">`,
    `<meta name="apple-mobile-web-app-title" content="spore">`,
    `<link rel="canonical" href="${escapeAttr(canonicalUrl)}">`,
    `<link rel="manifest" href="/manifest.webmanifest">`,
    `<link rel="icon" href="/favicon.svg?v=3" type="image/svg+xml">`,
    `<link rel="icon" href="/favicon.ico?v=3" sizes="any">`,
    `<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png?v=3">`,
    `<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png?v=3">`,
    `<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="spore">`,
    `<meta property="og:title" content="${escapeAttr(title)}">`,
    `<meta property="og:description" content="${escapeAttr(description)}">`,
    `<meta property="og:url" content="${escapeAttr(canonicalUrl)}">`,
    `<meta property="og:image" content="${escapeAttr(ogImage)}">`,
    `<meta property="og:image:width" content="${imageWidth}">`,
    `<meta property="og:image:height" content="${imageHeight}">`,
    `<meta property="og:image:alt" content="${escapeAttr(imageAlt)}">`,
  ];
  if (opts?.imageOnly) {
    lines.push(`<meta name="twitter:card" content="summary_large_image">`);
  } else if (!playerUrl) {
    lines.push(
      `<meta property="og:video" content="${base}/og.mp4">`,
      `<meta property="og:video:secure_url" content="${base}/og.mp4">`,
      `<meta property="og:video:type" content="video/mp4">`,
      `<meta property="og:video:width" content="1200">`,
      `<meta property="og:video:height" content="630">`,
      `<meta name="twitter:card" content="summary_large_image">`,
    );
  } else {
    lines.push(
      `<meta name="twitter:card" content="player">`,
      `<meta name="twitter:site" content="@acoyfellow">`,
      `<meta name="twitter:player" content="${escapeAttr(playerUrl)}">`,
      `<meta name="twitter:player:width" content="${playerWidth}">`,
      `<meta name="twitter:player:height" content="${playerHeight}">`,
    );
  }
  lines.push(
    `<meta name="twitter:title" content="${escapeAttr(title)}">`,
    `<meta name="twitter:description" content="${escapeAttr(description)}">`,
    `<meta name="twitter:image" content="${escapeAttr(ogImage)}">`,
    `<meta name="twitter:creator" content="@acoyfellow">`,
  );
  if (opts?.jsonLd && typeof opts.jsonLd === "object") {
    const ld = JSON.stringify(opts.jsonLd).replaceAll("<", String.raw`\u003c`);
    lines.push(`<script type="application/ld+json">${ld}</script>`);
  }
  return lines.join("\n");
}

const TITLE_TAG_RE = new RegExp(String.raw`<title>[\s\S]*?<` + String.fromCharCode(47) + String.raw`title>\s*`, "gi");
const META_SEO_RE = new RegExp(String.raw`<meta\s+(?:name|property)="(?:description|robots|og:[^"]+|twitter:[^"]+)"[^>]*>\s*`, "gi");
const CANONICAL_LINK_RE = new RegExp(String.raw`<link\s+rel="canonical"[^>]*>\s*`, "gi");

export function repoCoverSeo(origin, showcase) {
  if (!showcase || !["blood", "spore"].includes(showcase.name)) {return null;}
  const slug = `${showcase.ownerHandle}/${showcase.name}`;
  return {
    title: `${slug} · Spore`,
    description: showcase.description,
    path: `/${slug}`,
    image: `${origin}/assets/covers/${showcase.name}.png`,
    imageAlt: `${slug} — ${showcase.description}`,
    imageOnly: true,
  };
}

export function applyDynamicSeoToHtml(html, origin, opts) {
  if (!opts || typeof opts !== "object") {
    return html;
  }
  const source = String(html || "");
  const headBlock = renderHeadMeta(origin, opts);
  const stripped = source
    .replace(TITLE_TAG_RE, "")
    .replace(META_SEO_RE, "")
    .replace(CANONICAL_LINK_RE, "");
  const closeHead = "<" + String.fromCharCode(47) + "head>";
  if (stripped.includes(closeHead)) {
    return stripped.replace(closeHead, `${headBlock}\n${closeHead}`);
  }
  return stripped;
}

export function buildManifest() {
  return {
    id: "/",
    name: "Spore — Edge computers without containers",
    short_name: "Spore",
    description: SITE_DESCRIPTION,
    start_url: "/",
    scope: "/",
    display: "standalone",
    display_override: ["window-controls-overlay", "standalone"],
    orientation: "any",
    background_color: "#070b08",
    theme_color: "#070b08",
    categories: ["developer", "utilities"],
    icons: [
      { src: "/favicon.svg?v=3", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Create Box", short_name: "New Box", url: "/new" },
      { name: "Explore Repositories", short_name: "Explore", url: "/explore" },
      { name: "Verified Run Demo", short_name: "Demo", url: "/demo" },
      { name: "Docs", short_name: "Docs", url: "/docs" },
    ],
  };
}

export function buildRobotsTxt(origin) {
  const base = String(origin || "https://spore.customer0.dev").replace(/\/+$/, "");
  return `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin\nSitemap: ${base}/sitemap.xml\n`;
}

export function buildSitemapXml(origin) {
  const base = String(origin || "https://spore.customer0.dev").replace(/\/+$/, "");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${base}/</loc></url>\n  <url><loc>${base}/explore</loc></url>\n  <url><loc>${base}/demo</loc></url>\n  <url><loc>${base}/spore</loc></url>\n  <url><loc>${base}/cell</loc></url>\n  <url><loc>${base}/docs</loc></url>\n  <url><loc>${base}/docs/concepts</loc></url>\n  <url><loc>${base}/docs/limits</loc></url>\n</urlset>\n`;
}

export function buildLlmsTxt(origin) {
  const base = String(origin || "https://spore.customer0.dev").replace(/\/+$/, "");
  return [
    "# spore",
    "",
    SITE_DESCRIPTION,
    "",
    `Live UI: ${base}/`,
    `Agent Skill: ${base}/SKILL.md`,
    `OpenAPI Spec: ${base}/openapi.json`,
    `MCP Endpoint: POST ${base}/mcp?box=<name>`,
    `Git Smart HTTP: ${base}/<owner>/<repo>.git`,
    `Source: ${base}/acoyfellow/spore`,
    "",
    "## Documentation",
    `- Quickstart: ${base}/docs`,
    `- Concepts: ${base}/docs/concepts`,
    `- Self-host & Private Cell: ${base}/docs/cell`,
    `- MCP & Agents (27 tools): ${base}/docs/mcp`,
    `- HTTP API, OpenAPI & PTY: ${base}/docs/api`,
    `- Git Smart HTTP & Profiles: ${base}/docs/git`,
    `- Plan 9 Bindings: ${base}/docs/bindings`,
    `- Storage & R2: ${base}/docs/storage`,
    `- Outbound Networking: ${base}/docs/network`,
    `- Snapshots & Rewind: ${base}/docs/snapshots`,
    `- Swarms & Forks: ${base}/docs/swarms`,
    `- Limits & Errors: ${base}/docs/limits`,
    `- Local gvx Bridge & Analytics: ${base}/docs/gvx`,
    "",
    "## HTTP API (pass ?box=<name> to select an isolated Durable Object)",
    `- POST ${base}/api/exec?box=demo     body: {"cmd":"uname -a","shadow":false}`,
    `- POST ${base}/api/js?box=demo       body: {"code":"console.log(17*23)","input":{}}`,
    `- GET  ${base}/api/history?box=demo`,
    `- POST ${base}/api/rewind?box=demo   body: {"step":1}`,
    `- POST ${base}/api/fork?box=demo&owner=OWNER     body: {"to":"branch-1","cmd":"ls /workspace"}`,
    `- GET  ${base}/api/files?box=demo`,
    `- PUT  ${base}/api/files/<path>?box=demo`,
    `- GET  ${base}/api/files/<path>?box=demo`,
    `- DELETE ${base}/api/files/<path>?box=demo`,
    `- GET  ${base}/api/status?box=demo`,
    `- POST ${base}/api/reset?box=demo    (add &wipe=1 to clear /workspace)`,
    "",
  ].join("\n");
}


export function buildSkillMd(origin) {
  const base = String(origin || "https://spore.customer0.dev").replace(/\/+$/, "");
  return [
    "---",
    "name: spore",
    "description: Persistent Linux 7.3 Durable Objects with Git, zero-container builds, and live HMR preview URLs.",
    "---",
    "",
    "# Spore Agent Skill",
    "",
    "Use Spore whenever you need an isolated Linux sandbox, a real Git repo, or a live HMR preview URL you can hand straight to the user.",
    "",
    "## Connect over MCP",
    "- Claude Code:",
    `  claude mcp add --transport http spore "${base}/mcp?box=quickstart"`,
    "- Cursor / Claude Desktop / Windsurf (`mcpServers`):",
    `  { "spore": { "url": "${base}/mcp?box=quickstart" } }`,
    "",
    "## Core 4-Step Loop",
    "1. `write_file` — write `index.html`, `server.ts`, or source files into `/workspace`.",
    "2. `exec` — run compilers, tests, or shell commands inside Linux 7.3 (~4 ms boot, 0 containers).",
    "3. `checkpoint` / `rewind` — snapshot before risky edits and rewind atomically on failure.",
    `4. Hand the user the live HMR preview URL: \`${base}/apps/<owner>/<box>/\` (auto-reloads on every \`write_file\`).`,
    "",
    "## Zero-Signup Bootstrap",
    `- curl -sS -X POST ${base}/try spawns an ephemeral 1-hour Spore named try-<random8>, seeds a live-reloading index.html, and returns JSON: ok, box, ttlSeconds, mcpUrl, previewUrl, claimUrl, execUrl.`,
    "- Point any MCP client at the returned mcpUrl, or drive the box through the returned execUrl and previewUrl.",
    "",
    "## Docs & Discovery",
    `- Full index: ${base}/llms.txt`,
    `- OpenAPI: ${base}/openapi.json`,
    `- Live demo: ${base}/demo`,
    "",
  ].join("\n");
}
