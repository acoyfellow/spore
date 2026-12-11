export interface FormatSourceResult {
  readonly text: string;
  readonly changed: boolean;
  readonly kind: string;
}

const INDENT = "  ";
const VOID_HTML_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

function extOf(filePath: string): string {
  const clean = String(filePath || "").toLowerCase().trim();
  const dot = clean.lastIndexOf(".");
  return dot >= 0 ? clean.slice(dot + 1) : "";
}

function normalizeNewlines(input: string): string {
  return String(input || "").replaceAll("\r\n", "\n").replaceAll("\r", "\n");
}

function ensureTrailingNewline(text: string): string {
  const trimmedEnd = text
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
  return trimmedEnd ? `${trimmedEnd}\n` : "";
}

function formatJson(input: string): string | null {
  try {
    return `${JSON.stringify(JSON.parse(input), null, 2)}\n`;
  } catch {
    return null;
  }
}

function formatNdjson(input: string): string | null {
  const lines = normalizeNewlines(input)
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) {return null;}
  const out: string[] = [];
  for (const line of lines) {
    try {
      out.push(JSON.stringify(JSON.parse(line), null, 2));
    } catch {
      return null;
    }
  }
  return `${out.join("\n\n")}\n`;
}

function formatCss(input: string): string {
  const src = normalizeNewlines(input);
  let out = "";
  let depth = 0;
  let quote = "";
  let escaped = false;
  let lineStart = true;

  const pushIndent = () => {
    out += INDENT.repeat(Math.max(0, depth));
    lineStart = false;
  };

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quote) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === quote) {
        quote = "";
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      if (lineStart) {pushIndent();}
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === "{") {
      out = out.replace(/[ \t]+$/, "");
      out += " {\n";
      depth += 1;
      lineStart = true;
      continue;
    }
    if (ch === "}") {
      out = out.replace(/[ \t\n]+$/, "");
      depth = Math.max(0, depth - 1);
      if (out.length > 0) {out += "\n";}
      pushIndent();
      out += "}\n";
      if (depth === 0) {out += "\n";}
      lineStart = true;
      continue;
    }
    if (ch === ";") {
      out = out.replace(/[ \t]+$/, "");
      out += ";\n";
      lineStart = true;
      continue;
    }
    if (ch === "\n" || ch === "\t" || ch === " ") {
      if (lineStart) {continue;}
      if (!out.endsWith(" ")) {out += " ";}
      continue;
    }
    if (lineStart) {pushIndent();}
    out += ch;
  }
  return ensureTrailingNewline(out);
}

function formatHtml(input: string): string {
  const src = normalizeNewlines(input).trim();
  if (!src) {return "";}
  const tokens = src.split(/(<[^>]+>)/g).filter((part) => part.length > 0);
  const out: string[] = [];
  let depth = 0;
  let inRawTag = "";

  for (const part of tokens) {
    if (inRawTag) {
      const closeRe = new RegExp(`^<\\s*${String.fromCharCode(47)}\\s*${inRawTag}\\b`, "i");
      if (closeRe.test(part.trim())) {
        depth = Math.max(0, depth - 1);
        out.push(`${INDENT.repeat(depth)}${part.trim()}`);
        inRawTag = "";
      } else {
        const inner =
          inRawTag === "style"
            ? formatCss(part)
            : inRawTag === "script"
              ? formatBraceCode(part)
              : part;
        for (const rawLine of inner.trimEnd().split("\n")) {
          if (rawLine.trim().length === 0) {
            out.push("");
          } else {
            out.push(`${INDENT.repeat(depth)}${rawLine}`);
          }
        }
      }
      continue;
    }

    if (part.startsWith("<") && part.endsWith(">")) {
      const tag = part.trim();
      const slash = String.fromCharCode(47);
      const closeTag = new RegExp(`^<\\s*${slash}`).test(tag);
      const declOrSelf =
        /^<![^>]*>$/.test(tag) ||
        /^<\?[^>]*\?>$/.test(tag) ||
        new RegExp(`${slash}>$`).test(tag);
      const nameMatch = tag.match(new RegExp(`^<\\s*${slash}?\\s*([a-zA-Z0-9:-]+)`));
      const tagName = (nameMatch?.[1] || "").toLowerCase();
      if (closeTag) {
        depth = Math.max(0, depth - 1);
        out.push(`${INDENT.repeat(depth)}${tag}`);
      } else {
        out.push(`${INDENT.repeat(depth)}${tag}`);
        if (!declOrSelf && !VOID_HTML_TAGS.has(tagName)) {
          depth += 1;
          if (tagName === "script" || tagName === "style" || tagName === "pre") {
            inRawTag = tagName;
          }
        }
      }
    } else {
      const text = part.replace(/\s+/g, " ").trim();
      if (text) {
        out.push(`${INDENT.repeat(depth)}${text}`);
      }
    }
  }
  return ensureTrailingNewline(out.join("\n"));
}

function formatBraceCode(input: string): string {
  const src = normalizeNewlines(input);
  const rawLines = src.split("\n");
  const isDense = rawLines.length <= 3 && src.length > 140;
  let expanded = src;

  if (isDense) {
    let buf = "";
    let quote = "";
    let escaped = false;
    let parenDepth = 0;
    for (let i = 0; i < src.length; i += 1) {
      const ch = src[i];
      if (quote) {
        buf += ch;
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === quote) {
          quote = "";
        }
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") {
        quote = ch;
        buf += ch;
        continue;
      }
      if (ch === "(") {
        parenDepth += 1;
        buf += ch;
        continue;
      }
      if (ch === ")") {
        parenDepth = Math.max(0, parenDepth - 1);
        buf += ch;
        continue;
      }
      if (ch === "{" && parenDepth === 0) {
        buf += "{\n";
        continue;
      }
      if (ch === "}" && parenDepth === 0) {
        buf += "\n}\n";
        continue;
      }
      if (ch === ";" && parenDepth === 0) {
        buf += ";\n";
        continue;
      }
      buf += ch;
    }
    expanded = buf;
  }

  let depth = 0;
  const formatted: string[] = [];
  for (const raw of expanded.split("\n")) {
    const trimmed = raw.trim();
    if (!trimmed) {
      formatted.push("");
      continue;
    }
    const leadingCloseMatch = trimmed.match(/^[}\])]+/);
    const leadingCloseCount = leadingCloseMatch ? leadingCloseMatch[0].length : 0;
    const lineDepth = Math.max(0, depth - leadingCloseCount);
    formatted.push(`${INDENT.repeat(lineDepth)}${trimmed}`);

    let quote = "";
    let escaped = false;
    let delta = 0;
    for (let i = 0; i < trimmed.length; i += 1) {
      const ch = trimmed[i];
      if (quote) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === quote) {
          quote = "";
        }
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") {
        quote = ch;
        continue;
      }
      if (ch === "{" || ch === "[" || ch === "(") {
        delta += 1;
      } else if (ch === "}" || ch === "]" || ch === ")") {
        delta -= 1;
      }
    }
    depth = Math.max(0, depth + delta);
  }
  return ensureTrailingNewline(formatted.join("\n"));
}

export function formatSourceForReadability(filePath: string, source: string): FormatSourceResult {
  const original = String(source ?? "");
  const ext = extOf(filePath);
  let next = original;
  let kind = "text";

  if (ext === "json" || ext === "jsonc") {
    const pretty = formatJson(original);
    if (pretty !== null) {
      next = pretty;
      kind = "json";
    }
  } else if (ext === "ndjson" || ext === "jsonl") {
    const pretty = formatNdjson(original);
    if (pretty !== null) {
      next = pretty;
      kind = "ndjson";
    }
  } else if (ext === "html" || ext === "htm" || ext === "svg" || ext === "xml") {
    next = formatHtml(original);
    kind = "html";
  } else if (ext === "css") {
    next = formatCss(original);
    kind = "css";
  } else if (
    ["js", "mjs", "cjs", "ts", "tsx", "jsx", "c", "h", "cpp", "rs", "go", "blood", "java"].includes(ext)
  ) {
    next = formatBraceCode(original);
    kind = "code";
  } else {
    next = ensureTrailingNewline(normalizeNewlines(original));
    kind = "text";
  }

  return {
    text: next,
    changed: next !== original,
    kind,
  };
}
