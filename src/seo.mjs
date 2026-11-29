export const SITE_TITLE = "spore — Linux 7.x + jq + QuickJS inside a Cloudflare Durable Object";
export const SITE_DESCRIPTION =
  "Real Linux 7.x (aarch64), jq, and QuickJS-NG booting in ~100ms inside a Cloudflare Durable Object with 0 container-seconds and durable DO SQLite /workspace storage.";

export const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="112" fill="#090b0f"/>
  <rect x="28" y="28" width="456" height="456" rx="88" fill="#0e1118" stroke="#1d2330" stroke-width="10"/>
  <circle cx="116" cy="116" r="24" fill="#22c55e"/>
  <text x="96" y="346" fill="#e5eaf2" font-family="ui-monospace,Menlo,monospace" font-size="184" font-weight="700">$ _</text>
</svg>`;

export function renderHeadMeta(origin) {
  const base = String(origin || "https://spore.customer0.dev").replace(/\/+$/, "");
  const ogImage = `${base}/og.png`;
  return [
    `<title>${SITE_TITLE}</title>`,
    `<meta name="description" content="${SITE_DESCRIPTION}">`,
    `<meta name="theme-color" content="#090b0f">`,
    `<meta name="color-scheme" content="dark">`,
    `<meta name="apple-mobile-web-app-capable" content="yes">`,
    `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">`,
    `<meta name="apple-mobile-web-app-title" content="spore">`,
    `<link rel="canonical" href="${base}/">`,
    `<link rel="manifest" href="/manifest.webmanifest">`,
    `<link rel="icon" href="/favicon.svg" type="image/svg+xml">`,
    `<link rel="apple-touch-icon" href="/icon-192.png">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="spore">`,
    `<meta property="og:title" content="${SITE_TITLE}">`,
    `<meta property="og:description" content="${SITE_DESCRIPTION}">`,
    `<meta property="og:url" content="${base}/">`,
    `<meta property="og:image" content="${ogImage}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="spore web terminal running Linux 7.3 aarch64, jq, QuickJS-NG, and durable /workspace inside a Cloudflare Durable Object">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${SITE_TITLE}">`,
    `<meta name="twitter:description" content="${SITE_DESCRIPTION}">`,
    `<meta name="twitter:image" content="${ogImage}">`,
    `<meta name="twitter:creator" content="@acoyfellow">`,
  ].join("\n");
}

export function buildManifest() {
  return {
    name: "spore",
    short_name: "spore",
    description: SITE_DESCRIPTION,
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#090b0f",
    theme_color: "#090b0f",
    icons: [
      { src: "/favicon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any maskable" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
    ],
  };
}

export function buildRobotsTxt(origin) {
  const base = String(origin || "https://spore.customer0.dev").replace(/\/+$/, "");
  return `User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${base}/sitemap.xml\n`;
}

export function buildSitemapXml(origin) {
  const base = String(origin || "https://spore.customer0.dev").replace(/\/+$/, "");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${base}/</loc></url>\n  <url><loc>${base}/bench</loc></url>\n</urlset>\n`;
}

export function buildLlmsTxt(origin) {
  const base = String(origin || "https://spore.customer0.dev").replace(/\/+$/, "");
  return [
    "# spore",
    "",
    SITE_DESCRIPTION,
    "",
    `Live UI: ${base}/`,
    `Live Benchmark: ${base}/bench`,
    `MCP Endpoint: POST ${base}/mcp?box=<name>`,
    "Source: https://github.com/acoyfellow/spore",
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
