import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";
import { Markdown, MarkdownParser } from "effect/ui/html";
import type { Html } from "effect/ui/html";
import { fetchTextDeduped } from "../app/fetch-dedupe";

const HTTPS_PREFIX = `https:${String.fromCharCode(47, 47)}`;
const HTTP_PREFIX = `http:${String.fromCharCode(47, 47)}`;

export interface MarkdownImageContext {
  readonly boxName?: string;
  readonly ownerHandle?: string;
  readonly docPath?: string;
}

function isSafeUrl(raw: string): boolean {
  const s = raw.trim();
  return s.startsWith(HTTPS_PREFIX) || s.startsWith(HTTP_PREFIX);
}

export function resolveMarkdownImageUrl(url: string, ctx?: MarkdownImageContext): string {
  const clean = String(url || "").trim();
  if (!clean) {return "";}
  if (/^(https?:\/\/|data:image\/)/i.test(clean)) {return clean;}
  if (/^[a-z][a-z0-9+.-]*:/i.test(clean)) {return "";}
  if (clean.startsWith("//")) {return "";}
  const boxName = String(ctx?.boxName || "").trim();
  const ownerHandle = String(ctx?.ownerHandle || "").trim().replace(/^@+/, "");
  if (!boxName) {
    return clean.startsWith("/") ? clean : "";
  }
  const baseSegments = clean.startsWith("/")
    ? []
    : String(ctx?.docPath || "")
        .replace(/^\/+/, "")
        .split("/")
        .slice(0, -1)
        .filter(Boolean);
  const parts = clean.replace(/^\/+/, "").split("?")[0].split("#")[0].split("/");
  const resolved: string[] = [...baseSegments];
  for (const part of parts) {
    if (!part || part === ".") {continue;}
    if (part === "..") {
      if (resolved.length === 0) {return "";}
      resolved.pop();
      continue;
    }
    resolved.push(part);
  }
  if (resolved.length === 0) {return "";}
  const encodedRel = resolved.map((seg) => encodeURIComponent(seg)).join("/");
  const cleanOwner = ownerHandle || "acoyfellow";
  return `/api/files/${encodedRel}?box=${encodeURIComponent(boxName)}&owner=${encodeURIComponent(cleanOwner)}`;
}

function appendInlineNodes(
  target: HTMLElement,
  text: string,
  imgNodes: ReadonlyArray<{ src: string; alt: string }>,
  imgCtx?: MarkdownImageContext
): void {
  const tokenRe = new RegExp(
    `(\`[^\`\\n]+\`|!\\[[^\\]]*\\]\\([^)\\s]+\\)|\\[[^\\]]+\\]\\([^)\\s]+\\)|\\*\\*[^*\\n]+\\*\\*|~~[^~\\n]+~~|\\*[^*\\n]+\\*|\\u0000IMG\\d+\\u0000|https?:${String.fromCharCode(47, 47)}[^\\s<>")]+)`,
    "g"
  );
  let lastIdx = 0;
  let match: RegExpExecArray | null = tokenRe.exec(text);
  while (match !== null) {
    if (match.index > lastIdx) {
      target.append(document.createTextNode(text.slice(lastIdx, match.index)));
    }
    const tok = match[0];
    if (tok.startsWith("`") && tok.endsWith("`")) {
      const code = document.createElement("code");
      code.className = "px-1.5 py-0.5 rounded bg-[var(--sp-surface)] border border-[var(--sp-hairline)] font-mono text-[12px] text-[var(--sp-text)]";
      code.textContent = tok.slice(1, -1);
      target.append(code);
    } else if (tok.startsWith("![")) {
      const m = tok.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
      const resolvedSrc = m ? resolveMarkdownImageUrl(m[2], imgCtx) : "";
      if (m && resolvedSrc) {
        const img = document.createElement("img");
        img.src = resolvedSrc;
        img.alt = m[1] || "Image";
        img.loading = "lazy";
        img.className = "block max-w-full h-auto rounded-lg border border-[var(--sp-hairline)] my-2";
        target.append(img);
      } else {
        target.append(document.createTextNode(tok));
      }
    } else if (tok.startsWith("[")) {
      const m = tok.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      if (m && isSafeUrl(m[2])) {
        const a = document.createElement("a");
        a.href = m[2];
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.className = "inline-block py-1 text-[var(--sp-accent)] underline underline-offset-2 hover:opacity-85";
        a.textContent = m[1];
        target.append(a);
      } else {
        target.append(document.createTextNode(m ? m[1] : tok));
      }
    } else if (tok.startsWith("**") && tok.endsWith("**")) {
      const strong = document.createElement("strong");
      strong.className = "font-semibold text-[var(--sp-text)]";
      strong.textContent = tok.slice(2, -2);
      target.append(strong);
    } else if (tok.startsWith("~~") && tok.endsWith("~~")) {
      const del = document.createElement("del");
      del.className = "line-through text-[var(--sp-text-muted)]";
      del.textContent = tok.slice(2, -2);
      target.append(del);
    } else if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) {
      const em = document.createElement("em");
      em.textContent = tok.slice(1, -1);
      target.append(em);
    } else if (tok.startsWith("\u0000IMG") && tok.endsWith("\u0000")) {
      const idx = Number(tok.slice(4, -1));
      const spec = imgNodes[idx];
      if (spec && spec.src) {
        const img = document.createElement("img");
        img.src = spec.src;
        img.alt = spec.alt || "Image";
        img.loading = "lazy";
        img.className = "block max-w-full h-auto rounded-lg border border-[var(--sp-hairline)] my-2";
        target.append(img);
      }
    } else if (isSafeUrl(tok)) {
      const trimmed = tok.replace(/[.,;:!?]+$/, "");
      const trail = tok.slice(trimmed.length);
      const a = document.createElement("a");
      a.href = trimmed;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.className = "inline-block py-1 text-[var(--sp-accent)] underline underline-offset-2 hover:opacity-85 break-all";
      a.textContent = trimmed;
      target.append(a);
      if (trail) {target.append(document.createTextNode(trail));}
    } else {
      target.append(document.createTextNode(tok));
    }
    lastIdx = match.index + tok.length;
    match = tokenRe.exec(text);
  }
  if (lastIdx < text.length) {
    target.append(document.createTextNode(text.slice(lastIdx)));
  }
}

export function renderMarkdownIntoElement(
  host: HTMLElement,
  rawMarkdown: string,
  imgCtx?: MarkdownImageContext
): void {
  host.textContent = "";
  const input = String(rawMarkdown || "").replaceAll("\r\n", "\n").trim();
  if (!input) {
    const empty = document.createElement("p");
    empty.className = "text-xs text-[var(--sp-text-muted)] italic";
    empty.textContent = "Empty document.";
    host.append(empty);
    return;
  }

  const imgNodes: Array<{ src: string; alt: string }> = [];
  const imgTagRe = new RegExp(`<img\\b([^>]*?)\\s*${String.fromCharCode(47)}?>`, "gi");
  const normalized = input.replace(imgTagRe, (_, attrs: string) => {
    const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    const altMatch = attrs.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const rawSrc = String(srcMatch?.[1] || srcMatch?.[2] || "").trim();
    const src = resolveMarkdownImageUrl(rawSrc, imgCtx);
    if (!src) {return "";}
    const alt = String(altMatch?.[1] || altMatch?.[2] || "Image").trim();
    const idx = imgNodes.length;
    imgNodes.push({ src, alt });
    return `\n\u0000IMG${idx}\u0000\n`;
  });

  const lines = normalized.split("\n");
  let i = 0;
  while (i < lines.length) {
    const startI = i;
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i += 1;
      continue;
    }
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) {i += 1;}
      const pre = document.createElement("pre");
      pre.className = "p-3.5 rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-surface)] overflow-x-auto text-[12px] font-mono leading-relaxed text-[var(--sp-text)]";
      const code = document.createElement("code");
      code.textContent = codeLines.join("\n");
      pre.append(code);
      host.append(pre);
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      const hr = document.createElement("hr");
      hr.className = "border-0 border-t border-[var(--sp-hairline)] my-2";
      host.append(hr);
      i += 1;
      continue;
    }
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const depth = headingMatch[1].length;
      const tag = depth <= 1 ? "h2" : depth === 2 ? "h3" : "h4";
      const heading = document.createElement(tag);
      heading.className =
        depth <= 1
          ? "text-[18px] font-semibold tracking-tight text-[var(--sp-text)] pb-1.5 border-b border-[var(--sp-hairline)] mt-2 first:mt-0"
          : depth === 2
            ? "text-[15px] font-semibold tracking-tight text-[var(--sp-text)] mt-3 first:mt-0"
            : "text-[13.5px] font-semibold text-[var(--sp-text)] mt-2.5 first:mt-0";
      appendInlineNodes(heading, headingMatch[2].trim(), imgNodes, imgCtx);
      host.append(heading);
      i += 1;
      continue;
    }
    if (trimmed.startsWith(">")) {
      const quote = document.createElement("blockquote");
      quote.className = "pl-3 py-1 border-l-2 border-[var(--sp-hairline)] text-[13px] text-[var(--sp-text-subtle)] bg-[var(--sp-surface)]/50 rounded-r-md";
      let first = true;
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        if (!first) {quote.append(document.createElement("br"));}
        first = false;
        appendInlineNodes(quote, lines[i].trim().replace(/^>\s?/, ""), imgNodes, imgCtx);
        i += 1;
      }
      host.append(quote);
      continue;
    }
    if (/^[-*+]\s+/.test(trimmed)) {
      const ul = document.createElement("ul");
      ul.className = "list-disc pl-5 flex flex-col gap-1 text-[13.5px] leading-relaxed text-[var(--sp-text)]";
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        const body = lines[i].trim().replace(/^[-*+]\s+/, "");
        const li = document.createElement("li");
        const checkMatch = body.match(/^\[([ xX])\]\s+(.+)$/);
        if (checkMatch) {
          li.className = "list-none -ml-4 flex items-start gap-2";
          const checked = checkMatch[1].toLowerCase() === "x";
          const box = document.createElement("span");
          box.className = checked
            ? "mt-1 inline-flex items-center justify-center w-3.5 h-3.5 rounded bg-[var(--sp-accent)] text-white text-[10px] shrink-0"
            : "mt-1 inline-flex items-center justify-center w-3.5 h-3.5 rounded border border-[var(--sp-hairline)] bg-[var(--sp-surface)] shrink-0";
          box.textContent = checked ? "✓" : "";
          const span = document.createElement("span");
          appendInlineNodes(span, checkMatch[2], imgNodes, imgCtx);
          li.append(box, span);
        } else {
          appendInlineNodes(li, body, imgNodes, imgCtx);
        }
        ul.append(li);
        i += 1;
      }
      host.append(ul);
      continue;
    }
    if (/^\d+\.\s+/.test(trimmed)) {
      const ol = document.createElement("ol");
      ol.className = "list-decimal pl-5 flex flex-col gap-1 text-[13.5px] leading-relaxed text-[var(--sp-text)]";
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const body = lines[i].trim().replace(/^\d+\.\s+/, "");
        const li = document.createElement("li");
        appendInlineNodes(li, body, imgNodes, imgCtx);
        ol.append(li);
        i += 1;
      }
      host.append(ol);
      continue;
    }
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(lines[i + 1].trim())
    ) {
      const splitRow = (rawRow: string): string[] =>
        rawRow
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((cell) => cell.trim());
      const headerCells = splitRow(trimmed);
      i += 2;
      const wrap = document.createElement("div");
      wrap.className = "overflow-x-auto my-2 rounded-lg border border-[var(--sp-hairline)]";
      const table = document.createElement("table");
      table.className = "w-full border-collapse text-[13px] text-[var(--sp-text)]";
      const thead = document.createElement("thead");
      thead.className = "bg-[var(--sp-surface)] border-b border-[var(--sp-hairline)]";
      const headTr = document.createElement("tr");
      for (const cell of headerCells) {
        const th = document.createElement("th");
        th.className = "text-left font-semibold px-3 py-2 text-xs text-[var(--sp-text-subtle)]";
        appendInlineNodes(th, cell, imgNodes, imgCtx);
        headTr.append(th);
      }
      thead.append(headTr);
      table.append(thead);
      const tbody = document.createElement("tbody");
      while (i < lines.length && lines[i].trim().includes("|") && !lines[i].trim().startsWith("```")) {
        const rowCells = splitRow(lines[i]);
        const tr = document.createElement("tr");
        tr.className = "border-b last:border-b-0 border-[var(--sp-hairline)]";
        for (let c = 0; c < Math.max(headerCells.length, rowCells.length); c += 1) {
          const td = document.createElement("td");
          td.className = "px-3 py-2 align-top";
          appendInlineNodes(td, rowCells[c] || "", imgNodes, imgCtx);
          tr.append(td);
        }
        tbody.append(tr);
        i += 1;
      }
      table.append(tbody);
      wrap.append(table);
      host.append(wrap);
      continue;
    }
    const p = document.createElement("p");
    p.className = "text-[13.5px] leading-relaxed text-[var(--sp-text)]";
    let first = true;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("```") &&
      !/^#{1,4}\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith(">") &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim())
    ) {
      if (!first) {p.append(document.createElement("br"));}
      first = false;
      appendInlineNodes(p, lines[i].trim(), imgNodes, imgCtx);
      i += 1;
    }
    host.append(p);
    if (i === startI) {
      i += 1;
    }
  }
}

function sanitizeHtmlSegment(segment: string): string {
  let out = segment.replace(/<!--[\s\S]*?-->/g, "");
  out = out.replace(/<video\b([^>]*)>[\s\S]*?<\/video>/gi, (_, attrs: string) => {
    const srcM = attrs.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    const posterM = attrs.match(/\bposter\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    const src = String(srcM?.[1] || srcM?.[2] || "").trim();
    const poster = String(posterM?.[1] || posterM?.[2] || "").trim();
    const parts: string[] = [];
    if (poster) {parts.push(`![Video preview](${poster})`);}
    if (src) {parts.push(`[Watch video](${src})`);}
    return parts.join("\n\n");
  });
  out = out.replace(/<img\b([^>]*?)\s*\/?>/gi, (_, attrs: string) => {
    const srcM = attrs.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    const altM = attrs.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const src = String(srcM?.[1] || srcM?.[2] || "").trim();
    if (!src) {return "";}
    const alt = String(altM?.[1] || altM?.[2] || "Image").trim().replace(/[\[\]]/g, "");
    return `![${alt}](${src})`;
  });
  out = out.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_, attrs: string, inner: string) => {
    const hrefM = attrs.match(/\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    const href = String(hrefM?.[1] || hrefM?.[2] || "").trim();
    const label = sanitizeHtmlSegment(inner).replace(/\s+/g, " ").trim();
    if (!href) {return label;}
    return `[${label || href}](${href})`;
  });
  out = out.replace(/<br\s*\/?>/gi, "\n");
  out = out.replace(/<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\s[^<>]*)?\s*\/?>/g, "");
  return out;
}

export function sanitizeMarkdownForEffectParser(rawMarkdown: string): string {
  const lines = String(rawMarkdown || "").replaceAll("\r\n", "\n").split("\n");
  const out: string[] = [];
  let inFence = false;
  let fenceChar = "";
  for (const line of lines) {
    const trimmed = line.trimStart();
    if (!inFence && (trimmed.startsWith("```") || trimmed.startsWith("~~~"))) {
      inFence = true;
      fenceChar = trimmed.slice(0, 3);
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      if (trimmed.startsWith(fenceChar)) {
        inFence = false;
        fenceChar = "";
      }
      continue;
    }
    const parts = line.split(/(`[^`]+`)/g);
    out.push(
      parts
        .map((part, idx) => (idx % 2 === 1 ? part : sanitizeHtmlSegment(part)))
        .join("")
    );
  }
  return out.join("\n");
}

export function renderEffectMarkdown<M>(
  h: Html.H<M>,
  rawMarkdown: string,
  boxName?: string,
  ownerHandle?: string,
  docPath?: string
) {
  const cleaned = sanitizeMarkdownForEffectParser(String(rawMarkdown || ""));
  let doc: ReturnType<typeof MarkdownParser.parseMarkdown> | null;
  try {
    doc = MarkdownParser.parseMarkdown(cleaned);
  } catch {
    try {
      doc = MarkdownParser.parseMarkdown(cleaned.replace(/[<>]/g, ""));
    } catch {
      doc = null;
    }
  }
  if (!doc) {
    return h.pre
      .class("m-0 p-5 sm:p-6 whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-[var(--sp-text-subtle)]")
      .children(String(rawMarkdown || ""));
  }
  const imgCtx: MarkdownImageContext = { boxName, ownerHandle, docPath };
  return Markdown.view(h, doc, {
    views: {
      Image: (h2, image) => {
        const resolved = resolveMarkdownImageUrl(image.url, imgCtx);
        if (!resolved) {
          return h2.span.class("text-xs text-[var(--sp-text-muted)]").children(image.alt || "");
        }
        return h2.img
          .attrs({
            src: resolved,
            alt: image.alt || "Image",
            loading: "lazy",
          })
          .class("max-w-full h-auto rounded-lg border border-[var(--sp-hairline)] my-1");
      },
      Heading: (h2, heading, content) => {
        const cls =
          heading.level <= 1
            ? "text-[18px] font-semibold tracking-tight text-[var(--sp-text)] pb-1.5 border-b border-[var(--sp-hairline)] mt-2 first:mt-0"
            : heading.level === 2
              ? "text-[15px] font-semibold tracking-tight text-[var(--sp-text)] mt-3 first:mt-0"
              : "text-[13.5px] font-semibold text-[var(--sp-text)] mt-2.5 first:mt-0";
        return (heading.level <= 1 ? h2.h2 : heading.level === 2 ? h2.h3 : h2.h4).class(cls).children(content);
      },
      Paragraph: (h2, _p, content) =>
        h2.p.class("m-0 text-[13.5px] leading-relaxed text-[var(--sp-text-subtle)]").children(content),
      InlineCode: (h2, code) =>
        h2.code
          .class("px-1.5 py-0.5 rounded bg-[var(--sp-surface)] border border-[var(--sp-hairline)] font-mono text-[12px] text-[var(--sp-text)]")
          .children(code.value),
      CodeBlock: (h2, block) =>
        h2.pre
          .class("m-0 p-3.5 rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-surface)] overflow-x-auto text-[12px] font-mono leading-relaxed text-[var(--sp-text)]")
          .children(h2.code.children(block.value)),
      Link: (h2, link, content) =>
        h2.a
          .attrs({
            href: link.url,
            rel: "noopener noreferrer",
            ...(link.url.startsWith("http") ? { target: "_blank" } : {}),
          })
          .class("text-[var(--sp-accent)] hover:underline underline-offset-2")
          .children(content),
      List: (h2, list, items) =>
        (list.isOrdered ? h2.ol : h2.ul)
          .class(
            list.isOrdered
              ? "m-0 pl-5 list-decimal flex flex-col gap-1 text-[13.5px] leading-relaxed text-[var(--sp-text-subtle)]"
              : "m-0 pl-5 list-disc flex flex-col gap-1 text-[13.5px] leading-relaxed text-[var(--sp-text-subtle)]"
          )
          .children(...items),
      Blockquote: (h2, _bq, blocks) =>
        h2.blockquote
          .class("m-0 pl-3.5 border-l-2 border-[var(--sp-accent-border)] text-[13px] text-[var(--sp-text-muted)] flex flex-col gap-1.5")
          .children(...blocks),
      ThematicBreak: (h2) => h2.hr.class("border-0 border-t border-[var(--sp-hairline)] my-2"),
      Table: (h2, _t, headerRow, bodyRows) =>
        h2.div
          .class("w-full overflow-x-auto rounded-lg border border-[var(--sp-hairline)]")
          .children(
            h2.table.class("w-full border-collapse text-left text-[12.5px]").children(
              h2.thead.class("bg-[var(--sp-surface)] border-b border-[var(--sp-hairline)]").children(headerRow),
              h2.tbody.class("divide-y divide-[var(--sp-hairline)]").children(...bodyRows)
            )
          ),
      TableCell: (h2, _cell, content, alignment, isHeader) => {
        const alignCls = alignment === "Right" ? " text-right" : alignment === "Center" ? " text-center" : "";
        return isHeader
          ? h2.th.class(`px-3 py-2 font-semibold text-[var(--sp-text)] whitespace-nowrap${alignCls}`).children(content)
          : h2.td.class(`px-3 py-2 text-[var(--sp-text-subtle)]${alignCls}`).children(content);
      },
    },
  }).class("p-5 sm:p-6 flex flex-col gap-3");
}

export const RepoMarkdownMount = Mount.make(
  "RepoMarkdownMount",
  { args: { boxName: Schema.String, docPath: Schema.String, ownerHandle: Schema.optional(Schema.String) } },
  (host: HTMLElement, args: { readonly boxName: string; readonly docPath: string; readonly ownerHandle?: string }) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const boxName = String(args.boxName || "").trim();
        const docPath = String(args.docPath || "").trim();
        const ownerHandle = String(args.ownerHandle || "").trim().replace(/^@+/, "");
        if (!boxName || !docPath) {return () => undefined;}
        let disposed = false;

        host.textContent = "";
        const loading = document.createElement("p");
        loading.className = "text-xs font-mono text-[var(--sp-text-muted)]";
        loading.textContent = `Loading ${docPath}…`;
        host.append(loading);

        const encodedPath = docPath.split("/").map(encodeURIComponent).join("/");
        const ownerQuery = ownerHandle ? `&owner=${encodeURIComponent(ownerHandle)}` : "";
        void fetchTextDeduped(`/api/files/${encodedPath}?box=${encodeURIComponent(boxName)}${ownerQuery}`, {
          credentials: "same-origin",
        })
          .then((res) => (res.ok ? res.text : ""))
          .then((text) => {
            if (disposed) {return;}
            if (!text.trim()) {
              host.textContent = "";
              const empty = document.createElement("p");
              empty.className = "text-xs text-[var(--sp-text-muted)] italic";
              empty.textContent = `No content in ${docPath}.`;
              host.append(empty);
              return;
            }
            renderMarkdownIntoElement(host, text, { boxName, ownerHandle, docPath });
          })
          .catch(() => {
            if (disposed) {return;}
            host.textContent = "";
            const err = document.createElement("p");
            err.className = "text-xs text-[var(--sp-text-muted)]";
            err.textContent = `Could not load ${docPath}.`;
            host.append(err);
          });

        return () => {
          disposed = true;
        };
      }),
      (cleanup) => Effect.sync(cleanup)
    ).pipe(Effect.as(Component.noop))
);
