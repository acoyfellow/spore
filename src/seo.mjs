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

export function renderHeadMeta(origin) {
  const base = String(origin || "https://spore.customer0.dev").replace(/\/+$/, "");
  const ogImage = `${base}/og.png`;
  return [
    `<title>${SITE_TITLE}</title>`,
    `<meta name="description" content="${SITE_DESCRIPTION}">`,
    `<meta name="theme-color" content="#f5f7f3" media="(prefers-color-scheme: light)">`,
    `<meta name="theme-color" content="#070b08" media="(prefers-color-scheme: dark)">`,
    `<meta name="color-scheme" content="light dark">`,
    `<meta name="application-name" content="spore">`,
    `<meta name="mobile-web-app-capable" content="yes">`,
    `<meta name="apple-mobile-web-app-capable" content="yes">`,
    `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">`,
    `<meta name="apple-mobile-web-app-title" content="spore">`,
    `<link rel="canonical" href="${base}/">`,
    `<link rel="manifest" href="/manifest.webmanifest">`,
    `<link rel="icon" href="/favicon.svg?v=3" type="image/svg+xml">`,
    `<link rel="icon" href="/favicon.ico?v=3" sizes="any">`,
    `<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png?v=3">`,
    `<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png?v=3">`,
    `<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="spore">`,
    `<meta property="og:title" content="${SITE_TITLE}">`,
    `<meta property="og:description" content="${SITE_DESCRIPTION}">`,
    `<meta property="og:url" content="${base}/">`,
    `<meta property="og:image" content="${ogImage}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="spore bioluminescent crescent emblem">`,
    `<meta property="og:video" content="${base}/og.mp4">`,
    `<meta property="og:video:secure_url" content="${base}/og.mp4">`,
    `<meta property="og:video:type" content="video/mp4">`,
    `<meta property="og:video:width" content="1200">`,
    `<meta property="og:video:height" content="630">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${SITE_TITLE}">`,
    `<meta name="twitter:description" content="${SITE_DESCRIPTION}">`,
    `<meta name="twitter:image" content="${ogImage}">`,
    `<meta name="twitter:creator" content="@acoyfellow">`,
  ].join("\n");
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
    `OpenAPI Spec: ${base}/openapi.json`,
    `MCP Endpoint: POST ${base}/mcp?box=<name>`,
    `Git Smart HTTP: ${base}/git/<name>.git`,
    "Source: https://github.com/acoyfellow/spore",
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
    `- POST ${base}/api/fork?box=demo     body: {"to":"branch-1","cmd":"ls /workspace"}`,
    `- GET  ${base}/api/files?box=demo`,
    `- PUT  ${base}/api/files/<path>?box=demo`,
    `- GET  ${base}/api/files/<path>?box=demo`,
    `- DELETE ${base}/api/files/<path>?box=demo`,
    `- GET  ${base}/api/status?box=demo`,
    `- POST ${base}/api/reset?box=demo    (add &wipe=1 to clear /workspace)`,
    "",
  ].join("\n");
}
