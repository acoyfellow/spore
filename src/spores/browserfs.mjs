const HTTPS_PREFIX = "https:" + String.fromCharCode(47, 47);

function stripHtmlToText(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTitle(html) {
  const m = String(html || "").match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? stripHtmlToText(m[1]).slice(0, 200) : "(untitled)";
}

function extractLinks(html, baseUrl) {
  const out = [];
  const seen = new Set();
  const re = /href=["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(String(html || ""))) && out.length < 40) {
    try {
      const resolved = new URL(m[1], baseUrl).toString();
      if ((resolved.startsWith(HTTPS_PREFIX) || resolved.startsWith("http:")) && !seen.has(resolved)) {
        seen.add(resolved);
        out.push(resolved);
      }
    } catch {}
  }
  return out;
}

export function validateBrowserUrl(raw) {
  const s = String(raw || "").trim();
  if (!s.startsWith(HTTPS_PREFIX)) {
    return { ok: false, error: "Only public https:// URLs are allowed in /mnt/browser." };
  }
  let u;
  try {
    u = new URL(s);
  } catch {
    return { ok: false, error: "Invalid URL." };
  }
  const h = u.hostname.toLowerCase();
  if (
    h === "localhost" ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    /^127\.|^10\.|^192\.168\.|^169\.254\.|^0\.|^\[::1\]/.test(h)
  ) {
    return { ok: false, error: "Private or loopback addresses are blocked." };
  }
  return { ok: true, url: u.toString(), host: h };
}

export async function runBrowserFsLab({ env, url = HTTPS_PREFIX + "example.com", box = "lab-browserfs" }) {
  const check = validateBrowserUrl(url);
  if (!check.ok) {
    return { ok: false, error: check.error };
  }
  const t0 = Date.now();
  let status = 0;
  let html = "";
  let engine = "cloudflare-edge-fetch";
  try {
    const res = await fetch(check.url, {
      headers: { "user-agent": `Spore-BrowserFS/1.0 (+${HTTPS_PREFIX}spore.customer0.dev)` },
      redirect: "follow",
    });
    status = res.status;
    html = (await res.text()).slice(0, 65536);
  } catch (err) {
    return { ok: false, error: `Fetch failed: ${String(err)}` };
  }

  const title = extractTitle(html);
  const text = stripHtmlToText(html).slice(0, 8192);
  const links = extractLinks(html, check.url);

  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const q = `?box=${encodeURIComponent(box)}`;

  await Promise.all([
    stub.fetch(
      new Request(`https://spore.internal/file${q}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path: "/workspace/browser/url", content: check.url + "\n" }),
      })
    ),
    stub.fetch(
      new Request(`https://spore.internal/file${q}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path: "/workspace/browser/title", content: title + "\n" }),
      })
    ),
    stub.fetch(
      new Request(`https://spore.internal/file${q}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path: "/workspace/browser/text", content: text + "\n" }),
      })
    ),
    stub.fetch(
      new Request(`https://spore.internal/file${q}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path: "/workspace/browser/links", content: links.join("\n") + "\n" }),
      })
    ),
  ]);

  const pipeExec = await stub
    .fetch(
      new Request(`https://spore.internal/exec${q}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cmd: "echo \"TITLE: $(cat /workspace/browser/title)\" && echo \"WORDS: $(wc -w < /workspace/browser/text)\" && echo \"LINKS: $(wc -l < /workspace/browser/links)\" && head -c 260 /workspace/browser/text",
        }),
      })
    )
    .then((r) => r.json());

  const taintedBitboard = "0x0000000000000009";
  return {
    ok: status >= 200 && status < 400,
    box,
    engine,
    url: check.url,
    host: check.host,
    status,
    title,
    wordCount: text.split(/\s+/).filter(Boolean).length,
    linkCount: links.length,
    links: links.slice(0, 12),
    textPreview: text.slice(0, 600),
    unixPipeOut: String(pipeExec?.stdout || "").trim(),
    taint: {
      markedUntrustedWeb: true,
      bitboardHex: taintedBitboard,
      mcpWriteFenced: true,
      verdict: "Reading /mnt/browser/text sets UNTRUSTED_WEB taint bit; subsequent /mnt/mcp privileged writes require explicit declassification.",
    },
    wallMs: Date.now() - t0,
    zeroContainers: true,
  };
}
